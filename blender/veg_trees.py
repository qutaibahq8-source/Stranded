"""Tropical broadleaf canopy trees: leaf-cluster atlas (Cycles) + tree_tropical_a / _b GLBs (+ _lod1).

tree_tropical_a: tropical almond (Terminalia catappa) - pagoda-like horizontal branch tiers, rosettes of large
                 obovate leaves at the twig tips, a few red/orange old leaves, flared base. ~12 m.
tree_tropical_b: spreading beach-forest tree (Calophyllum / breadfruit character) - buttressed, leaning stout trunk
                 splitting into big limbs, broad dome canopy of glossy elliptic leaves. ~14 m.
Bark: tree_bark.jpg (Poly Haven chinese_hackberry_bark, CC0).  Wind COLOR_0 as in veg_palms.py.
Run: /tmp/claude-0/bpyvenv/bin/python blender/veg_trees.py [--no-render]
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

from veg_common import GLB, MB, OUT, SRC, index_update, lerp, normalize, rot_axis, smoothstep, tube  # noqa: E402
from veg_plants import C3, Geo, leaf_grid, render_atlas, strand  # noqa: E402

RENDER = '--no-render' not in sys.argv
META = SRC + '/tree_atlas.json'
UP = np.array([0.0, 1.0, 0.0])


# ------------------------------------------------------------------ leaf clusters (render space, top-down)
def rosette(g, rng, cx, cy, n, L, W, red=0.0, shape='obovate', z=0.0, base_col=None):
    base_col = C3(50, 84, 28) if base_col is None else base_col
    for k in range(n):
        ang = k / n * math.tau + rng.normal(0, 0.15)
        ln = L * rng.uniform(0.7, 1.1)
        c = base_col * rng.uniform(0.85, 1.15)
        mid = C3(130, 150, 70)
        dry = 0.0
        r = rng.random()
        if r < red:
            c = [C3(168, 52, 28), C3(196, 112, 36), C3(186, 160, 52), C3(140, 40, 30)][rng.integers(0, 4)] * rng.uniform(0.85, 1.1)
            mid = c * 1.2
            dry = rng.uniform(0, 0.15)
        leaf_grid(g, (cx + math.sin(ang) * 0.02, cy + math.cos(ang) * 0.02), ang, ln, W * rng.uniform(0.8, 1.1), shape=shape,
                  rows=9, cols=7, col=c, mid=mid, tip=C3(100, 70, 40), dry=dry, cup=0.25, z=z + 0.004 * k,
                  vein_ang=58, vein_freq=110, rng=rng, curl=rng.normal(0, 0.25), droop=0.0)
    # young leaves in the centre
    for k in range(3):
        ang = rng.uniform(0, math.tau)
        leaf_grid(g, (cx, cy), ang, L * 0.35, W * 0.4, shape=shape, rows=6, cols=5, col=C3(96, 130, 40), mid=C3(150, 170, 90),
                  cup=0.2, z=z + 0.06, rng=rng)


def cluster_terminalia(g, rng, red):
    # twig from the bottom edge to the main rosette + 2 side rosettes
    strand(g, np.array([[0.0, 0.0, 0.0], [0.02, 0.35, 0.01], [0.0, 0.62, 0.02]]), 0.012, 0.008, C3(90, 75, 60), sides=5)
    rosette(g, rng, 0.0, 0.66, 12, 0.36, 0.17, red=red, z=0.03)
    for sx, sy in ((-0.38, 0.4), (0.36, 0.46)):
        strand(g, np.array([[0.01, 0.3, 0.0], [sx * 0.6, sy, 0.01], [sx, sy + 0.04, 0.015]]), 0.007, 0.005, C3(90, 75, 60), sides=4)
        rosette(g, rng, sx, sy + 0.06, 9, 0.26, 0.13, red=red, z=0.0)
    return {'L': 1.4}


def cluster_spray(g, rng, dense=False):
    n_tw = 5 if not dense else 7
    for t in range(n_tw):
        ang = (t / (n_tw - 1) - 0.5) * 1.6 + rng.normal(0, 0.1)
        ln = rng.uniform(0.7, 1.1) * (0.85 if dense else 1.0)
        pts = np.array([[0.4 * math.sin(ang) * q * ln * 1.4, 0.05 + q * ln * math.cos(ang * 0.7), 0.01 * t] for q in np.linspace(0, 1, 6)])
        strand(g, pts, 0.008, 0.004, C3(96, 80, 60), sides=4)
        nl = 7 if not dense else 9
        for j in range(nl):
            q = 0.25 + 0.75 * j / (nl - 1)
            p = pts[0] + (pts[-1] - pts[0]) * q
            for side in (-1, 1):
                a = ang * 0.7 + side * rng.uniform(0.6, 1.1)
                L = (0.2 if not dense else 0.13) * rng.uniform(0.8, 1.15)
                col = (C3(40, 78, 30) if not dense else C3(46, 82, 26)) * rng.uniform(0.85, 1.15)
                if rng.random() < 0.05:
                    col = C3(170, 150, 50)
                leaf_grid(g, p[:2], a, L, L * 0.45, shape='elliptic', rows=8, cols=5, col=col, mid=C3(120, 150, 70),
                          cup=0.3, z=0.02 + 0.003 * j, vein_ang=70, vein_freq=260, rng=rng, curl=rng.normal(0, 0.2))
        # terminal leaves
        leaf_grid(g, pts[-1][:2], ang * 0.7, 0.18, 0.08, shape='elliptic', rows=8, cols=5, col=C3(60, 100, 34), cup=0.3, z=0.05,
                  rng=rng)
    return {'L': 1.4}


def tree_cells():
    return [
        {'name': 'terminalia', 'px': (0, 0, 1024, 1024), 'world_w': 1.4, 'y_off': 0.0, 'seed': 101,
         'fn': lambda g, rng: cluster_terminalia(g, rng, 0.06)},
        {'name': 'terminalia_red', 'px': (1024, 0, 1024, 1024), 'world_w': 1.4, 'y_off': 0.0, 'seed': 102,
         'fn': lambda g, rng: cluster_terminalia(g, rng, 0.45)},
        {'name': 'spray', 'px': (0, 1024, 1024, 1024), 'world_w': 1.4, 'y_off': 0.0, 'seed': 103,
         'fn': lambda g, rng: cluster_spray(g, rng, False)},
        {'name': 'spray_dense', 'px': (1024, 1024, 1024, 1024), 'world_w': 1.4, 'y_off': 0.0, 'seed': 104,
         'fn': lambda g, rng: cluster_spray(g, rng, True)},
    ]


# ------------------------------------------------------------------ tree structure (three.js space)
class Branch:
    def __init__(self, pts, radii, level, sway0, sway1):
        self.pts, self.radii, self.level, self.sway0, self.sway1 = pts, radii, level, sway0, sway1


def limb(p0, d0, length, r0, r1, n=8, gravity=0.0, wobble=0.15, rng=None, up_bias=0.0):
    pts = [np.array(p0, float)]
    d = normalize(np.array(d0, float))
    seg = length / (n - 1)
    for i in range(1, n):
        d = normalize(d + np.array([0, -gravity * seg + up_bias * seg, 0]) + rng.normal(0, wobble * seg, 3))
        pts.append(pts[-1] + d * seg)
    return np.array(pts), np.linspace(r0, r1, n)


def trunk_mesh(mb, pts, radii, sides, buttress=0, rng=None, sway_top=0.15):
    k = len(pts)
    H = pts[-1][1]
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    arc = np.concatenate([[0], np.cumsum(seg)])
    nlobes = buttress
    ph = rng.uniform(0, math.tau) if rng is not None else 0

    def rad_fn(i, a):
        h = pts[i][1]
        if not nlobes:
            return 1.0
        fl = np.exp(-max(h, 0) / 0.9)
        return 1.0 + fl * (0.9 * np.maximum(np.cos(nlobes * (a + ph) / 1.0), 0) ** 3 + 0.25)
    circ = 2 * math.pi * float(np.mean(radii))
    tiles = max(1, round(circ / 0.9))
    cols = np.column_stack([sway_top * np.clip(pts[:, 1] / max(H, 1e-3), 0, 1) ** 2, np.zeros(k), np.zeros(k), np.ones(k)])
    tube(mb, pts, radii, sides, uv_u=(0, tiles), uv_v=arc / 1.8, colors=cols, rad_fn=rad_fn)


def branch_mesh(mb, br, sides, phase):
    k = len(br.pts)
    seg = np.linalg.norm(np.diff(br.pts, axis=0), axis=1)
    arc = np.concatenate([[0], np.cumsum(seg)])
    sw = np.linspace(br.sway0, br.sway1, k)
    cols = np.column_stack([sw, np.zeros(k), np.full(k, phase), np.ones(k)])
    tube(mb, br.pts, br.radii, sides, uv_u=(0, 1 if br.radii[0] > 0.06 else 0.5), uv_v=arc / 1.8 + phase * 3, colors=cols)


def cluster_card(mb, cell, centre, fwd, size, rng, sway, phase, tilt=0.35, segs=2, dome=0.12, nrm=None, canopy=None):
    """Square-ish leaf-cluster card; the cell's twig end points back toward the branch.
    fwd: direction away from the branch; nrm: card facing (default up); canopy: (centre, radii) -> vertex normals
    blend toward the outward canopy direction (soft volumetric shading) and COLOR_0.a = canopy occlusion."""
    n0 = UP if nrm is None else normalize(np.asarray(nrm, float))
    f = np.asarray(fwd, float) + rng.normal(0, 0.05, 3)
    f = f - n0 * np.dot(f, n0)
    if np.linalg.norm(f) < 1e-4:
        f = np.cross(n0, [1.0, 0, 0])
    f = normalize(f)
    s = normalize(np.cross(f, n0))            # s x f = n0 -> atlas right/up/out map to s/f/n (normal-map handedness)
    R = rot_axis(s, rng.normal(0, tilt) - 0.12) @ rot_axis(f, rng.normal(0, tilt))
    f2, s2, n2 = R @ f, R @ s, R @ n0
    u0, v0, u1, v1 = cell['uv_rect']
    n = segs + 1
    P = np.zeros((n, n, 3)); UV = np.zeros((n, n, 2)); C = np.zeros((n, n, 4)); N = np.zeros((n, n, 3))
    for i in range(n):
        for j in range(n):
            a = i / segs; b = j / segs
            x, y = (b - 0.5) * 2, a          # y: 0 at twig end (cell bottom) -> 1 far edge
            rr = math.hypot(x, (y - 0.5) * 2)
            P[i, j] = centre + f2 * (y - 0.12) * size + s2 * x * size / 2 + n2 * (dome * size * (1 - min(1, rr) ** 2) - 0.05 * size * rr)
            UV[i, j] = (lerp(u0, u1, b), lerp(v1, v0, a))
            ao = 1.0
            nn = n2 * 0.6 + (P[i, j] - centre) / max(size, 1e-3) * 0.6 + UP * 0.3
            if canopy is not None:
                cc, cr = canopy
                o = (P[i, j] - cc) / cr
                d = float(np.linalg.norm(o))
                nn = n2 * 0.3 + normalize(o) * 0.75 + (P[i, j] - centre) / max(size, 1e-3) * 0.25
                ao = float(np.clip(0.3 + 0.75 * d ** 1.6, 0.3, 1.0)) * float(np.clip(0.75 + 0.35 * o[1], 0.55, 1.0))
            C[i, j] = (min(1.0, sway + 0.15 * rr), min(1.0, 0.3 + 0.7 * rr), phase, ao)
            N[i, j] = normalize(nn)
    mb.grid(P, UV, C, N)


def build_tree_a(M, lod=0, seed=7):
    rng = np.random.default_rng(seed)
    wood, leaves = MB(), MB()
    H = 10.5
    canopy = (np.array([0.0, 7.4, 0.0]), np.array([6.2, 3.8, 6.2]))
    tp, tr = limb((0, -0.4, 0), (0.04, 1, 0.02), H + 0.4, 0.42, 0.1, n=14 if lod == 0 else 7, wobble=0.03, rng=rng, up_bias=0.0)
    tr = tr * (1 + 0.25 * np.exp(-np.maximum(tp[:, 1], 0) / 1.2))
    trunk_mesh(wood, tp, tr, 12 if lod == 0 else 6, buttress=5 if lod == 0 else 0, rng=rng)
    tiers = [(3.4, 5.8, 6), (5.2, 5.0, 6), (6.9, 4.2, 5), (8.5, 3.3, 5), (9.9, 2.3, 4)]
    cells_main = ['terminalia', 'terminalia', 'terminalia_red', 'terminalia', 'spray_dense']
    keep = 1.0 if lod == 0 else 0.42
    big = 1.0 if lod == 0 else 1.3
    segs = 2 if lod == 0 else 1
    for ti, (h, ln, nb) in enumerate(tiers):
        ia = int(np.argmin(np.abs(tp[:, 1] - h)))
        base = tp[ia]
        az0 = rng.uniform(0, math.tau)
        for b in range(nb):
            az = az0 + b * math.tau / nb + rng.normal(0, 0.25)
            d = np.array([math.sin(az), rng.uniform(0.1, 0.28), math.cos(az)])
            L = ln * rng.uniform(0.8, 1.1)
            pts, rad = limb(base, d, L, tr[ia] * 0.55, 0.03, n=7 if lod == 0 else 4, gravity=0.0, wobble=0.07, rng=rng,
                            up_bias=0.03)
            sway0 = 0.15 * (h / H) ** 2
            ph = rng.random()
            if lod == 0 or ti < 4:
                branch_mesh(wood, Branch(pts, rad, 1, sway0, 0.55), 6 if lod == 0 else 4, ph)
            # foliage plates along the outer 2/3 of the limb: one card each side + one on top
            npos = max(2, int(L * 0.66 / 0.75))
            for k in range(npos):
                q = 0.36 + 0.64 * k / max(npos - 1, 1)
                p = pts[0] + (pts[-1] - pts[0]) * q + rng.normal(0, 0.08, 3)
                for side in (-1, 0, 1):
                    if rng.random() > keep:
                        continue
                    sd = normalize(np.cross(d, UP)) * side
                    out = normalize(sd * 0.9 + d * (0.5 if side else 1.0))
                    c = p + out * rng.uniform(0.3, 0.7) * (1 if side else 0.4) + np.array([0, rng.uniform(0.05, 0.3) + (0.25 if side == 0 else 0), 0])
                    if lod == 0 and side and rng.random() < 0.5:
                        sp, sr = limb(p, c - p, np.linalg.norm(c - p), 0.03, 0.012, n=3, wobble=0.04, rng=rng)
                        branch_mesh(wood, Branch(sp, sr, 2, lerp(0.15, 0.55, q), 0.7), 3, ph)
                    cell = M[cells_main[rng.integers(0, 5)]]
                    cluster_card(leaves, cell, c, out, rng.uniform(1.8, 2.4) * big, rng, lerp(0.45, 0.8, q), rng.random(),
                                 tilt=0.22, segs=segs, canopy=canopy)
            # terminal plate
            cluster_card(leaves, M[cells_main[rng.integers(0, 4)]], pts[-1] + np.array([0, 0.15, 0]), d,
                         rng.uniform(2.0, 2.5) * big, rng, 0.85, rng.random(), tilt=0.25, segs=segs, canopy=canopy)
    # crown top
    for k in range(6 if lod == 0 else 3):
        az = rng.uniform(0, math.tau)
        cluster_card(leaves, M['terminalia'], tp[-1] + np.array([math.sin(az) * 0.7, rng.uniform(0.1, 0.7), math.cos(az) * 0.7]),
                     np.array([math.sin(az), 0, math.cos(az)]), 1.9 * big, rng, 0.6, rng.random(), tilt=0.35, segs=segs,
                     canopy=canopy)
    return wood, leaves


def build_tree_b(M, lod=0, seed=11):
    rng = np.random.default_rng(seed)
    wood, leaves = MB(), MB()
    lean = np.array([0.16, 1, 0.07])
    tp, tr = limb((0, -0.5, 0), lean, 5.0, 0.64, 0.44, n=8 if lod == 0 else 5, wobble=0.04, rng=rng, up_bias=0.05)
    trunk_mesh(wood, tp, tr, 14 if lod == 0 else 7, buttress=5 if lod == 0 else 0, rng=rng, sway_top=0.08)
    top = tp[-1]
    canopy = (np.array([top[0], 10.6, top[2]]), np.array([7.0, 4.4, 7.0]))
    cells = ['spray', 'spray', 'spray_dense']
    keep = 1.0 if lod == 0 else 0.4
    big = 1.0 if lod == 0 else 1.35
    segs = 2 if lod == 0 else 1
    leafpts = []   # (position, branch direction, sway, phase, n_cards)

    def grow(p0, d, L, r0, level, sway0, ph):
        n = 7 if lod == 0 else 4
        pts, rad = limb(p0, d, L, r0, r0 * 0.5, n=n, gravity=0.03 * level, wobble=0.1, rng=rng, up_bias=0.0)
        sway1 = min(0.9, sway0 + 0.25)
        if lod == 0 or level <= 1:
            branch_mesh(wood, Branch(pts, rad, level, sway0, sway1), [8, 6, 4][level] if lod == 0 else 4, ph)
        dd = normalize(pts[-1] - pts[-2])
        if level >= 1:
            for q in (0.55, 0.8):
                ip = int(q * (len(pts) - 1))
                leafpts.append((pts[ip], dd, lerp(sway0, sway1, q), ph, 1 if level == 1 else 2))
        if level == 2:
            leafpts.append((pts[-1], dd, sway1, ph, 4))
            return
        nk = 3 if level == 0 else 2
        for k in range(nk):
            q = 1.0 if k == 0 else rng.uniform(0.5, 0.85)
            ip = min(len(pts) - 1, int(q * (len(pts) - 1)))
            out = normalize(np.array([pts[ip][0] - top[0], 0, pts[ip][2] - top[2]]) + 1e-6)
            nd = normalize(dd * 0.7 + out * 0.4 + rng.normal(0, 0.3, 3) + np.array([0, 0.35 - 0.2 * level, 0]))
            grow(pts[ip], nd, L * rng.uniform(0.55, 0.7), rad[ip] * 0.8, level + 1, lerp(sway0, sway1, q), ph)
    nl = 5
    az0 = rng.uniform(0, math.tau)
    for k in range(nl):
        az = az0 + k * math.tau / nl + rng.normal(0, 0.25)
        el = rng.uniform(1.25, 1.7)
        d = np.array([math.sin(az), el, math.cos(az)])
        grow(top - np.array([0, rng.uniform(0, 0.6), 0]), d, rng.uniform(4.0, 4.8), 0.3, 0, 0.12, rng.random())
    grow(top, np.array([0.05, 1.0, 0.03]), 3.4, 0.3, 0, 0.12, rng.random())   # central leader fills the dome
    for (p, d, sw, ph, nc) in leafpts:
        for k in range(nc):
            if rng.random() > keep:
                continue
            o = normalize(p - canopy[0])
            c = p + rng.normal(0, 0.55, 3) * np.array([1, 0.6, 1]) + o * rng.uniform(0.2, 0.8)
            nrm = normalize(UP * 0.7 + o * 0.6 + rng.normal(0, 0.15, 3))
            cluster_card(leaves, M[cells[rng.integers(0, 3)]], c, o + d * 0.5, rng.uniform(2.3, 3.0) * big, rng,
                         min(1.0, sw + 0.1), ph, tilt=0.35, segs=segs, dome=0.15, nrm=nrm, canopy=canopy)
    return wood, leaves


def write_tree(name, wood, leaves):
    g = GLB()
    mb_ = g.material('tree_bark', base='tree_bark.jpg', normal='tree_bark_n.jpg', mr='tree_bark_arm.jpg', ao='tree_bark_arm.jpg',
                     rough=1.0, metal=1.0, color=(0.85, 0.82, 0.78, 1))
    ml = g.material('tree_leaf', base='tree_leaf_atlas.webp', normal='tree_leaf_atlas_n.jpg', rough=0.5, mask=True, cutoff=0.5,
                    double=True, extras={'foliage': True})
    kids = [g.node('trunk', mesh=g.mesh('trunk', [(wood, mb_)])), g.node('canopy', mesh=g.mesh('canopy', [(leaves, ml)]))]
    g.node(name, children=kids, root=True)
    return g.write(f'{OUT}/{name}.glb')


def main():
    if RENDER:
        meta = render_atlas('tree_leaf_atlas', 2048, tree_cells(), quality=86)
        json.dump(meta, open(META, 'w'), indent=1)
    M = json.load(open(META))
    entries = {}
    for name, fn in (('tree_tropical_a', build_tree_a), ('tree_tropical_b', build_tree_b)):
        w0, l0 = fn(M, 0)
        w1, l1 = fn(M, 1)
        s0 = write_tree(name, w0, l0)
        s1 = write_tree(name + '_lod1', w1, l1)
        P = np.concatenate([w0.arrays()[0], l0.arrays()[0]])
        Pl = l0.arrays()[0]
        cx, cz = float(Pl[:, 0].mean()), float(Pl[:, 2].mean())
        entries[name] = {'file': name + '.glb', 'tris': w0.tris + l0.tris, 'bytes': s0,
                         'lod1': {'file': name + '_lod1.glb', 'tris': w1.tris + l1.tris, 'bytes': s1},
                         'height': round(float(P[:, 1].max()), 2),
                         'canopyRadius': round(float(np.sqrt((Pl[:, 0] - cx) ** 2 + (Pl[:, 2] - cz) ** 2).max()), 2),
                         'canopyCenter': [round(cx, 2), round(cz, 2)],
                         'trunkRadius': 0.5 if name.endswith('a') else 0.7, 'nodes': ['trunk', 'canopy'], 'wind': 'tree'}
        print(name, w0.tris + l0.tris, 'tris', s0 // 1024, 'KB | lod1', w1.tris + l1.tris, '| h=%.1f' % P[:, 1].max(),
              'canopyR', entries[name]['canopyRadius'], flush=True)
    index_update(entries)


if __name__ == '__main__':
    main()
