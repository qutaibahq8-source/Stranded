"""Structures: stilt shack, dock, speedboat, WWII bunker, lighthouse, watchtower, avgas tank.
Origins at ground/water level centre; fronts face Blender -Y (glTF +Z)."""
import math
import random

from mathutils import Matrix
from sl_core import (MB, V, TAU, mat, make_obj, empty, t_box, t_cyl, t_sphere, t_loft, t_lathe, t_tube, t_rod,
                     t_prism, t_text, xform, ellipse_ring)


def _hash(*a):
    h = 0
    for x in a:
        h = (h * 73856093) ^ (int(math.floor(x)) * 19349663)
    return (h & 0xffff) / 65535.0


def boxes_wall(mb, m, axis, c, u0, u1, z0, z1, thick, openings=()):
    """Wall along `axis` ('x' or 'y') at fixed coordinate c, spanning u0..u1, z0..z1, with
    rectangular openings [(ou0, ou1, oz0, oz1)]."""
    ops = sorted(openings)
    cuts = [u0]
    for o in ops:
        cuts += [o[0], o[1]]
    cuts.append(u1)
    pieces = []
    for i in range(0, len(cuts), 2):
        a, b = cuts[i], cuts[i + 1]
        if b - a > 1e-4:
            pieces.append((a, b, z0, z1))
    for (a, b, oz0, oz1) in ops:
        if oz0 - z0 > 1e-4:
            pieces.append((a, b, z0, oz0))
        if z1 - oz1 > 1e-4:
            pieces.append((a, b, oz1, z1))
    for a, b, za, zb in pieces:
        if axis == 'x':
            mb.add(t_box(b - a, thick, zb - za), m, loc=((a + b) / 2, c, (za + zb) / 2))
        else:
            mb.add(t_box(thick, b - a, zb - za), m, loc=(c, (a + b) / 2, (za + zb) / 2))


def corrugated(mb, m, p0, p1, p2, wave=0.15, amp=0.018):
    """Corrugated sheet: p0->p1 is the corrugation direction (eave edge), p0->p2 the slope direction."""
    bm = mb.bm
    mi = mb.mi(m)
    p0, p1, p2 = V(p0), V(p1), V(p2)
    du = p1 - p0
    dv = p2 - p0
    n = du.cross(dv).normalized()
    if n.z < 0:
        n = -n
    cols = max(4, int(du.length / (wave / 4)))
    prev = None
    for i in range(cols + 1):
        t = i / cols
        off = n * amp * math.sin(TAU * t * du.length / wave)
        a = bm.verts.new(p0 + du * t + off)
        b = bm.verts.new(p2 + du * t + off)
        if prev:
            f = bm.faces.new([prev[0], a, b, prev[1]])
            f.material_index = mi
        prev = (a, b)


def _rot_cols(u, v, n):
    return Matrix((u, v, n)).transposed().to_4x4()


