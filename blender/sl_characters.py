"""Segmented characters for procedural animation: smuggler, boar, crab.

Every joint node's origin sits exactly on its joint; rotations are identity at rest.
Facing Blender -Y (glTF +Z). Left = +X.
"""
import math
import random
from sl_core import (MB, V, TAU, mat, make_obj, empty, t_box, t_cyl, t_sphere, t_loft, t_tube, t_rod,
                     t_ico, xform, ellipse_ring)

# ---------------------------------------------------------------------------
# smuggler
# ---------------------------------------------------------------------------
HIPS = V((0, 0.0, 0.98))
SPINE = V((0, 0.01, 1.10))
CHEST = V((0, 0.01, 1.30))
NECK = V((0, 0.02, 1.53))
HEAD = V((0, 0.015, 1.62))
SH = V((0.195, 0.025, 1.465))
EL = V((0.235, 0.045, 1.17))
WR = V((0.255, 0.0, 0.93))
HIP = V((0.095, 0.0, 0.94))
KN = V((0.105, -0.01, 0.52))
AN = V((0.11, 0.02, 0.095))

SMUGGLER_NODES = ['hips', 'spine', 'chest', 'neck', 'head', 'upper_arm_l', 'forearm_l', 'hand_l',
                  'upper_arm_r', 'forearm_r', 'hand_r', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r',
                  'foot_r', 'hand_r_socket']


def _mx(p, sx):
    return V((p.x * sx, p.y, p.z))


def _rings(spec, axis='Z'):
    """spec: [(z, rx, ry, cy)] -> loft rings around Z."""
    return [ellipse_ring(0, cy, z, rx, ry, n=16, axis='Z') for z, rx, ry, cy in spec]


