#!/bin/sh
# Builds the server and puts it on Kevaso. Needs the vault that has the kvo login to be open.
# OFFICE is a folder here: demo or gluwa. It says where that office is, and has its settings.
#   ./deploy.sh OFFICE          build, copy, restart
#   ./deploy.sh OFFICE setup    also create the VM and install what it needs (safe to repeat)
set -eu
cd "$(dirname "$0")"
office=${1:?which office: demo or gluwa}
. "./$office/where"
kvo() { command kvo "$@" --context "$CONTEXT"; }
vm() { command kvo exec silo office -n office --context "$CONTEXT" -- "$@"; }

build=$(mktemp -d); mkdir "$build/srv"; trap 'rm -rf "$build"' EXIT
(cd ../server && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -X main.version=$(git describe --always --dirty)" -o "$build/srv/office.new" .)
cp "$office"/*.glb "$build/srv/" 2>/dev/null || true # its 3D models, if it has any
for image in "$office"/*.png "$office"/*.jpg "$office"/*.webp "$office"/*.svg; do [ ! -e "$image" ] || cp "$image" "$build/srv/"; done # logos
cp "$office/office.yaml" "$build/srv/office.yaml" # this office's own settings; not in git, as it has people's addresses
install -m 600 google.env "$build/srv/google.env" # from google-secret.sh; not in git

if [ "${2:-}" = setup ]; then
  kvo apply -f "$office/silo.yaml"
  until vm true 2>/dev/null; do sleep 2; done
  vm sh -s "$IP" "$NAME" < setup.sh
fi
COPYFILE_DISABLE=1 tar czf - --no-xattrs -C "$build/srv" . | vm sh -c '
  set -eu
  new=$(mktemp -d /srv/new.XXXX); trap "rm -rf $new" EXIT
  tar xzf - -C "$new" --no-same-owner
  install -m 755 "$new/office.new" /srv/office/office.new && mv /srv/office/office.new /srv/office/office
  install -m 644 "$new/office.yaml" /srv/office/office.yaml
  for model in "$new"/*.glb "$new"/*.png "$new"/*.jpg "$new"/*.webp "$new"/*.svg; do [ ! -e "$model" ] || install -m 644 "$model" /srv/office/; done
  for setting in OFFICE_ROBOT_SOCKET=/srv/office/robot.sock OFFICE_AUTH=google OFFICE_STORE=file "OFFICE_URL=https://$1"; do
    sed -i "/^${setting%%=*}=/d" /srv/office/.env; echo "$setting" >> /srv/office/.env
  done
  sed -i "/^OFFICE_GOOGLE_/d" /srv/office/.env; cat "$new/google.env" >> /srv/office/.env
  systemctl restart office; sleep 1; systemctl is-active office caddy || true' sh "$NAME"
