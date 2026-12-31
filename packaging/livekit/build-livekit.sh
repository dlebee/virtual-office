#!/usr/bin/env bash
# Packages LiveKit's Linux binary for a release of its own.
# Usage: packaging/livekit/build-livekit.sh <version> <out-dir> <amd64|arm64>
set -euo pipefail

VERSION="${1:?version}"; ARCH="${3:?amd64 or arm64}"
mkdir -p "${2:?out dir}"; OUT="$(cd "$2" && pwd)"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/packaging/livekit.env"
case "$ARCH" in
  amd64|arm64) ;;
  *) echo "no LiveKit for $ARCH" >&2; exit 1 ;;
esac
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
FILE="livekit_${VERSION}_linux_$ARCH.tar.gz"
BASE="https://github.com/livekit/livekit/releases/download/v$VERSION"
curl -fsSL --retry 3 -o "$WORK/checksums.txt" "$BASE/checksums.txt"
curl -fsSL --retry 3 -o "$WORK/$FILE" "$BASE/$FILE"
SUM="$(awk -v f="$FILE" '$2 == f {print $1}' "$WORK/checksums.txt")"
[ -n "$SUM" ] || { echo "checksums.txt of LiveKit $VERSION has no $FILE" >&2; exit 1; }
echo "$SUM  $WORK/$FILE" | shasum -a 256 -c - >/dev/null
# The pin in livekit.env is what the server package carries. A matching tag must be that same file.
if [ "$VERSION" = "$LIVEKIT" ]; then
  pin="LIVEKIT_SUM_$(echo "$ARCH" | tr '[:lower:]' '[:upper:]')"
  [ "$SUM" = "${!pin}" ] || { echo "LiveKit $VERSION $ARCH is not the pinned checksum" >&2; exit 1; }
fi
NAME="livekit-$VERSION-linux-$ARCH"
DIR="$WORK/$NAME"; mkdir "$DIR"
tar -xzf "$WORK/$FILE" -C "$DIR" livekit-server
tar -xzf "$WORK/$FILE" -O LICENSE > "$DIR/LICENSE"
if [ "$(uname -s)" = Linux ]; then
  got="$("$DIR/livekit-server" --version)"
  [[ "$got" == *"$VERSION"* ]] || { echo "LiveKit says '$got', want version $VERSION" >&2; exit 1; }
fi
COPYFILE_DISABLE=1 tar -C "$WORK" -czf "$OUT/$NAME.tar.gz" "$NAME"
echo "$OUT/$NAME.tar.gz"
