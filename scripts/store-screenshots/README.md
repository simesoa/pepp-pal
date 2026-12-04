# Store screenshots & listing assets (local-only tooling)

Nothing here is imported by the app or shipped in any build. It renders the **real, unmodified screens**
(the web export, via react-native-web) against a **mock Supabase backend** with fake data, then composes
captioned Sunroom marketing frames and brand assets.

| File | Purpose |
|---|---|
| `server.mjs` | Serves the web export **and** emulates the Supabase slice the app uses (GoTrue, PostgREST, RPCs, Realtime websocket incl. "partner is typing"). One origin, no app changes. Scenarios: `chat`, `chat-empty`, `waiting`, `reveal`, `onboarding`. |
| `capture.sh` | Builds the web export pointed at the mock server, then drives Chromium (`ao browser` = `agent-browser`) with viewport emulation for exact-size raw captures, light + dark. |
| `frame.html`, `frames.sh` | Compose captioned marketing frames and lay out the final folders. Captions live in the `SHOTS` table in `frames.sh` (from `docs/assets/screenshot-copy.md`; new captions are marked there). |
| `icons.html`, `make-assets.sh` | Generate app icon (1024, no alpha), adaptive foreground, splash, favicon, Play 512 icon and 1024x500 feature graphic with headless Chromium. |
| `check-assets.py` | Validates `assets/*.png` against store rules (size, no alpha, adaptive safe zone). |

## Regenerate

Needs `npm install --legacy-peer-deps --ignore-scripts`, `chromium`, `agent-browser` (or `ao browser`), Python 3 + Pillow. Port 8099 must be free.

```bash
WORK=/tmp/pennpal-store-work
bash scripts/store-screenshots/make-assets.sh $WORK/assets       # icons, splash, Play graphics
bash scripts/store-screenshots/capture.sh     $WORK              # ~8 min/profile; ONLY=ios69, SKIP_BUILD=1 supported
bash scripts/store-screenshots/frames.sh      $WORK ./store-out  # framed + raw, organised by store/size
python3 scripts/store-screenshots/check-assets.py assets
```

Profiles (CSS px x DPR = output px): iPhone 6.9" 440x956@3 = 1320x2868; iPhone 6.1" 402x874@3 = 1206x2622
(Apple's currently *required* set); iPhone 6.5" 428x926@3 = 1284x2778; Android phone 360x800@3 = 1080x2400 raw,
framed on a 1080x1920 canvas. All data is fake (`student@example.edu`, `support@example.com`, fixed UUIDs).

To swap the brand assets into the app: copy `icon.png`, `adaptive-icon.png`, `splash.png`, `favicon.png` from
`make-assets.sh` output into `assets/` (adaptive icon background in `app.json` is `#6A48F0`).

## Caveats

- Captures are **web renders** of the native screens (react-native-web in Chromium), not simulator/device
  screenshots: no iOS status bar/Dynamic Island, no native font/safe-area rendering differences. App Store
  Connect accepts them, but replace with simulator captures if exact native chrome is wanted.
- Chat timestamps are pinned to 15:xx UTC; the browser timezone shifts what is displayed.
