#!/usr/bin/env bash
# Capture the REAL app screens (web export rendered by Chromium via `ao browser` == agent-browser)
# against the local mock backend, at exact store pixel sizes.
#   bash scripts/store-screenshots/capture.sh [work-dir]     (default /tmp/pennpal-store-work)
#   ONLY=ios69 limits to one profile; NAMES='10-settings 06-chat' limits to those shots; SKIP_BUILD=1 reuses <work>/dist
# Output: <work>/raw/<profile>/<NN-name>-<light|dark>.png  (frameless, exact store size)
set -euo pipefail
cd "$(dirname "$0")/../.."
WORK="${1:-/tmp/pennpal-store-work}"
PORT=8099
BASE="http://localhost:$PORT"
AB="${AB:-agent-browser}"
mkdir -p "$WORK/raw" "$WORK/dist"

# 1. Web export with the Supabase client pointed at the mock server. RFC 2606 example domains replace the
#    unset launch config so no "TODO" placeholder text appears on screen.
if [ -z "${SKIP_BUILD:-}" ]; then
  EXPO_PUBLIC_SUPABASE_URL="$BASE" EXPO_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key \
    EXPO_PUBLIC_SUPPORT_EMAIL=support@example.com EXPO_PUBLIC_SITE_URL=https://example.com \
    npx expo export --platform web --clear --output-dir "$WORK/dist" >/dev/null
fi

# 2. Mock backend + static server.
node scripts/store-screenshots/server.mjs --port $PORT --dist "$WORK/dist" --work "$WORK" >"$WORK/server.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 30); do curl -sf "$BASE/__scenario/chat" >/dev/null && break; sleep 0.3; done

# profile CSS-w CSS-h DPR => pixels
#   ios69    440x956 @3 = 1320x2868  iPhone 6.9" (Dynamic Island, large)
#   ios61    402x874 @3 = 1206x2622  iPhone 6.1" (Dynamic Island, medium: Apple's REQUIRED set)
#   ios65    428x926 @3 = 1284x2778  iPhone 6.5" (Face ID, large)
#   android  360x800 @3 = 1080x2400  Play phone (2.22:1; Play allows up to 2.3:1)
PROFILES=("ios69 440 956 3" "ios61 402 874 3" "ios65 428 926 3" "android 360 800 3")
UID_ME=11111111-1111-4111-8111-111111111111
PAIR=33333333-3333-4333-8333-333333333333

seed() { # scheme signedIn onboarded
  $AB open "$BASE/favicon.ico" >/dev/null
  $AB eval "localStorage.clear(); const now=Math.floor(Date.now()/1000);
    if('$2'==='1') localStorage.setItem('sb-localhost-auth-token', JSON.stringify({access_token:'mock.x.sig',refresh_token:'r',token_type:'bearer',expires_in:86400,expires_at:now+86400,user:{id:'$UID_ME',aud:'authenticated',role:'authenticated',email:'student@example.edu',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}}));
    localStorage.setItem('pp.theme','$1');
    if('$3'==='1') localStorage.setItem('@pennpal:onboarding_completed:$UID_ME','1'); 'ok'" >/dev/null
}
clickText()  { $AB eval "(()=>{const els=[...document.querySelectorAll('[role=button],button,[tabindex],a')].filter(e=>e.textContent.trim()==='$1'); (els[els.length-1]||{click(){throw 'no $1'}}).click(); return 'clicked'})()" >/dev/null; }
clickLabel() { $AB eval "(()=>{const e=document.querySelector('[aria-label=\"$1\"]'); if(!e) throw 'no label $1'; e.click(); return 'ok'})()" >/dev/null; }

# shot <profile> <NN-name> <scheme> <scenario> <signedIn> <onboarded> <path> [prep-fn]
shot() {
  local prof=$1 name=$2 scheme=$3 scen=$4 signed=$5 onb=$6 route=$7 prep=${8:-}
  if [ -n "${NAMES:-}" ] && [[ " $NAMES " != *" $name "* ]]; then return 0; fi
  read -r _ w h sc <<<"$(printf '%s\n' "${PROFILES[@]}" | grep "^$prof ")"
  mkdir -p "$WORK/raw/$prof"
  $AB set viewport "$w" "$h" "$sc" >/dev/null
  seed "$scheme" "$signed" "$onb"
  curl -s "$BASE/__scenario/$scen" >/dev/null
  $AB open "$BASE$route" >/dev/null
  sleep 3.5
  if [ -n "$prep" ]; then $prep; sleep 1.2; fi
  $AB screenshot "$WORK/raw/$prof/$name-$scheme.png" >/dev/null
  echo "captured $prof/$name-$scheme"
}

prep_signup()   { clickText 2028; }
prep_typing()   { for _ in 1 2 3; do curl -s "$BASE/__typing" >/dev/null; sleep 0.4; done; }
prep_menu()     { clickLabel "More options"; }
prep_crisis()   { clickLabel "Support"; }
prep_settings() { $AB eval "(()=>{const e=[...document.querySelectorAll('div,span')].find(x=>x.children.length===0&&/^Crisis resources\$/.test(x.textContent.trim())); e&&e.scrollIntoView({block:'center'}); return 'ok'})()" >/dev/null; }

for p in "${PROFILES[@]}"; do
  prof=${p%% *}
  if [ -n "${ONLY:-}" ] && [ "$prof" != "$ONLY" ]; then continue; fi
  for scheme in light dark; do
    shot "$prof" 01-welcome     "$scheme" chat       0 1 /welcome
    shot "$prof" 02-onboarding  "$scheme" onboarding 1 0 /onboarding
    shot "$prof" 03-signup      "$scheme" chat       0 1 /signup prep_signup
    shot "$prof" 04-waiting     "$scheme" waiting    1 1 /waiting
    shot "$prof" 05-starter     "$scheme" chat-empty 1 1 "/chat?pairId=$PAIR"
    shot "$prof" 06-chat        "$scheme" chat       1 1 "/chat?pairId=$PAIR" prep_typing
    shot "$prof" 07-reveal      "$scheme" reveal     1 1 "/reveal?pairId=$PAIR"
    shot "$prof" 08-safety-menu "$scheme" chat       1 1 "/chat?pairId=$PAIR" prep_menu
    shot "$prof" 09-crisis      "$scheme" chat       1 1 "/chat?pairId=$PAIR" prep_crisis
    shot "$prof" 10-settings    "$scheme" chat       1 1 /settings prep_settings
  done
done
echo "raw captures in $WORK/raw"
