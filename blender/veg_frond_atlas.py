"""Coconut palm frond atlas: renders 5 high-detail procedural fronds + a misc strip in Cycles.

Output: web/assets/veg/palm_frond_atlas.webp (sRGB albedo + alpha), palm_frond_atlas_n.jpg (glTF normal map),
        assets_src/veg/palm_frond_atlas.json (UV layout + leaflet envelopes, consumed by veg_palms.py)

Atlas layout (2048 x 2048, glTF uv):
  5 frond cells, 384 px wide, full height: rachis vertical at the cell centre, BASE AT THE BOTTOM, tip at top.
  misc strip x = 1920..2048:  v 0.00-0.35 inflorescence (flower stalk), 0.35-0.60 fibrous leaf-sheath net,
                              0.60-0.80 green petiole bark, 0.80-1.00 dead petiole bark.
Leaflets are rendered laterally squashed (factor k per cell) so a 1 m leaflet fits the cell; the palm mesh
un-squashes them (see json 'k'), which three.js' cotangent-frame normal mapping handles correctly.

Run: /tmp/claude-0/bpyvenv/bin/python blender/veg_frond_atlas.py [--preview]
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

import veg_bl as B  # noqa: E402
from veg_common import (MB, OUT, SRC, dilate_rgb, encode_normals, lin2srgb, normalize, rgb255, save_image,  # noqa: E402
                        smoothstep, srgb2lin)

PREVIEW = '--preview' in sys.argv
RES = 1024 if PREVIEW else 2048
WORLD = 5.0                      # atlas covers 5 x 5 m of render space
PXM = 2048 / WORLD               # pixels per metre at full res
CELL_PX = 384
NCELL = 5
MISC_X0 = NCELL * CELL_PX        # 1920
L_ATLAS = 4.90                   # frond length drawn in a cell (base at y=0.05, tip at 4.95)
Y0 = 0.05

VARIANTS = [
    dict(name='green_a', seed=11, base=(80, 102, 28), hue=0.10, rachis=(170, 168, 80), tip=(118, 92, 55),
         tip_p=0.45, tip_len=0.07, broken=0.05, missing=0.02, yellow=0.03, n=54, lmax=1.08, wmax=0.038,
         ang=(66, 56, 42), age='mature'),
    dict(name='green_b', seed=23, base=(72, 96, 30), hue=0.12, rachis=(162, 164, 84), tip=(110, 88, 56),
         tip_p=0.6, tip_len=0.10, broken=0.14, missing=0.07, yellow=0.06, n=52, lmax=1.02, wmax=0.037,
         ang=(68, 58, 44), age='mature'),
    dict(name='young', seed=37, base=(108, 132, 38), hue=0.08, rachis=(178, 178, 90), tip=(140, 120, 66),
         tip_p=0.15, tip_len=0.04, broken=0.0, missing=0.0, yellow=0.02, n=58, lmax=0.95, wmax=0.034,
         ang=(52, 44, 34), age='young'),
    dict(name='yellow', seed=41, base=(160, 136, 58), hue=0.10, rachis=(184, 152, 74), tip=(112, 82, 50),
         tip_p=0.85, tip_len=0.16, broken=0.14, missing=0.07, yellow=0.0, n=52, lmax=1.02, wmax=0.036,
         ang=(70, 60, 46), age='old', green_mix=0.3),
    dict(name='dead', seed=53, base=(124, 102, 76), hue=0.10, rachis=(148, 126, 98), tip=(92, 72, 52),
         tip_p=0.6, tip_len=0.2, broken=0.3, missing=0.12, yellow=0.0, n=56, lmax=0.95, wmax=0.02,
         ang=(55, 46, 34), age='dead', curl=True),
]


def interp(q, xs, ys):
    return np.interp(q, xs, ys)


# ---------------------------------------------------------------------------------------------
def build_frond(v):
    """Returns (leaf_mb, leaf_attrs, rachis_mb, rachis_attrs, envelope) in frond space (x lateral, y along, z up)."""
    rng = np.random.default_rng(v['seed'])
    L = L_ATLAS
    s0 = 0.21
    leaf = MB(); rach = MB()
    lP, lQ, lT, lM = [], [], [], []   # extra attrs per vertex: P (u,t,tipStart,rnd), Tip colour, Mid colour
    base = np.array(rgb255(*v['base']))
    tipc = np.array(rgb255(*v['tip']))
    rachc = np.array(rgb255(*v['rachis']))
    yel = np.array(rgb255(196, 172, 70))
    pts_all = []
    for side in (-1, 1):
        n = v['n']
        qs = np.linspace(0, 1, n) + rng.normal(0, 0.18 / n, n)
        qs = np.clip(np.sort(qs), 0, 1)
        for q in qs:
            if rng.random() < v['missing']:
                continue
            s = s0 + q * (0.985 - s0)
            ll = v['lmax'] * interp(q, [0, 0.12, 0.42, 0.72, 0.92, 1.0], [0.52, 0.78, 1.0, 0.82, 0.48, 0.28])
            ll *= rng.uniform(0.9, 1.07)
            ang = math.radians(interp(q, [0, 0.5, 1], v['ang']) + rng.normal(0, 3.5 if not v.get('curl') else 9))
            w = v['wmax'] * interp(q, [0, 0.4, 1], [0.8, 1.0, 0.7]) * rng.uniform(0.85, 1.1)
            tbreak = 1.0
            if rng.random() < v['broken']:
                tbreak = rng.uniform(0.35, 0.85)
            nseg = 18
            t = np.linspace(0, tbreak, nseg + 1)
            bend = math.radians(rng.uniform(4, 12)) * (1.6 if v.get('curl') else 1)
            a = ang - bend * t ** 1.5           # leaflets sweep slightly toward the tip
            if v.get('curl'):
                a = a + rng.normal(0, 0.15) * t ** 2
            d = np.stack([side * np.sin(a), np.cos(a)], 1)
            seg = ll / nseg
            c = np.zeros((nseg + 1, 2))
            c[0] = (side * 0.012, s * L)
            for i in range(1, nseg + 1):
                c[i] = c[i - 1] + d[i - 1] * seg * (tbreak if tbreak < 1 else 1.0)
            wt = w * np.minimum(1.0, 0.42 + 3.2 * t) * np.clip(1 - t ** 2.3, 0, 1) ** 0.75
            if tbreak < 1:
                wt[-1] = wt[-2] * 0.7  # ragged broken end
            if v.get('curl'):
                wt *= rng.uniform(0.6, 1.0)
            perp = np.stack([-d[:, 1], d[:, 0]], 1) * side
            z0 = rng.uniform(0.0, 0.012)
            fold = 0.28
            cols = []
            for k, (off, zf) in enumerate(((-1, fold), (0, 0.0), (1, fold))):
                xy = c + perp * (wt * off)[:, None]
                z = z0 + wt * zf * (1.0 if not v.get('curl') else 1.8) + 0.004 * t
                cols.append(np.column_stack([xy, z]))
            P = np.stack(cols, 1)  # (nseg+1, 3, 3)
            uv = np.stack(np.broadcast_arrays(np.array([0.0, 0.5, 1.0])[None, :], t[:, None] / max(tbreak, 1e-3)), -1)
            # colour
            jit = rng.uniform(0.82, 1.16)
            hue = rng.normal(0, v['hue'])
            col = base * jit * np.array([1 + hue, 1.0, 1 - hue * 0.5])
            if v.get('green_mix') and rng.random() < v['green_mix']:
                col = col * 0.6 + np.array(rgb255(110, 128, 45)) * 0.4
            if rng.random() < v['yellow']:
                col = col * 0.55 + yel * rng.uniform(0.3, 0.55)
            if v['age'] == 'old':
                # yellowing stronger toward tip of frond
                col = col * (0.85 + 0.3 * q)
            tip_start = 2.0
            if rng.random() < v['tip_p']:
                tip_start = 1.0 - rng.exponential(v['tip_len'])
            if tbreak < 1:
                tip_start = min(tip_start, 1.0 - rng.uniform(0.04, 0.12))
            mid = np.clip(col * np.array([1.45, 1.35, 0.95]) + np.array(rgb255(30, 28, 0)) * 0.6, 0, 1)
            tcol = tipc * rng.uniform(0.75, 1.2)
            k_ = P.shape[0] * P.shape[1]
            leaf.grid(P, uv, np.tile(np.append(col, 1), (k_, 1)), N=None, face=(0, 0, 1))
            lP.append(np.column_stack([uv.reshape(-1, 2), np.full(k_, tip_start), np.full(k_, rng.random())]))
            lT.append(np.tile(np.append(tcol, 1), (k_, 1)))
            lM.append(np.tile(np.append(mid, 1), (k_, 1)))
            pts_all.append(P.reshape(-1, 3))
    # rachis: half-round strip, wide petiole at base
    ns = 120
    s = np.linspace(0, 1, ns)
    rw = interp(s, [0, s0, 0.5, 1.0], [0.05, 0.028, 0.016, 0.003])
    th = np.linspace(math.pi, 0, 9)
    P = np.zeros((ns, len(th), 3))
    P[:, :, 0] = rw[:, None] * np.cos(th)[None, :]
    P[:, :, 1] = s[:, None] * L
    P[:, :, 2] = 0.02 + rw[:, None] * np.sin(th)[None, :] * 0.7
    uv = np.stack(np.broadcast_arrays(np.linspace(0, 1, len(th))[None, :], s[:, None]), -1)
    rc = np.tile(np.append(rachc, 1), (P.shape[0] * P.shape[1], 1))
    rach.grid(P, uv, rc, face=(0, 0, 1))
    rP = np.column_stack([uv.reshape(-1, 2), np.full(len(rc), 2.0), np.zeros(len(rc))])
    attrs_l = {'LP': np.concatenate(lP), 'Tip': np.concatenate(lT), 'Mid': np.concatenate(lM)}
    attrs_r = {'LP': rP, 'Tip': rc, 'Mid': rc}
    # envelope (max lateral extent per s bin, true metres)
    allp = np.concatenate(pts_all)
    bins = np.linspace(0, 1, 25)
    env = []
    for i in range(len(bins)):
        lo, hi = (bins[i] - 0.03) * L, (bins[i] + 0.03) * L
        m = (allp[:, 1] >= lo) & (allp[:, 1] <= hi)
        env.append(float(np.abs(allp[m, 0]).max()) if m.any() else 0.0)
    env = np.maximum(np.array(env), interp(bins, [0, s0, 0.5, 1.0], [0.05, 0.028, 0.016, 0.003]))
    return leaf, attrs_l, rach, attrs_r, env, s0


def leaf_material():
    nb = B.NB('leaflet')
    col = nb.attr('Col').outputs['Color']
    pa = nb.sep(nb.attr('LP').outputs['Color'])
    u, t, tip0 = pa[0], pa[1], pa[2]
    tipc = nb.attr('Tip').outputs['Color']
    mid = nb.attr('Mid').outputs['Color']
    pos = nb.position()
    nz = nb.noise(pos, scale=55.0, detail=4.0, rough=0.6)
    nz2 = nb.noise(pos, scale=7.0, detail=2.0)
    du = nb.math('ABSOLUTE', nb.math('SUBTRACT', u, 0.5))
    # midrib
    m = nb.math('SUBTRACT', 1.0, nb.smooth(0.02, 0.11, du))
    c = nb.mix(col, mid, nb.math('MULTIPLY', m, 0.75))
    # leaflet base (pulvinus) yellowish
    c = nb.mix(c, mid, nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smooth(0.0, 0.06, t)), 0.6))
    # veins + mottling
    vein = nb.math('SINE', nb.math('MULTIPLY', u, 44.0))
    shade = nb.math('ADD', nb.math('ADD', 1.0, nb.math('MULTIPLY', vein, 0.035)),
                    nb.math('MULTIPLY', nb.math('SUBTRACT', nz, 0.5), 0.22))
    shade = nb.math('ADD', shade, nb.math('MULTIPLY', nb.math('SUBTRACT', nz2, 0.5), 0.16))
    shade = nb.math('MULTIPLY', shade, nb.math('SUBTRACT', 1.0, nb.math('MULTIPLY', nb.smooth(0.36, 0.5, du), 0.14)))
    c = nb.mul_rgb(c, nb.comb(shade, shade, shade))
    # necrotic tip with darker border
    tt = nb.math('ADD', t, nb.math('MULTIPLY', nb.math('SUBTRACT', nz, 0.5), 0.06))
    f = nb.smooth(nb.math('SUBTRACT', tip0, 0.012), nb.math('ADD', tip0, 0.012), tt)
    c = nb.mix(c, nb.mul_rgb(tipc, nb.comb(nb.math('ADD', 0.85, nb.math('MULTIPLY', nz, 0.3)), 1.0, 1.0)), f)
    edge = nb.math('MULTIPLY', nb.math('SUBTRACT', 1.0, nb.smooth(0.0, 0.03, nb.math('ABSOLUTE', nb.math('SUBTRACT', tt, tip0)))), 0.45)
    c = nb.mul_rgb(c, nb.comb(nb.math('SUBTRACT', 1.0, edge), nb.math('SUBTRACT', 1.0, edge), nb.math('SUBTRACT', 1.0, edge)))
    return nb.emit(c)


def plain_material(name, stripes=0.0, stripe_scale=300.0):
    nb = B.NB(name)
    col = nb.attr('Col').outputs['Color']
    pos = nb.position()
    nz = nb.noise(pos, scale=40.0, detail=3.0)
    sh = nb.math('ADD', 0.9, nb.math('MULTIPLY', nz, 0.2))
    if stripes:
        # long fibres along y: high frequency noise stretched in y
        vec = nb.vmath('MULTIPLY', pos, (stripe_scale, 4.0, 1.0))
        st = nb.noise(vec, scale=1.0, detail=2.0)
        sh = nb.math('MULTIPLY', sh, nb.math('ADD', 1.0 - stripes * 0.5, nb.math('MULTIPLY', st, stripes)))
    pa = nb.sep(nb.attr('LP').outputs['Color'])
    du = nb.math('ABSOLUTE', nb.math('SUBTRACT', pa[0], 0.5))
    sh = nb.math('MULTIPLY', sh, nb.math('SUBTRACT', 1.0, nb.math('MULTIPLY', nb.smooth(0.25, 0.5, du), 0.25)))
    return nb.emit(nb.mul_rgb(col, nb.comb(sh, sh, sh)))


def height_fn(nb):
    pa = nb.sep(nb.attr('LP').outputs['Color'])
    u = pa[0]
    vein = nb.math('SINE', nb.math('MULTIPLY', u, 44.0))
    du = nb.math('ABSOLUTE', nb.math('SUBTRACT', u, 0.5))
    rib = nb.math('SUBTRACT', 1.0, nb.smooth(0.0, 0.08, du))
    return nb.math('ADD', nb.math('MULTIPLY', vein, 0.15), nb.math('MULTIPLY', rib, -0.6))


# ---------------------------------------------------------------------------------------------
def build_misc(rng):
    """Misc strip objects placed in atlas world coordinates. Returns list of (mb, attrs, kind)."""
    x0 = MISC_X0 / PXM
    w = (2048 - MISC_X0) / PXM          # 0.3125 m
    out = []

    def vtop(v):  # glTF v -> world y
        return WORLD * (1 - v)
    # --- inflorescence (v 0.00-0.35): render space x squashed by 0.5
    k = 0.5
    cx = x0 + w / 2
    yb, yt = vtop(0.35) + 0.04, vtop(0.0) - 0.03
    H = yt - yb
    inf = MB(); infA = []
    cream = np.array(rgb255(226, 196, 112)); orange = np.array(rgb255(214, 160, 70)); grn = np.array(rgb255(170, 170, 80))

    def strand(p0, d0, length, r0, r1, col, curve, nseg=14):
        pts = [np.array(p0, float)]
        d = np.array(d0, float)
        for i in range(nseg):
            d = normalize(d + np.array([curve, 0, 0]) * 0.12)
            pts.append(pts[-1] + d * length / nseg)
        pts = np.array(pts)
        tt = np.linspace(0, 1, len(pts))
        rad = r0 + (r1 - r0) * tt
        th = np.linspace(math.pi, 0, 5)
        T = normalize(np.gradient(pts, axis=0))
        side = normalize(np.cross(T, [0, 0, 1]))
        P = pts[:, None, :] + side[:, None, :] * (rad[:, None] * np.cos(th)[None, :])[..., None] + \
            np.array([0, 0, 1.0])[None, None, :] * (rad[:, None] * np.sin(th)[None, :] * 0.8)[..., None]
        uv = np.stack(np.broadcast_arrays(np.linspace(0, 1, 5)[None, :], tt[:, None]), -1)
        c = np.tile(np.append(col, 1), (P.shape[0] * P.shape[1], 1))
        inf.grid(P, uv, c, face=(0, 0, 1))
        infA.append(np.column_stack([uv.reshape(-1, 2), np.full(len(c), 2.0), np.zeros(len(c))]))
        return pts
    main = strand((cx, yb, 0.03), (0, 1, 0), H * 0.55, 0.012, 0.007, grn * 0.9, 0.0)
    for i in range(26):
        tt = rng.uniform(0.15, 1.0)
        p0 = main[int(tt * (len(main) - 1))].copy()
        sgn = -1 if i % 2 else 1
        ang = rng.uniform(0.05, 0.5) * sgn
        d0 = (math.sin(ang), math.cos(ang), 0)
        ln = rng.uniform(0.35, 0.62) * H * (1.15 - tt * 0.4)
        col = cream * rng.uniform(0.85, 1.1) if rng.random() < 0.7 else orange * rng.uniform(0.85, 1.05)
        pts = strand(p0, d0, ln, 0.0045, 0.002, col, sgn * rng.uniform(0.0, 0.25), 12)
        # small female flowers (buttons) near the base of some strands
        if rng.random() < 0.5:
            for j in range(rng.integers(1, 3)):
                q = pts[int(rng.uniform(0.05, 0.3) * (len(pts) - 1))]
                ang_ = np.linspace(0, 2 * math.pi, 9)
                rr = 0.011
                ring = np.column_stack([q[0] + np.cos(ang_) * rr, q[1] + np.sin(ang_) * rr, np.full(9, q[2] + 0.008)])
                Pn = np.vstack([[q[0], q[1], q[2] + 0.016], ring])
                I = [[0, 1 + a, 2 + a] for a in range(8)]
                inf.add(Pn, I, np.zeros((10, 2)) + 0.5, np.tile(np.append(grn * 1.1, 1), (10, 1)), face=(0, 0, 1))
                infA.append(np.column_stack([np.full((10, 2), 0.5), np.full(10, 2.0), np.zeros(10)]))
        # male flowers: tiny bumps along strands (as short cross strips)
        for q in pts[3::2]:
            Pn = np.array([[q[0] - 0.006, q[1] - 0.004, q[2] + 0.006], [q[0] + 0.006, q[1] - 0.004, q[2] + 0.006],
                           [q[0] + 0.004, q[1] + 0.006, q[2] + 0.007], [q[0] - 0.004, q[1] + 0.006, q[2] + 0.007]])
            inf.add(Pn, [[0, 1, 2], [0, 2, 3]], np.full((4, 2), 0.5), np.tile(np.append(cream * 1.08, 1), (4, 1)), face=(0, 0, 1))
            infA.append(np.column_stack([np.full((4, 2), 0.5), np.full(4, 2.0), np.zeros(4)]))
    Pi, Ni, UVi, Ci, Ii = inf.arrays()
    Pi[:, 0] = cx + (Pi[:, 0] - cx) * k
    inf2 = MB(); inf2.add(Pi, Ii, UVi, Ci, None, orient=False, face=(0, 0, 1))
    out.append((inf2, {'LP': np.concatenate(infA)}, 'plain'))

    # --- fibrous sheath net (v 0.35-0.60)
    yb, yt = vtop(0.60) + 0.01, vtop(0.35) - 0.01
    sh = MB(); shA = []
    for i in range(330):
        ang = math.radians(rng.choice([-1, 1]) * rng.uniform(20, 42) + rng.normal(0, 4))
        L = rng.uniform(0.4, 1.4)
        cxx = x0 + rng.uniform(-0.1, w + 0.1)
        cyy = rng.uniform(yb, yt)
        d = np.array([math.sin(ang), math.cos(ang)])
        p0 = np.array([cxx, cyy]) - d * L / 2
        n = 10
        tt = np.linspace(0, 1, n)
        c = p0[None, :] + d[None, :] * (tt * L)[:, None] + np.array([1, 0]) * (np.sin(tt * 7 + i) * 0.004)[:, None]
        wdt = rng.uniform(0.003, 0.009)
        perp = np.array([-d[1], d[0]])
        z = rng.uniform(0, 0.02)
        P = np.stack([np.column_stack([c + perp * wdt * o, np.full(n, z)]) for o in (-1, 1)], 1)
        # clip to strip
        P[:, :, 0] = np.clip(P[:, :, 0], x0 + 0.002, x0 + w - 0.002)
        P[:, :, 1] = np.clip(P[:, :, 1], yb, yt)
        col = np.array(rgb255(*rng.choice([(122, 92, 62), (150, 118, 80), (96, 72, 50), (168, 140, 100)]))) * rng.uniform(0.85, 1.1)
        uv = np.stack(np.broadcast_arrays(np.array([0.3, 0.7])[None, :], tt[:, None]), -1)
        sh.grid(P, uv, np.tile(np.append(col, 1), (2 * n, 1)), face=(0, 0, 1))
        shA.append(np.column_stack([uv.reshape(-1, 2), np.full(2 * n, 2.0), np.zeros(2 * n)]))
    # backing membrane (partial, ragged) for denser look
    out.append((sh, {'LP': np.concatenate(shA)}, 'fibre'))

    # --- petiole textures (opaque) v 0.60-0.80 green, 0.80-1.00 dead
    for (va, vb, cA, cB) in ((0.60, 0.80, (150, 156, 74), (122, 130, 60)), (0.80, 1.0, (150, 128, 98), (110, 92, 70))):
        yb_, yt_ = vtop(vb) - 0.02, vtop(va) + 0.02
        pm = MB(); pA = []
        nx = 40
        xs = np.linspace(x0 - 0.01, x0 + w + 0.01, nx)
        ys = np.linspace(yb_, yt_, 6)
        P = np.stack(np.meshgrid(xs, ys), -1)
        P = np.concatenate([P, np.zeros(P.shape[:2] + (1,))], -1)
        uu = (xs - x0) / w
        uv = np.stack(np.broadcast_arrays(uu[None, :], np.linspace(0, 1, 6)[:, None]), -1)
        col = np.empty(P.shape[:2] + (4,))
        tcol = np.array([rgb255(*cA) if rng.random() < 0.5 else rgb255(*cB) for _ in range(nx)])
        col[..., :3] = tcol[None, :, :] * rng.uniform(0.9, 1.1, (1, nx, 1))
        col[..., 3] = 1
        pm.grid(P, uv, col, face=(0, 0, 1))
        pA.append(np.column_stack([np.full((P.shape[0] * P.shape[1]), 0.5), uv.reshape(-1, 2)[:, 1], np.full(P.shape[0] * P.shape[1], 2.0), np.zeros(P.shape[0] * P.shape[1])]))
        out.append((pm, {'LP': np.concatenate(pA)}, 'stripes'))
    return out


def main():
    B.reset()
    sc = B.cycles((RES, RES), samples=16)
    leafmat = leaf_material()
    rachmat = plain_material('rachis', stripes=0.25, stripe_scale=400.0)
    plainmat = plain_material('plain')
    stripemat = plain_material('stripes', stripes=0.5, stripe_scale=600.0)
    meta = {'size': 2048, 'frond_length_m': L_ATLAS, 'cells': [], 'misc': {
        'inflorescence': {'u': [MISC_X0 / 2048, 1.0], 'v': [0.0, 0.35]},
        'sheath': {'u': [MISC_X0 / 2048, 1.0], 'v': [0.35, 0.60]},
        'petiole_green': {'u': [MISC_X0 / 2048, 1.0], 'v': [0.60, 0.80]},
        'petiole_dead': {'u': [MISC_X0 / 2048, 1.0], 'v': [0.80, 1.0]}}}
    cell_half = CELL_PX / 2 / PXM            # metres of render space
    for i, v in enumerate(VARIANTS):
        leaf, la, rach, ra, env, s0 = build_frond(v)
        maxlat = float(env.max())
        k = min(1.0, (cell_half - 0.012) / maxlat)
        cx = (i * CELL_PX + CELL_PX / 2) / PXM
        for mb, at, mat, nm in ((leaf, la, leafmat, 'leaf'), (rach, ra, rachmat, 'rachis')):
            P, N, UV, C, I = mb.arrays()
            P = P.copy()
            P[:, 0] = cx + P[:, 0] * k
            P[:, 1] = P[:, 1] + Y0
            # mesh_obj expects three-space; we build directly in blender space
            ob = B.mesh_obj(f'{v["name"]}_{nm}', P, I, None, dict(at, Col=C), None, mat, three_space=False)
        meta['cells'].append({
            'name': v['name'], 'age': v['age'], 'k': k,
            'u_center': (i * CELL_PX + CELL_PX / 2) / 2048,
            'u_per_m': k * PXM / 2048,                      # uv units per real lateral metre (at L=L_ATLAS)
            'v_base': 1 - Y0 / WORLD, 'v_tip': 1 - (Y0 + L_ATLAS) / WORLD,
            'leaf_start': s0,
            'envelope': [round(float(e), 4) for e in env],   # half width (m) at s = linspace(0,1,25)
        })
        print('frond', v['name'], 'k=%.3f' % k, 'maxlat=%.3f' % maxlat, flush=True)
    rng = np.random.default_rng(99)
    for mb, at, kind in build_misc(rng):
        P, N, UV, C, I = mb.arrays()
        mat = {'plain': plainmat, 'fibre': stripemat, 'stripes': stripemat}[kind]
        B.mesh_obj('misc_' + kind, P, I, None, dict(at, Col=C), None, mat, three_space=False)
    B.ortho_cam(WORLD / 2, WORLD / 2, WORLD)
    nm = B.normal_material(height_fn, strength=0.35, distance=0.004)
    ao = B.ao_material(distance=0.035, samples=8)
    r = B.render_passes('frond', normal_mat=nm, ao_mat=ao, ao_samples=12, samples=12 if PREVIEW else 16)
    alb, nrm, aoi = r['albedo'], r['normal'], r['ao']
    alpha = alb[..., 3]
    # combine: albedo (sRGB) * AO (in linear), normals renormalised; fill transparent areas
    lin = srgb2lin(alb[..., :3])
    aol = np.clip(aoi[..., 0] / np.maximum(aoi[..., 3], 1e-3), 0, 1)
    lin = lin * (0.45 + 0.55 * aol)[..., None]
    col = lin2srgb(lin)
    col = dilate_rgb(col, alpha)
    n = nrm[..., :3] * 2 - 1
    n[..., 2] = np.maximum(n[..., 2], 0.25)
    n = np.where(alpha[..., None] > 0.02, n, 0)
    n = dilate_rgb(normalize(n + 1e-6) * 0.5 + 0.5, alpha) * 2 - 1
    n = normalize(n)
    # the misc petiole strips are opaque; force alpha 1 there (avoid edge fade)
    vv = np.linspace(0, 1, RES)[:, None]
    uu = np.linspace(0, 1, RES)[None, :]
    opaque = (vv > 0.605) & (uu > MISC_X0 / 2048 + 0.001)
    alpha = np.where(opaque, 1.0, alpha)
    suffix = '_preview' if PREVIEW else ''
    p1 = OUT + f'/palm_frond_atlas{suffix}.webp'
    p2 = OUT + f'/palm_frond_atlas{suffix}_n.jpg'
    if PREVIEW:
        p1 = SRC + '/palm_frond_atlas_preview.png'
        p2 = SRC + '/palm_frond_atlas_preview_n.jpg'
    s1 = save_image(col, p1, quality=90, alpha=alpha)
    s2 = save_image(encode_normals(n), p2, quality=90)
    with open(SRC + '/palm_frond_atlas.json', 'w') as f:
        json.dump(meta, f, indent=1)
    print('wrote', p1, s1, p2, s2, flush=True)


if __name__ == '__main__':
    main()
