#!/usr/bin/env bash
# Builds the .deb for this computer's processor. Run packaging/build-client.sh first.
# Runs on Ubuntu 24.04 with: gcc pkg-config libgtk-4-dev libwebkitgtk-6.0-dev dpkg-dev desktop-file-utils
# The package then works on that version and later, and on Debian 13 and later. Older ones have no GTK 4.14.
# Usage: packaging/linux/build-deb.sh <version> <out-dir>
set -euo pipefail

VERSION="${1:?version}"
mkdir -p "${2:?out dir}"
OUT="$(cd "$2" && pwd)"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/packaging/app.env"
ARCH="$(dpkg --print-architecture)"
[ -f "$ROOT/$APP_DIR/client/index.html" ] || { echo "no client in $APP_DIR/client: run packaging/build-client.sh first" >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
P="$WORK/package"
mkdir -p "$P"/{DEBIAN,etc/apparmor.d,usr/bin,usr/share/applications,usr/share/icons/hicolor/256x256/apps} "$WORK/debian"

LDFLAGS="$("$ROOT/packaging/ldflags.sh" "$VERSION")"
(cd "$ROOT/$APP_DIR" && CGO_ENABLED=1 go build -tags production -trimpath -ldflags "$LDFLAGS" -o "$P/usr/bin/$LINUX_NAME" .)
cp "$ROOT/packaging/linux/icon.png" "$P/usr/share/icons/hicolor/256x256/apps/$APP_ID.png"

# The file's name is the app's id: that is how the desktop finds the name and the icon of a window.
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

# Since 24.04, Ubuntu only lets listed programs start a sandbox, and WebKit shows every page in one.
cat > "$P/etc/apparmor.d/$LINUX_NAME" <<PROFILE
# Lets $APP_NAME start the sandbox that its pages run in. It limits nothing else.
abi <abi/4.0>,
include <tunables/global>

profile $LINUX_NAME /usr/bin/$LINUX_NAME flags=(unconfined) {
  userns,
}
PROFILE
echo "/etc/apparmor.d/$LINUX_NAME" > "$P/DEBIAN/conffiles"
cat > "$P/DEBIAN/postinst" <<POSTINST
#!/bin/sh
set -e
if [ "\$1" = configure ] && aa-enabled --quiet 2>/dev/null; then
	apparmor_parser -r -T -W /etc/apparmor.d/$LINUX_NAME || true
fi
POSTINST
cat > "$P/DEBIAN/prerm" <<PRERM
#!/bin/sh
set -e
if [ "\$1" = remove ] && aa-enabled --quiet 2>/dev/null; then
	apparmor_parser -R /etc/apparmor.d/$LINUX_NAME || true
fi
PRERM

# dpkg works out which libraries the program needs, and from which version.
printf 'Source: %s\n\nPackage: %s\nArchitecture: any\n' "$LINUX_NAME" "$LINUX_NAME" > "$WORK/debian/control"
DEPENDS="$(cd "$WORK" && dpkg-shlibdeps -O "package/usr/bin/$LINUX_NAME" | sed -n 's/^shlibs:Depends=//p')"
[ -n "$DEPENDS" ] || { echo "no dependencies found" >&2; exit 1; }
# With ~, 1.2.3-rc.1 counts as older than 1.2.3.
cat > "$P/DEBIAN/control" <<CONTROL
Package: $LINUX_NAME
Version: $(sed 's/-/~/' <<<"$VERSION")
Architecture: $ARCH
Maintainer: $LINUX_MAINTAINER
Installed-Size: $(du -sk "$P/usr" | cut -f1)
Depends: $DEPENDS
Section: net
Priority: optional
Description: $APP_DESCRIPTION
CONTROL
chmod 755 "$P/DEBIAN/postinst" "$P/DEBIAN/prerm"
chmod -R u=rwX,go=rX "$P"
DEB="$OUT/$APP_FILE-$VERSION-linux-$ARCH.deb"
dpkg-deb --root-owner-group --build "$P" "$DEB"
dpkg-deb --info "$DEB"
