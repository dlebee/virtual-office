#!/bin/sh
# Gives an office more LiveKit servers, or another number of them. Safe to repeat. Needs the vault with the kvo login open.
#   ./livekit.sh OFFICE NUMBER
# The office and the servers share a key. It is made here, goes to both, and is never shown.
set -eu
cd "$(dirname "$0")"
office=${1:?which office: demo or gluwa}
number=${2:?how many servers next to its own}
. "./$office/where"
kvo() { command kvo "$@" --context "$CONTEXT"; }
vm() { command kvo exec silo office -n office --context "$CONTEXT" -- "$@"; }

# Both get a new key each time, so none has to be read back.
secret=$(openssl rand -hex 32)
printf 'office: %s' "$secret" | if kvo get secret livekit -n office </dev/null >/dev/null 2>&1; then
  kvo secret set livekit -n office --from-file keys=-
else
  kvo create secret livekit -n office --from-file keys=-
fi
sed "s/^  instances: .*/  instances: $number/" livekit.yaml | kvo apply -f -

list=here; i=0
while [ "$i" -lt "$number" ]; do list="$list,http://livekit-$i.office.kevaso:7880"; i=$((i + 1)); done
printf 'OFFICE_LIVEKITS=%s\nOFFICE_LIVEKIT_KEY=office\nOFFICE_LIVEKIT_SECRET=%s\n' "$list" "$secret" | vm sh -c '
  set -eu
  sed -i "/^OFFICE_LIVEKIT/d" /srv/office/.env; cat >> /srv/office/.env
  systemctl restart office; sleep 1; systemctl is-active office'
