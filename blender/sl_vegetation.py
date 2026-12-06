"""Vegetation: coconut palms, jungle broadleaf tree, bush, fern (geometry leaves, no textures)."""
import math
import random

import bmesh
from sl_core import MB, V, TAU, mat, make_obj, empty, t_tube, t_sphere, t_ico, t_prism, t_rod, xform

PALM_NODES = ['fronds', 'coconuts']


def _leaf_mats():
    return dict(
        frond=mat('palm_frond', '#4f7d2c', 0.0, 0.62, double=True),
        dry=mat('palm_frond_dry', '#8a6a37', 0.0, 0.8, double=True),
        trunk=mat('palm_trunk', '#7d6a55', 0.0, 0.92),
        crown=mat('palm_crown', '#5d5a34', 0.0, 0.85),
        coconut=mat('coconut', '#5b6b2a', 0.0, 0.5),
    )


def _frond(bm_mb, m, base, azim, elev, length, droop, segs=8, leaf_len=0.85, rng=random, dry=False):
    """Pinnate frond: rachis ribbon + 2 leaflets per side per segment (3 tris each)."""
    bm = bm_mb.bm
    mi = bm_mb.mi(m)
    dirh = V((math.cos(azim), math.sin(azim), 0))
    pts = []
    for k in range(segs + 1):
        s = length * k / segs
        p = V(base) + dirh * (s * math.cos(elev)) + V((0, 0, s * math.sin(elev) - droop * (s / length) ** 2 * length))
        pts.append(p)
    side = dirh.cross(V((0, 0, 1))).normalized()
    # rachis ribbon
    prev = None
    for k, p in enumerate(pts):
        w = 0.035 * (1 - k / (segs + 1)) + 0.008
        a = bm.verts.new(p + side * w)
        b = bm.verts.new(p - side * w)
        if prev:
            f = bm.faces.new([prev[0], prev[1], b, a])
            f.material_index = mi
        prev = (a, b)
    # leaflets
    for k in range(1, segs):
        t = pts[k + 1] - pts[k]
        tn = t.normalized()
        nrm = tn.cross(side).normalized()
        frac = k / segs
        L = leaf_len * math.sin(math.pi * (0.12 + 0.88 * frac)) * (0.75 if dry else 1.0)
        for sub in (0.0, 0.5):
            p0 = pts[k] + t * sub
            p1 = p0 + t * 0.45
            for sd in (1, -1):
                hang = math.radians(38 + 20 * frac + rng.uniform(-6, 6)) * (1.6 if dry else 1.0)
                d = (side * sd * math.cos(hang) + nrm * math.sin(hang) * -1 + tn * 0.35).normalized()
                mid = p0.lerp(p1, 0.5) + d * L * 0.55 + V((0, 0, -0.06 * L))
                m0 = mid - tn * 0.022
                m1 = mid + tn * 0.022
                tip = p0.lerp(p1, 0.5) + d * L + V((0, 0, -0.22 * L)) + tn * 0.08
                vs = [bm.verts.new(x) for x in (p0, p1, m1, m0, tip)]
                for tri in ((0, 1, 2), (0, 2, 3), (3, 2, 4)):
                    f = bm.faces.new([vs[i] for i in tri])
                    f.material_index = mi


