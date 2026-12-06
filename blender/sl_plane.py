"""Hero asset: single-engine high-wing bush floatplane, 'Coral Air Charters' N472SR.

Blender coordinates: nose toward -Y, left wing toward +X, float keels at z = 0.
Span 14.6 m, length 9.5 m (spinner tip y=-5.05 -> rudder trailing edge y=+4.42).
"""
import math
import bmesh
from mathutils import Vector
from sl_core import (MB, V, TAU, mat, make_obj, empty, t_box, t_cyl, t_sphere, t_loft, t_lathe,
                     t_tube, t_rod, t_prism, t_text, xform, look_matrix, ellipse_ring)

REG = 'N472SR'

# ---------------------------------------------------------------------------
# materials
# ---------------------------------------------------------------------------
def _mats():
    return dict(
        white=mat('paint_white', '#ebe8e1', 0.1, 0.32),
        navy=mat('paint_navy', '#15294b', 0.1, 0.34),
        coral=mat('paint_coral', '#ef6b4b', 0.08, 0.33),
        metal=mat('bare_metal', '#b9bdc1', 1.0, 0.3),
        dark=mat('dark_metal', '#3a3d41', 0.9, 0.45),
        rubber=mat('black_rubber', '#121212', 0.0, 0.9),
        prop=mat('prop_black', '#1b1b1b', 0.35, 0.5),
        tip=mat('prop_tip_yellow', '#f2c31c', 0.1, 0.4),
        glass=mat('cockpit_glass', '#1b2b36', 0.0, 0.05, alpha=0.32, double=True),
        liner=mat('cabin_liner', '#3d3b37', 0.0, 0.85),
        seat=mat('seat_leather', '#4b3527', 0.0, 0.6),
        panel=mat('panel_black', '#1d1f21', 0.2, 0.6),
        gauge=mat('gauge_face', '#e8e5db', 0.0, 0.3, emission='#e8e5db', strength=0.15),
        navred=mat('nav_red', '#ff2a1a', 0.0, 0.3, emission='#ff2a1a', strength=6.0),
        navgreen=mat('nav_green', '#1aff4a', 0.0, 0.3, emission='#1aff4a', strength=6.0),
        cast=mat('engine_cast', '#2a2b2d', 0.7, 0.55),
        alu=mat('engine_alu', '#9ea3a8', 0.85, 0.4),
        rust=mat('exhaust_rust', '#6b3d22', 0.6, 0.7),
        blue=mat('fitting_blue', '#2a5fb0', 0.8, 0.35),
        battery=mat('battery_case', '#1b1c1e', 0.0, 0.6),
        label=mat('label_yellow', '#e7b416', 0.0, 0.5),
        termred=mat('terminal_red', '#c0221c', 0.3, 0.4),
        firewall=mat('firewall_steel', '#80858a', 0.9, 0.5),
        floor=mat('cabin_floor', '#252525', 0.0, 0.9),
    )


# ---------------------------------------------------------------------------
# fuselage cross-sections: (y, z_bottom, z_top, half_width, r_bottom_corner, r_top_corner)
# ---------------------------------------------------------------------------
ST = [
    (-3.62, 1.87, 3.23, 0.68, 0.61, 0.61),   # 0 firewall, matches cowling (r 0.68 @ z 2.55)
    (-3.42, 1.83, 3.25, 0.70, 0.45, 0.50),   # 1 windscreen base
    (-3.18, 1.80, 3.31, 0.72, 0.32, 0.40),   # 2
    (-2.95, 1.79, 3.40, 0.73, 0.24, 0.32),   # 3 windscreen top / door frame
    (-2.88, 1.785, 3.42, 0.73, 0.22, 0.30),  # 4 pilot window
    (-2.48, 1.78, 3.45, 0.73, 0.22, 0.30),   # 5
    (-2.08, 1.78, 3.45, 0.73, 0.22, 0.30),   # 6
    (-1.96, 1.78, 3.45, 0.73, 0.22, 0.30),   # 7 rear window
    (-1.52, 1.78, 3.45, 0.73, 0.22, 0.30),   # 8
    (-1.08, 1.79, 3.45, 0.73, 0.22, 0.30),   # 9
    (-0.90, 1.80, 3.45, 0.725, 0.22, 0.30),  # 10 aft window
    (-0.40, 1.84, 3.44, 0.71, 0.22, 0.30),   # 11
    (0.20, 1.94, 3.39, 0.66, 0.22, 0.28),    # 12
    (0.90, 2.08, 3.31, 0.57, 0.21, 0.26),    # 13
    (1.60, 2.23, 3.23, 0.47, 0.20, 0.24),    # 14
    (2.30, 2.38, 3.15, 0.37, 0.18, 0.21),    # 15
    (3.00, 2.52, 3.07, 0.27, 0.15, 0.17),    # 16
    (3.50, 2.62, 3.01, 0.18, 0.11, 0.12),    # 17
    (3.95, 2.70, 2.96, 0.07, 0.06, 0.06),    # 18 tail (rudder hinge)
]
SIDE_F = (0.20, 0.30, 0.40, 0.62)
NAVY_ROWS = set(range(0, 7)) | set(range(27, 34))
CORAL_ROWS = {8, 25}
WIN_ROWS = {10, 11, 22, 23}
WINDOWS = {1: set(range(10, 24)), 2: set(range(10, 24)),          # windscreen
           4: WIN_ROWS, 5: WIN_ROWS, 7: WIN_ROWS, 8: WIN_ROWS,      # door windows
           10: {10, 23}}                                            # aft window


def _clamped(st, inset=0.0):
    y, zb, zt, w, rcb, rct = st
    zb += inset
    zt -= inset
    w -= inset
    h = zt - zb
    rcb = min(rcb, 0.95 * w, 0.45 * h)
    rct = min(rct, 0.95 * w, 0.45 * h)
    return y, zb, zt, w, rcb, rct


