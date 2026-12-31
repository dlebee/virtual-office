#!/usr/bin/env bash
# Builds the .deb. Run packaging/build-client.sh first. Needs Go, dpkg-deb and desktop-file-utils, so Ubuntu or Debian.
# The program needs no libraries: its window is one of the browser that is installed.
# Usage: packaging/linux/build-deb.sh <version> <out-dir> <amd64|arm64>
set -euo pipefail

VERSION="${1:?version}"
mkdir -p "${2:?out dir}"
OUT="$(cd "$2" && pwd)"
ARCH="${3:?amd64 or arm64}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/packaging/app.env"
[ -f "$ROOT/$APP_DIR/client/index.html" ] || { echo "no client in $APP_DIR/client: run packaging/build-client.sh first" >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
P="$WORK/package"
mkdir -p "$P"/{DEBIAN,usr/bin,usr/share/applications,usr/share/icons/hicolor/256x256/apps}

LDFLAGS="$("$ROOT/packaging/ldflags.sh" "$VERSION")"
(cd "$ROOT/$APP_DIR" && CGO_ENABLED=0 GOOS=linux GOARCH="$ARCH" go build -tags production -trimpath -ldflags "$LDFLAGS" -o "$P/usr/bin/$LINUX_NAME" .)
cp "$ROOT/packaging/linux/icon.png" "$P/usr/share/icons/hicolor/256x256/apps/$APP_ID.png"

# The app gives its window its id as class: that is how the desktop finds the name and the icon.
cat > "$P/usr/share/applications/$APP_ID.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=$APP_NAME
Comment=$APP_DESCRIPTION
Exec=$LINUX_NAME %u
Icon=$APP_ID
Categories=Network;Chat;
MimeType=x-scheme-handler/$APP_SCHEME;
StartupWMClass=$APP_ID
DESKTOP
desktop-file-validate "$P/usr/share/applications/$APP_ID.desktop"

# With ~, 1.2.3-rc.1 counts as older than 1.2.3.
cat > "$P/DEBIAN/control" <<CONTROL
Package: $LINUX_NAME
Version: $(sed 's/-/~/' <<<"$VERSION")
Architecture: $ARCH
Maintainer: $LINUX_MAINTAINER
Installed-Size: $(du -sk "$P/usr" | cut -f1)
Depends: xdg-utils
Recommends: google-chrome-stable | chromium | chromium-browser
Suggests: zenity
Section: net
Priority: optional
Description: $APP_DESCRIPTION
CONTROL
chmod -R u=rwX,go=rX "$P"
DEB="$OUT/$APP_FILE-$VERSION-linux-$ARCH.deb"
dpkg-deb --root-owner-group --build "$P" "$DEB"
dpkg-deb --info "$DEB"
