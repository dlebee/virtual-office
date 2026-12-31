#!/usr/bin/env bash
# Unpacks a packaged server, starts it with the LiveKit in it, and checks that both answer.
# Usage: packaging/server/test-server.sh <version> <file.tar.gz>
set -euo pipefail
WORK="$(mktemp -d)"; trap 'kill "${SERVER:-}" 2>/dev/null || true; rm -rf "$WORK"' EXIT
tar -xzf "${2:?file}" -C "$WORK" --strip-components 1; cd "$WORK"
cp .env.example .env
echo "a password for this test" | ./office password >/dev/null
OFFICE_ADDR=127.0.0.1:18090 OFFICE_MEDIA_PORT=17890 ./office & SERVER=$!
for _ in $(seq 50); do door="$(curl -fs http://127.0.0.1:18090/api/door)" && break || sleep 0.2; done
[[ "${door:-}" == *"\"version\":\"${1:?version}\""* ]] || { echo "the server says: ${door:-nothing}" >&2; exit 1; }
for _ in $(seq 50); do [ "$(curl -fs http://127.0.0.1:17890/)" = OK ] && break || sleep 0.2; done
[ "$(curl -fs http://127.0.0.1:17890/)" = OK ] || { echo "LiveKit does not answer" >&2; exit 1; }
echo "the server and its LiveKit answer: $door"