def fus_ring(st, inset=0.0):
    y, zb, zt, w, rcb, rct = _clamped(st, inset)
    s0, s1 = zb + rcb, zt - rct
    half = [(0.5 * (w - rcb), zb)]
    for k in range(5):
        a = -math.pi / 2 + (math.pi / 2) * k / 4
        half.append((w - rcb + rcb * math.cos(a), s0 + rcb * math.sin(a)))
    for f in SIDE_F:
        half.append((w, s0 + (s1 - s0) * f))
    for k in range(5):
        a = (math.pi / 2) * k / 4
        half.append((w - rct + rct * math.cos(a), s1 + rct * math.sin(a)))
    half.append((0.5 * (w - rct), zt))
    pts = [(0.0, zb)] + half + [(0.0, zt)] + [(-x, z) for (x, z) in reversed(half)]
    return [V((x, y, z)) for x, z in pts]


def _interp_station(y):
    if y <= ST[0][0]:
        return _clamped(ST[0])
    for a, b in zip(ST, ST[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            return _clamped(tuple(a[i] + (b[i] - a[i]) * t for i in range(6)))
    return _clamped(ST[-1])


def fus_x(y, z):
    """Half-width of the fuselage skin at (y, z)."""
    _, zb, zt, w, rcb, rct = _interp_station(y)
    s0, s1 = zb + rcb, zt - rct
    if z < s0:
        d = min(rcb, s0 - z)
        return (w - rcb) + math.sqrt(max(0.0, rcb * rcb - d * d))
    if z > s1:
        d = min(rct, z - s1)
        return (w - rct) + math.sqrt(max(0.0, rct * rct - d * d))
    return w


def fus_side_z(y, f):
    """Height of a side fraction (0 = bottom-corner end, 1 = top-corner start) at y."""
    _, zb, zt, w, rcb, rct = _interp_station(y)
    s0, s1 = zb + rcb, zt - rct
    return s0 + (s1 - s0) * f


# ---------------------------------------------------------------------------
# airfoils
# ---------------------------------------------------------------------------
def naca(xc, m, p, t):
    xc = min(max(xc, 0.0), 1.0)
    yt = 5 * t * (0.2969 * math.sqrt(xc) - 0.1260 * xc - 0.3516 * xc ** 2
                  + 0.2843 * xc ** 3 - 0.1015 * xc ** 4)
    if m == 0:
        yc, dyc = 0.0, 0.0
    elif xc < p:
        yc = m / p ** 2 * (2 * p * xc - xc * xc)
        dyc = 2 * m / p ** 2 * (p - xc)
    else:
        yc = m / (1 - p) ** 2 * ((1 - 2 * p) + 2 * p * xc - xc * xc)
        dyc = 2 * m / (1 - p) ** 2 * (p - xc)
    th = math.atan(dyc)
    up = (xc - yt * math.sin(th), yc + yt * math.cos(th))
    lo = (xc + yt * math.sin(th), yc - yt * math.cos(th))
    return up, lo


def airfoil_loop(a, b, n=12, m=0.03, p=0.4, t=0.13):
    xs = [a + (b - a) * (1 - math.cos(math.pi * i / n)) / 2 for i in range(n + 1)]
    up = [naca(x, m, p, t)[0] for x in xs]
    lo = [naca(x, m, p, t)[1] for x in xs]
    if a <= 1e-6:
        return up + list(reversed(lo[1:]))
    return up + list(reversed(lo))


WING_LE_Y = -2.70
WING_CHORD = 1.60
WING_Z0 = 3.50
DIHEDRAL = math.radians(1.2)
WING_TIP = 7.24
AF = dict(m=0.03, p=0.4, t=0.13)


def wing_z0(x):
    return WING_Z0 + abs(x) * math.tan(DIHEDRAL)


def wing_ring(loop, x, chord=WING_CHORD, y_le=WING_LE_Y, zscale=1.0, z0=None):
    z0 = wing_z0(x) if z0 is None else z0
    return [(x, y_le + u * chord, z0 + v * chord * zscale) for (u, v) in loop]


def wing_lower_z(x, xc):
    return wing_z0(x) + naca(xc, **AF)[1][1] * WING_CHORD


def wing_upper_z(x, xc):
    return wing_z0(x) + naca(xc, **AF)[0][1] * WING_CHORD


def surface_loft(loop, xs, **kw):
    return t_loft([wing_ring(loop, x, **kw) for x in xs])


# ---------------------------------------------------------------------------
# builders
# ---------------------------------------------------------------------------
def build_fuselage(M, root):
    outer = MB()
    glass = MB()
    liner = MB()
    bmo, bmg, bml = outer.bm, glass.bm, liner.bm
    rings = [fus_ring(s) for s in ST]
    n = len(rings[0])
    vo = [[bmo.verts.new(p) for p in r] for r in rings]
    vg = [[bmg.verts.new(p) for p in r] for r in rings]
    cabin = 12
    lrings = [fus_ring(s, inset=0.035) for s in ST[:cabin + 1]]
    vl = [[bml.verts.new(p) for p in r] for r in lrings]
    mi = {k: outer.mi(M[k]) for k in ('white', 'navy', 'coral', 'firewall')}
    gi = glass.mi(M['glass'])
    li = liner.mi(M['liner'])
    for i in range(len(rings) - 1):
        for j in range(n):
            j2 = (j + 1) % n
            is_win = j in WINDOWS.get(i, ())
            if is_win:
                f = bmg.faces.new([vg[i][j], vg[i + 1][j], vg[i + 1][j2], vg[i][j2]])
                f.material_index = gi
            else:
                f = bmo.faces.new([vo[i][j], vo[i + 1][j], vo[i + 1][j2], vo[i][j2]])
                if j in NAVY_ROWS:
                    f.material_index = mi['navy']
                elif j in CORAL_ROWS:
                    f.material_index = mi['coral']
                else:
                    f.material_index = mi['white']
            if i < cabin and not is_win:
                f2 = bml.faces.new([vl[i][j], vl[i][j2], vl[i + 1][j2], vl[i + 1][j]])
                f2.material_index = li
    # firewall (front cap) and tail cap
    f = bmo.faces.new(list(reversed(vo[0])))
    f.material_index = mi['firewall']
    f = bmo.faces.new(vo[-1])
    f.material_index = mi['white']
    # cabin rear bulkhead (liner side)
    f = bml.faces.new(list(reversed(vl[-1])))
    f.material_index = li

    # door outlines, handles, steps, antenna
    for sx in (1, -1):
        for (y0, y1) in ((-2.93, -2.03), (-1.93, -1.03)):
            zb, zt = 2.00, fus_side_z((y0 + y1) / 2, 1.0) + 0.06
            for y in (y0, y1):
                x = fus_x(y, (zb + zt) / 2)
                outer.add(t_box(0.006, 0.014, zt - zb), M['dark'],
                          loc=(sx * (x + 0.002), y, (zb + zt) / 2))
            x = fus_x((y0 + y1) / 2, zb)
            outer.add(t_box(0.006, y1 - y0, 0.014), M['dark'], loc=(sx * (x + 0.002), (y0 + y1) / 2, zb))
            # handle
            hy = y1 - 0.12
            hx = fus_x(hy, 2.55)
            outer.add(t_box(0.025, 0.11, 0.02, bevel=0.006), M['metal'], loc=(sx * (hx + 0.012), hy, 2.55))
        # boarding step on the float strut side
        outer.add(t_box(0.18, 0.12, 0.012, bevel=0.003), M['metal'], loc=(sx * 0.78, -2.45, 1.70))
        outer.add(t_rod((sx * 0.70, -2.45, 1.80), (sx * 0.78, -2.45, 1.71), 0.012), M['metal'])
    outer.add(t_rod((0, -0.2, 3.43), (0, 0.35, 4.15), 0.008, 0.004, seg=6), M['dark'])   # whip antenna
    outer.add(t_box(0.05, 0.12, 0.03, bevel=0.01), M['dark'], loc=(0, -0.2, 3.44))
    # belly beacon
    outer.add(t_sphere(0.04, 10, 6, (1, 1.4, 0.6)), M['navred'], loc=(0, -0.6, 1.80))

    # registration on both fuselage sides, wrapped onto the skin
    def wrap_text(text, size, yc, f_side, sx, m, mb):
        tb = t_text(text, size=size)
        for v in tb.verts:
            u, w = v.co.x, v.co.y
            y = yc + (u if sx > 0 else -u)
            z = fus_side_z(y, f_side) + w
            v.co = V((sx * (fus_x(y, z) + 0.004), y, z))
        mb.add(tb, m, matrix=xform())
    for sx in (1, -1):
        wrap_text(REG, 0.42, 1.25, 0.66, sx, M['navy'], outer)

    def grime(co, nrm):
        c = 1.0
        if co.z < 2.15:
            c *= 0.90 + 0.10 * min(1.0, max(0.0, (co.z - 1.78) / 0.37))
        if co.x < -0.2 and -3.7 < co.y < 0.2:
            zc = 1.98 + 0.06 * (co.y + 3.6)
            d = (co.z - zc) / (0.10 + 0.05 * (co.y + 3.6))
            fade = max(0.0, 1.0 - (co.y + 3.6) / 3.8)
            c *= 1.0 - 0.5 * math.exp(-d * d) * fade
        return (c, c * 0.99, c * 0.97)

    fus = make_obj('fuselage', outer, origin=(0, 0, 2.6), parent=root, smooth_angle=40, vcol=grime)
    gl = make_obj('cockpit_glass', glass, origin=(0, -2.0, 3.0), parent=root, smooth_angle=50)
    return fus, gl, liner


def build_interior(M, root, liner):
    mb = liner
    # floor
    mb.add(t_box(1.30, 3.0, 0.03), M['floor'], loc=(0, -1.95, 1.98))
    # seats: pilot (left, +X) & copilot
    for sx in (1, -1):
        x = sx * 0.33
        mb.add(t_box(0.46, 0.46, 0.10, bevel=0.03, seg=2), M['seat'], loc=(x, -2.30, 2.30))
        mb.add(t_box(0.46, 0.09, 0.62, bevel=0.03, seg=2), M['seat'],
               matrix=xform((x, -2.05, 2.66), (-12, 0, 0)))
        mb.add(t_box(0.30, 0.07, 0.16, bevel=0.025), M['seat'], matrix=xform((x, -2.02, 3.05), (-12, 0, 0)))
        for dx in (-0.18, 0.18):
            mb.add(t_rod((x + dx, -2.45, 2.0), (x + dx, -2.35, 2.25), 0.015), M['dark'])
            mb.add(t_rod((x + dx, -2.12, 2.0), (x + dx, -2.2, 2.25), 0.015), M['dark'])
        # yoke column + ram's horn wheel
        mb.add(t_rod((x, -3.17, 2.62), (x, -2.88, 2.62), 0.018, seg=8), M['metal'])
        horn = [(x - 0.15, -2.87, 2.70), (x - 0.15, -2.87, 2.60), (x - 0.10, -2.87, 2.56),
                (x + 0.10, -2.87, 2.56), (x + 0.15, -2.87, 2.60), (x + 0.15, -2.87, 2.70)]
        mb.add(t_tube(horn, 0.017, seg=8), M['panel'])
        # rudder pedals
        for dx in (-0.10, 0.10):
            mb.add(t_box(0.07, 0.03, 0.12, bevel=0.008), M['dark'],
                   matrix=xform((x + dx, -3.25, 2.12), (-30, 0, 0)))
    # rear bench
    mb.add(t_box(1.20, 0.45, 0.10, bevel=0.03, seg=2), M['seat'], loc=(0, -1.05, 2.25))
    mb.add(t_box(1.20, 0.09, 0.58, bevel=0.03, seg=2), M['seat'], matrix=xform((0, -0.80, 2.60), (-10, 0, 0)))
    # instrument panel + glareshield
    mb.add(t_box(1.32, 0.06, 0.34, bevel=0.01), M['panel'], loc=(0, -3.22, 2.74))
    mb.add(t_box(1.36, 0.24, 0.04, bevel=0.012), M['panel'], loc=(0, -3.16, 2.93))
    gauges = [(-0.48, 2.80), (-0.36, 2.80), (-0.24, 2.80), (-0.48, 2.67), (-0.36, 2.67), (-0.24, 2.67),
              (0.24, 2.80), (0.36, 2.80), (0.24, 2.67), (0.36, 2.67), (0.06, 2.76), (-0.06, 2.76)]
    for gx, gz in gauges:
        mb.add(t_cyl(0.042, 0.042, 0.012, seg=14), M['gauge'], matrix=xform((gx, -3.19, gz), (90, 0, 0)))
        mb.add(t_cyl(0.048, 0.048, 0.008, seg=14, caps=True), M['metal'], matrix=xform((gx, -3.195, gz), (90, 0, 0)))
    # throttle quadrant
    mb.add(t_box(0.12, 0.10, 0.10, bevel=0.01), M['panel'], loc=(0, -3.12, 2.52))
    for dx, c in ((-0.03, 'panel'), (0.0, 'blue'), (0.03, 'termred')):
        mb.add(t_rod((dx, -3.12, 2.57), (dx, -3.04, 2.64), 0.006), M['metal'])
        mb.add(t_sphere(0.014, 8, 6), M[c], loc=(dx, -3.04, 2.645))
    # compass on glareshield
    mb.add(t_sphere(0.04, 10, 8), M['panel'], loc=(0, -3.10, 2.98))
    return make_obj('interior', mb, origin=(0, -2.0, 2.4), parent=root, smooth_angle=40)


def build_cowling(M, root):
    cz = 2.55
    outer = [(0.555, -4.785), (0.60, -4.775), (0.645, -4.72), (0.672, -4.62), (0.685, -4.45),
             (0.688, -4.10), (0.686, -3.75), (0.684, -3.64)]
    inner = [(0.662, -3.64), (0.664, -4.10), (0.660, -4.45), (0.645, -4.60), (0.615, -4.70),
             (0.568, -4.752), (0.535, -4.765)]
    prof = outer + inner
    seg = 36
    rings = []
    for r, y in prof:
        rings.append([(math.cos(TAU * i / seg) * r, y, cz + math.sin(TAU * i / seg) * r) for i in range(seg)])
    rings.append(rings[0])
    tb = t_loft(rings, cap0=False, cap1=False)
    bmesh.ops.remove_doubles(tb, verts=list(tb.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(tb, faces=list(tb.faces))
    mb = MB()
    mb.add(tb, M['navy'])
    # coral nose ring
    mb.recolor(lambda c, n, m: M['coral'] if c.y < -4.70 else None)
    # carburettor air scoop & cowl flaps
    mb.add(t_box(0.20, 0.50, 0.12, bevel=0.04, seg=2), M['navy'], loc=(0, -4.18, cz + 0.70))
    mb.add(t_box(0.14, 0.02, 0.07, bevel=0.005), M['rubber'], loc=(0, -4.43, cz + 0.70))
    for i in range(6):
        a = math.radians(-60 - i * 12)
        r = 0.69
        mb.add(t_box(0.17, 0.10, 0.012, bevel=0.003), M['navy'],
               matrix=xform((math.cos(a) * r, -3.66, cz + math.sin(a) * r), (0, math.degrees(-a) + 90, 0)))
    # camlock fasteners
    for i in range(10):
        a = TAU * i / 10
        mb.add(t_cyl(0.012, 0.012, 0.006, seg=6), M['metal'],
               matrix=look_matrix((math.cos(a) * 0.690, -3.80, cz + math.sin(a) * 0.690),
                                  (math.cos(a) * 0.75, -3.80, cz + math.sin(a) * 0.75)))

    def grime(co, nrm):
        c = 1.0
        if co.z < cz - 0.35:
            c = 0.82 + 0.18 * max(0.0, (co.z - (cz - 0.69)) / 0.34)
        return (c, c, c)
    return make_obj('part_cowling', mb, origin=(0, -4.2, cz), parent=root, smooth_angle=45, vcol=grime)


def build_engine(M, root):
    cz = 2.55
    mb = MB()
    # nose case, crankcase, accessory case
    mb.add(t_lathe([(0.0, -4.74), (0.09, -4.735), (0.16, -4.70), (0.22, -4.60), (0.25, -4.52),
                    (0.255, -4.25), (0.24, -4.18), (0.0, -4.17)], seg=20, axis='Y'), M['alu'],
           loc=(0, 0, cz))
    mb.add(t_lathe([(0.0, -4.18), (0.21, -4.18), (0.21, -3.90), (0.17, -3.80), (0.0, -3.80)], seg=16, axis='Y'),
           M['cast'], loc=(0, 0, cz))
    # prop shaft & flange
    mb.add(t_rod((0, -4.73, cz), (0, -4.83, cz), 0.055, seg=14), M['metal'])
    # 9 radial cylinders with cooling fins
    for i in range(9):
        a = TAU * i / 9 + math.pi / 2
        d = V((math.cos(a), 0, math.sin(a)))
        c = V((0, -4.40, cz))
        prof = [(0.0, 0.0)]
        for k in range(9):
            prof.append((0.072 if k % 2 == 0 else 0.084, 0.03 * k))
        prof.append((0.0, 0.24))
        mb.add(t_lathe([(r, h) for r, h in prof], seg=10, axis='Z'), M['cast'],
               matrix=look_matrix(c + d * 0.22, c + d * 0.5, roll_up=V((0, 1, 0))))
        # head
        hc = c + d * 0.505
        mb.add(t_box(0.15, 0.13, 0.10, bevel=0.02), M['alu'],
               matrix=look_matrix(hc, hc + d, roll_up=V((0, 1, 0))) @ xform())
        # pushrod tubes
        for side in (-1, 1):
            p0 = c + d * 0.20 + V((0, 0.08, 0)) + d.cross(V((0, 1, 0))) * 0.03 * side
            p1 = hc + V((0, 0.04, 0)) + d.cross(V((0, 1, 0))) * 0.035 * side
            mb.add(t_rod(p0, p1, 0.009, seg=6), M['metal'])
    # exhaust collector ring
    ring = [(math.cos(TAU * i / 24) * 0.45, -4.17, cz + math.sin(TAU * i / 24) * 0.45) for i in range(25)]
    mb.add(t_tube(ring, 0.032, seg=8, cap0=False, cap1=False, up_hint=V((0, 1, 0))), M['rust'])
    # exhaust stack out the lower right (-X)
    stack = [(-0.30, -4.17, cz - 0.34), (-0.37, -3.98, cz - 0.52), (-0.39, -3.72, cz - 0.70), (-0.40, -3.52, cz - 0.74)]
    mb.add(t_tube(stack, 0.045, seg=10, cap0=False, cap1=False), M['rust'])
    # engine mount tubes to firewall
    for a in (0.0, math.pi / 2, math.pi, 3 * math.pi / 2):
        p0 = V((math.cos(a) * 0.20, -3.95, cz + math.sin(a) * 0.20))
        p1 = V((math.cos(a) * 0.55, -3.63, cz + math.sin(a) * 0.55))
        mb.add(t_rod(p0, p1, 0.018, seg=6), M['dark'])
        mb.add(t_box(0.06, 0.02, 0.06), M['dark'], loc=p1)
    # oil cooler & lines under the engine
    mb.add(t_box(0.22, 0.10, 0.10, bevel=0.01), M['alu'], loc=(0.0, -4.30, cz - 0.55))
    mb.add(t_tube([(0.06, -4.25, cz - 0.5), (0.10, -3.95, cz - 0.35), (0.10, -3.66, cz - 0.30)], 0.012, seg=6), M['rubber'])

    def grime(co, nrm):
        return (0.85, 0.82, 0.8) if co.z < cz - 0.3 else (1.0, 1.0, 1.0)
    eng = make_obj('engine', mb, origin=(0, -4.30, cz), parent=root, smooth_angle=40, vcol=grime)
    empty('exhaust', (-0.40, -3.50, cz - 0.75), parent=root)
    return eng


def build_engine_parts(M, root):
    cz = 2.55
    # fuel pump: body, mounting flange, fittings, lines
    mb = MB()
    c = V((0.27, -3.86, 2.28))
    mb.add(t_cyl(0.045, 0.045, 0.09, seg=14), M['alu'], matrix=xform(c, (90, 0, 0)))
    mb.add(t_cyl(0.062, 0.062, 0.014, seg=14), M['alu'], matrix=xform(c + V((0, -0.05, 0)), (90, 0, 0)))
    for k in range(4):
        a = TAU * k / 4 + math.pi / 4
        mb.add(t_cyl(0.008, 0.008, 0.02, seg=6), M['metal'],
               matrix=xform(c + V((math.cos(a) * 0.05, -0.062, math.sin(a) * 0.05)), (90, 0, 0)))
    mb.add(t_box(0.05, 0.05, 0.05, bevel=0.006), M['alu'], loc=c + V((0, 0.04, 0.035)))
    for sx in (1, -1):
        p = c + V((sx * 0.055, 0.0, 0.0))
        mb.add(t_rod(p, p + V((sx * 0.03, 0, 0)), 0.012, seg=8), M['blue'])
        mb.add(t_cyl(0.016, 0.016, 0.015, seg=6), M['blue'], matrix=look_matrix(p + V((sx * 0.03, 0, 0)), p + V((sx * 0.05, 0, 0))))
    mb.add(t_tube([c + V((0.085, 0, 0)), c + V((0.12, 0.10, -0.03)), V((0.40, -3.66, 2.20))], 0.009, seg=6), M['rubber'])
    make_obj('part_fuel_pump', mb, origin=c, parent=root, smooth_angle=40)

    # magneto: body, distributor cap, ignition leads
    mb = MB()
    c = V((-0.24, -3.87, 2.80))
    mb.add(t_cyl(0.052, 0.052, 0.12, seg=16, bevel=0.006), M['cast'], matrix=xform(c, (90, 0, 0)))
    mb.add(t_box(0.13, 0.03, 0.13, bevel=0.01), M['cast'], loc=c + V((0, -0.065, 0)))
    mb.add(t_lathe([(0.05, 0.0), (0.05, 0.03), (0.042, 0.05), (0.02, 0.065), (0.0, 0.068)], seg=14, axis='Y'),
           M['termred'], loc=c + V((0, 0.06, 0)))
    for k in range(5):
        a = TAU * k / 5
        p = c + V((math.cos(a) * 0.028, 0.115, math.sin(a) * 0.028))
        mb.add(t_tube([p, p + V((math.cos(a) * 0.05, 0.04, math.sin(a) * 0.03 + 0.03)),
                       p + V((math.cos(a) * 0.12, -0.08, 0.12))], 0.0055, seg=5), M['rubber'])
    make_obj('part_magneto', mb, origin=c, parent=root, smooth_angle=40)

    # battery: case, label band, terminals, hold-down strap
    mb = MB()
    c = V((0.30, -3.74, 2.80))
    mb.add(t_box(0.26, 0.17, 0.19, bevel=0.012, seg=2), M['battery'], loc=c)
    mb.add(t_box(0.265, 0.175, 0.045), M['label'], loc=c + V((0, 0, 0.02)))
    for dx, m in ((-0.075, 'termred'), (0.075, 'battery')):
        mb.add(t_cyl(0.016, 0.014, 0.03, seg=10), M[m], loc=c + V((dx, 0, 0.11)))
        mb.add(t_cyl(0.022, 0.022, 0.006, seg=10), M['metal'], loc=c + V((dx, 0, 0.1)))
    mb.add(t_box(0.30, 0.03, 0.012), M['metal'], loc=c + V((0, 0, 0.101)))
    for dx in (-0.15, 0.15):
        mb.add(t_box(0.012, 0.03, 0.21), M['metal'], loc=c + V((dx, 0, 0.0)))
    mb.add(t_tube([c + V((-0.075, 0, 0.125)), c + V((-0.10, 0.04, 0.17)), V((0.18, -3.64, 3.0))], 0.01, seg=6), M['termred'])
    make_obj('part_battery', mb, origin=c, parent=root, smooth_angle=40)


def build_propeller(M, root):
    cz = 2.55
    hub = V((0, -4.86, cz))
    mb = MB()
    sp = t_lathe([(0.0, -5.05), (0.045, -5.035), (0.09, -5.0), (0.13, -4.95), (0.162, -4.89),
                  (0.178, -4.84), (0.18, -4.82), (0.0, -4.82)], seg=24, axis='Y')
    mb.add(sp, M['navy'], loc=(0, 0, cz))
    mb.recolor(lambda c, n, m: M['coral'] if c.y < -4.985 else None)
    radii = [0.12, 0.24, 0.42, 0.66, 0.90, 1.10, 1.22, 1.28, 1.30]
    chord = [0.085, 0.19, 0.225, 0.22, 0.20, 0.17, 0.135, 0.09, 0.03]
    thick = [0.085, 0.05, 0.03, 0.022, 0.016, 0.013, 0.011, 0.009, 0.006]
    pitch = [55, 46, 37, 29, 23, 19, 17, 16, 15]
    axis = V((0, -1, 0))
    for b in range(3):
        ang = TAU * b / 3 + math.pi / 2
        R = V((math.cos(ang), 0, math.sin(ang)))
        T = V((0, 1, 0)).cross(R).normalized()
        rings = []
        for r, c, th, pt in zip(radii, chord, thick, pitch):
            p = math.radians(pt)
            cv = T * math.cos(p) + axis * math.sin(p)
            tv = -T * math.sin(p) + axis * math.cos(p)
            ctr = hub + R * r + V((0, -0.02, 0))
            ring = []
            for k in range(10):
                a = TAU * k / 10
                camber = 0.15 * th * (1 - math.cos(a) ** 2)
                ring.append(ctr + cv * (c / 2) * math.cos(a) + tv * ((th / 2) * math.sin(a) + camber))
            rings.append(ring)
        tb = t_loft(rings)
        idx = mb.mi(M['prop'])
        mb.add(tb, M['prop'])
    mb.recolor(lambda c, n, m: M['tip'] if (m is M['prop'] and (V((c.x, 0, c.z - cz)).length > 1.17)) else None)
    return make_obj('part_propeller', mb, origin=hub, parent=root, smooth_angle=50)


def build_wings(M, root):
    full = airfoil_loop(0.0, 0.76, n=12, **AF)
    trail = airfoil_loop(0.77, 1.0, n=4, **AF)
    for side, sx in (('l', 1), ('r', -1)):
        mb = MB()
        xs = [0.0, sx * 2.95, sx * WING_TIP]
        rings = [wing_ring(full, x) for x in xs]
        # rounded tip fairing
        tip = [(sx * (WING_TIP + 0.06), WING_LE_Y + 0.03 + u * WING_CHORD * 0.97,
                wing_z0(WING_TIP) + v * WING_CHORD * 0.45) for (u, v) in full]
        rings.append(tip)
        mb.add(t_loft(rings), M['white'])
        # fixed trailing sections (root & tip) and flap
        mb.add(surface_loft(trail, [0.0, sx * 0.72]), M['white'])
        mb.add(surface_loft(trail, [sx * 0.76, sx * 3.64]), M['white'])
        mb.add(surface_loft(trail, [sx * 6.92, sx * WING_TIP]), M['white'])
        # flap track fairings & aileron hinges
        for x in (1.2, 2.6, 3.6, 5.2, 6.8):
            mb.add(t_box(0.035, 0.30, 0.05, bevel=0.012), M['white'],
                   loc=(sx * x, WING_LE_Y + 0.80 * WING_CHORD, wing_lower_z(sx * x, 0.80) - 0.02))
        mb.recolor(lambda c, n, m: M['coral'] if abs(c.x) > 6.75 else None)
        if sx < 0:
            # registration under the right wing, letters' tops toward the leading edge
            tb = t_text(REG, size=0.95)
            for v in tb.verts:
                u, w = v.co.x, v.co.y
                x = -4.0 + u
                xc = 0.40 - w / WING_CHORD
                v.co = V((x, WING_LE_Y + xc * WING_CHORD, wing_lower_z(x, xc) - 0.004))
            mb.add(tb, M['navy'], matrix=xform())
        else:
            # pitot tube under the left wing
            mb.add(t_rod((3.9, WING_LE_Y + 0.4, wing_lower_z(3.9, 0.25) - 0.01),
                         (3.9, WING_LE_Y - 0.25, wing_lower_z(3.9, 0.25) - 0.09), 0.012, seg=8), M['metal'])
        make_obj('wing_' + side, mb, origin=(sx * 3.6, WING_LE_Y + 0.8, wing_z0(3.6)), parent=root, smooth_angle=35)

        # aileron
        amb = MB()
        amb.add(surface_loft(trail, [sx * 3.70, sx * 6.88]), M['white'])
        amb.recolor(lambda c, n, m: M['coral'] if abs(c.x) > 6.75 else None)
        hx = sx * (3.70 + 6.88) / 2
        hinge = (hx, WING_LE_Y + 0.775 * WING_CHORD, wing_z0(hx) + naca(0.775, **AF)[0][1] * WING_CHORD * 0.5)
        make_obj('part_aileron_l' if sx > 0 else 'aileron_r', amb, origin=hinge, parent=root, smooth_angle=35)

        # nav light
        lp = V((sx * (WING_TIP + 0.065), WING_LE_Y + 0.30, wing_z0(WING_TIP) + 0.02))
        lmb = MB()
        lmb.add(t_sphere(0.045, 12, 8, (0.7, 1.3, 0.8)), M['navred'] if sx > 0 else M['navgreen'], loc=lp)
        lmb.add(t_box(0.03, 0.16, 0.05, bevel=0.01), M['dark'], loc=lp + V((sx * -0.02, 0.06, 0)))
        make_obj('nav_light_' + side, lmb, origin=lp, parent=root, smooth_angle=60)

        # strut
        smb = MB()
        p0 = V((sx * 0.735, -2.05, 1.99))
        xs_ = sx * 2.95
        p1 = V((xs_, WING_LE_Y + 0.28 * WING_CHORD, wing_lower_z(xs_, 0.28) + 0.01))
        smb.add(t_tube([p0, p1], 0.032, seg=12, ellipse=(2.1, 1.0), up_hint=V((0, 1, 0))), M['white'])
        smb.add(t_box(0.10, 0.16, 0.05, bevel=0.015), M['white'], loc=p1 + V((0, 0, -0.01)))
        smb.add(t_box(0.06, 0.12, 0.08, bevel=0.015), M['dark'], loc=p0)
        make_obj('strut_' + side, smb, origin=p0, parent=root, smooth_angle=50)


def build_tail(M, root):
    # horizontal stabiliser + elevators (one object)
    mb = MB()
    sym = dict(m=0.0, p=0.4, t=0.09)
    fixed = airfoil_loop(0.0, 0.68, n=10, **sym)
    elev = airfoil_loop(0.69, 1.0, n=4, **sym)
    z = 2.86
    for sx in (1, -1):
        def ring(loop, x):
            k = abs(x) / 2.55
            le = 3.05 + 0.30 * k
            ch = 1.30 - 0.45 * k
            return [(x, le + u * ch, z + v * ch) for (u, v) in loop]
        mb.add(t_loft([ring(fixed, 0.0), ring(fixed, sx * 2.55)]), M['white'])
        mb.add(t_loft([ring(elev, sx * 0.12), ring(elev, sx * 2.50)]), M['white'])
        mb.add(t_box(0.03, 0.12, 0.03, bevel=0.008), M['dark'], loc=(sx * 2.0, 4.30, z - 0.04))
    mb.recolor(lambda c, n, m: M['navy'] if abs(c.x) > 2.25 else None)
    make_obj('stab_h', mb, origin=(0, 3.7, z), parent=root, smooth_angle=35)

    # fin + dorsal fillet
    HINGE = 3.96
    slices = [(2.92, 2.70), (3.70, 3.05), (4.32, 3.42)]

    def fin_ring(zs, le):
        c_v = (HINGE - le) / 0.80
        loop = airfoil_loop(0.0, 0.80, n=10, m=0.0, p=0.4, t=0.10)
        return [(v * c_v, le + u * c_v, zs) for (u, v) in loop]
    mb = MB()
    mb.add(t_loft([fin_ring(z_, le) for z_, le in slices]), M['white'])
    mb.add(t_prism([(1.9, 3.21), (3.05, 3.72), (3.15, 3.0), (2.3, 3.06)], 0.05, plane='YZ', bevel=0.01), M['white'],
           matrix=xform())
    mb.recolor(lambda c, n, m: M['navy'] if c.z > 4.02 else (M['coral'] if 3.86 < c.z < 3.96 else None))
    # company name on both sides of the fin
    for sx in (1, -1):
        tb = t_text('CORAL AIR', size=0.15)
        for v in tb.verts:
            u, w = v.co.x, v.co.y
            y = 3.50 + (u if sx > 0 else -u)
            zz = 3.42 + w
            le = 2.70 + (3.42 - 2.70) * (zz - 2.92) / (4.32 - 2.92)
            c_v = (HINGE - le) / 0.80
            xc = min(max((y - le) / c_v, 0.0), 0.8)
            v.co = V((sx * (naca(xc, 0.0, 0.4, 0.10)[0][1] * c_v + 0.004), y, zz))
        mb.add(tb, M['navy'], matrix=xform())
    mb.add(t_sphere(0.035, 10, 6, (1, 1.6, 0.8)), M['navred'], loc=(0, 3.55, 4.33))   # anti-collision beacon
    make_obj('fin', mb, origin=(0, 3.4, 3.6), parent=root, smooth_angle=35)

    # rudder (origin on the hinge line, bottom of hinge)
    mb = MB()
    rs = [(2.70, 4.40, HINGE), (3.30, 4.42, HINGE), (3.90, 4.40, HINGE), (4.32, 4.30, HINGE), (4.46, 4.18, 3.74)]
    rings = []
    for zs, te, le in rs:
        h0 = 0.050 if zs < 4.4 else 0.03
        pts = []
        n = 7
        # rounded nose (forward of the le) + tapering sides
        for k in range(n + 1):
            s = k / n
            y = le + (te - le) * s
            ht = h0 * (1 - s) ** 0.9 + 0.003
            pts.append((ht, y))
        loop = [(-0.0, le - 0.025)] + pts[1:]
        ring = [(0.0, le - 0.03, zs)]
        ring += [(ht, y, zs) for ht, y in pts[1:]]
        ring += [(-ht, y, zs) for ht, y in reversed(pts[1:])]
        rings.append(ring)
    mb.add(t_loft(rings), M['white'])
    mb.recolor(lambda c, n, m: M['navy'] if c.z > 4.02 else (M['coral'] if 3.86 < c.z < 3.96 else None))
    mb.add(t_sphere(0.025, 8, 6), mat('tail_light', '#ffffff', 0, 0.3, emission='#ffffff', strength=4.0),
           loc=(0, 4.43, 3.0))
    make_obj('part_rudder', mb, origin=(0, HINGE, 2.70), parent=root, smooth_angle=40)


FLOAT_X = 1.32
FLOAT_ST = [  # y, keel z, deck z, half width
    (-3.95, 0.55, 0.55, 0.0), (-3.75, 0.36, 0.62, 0.16), (-3.40, 0.18, 0.68, 0.28), (-2.80, 0.06, 0.74, 0.36),
    (-2.00, 0.012, 0.78, 0.40), (-1.00, 0.0, 0.78, 0.40), (0.00, 0.0, 0.78, 0.40), (0.42, 0.0, 0.78, 0.40),
    (0.44, 0.08, 0.78, 0.395), (1.20, 0.12, 0.76, 0.38), (2.20, 0.18, 0.72, 0.32), (3.00, 0.25, 0.66, 0.24),
    (3.50, 0.32, 0.60, 0.17), (3.75, 0.40, 0.56, 0.10),
]


def float_ring(x0, y, kz, dz, hw):
    if hw <= 0:
        return [(x0, y, kz)]
    dr = 0.11 * hw / 0.40
    half = [(hw * 0.55, kz + dr * 0.5), (hw, kz + dr), (hw, (kz + dr + dz) / 2), (hw * 0.97, dz - 0.07),
            (hw * 0.78, dz - 0.012)]
    pts = [(0.0, kz)] + half + [(0.0, dz)] + [(-u, w) for u, w in reversed(half)]
    return [(x0 + u, y, w) for u, w in pts]


def build_floats(M, root):
    for side, sx in (('l', 1), ('r', -1)):
        x0 = sx * FLOAT_X
        mb = MB()
        mb.add(t_loft([float_ring(x0, *s) for s in FLOAT_ST]), M['white'])
        mb.recolor(lambda c, n, m: M['navy'] if c.z < 0.36 else None)
        # chine rub strips, deck hatches, cleats, water rudder
        for y0, y1 in ((-3.3, -0.1), (0.5, 3.3)):
            for s in (1, -1):
                mb.add(t_box(0.012, y1 - y0, 0.02), M['dark'], loc=(x0 + s * 0.40, (y0 + y1) / 2, 0.42))
        for y in (-2.6, -1.0, 1.2, 2.6):
            mb.add(t_cyl(0.10, 0.10, 0.012, seg=14), M['dark'], loc=(x0, y, 0.782))
        for y in (-3.3, 3.2):
            mb.add(t_box(0.10, 0.03, 0.04, bevel=0.01), M['metal'], loc=(x0, y, 0.70 if y < 0 else 0.64))
        mb.add(t_box(0.02, 0.28, 0.34, bevel=0.006), M['dark'], loc=(x0, 3.86, 0.30))
        mb.add(t_rod((x0, 3.70, 0.50), (x0, 3.86, 0.47), 0.015), M['dark'])

        def grime(co, nrm):
            d = abs(co.z - 0.30)
            c = 1.0 - 0.22 * math.exp(-(d / 0.10) ** 2)
            return (c * 0.95, c, c * 0.93)
        make_obj('float_' + side, mb, origin=(x0, 0.0, 0.0), parent=root, smooth_angle=35, vcol=grime)

    # struts, spreader bars, bracing wires
    mb = MB()
    for y in (-2.60, -0.20):
        top_z = 1.80 if y < -1 else 1.86
        for sx in (1, -1):
            mb.add(t_tube([(sx * FLOAT_X, y, 0.78), (sx * 0.62, y, top_z)], 0.034, seg=10, ellipse=(1.9, 1.0),
                          up_hint=V((0, 1, 0))), M['white'])
            mb.add(t_box(0.10, 0.14, 0.04, bevel=0.01), M['dark'], loc=(sx * FLOAT_X, y, 0.795))
        mb.add(t_tube([(FLOAT_X - 0.05, y, 0.83), (-FLOAT_X + 0.05, y, 0.83)], 0.026, seg=10, ellipse=(2.0, 1.0),
                      up_hint=V((0, 1, 0))), M['white'])
        for sx in (1, -1):
            mb.add(t_rod((sx * FLOAT_X, y, 0.80), (-sx * 0.62, y, top_z - 0.02), 0.006, seg=4), M['metal'])
    for sx in (1, -1):
        mb.add(t_tube([(sx * FLOAT_X, -2.60, 0.80), (sx * 0.62, -0.20, 1.84)], 0.024, seg=8, ellipse=(1.8, 1.0),
                      up_hint=V((0, 1, 0))), M['white'])
    make_obj('float_struts', mb, origin=(0, -1.4, 1.2), parent=root, smooth_angle=50)


def build_plane():
    M = _mats()
    root = empty('plane', (0, 0, 0), size=1.0)
    fus, glass, liner = build_fuselage(M, root)
    build_interior(M, root, liner)
    build_cowling(M, root)
    build_engine(M, root)
    build_engine_parts(M, root)
    build_propeller(M, root)
    build_wings(M, root)
    build_tail(M, root)
    build_floats(M, root)
    empty('cockpit_cam', (0.33, -2.40, 3.02), parent=root)
    return root


REQUIRED = ['fuselage', 'wing_l', 'wing_r', 'strut_l', 'strut_r', 'stab_h', 'fin', 'part_rudder',
            'part_aileron_l', 'aileron_r', 'engine', 'part_cowling', 'part_propeller', 'part_fuel_pump',
            'part_magneto', 'part_battery', 'float_l', 'float_r', 'float_struts', 'cockpit_glass', 'interior',
            'nav_light_l', 'nav_light_r', 'exhaust', 'cockpit_cam']
