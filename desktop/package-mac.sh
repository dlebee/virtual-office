#!/bin/sh
# Makes bin/Office.app for Apple and Intel Macs. TAGS=drive makes the one for the tests, ARCHS=arm64 is faster.
set -e
cd "$(dirname "$0")"
app=bin/Office.app
fake=
if [ "$TAGS" = drive ]; then
  app=bin/OfficeTest.app
  fake="-X main.googleClientID=client" # the Google of test/google.mjs
  for what in auth token; do fake="$fake -X office/desktop/google.${what}Address=http://127.0.0.1:8436/$what"; done
fi
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" bin
export CGO_ENABLED=1 CGO_CFLAGS=-mmacosx-version-min=14.0 CGO_LDFLAGS=-mmacosx-version-min=14.0
[ "$TAGS" = drive ] || [ ! -f ../.google-client-secret ] || export GOOGLE_CLIENT_SECRET="$(cat ../.google-client-secret)"
for arch in ${ARCHS:-arm64 amd64}; do
  GOARCH=$arch go build -tags "production,$TAGS" -trimpath -ldflags "$(../packaging/ldflags.sh "${VERSION:-dev}") $fake" -o "bin/office-$arch" .
done
lipo -create bin/office-* -output "$app/Contents/MacOS/Office"
rm bin/office-*
cp build/darwin/Info.plist "$app/Contents/"
cp build/darwin/icons.icns "$app/Contents/Resources/"
if [ "$TAGS" = drive ]; then # its own name, so it shares nothing with the real one
  plutil -replace CFBundleIdentifier -string app.office.desktop-test "$app/Contents/Info.plist"
  plutil -remove CFBundleURLTypes "$app/Contents/Info.plist"
  plutil -replace CFBundleName -string OfficeTest "$app/Contents/Info.plist"
fi
codesign --force --sign - "$app"
