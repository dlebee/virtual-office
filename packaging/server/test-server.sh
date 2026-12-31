#!/usr/bin/env bash
# Unpacks a packaged server, starts it, and checks that it answers. LiveKit is elsewhere, so none is needed.
# Usage: packaging/server/test-server.sh <version> <file.tar.gz>
set -euo pipefail
WORK="$(mktemp -d)"; trap 'kill "${SERVER:-}" 2>/dev/null || true; rm -rf "$WORK"' EXIT
tar -xzf "${2:?file}" -C "$WORK" --strip-components 1; cd "$WORK"
cp .env.example .env
echo "a password for this test" | ./office password >/dev/null
OFFICE_ADDR=127.0.0.1:18090 OFFICE_LIVEKITS=http://127.0.0.1:17890 OFFICE_LIVEKIT_KEY=test OFFICE_LIVEKIT_SECRET=only-for-this-test-and-long-enough-for-LiveKit ./office & SERVER=$!
for _ in $(seq 50); do door="$(curl -fs http://127.0.0.1:18090/api/door)" && break || sleep 0.2; done
[[ "${door:-}" == *"\"version\":\"${1:?version}\""* ]] || { echo "the server says: ${door:-nothing}" >&2; exit 1; }
echo "the server answers: $door"
