#!/bin/sh
# Builds the server and puts it on Kevaso. Needs the vault that has the kvo login to be open.
# OFFICE is a folder with the settings of one office, such as a private repository of your own. Begin with a copy of example/.
#   ./deploy.sh OFFICE          build, copy, restart
#   ./deploy.sh OFFICE setup    also create the VM and install what it needs (safe to repeat)
set -eu
office=$(cd "${1:?which folder has the settings of the office?}" && pwd)
cd "$(dirname "$0")"
. "$office/where"
kvo() { command kvo "$@" --context "$CONTEXT"; }
vm() { command kvo exec silo office -n office --context "$CONTEXT" -- "$@"; }

# Who may say where people come from: the ingress of the cluster, and Cloudflare before it (cloudflare.com/ips).
address=:80 proxies=10.64.0.0/16,173.245.48.0/20,103.21.244.0/22,103.22.200.0/22,103.31.4.0/22,141.101.64.0/18,108.162.192.0/18,190.93.240.0/20,188.114.96.0/20,197.234.240.0/22,198.41.128.0/17,162.158.0.0/15,104.16.0.0/13,104.24.0.0/14,172.64.0.0/13,131.0.72.0/22,2400:cb00::/32,2606:4700::/32,2803:f800::/32,2405:b500::/32,2405:8100::/32,2a06:98c0::/29,2c0f:f248::/32

build=$(mktemp -d); mkdir "$build/srv"; trap 'rm -rf "$build"' EXIT
(cd ../server && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -X main.version=$(git describe --always --dirty)" -o "$build/srv/office.new" .)
cp "$office"/*.glb "$build/srv/" 2>/dev/null || true # its 3D models, if it has any
for image in "$office"/*.png "$office"/*.jpg "$office"/*.webp "$office"/*.svg; do [ ! -e "$image" ] || cp "$image" "$build/srv/"; done # logos
mkdir "$build/srv/site"; cp "$office"/site/*.html "$build/srv/site/" 2>/dev/null || true # its web pages, if it has any
cp "$office/office.yaml" "$build/srv/office.yaml" # has people's addresses, so keep that folder private
[ ! -e "$office/google.env" ] || install -m 600 "$office/google.env" "$build/srv/google.env" # only for a client of your own; see google-secret.sh

if [ "${2:-}" = setup ]; then
  kvo apply -f "$office/silo.yaml"
  until vm true 2>/dev/null; do sleep 2; done
  vm sh -s < setup.sh
  [ ! -e "$office/ingress.yaml" ] || kvo apply -f "$office/ingress.yaml"
fi
COPYFILE_DISABLE=1 tar czf - --no-xattrs -C "$build/srv" . | vm sh -c '
  set -eu
  new=$(mktemp -d /srv/new.XXXX); trap "rm -rf $new" EXIT
  tar xzf - -C "$new" --no-same-owner
  install -m 755 "$new/office.new" /srv/office/office.new && mv /srv/office/office.new /srv/office/office
  install -m 644 "$new/office.yaml" /srv/office/office.yaml
  for model in "$new"/*.glb "$new"/*.png "$new"/*.jpg "$new"/*.webp "$new"/*.svg; do [ ! -e "$model" ] || install -m 644 "$model" /srv/office/; done
  rm -rf /srv/office/site; cp -R "$new/site" /srv/office/site; chmod -R u=rwX,go=rX /srv/office/site
  for setting in OFFICE_SITE=/srv/office/site OFFICE_ROBOT_SOCKET=/srv/office/robot.sock OFFICE_AUTH=google OFFICE_STORE=file "OFFICE_URL=https://$1" "OFFICE_ADDR=$2" "OFFICE_TRUSTED_PROXIES=$3"; do
    sed -i "/^${setting%%=*}=/d" /srv/office/.env; echo "$setting" >> /srv/office/.env
  done
  sed -i "/^OFFICE_GOOGLE_/d" /srv/office/.env; [ ! -e "$new/google.env" ] || cat "$new/google.env" >> /srv/office/.env
  systemctl restart office; sleep 1; systemctl is-active office' sh "$NAME" "$address" "$proxies"
