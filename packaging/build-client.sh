#!/usr/bin/env bash
# Builds what goes inside the app: the client, checked and bundled, and the icon and details of the Windows program.
# Run it before building the app. The release does this once, away from the computers that sign.
# Usage: packaging/build-client.sh <version>
set -euo pipefail

VERSION="${1:?version}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/packaging/app.env"
APP="$ROOT/$APP_DIR"

(cd "$ROOT/client" && npm ci && npx tsc -b && npx vite build --outDir "$APP/client" --emptyOutDir)

# Windows wants four numbers: 1.2.3-rc.1 becomes 1.2.3.0. The full version stays in ProductVersion.
NUMBERS="$(sed -nE 's/^([0-9]+\.[0-9]+\.[0-9]+).*$/\1.0/p' <<<"$VERSION")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp "$APP/build/windows/icon.ico" "$WORK/icon.ico"
for name in APP_NAME APP_FILE APP_ID APP_DESCRIPTION PUBLISHER; do export "${name?}"; done
VERSION="$VERSION" NUMBERS="${NUMBERS:-0.0.0.0}" node "$ROOT/packaging/windows/resources.mjs" > "$WORK/winres.json"
# `go build` puts these files in the Windows program by itself.
(cd "$WORK" && go run github.com/tc-hib/go-winres@v0.3.3 make --in winres.json --arch amd64,arm64 --out "$APP/resources")
echo "built $APP_DIR/client and $APP_DIR/resources_windows_{amd64,arm64}.syso"
