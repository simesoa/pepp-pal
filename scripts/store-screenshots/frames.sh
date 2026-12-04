#!/usr/bin/env bash
# Compose captioned Sunroom marketing frames from the raw captures and lay out the final store folders.
#   bash scripts/store-screenshots/frames.sh [work-dir] [out-dir]
# Run capture.sh and make-assets.sh first.
set -euo pipefail
cd "$(dirname "$0")/../.."
WORK="${1:-/tmp/pennpal-store-work}"
OUT="${2:-${AO_SESSION_ARTIFACTS_DIR:-$WORK/out}}"
PORT=8099; BASE="http://localhost:$PORT"; AB="${AB:-agent-browser}"
mkdir -p "$WORK/fonts" "$OUT"
cp scripts/store-screenshots/frame.html "$WORK/"
cp node_modules/@expo-google-fonts/bricolage-grotesque/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf "$WORK/fonts/Bricolage.ttf"
cp node_modules/@expo-google-fonts/nunito/500Medium/Nunito_500Medium.ttf "$WORK/fonts/Nunito-500.ttf"
cp node_modules/@expo-google-fonts/nunito/800ExtraBold/Nunito_800ExtraBold.ttf "$WORK/fonts/Nunito-800.ttf"
node scripts/store-screenshots/server.mjs --port $PORT --dist "$WORK/dist" --work "$WORK" >/dev/null 2>&1 &
SERVER=$!; trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 30); do curl -sf "$BASE/__scenario/chat" >/dev/null && break; sleep 0.3; done

# name | scheme | bg | fg | headline lines... | sub      ('|' = line break inside headline)
# Captions for 01,03,04,06,08,10 come from docs/assets/screenshot-copy.md; 02,05,07,09 are NEW copy for human review.
SHOTS=(
"01-welcome|light|#FFD84D|#26203A|One person.|Your whole college journey.|Anonymous. Honest. Matched by graduation year."
"02-onboarding|light|#FFC2D6|#26203A|One anonymous|classmate.|No names. No profiles. No feed."
"03-signup|light|#B8F0D2|#26203A|Your .edu email.|Your graduation year.|That’s how we match you.|No name. No photo. No profile to fill out."
"04-waiting|light|#E6DEFF|#26203A|Finding your|Penn Pal.|We’re looking for someone in your graduating class."
"05-starter|dark|#1B1730|#FFF3D1|Never stuck for|words.|Gentle prompts make saying hello easy."
"06-chat|dark|#6A48F0|#FFFFFF|Just talk.|No names. No photos. Just you, your Penn Pal, and the conversation."
"07-reveal|light|#FFD84D|#26203A|Meet at graduation,|only if you both choose.|Until then, you stay anonymous."
"08-safety-menu|light|#FFC2D6|#26203A|Your safety,|built in.|Report. Block. Leave. Every report reviewed within 24 hours."
"09-crisis|light|#B8F0D2|#26203A|Support,|one tap away.|Call or text 988, or text HOME to 741741, anytime."
"10-settings|dark|#1B1730|#FFF3D1|Anonymous until you’re ready.|Your rules.|Report conversations. Delete your account. Access crisis resources anytime."
)
# profile | folder | framed canvas W H
PROFS=(
"ios69|ios/iphone-6.9in-1320x2868|1320 2868"
"ios61|ios/iphone-6.1in-1206x2622|1206 2622"
"ios65|ios/iphone-6.5in-1284x2778|1284 2778"
"android|android/phone-1080x1920|1080 1920"
)
urlenc() { python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$1"; }
for p in "${PROFS[@]}"; do
  IFS='|' read -r prof dir wh <<<"$p"; read -r W H <<<"$wh"
  mkdir -p "$OUT/$dir/framed" "$OUT/$dir/raw-light" "$OUT/$dir/raw-dark"
  cp "$WORK"/raw/$prof/*-light.png "$OUT/$dir/raw-light/"; cp "$WORK"/raw/$prof/*-dark.png "$OUT/$dir/raw-dark/"
  $AB set viewport "$W" "$H" 1 >/dev/null
  for s in "${SHOTS[@]}"; do
    IFS='|' read -ra f <<<"$s"; name=${f[0]}; scheme=${f[1]}; bg=${f[2]}; fg=${f[3]}
    # Google Play allows max 8 phone screenshots: drop onboarding + starter prompts there.
    if [ "$prof" = android ] && [[ "$name" == 02-* || "$name" == 05-* ]]; then continue; fi
    n=${#f[@]}; sub=${f[$((n-1))]}; head=$(IFS='|'; echo "${f[*]:4:$((n-5))}")
    q="img=$(urlenc "raw/$prof/$name-$scheme.png")&h=$(urlenc "$head")&s=$(urlenc "$sub")&bg=$(urlenc "$bg")&fg=$(urlenc "$fg")&w=$W&hgt=$H"
    $AB open "$BASE/__work/frame.html?$q" >/dev/null
    $AB wait 1200 >/dev/null
    $AB screenshot "$OUT/$dir/framed/$name.png" >/dev/null
    echo "framed $dir/$name"
  done
done
mkdir -p "$OUT/android/play-graphics" "$OUT/icons"
cp "$WORK/assets/play-feature-graphic-1024x500.png" "$WORK/assets/play-icon-512.png" "$OUT/android/play-graphics/"
cp "$WORK/assets/"{icon,adaptive-icon,splash,favicon}.png "$OUT/icons/"
