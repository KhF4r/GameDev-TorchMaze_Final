#!/usr/bin/env python3
"""Atlas HD Kroyte: potong Flashlight_Raincoat_Sprite_Atlas.png TANPA diperkecil / dikuantisasi.
Keluaran: kroyte_hd_body.png (badan, alpha penuh) + kroyte_hd_glow.png (cahaya, ADDITIF) + kroyte_hd.json
Dua gambar punya tata letak sama persis. Pakai: python3 make_kroyte_hd.py <atlas.png> <folder_out>"""
import sys, json, numpy as np, scipy.ndimage as ndi
from PIL import Image
SRC = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else '.'
im = np.array(Image.open(SRC).convert('RGB')).astype(np.float32); H, W, _ = im.shape
bg = np.array([23, 23, 23], np.float32); d = np.abs(im - bg).sum(2)
bl_, bn_ = ndi.label(d <= 24)
big = np.isin(bl_, [i for i, s in enumerate(ndi.sum(d <= 24, bl_, range(1, bn_ + 1)), 1) if s > 300])
nonbg = ~big
r, g, b = im[..., 0] / 255, im[..., 1] / 255, im[..., 2] / 255
mx, mn = im.max(2) / 255, im.min(2) / 255
sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0); dl = np.maximum(mx - mn, 1e-6)
hue = np.where(mx == r, ((g - b) / dl) % 6, np.where(mx == g, (b - r) / dl + 2, (r - g) / dl + 4)) * 60
glow = (hue >= 38) & (hue <= 72) & (sat >= .08) & (sat <= .70) & (mx > .14)       # cahaya senter (kuning pucat)
glow |= (mx > .8) & (sat < .30) & ((r - b) > .04)                                   # inti putih cahaya
glow |= (mx < .36) & (hue >= 35) & (hue <= 75) & (sat > .16) & (mx > .10)           # garis tepi cahaya (olive gelap)
body = nonbg & ~glow
# chip label biru -> bukan sprite
blue = (hue > 200) & (hue < 260) & (sat > .3) & (mx > .25)
chip = np.zeros((H, W), bool)
bl, _ = ndi.label(ndi.binary_dilation(blue, iterations=3))
for s_ in ndi.find_objects(bl):
    if (s_[1].stop - s_[1].start) > 60 and (s_[0].stop - s_[0].start) > 20:
        body[s_] = False; chip[s_] = True
chip = ndi.binary_dilation(chip, iterations=4)

def segs(y0, y1, x0, x1, gap=2, minw=18):
    col = body[y0:y1, x0:x1].sum(0) >= 5
    out, s0, miss, e = [], None, 0, 0
    for i, v in enumerate(col):
        if v:
            if s0 is None: s0 = i
            miss, e = 0, i
        elif s0 is not None:
            miss += 1
            if miss > gap:
                if e - s0 >= minw: out.append((x0 + s0, x0 + e + 1))
                s0 = None
    if s0 is not None and e - s0 >= minw: out.append((x0 + s0, x0 + e + 1))
    return out

R1, R2, R3, R4 = (20, 212), (215, 421), (421, 607), (607, 812)
GROUPS = [  # nama, jumlah, (baris, x0, x1), fps, loop
    ('run_right', 6, (R1, 280, 930), 11, True), ('run_left', 5, (R1, 930, W), 11, True),
    ('run_down', 5, (R2, 280, 930), 11, True), ('run_up', 5, (R2, 930, W), 11, True),
    ('turn_right_to_left', 7, (R3, 60, 925), 14, False), ('turn_left_to_right', 5, (R3, 925, W), 14, False),
    ('turn_down_to_up', 4, (R4, 20, 462), 10, False), ('idle', 4, (R4, 462, 912), 4, True),
    ('hurt', 2, (R4, 912, 1212), 8, False), ('die', 3, (R4, 1212, W), 5, False)]