def build_smuggler():
    M = dict(
        skin=mat('skin', '#9c6b4e', 0.0, 0.55),
        shirt=mat('shirt', '#5b6b4a', 0.0, 0.85),
        pants=mat('pants', '#4d4a3f', 0.0, 0.9),
        vest=mat('vest', '#2f3328', 0.0, 0.8),
        boots=mat('boots', '#2a211b', 0.0, 0.7),
        bandana=mat('bandana', '#9e1f1a', 0.0, 0.8),
        gear=mat('gear', '#1b1c19', 0.1, 0.6),
    )
    root = empty('smuggler', (0, 0, 0), size=0.3)

    # hips / pelvis
    mb = MB()
    mb.add(t_loft(_rings([(0.84, 0.165, 0.105, 0.005), (0.92, 0.172, 0.112, 0.0),
                          (1.00, 0.163, 0.106, 0.0), (1.08, 0.153, 0.099, 0.005)])), M['pants'])
    mb.add(t_loft(_rings([(1.025, 0.170, 0.113, 0.0), (1.075, 0.166, 0.110, 0.004)])), M['gear'])
    mb.add(t_box(0.06, 0.012, 0.045, bevel=0.004), M['gear'], loc=(0, -0.115, 1.05))
    mb.add(t_box(0.07, 0.05, 0.08, bevel=0.01), M['gear'], loc=(-0.16, 0.03, 0.99))     # holster pouch
    hips = make_obj('hips', mb, origin=HIPS, parent=root, smooth_angle=50)

    # spine / abdomen + lower vest with magazine pouches
    mb = MB()
    mb.add(t_loft(_rings([(1.05, 0.150, 0.097, 0.004), (1.18, 0.155, 0.100, 0.004), (1.32, 0.168, 0.108, 0.006)])),
           M['shirt'])
    mb.add(t_loft(_rings([(1.09, 0.166, 0.114, 0.004), (1.30, 0.181, 0.123, 0.006)])), M['vest'])
    for x in (-0.07, 0.0, 0.07):
        mb.add(t_box(0.06, 0.035, 0.105, bevel=0.008), M['gear'], loc=(x, -0.135, 1.205))
        mb.add(t_box(0.064, 0.04, 0.02, bevel=0.005), M['gear'], loc=(x, -0.137, 1.262))
    spine = make_obj('spine', mb, origin=SPINE, parent=hips, smooth_angle=50)

    # chest + upper vest
    mb = MB()
    mb.add(t_loft(_rings([(1.28, 0.168, 0.108, 0.006), (1.40, 0.186, 0.118, 0.008), (1.47, 0.19, 0.11, 0.012),
                          (1.52, 0.15, 0.095, 0.016), (1.555, 0.075, 0.065, 0.02)])), M['shirt'])
    mb.add(t_loft(_rings([(1.28, 0.183, 0.124, 0.006), (1.42, 0.198, 0.133, 0.009), (1.46, 0.185, 0.125, 0.012)])),
           M['vest'])
    for sx in (1, -1):
        mb.add(t_sphere(0.058, 12, 8), M['shirt'], loc=_mx(SH, sx) + V((0, 0, 0.005)))
        mb.add(t_box(0.045, 0.27, 0.02, bevel=0.006), M['vest'], matrix=xform((sx * 0.11, 0.012, 1.49), (0, 0, 0)))
    mb.add(t_box(0.06, 0.035, 0.09, bevel=0.008), M['gear'], loc=(0.085, -0.138, 1.37))         # radio pouch
    mb.add(t_rod((0.10, -0.14, 1.41), (0.10, -0.135, 1.50), 0.005, seg=5), M['gear'])          # antenna
    mb.add(t_box(0.10, 0.04, 0.03, bevel=0.006), M['gear'], loc=(-0.07, -0.14, 1.42))
    chest = make_obj('chest', mb, origin=CHEST, parent=spine, smooth_angle=50)

    # neck
    mb = MB()
    mb.add(t_tube([(0, 0.02, 1.49), (0, 0.022, 1.57), (0, 0.02, 1.645)], [0.056, 0.053, 0.05], seg=12), M['skin'])
    neck = make_obj('neck', mb, origin=NECK, parent=chest, smooth_angle=60)

    # head
    mb = MB()
    skull = [(1.605, 0.050, 0.060, -0.025), (1.63, 0.062, 0.080, -0.012), (1.67, 0.072, 0.095, 0.0),
             (1.72, 0.078, 0.100, 0.005), (1.76, 0.077, 0.098, 0.008), (1.785, 0.066, 0.084, 0.010),
             (1.80, 0.040, 0.052, 0.012)]
    rings = _rings(skull) + [[(0, 0.013, 1.806)]]
    mb.add(t_loft(rings), M['skin'])
    mb.add(t_box(0.022, 0.03, 0.046), M['skin'], matrix=xform((0, -0.098, 1.695), (18, 0, 0)))   # nose
    mb.add(t_box(0.034, 0.012, 0.007), M['gear'], loc=(0, -0.088, 1.655))                       # mouth
    for sx in (1, -1):
        mb.add(t_sphere(0.011, 8, 6), M['gear'], loc=(sx * 0.033, -0.088, 1.722))
        mb.add(t_box(0.036, 0.012, 0.008), M['gear'], matrix=xform((sx * 0.034, -0.093, 1.742), (0, sx * -8, 0)))
        mb.add(t_sphere(1.0, 8, 6, (0.012, 0.025, 0.032)), M['skin'], loc=(sx * 0.078, 0.012, 1.71))
    # stubble jaw shadow
    mb.add(t_loft(_rings([(1.602, 0.052, 0.062, -0.026), (1.635, 0.064, 0.082, -0.013), (1.66, 0.070, 0.090, -0.005)])),
           mat('stubble', '#4a3326', 0.0, 0.9))
    # bandana
    band = [(z, rx * 1.07, ry * 1.07, cy) for z, rx, ry, cy in skull[3:]]
    mb.add(t_loft(_rings([(1.735, 0.081, 0.104, 0.006)] + band) + [[(0, 0.013, 1.812)]]), M['bandana'])
    mb.add(t_sphere(0.022, 8, 6), M['bandana'], loc=(0, 0.11, 1.745))
    for sx in (1, -1):
        mb.add(t_box(0.025, 0.012, 0.08), M['bandana'], matrix=xform((sx * 0.015, 0.118, 1.70), (12, sx * 14, 0)))
    head = make_obj('head', mb, origin=HEAD, parent=neck, smooth_angle=55)

    # arms
    for side, sx in (('l', 1), ('r', -1)):
        sh, el, wr = _mx(SH, sx), _mx(EL, sx), _mx(WR, sx)
        mb = MB()
        s_end = sh.lerp(el, 0.42)
        mb.add(t_tube([sh + V((0, 0, 0.02)), sh.lerp(el, 0.2), s_end], [0.058, 0.055, 0.053], seg=12), M['shirt'])
        mb.add(t_tube([sh.lerp(el, 0.36), sh.lerp(el, 0.7), el], [0.044, 0.041, 0.038], seg=10), M['skin'])
        ua = make_obj('upper_arm_' + side, mb, origin=sh, parent=chest, smooth_angle=55)
        mb = MB()
        mb.add(t_sphere(0.039, 10, 8), M['skin'], loc=el)
        mb.add(t_tube([el, el.lerp(wr, 0.45), wr], [0.039, 0.036, 0.027], seg=10), M['skin'])
        if sx > 0:
            mb.add(t_tube([el.lerp(wr, 0.86), el.lerp(wr, 0.95)], 0.031, seg=10), M['gear'])     # watch
        fa = make_obj('forearm_' + side, mb, origin=el, parent=ua, smooth_angle=55)
        mb = MB()
        mb.add(t_box(0.03, 0.075, 0.085, bevel=0.012, seg=2), M['skin'], loc=wr + V((0, -0.005, -0.05)))
        mb.add(t_box(0.026, 0.07, 0.07, bevel=0.01, seg=2), M['skin'],
               matrix=xform(wr + V((-sx * 0.006, -0.008, -0.122)), (0, sx * 10, 0)))
        mb.add(t_tube([wr + V((-sx * 0.012, -0.035, -0.03)), wr + V((-sx * 0.02, -0.055, -0.07)),
                       wr + V((-sx * 0.022, -0.058, -0.095))], [0.013, 0.012, 0.010], seg=8), M['skin'])
        hand = make_obj('hand_' + side, mb, origin=wr, parent=fa, smooth_angle=55)
        if sx < 0:
            empty('hand_r_socket', wr + V((0.0, -0.02, -0.08)), parent=hand, size=0.05)

    # legs
    for side, sx in (('l', 1), ('r', -1)):
        hp, kn, an = _mx(HIP, sx), _mx(KN, sx), _mx(AN, sx)
        mb = MB()
        mb.add(t_tube([hp + V((0, 0, 0.04)), hp.lerp(kn, 0.5), kn], [0.090, 0.076, 0.061], seg=12), M['pants'])
        mb.add(t_box(0.03, 0.12, 0.15, bevel=0.01), M['pants'], loc=hp.lerp(kn, 0.55) + V((sx * 0.075, 0, 0)))
        mb.add(t_box(0.034, 0.124, 0.03, bevel=0.008), M['pants'], loc=hp.lerp(kn, 0.55) + V((sx * 0.077, 0, 0.075)))
        th = make_obj('thigh_' + side, mb, origin=hp, parent=hips, smooth_angle=55)
        mb = MB()
        mb.add(t_sphere(0.059, 12, 8), M['pants'], loc=kn)
        mb.add(t_tube([kn, kn.lerp(an, 0.45), V((an.x, an.y - 0.005, 0.31))], [0.059, 0.055, 0.053], seg=12), M['pants'])
        mb.add(t_tube([V((an.x, an.y, 0.34)), V((an.x, an.y, 0.20)), V((an.x, an.y, 0.085))], [0.056, 0.052, 0.05],
                      seg=12), M['boots'])
        sh_ = make_obj('shin_' + side, mb, origin=kn, parent=th, smooth_angle=55)
        mb = MB()
        boot = [(0.068, 0.040, 0.045, 0.055), (0.03, 0.048, 0.058, 0.06), (-0.04, 0.050, 0.055, 0.055),
                (-0.11, 0.050, 0.042, 0.046), (-0.16, 0.043, 0.033, 0.036), (-0.182, 0.026, 0.02, 0.03)]
        mb.add(t_loft([ellipse_ring(an.x, an.y + y, cz, rx, rz, n=14, axis='Y') for y, rx, rz, cz in boot]),
               M['boots'])
        mb.add(t_box(0.104, 0.26, 0.022, bevel=0.008), M['gear'], loc=(an.x, an.y - 0.055, 0.011))
        make_obj('foot_' + side, mb, origin=an, parent=sh_, smooth_angle=55)
    return root


