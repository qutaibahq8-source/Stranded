"""Props: crate, oil drum, jerrycan, workbench, generator, tent. Origins at ground centre, front = -Y."""
import math
import random
from mathutils import Matrix
from sl_core import (MB, V, TAU, mat, make_obj, empty, t_box, t_cyl, t_sphere, t_loft, t_lathe, t_tube, t_rod,
                     t_prism, t_text, xform)


def _h(*a):
    h = 0
    for x in a:
        h = (h * 73856093) ^ (int(math.floor(x)) * 19349663)
    return (h & 0xffff) / 65535.0


def build_crate():
    wood = mat('crate_wood', '#8a6c45', 0.0, 0.85)
    batten = mat('crate_batten', '#6b5233', 0.0, 0.85)
    ink = mat('stencil_ink', '#1c1c1a', 0.0, 0.9)
    sx, sy, sz = 1.0, 0.7, 0.65
    mb = MB()
    mb.add(t_box(sx - 0.04, sy - 0.04, sz - 0.04), wood, loc=(0, 0, sz / 2))
    b = 0.06
    for x in (-1, 1):
        for y in (-1, 1):
            mb.add(t_box(b, b, sz), batten, loc=(x * (sx - b) / 2, y * (sy - b) / 2, sz / 2))
    for z in (b / 2, sz - b / 2):
        for y in (-1, 1):
            mb.add(t_box(sx, b, b), batten, loc=(0, y * (sy - b) / 2, z))
        for x in (-1, 1):
            mb.add(t_box(b, sy, b), batten, loc=(x * (sx - b) / 2, 0, z))
    for y in (-1, 1):
        ang = math.degrees(math.atan2(sz - 2 * b, sx - 2 * b))
        mb.add(t_box(math.hypot(sx - 2 * b, sz - 2 * b) - 0.02, 0.03, 0.08), batten,
               matrix=xform((0, y * (sy / 2 - 0.012), sz / 2), (0, -ang * y, 0)))
    tb = t_text('RT-07', size=0.13)
    mb.add(tb, ink, matrix=Matrix.Translation(V((0.28, -sy / 2 + 0.008, 0.46))) @
           Matrix((V((1, 0, 0)), V((0, 0, 1)), V((0, -1, 0)))).transposed().to_4x4())
    return make_obj('crate', mb, origin=(0, 0, 0), smooth_angle=30,
                    vcol=lambda co, n: tuple([0.78 + 0.22 * _h(co.x * 7 + 3, co.z * 7 + co.y * 5)] * 3))


def build_barrel():
    paint = mat('drum_paint', '#2f4f6f', 0.4, 0.6)
    lid = mat('drum_lid', '#2a4560', 0.45, 0.55)
    prof = [(0.0, 0.0), (0.278, 0.0), (0.285, 0.012), (0.292, 0.03), (0.286, 0.04), (0.286, 0.27), (0.296, 0.29),
            (0.286, 0.31), (0.286, 0.57), (0.296, 0.59), (0.286, 0.61), (0.286, 0.84), (0.292, 0.852), (0.285, 0.87),
            (0.278, 0.88), (0.0, 0.875)]
    mb = MB()
    mb.add(t_lathe(prof, seg=24, axis='Z'), paint)
    mb.recolor(lambda c, n, m: lid if n.z > 0.9 else None)
    mb.add(t_cyl(0.03, 0.03, 0.012, seg=10), lid, loc=(0.17, 0.0, 0.881))
    mb.add(t_cyl(0.02, 0.02, 0.012, seg=8), lid, loc=(-0.18, 0.05, 0.881))

    def rust(co, n):
        k = max(0.0, 1.0 - co.z / 0.18) * 0.6 + max(0.0, (co.z - 0.82) / 0.06) * 0.35
        k += 0.25 * max(0.0, math.sin(math.atan2(co.y, co.x) * 5 + co.z * 4)) * (1.0 - co.z / 0.9)
        k = min(1.0, k)
        return (1.0 - 0.1 * k, 1.0 - 0.45 * k, 1.0 - 0.65 * k)
    return make_obj('barrel', mb, origin=(0, 0, 0), smooth_angle=40, vcol=rust)


