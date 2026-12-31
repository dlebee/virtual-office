#!/usr/bin/env bash
# Makes everything from icon.py and mark.svg: the icons of the app and the pictures in this folder.
# Needs Blender and rsvg-convert (`brew install librsvg`), on a Mac.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd .. && pwd)"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

"$BLENDER" --background --factory-startup --python icon.py -- "$TMP/room.png" nori 1024 > "$TMP/log" 2>&1 && [ -s "$TMP/room.png" ] || { cat "$TMP/log" >&2; exit 1; }
cp "$TMP/room.png" room.png

# The room on its background. $1: file, $2: size of the background in 1024, $3: its corners, $4: how large the room is.
icon() {
  local at=$(((1024 - $2) / 2)) room=$(((1024 - $4) / 2))
  cat > "$TMP/icon.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f4a72"/><stop offset="1" stop-color="#16233a"/></linearGradient>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur in="SourceAlpha" stdDeviation="14"/><feOffset dy="12"/><feComponentTransfer><feFuncA type="linear" slope="0.35"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <rect x="$at" y="$at" width="$2" height="$2" rx="$3" fill="url(#g)"/>
  <image filter="url(#s)" x="$room" y="$room" width="$4" height="$4" xlink:href="room.png"/>
</svg>
SVG
  rsvg-convert -w 1024 -h 1024 "$TMP/icon.svg" -o "$1"
}
icon "$TMP/mac.png" 824 186 730     # Apple's grid: room for a shadow around it
icon "$TMP/full.png" 1008 220 880   # Windows and Linux draw no space around it
cp "$TMP/mac.png" icon-mac.png; cp "$TMP/full.png" icon.png
# Up to 32 pixels the flat one is clearer: sharp, larger, and drawn for each size.
small() { # size, corners and place of the background in 96, out
  { echo "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'><rect x='$3' y='$3' width='$((96 - 2 * $3))' height='$((96 - 2 * $3))' rx='$2' fill='#22365a'/><g transform='translate(48 48) scale($(((96 - 2 * $3) * 98 / 96))e-2) translate(-48 -48)'>"
    sed -e '/<svg/d' -e '/<\/svg/d' -e '/<title/d' -e '/<!--/d' mark.svg; echo "</g></svg>"; } > "$TMP/small.svg"
  rsvg-convert -w "$1" -h "$1" "$TMP/small.svg" -o "$4"
}
size() { sips -z "$2" "$2" "$1" --out "$3" >/dev/null; }

mkdir "$TMP/app.iconset"
for n in 16 32 128 256 512; do
  size icon-mac.png $n "$TMP/app.iconset/icon_${n}x$n.png"
  size icon-mac.png $((n * 2)) "$TMP/app.iconset/icon_${n}x$n@2x.png"
done
small 16 17 6 "$TMP/app.iconset/icon_16x16.png"; small 32 17 6 "$TMP/app.iconset/icon_16x16@2x.png"; small 32 17 6 "$TMP/app.iconset/icon_32x32.png"
iconutil -c icns "$TMP/app.iconset" -o "$ROOT/desktop/build/darwin/icons.icns"
for n in 16 24 32 48 64 128 256; do size icon.png $n "$TMP/$n.png"; done
for n in 16 24 32; do small $n 20 1 "$TMP/$n.png"; done
python3 -I - "$TMP" "$ROOT/desktop/build/windows/icon.ico" <<'PY'
import struct, sys
sizes = [16, 24, 32, 48, 64, 128, 256]
pictures = [open(f'{sys.argv[1]}/{n}.png', 'rb').read() for n in sizes]
at, head, body = 6 + 16 * len(sizes), struct.pack('<HHH', 0, 1, len(sizes)), b''
for n, picture in zip(sizes, pictures):
    head += struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(picture), at + len(body))
    body += picture
open(sys.argv[2], 'wb').write(head + body)
PY
size icon.png 512 "$ROOT/packaging/linux/icon.png"

# The name next to the mark. The letters become shapes, so it looks the same everywhere.
# On paper the cream walls need to be darker.
sed -e 's/#f8efdc/#ecd9ae/' -e 's/#e6d2a6/#d3b679/' mark.svg > mark-on-light.svg
for look in on-light:#1b2a41 on-dark:#faf7f0; do
  mark=mark.svg; [ "${look%%:*}" = on-dark ] || mark=mark-on-light.svg
  cat > "$TMP/logo.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 120">
  <g transform="translate(6 12)">$(sed -e '/<svg/d' -e '/<\/svg/d' -e '/<title/d' -e '/<!--/d' "$mark")</g>
  <text x="116" y="76" font-family="Avenir Next" font-weight="700" font-size="46" letter-spacing="-0.8" fill="${look#*:}">3D Virtual Office</text>
</svg>
SVG
  rsvg-convert -f svg "$TMP/logo.svg" -o "logo-${look%%:*}.svg"
  rsvg-convert -w 1680 "$TMP/logo.svg" -o "logo-${look%%:*}.png"
done
echo "made the icons and logos"

# All of it at a glance.
swatches=""; x=60
for c in Ink:#1b2a41 Gold:#e0a93b Sky:#5b9bd0 Cream:#f8efdc Paper:#faf7f0 Ember:#b5483a; do
  swatches+="<rect x='$x' y='590' width='180' height='90' rx='16' fill='${c#*:}' stroke='#1b2a41' stroke-opacity='.12'/><text x='$x' y='712' font-weight='600'>${c%%:*}</text><text x='$x' y='736' fill='#6b6658'>${c#*:}</text>"
  x=$((x + 200))
done
small 64 20 1 "$TMP/64s.png"
cp icon.png icon-mac.png logo-on-light.png logo-on-dark.png mark.svg mark-on-light.svg "$TMP"
cat > "$TMP/kit.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1300 780" font-family="Avenir Next" font-size="18" fill="#1b2a41">
  <rect width="1300" height="780" fill="#faf7f0"/>
  <image x="10" y="10" width="560" height="560" xlink:href="icon-mac.png"/>
  <image x="600" y="60" width="640" height="137" xlink:href="logo-on-light.png"/>
  <rect x="600" y="220" width="640" height="150" rx="20" fill="#1b2a41"/><image x="610" y="227" width="620" height="133" xlink:href="logo-on-dark.png"/>
  <image x="600" y="410" width="128" height="128" xlink:href="icon.png"/><image x="752" y="474" width="64" height="64" xlink:href="icon.png"/>
  <image x="840" y="506" width="32" height="32" xlink:href="64s.png"/><image x="896" y="522" width="16" height="16" xlink:href="64s.png"/>
  <image x="960" y="410" width="128" height="128" xlink:href="mark-on-light.svg"/>
  <rect x="1112" y="410" width="128" height="128" rx="20" fill="#1b2a41"/><image x="1122" y="420" width="108" height="108" xlink:href="mark.svg"/>
  $swatches
</svg>
SVG
rsvg-convert -w 2600 "$TMP/kit.svg" -o kit.png