packed = []
for name, cnt, ((y0, y1), x0, x1), fps, loop in GROUPS:
    sg = segs(y0, y1, x0, x1); assert len(sg) == cnt, (name, len(sg))
    bodyR = body[y0:y1, x0:x1]; hh, ww = bodyR.shape
    masks = []
    for (a_, b_) in sg:
        m = np.zeros((hh, ww), bool); lo_, hi_ = max(0, a_ - 2 - x0), min(ww, b_ + 2 - x0)
        m[:, lo_:hi_] = bodyR[:, lo_:hi_]
        lb, nn = ndi.label(ndi.binary_dilation(m, iterations=4))
        sizes = ndi.sum(m, lb, range(1, nn + 1)); m &= (lb == 1 + int(np.argmax(sizes))); masks.append(m)
    union = np.any(masks, axis=0)
    # cahaya = piksel non-latar bukan badan, per GUMPALAN; tiap gumpalan hanya milik frame yang disentuhnya
    gmask = nonbg[y0:y1, x0:x1] & ~union & ~chip[y0:y1, x0:x1]
    gl_lab, gn = ndi.label(ndi.binary_dilation(gmask, iterations=2) & ~union)
    edts = np.stack([ndi.distance_transform_edt(~m) for m in masks])
    reg0 = im[y0:y1, x0:x1]
    ga_all = ((reg0 - bg).clip(0, 255) * gmask[..., None]).max(2) / 232.0
    owner = np.full(gn + 1, -1)
    for bi in range(1, gn + 1):                       # pemilik = frame yang paling dekat dengan titik TERTERANG gumpalan (lensa)
        py_, px_ = ndi.maximum_position(ga_all, gl_lab, bi)
        dist = edts[:, py_, px_]; k_ = int(dist.argmin())
        owner[bi] = k_ if dist[k_] <= 16 else -1
    reg = im[y0:y1, x0:x1]
    items = []
    for k, m in enumerate(masks):
        gm = gmask & (owner[gl_lab] == k)
        gd = (reg - bg).clip(0, 255) * gm[..., None]; ga = gd.max(2) / 232.0; ga[ga < .03] = 0
        lbg, ng = ndi.label(ndi.binary_dilation(ga > .05, iterations=3))          # buang percikan/bintik kecil terpisah (jadi 'noise' saat cahaya diputar)
        if ng:
            szs = ndi.sum(ga > .05, lbg, range(1, ng + 1)); keep = np.isin(lbg, 1 + np.where(szs >= 90)[0])
            ga = ga * keep; gd = gd * keep[..., None]
        gd = ndi.gaussian_filter(gd, sigma=(1.4, 1.4, 0)); ga = gd.max(2) / 232.0; ga[ga < .03] = 0      # haluskan pola dither agar tidak moire saat diputar
        gcol = np.where(ga[..., None] > 0, gd / np.maximum(ga[..., None], 1e-3) + bg, 0)
        br = np.dstack([reg.clip(0, 255), m * 255]).astype(np.uint8)
        gr = np.dstack([gcol.clip(0, 255), ga.clip(0, 1) * 255]).astype(np.uint8)
        ys, xs = np.where(m); top = ys.min()
        hair = m[top:top + max(6, int((ys.max() - top) * .22))]; hx = np.where(hair.any(0))[0]
        items.append([br, gr, (hx.min() + hx.max()) / 2, ys.max()])
    piv_x = float(np.median([it[2] for it in items])); base_y = float(np.median([it[3] for it in items]))
    for i, (br, gr, hc, bt) in enumerate(items):
        al = (br[..., 3] > 0) | (gr[..., 3] > 6); ys, xs = np.where(al)
        x0_, x1_, y0_, y1_ = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        packed.append(dict(name=name, i=i, body=br[y0_:y1_, x0_:x1_], glow=gr[y0_:y1_, x0_:x1_], px=hc - x0_, py=base_y - y0_, fps=fps, loop=loop))   # x: pusat kepala frame INI; y: garis tanah bersama