def build_jerrycan():
    paint = mat('jerrycan_red', '#a12a1c', 0.25, 0.45)
    metal = mat('jerrycan_metal', '#5a5d60', 0.9, 0.4)
    mb = MB()
    mb.add(t_box(0.165, 0.345, 0.42, bevel=0.02, seg=2), paint, loc=(0, 0, 0.215))
    for sx in (1, -1):
        for a in (40, -40):
            mb.add(t_box(0.008, 0.40, 0.035, bevel=0.004), paint, matrix=xform((sx * 0.084, 0, 0.215), (a, 0, 0)))
        mb.add(t_box(0.008, 0.30, 0.02), paint, loc=(sx * 0.084, 0, 0.415))
    for y in (-0.06, 0.0, 0.06):
        mb.add(t_tube([(0.0, y, 0.425), (0.0, y, 0.475), (0.0, y + 0.0, 0.475)], 0.009, seg=6), paint)
    mb.add(t_box(0.025, 0.16, 0.022, bevel=0.008), paint, loc=(0, 0.0, 0.48))
    mb.add(t_cyl(0.022, 0.022, 0.04, seg=10), metal, matrix=xform((0, -0.15, 0.44), (35, 0, 0)))
    mb.add(t_box(0.05, 0.03, 0.02, bevel=0.005), metal, loc=(0, -0.13, 0.465))
    return make_obj('jerrycan', mb, origin=(0, 0, 0), smooth_angle=35,
                    vcol=lambda co, n: (0.85, 0.82, 0.8) if co.z < 0.06 else (1.0, 1.0, 1.0))


def build_workbench():
    wood = mat('bench_wood', '#6b5034', 0.0, 0.85)
    metal = mat('bench_metal', '#4a4e52', 0.85, 0.45)
    red = mat('bench_red', '#9c2a1e', 0.3, 0.5)
    mb = MB()
    mb.add(t_box(2.0, 0.8, 0.06, bevel=0.008), wood, loc=(0, 0, 0.88))
    for x in (-0.92, 0.92):
        for y in (-0.33, 0.33):
            mb.add(t_box(0.08, 0.08, 0.85), wood, loc=(x, y, 0.425))
    mb.add(t_box(1.9, 0.7, 0.03), wood, loc=(0, 0, 0.25))
    mb.add(t_box(1.9, 0.04, 0.12), wood, loc=(0, 0.36, 0.80))
    # vise
    mb.add(t_box(0.16, 0.12, 0.08, bevel=0.01), metal, loc=(0.82, -0.36, 0.95))
    mb.add(t_box(0.16, 0.04, 0.09, bevel=0.01), metal, loc=(0.82, -0.45, 0.955))
    mb.add(t_rod((0.82, -0.47, 0.95), (0.82, -0.58, 0.95), 0.008, seg=6), metal)
    mb.add(t_rod((0.76, -0.58, 0.95), (0.88, -0.58, 0.95), 0.006, seg=6), metal)
    # tools: wrench, hammer, oil can, toolbox
    mb.add(t_box(0.25, 0.03, 0.008), metal, matrix=xform((-0.2, -0.15, 0.915), (0, 0, 20)))
    mb.add(t_rod((0.15, -0.2, 0.925), (0.43, -0.12, 0.925), 0.012, seg=6), wood)
    mb.add(t_box(0.03, 0.10, 0.03, bevel=0.005), metal, loc=(0.44, -0.12, 0.93))
    mb.add(t_cyl(0.05, 0.05, 0.10, seg=12), red, loc=(-0.65, 0.15, 0.96))
    mb.add(t_rod((-0.65, 0.15, 1.01), (-0.72, 0.15, 1.06), 0.006, seg=5), metal)
    mb.add(t_box(0.45, 0.22, 0.2, bevel=0.015), red, loc=(-0.2, 0.2, 1.01))
    mb.add(t_box(0.2, 0.03, 0.03), metal, loc=(-0.2, 0.2, 1.13))
    return make_obj('workbench', mb, origin=(0, 0, 0), smooth_angle=30,
                    vcol=lambda co, n: tuple([0.8 + 0.2 * _h(co.x * 6 + 2, co.y * 9)] * 3))