def _palm(height, lean, curve, nfronds, seed, name):
    rng = random.Random(seed)
    M = _leaf_mats()
    # trunk path (curved)
    n = 16
    pts, radii = [], []
    for i in range(n + 1):
        t = i / n
        x = lean * t ** 1.6 + curve * math.sin(t * math.pi) * 0.3
        z = height * t
        pts.append(V((x, 0.15 * math.sin(t * 2.2), z)))
        radii.append(0.30 - 0.14 * t + (0.10 * (1 - t / 0.06) if t < 0.06 else 0))
    mb = MB()

    def ringf(i, k):
        return 1.0 + (0.05 if i % 2 == 0 else 0.0)
    mb.add(t_tube(pts, radii, seg=7, cap0=True, cap1=True, ring_fn=ringf), M['trunk'])
    top = pts[-1]
    mb.add(t_sphere(1.0, 8, 6, (0.24, 0.24, 0.42)), M['crown'], loc=top + V((0, 0, 0.1)))

    def bands(co, nrm):
        b = 0.82 if int(co.z / 0.36) % 2 == 0 else 1.0
        g = 0.85 + 0.15 * min(1.0, co.z / 3.0)
        return (b * g, b * g * 0.97, b * g * 0.93)
    trunk = make_obj(name, mb, origin=(0, 0, 0), smooth_angle=70, vcol=bands)

    crown = top + V((0, 0, 0.30))
    mb = MB()
    for i in range(nfronds):
        az = TAU * i / nfronds + rng.uniform(-0.25, 0.25)
        elev = math.radians(rng.uniform(-25, 42) if i % 3 else rng.uniform(15, 45))
        L = rng.uniform(3.6, 4.6)
        _frond(mb, M['frond'], crown, az, elev, L, droop=rng.uniform(0.35, 0.6), rng=rng)
    for i in range(2):
        az = rng.uniform(0, TAU)
        _frond(mb, M['dry'], crown - V((0, 0, 0.25)), az, math.radians(-70), 3.2, droop=0.15, segs=6, rng=rng,
               dry=True)

    def leafcol(co, nrm):
        d = (co - crown).length
        c = 0.78 + 0.3 * min(1.0, d / 4.0)
        return (c * 1.02, c, c * 0.85)
    make_obj('fronds', mb, origin=crown, parent=trunk, flat=False, smooth_angle=80, vcol=leafcol)

    mb = MB()
    for i in range(7):
        a = TAU * i / 7 + rng.uniform(-0.2, 0.2)
        r = 0.2 + rng.uniform(0, 0.06)
        mb.add(t_sphere(1.0, 8, 5, (0.13, 0.13, 0.15)), M['coconut'],
               loc=top + V((math.cos(a) * r, math.sin(a) * r, -0.05 - rng.uniform(0, 0.2))))
    make_obj('coconuts', mb, origin=top, parent=trunk, smooth_angle=70)
    return trunk


def build_palm_a():
    return _palm(height=11.2, lean=1.8, curve=0.6, nfronds=12, seed=11, name='palm_a')


def build_palm_b():
    return _palm(height=11.8, lean=-0.6, curve=-1.6, nfronds=11, seed=23, name='palm_b')


def _rhombus_leaf(mb, m, center, normal, along, length, width):
    bm = mb.bm
    mi = mb.mi(m)
    side = normal.cross(along).normalized()
    base = center - along * length * 0.5
    tip = center + along * length * 0.5 + normal * -0.05 * length
    l = center + side * width * 0.5 + normal * 0.04 * length
    r = center - side * width * 0.5 + normal * 0.04 * length
    vs = [bm.verts.new(x) for x in (base, l, tip, r)]
    f = bm.faces.new(vs)
    f.material_index = mi
    return f


def _leaf_cluster(mb, m, c, radius, count, rng, size=(0.7, 0.35), flat=0.65):
    for _ in range(count):
        u = rng.uniform(0, TAU)
        v = rng.uniform(-0.25, 1.0)
        dvec = V((math.cos(u) * math.sqrt(1 - min(0.99, v * v)), math.sin(u) * math.sqrt(1 - min(0.99, v * v)), v))
        p = c + V((dvec.x * radius, dvec.y * radius, dvec.z * radius * flat))
        normal = (dvec + V((0, 0, 0.6))).normalized()
        along = (normal.cross(V((rng.uniform(-1, 1), rng.uniform(-1, 1), 0.2)))).normalized()
        s = rng.uniform(0.75, 1.25)
        _rhombus_leaf(mb, m, p, normal, along, size[0] * s, size[1] * s)