# ---------------------------------------------------------------------------
def build_shack():
    wood = mat('shack_wood', '#7a6249', 0.0, 0.9)
    dark = mat('shack_wood_dark', '#4d3c2c', 0.0, 0.9)
    tin = mat('corrugated_tin', '#8e8f8a', 0.7, 0.55, double=True)
    mb = MB()
    for x in (-2.9, 0.0, 2.9):
        for y in (-3.6, -2.4, 0.0, 2.4):
            top = 1.22 if y > -3 else 1.2
            mb.add(t_cyl(0.11, 0.12, top + 0.8, seg=8), dark, loc=(x, y, (top - 0.8) / 2))
    mb.add(t_box(6.1, 5.1, 0.12), wood, loc=(0, 0, 1.26))
    mb.add(t_box(6.1, 1.25, 0.10), wood, loc=(0, -3.12, 1.25))
    for x in (-2.9, 2.9):
        mb.add(t_box(0.12, 0.12, 2.4), dark, loc=(x, -3.65, 2.5))
    for x in (-2.9, -1.45, 1.45, 2.9):
        mb.add(t_box(0.06, 0.06, 0.9), dark, loc=(x, -3.7, 1.75))
    mb.add(t_box(6.0, 0.06, 0.08), dark, loc=(0, -3.7, 2.18))
    z0, z1 = 1.32, 3.72
    boxes_wall(mb, wood, 'x', -2.46, -3.0, 3.0, z0, z1, 0.08, [(-0.5, 0.5, z0, 3.32), (1.4, 2.3, 2.3, 3.0)])
    boxes_wall(mb, wood, 'x', 2.46, -3.0, 3.0, z0, z1, 0.08, [(-1.2, -0.3, 2.3, 3.0)])
    for x in (-2.96, 2.96):
        boxes_wall(mb, wood, 'y', x, -2.5, 2.5, z0, z1, 0.08, [(-0.6, 0.6, 2.3, 3.0)])
        mb.add(t_prism([(-2.5, z1), (2.5, z1), (0.0, 4.48)], 0.08, plane='YZ'), wood, loc=(x, 0, 0))
    # frames, open door, shutters
    for (x0, x1) in ((-0.55, -0.45), (0.45, 0.55)):
        mb.add(t_box(x1 - x0, 0.12, 2.0), dark, loc=((x0 + x1) / 2, -2.46, 2.32))
    mb.add(t_box(0.9, 0.05, 1.98), dark, matrix=xform((0.5 + 0.02, -2.95, 2.31), (0, 0, -80)) @ xform((-0.45, 0, 0)))
    for x in (1.4 - 0.25, 2.3 + 0.25):
        mb.add(t_box(0.45, 0.04, 0.7), dark, loc=(x, -2.53, 2.65))
    # roof (gable, ridge along X) over the porch
    corrugated(mb, tin, (-3.4, -4.0, 3.52), (3.4, -4.0, 3.52), (-3.4, 0.0, 4.62))
    corrugated(mb, tin, (-3.4, 3.0, 3.80), (3.4, 3.0, 3.80), (-3.4, 0.0, 4.62))
    mb.add(t_box(6.9, 0.25, 0.08), tin, loc=(0, 0, 4.64))
    # steps
    for i in range(4):
        mb.add(t_box(1.2, 0.32, 0.08), wood, loc=(0, -3.9 - i * 0.3, 1.0 - i * 0.3))
    mb.add(t_box(0.08, 1.3, 0.12), dark, matrix=xform((-0.62, -4.3, 0.6), (-45, 0, 0)))
    mb.add(t_box(0.08, 1.3, 0.12), dark, matrix=xform((0.62, -4.3, 0.6), (-45, 0, 0)))

    def plank(co, n):
        c = 0.78 + 0.22 * _hash(co.x * 4.2 + 100, co.y * 4.2 + 31)
        if co.z > 3.5 and n.z > 0.3:
            r = 0.5 + 0.5 * math.sin(co.x * 1.7 + 1.3) * math.sin(co.y * 2.3)
            return (1.0 - 0.15 * r, 0.88 - 0.25 * r, 0.8 - 0.35 * r)
        return (c, c * 0.98, c * 0.95)
    return make_obj('shack', mb, origin=(0, 0, 0), smooth_angle=30, vcol=plank)


