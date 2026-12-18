"""Coconut palms (Cocos nucifera) + coconut / dry-frond pickups, written straight to GLB (three.js space).

Needs: palm_frond_atlas.* (veg_frond_atlas.py), palm bark JPGs (prepared by veg_textures.py).
Outputs web/assets/veg/{palm_tall,palm_medium,palm_beach_lean,palm_young}[_lod1].glb, coconut.glb,
palm_frond_dry.glb, coconut.jpg/coconut_n.jpg, and INDEX.json entries.

Wind vertex colours (COLOR_0, linear 0..1):
  R = sway weight   (0 at trunk base, ~0.25-0.35 at the crown, 1 at frond tips)
  G = flutter weight (0 on rachis / trunk, -> 1 at leaflet edges and frond tips)
  B = per-frond random phase 0..1 (trunk 0)
  A = 1
Run: /tmp/claude-0/bpyvenv/bin/python blender/veg_palms.py
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

from veg_common import (GLB, MB, OUT, SRC, encode_normals, frames_along, index_update, lerp, lin2srgb,  # noqa: E402
                        normalize, rgb255, rot_axis, save_image, smoothstep, srgb2lin, tube)

ATLAS = json.load(open(SRC + '/palm_frond_atlas.json'))
CELLS = {c['name']: c for c in ATLAS['cells']}
MISC = ATLAS['misc']
LA = ATLAS['frond_length_m']
UP = np.array([0.0, 1.0, 0.0])

FROND_TEX = 'palm_frond_atlas.webp'
FROND_N = 'palm_frond_atlas_n.jpg'
BARK_TEX, BARK_N, BARK_ARM = 'palm_bark.jpg', 'palm_bark_n.jpg', 'palm_bark_arm.jpg'
NUT_TEX, NUT_N = 'coconut.jpg', 'coconut_n.jpg'


def wind(r, g, b, n=1):
    return np.tile([r, g, b, 1.0], (n, 1))


# ---------------------------------------------------------------------------------------------
# trunk
# ---------------------------------------------------------------------------------------------
class Trunk:
    def __init__(self, length, lean0, lean1, lean_az, wave, r_mid, r_top, seed, rings=44, sides=16, bulb=1.0):
        rng = np.random.default_rng(seed)
        self.length = length
        n = rings
        # ring parameter: denser near the base (bulb) and the crown
        t = np.linspace(0, 1, n)
        t = t + 0.06 * np.sin(t * math.pi) * -1
        t = np.clip(t ** 1.25, 0, 1)
        self.t = t
        s = t * length
        lean = np.radians(lerp(lean0, lean1, smoothstep(0, 1, t) ** 0.8))
        az = lean_az + np.radians(rng.normal(0, 6)) * np.sin(t * math.pi * 1.3)
        d = np.stack([np.sin(lean) * np.sin(az), np.cos(lean), np.sin(lean) * np.cos(az)], 1)
        pts = np.zeros((n, 3))
        for i in range(1, n):
            pts[i] = pts[i - 1] + 0.5 * (d[i] + d[i - 1]) * (s[i] - s[i - 1])
        # sinuous wobble perpendicular to the lean
        side = normalize(np.cross(UP, [math.sin(lean_az), 0, math.cos(lean_az)]))
        ph = rng.uniform(0, math.tau)
        wob = wave * np.sin(t * math.pi * 2.2 + ph) * smoothstep(0, 0.25, t)
        wob2 = wave * 0.6 * np.sin(t * math.pi * 1.4 + ph * 1.7) * smoothstep(0, 0.25, t)
        pts += side[None, :] * wob[:, None] + np.array([math.sin(lean_az), 0, math.cos(lean_az)])[None, :] * wob2[:, None]
        pts[0] = (0, -0.35, 0)          # sink below ground
        pts[1] = pts[1] * np.array([1, 0, 1]) + np.array([0, max(pts[1][1], 0.12), 0])
        self.pts = pts
        h = s
        r = lerp(r_mid, r_top, smoothstep(0.1, 0.95, t))
        r = r * (1 + bulb * 0.95 * np.exp(-np.maximum(h - 0.0, 0) / 0.45)) * (1 + 0.08 * np.exp(-h / 1.8))
        r = r * (1 + 0.16 * smoothstep(length - 1.0, length, h))          # crown-shaft swelling
        r = r * (1 + 0.02 * np.sin(h * 3.1 + ph))
        self.r = r
        self.sides = sides
        self.top = pts[-1]
        self.top_dir = normalize(pts[-1] - pts[-3])

    def radius_at_height(self, y):
        return float(np.interp(y, self.pts[:, 1], self.r))

    def nearest(self, p):
        """distance from p to trunk axis (polyline), returns (dist, radius, axis_point)."""
        a, b = self.pts[:-1], self.pts[1:]
        ab = b - a
        tt = np.clip(((p - a) * ab).sum(1) / np.maximum((ab * ab).sum(1), 1e-9), 0, 1)
        q = a + ab * tt[:, None]
        dd = np.linalg.norm(p - q, axis=1)
        i = int(np.argmin(dd))
        return dd[i], lerp(self.r[i], self.r[i + 1], tt[i]), q[i]

    def mesh(self, mb, sides=None, rings=None, tile_v=2.0):
        sides = sides or self.sides
        pts, r = self.pts, self.r
        if rings and rings < len(pts):
            idx = np.unique(np.round(np.linspace(0, len(pts) - 1, rings)).astype(int))
            pts, r = pts[idx], r[idx]
        seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
        arc = np.concatenate([[0], np.cumsum(seg)])
        v = arc / tile_v
        hn = np.clip(pts[:, 1] / max(self.top[1], 1e-3), 0, 1)
        cols = np.column_stack([0.3 * hn ** 2, np.zeros(len(pts)), np.zeros(len(pts)), np.ones(len(pts))])
        P = tube(mb, pts, r, sides, uv_u=(0.0, 1.0), uv_v=v, colors=cols, up=(1, 0, 0))
        # helical drift of u to hide texture repetition
        uv = mb.UV[-1]
        uv[:, 0] += np.repeat(v, sides + 1) * 0.17
        return P


def roots(mb, trunk, rng, n=34, lod=0):
    """Exposed fibrous root mass around the bulb."""
    for i in range(n):
        az = (i / n) * math.tau + rng.normal(0, 0.12)
        hy = rng.uniform(0.02, 0.42) * (1 if lod == 0 else 0.6)
        rr = trunk.radius_at_height(hy) * 0.97
        p0 = np.array([math.sin(az) * rr, hy, math.cos(az) * rr])
        out = np.array([math.sin(az), 0, math.cos(az)])
        ln = rng.uniform(0.25, 0.6) + hy * 0.6
        pts = []
        for k in range(4):
            tt = k / 3
            pts.append(p0 + out * ln * tt * 0.75 + np.array([0, -(hy + 0.12) * tt ** 1.4, 0]))
        pts = np.array(pts)
        rad = np.array([1.0, 0.85, 0.65, 0.4]) * rng.uniform(0.010, 0.02)
        cols = np.tile([0.0, 0.0, 0.0, 1.0], (4, 1))
        u0 = rng.uniform(0, 0.8)
        tube(mb, pts, rad, 3, uv_u=(u0, u0 + 0.08), uv_v=np.linspace(0, ln / 2.0, 4) + rng.uniform(0, 3), colors=cols)


# ---------------------------------------------------------------------------------------------
# fronds
# ---------------------------------------------------------------------------------------------
def frond_curve(A, az, elev0, droop, length, nrow, s_start, twist=0.0, side_curl=0.0, power=1.6, trunk=None,
                clear=0.12):
    """Rachis points for s in linspace(s_start,1,nrow) (plus petiole points from 0). Returns s, pts, dirs, lat."""
    ns = 40
    s = np.linspace(0, 1, ns)
    elev = elev0 - droop * s ** power
    azs = az + side_curl * s ** 2
    d = np.stack([np.cos(elev) * np.sin(azs), np.sin(elev), np.cos(elev) * np.cos(azs)], 1)
    pts = np.zeros((ns, 3))
    pts[0] = A
    for i in range(1, ns):
        pts[i] = pts[i - 1] + 0.5 * (d[i] + d[i - 1]) * length / (ns - 1)
    if trunk is not None:   # keep hanging fronds off the trunk
        for i in range(ns):
            dist, rr, q = trunk.nearest(pts[i])
            need = rr + clear * min(1.0, s[i] * 4 + 0.3)
            if dist < need:
                dv = pts[i] - q
                dv[1] = 0
                dv = normalize(dv) if np.linalg.norm(dv) > 1e-6 else np.array([math.sin(az), 0, math.cos(az)])
                pts[i] = q + dv * need + np.array([0, pts[i][1] - q[1], 0])
                if i + 1 < ns:
                    shift = pts[i] - (pts[i - 1] + 0.5 * (d[i] + d[i - 1]) * length / (ns - 1))
                    pts[i + 1:] += shift * 0.0
    return s, pts


def resample(s_src, pts, s_new):
    return np.stack([np.interp(s_new, s_src, pts[:, k]) for k in range(3)], 1)


def card_frame(pts, roll):
    T = normalize(np.gradient(pts, axis=0))
    lat = np.cross(T, UP)
    bad = np.linalg.norm(lat, axis=1) < 1e-4
    lat[bad] = (1, 0, 0)
    lat = normalize(lat)
    nrm = normalize(np.cross(lat, T))     # points 'up' (card top side == rendered side)
    # roll around T
    out_l, out_n = [], []
    for i in range(len(pts)):
        R = rot_axis(T[i], roll[i])
        out_l.append(R @ lat[i]); out_n.append(R @ nrm[i])
    return T, np.array(out_l), np.array(out_n)


def frond(mb_card, mb_tube, A, az, elev0, droop, length, cell, rng, fold0, fold1, edge_droop, phase,
          sway0=0.3, nrow=12, ncol=7, roll0=0.0, twist=0.0, tube_sides=5, lod=0, trunk=None, petiole='green',
          side_curl=0.0, power=1.6, card_from=None, tube_to=0.8, width_scale=1.0, clear=0.12):
    """One frond: V-folded curved card + petiole/rachis tube.  fold (rad) > 0 = leaflets droop (roof), < 0 = V up."""
    c = CELLS[cell]
    s0 = c['leaf_start']
    sc = length / LA
    s_src, pts_src = frond_curve(A, az, elev0, droop, length, nrow, s0, twist, side_curl, power, trunk, clear)
    s_card0 = (s0 - 0.03) if card_from is None else card_from
    srow = np.linspace(s_card0, 1.0, nrow)
    srow = s_card0 + (1 - s_card0) * (np.linspace(0, 1, nrow) ** 0.85)
    P0 = resample(s_src, pts_src, srow)
    roll = roll0 + twist * (srow - s_card0) ** 1.5
    T, lat, nrm = card_frame(P0, roll)
    env_s = np.linspace(0, 1, len(c['envelope']))
    env = np.array(c['envelope'])
    # card half width: max envelope over neighbouring rows, real metres
    W = np.array([env[(env_s >= a - 0.045) & (env_s <= a + 0.045)].max() for a in srow]) * sc * 1.04 + 0.03 * sc
    W *= width_scale
    # never sample outside the atlas cell (cells are 384 px wide; keep a 3 px guard)
    u_half = (ATLAS.get('cell_px', 384) / 2 - 3) / ATLAS['size']
    W = np.minimum(W, u_half / (c['u_per_m'] / sc / width_scale))
    if card_from is not None and card_from < s0:
        W = np.maximum(W, 0.06 * sc)
    xs = np.linspace(-1, 1, ncol)
    fold = lerp(fold0, fold1, (srow - s_card0) / (1 - s_card0))
    P = np.zeros((nrow, ncol, 3)); UV = np.zeros((nrow, ncol, 2)); C = np.zeros((nrow, ncol, 4))
    for i in range(nrow):
        for j, x in enumerate(xs):
            ax = abs(x)
            # piecewise profile: inner part at angle fold, outer part bends a further edge_droop
            inner = min(ax, 0.5)
            outer = max(ax - 0.5, 0)
            a1 = fold[i]
            a2 = fold[i] + edge_droop * (0.4 + 0.6 * (srow[i] - s_card0))
            dl = inner * math.cos(a1) + outer * math.cos(a2)
            dz = inner * math.sin(a1) + outer * math.sin(a2)
            off = lat[i] * (np.sign(x) * dl * W[i]) - nrm[i] * (dz * W[i])
            P[i, j] = P0[i] + off
            u = c['u_center'] + x * W[i] * c['u_per_m'] / sc / width_scale
            v = c['v_base'] + srow[i] * (c['v_tip'] - c['v_base'])
            UV[i, j] = (u, v)
            sway = sway0 + (1 - sway0) * min(1.0, srow[i]) ** 1.3
            fl = min(1.0, ax ** 0.8 * (0.35 + 0.65 * srow[i]) + 0.15 * srow[i] ** 3)
            C[i, j] = (sway, fl, phase, 1.0)
    # normals: geometric, softened toward the card normal (less faceted V)
    tmp = MB(); tmp.grid(P, UV, C)
    Ng = tmp.N[0].reshape(nrow, ncol, 3)
    N = normalize(Ng * 0.75 + nrm[:, None, :] * 0.35)
    mb_card.grid(P, UV, C, N)
    # petiole + rachis tube (LOD0 only)
    if mb_tube is not None and tube_to > 0:
        st = np.concatenate([np.linspace(0, s0, 5), np.linspace(s0, tube_to, 6)[1:]])
        Pt = resample(s_src, pts_src, st)
        rad = np.interp(st, [0, 0.04, s0, 0.5, 1.0], [0.07, 0.055, 0.03, 0.014, 0.004]) * sc ** 0.8
        mis = MISC['petiole_green' if petiole == 'green' else 'petiole_dead']
        vv = mis['v'][0] + (mis['v'][1] - mis['v'][0]) * (st / max(tube_to, 1e-3))
        sway = sway0 + (1 - sway0) * st ** 1.3
        cols = np.column_stack([sway, np.zeros(len(st)), np.full(len(st), phase), np.ones(len(st))])
        # flatten the petiole (wider than deep), groove on top
        tube(mb_tube, Pt, rad, tube_sides, uv_u=(mis['u'][0] + 0.003, mis['u'][1] - 0.003), uv_v=vv, colors=cols,
             up=tuple(UP), ellipse=(1.0, 0.65))
    return P0, W


# ---------------------------------------------------------------------------------------------
# coconuts
# ---------------------------------------------------------------------------------------------
NUT_COLS = 4   # coconut.jpg: 4 columns (green, yellow-green, orange-brown, dry brown)


def nut_mesh(mb, centre, axis, size, col_idx, rng, sway, phase, seg=(9, 7), pointy=0.25):
    """Ovoid coconut with 3 faint ridges; axis points from stalk (calyx) to tip."""
    nu, nv = seg
    axis = normalize(axis)
    ref = np.array([1.0, 0, 0]) if abs(axis[0]) < 0.9 else np.array([0, 0, 1.0])
    b1 = normalize(np.cross(axis, ref)); b2 = np.cross(axis, b1)
    rot = rng.uniform(0, math.tau)
    th = np.linspace(0, math.tau, nu + 1)
    ph = np.linspace(0, math.pi, nv + 1)
    P = np.zeros((nv + 1, nu + 1, 3)); UV = np.zeros((nv + 1, nu + 1, 2))
    L = size * 1.12; R = size * 0.5
    for i, p in enumerate(ph):
        z = -math.cos(p)          # -1 at calyx (stalk) .. +1 at tip
        rr = math.sin(p) * R * (1 - pointy * max(z, 0) ** 2) * (1 + 0.06 * (1 - z))
        for j, t in enumerate(th):
            ridge = 1 + 0.07 * math.cos(3 * (t + rot)) * math.sin(p)
            P[i, j] = centre + axis * (z * L * 0.5 + (pointy * 0.25 * size if z > 0.9 else 0)) + \
                (b1 * math.cos(t) + b2 * math.sin(t)) * rr * ridge
            UV[i, j] = ((col_idx + 0.06 + 0.88 * (j / nu)) / NUT_COLS, 0.02 + 0.96 * (i / nv))
    C = np.tile([sway, 0.0, phase, 1.0], ((nv + 1) * (nu + 1), 1))
    mb.grid(P, UV, C)


def coconut_texture():
    """Procedural husk texture (4 colour columns), 512x512 + normal map."""
    rng = np.random.default_rng(7)
    W = H = 512
    y, x = np.mgrid[0:H, 0:W] / np.array([H, W])[:, None, None]
    cols = [(96, 122, 38), (150, 150, 52), (166, 112, 52), (110, 78, 48)]
    out = np.zeros((H, W, 3))
    # fibre streaks along v (lengthwise), cheap value-noise via sums of sines
    streak = np.zeros((H, W))
    for k in range(24):
        f = rng.uniform(20, 120); p = rng.uniform(0, 6.3); a = rng.uniform(0.02, 0.07)
        streak += a * np.sin(x * f * math.tau / 4 + p + np.sin(y * rng.uniform(2, 6) + p) * 0.8)
    mott = np.zeros((H, W))
    for k in range(10):
        f = rng.uniform(3, 14); p = rng.uniform(0, 6.3)
        mott += 0.04 * np.sin(x * f * 9 + p) * np.sin(y * f * 7 + p * 1.3)
    for ci, c in enumerate(cols):
        m = (x >= ci / 4) & (x < (ci + 1) / 4)
        base = np.array(rgb255(*c))
        out[m] = base
    lin = out * (1 + streak + mott)[..., None]
    # calyx cap (top 18% of v = stalk end) darker brown, tip (bottom) darker spot
    cap = 1 - smoothstep(0.1, 0.2, y)
    lin = lin * (1 - cap[..., None] * 0.35) + np.array(rgb255(90, 66, 40)) * cap[..., None] * 0.35
    tip = smoothstep(0.9, 0.98, y)
    lin = lin * (1 - tip[..., None] * 0.5) + np.array(rgb255(70, 55, 38)) * tip[..., None] * 0.5
    save_image(lin2srgb(lin), OUT + '/' + NUT_TEX, quality=88)
    hgt = streak * 4
    gx = np.gradient(hgt, axis=1) * 6; gy = np.gradient(hgt, axis=0) * 6
    n = normalize(np.dstack([-gx, gy, np.ones_like(gx)]))
    save_image(encode_normals(n), OUT + '/' + NUT_N, quality=88)


# ---------------------------------------------------------------------------------------------
# palm assembly
# ---------------------------------------------------------------------------------------------
PALMS = {
    'palm_tall': dict(seed=101, trunk=13.6, lean0=13, lean1=4, lean_az=0.6, wave=0.16, r_mid=0.165, r_top=0.135,
                      n_alive=26, n_dead=4, flen=5.8, bunches=2, nuts=7, inflor=2, bulb=1.0),
    'palm_medium': dict(seed=202, trunk=7.6, lean0=9, lean1=3, lean_az=2.2, wave=0.12, r_mid=0.17, r_top=0.14,
                        n_alive=24, n_dead=4, flen=5.3, bunches=3, nuts=6, inflor=2, bulb=1.0),
    'palm_beach_lean': dict(seed=303, trunk=12.0, lean0=50, lean1=20, lean_az=0.0, wave=0.12, r_mid=0.165,
                            r_top=0.135, n_alive=22, n_dead=3, flen=5.2, bunches=2, nuts=6, inflor=1, bulb=1.25),
    'palm_young': dict(seed=404, trunk=0.0, n_alive=13, n_dead=2, flen=2.9, bunches=0, nuts=0, inflor=0, young=True),
}


def build_palm(name, p, lod=0):
    rng = np.random.default_rng(p['seed'] + lod * 7)
    trunk_mb, crown_mb, nut_mb = MB(), MB(), MB()
    tube_mb = crown_mb if lod == 0 else None
    young = p.get('young', False)
    if not young:
        tr = Trunk(p['trunk'], p['lean0'], p['lean1'], p['lean_az'], p['wave'], p['r_mid'], p['r_top'], p['seed'],
                   bulb=p.get('bulb', 1.0))
        tr.mesh(trunk_mb, sides=16 if lod == 0 else 7, rings=None if lod == 0 else 11)
        if lod == 0:
            roots(trunk_mb, tr, np.random.default_rng(p['seed'] + 1))
        C = tr.top.copy()
        tdir = tr.top_dir
        crown_r = tr.r[-1]
    else:
        tr = None
        C = np.array([0.0, 0.45, 0.0]); tdir = UP; crown_r = 0.12
        # juvenile: swollen base of overlapping leaf sheaths (petiole texture), half-buried sprouting nut
        mis = MISC['petiole_green']
        pts = np.array([[0, -0.2, 0], [0, 0.0, 0], [0, 0.15, 0], [0, 0.32, 0], [0, 0.5, 0.0], [0.0, 0.62, 0.0]])
        rad = np.array([0.2, 0.19, 0.16, 0.12, 0.08, 0.05])
        tube(crown_mb, pts, rad, 9 if lod == 0 else 5, uv_u=(mis['u'][0] + 0.003, mis['u'][1] - 0.003),
             uv_v=np.linspace(mis['v'][0], mis['v'][1], len(pts)),
             colors=np.column_stack([np.zeros(6), np.zeros(6), np.zeros(6), np.ones(6)]))
        if lod == 0:
            nut_mesh(nut_mb, np.array([0.17, 0.02, 0.1]), normalize([0.3, 0.25, 0.9]), 0.26, 3, rng, 0.0, 0.0)
    sway_c = 0.3 if not young else 0.05
    n = p['n_alive']
    phi0 = rng.uniform(0, math.tau)
    nrow = 12 if lod == 0 else 6
    ncol = 7 if lod == 0 else 3
    golden = math.radians(137.508)
    # frond k: 0 youngest (spear) .. n-1 oldest
    for k in range(n):
        a = k / (n - 1)
        az = phi0 + k * golden + rng.normal(0, 0.08)
        hdir = np.array([math.sin(az), 0, math.cos(az)])
        if young:
            A = C + np.array([0, -0.15 * a, 0]) + hdir * 0.05
            elev = math.radians(lerp(84, 38, a ** 0.9) + rng.normal(0, 4))
            droop = lerp(0.25, 1.35, a) + rng.normal(0, 0.1)
            length = p['flen'] * lerp(0.75, 1.0, min(1, a * 2)) * rng.uniform(0.9, 1.1)
            cell = 'young' if a < 0.5 else rng.choice(['green_a', 'young'])
            fold0, fold1, ed = (math.radians(lerp(-12, 18, a)), math.radians(lerp(10, 40, a)), math.radians(25))
        else:
            # attach on the crown: younger at the top, older lower and further out
            A = C + tdir * lerp(0.42, -0.42, a) + hdir * (crown_r * lerp(0.4, 1.05, a))
            if a < 0.06:
                elev = math.radians(86 + rng.normal(0, 2)); droop = 0.12
            else:
                elev = math.radians(float(np.interp(a, [0.06, 0.15, 0.45, 0.8, 1.0], [70, 50, 18, -14, -34])) + rng.normal(0, 5))
                droop = float(np.interp(a, [0.06, 0.2, 0.6, 1.0], [0.5, 0.9, 1.35, 1.5])) + rng.normal(0, 0.12)
            length = p['flen'] * (lerp(0.62, 1.0, min(1, a / 0.22)) if a < 0.22 else lerp(1.0, 0.96, a)) * rng.uniform(0.92, 1.06)
            if a < 0.06:
                cell = 'young'
            elif a < 0.22:
                cell = rng.choice(['young', 'green_a'], p=[0.6, 0.4])
            elif a > 0.86:
                cell = rng.choice(['yellow', 'green_b', 'green_a'], p=[0.55, 0.3, 0.15])
            else:
                cell = rng.choice(['green_a', 'green_b'])
            if a < 0.06:     # closed spear leaf
                fold0 = fold1 = math.radians(76); ed = 0.0
            else:
                fold0 = math.radians(lerp(8, 44, a) + rng.normal(0, 4))
                fold1 = math.radians(lerp(40, 68, a) + rng.normal(0, 5))
                ed = math.radians(lerp(14, 30, a))
        roll = rng.normal(0, 0.12)
        twist = rng.normal(0, 0.35) * (0.4 + a)
        frond(crown_mb, tube_mb, A, az, elev, droop, length, cell, rng, fold0, fold1, ed, rng.random(),
              sway0=sway_c, nrow=nrow if a >= 0.06 else max(6, nrow - 4), ncol=ncol, roll0=roll, twist=twist, lod=lod,
              trunk=tr, side_curl=rng.normal(0, 0.12), power=lerp(1.4, 2.0, a),
              card_from=None if lod == 0 else 0.02, tube_to=0.8 if a >= 0.06 else 0.35,
              width_scale=1.0 if a >= 0.06 else 0.55)
    # dead fronds hanging against the trunk
    for k in range(p['n_dead']):
        az = phi0 + rng.uniform(0, math.tau)
        hdir = np.array([math.sin(az), 0, math.cos(az)])
        if young:
            A = C + np.array([0, -0.3, 0]) + hdir * 0.12
            elev = math.radians(rng.uniform(5, 20)); droop = 1.6
            length = p['flen'] * 0.8
        else:
            A = C + tdir * rng.uniform(-0.75, -0.45) + hdir * crown_r * 1.1
            elev = math.radians(rng.uniform(-25, -8)); droop = rng.uniform(0.9, 1.3)
            length = p['flen'] * rng.uniform(0.82, 0.98)
        frond(crown_mb, tube_mb, A, az, elev, droop, length, 'dead', rng, math.radians(58), math.radians(72),
              math.radians(15), rng.random(), sway0=sway_c, nrow=max(6, nrow - 3), ncol=min(ncol, 5), roll0=rng.normal(0, 0.3),
              twist=rng.normal(0, 0.4), lod=lod, trunk=tr, petiole='dead', power=1.2,
              card_from=None if lod == 0 else 0.02, tube_to=0.5, clear=0.2)
    if not young:
        crown_extras(crown_mb, nut_mb, C, tdir, crown_r, p, rng, sway_c, lod, tr)
    return trunk_mb, crown_mb, nut_mb, tr


def crown_extras(crown_mb, nut_mb, C, tdir, crown_r, p, rng, sway_c, lod, tr):
    # fibrous leaf-sheath net wrapped around the crown shaft
    sh = MISC['sheath']
    if lod == 0:
        for k in range(6):
            a0 = rng.uniform(0, math.tau); span = rng.uniform(1.6, 2.6)
            y0 = rng.uniform(-0.75, -0.1); hgt = rng.uniform(0.45, 0.7)
            nu, nv = 7, 3
            P = np.zeros((nv, nu, 3)); UV = np.zeros((nv, nu, 2))
            base = C + tdir * y0
            u0 = rng.uniform(0, 0.4)
            for i in range(nv):
                for j in range(nu):
                    ang = a0 + span * j / (nu - 1)
                    rr = crown_r * (1.08 + 0.05 * k) + 0.03 * (i / (nv - 1)) + 0.015
                    P[i, j] = base + tdir * (hgt * i / (nv - 1)) + np.array([math.sin(ang), 0, math.cos(ang)]) * rr
                    UV[i, j] = (sh['u'][0] + (sh['u'][1] - sh['u'][0]) * (j / (nu - 1)),
                                sh['v'][1] - (sh['v'][1] - sh['v'][0]) * (u0 + 0.55 * i / (nv - 1)))
            Cc = np.tile([sway_c, 0.0, 0.0, 1.0], (nu * nv, 1))
            # normals point outward
            N = normalize(P - (base + tdir * 0.3)[None, None, :])
            crown_mb.grid(P, UV, Cc, N)
    # inflorescences (crossed alpha cards from the misc strip)
    inf = MISC['inflorescence']
    for k in range(p['inflor'] if lod == 0 else 0):
        az = rng.uniform(0, math.tau)
        hdir = np.array([math.sin(az), 0, math.cos(az)])
        A = C + tdir * rng.uniform(-0.45, -0.25) + hdir * crown_r * 1.1
        d = normalize(hdir * 0.8 + np.array([0, -0.55, 0]))
        Lc, Wc = 1.0, 0.45
        for rot in (0.0, math.pi / 2):
            lat = rot_axis(d, rot) @ normalize(np.cross(d, UP))
            rows = 4
            P = np.zeros((rows, 2, 3)); UV = np.zeros((rows, 2, 2))
            for i in range(rows):
                t = i / (rows - 1)
                cpos = A + d * Lc * t + np.array([0, -0.25 * t * t, 0])
                for j, x in enumerate((-1, 1)):
                    P[i, j] = cpos + lat * x * Wc * 0.5 * (0.3 + 0.7 * t)
                    UV[i, j] = (inf['u'][0] + (inf['u'][1] - inf['u'][0]) * (0.5 + 0.5 * x * (0.3 + 0.7 * t)) * 0.999,
                                inf['v'][1] - (inf['v'][1] - inf['v'][0]) * t)
            Cc = np.tile([sway_c + 0.05, 0.2, rng.random(), 1.0], (rows * 2, 1))
            crown_mb.grid(P, UV, Cc)
    # coconut bunches
    for b in range(p['bunches']):
        az = rng.uniform(0, math.tau) if b == 0 else az + math.tau / p['bunches'] + rng.normal(0, 0.4)
        hdir = np.array([math.sin(az), 0, math.cos(az)])
        A = C + tdir * rng.uniform(-0.55, -0.3) + hdir * crown_r * 0.9
        stalk_end = A + hdir * 0.38 + np.array([0, -0.32, 0])
        phase = rng.random()
        nn = p['nuts'] + int(rng.integers(-1, 3))
        if lod > 0:
            nn = max(3, nn // 2)
        ripeness = rng.uniform(0, 1)
        for i in range(nn):
            ang = i * 2.4 + rng.normal(0, 0.2)
            ring = i // 5
            off = (np.array([math.sin(az + ang), 0, math.cos(az + ang)]) * (0.13 + 0.05 * ring) +
                   np.array([0, -0.12 - 0.17 * ring - rng.uniform(0, 0.08), 0]) + hdir * 0.05)
            cen = stalk_end + off
            if tr is not None:
                dist, rr, q = tr.nearest(cen)
                if dist < rr + 0.14:
                    dv = cen - q; dv[1] = 0
                    cen = q + normalize(dv) * (rr + 0.14) + np.array([0, cen[1] - q[1], 0])
            axis = normalize(cen - stalk_end + np.array([0, -0.15, 0]))
            col = int(np.clip(round(ripeness * 2 + rng.normal(0, 0.6)), 0, 3))
            nut_mesh(nut_mb, cen, axis, rng.uniform(0.21, 0.26), col, rng, sway_c, phase,
                     seg=(9, 7) if lod == 0 else (5, 3))
        if lod == 0:  # peduncle (stalk) in petiole texture
            mis = MISC['petiole_green']
            pts = np.array([A, A + hdir * 0.2 + np.array([0, -0.05, 0]), stalk_end])
            tube(crown_mb, pts, np.array([0.035, 0.03, 0.022]), 4, uv_u=(mis['u'][0] + 0.003, mis['u'][1] - 0.003),
                 uv_v=np.linspace(mis['v'][0], mis['v'][0] + 0.06, 3), colors=np.tile([sway_c, 0, phase, 1], (3, 1)))


def write_palm(name, parts, lod):
    trunk_mb, crown_mb, nut_mb, _ = parts
    g = GLB()
    m_bark = g.material('palm_bark', base=BARK_TEX, normal=BARK_N, mr=BARK_ARM, ao=BARK_ARM, rough=1.0, metal=1.0,
                        color=(0.8, 0.76, 0.7, 1))
    m_frond = g.material('palm_frond', base=FROND_TEX, normal=FROND_N, rough=0.58, mask=True, cutoff=0.5, double=True,
                         extras={'foliage': True})
    m_nut = g.material('coconut', base=NUT_TEX, normal=NUT_N, rough=0.62)
    kids = []
    if trunk_mb.n:
        kids.append(g.node('trunk', mesh=g.mesh('trunk', [(trunk_mb, m_bark)])))
    kids.append(g.node('crown', mesh=g.mesh('crown', [(crown_mb, m_frond)])))
    if nut_mb.n:
        kids.append(g.node('coconuts', mesh=g.mesh('coconuts', [(nut_mb, m_nut)])))
    nm = name if lod == 0 else name + '_lod1'
    g.node(nm, children=kids, root=True)
    size = g.write(OUT + f'/{nm}.glb')
    tris = trunk_mb.tris + crown_mb.tris + nut_mb.tris
    return tris, size


def bounds(parts):
    Ps = [m.arrays()[0] for m in parts[:3] if m.n]
    P = np.concatenate(Ps)
    return P.min(0), P.max(0)


def build_props():
    # single coconut (pickup) ~0.25 m, resting on its side; pivot at the bottom
    rng = np.random.default_rng(5)
    mb = MB()
    nut_mesh(mb, np.array([0, 0.105, 0]), normalize([0.15, 0.1, 1.0]), 0.25, 3, rng, 0.0, 0.0, seg=(12, 10))
    P = mb.arrays()[0]
    mb.P[0][:, 1] -= P[:, 1].min()
    g = GLB()
    m = g.material('coconut', base=NUT_TEX, normal=NUT_N, rough=0.62)
    g.node('coconut', mesh=g.mesh('coconut', [(mb, m)]), root=True)
    s1 = g.write(OUT + '/coconut.glb')
    # fallen dry frond lying on the ground (+Z = tip direction)
    rng = np.random.default_rng(6)
    card, tb = MB(), MB()
    frond(card, tb, np.array([0, 0.06, -2.2]), 0.0, math.radians(4), 0.25, 4.6, 'dead', rng, math.radians(62),
          math.radians(70), math.radians(10), 0.0, sway0=0.0, nrow=10, ncol=5, roll0=0.25, twist=0.2, tube_to=0.6,
          petiole='dead', power=1.0)
    # leaflets of a fallen frond touch the ground: clamp y >= 0.01
    for mbx in (card, tb):
        for P in mbx.P:
            P[:, 1] = np.maximum(P[:, 1], 0.01 + 0.0 * P[:, 1])
        for C in mbx.C:
            C[:, 0] = 0.0; C[:, 1] *= 0.3
    g = GLB()
    m = g.material('palm_frond', base=FROND_TEX, normal=FROND_N, rough=0.7, mask=True, cutoff=0.5, double=True)
    card.extend(tb)
    g.node('palm_frond_dry', mesh=g.mesh('palm_frond_dry', [(card, m)]), root=True)
    s2 = g.write(OUT + '/palm_frond_dry.glb')
    lo, hi = mb_bounds_list([card])
    return {'coconut': dict(tris=mb.tris, bytes=s1), 'palm_frond_dry': dict(tris=card.tris, bytes=s2, lo=lo, hi=hi)}


def mb_bounds_list(mbs):
    P = np.concatenate([m.arrays()[0] for m in mbs])
    return P.min(0).round(2).tolist(), P.max(0).round(2).tolist()


def main():
    coconut_texture()
    entries = {}
    for name, p in PALMS.items():
        parts0 = build_palm(name, p, 0)
        t0, s0 = write_palm(name, parts0, 0)
        parts1 = build_palm(name, p, 1)
        t1, s1 = write_palm(name, parts1, 1)
        lo, hi = bounds(parts0)
        tr = parts0[3]
        canopy = float(max(np.abs(lo[[0, 2]]).max(), np.abs(hi[[0, 2]]).max()))
        P = parts0[1].arrays()[0]
        cx, cz = float(P[:, 0].mean()), float(P[:, 2].mean())
        crad = float(np.sqrt((P[:, 0] - cx) ** 2 + (P[:, 2] - cz) ** 2).max())
        entries[name] = {
            'file': name + '.glb', 'tris': t0, 'bytes': s0,
            'lod1': {'file': name + '_lod1.glb', 'tris': t1, 'bytes': s1},
            'height': round(float(hi[1]), 2),
            'bounds': {'min': lo.round(2).tolist(), 'max': hi.round(2).tolist()},
            'canopyRadius': round(crad, 2), 'canopyCenter': [round(cx, 2), round(cz, 2)],
            'trunkRadius': round(tr.radius_at_height(1.0), 3) if tr is not None else 0.15,
            'trunkTop': tr.top.round(2).tolist() if tr is not None else [0, 0.5, 0],
            'nodes': ['trunk', 'crown', 'coconuts'] if tr is not None else ['crown', 'coconuts'],
            'wind': 'palm',
        }
        print(name, 'LOD0', t0, 'tris', s0 // 1024, 'KB | LOD1', t1, 'tris', s1 // 1024, 'KB | h=%.1f' % hi[1],
              'canopyR=%.1f' % crad, flush=True)
    props = build_props()
    entries['coconut'] = {'file': 'coconut.glb', 'tris': props['coconut']['tris'], 'bytes': props['coconut']['bytes'],
                          'lod1': None, 'impostor': None, 'height': 0.26, 'canopyRadius': 0.15, 'trunkRadius': 0,
                          'wind': None, 'notes': 'Pickup. Pivot at the bottom of the nut.'}
    entries['palm_frond_dry'] = {'file': 'palm_frond_dry.glb', 'tris': props['palm_frond_dry']['tris'],
                                 'bytes': props['palm_frond_dry']['bytes'], 'lod1': None, 'impostor': None,
                                 'height': 0.5, 'canopyRadius': 2.4, 'trunkRadius': 0, 'wind': None,
                                 'notes': 'Fallen dry frond lying on the ground, petiole at -Z, tip toward +Z. Pickup.'}
    print('props', props, flush=True)
    index_update(entries)


if __name__ == '__main__':
    main()
