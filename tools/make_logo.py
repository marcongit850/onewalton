"""Turn assets/logo-original.png into transparent logo.webp, favicon.png, og.png in site/.
Flood-fills the off-white background from the image edges (tolerance), keeps outline."""
import sys
from collections import deque
from PIL import Image, ImageDraw, ImageFilter
src = "assets/logo-original.png"
im = Image.open(src).convert("RGBA")
W, H = im.size
px = im.load()
# background colour = median of corner pixels
corners = [px[0,0], px[W-1,0], px[0,H-1], px[W-1,H-1]]
bg = tuple(sorted(c[i] for c in corners)[1] for i in range(3))
TOL = 38
def near(p):
    return abs(p[0]-bg[0])+abs(p[1]-bg[1])+abs(p[2]-bg[2]) <= TOL*3 // 1 and min(p[:3]) > 200
seen = bytearray(W*H)
q = deque()
for x in range(W):
    for y in (0, H-1): q.append((x,y))
for y in range(H):
    for x in (0, W-1): q.append((x,y))
while q:
    x,y = q.popleft()
    if x<0 or y<0 or x>=W or y>=H: continue
    i = y*W+x
    if seen[i]: continue
    if not near(px[x,y]): continue
    seen[i] = 1
    q.extend(((x+1,y),(x-1,y),(x,y+1),(x,y-1)))
mask = Image.new("L", (W,H), 255)
mp = mask.load()
for y in range(H):
    for x in range(W):
        if seen[y*W+x]: mp[x,y] = 0
# soften edge by 1px so no halo
mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
im.putalpha(mask)
bbox = im.getbbox()
im = im.crop(bbox)
logo = im.copy()
logo.thumbnail((900, 900))
logo.save("site/logo.webp", "WEBP", quality=88, method=6)
logo.save("site/logo.png", optimize=True)
# favicon: square pad
s = max(im.size)
sq = Image.new("RGBA", (s,s), (0,0,0,0)); sq.paste(im, ((s-im.width)//2, (s-im.height)//2))
sq.resize((192,192), Image.LANCZOS).save("site/favicon.png", optimize=True)
# og image 1200x630 on cream
og = Image.new("RGB", (1200,630), (251,243,224))
l2 = im.copy(); l2.thumbnail((1100, 580))
og.paste(l2, ((1200-l2.width)//2, (630-l2.height)//2), l2)
og.save("site/og.png", optimize=True)
print("ok", bg, im.size)
