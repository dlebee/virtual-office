#!/usr/bin/env bash
# Prints the -ldflags of every build of the app: smaller, and with its version.
# Usage: go build -ldflags "$(packaging/ldflags.sh <version>)"
set -euo pipefail
flags="-s -w -X main.version=${1:?version}"
echo "$flags"
