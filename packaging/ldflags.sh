#!/usr/bin/env bash
# Prints the -ldflags of every build of the app: smaller, and with its version. Only what the release pipeline builds is a
# release; everywhere else the app says that it is a dev build.
# Usage: go build -ldflags "$(packaging/ldflags.sh <version>)"
set -euo pipefail
flags="-s -w -X main.version=${1:?version}"
[ "${GITHUB_ACTIONS:-}" != true ] || flags="$flags -X main.release=yes"
echo "$flags"