# ---------------------------------------------------------------------------
def build_dock():
    rng = random.Random(3)
    wood = mat('dock_wood', '#7b6650', 0.0, 0.9)
    pile = mat('dock_piling', '#4f4031', 0.0, 0.95)
    metal = mat('dock_metal', '#3c3f42', 0.8, 0.5)
    rubber = mat('tire_rubber', '#141414', 0.0, 0.9)
    mb = MB()
    i = 0
    y = -0.12
    while y > -29.9:
        mb.add(t_box(2.9 + rng.uniform(-0.05, 0.05), 0.2, 0.05), wood,
               matrix=xform((rng.uniform(-0.03, 0.03), y, 0.975 + rng.uniform(-0.008, 0.008)), (0, rng.uniform(-0.6, 0.6), rng.uniform(-0.6, 0.6))))
        y -= 0.25
        i += 1
    for x in (-1.2, 0.0, 1.2):
        mb.add(t_box(0.12, 30.0, 0.2), pile, loc=(x, -15.0, 0.85))
    for k in range(11):
        yy = -0.5 - k * 2.9
        for x in (-1.42, 1.42):
            mb.add(t_cyl(0.15, 0.16, 4.6, seg=8), pile, loc=(x, yy, -0.9))
            mb.add(t_cyl(0.16, 0.16, 0.04, seg=8), metal, loc=(x, yy, 1.4))
        mb.add(t_box(3.1, 0.16, 0.22), pile, loc=(0, yy, 0.70))
        if k % 2 == 1:
            mb.add(t_box(0.1, 0.1, 3.4), pile, matrix=xform((1.42, yy - 1.45, -0.3), (40, 0, 0)))
            mb.add(t_box(0.1, 0.1, 3.4), pile, matrix=xform((-1.42, yy - 1.45, -0.3), (-40, 0, 0)))
    for yy in (-6.0, -12.0, -18.0, -24.0, -29.4):
        for x in (-1.35, 1.35):
            mb.add(t_box(0.08, 0.32, 0.05, bevel=0.015), metal, loc=(x, yy, 1.05))
            mb.add(t_box(0.06, 0.08, 0.06), metal, loc=(x, yy, 1.02))
    for yy in (-14.0, -19.0, -24.0):
        ring = [(1.58, yy + 0.32 * math.cos(TAU * a / 12), 0.55 + 0.32 * math.sin(TAU * a / 12)) for a in range(13)]
        mb.add(t_tube(ring, 0.09, seg=8, cap0=False, cap1=False, up_hint=V((1, 0, 0))), rubber)
    for x in (0.55, 1.05):
        mb.add(t_box(0.05, 0.05, 2.4), metal, loc=(x, -30.05, 0.0))
    for z in (-0.8, -0.4, 0.0, 0.4, 0.8):
        mb.add(t_box(0.5, 0.04, 0.04), metal, loc=(0.8, -30.05, z))

    def wet(co, n):
        if co.z < 0.45:
            return (0.55, 0.64, 0.5)
        c = 0.75 + 0.25 * _hash(co.y * 4.0 + 7, 3)
        return (c, c * 0.97, c * 0.92)
    return make_obj('dock', mb, origin=(0, 0, 0), smooth_angle=30, vcol=wet)


# ---------------------------------------------------------------------------
BOAT_ST = [  # y, keel z, chine half-width, chine z, sheer half-width
    (-3.50, 0.28, 0.01, 0.29, 0.015),
    (-3.25, 0.05, 0.30, 0.18, 0.40),
    (-2.80, -0.18, 0.62, 0.04, 0.78),
    (-2.00, -0.34, 0.86, -0.06, 1.05),
    (-1.00, -0.42, 0.95, -0.10, 1.15),
    (0.50, -0.45, 0.98, -0.12, 1.18),
    (2.00, -0.45, 0.98, -0.12, 1.17),
    (3.50, -0.44, 0.96, -0.11, 1.12),
]


def _gz(y):
    return 0.86 - 0.16 * (y + 3.5) / 7.0


