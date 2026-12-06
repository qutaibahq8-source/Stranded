"""First-person weapons & tools. Origin = hand grip; forward = Blender -Y (glTF +Z).
Melee edges face Blender -Z (glTF -Y) when the tool points forward, so they lead when the tool is raised."""
import math
from mathutils import Matrix
from sl_core import (MB, V, TAU, mat, make_obj, empty, t_box, t_cyl, t_sphere, t_loft, t_lathe, t_tube, t_rod,
                     t_prism, frames_along, xform)

RIFLE_NODES = ['magazine', 'muzzle']
PISTOL_NODES = ['muzzle']
BOW_NODES = ['string']
TORCH_NODES = ['flame']


def t_bar(points, hx, hy, up=V((1, 0, 0))):
    """Rectangular cross-section sweep (hx along `up`-projected axis, hy across)."""
    pts, frames = frames_along(points, up)
    rings = []
    for p, (t, n, b) in zip(pts, frames):
        rings.append([p + n * hx + b * hy, p - n * hx + b * hy, p - n * hx - b * hy, p + n * hx - b * hy])
    return t_loft(rings)


def build_rifle():
    steel = mat('gun_steel', '#26282a', 0.85, 0.38)
    wood = mat('gun_wood', '#6a3b1f', 0.0, 0.55)
    dark = mat('gun_dark', '#151617', 0.7, 0.5)
    mb = MB()
    mb.add(t_box(0.046, 0.38, 0.068, bevel=0.004), steel, loc=(0, -0.115, 0.085))
    mb.add(t_cyl(0.023, 0.023, 0.33, seg=14), steel, matrix=xform((0, -0.095, 0.118), (90, 0, 0)))
    mb.add(t_prism([(-0.03, 0.055), (0.025, 0.055), (0.05, -0.06), (0.012, -0.065)], 0.03, plane='YZ', bevel=0.006), wood)
    mb.add(t_tube([(0, -0.03, 0.052), (0, -0.035, 0.022), (0, -0.07, 0.016), (0, -0.10, 0.03), (0, -0.10, 0.052)],
                  0.004, seg=5), steel)
    mb.add(t_box(0.006, 0.008, 0.028), steel, matrix=xform((0, -0.05, 0.038), (-15, 0, 0)))
    mb.add(t_box(0.052, 0.18, 0.046, bevel=0.01), wood, loc=(0, -0.39, 0.085))
    mb.add(t_box(0.042, 0.17, 0.03, bevel=0.01), wood, loc=(0, -0.39, 0.135))
    mb.add(t_rod((0, -0.30, 0.137), (0, -0.50, 0.137), 0.012, seg=10), steel)
    mb.add(t_box(0.03, 0.03, 0.05, bevel=0.004), steel, loc=(0, -0.50, 0.12))
    mb.add(t_rod((0, -0.30, 0.095), (0, -0.60, 0.095), 0.011, seg=12), steel)
    mb.add(t_box(0.024, 0.03, 0.03, bevel=0.003), steel, loc=(0, -0.565, 0.11))
    mb.add(t_rod((0, -0.565, 0.12), (0, -0.565, 0.145), 0.003, seg=5), steel)
    mb.add(t_rod((0, -0.60, 0.095), (0, -0.625, 0.095), 0.016, seg=12), dark)
    mb.add(t_box(0.03, 0.04, 0.026, bevel=0.003), steel, loc=(0, -0.27, 0.13))
    mb.add(t_prism([(0.07, 0.115), (0.255, 0.088), (0.26, -0.035), (0.235, -0.04), (0.07, 0.06)], 0.038, plane='YZ',
                   bevel=0.008), wood)
    mb.add(t_box(0.04, 0.008, 0.13, bevel=0.002), dark, loc=(0, 0.262, 0.025))
    mb.add(t_tube([(-0.024, -0.24, 0.10), (-0.045, -0.24, 0.10)], 0.006, seg=6), steel)
    mb.add(t_sphere(0.008, 8, 6), steel, loc=(-0.048, -0.24, 0.10))
    rifle = make_obj('rifle', mb, origin=(0, 0, 0), smooth_angle=40)
    m = MB()
    pts = []
    for i in range(7):
        t = i / 6
        a = math.radians(10 + 32 * t)
        pts.append(V((0, -0.135 - 0.20 * (1 - math.cos(a)) * 1.2 - 0.02 * t, 0.06 - 0.21 * t)))
    m.add(t_bar(pts, 0.035, 0.013, up=V((0, -1, 0))), dark)
    m.add(t_box(0.03, 0.075, 0.015, bevel=0.003), dark, loc=pts[-1] + V((0, 0, -0.005)))
    make_obj('magazine', m, origin=(0, -0.135, 0.06), parent=rifle, smooth_angle=35)
    empty('muzzle', (0, -0.63, 0.095), parent=rifle, size=0.03)
    return rifle


