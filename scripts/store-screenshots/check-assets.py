#!/usr/bin/env python3
"""Check assets/*.png against store rules.  python3 scripts/store-screenshots/check-assets.py [assets-dir]
Checks: iOS icon exactly 1024x1024 with NO alpha; adaptive foreground square, >=432px, transparent, with all
visible pixels inside the 66% central safe circle; splash large enough; favicon square.
Cannot be checked from files: app.json references, store review of artwork."""
import sys, math
from PIL import Image
d = sys.argv[1] if len(sys.argv) > 1 else 'assets'
ok = True
def rep(name, cond, msg):
    global ok; ok &= cond; print(('PASS ' if cond else 'FAIL ') + name + ': ' + msg)
ic = Image.open(f'{d}/icon.png')
rep('icon.png size', ic.size == (1024, 1024), f'{ic.size} (App Store needs 1024x1024)')
rep('icon.png alpha', ic.mode in ('RGB', 'L') or (ic.mode == 'RGBA' and ic.getextrema()[3] == (255, 255)), f'mode {ic.mode} (App Store rejects transparency)')
ad = Image.open(f'{d}/adaptive-icon.png').convert('RGBA')
rep('adaptive-icon size', ad.size[0] == ad.size[1] and ad.size[0] >= 432, f'{ad.size} (Expo recommends 1024x1024)')
w = ad.size[0]; r = 0.33 * w; cx = w / 2
alpha = ad.split()[3]; px = alpha.load(); worst = 0
for y in range(0, w, 2):
    for x in range(0, w, 2):
        if px[x, y] > 8: worst = max(worst, math.hypot(x - cx, y - cx))
rep('adaptive-icon safe zone', alpha.getbbox() is not None and worst <= r, f'farthest visible pixel {worst:.0f}px vs safe radius {r:.0f}px (66% circle)')
rep('adaptive-icon transparency', ad.getextrema()[3][0] == 0, 'foreground should be transparent around the mark')
sp = Image.open(f'{d}/splash.png')
rep('splash size', min(sp.size) >= 1024, f'{sp.size} (resizeMode contain on #1B1730; 1284x2778 recommended)')
fv = Image.open(f'{d}/favicon.png')
rep('favicon', fv.size[0] == fv.size[1] and fv.size[0] >= 32, f'{fv.size}')
sys.exit(0 if ok else 1)
