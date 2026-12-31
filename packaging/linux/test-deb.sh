#!/usr/bin/env bash
# Installs the .deb the way people do, starts the app on a virtual screen and removes it again. Without a browser on the
# computer, the app has to say so. This changes the computer it runs on, so use a container or a build machine:
#   docker run --rm --shm-size=1g -v "$PWD:/office:ro" debian:13 /office/packaging/linux/test-deb.sh /office/dist/x.deb
# Usage, as root: packaging/linux/test-deb.sh <path/to/the.deb>
set -euo pipefail

DEB="$(realpath "${1:?deb}")"
source "$(dirname "$0")/../app.env"
source /etc/os-release
export DEBIAN_FRONTEND=noninteractive
install() { apt-get install -qy "$@" >/tmp/install.log 2>&1 || { tail -30 /tmp/install.log; exit 1; }; }
apt-get update -qq
# On Ubuntu, Chromium is a snap, and those don't work in containers.
if [ "$ID" = ubuntu ]; then install --no-install-recommends "$DEB"; else install "$DEB"; fi
"$LINUX_NAME" -version

install --no-install-recommends xvfb xauth dbus-x11 xdotool desktop-file-utils
id tester >/dev/null 2>&1 || useradd -m tester
if [ -e /.dockerenv ] && command -v chromium >/dev/null; then # its sandbox doesn't work in a container
	printf '#!/bin/sh\nexec chromium "$@" --no-sandbox\n' > /usr/local/bin/google-chrome-stable
	chmod 755 /usr/local/bin/google-chrome-stable
fi
cat > /tmp/start.sh <<START
XDG_RUNTIME_DIR=\$(mktemp -d); export XDG_RUNTIME_DIR
[ "\$(XDG_CURRENT_DESKTOP=GNOME xdg-mime query default x-scheme-handler/$APP_SCHEME)" = "$APP_ID.desktop" ] || { echo "$APP_SCHEME:// does not open the app"; exit 1; }
if ! command -v google-chrome-stable google-chrome chromium chromium-browser microsoft-edge-stable brave-browser >/dev/null; then
	if timeout 20 $LINUX_NAME > /tmp/app.log 2>&1 || ! grep -q 'no browser' /tmp/app.log; then echo "it doesn't say that it needs a browser"; cat /tmp/app.log; exit 1; fi
	echo "says that it needs a browser"; exit 0
fi
$LINUX_NAME > /tmp/app.log 2>&1 &
app=\$!
# The class is what connects the window with the app's name and icon.
for i in \$(seq 60); do sleep 0.5; window=\$(xdotool search --onlyvisible --class '$APP_ID' 2>/dev/null | head -1) && [ -n "\$window" ] && break; done
[ -n "\$window" ] || { echo "the app shows no window"; cat /tmp/app.log; exit 1; }
sleep 8
kill -0 \$app 2>/dev/null || { echo "the app ended by itself"; cat /tmp/app.log; exit 1; }
echo "started: \$(xdotool getwindowname \$window)"
kill \$app
START
chmod 644 /tmp/start.sh
su tester -c "cd ~ && dbus-run-session -- xvfb-run -a -s '-screen 0 1500x900x24' bash /tmp/start.sh"
apt-get purge -qy "$LINUX_NAME" >/dev/null
[ ! -e "/usr/bin/$LINUX_NAME" ] || { echo "removing it left files behind"; exit 1; }
echo "passed on $PRETTY_NAME"