def build_pistol():
    steel = mat('pistol_steel', '#2a2c2e', 0.85, 0.35)
    poly = mat('pistol_polymer', '#1a1a1a', 0.0, 0.6)
    mb = MB()
    mb.add(t_box(0.028, 0.19, 0.034, bevel=0.004), steel, loc=(0, -0.06, 0.068))
    for i in range(6):
        mb.add(t_box(0.029, 0.003, 0.02), poly, loc=(0, 0.02 - i * 0.006, 0.072))
    mb.add(t_box(0.026, 0.15, 0.022, bevel=0.003), poly, loc=(0, -0.07, 0.042))
    mb.add(t_prism([(-0.012, 0.035), (0.03, 0.035), (0.045, -0.06), (0.008, -0.066)], 0.03, plane='YZ', bevel=0.005), poly)
    mb.add(t_tube([(0, -0.012, 0.033), (0, -0.016, 0.012), (0, -0.045, 0.01), (0, -0.06, 0.022), (0, -0.06, 0.033)],
                  0.0035, seg=5), poly)
    mb.add(t_box(0.005, 0.006, 0.02), steel, matrix=xform((0, -0.03, 0.022), (-15, 0, 0)))
    mb.add(t_rod((0, -0.152, 0.068), (0, -0.158, 0.068), 0.006, seg=10), steel)
    mb.add(t_box(0.004, 0.006, 0.006), steel, loc=(0, -0.145, 0.088))
    mb.add(t_box(0.018, 0.006, 0.007), steel, loc=(0, 0.028, 0.088))
    p = make_obj('pistol', mb, origin=(0, 0, 0), smooth_angle=40)
    empty('muzzle', (0, -0.16, 0.068), parent=p, size=0.02)
    return p


def _lashing(mb, m, y0, y1, r, n=4):
    for i in range(n):
        y = y0 + (y1 - y0) * i / max(1, n - 1)
        ring = [(r * math.cos(TAU * k / 10), y, r * math.sin(TAU * k / 10)) for k in range(11)]
        mb.add(t_tube(ring, 0.0045, seg=4, cap0=False, cap1=False, up_hint=V((0, 1, 0))), m)


def build_hatchet():
    wood = mat('hatchet_wood', '#7a5532', 0.0, 0.7)
    stone = mat('hatchet_stone', '#4c4a46', 0.0, 0.8)
    fiber = mat('lashing_fiber', '#a08a5c', 0.0, 0.95)
    mb = MB()
    mb.add(t_tube([(0, 0.10, 0), (0, -0.10, 0.005), (0, -0.36, 0.012)], [0.017, 0.019, 0.018], seg=8), wood)
    mb.add(t_prism([(-0.25, 0.045), (-0.34, 0.045), (-0.36, -0.03), (-0.385, -0.125), (-0.205, -0.125), (-0.235, -0.03)],
                   0.032, plane='YZ', bevel=0.008), stone)
    _lashing(mb, fiber, -0.235, -0.36, 0.026, n=5)
    mb.add(t_tube([(0.02, -0.24, 0.03), (0.0, -0.30, -0.02), (-0.02, -0.35, 0.03)], 0.004, seg=4), fiber)
    mb.add(t_tube([(-0.02, -0.24, 0.03), (0.0, -0.30, -0.02), (0.02, -0.35, 0.03)], 0.004, seg=4), fiber)
    return make_obj('hatchet', mb, origin=(0, 0, 0), smooth_angle=40)