def build_tree():
    rng = random.Random(77)
    bark = mat('bark', '#5a4939', 0.0, 0.95)
    leaf = mat('broadleaf', '#3f6b29', 0.0, 0.6, double=True)
    inner = mat('canopy_inner', '#28461c', 0.0, 0.9)
    mb = MB()
    tpts = [V((0, 0, 0)), V((0.1, 0.05, 2.5)), V((0.25, -0.05, 5.5)), V((0.2, 0.1, 8.5)), V((0.1, 0.0, 10.5))]
    mb.add(t_tube(tpts, [0.60, 0.42, 0.34, 0.27, 0.2], seg=9), bark)
    for i in range(5):
        a = TAU * i / 5 + 0.3
        mb.add(t_prism([(0.2, 0.0), (1.5, 0.0), (0.2, 1.9)], 0.13, plane='XZ'), bark,
               matrix=xform((0, 0, 0), (0, 0, math.degrees(a))))
    ends = []
    for i in range(5):
        a = TAU * i / 5 + rng.uniform(-0.3, 0.3)
        z0 = rng.uniform(7.0, 9.5)
        r = rng.uniform(3.0, 4.4)
        e = V((math.cos(a) * r, math.sin(a) * r, rng.uniform(11.0, 13.2)))
        start = V((0.2, 0.05, z0))
        mid = start.lerp(e, 0.5) + V((0, 0, 0.8))
        mb.add(t_tube([start, mid, e], [0.2, 0.13, 0.07], seg=6), bark)
        ends.append(e)
    ends.append(V((0.1, 0.0, 14.0)))
    tree = make_obj('tree_broadleaf', mb, origin=(0, 0, 0), smooth_angle=60,
                    vcol=lambda co, n: (0.7 + 0.3 * min(1.0, co.z / 4.0),) * 3)
    cm = MB()
    for e in ends:
        cm.add(t_ico(1.0, 1, (2.0, 2.0, 1.25), jitter=0.18, rng=rng), inner, loc=e + V((0, 0, 0.2)))
        _leaf_cluster(cm, leaf, e + V((0, 0, 0.3)), 2.3, 165, rng, size=(0.85, 0.42))
    centroid = sum(ends, V((0, 0, 0))) / len(ends)
    make_obj('canopy', cm, origin=centroid, parent=tree, smooth_angle=85,
             vcol=lambda co, n: tuple([max(0.55, min(1.15, 0.65 + 0.12 * (co.z - 11.0) + rng.uniform(-0.12, 0.12)))] * 3))
    return tree


def build_bush():
    rng = random.Random(5)
    leaf = mat('bush_leaf', '#3d6a2b', 0.0, 0.6, double=True)
    stem = mat('bush_stem', '#4a3a28', 0.0, 0.9)
    berry = mat('berry', '#a3182a', 0.0, 0.35)
    mb = MB()
    centers = [V((0, 0, 0.6)), V((0.35, 0.15, 0.5)), V((-0.3, -0.2, 0.55))]
    for c in centers:
        mb.add(t_rod((c.x * 0.3, c.y * 0.3, 0), c, 0.025, seg=4), stem)
    for c in centers:
        _leaf_cluster(mb, leaf, c, 0.5, 60, rng, size=(0.32, 0.17), flat=0.8)
    bush = make_obj('bush', mb, origin=(0, 0, 0), smooth_angle=85,
                    vcol=lambda co, n: tuple([0.7 + 0.3 * min(1.0, co.z / 1.0) + rng.uniform(-0.08, 0.08)] * 3))
    bm = MB()
    for i in range(10):
        c = centers[i % 3]
        a = rng.uniform(0, TAU)
        p = c + V((math.cos(a) * 0.42, math.sin(a) * 0.42, rng.uniform(-0.1, 0.25)))
        bm.add(t_ico(0.03, 0, jitter=0.0), berry, loc=p)
    make_obj('berries', bm, origin=(0, 0, 0.6), parent=bush, smooth_angle=85)
    return bush


def build_fern():
    rng = random.Random(9)
    leaf = mat('fern_leaf', '#46762f', 0.0, 0.6, double=True)
    mb = MB()
    bm = mb.bm
    mi = mb.mi(leaf)
    for i in range(9):
        az = TAU * i / 9 + rng.uniform(-0.2, 0.2)
        elev = math.radians(rng.uniform(55, 78))
        L = rng.uniform(0.75, 1.05)
        dirh = V((math.cos(az), math.sin(az), 0))
        side = dirh.cross(V((0, 0, 1)))
        pts = [dirh * (L * k / 7 * math.cos(elev)) + V((0, 0, 0.05 + L * k / 7 * math.sin(elev) - 0.32 * (k / 7) ** 2 * L))
               for k in range(8)]
        prev = None
        for k, p in enumerate(pts):
            w = 0.012
            a, b = bm.verts.new(p + side * w), bm.verts.new(p - side * w)
            if prev:
                bm.faces.new([prev[0], prev[1], b, a]).material_index = mi
            prev = (a, b)
        for k in range(1, 7):
            ll = 0.22 * math.sin(math.pi * (0.15 + 0.85 * k / 7))
            for sd in (1, -1):
                p0, p1 = pts[k], pts[k + 1]
                tip = p0.lerp(p1, 0.5) + side * sd * ll + V((0, 0, -0.04))
                vs = [bm.verts.new(x) for x in (p0, p1, tip)]
                bm.faces.new(vs).material_index = mi
    return make_obj('fern', mb, origin=(0, 0, 0), smooth_angle=85,
                    vcol=lambda co, n: tuple([0.75 + 0.35 * min(1.0, co.z / 0.6)] * 3))
