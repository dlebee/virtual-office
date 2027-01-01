#!/bin/sh
# Gives an office its LiveKit servers, or another number of them. They run apart from the office. Safe to repeat. Needs the vault with the kvo login open.
#   ./livekit.sh OFFICE NUMBER
# The office and the servers share a key. It is made here, goes to both, and is never shown.
set -eu
office=$(cd "${1:?which folder has the settings of the office?}" && pwd)
cd "$(dirname "$0")"
number=${2:?how many servers}
. "$office/where"
kvo() { command kvo "$@" --context "$CONTEXT"; }
vm() { command kvo exec silo office -n office --context "$CONTEXT" -- "$@"; }

# Both get a new key each time, so none has to be read back.
secret=$(openssl rand -hex 32)
printf 'office: %s' "$secret" | if kvo get secret livekit -n office </dev/null >/dev/null 2>&1; then
  kvo secret set livekit -n office --from-file keys=-
else
  kvo create secret livekit -n office --from-file keys=-
fi
servers=livekit.yaml; [ ! -e "$office/livekit.yaml" ] || servers=$office/livekit.yaml
sed "s/^  instances: .*/  instances: $number/" "$servers" | kvo apply -f -

list=; i=0
while [ "$i" -lt "$number" ]; do
  server=http://livekit-$i.office.kevaso:7880; i=$((i + 1)); list=$list${list:+,}$server
  echo "waiting for $server"
  vm timeout 240 sh -c 'until curl -fs -m 3 -o /dev/null "$1"; do sleep 2; done' sh "$server" # before the office counts on it
done
printf 'OFFICE_LIVEKITS=%s\nOFFICE_LIVEKIT_KEY=office\nOFFICE_LIVEKIT_SECRET=%s\n' "$list" "$secret" | vm sh -c '
  set -eu
  sed -i "/^OFFICE_LIVEKIT/d" /srv/office/.env; cat >> /srv/office/.env
  systemctl restart office; sleep 1; systemctl is-active office'