# ---------------------------------------------------------------------------
# boar
# ---------------------------------------------------------------------------
BOAR_NODES = ['body', 'head', 'leg_fl', 'leg_fr', 'leg_bl', 'leg_br']


def build_boar():
    M = dict(fur=mat('fur', '#3a2f27', 0.0, 0.95), snout=mat('snout', '#5c3f39', 0.0, 0.6),
             tusk=mat('tusk', '#e6dcc4', 0.0, 0.4), hoof=mat('hoof', '#1b1917', 0.0, 0.7),
             eye=mat('eye', '#080808', 0.0, 0.15), mane=mat('mane', '#211a15', 0.0, 1.0))
    root = empty('boar', (0, 0, 0), size=0.3)
    body_c = V((0, 0.0, 0.50))
    mb = MB()
    spec = [(0.56, 0.06, 0.08, 0.52), (0.50, 0.15, 0.20, 0.50), (0.35, 0.20, 0.25, 0.50), (0.10, 0.22, 0.27, 0.50),
            (-0.15, 0.22, 0.29, 0.52), (-0.35, 0.20, 0.28, 0.53), (-0.48, 0.16, 0.22, 0.54)]
    rings = [ellipse_ring(0, y, cz, rx, rz, n=14, axis='Y', power=2.2) for y, rx, rz, cz in spec]
    mb.add(t_loft(rings), M['fur'])
    # bristly dorsal mane
    for i in range(9):
        y = -0.42 + i * 0.1
        h = 0.06 + 0.04 * math.sin(i / 8 * math.pi)
        mb.add(t_box(0.04, 0.09, h * 2, bevel=0.01), M['mane'], loc=(0, y, 0.50 + 0.27 + h * 0.4 - abs(y + 0.15) * 0.08))
    mb.add(t_tube([(0, 0.56, 0.55), (0, 0.62, 0.50), (0.02, 0.64, 0.42)], [0.018, 0.012, 0.006], seg=6), M['fur'])

    def shade(co, n):
        c = 0.75 + 0.25 * max(0.0, min(1.0, (co.z - 0.30) / 0.45))
        return (c, c, c)
    body = make_obj('body', mb, origin=body_c, parent=root, smooth_angle=60, vcol=shade)

    # head (origin at the neck joint)
    neck = V((0, -0.47, 0.56))
    mb = MB()
    hspec = [(-0.44, 0.15, 0.19, 0.56), (-0.56, 0.13, 0.16, 0.53), (-0.68, 0.10, 0.12, 0.49), (-0.78, 0.075, 0.085, 0.45),
             (-0.85, 0.06, 0.065, 0.43)]
    mb.add(t_loft([ellipse_ring(0, y, cz, rx, rz, n=12, axis='Y') for y, rx, rz, cz in hspec]), M['fur'])
    mb.add(t_cyl(0.058, 0.058, 0.02, seg=12), M['snout'], matrix=xform((0, -0.858, 0.43), (90, 0, 0)))
    for sx in (1, -1):
        mb.add(t_sphere(0.008, 6, 4), M['eye'], loc=V((0, -0.858, 0.43)) + V((sx * 0.02, -0.011, 0.0)))
        mb.add(t_tube([(sx * 0.055, -0.76, 0.43), (sx * 0.08, -0.80, 0.47), (sx * 0.07, -0.79, 0.51)],
                      [0.014, 0.010, 0.002], seg=6), M['tusk'])
        mb.add(t_sphere(0.012, 8, 6), M['eye'], loc=(sx * 0.085, -0.62, 0.60))
        mb.add(t_box(0.06, 0.02, 0.09, bevel=0.008), M['fur'], matrix=xform((sx * 0.09, -0.50, 0.72), (15, sx * 25, sx * -20)))
    make_obj('head', mb, origin=neck, parent=body, smooth_angle=60)

    for name, x, y, z in (('leg_fl', 0.12, -0.32, 0.42), ('leg_fr', -0.12, -0.32, 0.42),
                          ('leg_bl', 0.12, 0.40, 0.44), ('leg_br', -0.12, 0.40, 0.44)):
        j = V((x, y, z))
        mb = MB()
        back = y > 0
        pts = [j + V((0, 0, 0.06)), V((x, y + (0.04 if back else -0.02), 0.22)), V((x, y + (-0.02 if back else 0.01), 0.06))]
        mb.add(t_tube(pts, [0.075 if back else 0.065, 0.035, 0.028], seg=8), M['fur'])
        mb.add(t_box(0.045, 0.06, 0.06, bevel=0.01), M['hoof'], loc=(x, pts[-1].y - 0.01, 0.03))
        make_obj(name, mb, origin=j, parent=body, smooth_angle=60)
    return root


