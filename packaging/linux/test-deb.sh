#!/usr/bin/env bash
# Installs the .deb the way people do, starts the app on a virtual screen and removes it again. It changes the
# computer it runs on, so use a container or a build machine:
#   docker run --rm --privileged -v "$PWD:/office:ro" ubuntu:24.04 /office/packaging/linux/test-deb.sh /office/dist/x.deb
# Usage, as root: packaging/linux/test-deb.sh <path/to/the.deb>
set -euo pipefail

DEB="$(realpath "${1:?deb}")"
source "$(dirname "$0")/../app.env"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
# First the app alone, so that a missing dependency shows.
apt-get install -qy "$DEB" >/tmp/install.log 2>&1 || { tail -30 /tmp/install.log; exit 1; }
missing="$(ldd "/usr/bin/$LINUX_NAME" | grep 'not found' || true)"
[ -z "$missing" ] || { echo "missing: $missing"; exit 1; }
"$LINUX_NAME" -version

apt-get install -qy --no-install-recommends xvfb xauth dbus-x11 xdotool xdg-utils desktop-file-utils >/tmp/install.log 2>&1 || { tail -30 /tmp/install.log; exit 1; }
id tester >/dev/null 2>&1 || useradd -m tester
cat > /tmp/start.sh <<START
export XDG_RUNTIME_DIR=\$(mktemp -d) GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1
[ "\$(XDG_CURRENT_DESKTOP=GNOME xdg-mime query default x-scheme-handler/$APP_SCHEME)" = "$APP_ID.desktop" ] || { echo "$APP_SCHEME:// does not open the app"; exit 1; }
$LINUX_NAME > /tmp/app.log 2>&1 &
app=\$!
for i in \$(seq 40); do sleep 0.5; xdotool search --onlyvisible --name . > /tmp/windows 2>/dev/null && break; done
sleep 8
kill -0 \$app 2>/dev/null || { echo "the app ended by itself"; cat /tmp/app.log; exit 1; }
[ -s /tmp/windows ] || { echo "the app shows no window"; cat /tmp/app.log; exit 1; }
# WebKit's own processes: without them the window stays empty.
pgrep -f WebKitWebProcess >/dev/null || { echo "no page runs in the window"; cat /tmp/app.log; exit 1; }
cat /tmp/app.log
echo "started: \$(xdotool getwindowname \$(head -1 /tmp/windows))"
kill \$app
START
chmod 644 /tmp/start.sh
su tester -c "cd ~ && dbus-run-session -- xvfb-run -a -s '-screen 0 1400x900x24' bash /tmp/start.sh"
apt-get purge -qy "$LINUX_NAME" >/dev/null
[ ! -e "/usr/bin/$LINUX_NAME" ] && [ ! -e "/etc/apparmor.d/$LINUX_NAME" ] || { echo "removing it left files behind"; exit 1; }
echo "installs, starts and goes away on $(. /etc/os-release && echo "$PRETTY_NAME")"