def build_spear():
    wood = mat('spear_wood', '#8a6640', 0.0, 0.7)
    stone = mat('spear_flint', '#3c3b3f', 0.1, 0.35)
    fiber = mat('lashing_fiber', '#a08a5c', 0.0, 0.95)
    mb = MB()
    mb.add(t_tube([(0, 0.70, 0), (0, 0.0, 0.0), (0, -1.14, 0)], [0.014, 0.017, 0.014], seg=8), wood)
    rings = []
    for y, w, h in ((-1.10, 0.012, 0.008), (-1.15, 0.028, 0.010), (-1.22, 0.022, 0.008), (-1.30, 0.008, 0.004)):
        rings.append([(w, y, 0), (0, y, h), (-w, y, 0), (0, y, -h)])
    rings.append([(0, -1.33, 0)])
    mb.add(t_loft(rings), stone)
    _lashing(mb, fiber, -1.06, -1.12, 0.019, n=4)
    return make_obj('spear', mb, origin=(0, 0, 0), smooth_angle=35)


def build_bow():
    wood = mat('bow_wood', '#7a4a24', 0.0, 0.5)
    leather = mat('bow_grip', '#3a2618', 0.0, 0.8)
    stringm = mat('bow_string', '#d8d0b8', 0.0, 0.7)
    zs = [0.0, 0.15, 0.30, 0.45, 0.58, 0.68, 0.73]
    ys = [0.0, 0.01, 0.04, 0.09, 0.14, 0.15, 0.12]
    ws = [0.020, 0.019, 0.017, 0.014, 0.011, 0.008, 0.006]
    mb = MB()
    for sz in (1, -1):
        pts = [(0, y, sz * z) for y, z in zip(ys, zs)]
        mb.add(t_tube(pts, ws, seg=8, ellipse=(1.0, 0.55), up_hint=V((1, 0, 0))), wood)
    mb.add(t_tube([(0, 0.0, -0.09), (0, -0.006, 0.0), (0, 0.0, 0.09)], 0.024, seg=10), leather)
    bow = make_obj('bow', mb, origin=(0, 0, 0), smooth_angle=50)
    sm = MB()
    sm.add(t_tube([(0, 0.145, 0.70), (0, 0.145, 0.0), (0, 0.145, -0.70)], 0.0022, seg=4), stringm)
    make_obj('string', sm, origin=(0, 0.145, 0.0), parent=bow, smooth_angle=60)
    return bow


def build_torch():
    wood = mat('torch_wood', '#5e4127', 0.0, 0.8)
    cloth = mat('torch_cloth', '#3b2a1b', 0.0, 0.95)
    char = mat('torch_char', '#141110', 0.0, 0.9)
    mb = MB()
    mb.add(t_tube([(0, 0.15, 0), (0, -0.40, 0)], [0.017, 0.02], seg=8), wood)
    mb.add(t_lathe([(0.021, -0.34), (0.04, -0.36), (0.047, -0.42), (0.044, -0.48), (0.03, -0.505), (0.0, -0.51)],
                   seg=10, axis='Y', cap0=True), cloth)
    mb.recolor(lambda c, n, m: char if c.y < -0.47 else None)
    _lashing(mb, cloth, -0.33, -0.35, 0.024, n=2)
    t = make_obj('torch', mb, origin=(0, 0, 0), smooth_angle=50)
    empty('flame', (0, -0.53, 0), parent=t, size=0.05)
    return t