# ---------------------------------------------------------------------------
# coconut crab
# ---------------------------------------------------------------------------
def build_crab():
    M = dict(shell=mat('crab_shell', '#b2482a', 0.0, 0.45), under=mat('crab_under', '#d9a274', 0.0, 0.6),
             tip=mat('crab_tip', '#2b1a14', 0.0, 0.4), eye=mat('crab_eye', '#0a0a0a', 0.0, 0.2))
    root = empty('crab', (0, 0, 0), size=0.1)
    c = V((0, 0, 0.10))
    mb = MB()
    mb.add(t_sphere(1.0, 16, 10, (0.085, 0.07, 0.045)), M['shell'], loc=c)
    mb.add(t_sphere(1.0, 12, 8, (0.06, 0.08, 0.04)), M['under'], loc=c + V((0, 0.09, -0.015)))
    for sx in (1, -1):
        mb.add(t_rod(c + V((sx * 0.02, -0.06, 0.02)), c + V((sx * 0.03, -0.085, 0.05)), 0.005, seg=5), M['shell'])
        mb.add(t_sphere(0.009, 6, 4), M['eye'], loc=c + V((sx * 0.03, -0.087, 0.053)))
        mb.add(t_rod(c + V((sx * 0.01, -0.07, 0.0)), c + V((sx * 0.06, -0.20, 0.03)), 0.002, seg=3), M['tip'])
    body = make_obj('body', mb, origin=c, parent=root, smooth_angle=60)
    for i in range(4):
        for side, sx in (('l', 1), ('r', -1)):
            y = -0.035 + i * 0.03
            j = c + V((sx * 0.07, y, -0.005))
            out = V((sx * (0.16 + 0.02 * i), y + (i - 1.5) * 0.06, 0.11))
            pts = [j, out, V((out.x + sx * 0.05, out.y + (i - 1.5) * 0.02, 0.0))]
            mb = MB()
            mb.add(t_tube(pts, [0.012, 0.009, 0.004], seg=6), M['shell'])
            make_obj(f'leg_{side}{i + 1}', mb, origin=j, parent=body, smooth_angle=60)
    for side, sx in (('l', 1), ('r', -1)):
        big = 1.25 if sx > 0 else 1.0
        j = c + V((sx * 0.05, -0.06, -0.01))
        mb = MB()
        el = j + V((sx * 0.07, -0.06, 0.02))
        mb.add(t_tube([j, el], [0.014 * big, 0.012 * big], seg=8), M['shell'])
        cl = el + V((sx * 0.01, -0.06 * big, 0.0))
        mb.add(t_sphere(1.0, 10, 6, (0.03 * big, 0.045 * big, 0.022 * big)), M['shell'], loc=el.lerp(cl, 0.5))
        mb.add(t_tube([cl, cl + V((sx * 0.005, -0.045 * big, 0.008))], [0.011 * big, 0.002], seg=6), M['tip'])
        mb.add(t_tube([cl + V((0, 0.0, -0.01)), cl + V((-sx * 0.01, -0.035 * big, -0.012))], [0.008 * big, 0.002], seg=6),
               M['tip'])
        make_obj('claw_' + side, mb, origin=j, parent=body, smooth_angle=60)
    return root
