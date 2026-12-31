#!/usr/bin/env bash
# Builds the app for Apple Silicon and Intel in one, with an ad-hoc signature. The release signs it again.
# Run packaging/build-client.sh first.
# Usage: packaging/macos/build-app.sh <version> <out-dir>
set -euo pipefail

VERSION="${1:?version}"
mkdir -p "${2:?out dir}"
OUT="$(cd "$2" && pwd)"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/packaging/app.env"
SRC="$ROOT/$APP_DIR"
APP="$OUT/$APP_NAME.app"
[ -f "$SRC/client/index.html" ] || { echo "no client in $SRC/client: run packaging/build-client.sh first" >&2; exit 1; }
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT

LDFLAGS="$("$ROOT/packaging/ldflags.sh" "$VERSION")"
export MACOSX_DEPLOYMENT_TARGET="$MACOS_MIN"
for arch in arm64 amd64; do
	clang_arch="$arch"
	[ "$arch" = amd64 ] && clang_arch=x86_64
	echo "building darwin/$arch"
	(cd "$SRC" && CGO_ENABLED=1 GOOS=darwin GOARCH="$arch" \
		CGO_CFLAGS="-arch $clang_arch -mmacosx-version-min=$MACOS_MIN" \
		CGO_LDFLAGS="-arch $clang_arch -mmacosx-version-min=$MACOS_MIN" \
		go build -tags production -trimpath -ldflags "$LDFLAGS" -o "$BUILD/$arch" .)
done

rm -rf "${OUT:?}/${APP_NAME:?}.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
lipo -create -output "$APP/Contents/MacOS/$APP_FILE" "$BUILD/arm64" "$BUILD/amd64"
# go build says nothing when the variable it should set isn't there.
[ -z "$GOOGLE_CLIENT_ID" ] || grep -qF "$GOOGLE_CLIENT_ID" "$APP/Contents/MacOS/$APP_FILE" || { echo "the Google client id did not get into the app" >&2; exit 1; }
cp "$SRC/build/darwin/icons.icns" "$APP/Contents/Resources/icons.icns"
[ ! -f "$SRC/build/darwin/Assets.car" ] || cp "$SRC/build/darwin/Assets.car" "$APP/Contents/Resources/Assets.car"

# The app's own Info.plist, with the names from app.env. Bundle versions must be numeric (1.2.3); the
# full version stays in the program.
PLIST="$APP/Contents/Info.plist"
cp "$SRC/build/darwin/Info.plist" "$PLIST"
NUMBERS="$(sed -nE 's/^([0-9]+\.[0-9]+\.[0-9]+).*$/\1/p' <<<"$VERSION")"
NUMBERS="${NUMBERS:-0.0.0}"
put() { plutil -replace "$1" -string "$2" "$PLIST"; }
put CFBundleName "$APP_NAME"
put CFBundleDisplayName "$APP_NAME"
put CFBundleIdentifier "$APP_ID"
put CFBundleExecutable "$APP_FILE"
put CFBundleIconFile icons
put CFBundlePackageType APPL
put CFBundleShortVersionString "$NUMBERS"
put CFBundleVersion "$NUMBERS"
put CFBundleGetInfoString "$APP_NAME $NUMBERS"
put NSHumanReadableCopyright "$PUBLISHER"
put LSMinimumSystemVersion "$MACOS_MIN"
# Without these two texts, macOS ends the app when it asks for the camera or the microphone.
for key in NSCameraUsageDescription NSMicrophoneUsageDescription; do
	plutil -extract "$key" raw "$PLIST" >/dev/null || { echo "$key is missing in $APP_DIR/build/darwin/Info.plist" >&2; exit 1; }
done
[ "$(plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw "$PLIST")" = "$APP_SCHEME" ] || { echo "Info.plist and packaging/app.env disagree about $APP_SCHEME://" >&2; exit 1; }
put CFBundleURLTypes.0.CFBundleURLName "$APP_ID"
plutil -lint "$PLIST"

codesign --force --options runtime --entitlements "$ROOT/packaging/macos/entitlements.plist" --sign - "$APP"
lipo -info "$APP/Contents/MacOS/$APP_FILE"
echo "built $APP"