def build_speedboat():
    hull_m = mat('boat_topsides', '#2f353b', 0.2, 0.35)
    bottom = mat('boat_antifoul', '#7a1c17', 0.0, 0.7)
    stripe = mat('boat_stripe', '#e8e6e0', 0.1, 0.3)
    deck = mat('boat_deck', '#8d8f88', 0.0, 0.8)
    seat = mat('boat_seat', '#c9c2b2', 0.0, 0.6)
    glass = mat('boat_glass', '#22313a', 0.0, 0.05, alpha=0.35, double=True)
    steel = mat('boat_steel', '#c8ccd0', 1.0, 0.25)
    cowl = mat('outboard_cowl', '#dadada', 0.1, 0.35)
    black = mat('outboard_black', '#151515', 0.2, 0.5)
    sole = 0.30
    mb = MB()
    rings = []
    for y, kz, cw, cz, hw in BOAT_ST:
        rings.append([(0, y, kz), (cw, y, cz), (hw, y, sole), (-hw, y, sole), (-cw, y, cz)])
    mb.add(t_loft(rings), hull_m)
    for sx in (1, -1):
        wr = []
        for y, kz, cw, cz, hw in BOAT_ST:
            gw = hw * 0.985
            t = 0.07
            wr.append([(sx * hw, y, sole), (sx * gw, y, _gz(y)), (sx * max(0.0, gw - t), y, _gz(y)),
                       (sx * max(0.0, hw - t), y, sole)])
        mb.add(t_loft(wr), hull_m)
    fd = []
    for y, kz, cw, cz, hw in BOAT_ST[:4]:
        gw = hw * 0.985
        fd.append([(gw, y, sole), (gw, y, _gz(y)), (0, y, _gz(y) + 0.07), (-gw, y, _gz(y)), (-gw, y, sole)])
    y_end = -1.40
    gw = 1.10
    fd.append([(gw, y_end, sole), (gw, y_end, _gz(y_end)), (0, y_end, _gz(y_end) + 0.07), (-gw, y_end, _gz(y_end)),
               (-gw, y_end, sole)])
    mb.add(t_loft(fd), hull_m)

    def recol(c, n, m):
        if m is not hull_m:
            return None
        if c.z < 0.02:
            return bottom
        if c.z < 0.12 and abs(n.z) < 0.7:
            return stripe
        if n.z > 0.8 and c.z < sole + 0.02:
            return deck
        return None
    mb.recolor(recol)
    # console, windscreen, wheel, seats
    mb.add(t_box(0.72, 0.62, 0.95, bevel=0.06, seg=2), stripe, loc=(0, 0.25, sole + 0.475))
    mb.add(t_box(0.80, 0.04, 0.42), glass, matrix=xform((0, -0.08, sole + 1.12), (-28, 0, 0)))
    ring = [(0.0 + 0.17 * math.cos(TAU * a / 16), 0.58, sole + 0.85 + 0.17 * math.sin(TAU * a / 16)) for a in range(17)]
    mb.add(t_tube(ring, 0.014, seg=6, cap0=False, cap1=False), black)
    mb.add(t_rod((0, 0.56, sole + 0.85), (0, 0.50, sole + 0.80), 0.02), black)
    mb.add(t_box(1.3, 0.55, 0.42, bevel=0.06, seg=2), seat, loc=(0, 1.35, sole + 0.21))
    mb.add(t_box(1.3, 0.12, 0.45, bevel=0.05, seg=2), seat, matrix=xform((0, 1.62, sole + 0.6), (12, 0, 0)))
    mb.add(t_box(2.0, 0.5, 0.40, bevel=0.06, seg=2), seat, loc=(0, 3.0, sole + 0.2))
    mb.add(t_cyl(0.08, 0.09, 0.1, seg=12), steel, matrix=xform((0, 0.0, sole + 1.0), (90, 0, 0)))
    # bow rails & cleats
    for sx in (1, -1):
        pts = [(sx * 0.15, -3.35, 1.05), (sx * 0.7, -2.6, 1.0), (sx * 1.0, -1.6, 0.98)]
        mb.add(t_tube(pts, 0.016, seg=6), steel)
        for p in pts[1:]:
            mb.add(t_rod((p[0], p[1], p[2]), (p[0] * 0.99, p[1], _gz(p[1])), 0.012, seg=5), steel)
        mb.add(t_box(0.05, 0.22, 0.04, bevel=0.012), steel, loc=(sx * 1.02, 2.9, _gz(2.9) + 0.02))
    # "RED TIDE" on both bows
    for sx in (1, -1):
        tb = t_text('RED TIDE', size=0.28)
        for v in tb.verts:
            u, w = v.co.x, v.co.y
            y = -2.2 + (u if sx > 0 else -u)
            z = 0.55 + w
            hw = 0.0
            for a, b in zip(BOAT_ST, BOAT_ST[1:]):
                if a[0] <= y <= b[0]:
                    t = (y - a[0]) / (b[0] - a[0])
                    hw = a[4] + (b[4] - a[4]) * t
            v.co = V((sx * (hw * 0.99 + 0.012), y, z))
        mb.add(tb, stripe, matrix=xform())
    boat = make_obj('speedboat', mb, origin=(0, 0, 0), smooth_angle=35,
                    vcol=lambda co, n: (0.8, 0.82, 0.78) if co.z < 0.08 else (1.0, 1.0, 1.0))
    for name, x in (('outboard_l', 0.42), ('outboard_r', -0.42)):
        om = MB()
        p = V((x, 3.62, 0.70))
        om.add(t_box(0.36, 0.50, 0.48, bevel=0.1, seg=3), cowl, loc=p + V((0, 0.12, 0.34)))
        om.add(t_box(0.38, 0.52, 0.10, bevel=0.03), black, loc=p + V((0, 0.12, 0.10)))
        om.add(t_box(0.14, 0.24, 0.80, bevel=0.04), black, loc=p + V((0, 0.10, -0.38)))
        om.add(t_tube([p + V((0, -0.08, -0.80)), p + V((0, 0.10, -0.80)), p + V((0, 0.30, -0.80))], [0.03, 0.075, 0.06],
                      seg=10, cap0=True), black)
        om.add(t_box(0.02, 0.3, 0.16), black, loc=p + V((0, 0.15, -0.92)))
        for k in range(3):
            a = TAU * k / 3
            om.add(t_box(0.02, 0.06, 0.13), steel,
                   matrix=xform(p + V((0, -0.1, -0.80)), (math.degrees(a), 0, 0)) @ xform((0, 0, 0.08), (0, 25, 0)))
        make_obj(name, om, origin=p, parent=boat, smooth_angle=40)
    return boat