def build_generator():
    frame = mat('gen_frame', '#1f2224', 0.8, 0.45)
    body = mat('gen_body', '#5c6064', 0.7, 0.5)
    tank = mat('gen_tank', '#c9a227', 0.2, 0.45)
    black = mat('gen_black', '#141414', 0.1, 0.6)
    mb = MB()
    w, d, h = 0.7, 0.5, 0.52
    for x in (-w / 2, w / 2):
        for y in (-d / 2, d / 2):
            mb.add(t_rod((x, y, 0.02), (x, y, h), 0.015, seg=6), frame)
        mb.add(t_rod((x, -d / 2, 0.02), (x, d / 2, 0.02), 0.015, seg=6), frame)
        mb.add(t_rod((x, -d / 2, h), (x, d / 2, h), 0.015, seg=6), frame)
    for y in (-d / 2, d / 2):
        mb.add(t_rod((-w / 2, y, 0.02), (w / 2, y, 0.02), 0.015, seg=6), frame)
        mb.add(t_rod((-w / 2, y, h), (w / 2, y, h), 0.015, seg=6), frame)
    mb.add(t_box(0.36, 0.34, 0.28, bevel=0.03), body, loc=(-0.08, 0, 0.18))
    mb.add(t_box(0.18, 0.30, 0.24, bevel=0.02), body, loc=(0.2, 0, 0.16))
    mb.add(t_box(0.5, 0.36, 0.14, bevel=0.05, seg=2), tank, loc=(0, 0, 0.42))
    mb.add(t_cyl(0.035, 0.035, 0.03, seg=10), black, loc=(-0.15, 0, 0.505))
    mb.add(t_cyl(0.05, 0.05, 0.28, seg=10), body, matrix=xform((0.05, 0.20, 0.30), (0, 90, 0)))
    mb.add(t_box(0.2, 0.02, 0.12, bevel=0.005), black, loc=(0.18, -0.24, 0.20))
    for x in (0.13, 0.23):
        mb.add(t_cyl(0.018, 0.018, 0.012, seg=8), mat('gen_socket', '#d8d4c8', 0, 0.5),
               matrix=xform((x, -0.252, 0.20), (90, 0, 0)))
    mb.add(t_box(0.06, 0.02, 0.02), black, loc=(-0.25, -0.18, 0.25))
    return make_obj('generator', mb, origin=(0, 0, 0), smooth_angle=35)


def build_tent():
    tarp = mat('tent_tarp', '#4f5a3a', 0.0, 0.85, double=True)
    pole = mat('tent_pole', '#6b5a44', 0.0, 0.85)
    rope = mat('tent_rope', '#b8a77f', 0.0, 0.95)
    ground = mat('tent_groundsheet', '#2c4b6b', 0.0, 0.8, double=True)
    L, W, H = 2.4, 1.8, 1.5
    mb = MB()
    bm = mb.bm
    mi = mb.mi(tarp)
    for sx in (1, -1):
        rows = []
        for k in range(5):
            y = -L / 2 + L * k / 4
            sag = -0.05 * math.sin(math.pi * k / 4)
            top = V((0, y, H + sag * 0.3))
            mid = V((sx * W * 0.26, y, H * 0.52 + sag))
            bot = V((sx * W / 2, y, 0.03))
            rows.append([bm.verts.new(p) for p in (top, mid, bot)])
        for k in range(4):
            for j in range(2):
                f = bm.faces.new([rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]])
                f.material_index = mi
    tri = [bm.verts.new(p) for p in ((W / 2, L / 2, 0.03), (-W / 2, L / 2, 0.03), (0, L / 2, H))]
    bm.faces.new(tri).material_index = mi
    for sx in (1, -1):
        flap = [bm.verts.new(p) for p in ((0, -L / 2, H), (sx * W * 0.5, -L / 2 - 0.15, 0.05),
                                          (sx * W * 0.32, -L / 2 - 0.35, 0.03))]
        bm.faces.new(flap).material_index = mi
    mb.add(t_box(W - 0.1, L - 0.1, 0.01), ground, loc=(0, 0, 0.005))
    for y in (-L / 2 - 0.02, L / 2 + 0.02):
        mb.add(t_rod((0, y, 0), (0, y, H + 0.12), 0.02, seg=6), pole)
    for y in (-L / 2 - 0.02, L / 2 + 0.02):
        s = -1 if y < 0 else 1
        mb.add(t_rod((0, y, H + 0.1), (0, y + s * 0.9, 0.0), 0.005, seg=4), rope)
        mb.add(t_rod((0, y + s * 0.9, 0.0), (0, y + s * 0.9, 0.12), 0.012, seg=4), pole)
    for sx in (1, -1):
        for y in (-L / 2, 0, L / 2):
            mb.add(t_rod((sx * W / 2, y, 0.03), (sx * (W / 2 + 0.25), y, 0.0), 0.004, seg=4), rope)
    return make_obj('tent', mb, origin=(0, 0, 0), smooth_angle=40)