# efek debu (5 frame) - alpha dari jarak ke latar, tanpa cahaya
fx = []
for (y0, x0, y1, x1) in [(910, 1164, 961, 1213), (909, 1214, 961, 1268), (896, 1268, 961, 1340), (901, 1345, 958, 1417), (917, 1419, 958, 1504)]:
    sub = im[y0 - 3:y1 + 3, x0 - 3:x1 + 3]; dd = np.abs(sub - bg).sum(2); a = np.clip((dd - 45) / 120, 0, 1)
    rg = np.dstack([sub.clip(0, 255), a * 255]).astype(np.uint8); ys, xs = np.where(a > 0)
    fx.append(rg[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
for i, f in enumerate(fx):
    packed.append(dict(name='dust', i=i, body=f, glow=np.zeros_like(f), px=f.shape[1] / 2, py=f.shape[0] - 2, fps=12, loop=False))

# shelf packing
AW = 2048; x = y = rowh = 0; pad = 2
for p in packed:
    h_, w_ = p['body'].shape[:2]
    if x + w_ + pad > AW: x, y, rowh = 0, y + rowh + pad, 0
    p['rect'] = [x, y, w_, h_]; x += w_ + pad; rowh = max(rowh, h_)
AH = y + rowh + pad
A_body = np.zeros((AH, AW, 4), np.uint8); A_glow = np.zeros((AH, AW, 4), np.uint8)
for p in packed:
    x_, y_, w_, h_ = p['rect']; A_body[y_:y_ + h_, x_:x_ + w_] = p['body']; A_glow[y_:y_ + h_, x_:x_ + w_] = p['glow']
Image.fromarray(A_body, 'RGBA').save(f'{OUT}/kroyte_hd_body.png'); Image.fromarray(A_glow, 'RGBA').save(f'{OUT}/kroyte_hd_glow.png')
anims = {}
for p in packed:
    a = anims.setdefault(p['name'], dict(fps=p['fps'], loop=p['loop'], frames=[]))
    ga = p['glow'][..., 3].astype(float) / 255; lens = None
    if ga.max() > .2:                                  # titik lensa = pusat piksel paling terang lapisan cahaya
        wgt = ga ** 6; yy, xx = np.mgrid[:ga.shape[0], :ga.shape[1]]
        lens = [round(float((xx * wgt).sum() / wgt.sum()), 1), round(float((yy * wgt).sum() / wgt.sum()), 1)]
    a['frames'].append(dict(rect=p['rect'], pivot=[round(float(p['px']), 1), round(float(p['py']), 1)], lens=lens))
# pilih frame idle untuk atas/bawah dari frame lari: kaki paling rapat = berdiri tegak
def feet_spread(p):
    al = p['body'][..., 3] > 0; ys = np.where(al.any(1))[0]; lo = al[int(ys[-1] - 0.14 * (ys[-1] - ys[0])):]
    xs = np.where(lo.any(0))[0]; return xs.max() - xs.min() if len(xs) else 999
idle_pick = {}
for key, anim, cand in (('down', 'run_down', [1, 2, 3]), ('up', 'run_up', [0, 1, 2, 3, 4])):
    fr = [p for p in packed if p['name'] == anim]
    idle_pick[key] = [anim, int(min(cand, key=lambda i: feet_spread(fr[i])))]
meta = dict(image_body='kroyte_hd_body.png', image_glow='kroyte_hd_glow.png', size=[AW, AH],
            note='Piksel NATIVE dari sprite sheet (tidak diperkecil). pivot = titik pijak kaki (x tengah kepala, garis tanah). Glow digambar ADITIF (lighter).',
            idle_pick=idle_pick,
            animations=anims)
json.dump(meta, open(f'{OUT}/kroyte_hd.json', 'w'), indent=1)
print('atlas', AW, AH, {k: len(v['frames']) for k, v in anims.items()})
