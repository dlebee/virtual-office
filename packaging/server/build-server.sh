#!/usr/bin/env bash
# Packages the server for Linux: the program, LiveKit for its calls, the settings to start from, and a service.
# Usage: packaging/server/build-server.sh <version> <out-dir> <amd64|arm64>
set -euo pipefail

VERSION="${1:?version}"; ARCH="${3:?amd64 or arm64}"
mkdir -p "${2:?out dir}"; OUT="$(cd "$2" && pwd)"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/packaging/livekit.env"
case "$ARCH" in
  amd64) SUM="$LIVEKIT_SUM_AMD64" ;;
  arm64) SUM="$LIVEKIT_SUM_ARM64" ;;
  *) echo "no server for $ARCH" >&2; exit 1 ;;
esac
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
NAME="3d-virtual-office-server-$VERSION-linux-$ARCH"
DIR="$WORK/$NAME"; mkdir "$DIR"

(cd "$ROOT/server" && CGO_ENABLED=0 GOOS=linux GOARCH="$ARCH" go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o "$DIR/office" .)
curl -fsSL --retry 3 -o "$WORK/livekit.tar.gz" "https://github.com/livekit/livekit/releases/download/v$LIVEKIT/livekit_${LIVEKIT}_linux_$ARCH.tar.gz"
echo "$SUM  $WORK/livekit.tar.gz" | shasum -a 256 -c - >/dev/null
tar -xzf "$WORK/livekit.tar.gz" -C "$DIR" livekit-server
tar -xzf "$WORK/livekit.tar.gz" -O LICENSE > "$DIR/LICENSE-livekit"
cp "$ROOT/server/.env.example" "$ROOT/packaging/server/office.service" "$ROOT/packaging/server/README.md" "$DIR/"
cp "$ROOT/server/office.yaml" "$DIR/office.yaml" # the example, not the one of a real office
COPYFILE_DISABLE=1 tar -C "$WORK" -czf "$OUT/$NAME.tar.gz" "$NAME"
echo "$OUT/$NAME.tar.gz"
