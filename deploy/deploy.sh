#!/bin/sh
# Builds the server and puts it on Kevaso. Needs the vault that has the kvo login to be open.
#   ./deploy.sh          build, copy, restart
#   ./deploy.sh setup    also create the VM and install what it needs (safe to repeat)
# The password is set apart from this: see the end of this script.
set -eu
cd "$(dirname "$0")"
kvo() { command kvo "$@" --context dev/personal; }
vm() { command kvo exec silo office -n office --context dev/personal -- "$@"; }

build=$(mktemp -d); mkdir "$build/srv"; trap 'rm -rf "$build"' EXIT
(cd ../server && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags=-s -o "$build/srv/office.new" .)
cp office.yaml "$build/srv/office.yaml" # this office's own settings; not in git, as it has people's addresses

if [ "${1:-}" = setup ]; then
  kvo apply -f silo.yaml
  until vm true 2>/dev/null; do sleep 2; done
  vm sh -s < setup.sh
fi
COPYFILE_DISABLE=1 tar czf - --no-xattrs -C "$build/srv" . | vm sh -c '
  set -eu
  new=$(mktemp -d /srv/new.XXXX); trap "rm -rf $new" EXIT
  tar xzf - -C "$new" --no-same-owner
  install -m 755 "$new/office.new" /srv/office/office.new && mv /srv/office/office.new /srv/office/office
  install -m 644 "$new/office.yaml" /srv/office/office.yaml
  for setting in OFFICE_AUTH=google OFFICE_STORE=file OFFICE_URL=https://demo-office.mslink.net; do
    sed -i "/^${setting%%=*}=/d" /srv/office/.env; echo "$setting" >> /srv/office/.env
  done
  systemctl restart office; sleep 1; systemctl is-active office caddy || true'
echo "Set the password with: kvo exec silo office -n office --context dev/personal -- sh -c 'cd /srv/office && runuser -u office -- ./office password' and restart the service"