# ---------------------------------------------------------------------------
def build_bunker():
    conc = mat('concrete', '#8b877c', 0.0, 0.95)
    rust = mat('bunker_rust', '#5e3a24', 0.7, 0.75)
    sand = mat('sandbag', '#a8956b', 0.0, 1.0)
    paint = mat('graffiti_red', '#a01c18', 0.0, 0.8)
    mb = MB()
    mb.add(t_box(7.2, 5.2, 0.12), conc, loc=(0, 0, -0.06))
    boxes_wall(mb, conc, 'x', -2.4, -3.6, 3.6, 0.0, 2.8, 0.4, [(-1.6, 1.6, 1.2, 1.65)])
    boxes_wall(mb, conc, 'x', 2.4, -3.6, 3.6, 0.0, 2.8, 0.4, [(-0.6, 0.6, 0.0, 2.1)])
    for x in (-3.4, 3.4):
        mb.add(t_box(0.4, 4.4, 2.8), conc, loc=(x, 0, 1.4))
    mb.add(t_box(7.8, 5.8, 0.6, bevel=0.12, seg=1), conc, loc=(0, 0, 3.1))
    mb.add(t_box(3.8, 0.36, 0.16, bevel=0.03), conc, loc=(0, -2.78, 1.83))
    # splayed embrasure cheeks
    for sx in (1, -1):
        mb.add(t_box(0.12, 0.55, 0.45), conc, matrix=xform((sx * 1.72, -2.72, 1.425), (0, 0, sx * 30)))
    # door frame
    for x in (-0.64, 0.64):
        mb.add(t_box(0.08, 0.44, 2.1), rust, loc=(x, 2.4, 1.05))
    mb.add(t_box(1.36, 0.44, 0.08), rust, loc=(0, 2.4, 2.12))
    # rusted coastal gun
    mb.add(t_cyl(0.28, 0.34, 0.9, seg=12), rust, loc=(0, -1.0, 0.45))
    mb.add(t_box(0.5, 0.9, 0.35, bevel=0.04), rust, loc=(0, -1.25, 1.12))
    mb.add(t_box(1.2, 0.06, 0.8, bevel=0.02), rust, matrix=xform((0, -1.75, 1.35), (-8, 0, 0)))
    mb.add(t_rod((0, -1.3, 1.36), (0, -3.25, 1.45), 0.075, 0.06, seg=12), rust)
    # sandbags at the entrance
    for row in range(3):
        for k in range(4):
            for sx in (1, -1):
                mb.add(t_box(0.62, 0.32, 0.17, bevel=0.07, seg=2), sand,
                       matrix=xform((sx * (1.05 + k * 0.58 + (row % 2) * 0.29), 2.85, 0.09 + row * 0.16), (0, 0, sx * 4)))
    # graffiti on the back wall
    tb = t_text('RED TIDE', size=0.55)
    mb.add(tb, paint, matrix=Matrix.Translation(V((2.05, 2.605, 1.55))) @ _rot_cols(V((-1, 0, 0)), V((0, 0, 1)), V((0, 1, 0))))

    def weather(co, n):
        c = 0.72 + 0.28 * min(1.0, co.z / 1.2)
        if n.z > 0.7 and co.z > 3.3:
            return (0.70, 0.82, 0.62)
        streak = 0.9 + 0.1 * math.sin(co.x * 5.1 + co.y * 3.3)
        return (c * streak, c * streak, c * streak * 0.96)
    return make_obj('bunker', mb, origin=(0, 0, 0), smooth_angle=30, vcol=weather)


