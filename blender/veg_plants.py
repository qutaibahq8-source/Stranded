"""Understory, grass and ground cover: Cycles-rendered atlases from procedural leaves + game GLBs.

Atlases (web/assets/veg):
  understory_atlas.webp / _n.jpg  2048^2: banana leaves (young, torn, dead), fern fronds (3), banana pseudostem strip,
                                         alocasia leaves (3), banana bunch
  grass_atlas.webp / _n.jpg       1024^2: 4 side-view grass clumps (green, seed heads, dry, short mixed)
  groundcover_atlas.webp / _n.jpg 1024^2: fern sprig, broadleaf seedling, plantain rosette, creeping vine
GLBs: banana_a, banana_b, alocasia, fern (+ _lod1 each), grass_clump, groundcover_clump.
Wind COLOR_0 as in veg_palms.py (R sway, G flutter, B phase).
Run: /tmp/claude-0/bpyvenv/bin/python blender/veg_plants.py [--no-render] [--only=understory|grass|groundcover]
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

from veg_cards import curve, leaf_card  # noqa: E402
from veg_common import (GLB, MB, OUT, SRC, dilate_rgb, encode_normals, index_update, lerp, lin2srgb,  # noqa: E402
                        normalize, rgb255, rot_axis, save_image, smoothstep, srgb2lin, tube)

RENDER = '--no-render' not in sys.argv
META_PATH = SRC + '/plants_atlas.json'


def C3(r, g, b):
    return np.array(rgb255(r, g, b))


# =============================================================================================
# render-space geometry helpers (x right, y up, z toward the camera)
# =============================================================================================
class Geo:
    """Collects grids with attributes Col / LP (vein, dist, dry, rnd) / Tip / Mid for one cell render."""

    def __init__(self):
        self.parts = []

    def grid(self, P, col, lp, tip=None, mid=None, mat='broad'):
        P = np.asarray(P, float)
        R, Cn = P.shape[:2]
        n = R * Cn
        idx = np.arange(n).reshape(R, Cn)
        a = idx[:-1, :-1].ravel(); b = idx[:-1, 1:].ravel(); c = idx[1:, 1:].ravel(); d = idx[1:, :-1].ravel()
        I = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
        Pf = P.reshape(-1, 3)
        fn = np.cross(Pf[I[:, 1]] - Pf[I[:, 0]], Pf[I[:, 2]] - Pf[I[:, 0]])
        fl = fn[:, 2] < 0
        I[fl] = I[fl][:, ::-1]

        def bc(x):
            x = np.asarray(x, float)
            if x.ndim == 1:
                x = np.tile(np.append(x, 1.0) if len(x) == 3 else x, (n, 1))
            else:
                x = x.reshape(n, -1)
                if x.shape[1] == 3:
                    x = np.column_stack([x, np.ones(n)])
            return x
        col4 = bc(col)
        self.parts.append((Pf, I, {'Col': col4, 'LP': bc(lp), 'Tip': bc(tip if tip is not None else col4[:, :3] * 0.6),
                                   'Mid': bc(mid if mid is not None else col4[:, :3] * 1.3)}, mat))


def strip_lp(R, Cn, vein, dist, dry, rnd):
    lp = np.zeros((R, Cn, 4))
    lp[..., 0] = vein; lp[..., 1] = dist; lp[..., 2] = dry; lp[..., 3] = rnd
    return lp


def leaf_grid(g, base, ang, length, width, shape='ovate', rows=10, cols=7, col=None, mid=None, tip=None, dry=0.0,
              cup=0.12, z=0.0, vein_ang=55, vein_freq=160.0, curl=0.0, rng=None, droop=0.0, mat='broad'):
    """Flat leaf in render space. ang = direction (rad, 0 = +y up, positive = toward +x)."""
    t = np.linspace(0, 1, rows)
    x = np.linspace(-1, 1, cols)
    if shape == 'lance':
        w = (1 - t ** 2.2) ** 0.7 * np.minimum(1, 0.35 + 3 * t)
    elif shape == 'obovate':
        w = np.sin(np.pi * np.clip(t, 0, 1) ** 1.35) ** 0.75 * (1 - 0.1 * t)
    elif shape == 'elliptic':
        w = np.sin(np.pi * t) ** 0.7
    elif shape == 'blade':   # grass blade
        w = (1 - t ** 1.5) * 0.9 + 0.1 * (1 - t)
    else:  # ovate
        w = np.sin(np.pi * t ** 0.75) ** 0.85
    w = np.maximum(w, 0.0) * width
    d = np.array([math.sin(ang), math.cos(ang)])
    p = np.array([d[1], -d[0]])
    P = np.zeros((rows, cols, 3))
    for i in range(rows):
        bend = curl * t[i] ** 2
        di = np.array([math.sin(ang + bend), math.cos(ang + bend)])
        pi_ = np.array([di[1], -di[0]])
        cen = np.asarray(base, float)[:2] + (d * 0.0) + sum_path(ang, curl, length, t[i])
        for j in range(cols):
            xy = cen + pi_ * x[j] * w[i]
            P[i, j] = (xy[0], xy[1], z + cup * w[i] * x[j] ** 2 - droop * t[i] ** 2)
    vein = (t[:, None] * length - np.abs(x[None, :]) * w[:, None] / math.tan(math.radians(vein_ang))) * vein_freq
    lp = strip_lp(rows, cols, vein, np.abs(x)[None, :].repeat(rows, 0), dry, rng.random() if rng is not None else 0.5)
    g.grid(P, col, lp, tip, mid, mat)
    return P


def sum_path(ang, curl, length, t, n=12):
    """position along a curling centreline at parameter t."""
    if curl == 0:
        return np.array([math.sin(ang), math.cos(ang)]) * length * t
    ts = np.linspace(0, t, n)
    a = ang + curl * ts ** 2
    dx = np.sin(a); dy = np.cos(a)
    return np.array([np.trapezoid(dx, ts), np.trapezoid(dy, ts)]) * length


def strand(g, pts, r0, r1, col, rnd=0.5, sides=5, mat='broad', dist_scale=1.0):
    """half-round tube facing the camera along pts (k,3)."""
    pts = np.asarray(pts, float)
    k = len(pts)
    T = normalize(np.gradient(pts, axis=0))
    side = normalize(np.cross(T, [0, 0, 1.0]))
    th = np.linspace(math.pi, 0, sides)
    rad = np.linspace(r0, r1, k)
    P = pts[:, None, :] + side[:, None, :] * (rad[:, None] * np.cos(th)[None, :])[..., None] + \
        np.array([0, 0, 1.0]) * (rad[:, None] * np.sin(th)[None, :] * 0.8)[..., None]
    lp = strip_lp(k, sides, np.linspace(0, 1, k)[:, None] * 30, np.abs(np.cos(th))[None, :] * dist_scale, 0.0, rnd)
    g.grid(P, col, lp, mat=mat)


# =============================================================================================
# cell content
# =============================================================================================
def banana_leaf(g, rng, kind):
    """Banana leaf, base (petiole) at y=0, tip at y=L. Returns (L, max half width)."""
    Lp, Lb, W = 0.38, 2.05, 0.31
    if kind == 'dead':
        base, mid, dry = C3(128, 98, 62), C3(150, 120, 80), C3(96, 72, 46)
    elif kind == 'young':
        base, mid, dry = C3(104, 150, 46), C3(170, 190, 100), C3(120, 110, 60)
    else:
        base, mid, dry = C3(78, 122, 38), C3(160, 178, 92), C3(124, 104, 58)
    # petiole + midrib
    s = np.linspace(0, 1, 40)
    y = s * (Lp + Lb)
    mr = np.interp(y, [0, Lp, Lp + Lb], [0.022, 0.016, 0.003])
    strand(g, np.column_stack([np.zeros(40), y, np.full(40, 0.012)]), mr[0], mr[-1], mid * (0.9 if kind != 'dead' else 1.0),
           sides=7)
    for side in (-1, 1):
        if kind == 'young':
            tears = np.sort(rng.uniform(0.15, 0.95, rng.integers(0, 3)))
        elif kind == 'dead':
            tears = np.sort(rng.uniform(0.02, 0.98, 18))
        else:
            tears = np.sort(rng.uniform(0.05, 0.97, rng.integers(9, 15)))
        edges = np.concatenate([[0.0], tears, [1.0]])
        for pi_ in range(len(edges) - 1):
            sa, sb = edges[pi_], edges[pi_ + 1]
            if sb - sa < 0.004:
                continue
            nr = max(2, int((sb - sa) * 40) + 1)
            ss = np.linspace(sa, sb, nr)
            nc = 7
            xs = np.linspace(0, 1, nc)
            rot = rng.normal(0, 0.012 if kind != 'young' else 0.003) + (0.006 if kind != 'young' else 0) * side
            shrink = 1.0 if kind != 'dead' else rng.uniform(0.55, 1.0)
            P = np.zeros((nr, nc, 3))
            for i, sv in enumerate(ss):
                wv = W * max(0.0, math.sin(math.pi * sv)) ** 0.33 * (1 - 0.12 * sv) * shrink
                for j, xv in enumerate(xs):
                    xx = 0.012 + xv * wv
                    yy = Lp + sv * Lb + xx * math.tan(math.radians(18))      # veins angle toward the tip
                    # rotate panel slightly around its midrib attachment -> tears open toward the margin
                    yb = Lp + 0.5 * (sa + sb) * Lb
                    dy = (yy - yb)
                    ca, sa_ = math.cos(rot), math.sin(rot)
                    xr = xx * ca - dy * sa_
                    yr = yb + xx * sa_ + dy * ca
                    zz = 0.006 * math.sin(yy * 260) * xv + 0.01 * xv
                    P[i, j] = (side * xr, yr, zz)
            vein = (np.repeat(ss[:, None], nc, 1) * Lb) * 300.0
            dist = np.repeat(xs[None, :], nr, 0)
            drya = 0.0
            if kind == 'dead':
                drya = 1.0
            elif kind != 'young' and rng.random() < 0.35:
                drya = rng.uniform(0.05, 0.25)
            colp = base * rng.uniform(0.88, 1.1)
            if kind == 'dead':
                colp = base * rng.uniform(0.75, 1.15)
            lp = strip_lp(nr, nc, vein, dist, drya, rng.random())
            g.grid(P, colp, lp, dry, mid)
    return Lp + Lb, W + 0.03


ALOC_OUTLINE = np.array([(0.0, 1.05), (0.07, 0.95), (0.15, 0.83), (0.23, 0.69), (0.30, 0.55), (0.35, 0.42), (0.37, 0.31),
                         (0.36, 0.21), (0.33, 0.12), (0.28, 0.05), (0.22, 0.02), (0.15, 0.04), (0.09, 0.10), (0.04, 0.18),
                         (0.0, 0.24)])


def _ray_poly(o, d, poly):
    best = None
    for a, b in zip(poly[:-1], poly[1:]):
        e = b - a
        den = d[0] * (-e[1]) - d[1] * (-e[0])
        if abs(den) < 1e-9:
            continue
        w = a - o
        t = (w[0] * (-e[1]) - w[1] * (-e[0])) / den
        u = (d[0] * w[1] - d[1] * w[0]) / den
        if t > 1e-6 and -1e-6 <= u <= 1 + 1e-6:
            best = t if best is None else min(best, t)
    return best if best is not None else 0.0


def alocasia_leaf(g, rng, variant):
    """Sagittate elephant-ear blade: pointed tip at y=L, shoulders, two basal lobes reaching back to y~0.02,
    petiole attachment at y=Ya just above the sinus."""
    L, Ya = 1.05, 0.3
    base = C3(42, 86, 30) if variant == 0 else C3(58, 98, 34) if variant == 1 else C3(96, 112, 40)
    mid = C3(150, 180, 110) if variant < 2 else C3(170, 170, 90)
    dry = C3(110, 90, 50)
    sc = 1.0 - 0.06 * variant
    na, nr = 26, 7
    o = np.array([0.0, Ya])
    for side in (-1, 1):
        poly = ALOC_OUTLINE * np.array([sc * (1 + 0.05 * rng.normal()), 1.0])
        ang = np.linspace(0, math.radians(176), na)
        rad = np.array([_ray_poly(o, np.array([math.sin(a), math.cos(a)]), poly) for a in ang])
        P = np.zeros((nr, na, 3))
        rr = np.linspace(0, 1, nr)
        for i, f in enumerate(rr):
            for j, a in enumerate(ang):
                x = side * math.sin(a) * rad[j] * f
                y = Ya + math.cos(a) * rad[j] * f
                P[i, j] = (x, y, 0.03 * f * f + 0.008 * math.sin(a * 7) * f)
        vein = np.repeat(ang[None, :], nr, 0) * 15.0
        dist = np.repeat(rr[:, None], na, 1)
        drya = rng.uniform(0.0, 0.08) if variant == 2 else 0.0
        lp = strip_lp(nr, na, vein, dist, drya, rng.random())
        g.grid(P, base * rng.uniform(0.95, 1.05), lp, dry, mid, mat='aloc')
    # midrib
    strand(g, np.column_stack([np.zeros(10), np.linspace(Ya, L * 0.97, 10), np.full(10, 0.03)]), 0.008, 0.002, mid, sides=5)
    return L, 0.4


def fern_frond(g, rng, variant, L=1.2):
    col = {0: C3(70, 122, 34), 1: C3(54, 100, 36), 2: C3(146, 128, 66)}[variant]
    mid = col * 1.25
    dry = C3(110, 82, 48)
    s = np.linspace(0, 1, 30)
    xr = 0.015 * np.sin(s * 3.0) * (variant - 1)
    strand(g, np.column_stack([xr, s * L, np.full(30, 0.006)]), 0.004, 0.0012, C3(90, 100, 50) if variant < 2 else C3(120, 96, 60),
           sides=4)
    n = 44
    maxw = 0.0
    for side in (-1, 1):
        for k in range(n):
            q = (k + rng.uniform(-0.3, 0.3)) / n
            if q < 0.06 or (variant == 2 and rng.random() < 0.15):
                continue
            ln = 0.085 * np.interp(q, [0, 0.15, 0.5, 0.85, 1.0], [0.35, 0.8, 1.0, 0.6, 0.15]) * rng.uniform(0.9, 1.1)
            y0 = q * L
            ang = side * math.radians(70 - 25 * q + rng.normal(0, 4))
            c = col * rng.uniform(0.88, 1.12)
            drya = rng.uniform(0.2, 0.7) if (variant == 2 or rng.random() < 0.06) else 0.0
            P = leaf_grid(g, (float(np.interp(q, s, xr)) + side * 0.003, y0), ang, ln, 0.0075, shape='lance', rows=6, cols=3,
                          col=c, mid=mid, tip=dry, dry=drya, cup=0.0, z=0.003, vein_freq=400, curl=-side * 0.4, rng=rng)
            maxw = max(maxw, float(np.abs(P[..., 0]).max()))
    return L, maxw + 0.01


def banana_stem(g, rng, w, h):
    """pseudostem bark strip filling [-w/2,w/2] x [0,h] (opaque): overlapping sheaths, blotches."""
    nx = 24
    for k in range(nx):
        x0 = -w / 2 + k * w / nx
        col = C3(112, 136, 58) * rng.uniform(0.8, 1.15)
        if rng.random() < 0.3:
            col = col * 0.6 + C3(120, 80, 60) * 0.4
        P = np.zeros((8, 2, 3))
        for i, y in enumerate(np.linspace(-0.01, h + 0.01, 8)):
            for j, xx in enumerate((x0 - 0.002, x0 + w / nx + 0.002)):
                P[i, j] = (xx, y, rng.uniform(0, 0.002))
        lp = strip_lp(8, 2, np.linspace(0, 1, 8)[:, None] * 20, 0.5, 0.0, rng.random())
        g.grid(P, col, lp, mat='stem')


def banana_bunch(g, rng, size):
    """side view of a hanging banana bunch + purple bud, centred in a size x size cell (top = stalk)."""
    cx = 0.0
    top = size * 0.97
    stalk = np.column_stack([np.zeros(12) + 0.01 * np.sin(np.linspace(0, 3, 12)), np.linspace(top, size * 0.12, 12), np.full(12, 0.05)])
    strand(g, stalk, 0.025, 0.014, C3(110, 120, 60), sides=6)
    hands = 6
    for hnd in range(hands):
        yh = top - 0.06 - hnd * 0.075
        nf = 9 - hnd // 2
        for f in range(nf):
            a = (f / (nf - 1) - 0.5) * 2.4 + rng.normal(0, 0.06)
            ln = 0.16 - hnd * 0.01
            pts = []
            for t in np.linspace(0, 1, 8):
                ang = a * 0.55 + (1.2 - 0.9 * t) * math.copysign(1, a) * 0.1
                pts.append((cx + math.sin(a) * 0.05 + math.sin(a) * 0.09 * t, yh - 0.02 + t * ln * 0.25 + 0.06 * t * t * 0,
                            0.06 + math.cos(a) * 0.05))
            pts = np.array(pts)
            pts[:, 1] += np.linspace(0, 1, 8) ** 1.5 * ln * 0.75
            col = C3(108, 140, 44) * rng.uniform(0.85, 1.1)
            strand(g, pts, 0.017, 0.008, col, sides=6)
    # male bud (purple) at the bottom
    yb = size * 0.12
    na, nr = 12, 7
    P = np.zeros((nr, na, 3))
    for i, f in enumerate(np.linspace(0, 1, nr)):
        rr = 0.055 * math.sin(math.pi * (0.15 + 0.85 * f)) ** 0.8
        for j, a in enumerate(np.linspace(-math.pi / 2, math.pi / 2, na)):
            P[i, j] = (math.sin(a) * rr, yb - 0.16 * f, 0.05 + math.cos(a) * rr)
    lp = strip_lp(nr, na, np.linspace(0, 1, na)[None, :] * 30, np.abs(np.linspace(-1, 1, na))[None, :], 0.0, 0.3)
    g.grid(P, C3(110, 40, 60), lp, mat='broad')


def grass_clump(g, rng, variant, W=0.8, H=0.8):
    """side-view clump. variant 0 green tall, 1 seed heads, 2 dry, 3 short mixed."""
    nb = {0: 70, 1: 55, 2: 60, 3: 90}[variant]
    hmax = {0: 0.72, 1: 0.55, 2: 0.65, 3: 0.38}[variant]
    for k in range(nb):
        x0 = rng.normal(0, 0.06)
        lean = rng.normal(0, 0.38) + x0 * 1.5
        ln = hmax * rng.uniform(0.45, 1.0)
        wd = rng.uniform(0.0035, 0.0065)
        dry = variant == 2 or rng.random() < (0.12 if variant != 3 else 0.25)
        if dry:
            col = C3(176, 156, 98) * rng.uniform(0.75, 1.1)
            if variant == 2 and rng.random() < 0.25:
                col = C3(120, 130, 60) * rng.uniform(0.8, 1.1)
        else:
            col = C3(74, 112, 36) * rng.uniform(0.75, 1.2) * np.array([rng.uniform(0.9, 1.15), 1, 1])
        rows = 8
        t = np.linspace(0, 1, rows)
        curl = math.copysign(rng.uniform(0.2, 1.1), lean)
        z = rng.uniform(-0.15, 0.15)
        P = np.zeros((rows, 3, 3))
        for _ in range(8):   # shorten blades that would leave the cell (hard cut at the card edge)
            for i, tv in enumerate(t):
                cen = np.array([x0, 0.0]) + sum_path(lean, curl, ln, tv)
                a = lean + curl * tv ** 2
                pdir = np.array([math.cos(a), -math.sin(a)])
                wv = wd * (1 - tv ** 1.4) + 0.0006
                for j, xv in enumerate((-1, 0, 1)):
                    xy = cen + pdir * xv * wv
                    P[i, j] = (xy[0], max(xy[1], 0.0), z + 0.002 * abs(xv))
            if np.abs(P[..., 0]).max() < W / 2 - 0.02 and P[..., 1].max() < H - 0.02:
                break
            ln *= 0.82
            curl *= 0.85
        # base darker -> tip lighter
        cols = np.zeros((rows, 3, 3))
        for i, tv in enumerate(t):
            cols[i, :] = col * (0.45 + 0.7 * tv ** 0.6)
        lp = strip_lp(rows, 3, np.zeros((rows, 3)) + np.array([0, 15, 30])[None, :], np.array([1, 0, 1])[None, :] * np.ones((rows, 1)),
                      0.0 if not dry else 0.0, rng.random())
        tipc = C3(150, 120, 70)
        lpd = lp.copy()
        if rng.random() < 0.3 and not dry:   # brown tips
            lpd[..., 2] = 0.0
        g.grid(P, cols, lpd, tipc, col * 1.2, mat='grass')
    if variant == 1:  # seed heads on thin stems
        for k in range(9):
            x0 = rng.normal(0, 0.05)
            lean = rng.normal(0, 0.25)
            ln = hmax * rng.uniform(1.0, 1.35)
            pts = np.array([[x0, 0, 0.0]] + [[x0 + sum_path(lean, 0.3, ln, tv)[0], sum_path(lean, 0.3, ln, tv)[1], 0.0]
                                             for tv in np.linspace(0.1, 1, 8)])
            strand(g, pts, 0.0018, 0.001, C3(150, 150, 80), sides=3)
            tip = pts[-1]
            a = lean + 0.3
            for j in range(16):   # panicle spikelets
                tv = j / 15
                base = tip[:2] - np.array([math.sin(a), math.cos(a)]) * 0.12 * tv
                sa = a + rng.choice([-1, 1]) * rng.uniform(0.3, 0.9)
                leaf_grid(g, base, sa, rng.uniform(0.025, 0.05), 0.004, shape='lance', rows=3, cols=3,
                          col=C3(190, 170, 110) * rng.uniform(0.8, 1.05), cup=0, z=0.01, rng=rng, mat='grass')


def gc_fern_sprig(g, rng):
    for k in range(4):
        ang = rng.normal(0, 0.5)
        L = rng.uniform(0.25, 0.4)
        n = 16
        for side in (-1, 1):
            for j in range(n):
                q = (j + 0.5) / n
                base = sum_path(ang, 0.8 * np.sign(ang + 1e-3), L, q)
                a2 = ang + side * math.radians(65 - 30 * q)
                leaf_grid(g, base, a2, 0.045 * (1 - 0.7 * q) + 0.01, 0.009, shape='lance', rows=4, cols=3,
                          col=C3(64, 118, 36) * rng.uniform(0.85, 1.1), mid=C3(110, 150, 60), cup=0, z=0.005 * k, rng=rng,
                          vein_freq=600)
        pts = np.array([[*sum_path(ang, 0.8 * np.sign(ang + 1e-3), L, q), 0.004 * k] for q in np.linspace(0, 1, 10)])
        strand(g, pts, 0.003, 0.001, C3(90, 100, 50), sides=3)


def gc_seedling(g, rng):
    for k in range(9):
        ang = rng.normal(0, 0.7)
        pl = rng.uniform(0.04, 0.18)
        base = sum_path(ang * 0.5, 0, pl, 1.0)
        strand(g, np.array([[0, 0, 0], [base[0] * 0.5, base[1] * 0.55, 0.01], [base[0], base[1], 0.02]]), 0.003, 0.002,
               C3(90, 120, 50), sides=3)
        leaf_grid(g, base, ang, rng.uniform(0.09, 0.15), 0.05, shape='ovate', rows=8, cols=7,
                  col=C3(66, 112, 36) * rng.uniform(0.85, 1.15), mid=C3(130, 160, 80), cup=0.25, z=0.02 + 0.01 * k,
                  vein_freq=180, rng=rng, curl=rng.normal(0, 0.3))


def gc_plantain(g, rng):
    for k in range(10):
        ang = (k / 9 - 0.5) * 1.9 + rng.normal(0, 0.1)
        leaf_grid(g, (0, 0.03), ang, rng.uniform(0.14, 0.21), 0.042, shape='elliptic', rows=9, cols=7,
                  col=C3(72, 108, 40) * rng.uniform(0.85, 1.1), mid=C3(140, 160, 90), cup=0.15, z=0.01 * k,
                  vein_ang=5, vein_freq=120, rng=rng, curl=-ang * 0.4)
    for k in range(2):
        ang = rng.normal(0, 0.2)
        pts = np.array([[*sum_path(ang, 0.1, 0.38, q), 0.06] for q in np.linspace(0, 1, 8)])
        strand(g, pts, 0.0025, 0.0018, C3(110, 120, 60), sides=3)
        top = pts[-1]
        spike = np.array([[top[0] + math.sin(ang) * 0.1 * q, top[1] + 0.1 * q, 0.065] for q in np.linspace(0, 1, 6)])
        strand(g, spike, 0.007, 0.004, C3(120, 110, 70), sides=5)


def gc_vine(g, rng):
    pts = np.array([[x, 0.02 + 0.02 * math.sin(x * 9), 0.0] for x in np.linspace(-0.21, 0.21, 16)])
    strand(g, pts, 0.003, 0.003, C3(110, 100, 60), sides=3)
    for k in range(9):
        x = -0.18 + k * 0.045 + rng.normal(0, 0.008)
        ang = rng.normal(0, 0.45)
        pl = rng.uniform(0.04, 0.12)
        base = np.array([x, 0.02]) + sum_path(ang * 0.6, 0, pl, 1.0)
        strand(g, np.array([[x, 0.02, 0.01], [base[0], base[1], 0.02]]), 0.002, 0.0015, C3(100, 120, 50), sides=3)
        leaf_grid(g, base, ang, rng.uniform(0.08, 0.12), 0.06, shape='ovate', rows=8, cols=7,
                  col=C3(56, 100, 32) * rng.uniform(0.85, 1.15), mid=C3(120, 150, 70), cup=0.3, z=0.03 + 0.005 * k,
                  vein_freq=150, rng=rng)


# =============================================================================================
# rendering
# =============================================================================================
def render_atlas(name, size, cells, quality=88):
    import bpy
    import veg_bl as B
    B.reset()
    B.cycles((64, 64), samples=16)
    mats = {'broad': broad_material('broad', 0.06, 0.06), 'aloc': broad_material('aloc', 0.03, 0.04, vein_light=0.35),
            'grass': broad_material('grass', 0.04, 0.3), 'stem': stem_material()}
    nm = B.normal_material(lambda nb: nb.math('MULTIPLY', nb.math('SINE', nb.sep(nb.attr('LP').outputs['Color'])[0]), 0.2),
                           strength=0.3, distance=0.003)
    ao = B.ao_material(distance=0.04, samples=8)
    cam = B.ortho_cam(0, 0, 1)
    col = np.zeros((size, size, 3)); alpha = np.zeros((size, size)); nrm = np.zeros((size, size, 3)); nrm[..., 2] = 1
    meta = {}
    for cell in cells:
        for ob in list(bpy.data.objects):
            if ob.type == 'MESH':
                bpy.data.objects.remove(ob, do_unlink=True)
        x0, y0, w, h = cell['px']
        g = Geo()
        rng = np.random.default_rng(cell['seed'])
        info = cell['fn'](g, rng) or {}
        ww = cell['world_w']; wh = ww * h / w
        k = cell.get('k', 1.0)
        for i, (P, I, attrs, mk) in enumerate(g.parts):
            P = P.copy()
            P[:, 0] = P[:, 0] * k
            P[:, 1] = P[:, 1] + cell.get('y_off', 0.0)
            B.mesh_obj(f'p{i}', P, I, None, attrs, None, mats[mk], three_space=False)
        sc = bpy.context.scene
        sc.render.resolution_x, sc.render.resolution_y = w, h
        cam.data.ortho_scale = max(ww, wh)
        cam.location = (0, wh / 2, 50)
        r = B.render_passes(f'{name}_{cell["name"]}', normal_mat=nm, ao_mat=ao, ao_samples=12, samples=16)
        a = r['albedo'][..., 3]
        lin = srgb2lin(r['albedo'][..., :3]) * (0.5 + 0.5 * np.clip(r['ao'][..., 0], 0, 1))[..., None]
        if cell.get('opaque'):
            a = np.ones_like(a)
        n = r['normal'][..., :3] * 2 - 1
        n[..., 2] = np.maximum(n[..., 2], 0.25)
        col[y0:y0 + h, x0:x0 + w] = lin2srgb(lin)
        alpha[y0:y0 + h, x0:x0 + w] = a
        nrm[y0:y0 + h, x0:x0 + w] = normalize(n)
        # uv metadata (leaf drawn with base at y = y_off, centred at x = 0)
        yoff = cell.get('y_off', 0.0)
        L = info.get('L', wh)
        m = {'u_center': (x0 + w / 2) / size, 'u_per_m': k * (w / ww) / size, 'u_half': (w / 2 - 3) / size,
             'v_base': (y0 + (1 - yoff / wh) * h) / size, 'v_tip': (y0 + (1 - (yoff + L) / wh) * h) / size, 'L': L,
             'uv_rect': [x0 / size, y0 / size, (x0 + w) / size, (y0 + h) / size]}
        if 'envelope' in info:
            m['envelope'] = [round(float(e), 4) for e in info['envelope']]
        meta[cell['name']] = m
        print(name, cell['name'], 'done', flush=True)
    col = dilate_rgb(col, alpha)
    nrm = normalize(dilate_rgb(np.where(alpha[..., None] > 0.02, nrm * 0.5 + 0.5, 0.5), alpha) * 2 - 1)
    s1 = save_image(col, f'{OUT}/{name}.webp', quality=quality, alpha=alpha)
    s2 = save_image(encode_normals(nrm), f'{OUT}/{name}_n.jpg', quality=88)
    print(name, s1 // 1024, 'KB', s2 // 1024, 'KB', flush=True)
    return meta


def broad_material(name, vein_amp, mid_w, vein_light=0.0):
    import veg_bl as B
    nb = B.NB(name)
    col = nb.attr('Col').outputs['Color']
    lp = nb.sep(nb.attr('LP').outputs['Color'])
    vein, dist, dry = lp[0], lp[1], lp[2]
    tipc = nb.attr('Tip').outputs['Color']
    mid = nb.attr('Mid').outputs['Color']
    pos = nb.position()
    nz = nb.noise(pos, scale=70.0, detail=4.0, rough=0.6)
    nz2 = nb.noise(pos, scale=9.0, detail=2.0)
    m = nb.math('SUBTRACT', 1.0, nb.smooth(mid_w * 0.4, mid_w, dist))
    c = nb.mix(col, mid, nb.math('MULTIPLY', m, 0.8))
    v = nb.math('SINE', vein)
    shade = nb.math('ADD', 1.0, nb.math('MULTIPLY', v, vein_amp))
    shade = nb.math('ADD', shade, nb.math('MULTIPLY', nb.math('SUBTRACT', nz, 0.5), 0.2))
    shade = nb.math('ADD', shade, nb.math('MULTIPLY', nb.math('SUBTRACT', nz2, 0.5), 0.18))
    c = nb.mul_rgb(c, nb.comb(shade, shade, shade))
    if vein_light:
        vl = nb.math('MULTIPLY', nb.math('POWER', nb.math('MAXIMUM', v, 0.0), 12.0), vein_light)
        c = nb.mix(c, mid, vl)
    # dry / torn margins: dist above (1 - dry) turns brown
    thr = nb.math('SUBTRACT', 1.0, dry)
    dd = nb.math('ADD', dist, nb.math('MULTIPLY', nb.math('SUBTRACT', nz, 0.5), 0.25))
    f = nb.math('MULTIPLY', nb.smooth(nb.math('SUBTRACT', thr, 0.04), nb.math('ADD', thr, 0.04), dd),
                nb.math('GREATER_THAN', dry, 0.001))
    c = nb.mix(c, nb.mul_rgb(tipc, nb.comb(nb.math('ADD', 0.8, nb.math('MULTIPLY', nz2, 0.4)),
                                           nb.math('ADD', 0.8, nb.math('MULTIPLY', nz2, 0.4)),
                                           nb.math('ADD', 0.8, nb.math('MULTIPLY', nz2, 0.4)))), f)
    return nb.emit(c)


def stem_material():
    import veg_bl as B
    nb = B.NB('stem')
    col = nb.attr('Col').outputs['Color']
    pos = nb.position()
    st = nb.noise(nb.vmath('MULTIPLY', pos, (220.0, 3.0, 1.0)), scale=1.0, detail=3.0)
    bl = nb.noise(pos, scale=11.0, detail=3.0, rough=0.7)
    blot = nb.smooth(0.56, 0.66, bl)
    sh = nb.math('ADD', 0.75, nb.math('MULTIPLY', st, 0.5))
    c = nb.mul_rgb(col, nb.comb(sh, sh, sh))
    c = nb.mix(c, (0.03, 0.02, 0.015, 1), nb.math('MULTIPLY', blot, 0.85))
    return nb.emit(c)


def envelope_of(g, L, k=1.0):
    P = np.concatenate([p[0] for p in g.parts])
    bins = np.linspace(0, 1, 25)
    env = []
    for b in bins:
        m = (P[:, 1] >= (b - 0.03) * L) & (P[:, 1] <= (b + 0.03) * L)
        env.append(float(np.abs(P[m, 0]).max()) if m.any() else 0.004)
    return np.maximum(np.array(env), 0.004)


def cellfn_leaf(builder, *args):
    def fn(g, rng):
        L, w = builder(g, rng, *args)
        return {'L': L, 'envelope': envelope_of(g, L)}
    return fn


def understory_cells():
    cells = []
    # Row A: 1536 px tall. banana cells 384 wide; world height 2.56 m (base y_off 0.06)
    for i, kind in enumerate(('young', 'torn', 'dead')):
        cells.append({'name': 'banana_' + kind, 'px': (i * 384, 0, 384, 1536), 'world_w': 0.64, 'k': 0.95,
                      'y_off': 0.06, 'seed': 31 + i, 'fn': cellfn_leaf(banana_leaf, kind)})
    for i in range(3):
        cells.append({'name': f'fern_{"abc"[i]}', 'px': (1152 + i * 256, 0, 256, 1536), 'world_w': 0.21, 'k': 1.0,
                      'y_off': 0.02, 'seed': 41 + i, 'fn': cellfn_leaf(fern_frond, i)})
    cells.append({'name': 'banana_stem', 'px': (1920, 0, 128, 1536), 'world_w': 0.4, 'opaque': True, 'seed': 5,
                  'fn': lambda g, rng: banana_stem(g, rng, 0.42, 4.9)})
    # Row B: 512 px tall
    for i in range(3):
        cells.append({'name': f'alocasia_{i}', 'px': (i * 512, 1536, 512, 512), 'world_w': 1.22, 'k': 1.0, 'y_off': 0.03,
                      'seed': 51 + i, 'fn': cellfn_leaf(alocasia_leaf, i)})
    cells.append({'name': 'banana_bunch', 'px': (1536, 1536, 512, 512), 'world_w': 0.62, 'y_off': 0.0, 'seed': 61,
                  'fn': lambda g, rng: (banana_bunch(g, rng, 0.6) or {'L': 0.6})})
    return cells


def grass_cells():
    cells = []
    for i in range(4):
        cells.append({'name': f'grass_{i}', 'px': ((i % 2) * 512, (i // 2) * 512, 512, 512), 'world_w': 0.8, 'y_off': 0.0,
                      'seed': 71 + i, 'fn': (lambda v: (lambda g, rng: grass_clump(g, rng, v) or {'L': 0.8}))(i)})
    return cells


def groundcover_cells():
    fns = [gc_fern_sprig, gc_seedling, gc_plantain, gc_vine]
    names = ['fern_sprig', 'seedling', 'plantain', 'vine']
    cells = []
    for i in range(4):
        cells.append({'name': names[i], 'px': ((i % 2) * 512, (i // 2) * 512, 512, 512), 'world_w': 0.5, 'y_off': 0.0,
                      'seed': 81 + i, 'fn': (lambda f: (lambda g, rng: f(g, rng) or {'L': 0.5}))(fns[i])})
    return cells


# =============================================================================================
# GLB builders (three.js space)
# =============================================================================================
def mat_foliage(g, atlas, rough=0.6):
    return g.material(atlas.split('_')[0] + '_leaf', base=f'{atlas}.webp', normal=f'{atlas}_n.jpg', rough=rough, mask=True,
                      cutoff=0.5, double=True, extras={'foliage': True})


def stem_tube(mb, M, pts, radii, sides, rect, sway, phase, v_scale=1.0):
    u0, v0, u1, v1 = rect
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    arc = np.concatenate([[0], np.cumsum(seg)])
    vv = v1 - (arc / max(arc[-1], 1e-6)) * (v1 - v0) * min(1.0, v_scale)
    cols = np.column_stack([sway, np.zeros(len(pts)), np.full(len(pts), phase), np.ones(len(pts))])
    tube(mb, pts, radii, sides, uv_u=(u0 + 0.002, u1 - 0.002), uv_v=vv, colors=cols)


def build_banana(name, M, seed, fruit, lod=0, height=1.0):
    rng = np.random.default_rng(seed)
    mb = MB()
    Hs = rng.uniform(1.7, 2.0) * height
    stem_pts = np.array([[0, -0.1, 0], [0, Hs * 0.3, 0], [0.02, Hs * 0.7, 0.01], [0.03, Hs, 0.02]])
    stem_rad = np.array([0.14, 0.12, 0.1, 0.085]) * height
    sway_top = 0.25
    stem_tube(mb, M, stem_pts, stem_rad, 9 if lod == 0 else 5, M['banana_stem']['uv_rect'],
              np.array([0, 0.05, 0.15, sway_top]), 0.0)
    top = stem_pts[-1]
    n = 9 if lod == 0 else 7
    golden = math.radians(137.5)
    phi0 = rng.uniform(0, math.tau)
    for k in range(n):
        a = k / (n - 1)
        az = phi0 + k * golden
        hd = np.array([math.sin(az), 0, math.cos(az)])
        A = top + np.array([0, -0.18 * a, 0]) + hd * 0.05
        if k == 0:   # rolled young leaf
            cell, elev, droop, ln, ws, f0, f1 = 'banana_young', math.radians(84), 0.2, 1.4, 0.18, 1.2, 1.3
        else:
            cell = 'banana_young' if a < 0.25 else ('banana_torn' if rng.random() < 0.75 else 'banana_young')
            elev = math.radians(float(np.interp(a, [0, 0.4, 1], [72, 50, 18])) + rng.normal(0, 5))
            droop = float(np.interp(a, [0, 0.5, 1], [0.6, 1.2, 1.9])) + rng.normal(0, 0.1)
            ln = rng.uniform(2.1, 2.5) * height
            ws, f0, f1 = 1.0, math.radians(lerp(8, 22, a)), math.radians(lerp(22, 40, a))
        leaf_card(mb, M[cell], A, az, elev, droop, ln, f0, f1, math.radians(18), rng.random(), sway0=sway_top,
                  nrow=10 if lod == 0 else 5, ncol=5 if lod == 0 else 3, roll0=rng.normal(0, 0.15),
                  twist=rng.normal(0, 0.3), power=1.7, width_scale=ws, flutter=0.8)
    for k in range(2 if lod == 0 else 1):   # dead leaves hanging against the pseudostem
        az = phi0 + rng.uniform(0, math.tau)
        hd = np.array([math.sin(az), 0, math.cos(az)])
        A = top + np.array([0, -0.35, 0]) + hd * 0.1
        leaf_card(mb, M['banana_dead'], A, az, math.radians(-50), 0.5, 2.0 * height, math.radians(60), math.radians(70),
                  math.radians(10), rng.random(), sway0=sway_top, nrow=8 if lod == 0 else 4, ncol=3,
                  roll0=rng.normal(0, 0.3), power=1.0, flutter=0.5)
    if fruit:
        az = phi0 + 1.0
        hd = np.array([math.sin(az), 0, math.cos(az)])
        s, pts = curve(top + hd * 0.05, az, math.radians(35), 2.6, 0.9 * height, power=1.0)
        stem_tube(mb, M, pts[::4], np.linspace(0.035, 0.025, len(pts[::4])), 5, M['banana_stem']['uv_rect'],
                  np.full(len(pts[::4]), sway_top), 0.3, v_scale=0.2)
        end = pts[-1]
        r = M['banana_bunch']['uv_rect']
        for rot in (0.0, math.pi / 2):
            d = np.array([math.cos(rot + az), 0, -math.sin(rot + az)])
            P = np.zeros((3, 2, 3)); UV = np.zeros((3, 2, 2))
            sz = 0.62 * height
            for i in range(3):
                for j, x in enumerate((-1, 1)):
                    P[i, j] = end + np.array([0, -sz * (1 - i / 2) + 0.05, 0]) + d * x * sz / 2
                    UV[i, j] = (r[0] if x < 0 else r[2], r[3] - (r[3] - r[1]) * (i / 2))
            mb.grid(P, UV, np.tile([sway_top, 0.1, 0.3, 1], (6, 1)))
    return mb


def build_alocasia(M, seed, lod=0):
    rng = np.random.default_rng(seed)
    mb = MB()
    n = 7 if lod == 0 else 5
    phi0 = rng.uniform(0, math.tau)
    rect = M['banana_stem']['uv_rect']
    for k in range(n):
        a = k / (n - 1)
        az = phi0 + k * math.radians(137.5)
        hd = np.array([math.sin(az), 0, math.cos(az)])
        pl = rng.uniform(1.0, 1.45) * (1.15 - 0.3 * a)
        s, pts = curve(np.array([0, -0.05, 0]) + hd * 0.04, az, math.radians(lerp(78, 55, a)), lerp(0.3, 0.7, a), pl, power=1.3)
        if lod == 0:
            stem_tube(mb, M, pts[::5], np.linspace(0.028, 0.014, len(pts[::5])), 5, rect,
                      np.linspace(0, 0.4, len(pts[::5])), 0.0, v_scale=0.3)
        tip = pts[-1]
        cell = M[f'alocasia_{k % 3 if k < 6 else 2}']
        L = rng.uniform(0.9, 1.2)
        # blade hangs from the petiole tip: card base (basal lobes) sits behind the attachment
        elev = math.radians(rng.uniform(-25, 5))
        d0 = np.array([math.cos(elev) * math.sin(az), math.sin(elev), math.cos(elev) * math.cos(az)])
        A = tip - d0 * (L * 0.28)
        leaf_card(mb, cell, A, az, elev, rng.uniform(0.3, 0.6), L, math.radians(14), math.radians(24), math.radians(10),
                  rng.random(), sway0=0.4, nrow=6 if lod == 0 else 3, ncol=5 if lod == 0 else 3,
                  roll0=rng.normal(0, 0.15), power=1.4, flutter=0.6)
    return mb


def build_fern(M, seed, lod=0, scale=1.0):
    rng = np.random.default_rng(seed)
    mb = MB()
    n = 16 if lod == 0 else 9
    for k in range(n):
        az = rng.uniform(0, math.tau)
        a = rng.random()
        cell = 'fern_c' if (k < 2 and lod == 0) else rng.choice(['fern_a', 'fern_b'])
        ln = rng.uniform(0.8, 1.25) * scale
        leaf_card(mb, M[cell], np.array([0, 0.0, 0]) + np.array([math.sin(az), 0, math.cos(az)]) * 0.03, az,
                  math.radians(lerp(75, 35, a)), lerp(0.8, 1.6, a), ln, math.radians(10), math.radians(25), math.radians(10),
                  rng.random(), sway0=0.0, nrow=7 if lod == 0 else 4, ncol=3, roll0=rng.normal(0, 0.2), power=1.5,
                  normal_up=0.3)
    return mb


def build_clump(M, names, size, seed, tilt=0.0, ncards=4, rows=3):
    rng = np.random.default_rng(seed)
    mb = MB()
    for c in range(ncards):
        cell = M[names[c % len(names)]]
        u0, v0, u1, v1 = cell['uv_rect']
        ang = c * math.pi / ncards + rng.normal(0, 0.12)
        d = np.array([math.cos(ang), 0, math.sin(ang)])
        nrm = np.array([-d[2], 0, d[0]])
        off = nrm * rng.normal(0, 0.03) + d * rng.normal(0, 0.03)
        P = np.zeros((rows, 3, 3)); UV = np.zeros((rows, 3, 2)); C = np.zeros((rows, 3, 4)); N = np.zeros((rows, 3, 3))
        ph = rng.random()
        for i in range(rows):
            t = i / (rows - 1)
            for j, x in enumerate((-1, 0, 1)):
                # card bows outward toward the top
                out = abs(x) * 0.12 * t * t * size
                lean = nrm * tilt * t * size * (1 if c % 2 else -1)
                P[i, j] = off + d * x * (size / 2 + out) + np.array([0, t * size * (1 - 0.06 * abs(x) * t), 0]) + lean
                UV[i, j] = (lerp(u0, u1, (x + 1) / 2), lerp(v1, v0, t))
                C[i, j] = (t ** 1.5, t, ph, 1)
                N[i, j] = normalize(nrm * 0.25 + np.array([0, 1.0, 0]) * 0.75 + d * x * 0.15)
        mb.grid(P, UV, C, N)
    return mb


def write(name, prims, root_name=None):
    g = GLB()
    mlist = []
    for mb, matfn in prims:
        mlist.append((mb, matfn(g)))
    g.node(root_name or name, mesh=g.mesh(root_name or name, mlist), root=True)
    size = g.write(f'{OUT}/{name}.glb')
    return size


def main():
    if RENDER:
        only = [x.split('=', 1)[1] for x in sys.argv if x.startswith('--only=')]
        meta = json.load(open(META_PATH)) if (only and os.path.exists(META_PATH)) else {}
        jobs = {'understory_atlas': lambda: render_atlas('understory_atlas', 2048, understory_cells()),
                'grass_atlas': lambda: render_atlas('grass_atlas', 1024, grass_cells(), quality=86),
                'groundcover_atlas': lambda: render_atlas('groundcover_atlas', 1024, groundcover_cells(), quality=86)}
        for k, fn in jobs.items():
            if not only or any(o in k for o in only):
                meta[k] = fn()
        json.dump(meta, open(META_PATH, 'w'), indent=1)
    meta = json.load(open(META_PATH))
    U, G, GC = meta['understory_atlas'], meta['grass_atlas'], meta['groundcover_atlas']
    entries = {}

    def mfol(atlas, rough=0.6):
        return lambda g: g.material(atlas.replace('_atlas', '') + '_leaf', base=f'{atlas}.webp', normal=f'{atlas}_n.jpg',
                                    rough=rough, mask=True, cutoff=0.5, double=True, extras={'foliage': True})
    plants = [('banana_a', lambda lod: build_banana('banana_a', U, 7, True, lod, 1.05), 'banana'),
              ('banana_b', lambda lod: build_banana('banana_b', U, 9, False, lod, 0.85), 'banana'),
              ('alocasia', lambda lod: build_alocasia(U, 11, lod), 'plant'),
              ('fern', lambda lod: build_fern(U, 13, lod), 'plant')]
    for name, fn, wind in plants:
        mb0 = fn(0); mb1 = fn(1)
        s0 = write(name, [(mb0, mfol('understory_atlas', 0.55))])
        s1 = write(name + '_lod1', [(mb1, mfol('understory_atlas', 0.55))])
        P = mb0.arrays()[0]
        entries[name] = {'file': name + '.glb', 'tris': mb0.tris, 'bytes': s0,
                         'lod1': {'file': name + '_lod1.glb', 'tris': mb1.tris, 'bytes': s1},
                         'height': round(float(P[:, 1].max()), 2),
                         'canopyRadius': round(float(np.sqrt(P[:, 0] ** 2 + P[:, 2] ** 2).max()), 2),
                         'trunkRadius': 0.13 if name.startswith('banana') else 0.0, 'impostor': None, 'wind': wind}
        print(name, mb0.tris, 'tris', s0 // 1024, 'KB | lod1', mb1.tris, flush=True)
    gm = build_clump(G, ['grass_0', 'grass_1', 'grass_2', 'grass_3'], 0.8, 3, ncards=4, rows=3)
    s = write('grass_clump', [(gm, mfol('grass_atlas', 0.75))])
    entries['grass_clump'] = {'file': 'grass_clump.glb', 'tris': gm.tris, 'bytes': s, 'lod1': None, 'impostor': None,
                              'height': 0.8, 'canopyRadius': 0.5, 'trunkRadius': 0, 'wind': 'grass',
                              'notes': '4 crossed bowed cards (one per grass_atlas cell). Instance heavily with random '
                                       'yaw, scale 0.6-1.3, y-scale 0.7-1.3. Normals point mostly up for soft lighting.'}
    cm = build_clump(GC, ['fern_sprig', 'seedling', 'plantain', 'vine'], 0.5, 4, tilt=0.25, ncards=4, rows=2)
    s = write('groundcover_clump', [(cm, mfol('groundcover_atlas', 0.7))])
    entries['groundcover_clump'] = {'file': 'groundcover_clump.glb', 'tris': cm.tris, 'bytes': s, 'lod1': None,
                                    'impostor': None, 'height': 0.5, 'canopyRadius': 0.35, 'trunkRadius': 0,
                                    'wind': 'grass', 'notes': 'Low weeds / fern sprigs, 4 tilted cards.'}
    print('grass', gm.tris, 'groundcover', cm.tris, flush=True)
    index_update(entries)


if __name__ == '__main__':
    main()
