#!/usr/bin/env bash
# Generate brand assets (app icon, adaptive foreground, splash, favicon, Play icon,
# Play feature graphic) with headless Chromium. Needs: chromium, python3 + Pillow.
#   bash scripts/store-screenshots/make-assets.sh [out-dir]   (default /tmp/pennpal-store-work/assets)
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:-/tmp/pennpal-store-work/assets}"
SRC="$(mktemp -d)"; mkdir -p "$OUT" "$SRC/fonts"
cp scripts/store-screenshots/icons.html "$SRC/"
cp node_modules/@expo-google-fonts/bricolage-grotesque/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf "$SRC/fonts/Bricolage.ttf"
CHROME="${CHROME:-chromium}"
render() { # kind width height file mode
  "$CHROME" --headless --no-sandbox --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --default-background-color=00000000 --virtual-time-budget=4000 --window-size="$2,$3" \
    --screenshot="$SRC/$1.raw.png" "file://$SRC/icons.html?kind=$1" >/dev/null 2>&1
  python3 - "$SRC/$1.raw.png" "$OUT/$4" "$2" "$3" "$5" <<'PY'
import sys
from PIL import Image
src, dst, w, h, mode = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
im = Image.open(src).convert('RGBA').crop((0, 0, w, h))
if mode == 'rgba-opaque':       # Google Play hi-res icon must be a 32-bit PNG *with* alpha channel (fully opaque here)
    bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im); im = bg
elif mode == 'opaque':          # App Store icon / Play feature graphic must have NO alpha channel
    bg = Image.new('RGB', im.size, (255, 255, 255)); bg.paste(im, mask=im.split()[3]); im = bg
im.save(dst)
PY
}
render icon     1024 1024 icon.png          opaque
render adaptive 1024 1024 adaptive-icon.png alpha
render splash   1284 2778 splash.png        alpha
render favicon  48   48   favicon.png       alpha
render play     512  512  play-icon-512.png rgba-opaque
render feature  1024 500  play-feature-graphic-1024x500.png opaque
ls -l "$OUT"