# ---------------------------------------------------------------------------
def build_lighthouse():
    white = mat('lighthouse_white', '#e7e3d8', 0.0, 0.7)
    red = mat('lighthouse_red', '#a3231d', 0.0, 0.6)
    metal = mat('lighthouse_metal', '#2d3133', 0.8, 0.5)
    glass = mat('lighthouse_glass', '#9fb8c0', 0.0, 0.05, alpha=0.3, double=True)
    stone = mat('lighthouse_stone', '#77736a', 0.0, 0.95)
    dark = mat('lighthouse_dark', '#151617', 0.0, 0.8)
    mb = MB()
    mb.add(t_cyl(2.7, 2.8, 0.6, seg=8), stone, loc=(0, 0, 0.3))
    prof = [(2.35, 0.6), (2.25, 3.0), (2.10, 6.0), (1.95, 9.0), (1.80, 12.0), (1.66, 15.0), (1.55, 17.5)]
    mb.add(t_lathe(prof, seg=20, axis='Z', cap0=True, cap1=True), white)
    mb.recolor(lambda c, n, m: red if (m is white and int((c.z - 0.6) / 3.0) % 2 == 1 and c.z < 17.4) else None)
    mb.add(t_cyl(2.35, 2.25, 0.3, seg=20), metal, loc=(0, 0, 17.65))
    for k in range(16):
        a = TAU * k / 16
        mb.add(t_rod((math.cos(a) * 2.2, math.sin(a) * 2.2, 17.8), (math.cos(a) * 2.2, math.sin(a) * 2.2, 18.85), 0.025, seg=4), metal)
    for z in (18.35, 18.85):
        ring = [(math.cos(TAU * k / 32) * 2.2, math.sin(TAU * k / 32) * 2.2, z) for k in range(33)]
        mb.add(t_tube(ring, 0.03, seg=5, cap0=False, cap1=False), metal)
    mb.add(t_cyl(1.32, 1.32, 0.8, seg=16), metal, loc=(0, 0, 18.2))
    mb.add(t_cyl(1.25, 1.25, 2.0, seg=16, caps=False), glass, loc=(0, 0, 19.6))
    for k in range(8):
        a = TAU * k / 8
        mb.add(t_box(0.06, 0.06, 2.0), metal, loc=(math.cos(a) * 1.26, math.sin(a) * 1.26, 19.6))
    mb.add(t_lathe([(1.5, 20.6), (1.4, 20.8), (1.0, 21.3), (0.4, 21.7), (0.0, 21.8)], seg=16, axis='Z', cap0=True), red)
    mb.add(t_sphere(0.18, 10, 8), metal, loc=(0, 0, 21.95))
    mb.add(t_rod((0, 0, 22.05), (0, 0, 22.45), 0.02, seg=4), metal)
    # door and windows
    mb.add(t_box(1.0, 0.25, 2.0), dark, loc=(0, -2.28, 1.6))
    mb.add(t_box(1.2, 0.3, 0.12), stone, loc=(0, -2.33, 2.65))
    for z, a in ((6.0, -90), (10.5, 30), (14.5, 150)):
        r = 2.10 - (z - 6.0) * 0.05
        ar = math.radians(a)
        mb.add(t_box(0.45, 0.2, 0.75), dark, matrix=xform((math.cos(ar) * r, math.sin(ar) * r, z), (0, 0, a + 90)))

    def weather(co, n):
        c = 0.78 + 0.22 * min(1.0, co.z / 3.0)
        s = 0.92 + 0.08 * math.sin(math.atan2(co.y, co.x) * 9.0)
        return (c * s, c * s, c * s * 0.97)
    tower = make_obj('lighthouse', mb, origin=(0, 0, 0), smooth_angle=35, vcol=weather)
    lm = MB()
    lamp = mat('lighthouse_lamp', '#fff2c4', 0.0, 0.2, emission='#ffe8a8', strength=8.0)
    lm.add(t_sphere(0.45, 14, 10, (1, 1, 1.3)), lamp, loc=(0, 0, 19.5))
    lm.add(t_cyl(0.3, 0.4, 0.4, seg=12), metal, loc=(0, 0, 18.85))
    make_obj('lamp', lm, origin=(0, 0, 19.5), parent=tower, smooth_angle=60)
    return tower


