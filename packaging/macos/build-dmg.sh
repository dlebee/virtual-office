#!/usr/bin/env bash
# Builds the DMG: the app next to an Applications shortcut, in a window themed by packaging/macos/dmg
# (regenerate that with packaging/macos/dmg/make-dmg-assets.sh).
# Usage: packaging/macos/build-dmg.sh <path/to/the.app> <out.dmg>
set -euo pipefail

APP="${1:?app}"
OUT="${2:?out dmg}"
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/../app.env"
THEME="$HERE/dmg"
# The volume name, the app name and the picture's path are recorded in DS_Store: with another name the
# window would lose its picture.
[ "$(cat "$THEME/made-for")" = "$APP_NAME" ] || { echo "the app has a new name: run packaging/macos/dmg/make-dmg-assets.sh" >&2; exit 1; }
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

ditto "$APP" "$STAGE/$APP_NAME.app"
ln -s /Applications "$STAGE/Applications"
mkdir "$STAGE/.background"
cp "$THEME/background.tiff" "$STAGE/.background/background.tiff"
cp "$THEME/DS_Store" "$STAGE/.DS_Store"
hdiutil create -volname "$APP_NAME" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$OUT"
