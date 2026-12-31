#!/usr/bin/env bash
# Prints the -ldflags of every build of the app: smaller, and with the values that are only known when it is built.
# GOOGLE_CLIENT_SECRET may be in the environment. Google gives one to desktop apps too, but doesn't count on it
# staying secret: everybody who has the app has it.
# Usage: go build -ldflags "$(packaging/ldflags.sh <version>)"
set -euo pipefail
source "$(dirname "$0")/app.env"
flags="-s -w -X main.version=${1:?version}"
[ -z "$GOOGLE_CLIENT_ID" ] || flags+=" -X main.googleClientID=$GOOGLE_CLIENT_ID"
[ -z "${GOOGLE_CLIENT_SECRET:-}" ] || flags+=" -X main.googleClientSecret=$GOOGLE_CLIENT_SECRET"
echo "$flags"