# ---------------------------------------------------------------------------
def build_watchtower():
    wood = mat('tower_wood', '#6e5842', 0.0, 0.9)
    dark = mat('tower_wood_dark', '#4a3a2b', 0.0, 0.9)
    tin = mat('tower_tin', '#7f807a', 0.7, 0.55, double=True)
    mb = MB()
    legs = [(1.25, 1.25), (-1.25, 1.25), (-1.25, -1.25), (1.25, -1.25)]
    for x, y in legs:
        mb.add(t_rod((x, y, -0.3), (x * 0.82, y * 0.82, 6.6), 0.11, 0.09, seg=7), dark)
    for z0, z1 in ((0.3, 2.6), (2.6, 5.2)):
        for i in range(4):
            a, b = legs[i], legs[(i + 1) % 4]
            k0 = 1.0 - 0.18 * (z0 / 6.6)
            k1 = 1.0 - 0.18 * (z1 / 6.6)
            mb.add(t_rod((a[0] * k0, a[1] * k0, z0), (b[0] * k1, b[1] * k1, z1), 0.05, seg=5), wood)
            mb.add(t_rod((b[0] * k0, b[1] * k0, z0), (a[0] * k1, a[1] * k1, z1), 0.05, seg=5), wood)
    mb.add(t_box(2.8, 2.8, 0.1), wood, loc=(0, 0, 5.5))
    for i in range(4):
        a, b = legs[i], legs[(i + 1) % 4]
        k = 0.85
        boxes_wall(mb, wood, 'x' if a[1] == b[1] else 'y', (a[1] if a[1] == b[1] else a[0]) * 1.1,
                   -1.4, 1.4, 5.55, 6.4, 0.05, [(-0.45, 0.45, 5.55, 6.4)] if i == 2 else [])
    for x, y in legs:
        mb.add(t_box(0.1, 0.1, 1.9), dark, loc=(x * 1.1, y * 1.1, 7.4 - 0.95))
    mb.add(t_lathe([(2.2, 7.35), (0.0, 8.05)], seg=4, axis='Z', cap0=True), tin, matrix=xform((0, 0, 0), (0, 0, 45)))
    # ladder on the front (-Y)
    for x in (-0.28, 0.28):
        mb.add(t_rod((x, -1.75, 0.0), (x, -1.5, 5.55), 0.035, seg=5), dark)
    for i in range(1, 18):
        z = i * 0.32
        y = -1.75 + 0.25 * (z / 5.55)
        mb.add(t_rod((-0.28, y, z), (0.28, y, z), 0.022, seg=5), wood)
    mb.add(t_cyl(0.12, 0.16, 0.3, seg=10), mat('tower_lamp', '#2b2b2b', 0.6, 0.4), matrix=xform((1.0, -1.3, 6.45), (75, 0, 0)))
    for v in mb.bm.verts:  # overall height ~7.2 m
        v.co.z *= 0.86
    return make_obj('watchtower', mb, origin=(0, 0, 0), smooth_angle=30,
                    vcol=lambda co, n: tuple([0.72 + 0.28 * _hash(co.x * 3 + 5, co.y * 3 + co.z * 2)] * 3))


