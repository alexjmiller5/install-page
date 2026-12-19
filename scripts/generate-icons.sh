#!/usr/bin/env bash
# Render the search, tab, and homescreen icons from one SVG - no dependencies
# beyond macOS's sips. Run after changing
# src/lib/assets/favicon.svg:
#
#   scripts/generate-icons.sh [background-color] [glyph-scale]
#
# Writes static/icon-192.png, static/icon-512.png, static/apple-touch-icon.png
# (180): full-bleed squares (iOS masks its own corners) with the favicon on a
# solid background, scaled to `glyph-scale` of the canvas (default 0.62, for a
# bare glyph that needs breathing room). A favicon that is already a square
# tile wants `1` plus the tile's own color as the background, so the corners
# the tile rounds off blend instead of showing a white sliver.
#
# Use an unconditional palette so the generated PNG is independent of appearance.
set -euo pipefail
cd "$(dirname "$0")/.."
BG="${1:-#ffffff}"
SCALE="${2:-0.62}"
FAVICON=src/lib/assets/favicon.svg
[ -f "$FAVICON" ] || { echo "no $FAVICON" >&2; exit 1; }

tmp="$(mktemp -d)"
trap 'rm -f "$tmp/icon.svg" "$tmp/icon.png"; rmdir "$tmp"' EXIT
# Nest the favicon (any viewBox) into a square canvas via <svg> inside <svg>;
# the inner element scales to the box and centers itself.
box=$(awk -v s="$SCALE" 'BEGIN{printf "%d", 512 * s}')
off=$(awk -v b="$box" 'BEGIN{printf "%d", (512 - b) / 2}')
# Strip the root's fixed width/height so the nested <svg> scales to the box
# (a fixed size would win and render the glyph at its native pixel size).
inner="$(ICON_BOX="$box" ICON_OFFSET="$off" perl -0pe '
  s/<\?xml[^>]*>//;
  s/(<svg\b[^>]*?)\s(?:width|height)="[^"]*"/$1/;
  s/(<svg\b[^>]*?)\s(?:width|height)="[^"]*"/$1/;
  s/<svg\b/<svg x="$ENV{ICON_OFFSET}" y="$ENV{ICON_OFFSET}" width="$ENV{ICON_BOX}" height="$ENV{ICON_BOX}"/;
' "$FAVICON")"
cat > "$tmp/icon.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="$BG"/>
  $inner
</svg>
SVG

sips -s format png "$tmp/icon.svg" --out "$tmp/icon.png" >/dev/null
for size in 512 192 180; do
  case $size in
    180) out=static/apple-touch-icon.png ;;
    *) out=static/icon-$size.png ;;
  esac
  sips -z "$size" "$size" "$tmp/icon.png" --out "$out" >/dev/null
  echo "wrote $out ($(sips -g pixelWidth "$out" | awk '/pixelWidth/{print $2}')px)"
done