# ---------------------------------------------------------------------------
def build_fuel_tank():
    paint = mat('tank_paint', '#d9d6cc', 0.3, 0.55)
    conc = mat('tank_concrete', '#8a867b', 0.0, 0.95)
    steel = mat('tank_steel', '#4b4f52', 0.8, 0.45)
    red = mat('tank_red', '#b3271d', 0.0, 0.6)
    mb = MB()
    cz, r = 1.65, 1.2
    prof = [(0.0, -3.15), (0.6, -3.10), (1.0, -3.02), (1.2, -2.9), (1.2, 2.9), (1.0, 3.02), (0.6, 3.10), (0.0, 3.15)]
    mb.add(t_lathe([(rr, x) for rr, x in prof], seg=28, axis='X'), paint, loc=(0, 0, cz))
    for x in (-1.9, 1.9):
        mb.add(t_box(0.5, 2.3, 0.62), conc, loc=(x, 0, 0.31))
        mb.add(t_box(0.18, 2.0, 0.5), steel, loc=(x, 0, 0.7))
    for x in (-2.0, 0.0, 2.0):
        mb.add(t_lathe([(1.225, -0.05), (1.225, 0.05)], seg=28, axis='X'), steel, loc=(x, 0, cz))
    mb.add(t_cyl(0.32, 0.32, 0.18, seg=14), steel, loc=(0.8, 0, cz + r + 0.05))
    mb.add(t_cyl(0.08, 0.08, 0.4, seg=8), steel, loc=(-0.8, 0, cz + r + 0.2))
    # ladder on +Y side, walkway on top
    for x in (-0.25, 0.25):
        mb.add(t_rod((x, 1.45, 0.0), (x, 1.25, cz + r + 0.1), 0.03, seg=5), steel)
    for i in range(1, 9):
        z = i * 0.33
        mb.add(t_rod((-0.25, 1.45 - 0.2 * z / 2.9, z), (0.25, 1.45 - 0.2 * z / 2.9, z), 0.018, seg=4), steel)
    # outlet pipe & valve
    mb.add(t_tube([(-3.1, 0.0, cz - 0.9), (-3.5, 0.0, cz - 0.9), (-3.5, 0.0, 0.25)], 0.07, seg=8), steel)
    ring = [(-3.5 + 0.18 * math.cos(TAU * k / 12), -0.12, 0.9 + 0.18 * math.sin(TAU * k / 12)) for k in range(13)]
    mb.add(t_tube(ring, 0.018, seg=5, cap0=False, cap1=False), red)
    # AVGAS 100LL lettering wrapped on the -Y side
    tb = t_text('AVGAS 100LL', size=0.48)
    for v in tb.verts:
        u, w = v.co.x, v.co.y
        z = cz + w
        dz = max(-r, min(r, z - cz))
        v.co = V((u, -math.sqrt(max(0.0, r * r - dz * dz)) - 0.006, z))
    mb.add(tb, red, matrix=xform())

    def rust(co, n):
        s = 0.5 + 0.5 * math.sin(co.x * 6.3) * math.sin(co.x * 2.1 + 1.0)
        k = max(0.0, 1.0 - (co.z - 0.6) / 2.0) * 0.4 + 0.15 * s
        return (1.0 - 0.25 * k, 1.0 - 0.45 * k, 1.0 - 0.6 * k)
    return make_obj('fuel_tank', mb, origin=(0, 0, 0), smooth_angle=35, vcol=rust)
