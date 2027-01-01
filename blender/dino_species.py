"""The animals: anatomy, skeletons and skin of each species. Run: python blender/dino_species.py <name ...|all> [size]
Every shape here was modelled for STRANDED from published skeletal proportions of the real animals."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: F401
import numpy as np
from dino_core import build, sweep, ellipsoid, mirror, cat, horn, norm, sstep, noise, fbm, seg_dist, euler

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web', 'assets', 'dino')


def hexl(h):
    c = np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)]) / 255; return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mix(a, b, t): t = np.asarray(t)[..., None] if np.ndim(t) else t; return a + (b - a) * t
def both(part): return [part, mirror(part)]
def pt(p, sx): return np.array(p, float) * [sx, 1, 1]


def torus(c, R, r, look, squash=1.0, n=22, m=8):
    z = norm(np.asarray(look, float)); x = norm(np.cross([0, 1, 0], z)); y = np.cross(z, x); V, F = [], []
    for i in range(n):
        a = i / n * 2 * np.pi
        for k in range(m): b = k / m * 2 * np.pi; q = R + r * np.cos(b); V.append(np.asarray(c) + x * np.cos(a) * q + y * np.sin(a) * q * squash + z * r * np.sin(b))
    for i in range(n):
        for k in range(m): j, l = (i + 1) % n, (k + 1) % m; F += [(i * m + k, j * m + k, j * m + l), (i * m + k, j * m + l, i * m + l)]
    return np.array(V), np.array(F)


class Body:
    """collects parts, bones and hard bits; anything off the midline is mirrored"""
    def __init__(s): s.parts, s.jaw, s.bones, s.hard, s.eyes, s.relief, s.back = [], [], [], [], [], [], None
    def tube(s, rings, two=True, to=None, **k):
        if not s.parts and s.back is None: s.back = rings
        p = sweep(rings, **k); (s.parts if to is None else to).extend(both(p) if two else [p])
    def lump(s, c, r, rot=None, two=True, to=None): p = ellipsoid(c, r, rot); (s.parts if to is None else to).extend(both(p) if two else [p])
    def bone(s, name, a, b, r, parent, two=False, **k):
        if not two: s.bones.append(dict(name=name, a=a, b=b, r=r, parent=parent, **k)); return
        for sx, t in ((1, '_l'), (-1, '_r')):
            par = parent + t if any(q['name'] == parent + t for q in s.bones) else parent
            s.bones.append(dict(name=name + t, a=pt(a, sx), b=pt(b, sx), r=r, parent=par, side=sx, **k))
    def spike(s, pts, r0, r1, bone, col, two=True, **k):
        p = horn(pts, r0, r1, **k)
        if two: s.hard += [(p, bone + '_l' if any(q['name'] == bone + '_l' for q in s.bones) else bone, col), (mirror(p), bone + '_r' if any(q['name'] == bone + '_r' for q in s.bones) else bone, col)]
        else: s.hard.append((p, bone, col))
    def eye(s, c, r, look, lid=0.32, bone='head'):
        for sx in (1, -1): s.eyes.append((pt(c, sx), r, pt(look, sx), bone))
        L = norm(np.asarray(look, float)); s.parts += both(torus(np.asarray(c) + L * r * 0.35, r * 0.98, r * lid, look, 0.86))
    def quill(s, p, d, n, w, bone, lift, q1, q2, m=.5, sub=1, a=.35, b=.75):
        p, d = np.asarray(p, float), norm(np.asarray(d, float)); col = lambda V: mix(q1, q2, sstep(a, b, np.linalg.norm(V - p, axis=1) / n) * (.55 + .45 * m)) * (.8 + .4 * m)
        s.hard.append((sweep([[*p, w * .3, w * .16, w * .16], [*(p + d * n * .4 + [0, lift * n * .3, 0]), w, w * .1, w * .1], [*(p + d * n * .8 + [0, lift * n * .32, 0]), w * .72, w * .07, w * .07], [*(p + d * n), w * .1, w * .04, w * .04]], 4, sub, cap=False), bone, col))
    def spec(s, name, length, voxel, tris, paint, eye_col, relax=10, jaw_tris=1200, **k):
        skins = [dict(parts=s.parts, voxel=voxel, tris=tris, relax=relax)]
        if s.jaw: skins.append(dict(parts=s.jaw, voxel=voxel * 0.8, tris=jaw_tris, relax=6, bone='jaw'))
        return dict(name=name, length=length, skins=skins, bones=s.bones, hard=s.hard, eyes=s.eyes, relief=s.relief, paint=paint, eye_col=eye_col, **k)


CLAW = lambda tip, base, a, b: (lambda V: mix(hexl(base), hexl(tip), sstep(0, 1, seg_dist(V, a, b)[1])))


def lips(B, up, lo, ru, rl):
    """A fold of skin along both jaws that hides the roots of the teeth; up and lo run from the corner of the mouth to the tip."""
    ring = lambda K, r: np.array([[*p, r, r * 1.15, r] for p in np.vstack([K, K[-2::-1] * [-1, 1, 1]])]); B.tube(ring(up, ru), False, nu=10, sub=5, ref=(0, 1.0, 0)); B.tube(ring(lo, rl), False, B.jaw, nu=10, sub=5, ref=(0, 1.0, 0))


def teeth(B, K, n, sizes, rng, bone, col, s=1.0, sgn=-1, nu=8):
    """Teeth along a lip, right round the front of the jaw. sizes: [share of the way from the tip, length] pairs; s: size of the animal (1 = rex)."""
    K = K[::-1]; d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(K, axis=0), axis=1))]; sizes = np.array(sizes)
    for q in np.linspace(.02, .93, n):
        p = np.array([np.interp(q * d[-1], d, K[:, k]) for k in range(3)]); big = np.interp(q, sizes[:, 0], sizes[:, 1]) * (.79 + .35 * rng.random()); c = p * [.93, 1, 1] + np.array([0, -sgn * .03, -.012 * (q < .2)]) * s
        B.spike([c, c + [.006 * s, sgn * (.03 * s + big * .5), .010 * s], c + [-.006 * s, sgn * (.03 * s + big), (-.018 if sgn < 0 else -.010) * s]], (.018 if sgn < 0 else .016) * s + .063 * big, .002 * s, bone, col, nu=nu, sub=4 if sgn < 0 else 3, flat=.72)


def nostril(c, col, h, at, ry, rz, deep, tilt=0.0):
    P = c['P']; d = np.hypot((P[:, 1] - at[1] - tilt * (P[:, 2] - at[2])) / ry, (P[:, 2] - at[2]) / rz); on = sstep(.35, .55, np.abs(P[:, 0]) / at[0]) * (1 - c['jaw'])
    k = np.exp(-d ** 4) * on; return mix(col, hexl('0d0807'), np.clip(k * 1.3, 0, 1)), h - k * deep + np.exp(-((d - 1.4) / .35) ** 2) * on * deep * .45


def scutes(B, rings, z0, z1, n, size, bones, col, seed=5, sink=.02):
    """A row of horny scales down the middle of the back. bones: [(z from which it applies, name)], front last."""
    R = np.array(rings)[:, :6]; o = np.argsort(R[:, 2]); R = R[o]; rng = np.random.default_rng(seed); top = lambda z: np.array([0, np.interp(z, R[:, 2], R[:, 1]) + np.interp(z, R[:, 2], R[:, 4]), z])
    for i in range(n):
        z = z0 + (z1 - z0) * (i + .5) / n; p, t = top(z), norm(top(z + .05) - top(z - .05)); u = np.array([0, t[2], -t[1]]); k = size((z - z0) / (z1 - z0)) * (.82 + .36 * rng.random()); b = [nm for zz, nm in bones if z >= zz][-1]; p = p - u * sink
        B.spike([p, p + u * k * .6 - t * k * .10, p + u * k - t * k * .42], k * .46, k * .05, b, col, two=False, nu=7, sub=3, flat=.34)


def leg(B, H, K, A, G, size, toes, toe_len, claw, hip='hips', names=('thigh', 'shin', 'foot', 'toes'), claw_col=('15110d', '4a3c2e'), spread=0.42, pad=1.0, sickle=False, blunt=False):
    """digitigrade hind limb: hip, knee, ankle, ball of the foot. size = (thigh, shin, foot) (half width, front, back)"""
    H, K, A, G = [np.asarray(v, float) for v in (H, K, A, G)]; t, h, f = [np.asarray(v, float) for v in size]; L = lambda a, b, u: a + (b - a) * u
    B.tube([[*L(H, K, -0.28), *(t * [0.55, 0.62, 0.7])], [*L(H, K, 0.05), *(t * [0.95, 1, 1])], [*L(H, K, 0.4), *(t * [1, 0.95, 0.9])], [*L(H, K, 0.75), *(t * [0.78, 0.7, 0.58])], [*K, *(h * [1.12, 1.05, 0.9])], [*L(K, A, 0.12), *(h * [1.08, 0.95, 1.0])], [*L(K, A, 0.3), *(h * [1, 0.85, 1.12])], [*L(K, A, 0.55), *(h * [0.74, 0.62, 0.84])], [*L(K, A, 0.8), *(f * [0.98, 0.95, 1.15])], [*A, *(f * [1.18, 1.1, 1.3])], [*L(A, G, 0.22), *(f * [0.95, 0.92, 1.0])], [*L(A, G, 0.6), *f], [*L(A, G, 0.88), *(f * [1.25, 1.1, 1.1])], [*(G + [0, -G[1] * 0.45, 0]), *(f * [1.2, 1.0, 0.8])]], nu=26)
    y0 = G[1]; w = f[0]
    for i in range(toes):
        u = (i - (toes - 1) / 2) / max((toes - 1) / 2, 1); a = u * spread; d = np.array([np.sin(a), 0, np.cos(a)]); n = toe_len * (1 - 0.16 * abs(u)); r = w * 0.62 * pad; up = sickle and i == 0
        P = lambda q, y: G * [1, 0, 1] + d * n * q + [u * w * 0.42, y, 0]
        if up: ring = [[*P(-0.1, y0 * 0.8), r, r, r], [*P(0.2, y0 * 1.2), r * 0.9, r * 0.9, r * 0.8], [*P(0.38, y0 * 1.75), r * 0.8, r * 0.85, r * 0.7], [*P(0.5, y0 * 1.85), r * 0.6, r * 0.6, r * 0.55]]
        else: ring = [[*P(-0.15, y0 * 0.75), r, r * 0.95, r], [*P(0.18, r * 0.98), r * 1.02, r, r * 0.95], [*P(0.36, r * 0.82), r * 0.84, r * 0.8, r * 0.8], [*P(0.52, r * 0.86), r * 0.96, r * 0.86, r * 0.84], [*P(0.7, r * 0.74), r * 0.78, r * 0.72, r * 0.72], [*P(0.86, r * 0.72), r * 0.8, r * 0.7, r * 0.7], [*P(0.97, r * 0.6), r * 0.5, r * 0.5, r * 0.5]]
        B.tube(ring, nu=14, sub=4)
        c = claw * (1.9 if up else 1)
        if up: pts = [P(0.44, y0 * 1.9), P(0.44, y0 * 1.9) + d * c * 0.34 + [0, c * 0.2, 0], P(0.44, y0 * 1.9) + d * c * 0.72 + [0, c * 0.08, 0], P(0.44, y0 * 1.9) + d * c * 0.86 + [0, -c * 0.36, 0]]
        elif blunt: pts = [P(0.9, r * 0.8), P(0.9, r * 0.72) + d * c * 0.5, P(0.9, r * 0.35) + d * c]
        else: pts = [P(0.92, r * 0.8), P(0.92, r * 1.0) + d * c * 0.4, P(0.92, r * 0.62) + d * c * 0.78, P(0.92, r * 0.02) + d * c]
        B._claws = getattr(B, '_claws', []) + [(pts, r * (0.5 if not blunt else 0.78), names[3], CLAW(claw_col[0], claw_col[1], pts[0], pts[-1]), 1.0 if not blunt else 1.15)]
    B._legs = getattr(B, '_legs', []) + [(names, H, K, A, G, np.array([G[0], 0.02, G[2] + toe_len]), t, h, f, hip)]


def leg_bones(B):
    for names, H, K, A, G, T, t, h, f, hip in B._legs:
        B.bone(names[0], H, K, [max(t) * 1.0, max(h) * 0.95], hip, True); B.bone(names[1], K, A, [max(h) * 1.0, max(f) * 1.1], names[0], True)
        B.bone(names[2], A, G, max(f) * 1.35, names[1], True); B.bone(names[3], G, T, max(f) * 1.5, names[2], True, only=(lambda V, y=G[1]: sstep(y * 2.4, y * 1.1, V[:, 1])))
    for pts, r, bone, col, flat in B._claws: B.spike(pts, r, r * 0.08, bone, col, flat=flat, power=0.8, nu=8, sub=4)


# ------------------------------------------------------------------ skin
def reptile(c, size, amp=0.13, wrinkle=1.0, folds=None, seed=1):
    """scale relief, folds and the shading that goes with them: returns height (m), groove 0..1, per-scale random, wrinkle"""
    P = c['P']; d1, d2, lab, n = cells(P, size, seed); s = size(P); e = (d2 - d1) / s; g = sstep(0.0, 0.3, e); rnd = np.random.default_rng(seed + 9).random((n, 3))[lab]; dome = 1 - np.clip(d1 / (s * 0.62), 0, 1) ** 2
    h = (g * (0.55 + 0.45 * dome)) * s * amp * (0.75 + 0.5 * rnd[:, 0]); S = float(np.median(s))
    f1 = np.abs(fbm(P * [1, 0.45, 1], 0.5 / (S * 6), 3.1, 3) - 0.5) * 2; w = 1 - sstep(0.0, 0.16, f1); k = wrinkle if folds is None else wrinkle * (0.25 + folds); h = h - w * S * 0.3 * k; return h, g, rnd, w * np.clip(k, 0, 1)


from dino_core import cells, feathers  # noqa: E402


def finish(c, col, h, g, rnd, w, rough=0.72, mouth=None, mcol='6e302c'):
    P, ao = c['P'], c['ao']; col = col * (0.86 + 0.28 * rnd[:, 1:2]) * (0.62 + 0.38 * g[:, None]) * (1 - 0.3 * w[:, None]) * (0.5 + 0.5 * ao[:, None]); dirt = fbm(P, 3.1, 9.0); col = mix(col, col * [1.12, 1.0, 0.84], dirt)
    r = rough - 0.14 * g * (0.5 + 0.5 * rnd[:, 2]) + 0.1 * w
    if mouth is not None:
        m = np.clip(mouth, 0, 1); wet = hexl(mcol) * (0.55 + 0.6 * fbm(P, 60, 1)[:, None]) * (0.35 + 0.65 * ao[:, None]); col = mix(col, wet, m); r = r * (1 - m) + 0.3 * m; h = h * (1 - m) + m * (fbm(P, 90, 4) - 0.5) * 0.003
    return col, h, r


# ------------------------------------------------------------------ Utahraptor: long tail held stiff, sickle claw, quill crest
def raptor():
    B = Body()
    B.tube([[0, 1.24, -2.75, .010, .012, .012], [0, 1.18, -2.3, .024, .032, .030], [0, 1.15, -1.8, .042, .058, .052], [0, 1.17, -1.3, .07, .095, .085], [0, 1.21, -.85, .108, .135, .13], [0, 1.27, -.45, .15, .165, .19], [0, 1.31, -.05, .175, .19, .22], [0, 1.31, .3, .185, .195, .25], [0, 1.31, .6, .178, .185, .27], [0, 1.36, .85, .135, .16, .22], [0, 1.49, 1.03, .092, .115, .14], [0, 1.67, 1.11, .076, .092, .105], [0, 1.82, 1.17, .072, .082, .088], [0, 1.905, 1.25, .07, .07, .06]], False, nu=36, sub=7)
    B.tube([[0, 1.90, 1.17, .066, .07, .065], [0, 1.918, 1.25, .094, .094, .060], [0, 1.915, 1.335, .090, .098, .050], [0, 1.898, 1.42, .067, .086, .040], [0, 1.880, 1.51, .055, .073, .032, .85], [0, 1.868, 1.59, .047, .058, .028, .85], [0, 1.862, 1.642, .032, .038, .022]], False, nu=30)
    B.tube([[0, 1.868, 1.19, .066, .02, .045], [0, 1.852, 1.30, .070, .012, .042], [0, 1.842, 1.42, .053, .010, .034], [0, 1.836, 1.54, .042, .010, .029], [0, 1.835, 1.60, .036, .010, .026], [0, 1.838, 1.638, .020, .008, .014]], False, B.jaw, nu=24)
    B.lump([.064, 1.985, 1.345], [.022, .019, .066], [.16, -.18, 0]); B.lump([.032, 1.958, 1.45], [.013, .012, .085], [.2, -.06, 0]); B.lump([.062, 1.885, 1.23], [.035, .05, .06]); B.lump([.026, 1.905, 1.61], [.012, .011, .018])
    up = np.array([[.083, 1.876, 1.30], [.076, 1.871, 1.345], [.060, 1.861, 1.42], [.050, 1.850, 1.51], [.041, 1.842, 1.59], [.026, 1.840, 1.640], [0, 1.840, 1.654]]); lo = np.array([[.068, 1.858, 1.30], [.060, 1.852, 1.36], [.050, 1.845, 1.42], [.040, 1.840, 1.54], [.033, 1.839, 1.60], [.018, 1.841, 1.634], [0, 1.841, 1.643]]); lips(B, up, lo, .0095, .0080)
    for i in range(9): B.lump([(-1) ** i * .006, 1.985 - (1.0 if i > 1 else .2) * .0 - max(0, i - 1) * .0105, 1.36 + i * .030], [.011, .0075, .013], two=False)
    B.lump([.066, 1.905, 1.42], [.014, .020, .050], [.1, .2, 0]); B.eye([.0745, 1.944, 1.345], .0245, [.92, .12, .36])
    leg(B, [.15, 1.26, .0], [.215, .87, .25], [.195, .43, -.13], [.19, .085, .035], ((.125, .20, .22), (.066, .082, .105), (.036, .036, .042)), 3, .235, .062, sickle=True)
    # arms, three clawed fingers
    S, E, Wr = np.array([.155, 1.2, .70]), np.array([.235, 1.0, .52]), np.array([.205, .955, .80])
    B.tube([[.10, 1.26, .72, .05, .09, .09], [*S, .055, .075, .075], [.2, 1.1, .6, .044, .054, .052], [*E, .036, .042, .042], [.225, .975, .62, .036, .038, .042], [*Wr, .024, .024, .026], [.2, .935, .86, .03, .022, .024]], nu=18, sub=5)
    fingers = []
    for i, (dx, n) in enumerate([(-.03, .10), (0, .15), (.03, .13)]):
        a = np.array([.2 + dx * .7, .935, .86]); b = a + [dx * .7, -.03, n * .55]; q = a + [dx * 1.0, -.075, n]; B.tube([[*a, .013, .013, .013], [*b, .0125, .0125, .0125], [*q, .010, .010, .010]], nu=10, sub=4); fingers.append(q)
    B.bone('hips', [0, 1.3, -.02], [0, 1.31, .2], .27, None); B.bone('chest', [0, 1.31, .3], [0, 1.32, .72], .28, 'hips'); B.bone('neck1', [0, 1.36, .86], [0, 1.62, 1.08], .15, 'chest'); B.bone('neck2', [0, 1.62, 1.09], [0, 1.86, 1.2], .11, 'neck1'); B.bone('head', [0, 1.9, 1.2], [0, 1.87, 1.62], .10, 'neck2', gain=1.6); B.bone('jaw', [0, 1.868, 1.205], [0, 1.84, 1.6], .02, 'head', gain=0)
    tl = [[0, 1.27, -.4], [0, 1.2, -.9], [0, 1.16, -1.4], [0, 1.155, -1.9], [0, 1.18, -2.35], [0, 1.24, -2.75]]
    for i in range(5): B.bone(f'tail{i + 1}', tl[i], tl[i + 1], [.2 - i * .032, .16 - i * .03], f'tail{i}' if i else 'hips')
    leg_bones(B); B.bone('arm', S, E, .075, 'chest', True, only=lambda V: sstep(1.32, 1.18, V[:, 1])); B.bone('fore', E, Wr, .05, 'arm', True, only=lambda V: sstep(1.12, 1.02, V[:, 1])); B.bone('hand', Wr, [.2, .9, 1.0], .05, 'fore', True, only=lambda V: sstep(1.05, .97, V[:, 1]))
    for q in fingers: B.spike([q, q + [0, .004, .028], q + [0, -.018, .052], q + [0, -.05, .06]], .011, .001, 'hand', CLAW('120e0b', '4a3c2e', q, q + [0, -.05, .06]), nu=7, sub=4)
    ivory = lambda V: mix(hexl('b9a680'), hexl('e9dfc6'), fbm(V, 40))
    tr = np.random.default_rng(3); teeth(B, up, 17, [[0, .012], [.12, .017], [.3, .028], [.5, .030], [.8, .019], [1, .010]], tr, 'head', ivory, .15, nu=6); teeth(B, lo, 15, [[0, .010], [.15, .018], [.4, .021], [.8, .014], [1, .008]], tr, 'jaw', ivory, .15, sgn=1, nu=6)
    # quills: nape crest, forearms and tail fan
    r = np.random.default_rng(4); q1, q2 = hexl('1d1613'), hexl('a8481f')
    nape = np.array([[0, 2.0, 1.28], [0, 1.965, 1.17], [0, 1.885, 1.09], [0, 1.775, 1.02], [0, 1.66, .97], [0, 1.565, .88], [0, 1.53, .74], [0, 1.515, .5]])
    for i in range(120):
        u = r.random() ** .8 * 6.98; k = int(u); p = nape[k] + (nape[k + 1] - nape[k]) * (u - k); x = r.normal() * .022 * (1 + u * .15); B.quill(p + [x, -.012 - abs(x) * .45, 0], [x * 7, .30 - .05 * k + r.normal() * .12, -1], (.12 + .06 * np.sin(u / 7 * np.pi)) * (.75 + .5 * r.random()), .013 + .006 * r.random(), 'head' if k < 1 else 'neck2' if k < 3 else 'neck1' if k < 5 else 'chest', .25, q1, q2, r.random())
    for sx, t in ((1, '_l'), (-1, '_r')):
        for i in range(20): u = i / 19; p = E + (Wr - E) * u; B.quill(pt(p + [.02 + .01 * (i % 2), .008 * (i % 3), -.01], sx), [sx * (.5 + .1 * r.random()), -.1 - .3 * u + .08 * r.random(), -1 + .1 * u], (.17 + .06 * np.sin(u * 3)) * (.85 + .3 * r.random()), .02, 'fore' + t, .1, q1, q2, r.random())
    for i in range(34):
        s = 1 if i % 2 else -1; u = i / 33; p = np.array([s * .012, 1.185 + .05 * u, -2.25 - .47 * u]); B.quill(p, [s * (.6 - .4 * u), .06 + .05 * r.random(), -1], .26 * (.85 + .3 * r.random()), .026, 'tail5', .05, q1, q2, r.random())
    B.relief = [([.17, 1.42, .1], [.19, 1.0, .26], .07, .012), ([.10, 1.5, .62], [.12, 1.42, .2], .06, .010), ([.12, 1.40, -.1], [.07, 1.24, -.9], .05, .008), ([.17, 1.12, .55], [.17, 1.12, .2], .035, -.006), ([.06, 1.74, 1.2], [.09, 1.48, .98], .03, .008)] + [([.186, 1.40, z], [.15, 1.12, z + .1], .018, .004) for z in (.18, .27, .36, .45, .54)]
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; head = c['W']('head') + c['jaw']; limb = c['W']('shin_l', 'shin_r', 'foot_l', 'foot_r', 'toes_l', 'toes_r', 'hand_l', 'hand_r')
        size = lambda Q: .0125 - .0055 * sstep(1.02, 1.3, Q[:, 2]) * sstep(1.6, 1.8, Q[:, 1]) + .006 * sstep(.35, .05, Q[:, 1]) - .003 * sstep(-1.2, -2.6, Q[:, 2])
        joint = c['W']('neck1', 'neck2') * .8 + c['W']('arm_l', 'arm_r') * .5; h, g, rnd, w = reptile(c, size, .15, 1, joint)
        spine = np.interp(z, [-2.75, -1.8, -.85, -.05, .6, .85, 1.03, 1.17, 1.3], [1.24, 1.15, 1.21, 1.31, 1.31, 1.36, 1.49, 1.82, 1.9]); v = N[:, 1] * .6 + (y - spine) * 3.2 * (1 - limb) - limb * .15; n1 = fbm(P, 5, 2); back, side, belly = hexl('2c332b'), hexl('8a6a3c'), hexl('cdb98e')
        col = mix(mix(np.tile(belly, (len(P), 1)), side, sstep(-.75, -.2, v + (n1 - .5) * .5)), back, sstep(.05, .85, v + (n1 - .5) * .7))
        st = np.sin((z + .10 * np.abs(x) + (y - 1.2) * .35) * 21 + (fbm(P, 3.5, 5) - .5) * 5.5); stripe = sstep(.25, .75, st + (fbm(P, 14, 1) - .5) * .7) * sstep(-.45, .1, v) * (1 - head * .7); col = mix(col, hexl('14130f'), stripe * .86)
        col = mix(col, hexl('33291f'), limb * .55 * (1 - .4 * fbm(P, 9))); eye = np.exp(-((np.hypot(np.abs(x) - .0745, np.hypot(y - 1.944, z - 1.345))) / .05) ** 2); col = mix(col, hexl('9c3a18'), np.clip(eye * 1.1, 0, 1) * .85); snout = head * sstep(1.42, 1.62, z); col = mix(col, hexl('3a2c22'), snout * .6)
        lip = head * np.exp(-((y - np.interp(z, [1.3, 1.67], [1.862, 1.846])) / .008) ** 2) * sstep(1.3, 1.36, z); col = mix(col, hexl('2a1a17'), lip * .7)
        col, h = nostril(c, col, h, [.040, 1.884, 1.600], .0085, .015, .004, -.3)
        mouth = head * sstep(1.3, 1.36, z) * np.where(c['jaw'] > .5, sstep(.55, .85, N[:, 1]), sstep(-.6, -.88, N[:, 1])); return finish(c, col, h, g, rnd, w, .74, mouth)
    return B.spec('raptor', 4.4, .0068, 11500, paint, (hexl('d8921c'), hexl('7a2c08'), .14), jaw_tris=900, detail=lambda P: 1 + 1.3 * sstep(1.05, 1.25, P[:, 2]) * sstep(1.7, 1.85, P[:, 1]), cuts=(-1.3, -.35, .95))



def common(B, tail, tail_r, hips, chest, n1, n2, head, jaw, rs):
    """spine bones shared by every quadruped and biped"""
    B.bone('hips', *hips, rs[0], None); B.bone('chest', *chest, rs[1], 'hips'); B.bone('neck1', *n1, rs[2], 'chest'); B.bone('neck2', *n2, rs[3], 'neck1'); B.bone('head', *head, rs[4], 'neck2', gain=1.6); B.bone('jaw', *jaw, .01, 'head', gain=0)
    for i in range(5): B.bone(f'tail{i + 1}', tail[i], tail[i + 1], [tail_r[i], tail_r[i + 1]], f'tail{i}' if i else 'hips')


def shade(c, spine, k, n1, back, side, belly, limb=0):
    """countershading from the height above the spine"""
    P, N = c['P'], c['N']; v = N[:, 1] * .6 + (P[:, 1] - np.interp(P[:, 2], *spine)) * k * (1 - limb) - limb * .15; col = mix(np.tile(hexl(belly), (len(P), 1)), hexl(side), sstep(-.75, -.2, v + (n1 - .5) * .5)); return mix(col, hexl(back), sstep(.05, .85, v + (n1 - .5) * .7)), v


IVORY = lambda V: mix(hexl('8f7a56'), hexl('ddd0b0'), fbm(V, 14))


# ------------------------------------------------------------------ Tyrannosaurus rex
def rex():
    B = Body()
    B.tube([[0, 2.95, -6.6, .03, .04, .04], [0, 2.80, -5.4, .10, .13, .13], [0, 2.78, -4.2, .20, .27, .26], [0, 2.86, -3.0, .32, .42, .42], [0, 3.0, -1.8, .45, .54, .60], [0, 3.12, -.8, .54, .60, .76], [0, 3.2, .1, .60, .64, .92], [0, 3.2, 1.0, .72, .64, 1.08], [0, 3.22, 1.75, .70, .60, 1.05], [0, 3.38, 2.35, .56, .56, .86], [0, 3.68, 2.8, .45, .52, .64], [0, 3.98, 3.18, .41, .48, .55], [0, 4.14, 3.5, .40, .44, .44]], False, nu=40, sub=7)
    B.tube([[0, 4.06, 3.12, .36, .36, .36], [0, 4.17, 3.36, .43, .40, .36], [0, 4.23, 3.62, .52, .45, .28], [0, 4.23, 3.92, .47, .44, .22], [0, 4.18, 4.22, .33, .41, .19, .9], [0, 4.12, 4.52, .275, .36, .17, .85], [0, 4.07, 4.78, .235, .29, .14, .85], [0, 4.03, 4.95, .15, .18, .10]], False, nu=34)
    B.tube([[0, 4.00, 3.45, .36, .08, .30], [0, 3.92, 3.78, .42, .05, .28], [0, 3.89, 4.12, .30, .05, .25], [0, 3.88, 4.45, .245, .05, .21], [0, 3.89, 4.72, .19, .05, .16], [0, 3.91, 4.86, .09, .04, .08]], False, B.jaw, nu=26)
    B.lump([.315, 4.545, 3.97], [.075, .065, .20], [.12, -.25, .3]); B.lump([.385, 4.45, 3.74], [.07, .075, .12], [.3, 0, .2]); B.lump([.36, 4.10, 3.56], [.10, .27, .24], [-.35, 0, 0]); B.lump([.16, 4.33, 4.42], [.055, .045, .38], [.27, -.06, 0]); B.lump([.31, 4.10, 4.00], [.06, .05, .32], [.06, .2, 0])
    for i in range(10): z = 4.06 + i * .082; B.lump([(-1) ** i * .030, 4.615 - (z - 4.06) * .33, z], [.060 + .022 * (i % 3), .036 + .016 * (i % 2), .042], two=False)
    # brow horns in front of the eye, the boss behind it, lips that hide the roots of the teeth, rims round the nostrils, a tongue
    B.lump([.325, 4.562, 4.05], [.066, .062, .15], [.20, -.22, 0]); B.lump([.385, 4.525, 3.80], [.070, .055, .11], [-.2, .2, 0]); B.lump([.30, 4.20, 4.28], [.045, .10, .20], [.15, .22, 0]); B.lump([.335, 4.06, 4.06], [.085, .075, .20], [.1, .28, 0]); B.lump([.275, 4.03, 4.36], [.065, .070, .22], [.1, .2, 0]); B.lump([.225, 4.00, 4.66], [.050, .060, .18], [.08, .18, 0])
    up = np.array([[.455, 4.07, 3.70], [.425, 4.045, 3.92], [.335, 4.005, 4.22], [.272, 3.968, 4.52], [.225, 3.942, 4.78], [.150, 3.932, 4.935], [0, 3.932, 4.985]]); lo = np.array([[.395, 3.965, 3.74], [.345, 3.955, 3.92], [.272, 3.935, 4.22], [.222, 3.925, 4.50], [.172, 3.925, 4.70], [.100, 3.930, 4.83], [0, 3.930, 4.865]])
    lips(B, up, lo, .038, .030)
    for k in range(9): a = k / 9 * 6.283; B.lump([.185 - .020 * np.cos(a) - .012 * np.sin(a), 4.165 + .044 * np.sin(a), 4.835 + .064 * np.cos(a)], [.026, .024, .026])
    B.tube([[0, 3.93, 3.55, .15, .05, .04], [0, 3.955, 3.95, .15, .045, .04], [0, 3.965, 4.35, .125, .035, .03], [0, 3.965, 4.62, .075, .022, .02]], False, B.jaw, nu=16)
    B.eye([.385, 4.40, 3.955], .058, [.82, .1, .52], lid=.42)
    leg(B, [.44, 3.05, .02], [.66, 1.98, .80], [.55, 1.06, -.28], [.54, .24, .14], ((.36, .56, .62), (.19, .24, .33), (.125, .135, .155)), 3, .66, .17, claw_col=('1a1612', '574a3a'))
    S, E, Wr = np.array([.52, 2.62, 1.98]), np.array([.66, 2.30, 1.72]), np.array([.60, 2.16, 2.0]); B.tube([[.38, 2.75, 2.02, .16, .2, .2], [*S, .13, .15, .15], [*E, .075, .085, .085], [*Wr, .05, .05, .05], [.58, 2.09, 2.12, .05, .045, .045]], nu=16, sub=5)
    tip = []
    for dx in (-.035, .035): a = np.array([.58 + dx, 2.09, 2.11]); q = a + [dx * .4, -.09, .12]; B.tube([[*a, .028, .028, .028], [*(a + q) / 2, .026, .026, .026], [*q, .02, .02, .02]], nu=10, sub=3); tip.append(q)
    common(B, [[0, 3.1, -.9], [0, 2.95, -2.1], [0, 2.82, -3.3], [0, 2.78, -4.5], [0, 2.84, -5.6], [0, 2.95, -6.6]], [.66, .52, .4, .28, .16, .07], ([0, 3.15, -.1], [0, 3.18, .5]), ([0, 3.15, .9], [0, 3.1, 1.9]), ([0, 3.32, 2.25], [0, 3.72, 2.85]), ([0, 3.78, 2.92], [0, 4.05, 3.3]), ([0, 4.14, 3.42], [0, 4.1, 4.8]), ([0, 4.02, 3.5], [0, 3.9, 4.8]), (.86, .98, .66, .55, .50))
    leg_bones(B); B.bone('arm', S, E, .16, 'chest', True, only=lambda V: sstep(2.75, 2.5, V[:, 1])); B.bone('fore', E, Wr, .1, 'arm', True, only=lambda V: sstep(2.45, 2.3, V[:, 1])); B.bone('hand', Wr, [.58, 2.0, 2.2], .1, 'fore', True, only=lambda V: sstep(2.25, 2.12, V[:, 1]))
    for q in tip: B.spike([q, q + [0, -.02, .05], q + [0, -.085, .08]], .024, .003, 'hand', CLAW('1a1612', '574a3a', q, q + [0, -.085, .08]), nu=7, sub=4)
    r = np.random.default_rng(11)
    # small nipping teeth at the tip, the great ones behind them, shorter ones at the back
    teeth(B, up, 16, [[0, .085], [.10, .095], [.22, .15], [.36, .27], [.52, .23], [.8, .13], [1, .07]], r, 'head', IVORY); teeth(B, lo, 14, [[0, .07], [.12, .13], [.3, .18], [.55, .15], [.85, .09], [1, .05]], r, 'jaw', IVORY, sgn=1, nu=7)
    B.relief = [([.5, 3.62, .2], [.68, 2.5, .8], .24, .045), ([.30, 3.80, 1.7], [.34, 3.72, .3], .2, .035), ([.34, 3.45, -.6], [.18, 2.95, -3.2], .17, .03), ([.35, 4.12, 3.0], [.5, 3.5, 2.3], .12, .035), ([.2, 3.3, 3.35], [.3, 2.7, 2.6], .09, .03), ([.42, 4.2, 3.55], [.36, 4.02, 3.95], .07, -.02)] + [([.71, 3.42, z], [.55, 2.4, z + .35], .06, .016) for z in np.arange(.55, 1.75, .27)]
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; hd = c['W']('head') + c['jaw']; limb = c['W']('shin_l', 'shin_r', 'foot_l', 'foot_r', 'toes_l', 'toes_r')
        size = lambda Q: .034 - .004 * sstep(2.9, 3.4, Q[:, 2]) + .016 * sstep(4.25, 4.5, Q[:, 1]) * sstep(3.5, 3.8, Q[:, 2]) + .016 * sstep(.7, .15, Q[:, 1]) - .010 * sstep(-3, -6, Q[:, 2]); h, g, rnd, w = reptile(c, size, .16, 1.5, c['W']('neck1', 'neck2') * .9 + c['W']('thigh_l', 'thigh_r') * .3)
        n1 = fbm(P, 1.6, 2); col, v = shade(c, ([-6.6, -4.2, -1.8, .1, 1.75, 2.35, 2.8, 3.18, 3.6], [2.95, 2.78, 3.0, 3.2, 3.22, 3.38, 3.68, 3.98, 4.2]), 1.05, n1, '1f1d1a', '63503a', 'a8977a', limb)
        band = sstep(.1, .7, np.sin(z * 4.6 + np.abs(x) * 1.2 + (fbm(P, 1.1, 5) - .5) * 7) + (fbm(P, 5, 1) - .5) * 1.1) * sstep(-.3, .3, v) * (1 - hd); col = mix(col, hexl('15130f'), band * .7); col = mix(col, hexl('2a241d'), limb * .6)
        col = mix(col, hexl('4a2f22'), hd * sstep(4.25, 4.55, y) * .75); eye = np.exp(-(np.hypot(np.abs(x) - .385, np.hypot(y - 4.40, z - 3.955)) / .11) ** 2); col = mix(col, hexl('120e0c'), np.clip(eye * 1.2, 0, 1) * .85)
        r2 = np.random.default_rng(21); scar = np.zeros(len(P))
        for _ in range(11):
            a = np.array([r2.choice([-1, 1]) * .45, r2.uniform(2.9, 4.3), r2.uniform(-1, 4.6)]); b = a + r2.normal(size=3) * [.05, .28, .22]; d, _ = seg_dist(P * [.15, 1, 1], a * [.15, 1, 1], b * [.15, 1, 1]); scar = np.maximum(scar, np.exp(-(d / .018) ** 2) * (np.sign(x) == np.sign(a[0])))
        col = mix(col, hexl('9c8672'), scar * .6); h = h - scar * .006
        bony = hd * sstep(4.12, 4.42, y + .33 * (z - 4.12) * (z > 4.12)) * (1 - sstep(.5, .9, eye)); rug = np.abs(fbm(P, 11, 3) - .5) * 2; h = h + bony * ((1 - rug) ** 3 * .012 - .004) + hd * (fbm(P, 5, 8) - .5) * .012; col = col * (1 - .35 * bony * sstep(.75, .95, 1 - rug))[:, None]
        lines = np.exp(-(np.abs(((z * .8 + y * .55) * 9 + fbm(P, 4, 2) * 2.2) % 1 - .5) / .09) ** 2) * hd * sstep(4.42, 4.2, y) * sstep(3.35, 3.6, z); h = h - lines * .006; col = col * (1 - .25 * lines)[:, None]
        col, h = nostril(c, col, h, [.20, 4.165, 4.835], .032, .050, .022); tip_ = hd * sstep(4.3, 4.9, z) * sstep(4.25, 4.45, y + (z - 4.3) * .33); col = mix(col, hexl('7a5a3c'), tip_ * (.25 + .35 * (fbm(P, 9, 6) > .52)))
        mouth = hd * sstep(3.86, 3.98, z) * np.where(c['jaw'] > .5, sstep(.5, .85, N[:, 1]), sstep(-.55, -.85, N[:, 1])); lip = hd * np.exp(-((y - np.interp(z, [3.9, 4.95], [4.02, 3.94])) / .03) ** 2) * sstep(3.85, 3.95, z); col = mix(col, hexl('1d1311'), lip * .6); return finish(c, col, h, g, rnd, w, .76, mouth)
    return B.spec('rex', 11.5, .026, 14000, paint, (hexl('c9851a'), hexl('5a1d06'), .3), jaw_tris=1100, detail=lambda P: 1 + 1.1 * sstep(3.1, 3.5, P[:, 2]), cuts=(-3.4, -1.0, 2.3))


# ------------------------------------------------------------------ Triceratops
def trike():
    B = Body()
    B.tube([[0, 1.05, -3.75, .04, .05, .05], [0, 1.2, -3.0, .14, .17, .17], [0, 1.48, -2.25, .28, .34, .36], [0, 1.76, -1.55, .48, .52, .56], [0, 1.92, -.8, .70, .64, .78], [0, 1.95, 0, .88, .68, .92], [0, 1.88, .8, .90, .68, .92], [0, 1.78, 1.45, .72, .64, .78], [0, 1.74, 1.95, .50, .54, .58], [0, 1.72, 2.3, .42, .46, .46]], False, nu=42, sub=7)
    B.tube([[0, 1.78, 2.12, .40, .42, .42], [0, 1.78, 2.5, .48, .44, .38], [0, 1.70, 2.85, .37, .42, .28], [0, 1.58, 3.2, .23, .37, .19], [0, 1.46, 3.48, .15, .28, .12], [0, 1.34, 3.68, .085, .17, .12], [0, 1.20, 3.80, .035, .06, .06]], False, nu=32)
    B.tube([[0, 1.45, 2.42, .24, .05, .15], [0, 1.36, 2.85, .235, .060, .16], [0, 1.29, 3.2, .155, .095, .13], [0, 1.23, 3.46, .095, .100, .09], [0, 1.20, 3.62, .045, .06, .05]], False, B.jaw, nu=24)
    # frill: a dished shield of bone sweeping up and back
    c0 = np.array([0, 1.86, 2.42]); up = norm(np.array([0, .80, -.60])); fw = np.array([0, .60, .80]); V, F = [], []; na, nr = 56, 14
    def frill(a, q, side): R = 1.12 * (1 + .05 * np.cos(2 * a)) * (1 + .018 * np.cos(a * 11)); rr = q * R; return c0 + np.array([1, 0, 0]) * np.sin(a) * rr * .98 + up * np.cos(a) * rr + fw * (.22 * q * q * (.6 + .4 * np.cos(a)) - .10 + side * (.055 - .018 * q)) - np.array([0, 0, 1]) * np.sin(a) ** 2 * .26 * q
    for side in (1, -1):
        for i in range(na + 1):
            for k in range(nr): V.append(frill(-2.05 + 4.1 * i / na, .22 + .78 * k / (nr - 1), side))
    idx = lambda s, i, k: s * (na + 1) * nr + i * nr + k
    for i in range(na):
        for k in range(nr - 1): F += [(idx(0, i, k), idx(0, i, k + 1), idx(0, i + 1, k + 1)), (idx(0, i, k), idx(0, i + 1, k + 1), idx(0, i + 1, k)), (idx(1, i, k), idx(1, i + 1, k + 1), idx(1, i, k + 1)), (idx(1, i, k), idx(1, i + 1, k), idx(1, i + 1, k + 1))]
        for k, fl in ((nr - 1, 1), (0, 0)): q = [(idx(0, i, k), idx(1, i, k), idx(1, i + 1, k)), (idx(0, i, k), idx(1, i + 1, k), idx(0, i + 1, k))]; F += q if fl else [t[::-1] for t in q]
    for i, fl in ((0, 0), (na, 1)):
        for k in range(nr - 1): q = [(idx(0, i, k), idx(1, i, k + 1), idx(0, i, k + 1)), (idx(0, i, k), idx(1, i, k), idx(1, i, k + 1))]; F += [t[::-1] for t in q] if fl else q
    B.parts.append((np.array(V), np.array(F)))
    for i in range(19): a = -1.95 + 3.9 * i / 18; B.lump(frill(a, 1.0, 0), [.075, .085, .06], [-.64, 0, -a], two=False)
    B.lump([.27, 2.12, 2.72], [.15, .17, .20]); B.lump([.0, 1.98, 3.2], [.10, .12, .17], two=False); B.lump([.42, 1.55, 2.5], [.12, .10, .16], [0, .3, -.5]); B.lump([.20, 1.55, 3.05], [.07, .05, .18]); B.lump([.12, 1.62, 3.42], [.035, .05, .06])
    B.eye([.375, 1.93, 2.80], .050, [.93, .1, .3], lid=.42)
    for i in range(7): B.lump([(-1) ** i * .03, 2.02 - i * .055 if i > 2 else 2.17 - i * .05, 2.92 + i * .075], [.075, .035, .05], two=False)
    for k in range(10): a = k / 10 * 6.283; B.lump([.150, 1.600 + .075 * np.sin(a) - .03 * np.cos(a), 3.37 + .105 * np.cos(a)], [.035, .030, .035])
    leg(B, [.48, 1.78, -.72], [.64, 1.18, -.36], [.60, .54, -.78], [.60, .19, -.62], ((.34, .48, .50), (.20, .23, .26), (.165, .175, .185)), 4, .27, .10, claw_col=('241d17', '6d5c48'), blunt=True, spread=.55)
    leg(B, [.55, 1.62, 1.38], [.70, 1.02, 1.12], [.60, .42, 1.36], [.60, .16, 1.42], ((.25, .32, .32), (.145, .165, .18), (.125, .135, .14)), 4, .21, .08, hip='chest', names=('arm', 'fore', 'hand', 'fingers'), claw_col=('241d17', '6d5c48'), blunt=True, spread=.6)
    common(B, [[0, 1.72, -1.4], [0, 1.52, -2.0], [0, 1.36, -2.5], [0, 1.22, -2.95], [0, 1.12, -3.35], [0, 1.05, -3.75]], [.62, .44, .32, .22, .14, .07], ([0, 1.8, -.75], [0, 1.85, -.1]), ([0, 1.8, .55], [0, 1.72, 1.4]), ([0, 1.74, 1.8], [0, 1.73, 2.05]), ([0, 1.74, 2.06], [0, 1.76, 2.2]), ([0, 1.80, 2.28], [0, 1.5, 3.5]), ([0, 1.46, 2.5], [0, 1.24, 3.5]), (1.05, .98, .58, .5, .62))
    B.bones[4]['only'] = lambda V: np.maximum(sstep(2.05, 2.4, V[:, 2]), sstep(2.05, 2.3, V[:, 1]) * sstep(1.2, 1.7, V[:, 2])); B.bones[1]['only'] = lambda V: 1 - sstep(2.35, 2.55, V[:, 1]); B.bones[2]['only'] = B.bones[3]['only'] = B.bones[1]['only']
    leg_bones(B)
    hornc = lambda a, b: (lambda V: mix(mix(hexl('6b5a45'), hexl('b9a585'), fbm(V, 22)) * (.75 + .5 * fbm(V * [6, 1, 6], 9)[:, None]), hexl('2a231c'), sstep(.55, 1, seg_dist(V, a, b)[1]) * .85))
    pts = [np.array(q) for q in ([.27, 2.14, 2.76], [.35, 2.42, 3.02], [.41, 2.58, 3.36], [.41, 2.66, 3.72])]; B.spike(pts, .115, .010, 'head', hornc(pts[0], pts[-1]), nu=14, sub=6, power=.85)
    pts = [np.array(q) for q in ([.46, 1.55, 2.50], [.56, 1.48, 2.47], [.66, 1.43, 2.41])]; B.spike(pts, .085, .012, 'head', hornc(pts[0], pts[-1]), nu=10, sub=4, power=.8)
    pts = [np.array(q) for q in ([0, 1.94, 3.24], [0, 2.12, 3.36], [0, 2.24, 3.46])]; B.spike(pts, .095, .012, 'head', hornc(pts[0], pts[-1]), two=False, nu=12, sub=5)
    B.relief = [([.62, 2.35, -.6], [.62, 1.4, -.45], .2, .04), ([.70, 2.2, 1.35], [.66, 1.3, 1.2], .16, .035), ([.45, 2.52, -.9], [.45, 2.5, .9], .2, .03), ([.5, 1.75, 1.95], [.6, 1.45, 1.55], .1, .03), ([.35, 1.62, 2.7], [.16, 1.5, 3.3], .05, -.018)] + [([.88, 2.05, z], [.72, 1.25, z + .15], .06, .014) for z in np.arange(-.15, 1.0, .24)]
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; hd = c['W']('head') + c['jaw']; limb = c['W']('shin_l', 'shin_r', 'foot_l', 'foot_r', 'toes_l', 'toes_r', 'fore_l', 'fore_r', 'hand_l', 'hand_r', 'fingers_l', 'fingers_r')
        size = lambda Q: .040 - .012 * sstep(2.0, 2.6, Q[:, 2]) + .010 * sstep(.6, .15, Q[:, 1]) - .010 * sstep(-2, -3.6, Q[:, 2]); h, g, rnd, w = reptile(c, size, .17, 1.5, c['W']('neck1', 'neck2') + c['W']('arm_l', 'arm_r', 'thigh_l', 'thigh_r') * .5)
        n1 = fbm(P, 1.7, 2); col, v = shade(c, ([-3.75, -2.25, -.8, 0, 1.45, 2.3, 3.7], [1.05, 1.48, 1.92, 1.95, 1.78, 1.74, 1.5]), 1.0, n1, '4b443a', '7d6d55', 'b3a184', limb); col = mix(col, hexl('4f4538'), limb * .5)
        big = cells(P, lambda Q: np.full(len(Q), .24), 5, 1); k = np.random.default_rng(3).random(big[3])[big[2]]; rose = sstep(.55, .2, big[0] / .24) * (k > .72) * sstep(-.1, .5, v) * (1 - hd); h = h + rose * .012 * (1 - np.clip(big[0] / .1, 0, 1)); col = mix(col, hexl('2f2a24'), rose * .5)
        d = P - c0; a = np.arctan2(d[:, 0], d @ up); q = np.hypot(d[:, 0] / .98, d @ up) / 1.12; fr = hd * sstep(.42, .55, q) * sstep(2.5, 2.3, z); face = fr * sstep(-.2, .25, N @ fw)
        col = mix(col, hexl('7a3d1c'), fr * .65); band = sstep(.0, .5, np.sin(q * 15 + np.cos(a * 5) * 1.2 + (n1 - .5) * 3)); col = mix(col, hexl('1f1a17'), face * band * sstep(.5, .62, q) * .75)
        for sx in (1, -1): e = np.hypot(a * q - sx * .50 , q - .74); col = mix(col, hexl('d9a24a'), face * np.exp(-(e / .13) ** 4) * .85); col = mix(col, hexl('15110f'), face * np.exp(-(e / .07) ** 4))
        beak = hd * sstep(3.38, 3.52, z); col = mix(col, hexl('332a22'), beak * .85); h = h * (1 - beak * .85) + beak * (fbm(P * [1, .3, 1], 40) - .5) * .008; eye = np.exp(-(np.hypot(np.abs(x) - .375, np.hypot(y - 1.93, z - 2.8)) / .08) ** 2); col = mix(col, hexl('1b1511'), np.clip(eye * 1.2, 0, 1) * .8)
        col, h = nostril(c, col, h, [.17, 1.600, 3.37], .055, .078, .026, -.3)
        mouth = hd * sstep(2.6, 2.75, z) * np.where(c['jaw'] > .5, sstep(.6, .9, N[:, 1]), sstep(-.7, -.92, N[:, 1]) * sstep(.25, .2, np.abs(x)) * sstep(1.75, 1.6, y)); return finish(c, col, h, g, rnd, w, .8, mouth)
    return B.spec('trike', 7.6, .021, 15000, paint, (hexl('a06a2a'), hexl('3a1d0a'), .36), jaw_tris=700, detail=lambda P: 1 + .6 * sstep(2.0, 2.4, P[:, 2]), cuts=(-1.6, 1.4))


# ------------------------------------------------------------------ Parasaurolophus
def para():
    B = Body()
    B.tube([[0, 1.98, -4.9, .03, .05, .05], [0, 1.88, -4.0, .075, .19, .19], [0, 1.93, -3.0, .14, .33, .34], [0, 2.08, -2.0, .25, .45, .46], [0, 2.27, -1.0, .42, .53, .62], [0, 2.36, -.1, .55, .56, .82], [0, 2.32, .8, .62, .53, .93], [0, 2.22, 1.55, .54, .46, .80], [0, 2.24, 2.1, .35, .36, .50], [0, 2.46, 2.52, .235, .28, .35], [0, 2.80, 2.82, .19, .24, .28], [0, 3.12, 3.04, .175, .20, .24], [0, 3.32, 3.24, .17, .17, .19]], False, nu=36, sub=7)
    B.tube([[0, 3.22, 2.93, .150, .15, .17], [0, 3.34, 3.09, .168, .165, .18], [0, 3.41, 3.28, .20, .19, .17], [0, 3.38, 3.52, .165, .18, .135], [0, 3.29, 3.78, .115, .14, .10], [0, 3.20, 4.00, .100, .10, .075], [0, 3.13, 4.16, .135, .07, .055, .85], [0, 3.09, 4.28, .105, .045, .05, .85]], False, nu=30)
    B.tube([[0, 3.22, 3.24, .12, .04, .10], [0, 3.16, 3.52, .130, .080, .10], [0, 3.09, 3.80, .098, .090, .075], [0, 3.045, 4.04, .105, .062, .05], [0, 3.035, 4.19, .08, .035, .035]], False, B.jaw, nu=24)
    B.tube([[0, 3.34, 3.98, .05, .055, .06], [0, 3.52, 3.72, .075, .10, .10], [0, 3.69, 3.42, .082, .115, .12], [0, 3.86, 3.02, .080, .105, .115], [0, 3.98, 2.60, .070, .085, .095], [0, 4.02, 2.26, .052, .06, .07]], False, nu=22)
    B.lump([.13, 3.52, 3.36], [.05, .045, .10]); B.lump([.15, 3.30, 3.30], [.05, .10, .14]); B.lump([0, 3.355, 3.10], [.162, .172, .12], two=False); B.eye([.158, 3.45, 3.40], .046, [.95, .1, .25], lid=.38); B.lump([.105, 3.215, 4.05], [.022, .020, .075], [.35, 0, 0])
    leg(B, [.36, 2.25, -.12], [.50, 1.45, .40], [.44, .66, -.38], [.43, .17, -.06], ((.27, .42, .46), (.14, .175, .235), (.095, .105, .125)), 3, .40, .11, claw_col=('241d17', '6d5c48'), blunt=True, spread=.45, pad=1.15)
    leg(B, [.40, 1.95, 1.60], [.47, 1.36, 1.34], [.40, .56, 1.62], [.40, .15, 1.66], ((.155, .22, .22), (.088, .10, .12), (.062, .07, .075)), 3, .19, .06, hip='chest', names=('arm', 'fore', 'hand', 'fingers'), claw_col=('241d17', '6d5c48'), blunt=True, spread=.4, pad=1.15)
    common(B, [[0, 2.2, -1.2], [0, 2.05, -2.1], [0, 1.96, -2.85], [0, 1.9, -3.6], [0, 1.9, -4.3], [0, 1.98, -4.9]], [.58, .46, .38, .29, .2, .1], ([0, 2.25, -.15], [0, 2.28, .35]), ([0, 2.2, .75], [0, 2.12, 1.6]), ([0, 2.25, 2.05], [0, 2.62, 2.66]), ([0, 2.66, 2.70], [0, 3.10, 3.02]), ([0, 3.26, 3.15], [0, 3.15, 4.1]), ([0, 3.23, 3.26], [0, 3.05, 4.1]), (.84, .86, .4, .3, .28))
    B.bones[4]['b'] = [0, 3.3, 3.9]; head_up = B.bones[4]; B.bones.append(dict(name='crest', a=[0, 3.6, 3.55], b=[0, 4.02, 2.26], r=.16, parent='head', gain=2.0)); del head_up
    leg_bones(B)
    scutes(B, B.back, -4.4, 2.75, 52, lambda u: .050 + .055 * np.sin(u * np.pi), [(-9, 'tail5'), (-4.3, 'tail5'), (-3.6, 'tail4'), (-2.85, 'tail3'), (-2.1, 'tail2'), (-1.2, 'tail1'), (-.6, 'hips'), (.6, 'chest'), (2.05, 'neck1'), (2.68, 'neck2')], lambda V: np.tile(hexl('2f3b31'), (len(V), 1)) * (.7 + .6 * fbm(V, 20))[:, None])
    B.relief = [([.45, 2.72, .1], [.52, 1.75, .45], .18, .035), ([.38, 2.62, 1.45], [.44, 1.7, 1.5], .11, .028), ([.24, 2.84, -.9], [.24, 2.82, 1.3], .1, .02), ([.15, 2.85, 2.85], [.3, 2.35, 2.2], .07, .02)] + [([.61, 2.5, z], [.48, 1.65, z + .12], .045, .010) for z in np.arange(.3, 1.35, .2)]
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; hd = c['W']('head', 'crest') + c['jaw']; limb = c['W']('shin_l', 'shin_r', 'foot_l', 'foot_r', 'toes_l', 'toes_r', 'fore_l', 'fore_r', 'hand_l', 'hand_r', 'fingers_l', 'fingers_r')
        size = lambda Q: .026 - .010 * sstep(2.7, 3.2, Q[:, 2]) + .008 * sstep(.6, .15, Q[:, 1]) - .006 * sstep(-3, -4.8, Q[:, 2]); h, g, rnd, w = reptile(c, size, .15, 1.2, c['W']('neck1', 'neck2') + c['W']('arm_l', 'arm_r', 'thigh_l', 'thigh_r') * .4)
        n1 = fbm(P, 2.2, 2); col, v = shade(c, ([-4.9, -3, -1, -.1, 1.55, 2.1, 2.52, 2.82, 3.24], [1.98, 1.93, 2.27, 2.36, 2.22, 2.24, 2.46, 2.8, 3.35]), 1.3, n1, '39493c', '7d8258', 'd2c49c', limb)
        st = sstep(.1, .6, np.sin(z * 9 + np.abs(x) * 2 + (fbm(P, 1.6, 5) - .5) * 5) + (fbm(P, 8, 1) - .5) * .8) * sstep(-.25, .3, v) * (1 - hd); col = mix(col, hexl('1d2a28'), st * .75); spots = sstep(.62, .7, fbm(P, 9, 3)) * sstep(-.5, -.1, v) * sstep(.4, .1, v); col = mix(col, hexl('c9b884'), spots * .5); col = mix(col, hexl('3a3a2f'), limb * .5)
        cr = c['W']('crest') * sstep(3.45, 3.62, y + (z - 3.6) * .2); t = np.clip((3.95 - z) / 1.7, 0, 1); b2 = sstep(-.2, .3, np.sin(t * 21)); col = mix(col, mix(np.tile(hexl('b4431c'), (len(P), 1)), hexl('e0a13a'), b2 * .8), np.clip(cr * 1.3, 0, 1) * .85); col = mix(col, hexl('2b2a24'), hd * sstep(3.95, 4.12, z) * .7); eye = np.exp(-(np.hypot(np.abs(x) - .158, np.hypot(y - 3.45, z - 3.4)) / .075) ** 2); col = mix(col, hexl('241612'), np.clip(eye * 1.2, 0, 1) * .75)
        col, h = nostril(c, col, h, [.105, 3.185, 4.05], .020, .055, .008, -.35)
        mouth = hd * sstep(3.5, 3.6, z) * np.where(c['jaw'] > .5, sstep(.6, .9, N[:, 1]), sstep(-.7, -.92, N[:, 1])); return finish(c, col, h, g, rnd, w, .74, mouth)
    return B.spec('para', 9.2, .017, 14000, paint, (hexl('c07c30'), hexl('40200c'), .34), jaw_tris=700, detail=lambda P: 1 + 1.0 * sstep(2.7, 3.1, P[:, 2]), cuts=(-2.6, -.8, 2.0))


# ------------------------------------------------------------------ Apatosaurus
def bronto():
    B = Body()
    B.tube([[0, 2.35, -12.2, .03, .035, .035], [0, 2.3, -10.2, .065, .08, .08], [0, 2.5, -8.0, .14, .18, .18], [0, 2.9, -5.8, .30, .38, .38], [0, 3.45, -3.9, .58, .68, .72], [0, 3.95, -2.2, 1.0, .92, 1.10], [0, 4.15, -.5, 1.34, 1.02, 1.50], [0, 4.1, 1.2, 1.46, 1.02, 1.66], [0, 4.1, 2.8, 1.20, .98, 1.42], [0, 4.3, 4.0, .80, .82, 1.0], [0, 4.75, 5.3, .58, .62, .70], [0, 5.4, 6.8, .46, .48, .52], [0, 6.2, 8.2, .36, .38, .40], [0, 7.0, 9.3, .29, .31, .32], [0, 7.45, 9.95, .25, .27, .27]], False, nu=42, sub=8)
    B.tube([[0, 7.50, 9.86, .24, .25, .25], [0, 7.56, 10.12, .28, .27, .22], [0, 7.50, 10.38, .24, .25, .17], [0, 7.40, 10.62, .20, .20, .14, .9], [0, 7.32, 10.82, .18, .14, .11, .85], [0, 7.28, 10.94, .11, .08, .08]], False, nu=28)
    B.tube([[0, 7.36, 10.06, .20, .05, .13], [0, 7.26, 10.34, .195, .075, .13], [0, 7.18, 10.60, .172, .085, .10], [0, 7.15, 10.78, .148, .072, .08], [0, 7.16, 10.89, .08, .045, .05]], False, B.jaw, nu=22)
    B.lump([.16, 7.70, 10.36], [.07, .07, .14]); B.lump([.0, 7.68, 10.52], [.10, .08, .14], two=False); B.eye([.235, 7.60, 10.36], .056, [.95, .1, .25], lid=.40)
    leg(B, [.85, 3.6, -1.0], [1.02, 2.2, -.55], [.95, .95, -1.0], [.95, .34, -.86], ((.60, .78, .80), (.36, .40, .44), (.32, .34, .36)), 4, .42, .16, claw_col=('2a231c', '6d5c48'), blunt=True, spread=.6)
    leg(B, [.98, 3.4, 2.5], [1.15, 2.1, 2.25], [1.02, .85, 2.5], [1.02, .30, 2.54], ((.44, .54, .54), (.28, .31, .33), (.27, .29, .30)), 4, .34, .13, hip='chest', names=('arm', 'fore', 'hand', 'fingers'), claw_col=('2a231c', '6d5c48'), blunt=True, spread=.6)
    common(B, [[0, 3.8, -2.4], [0, 3.25, -4.3], [0, 2.8, -6.2], [0, 2.5, -8.0], [0, 2.3, -10.0], [0, 2.35, -12.2]], [1.15, .75, .46, .28, .16, .08], ([0, 3.9, -1.0], [0, 4.0, .2]), ([0, 3.9, .9], [0, 3.95, 2.8]), ([0, 4.2, 3.6], [0, 5.3, 6.5]), ([0, 5.4, 6.7], [0, 7.2, 9.6]), ([0, 7.42, 9.95], [0, 7.3, 10.8]), ([0, 7.34, 10.1], [0, 7.16, 10.8]), (1.5, 1.5, .85, .5, .42))
    leg_bones(B)
    scutes(B, B.back, -11.0, 9.4, 58, lambda u: .10 + .17 * np.sin(min(1, u * 1.15) * np.pi) ** .7, [(-99, 'tail5'), (-10, 'tail5'), (-8, 'tail4'), (-6.2, 'tail3'), (-4.3, 'tail2'), (-2.4, 'tail1'), (-1.2, 'hips'), (.6, 'chest'), (3.6, 'neck1'), (6.6, 'neck2')], lambda V: np.tile(hexl('3b3630'), (len(V), 1)) * (.65 + .7 * fbm(V, 9))[:, None], sink=.05)
    B.relief = [([1.0, 4.6, -.9], [1.05, 2.6, -.7], .34, .06), ([1.12, 4.5, 2.4], [1.12, 2.5, 2.35], .28, .05), ([.55, 5.02, -1.8], [.5, 5.0, 2.6], .24, .04), ([.38, 5.3, 6.6], [.7, 4.4, 4.2], .16, .04)] + [([1.44, 4.4, z], [1.15, 2.95, z + .1], .09, .02) for z in np.arange(-.2, 2.1, .36)]
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; hd = c['W']('head') + c['jaw']; limb = c['W']('shin_l', 'shin_r', 'foot_l', 'foot_r', 'toes_l', 'toes_r', 'fore_l', 'fore_r', 'hand_l', 'hand_r', 'fingers_l', 'fingers_r')
        size = lambda Q: .070 - .030 * sstep(6, 9.6, Q[:, 2]) - .03 * sstep(-4, -10, Q[:, 2]); h, g, rnd, w = reptile(c, size, .15, 1.9, c['W']('neck1', 'neck2') * .9 + c['W']('arm_l', 'arm_r', 'thigh_l', 'thigh_r') * .5 + .3)
        ring = c['W']('neck1', 'neck2') * sstep(.45, .95, np.sin((z + y * .55) * 9 + (fbm(P, 1.2, 4) - .5) * 5)); h = h - ring * .010
        n1 = fbm(P, .9, 2); col, v = shade(c, ([-12.2, -8, -3.9, -.5, 2.8, 4, 5.3, 6.8, 8.2, 9.95], [2.35, 2.5, 3.45, 4.15, 4.1, 4.3, 4.75, 5.4, 6.2, 7.45]), .62, n1, '46494a', '72716a', 'a59d8b', limb); blot = sstep(.52, .66, fbm(P, 1.3, 7)) * sstep(-.3, .5, v); col = mix(col, hexl('2f3335'), blot * .6); col = mix(col, hexl('5a5348'), limb * .4); mud = sstep(1.3, .1, y + (fbm(P, 2.6, 3) - .5) * 1.2); col = mix(col, hexl('4a3a28'), mud * .65)
        col, h = nostril(c, col, h, [.17, 7.40, 10.72], .030, .050, .014, -.3)
        mouth = hd * sstep(10.3, 10.42, z) * np.where(c['jaw'] > .5, sstep(.6, .9, N[:, 1]), sstep(-.7, -.92, N[:, 1])); return finish(c, col, h, g, rnd, w, .82, mouth)
    return B.spec('bronto', 23, .042, 15000, paint, (hexl('a06c2e'), hexl('38200c'), .36), jaw_tris=500, detail=lambda P: 1 + 1.4 * sstep(8.8, 9.8, P[:, 2]), cuts=(-7.5, -4.2, -1.4, 2.6, 5.8))


# ------------------------------------------------------------------ Dodo
def bare_(hd, limb, y, z): return np.clip(hd * sstep(.355, .40, z + (y - .92) * .3) + limb, 0, 1)


def dodo():
    B = Body()
    B.tube([[0, .66, -.42, .035, .035, .035], [0, .63, -.32, .12, .11, .11], [0, .57, -.14, .205, .185, .205], [0, .545, .06, .225, .195, .225], [0, .565, .23, .165, .175, .185], [0, .67, .325, .095, .10, .12], [0, .80, .35, .066, .072, .076], [0, .90, .355, .066, .07, .06]], False, nu=36, sub=7)
    B.tube([[0, .880, .272, .050, .050, .06], [0, .905, .305, .068, .066, .07], [0, .925, .36, .080, .074, .066], [0, .918, .43, .066, .062, .046], [0, .900, .49, .042, .046, .026], [0, .892, .56, .034, .038, .017], [0, .890, .63, .036, .046, .020], [0, .878, .685, .029, .046, .040], [0, .845, .712, .013, .025, .034]], False, nu=26)
    B.tube([[0, .872, .40, .044, .010, .030], [0, .866, .50, .031, .008, .020], [0, .862, .59, .026, .008, .018], [0, .856, .650, .020, .008, .014]], False, B.jaw, nu=18)
    B.lump([0, .912, .318], [.062, .066, .050], two=False); B.lump([0, .87, .330], [.060, .075, .055], two=False); B.lump([.030, .925, .545], [.007, .007, .02]); B.eye([.064, .940, .405], .0145, [.95, .08, .28], lid=.45); B.lump([.215, .59, .04], [.028, .085, .15], [.35, 0, .12])
    leg(B, [.10, .45, .01], [.125, .30, .10], [.105, .165, -.03], [.10, .034, .015], ((.075, .095, .10), (.030, .032, .038), (.021, .021, .024)), 3, .115, .028, claw_col=('14110f', '3a3128'), spread=.6, pad=1.0)
    common(B, [[0, .62, -.25], [0, .63, -.29], [0, .64, -.33], [0, .65, -.36], [0, .655, -.39], [0, .66, -.42]], [.14, .13, .11, .1, .08, .06], ([0, .52, -.05], [0, .53, .05]), ([0, .54, .1], [0, .56, .22]), ([0, .63, .295], [0, .76, .345]), ([0, .78, .345], [0, .87, .355]), ([0, .905, .35], [0, .89, .6]), ([0, .88, .40], [0, .858, .62]), (.24, .23, .11, .085, .09)); leg_bones(B)
    r = np.random.default_rng(8); q1, q2 = hexl('b9b2a4'), hexl('e4ddcf')
    for i in range(30):
        a = (r.random() - .5) * 2.4; p = np.array([np.sin(a) * .035, .68 + np.cos(a) * .02, -.40 + r.random() * .03]); d = np.array([np.sin(a) * .8, .75 + r.random() * .4, -.8]); n = .13 + .06 * r.random(); B.hard.append((sweep([[*p, .006, .002, .002], [*(p + d * n * .35 + [0, .01, 0]), .020, .002, .002], [*(p + d * n * .7 + [0, .005, -.02]), .024, .002, .002], [*(p + d * n * .92 + [0, -.03, -.045]), .017, .002, .002], [*(p + d * n * .96 + [0, -.065, -.05]), .003, .001, .001]], 4, 3, cap=False), 'tail5', (lambda V, m=r.random(): mix(np.tile(q1, (len(V), 1)), q2, m))))
    g1, g2 = hexl('3f3a35'), hexl('8c8478')
    for sx in (1, -1):
        for i in range(11): u = i / 10; p = np.array([sx * (.236 - .010 * u), .635 - .105 * u, .085 - .13 * u + .012 * (i % 2)]); B.quill(p, [-sx * .06, -.30 - .15 * u, -1], .115 + .03 * u, .021, 'chest', 0, g1, g2, .35 + .4 * r.random(), a=.3, b=1.1)
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; hd = c['W']('head') + c['jaw']; limb = c['W']('shin_l', 'shin_r', 'foot_l', 'foot_r', 'toes_l', 'toes_r'); neck = sstep(.26, .33, z) * sstep(.62, .72, y)
        T = norm(np.stack([x * .6, -.38 - .9 * neck, -1 + .75 * neck], 1)); T = norm(T - N * (T * N).sum(1)[:, None]); big = lambda R: .0215 - .0105 * sstep(.24, .33, R[:, 2]) * sstep(.60, .74, R[:, 1])
        u, q, lab, n = feathers(P, N, T, big, 2); rnd = np.random.default_rng(1).random((n, 3))[lab]; tip = sstep(.05, 1, u); aq = np.abs(q); bare = np.clip(hd * sstep(.355, .40, z + (y - .92) * .3) + limb, 0, 1)
        shaft = np.exp(-(q / .07) ** 2) * sstep(1, .6, u); barb = .5 + .5 * np.sin((aq * 1.1 - u * 2.2) * 30 + rnd[:, 0] * 6); fluff = fbm(P, 260, 4, 3); edge = sstep(.80, 1, u) + .5 * sstep(.8, 1, aq) * sstep(.5, .8, u)
        h = (tip * .0026 + shaft * .0005 + (barb - .5) * .00045 + (fluff - .5) * .0011) * (1 - bare); v = N[:, 1]; patch = (fbm(P, 6, 2) - .5) * .9
        col = mix(np.tile(hexl('a39a8b'), (len(P), 1)), hexl('5d554d'), sstep(-.7, .7, v + (rnd[:, 0] - .5) * .45 + patch)); col = mix(col, hexl('c9c1b2'), sstep(.44, .30, y) * .55); col = mix(col, hexl('4d463f'), neck * .35)
        col = col * (.74 + .24 * tip + .10 * (barb - .5) + .30 * (fluff - .5) + .10 * shaft)[:, None]; col = mix(col, col * 1.32, edge * .55 * (rnd[:, 1] * .6 + .4)); g = .75 + .25 * tip; face, beak = hd * sstep(.355, .40, z + (y - .92) * .3), hd * sstep(.475, .50, z)
        sc = reptile(c, lambda R: np.full(len(R), .0055), .16, .7, None, 3); h = np.where(bare > .5, sc[0], h); col = mix(col, hexl('8b8578'), face * .85); leg_c = mix(hexl('b98a3a'), hexl('6e4c1f'), fbm(P, 30)); col = mix(col, leg_c, limb * .9); bc = mix(np.tile(hexl('c4a04c'), (len(P), 1)), hexl('3d4a38'), sstep(.60, .66, z)); bc = mix(bc, hexl('1d1a16'), sstep(.665, .71, z) * .8); col = mix(col, bc, beak * .95); h = h * (1 - beak * .9)
        mouth = hd * sstep(.45, .47, z) * np.where(c['jaw'] > .5, sstep(.6, .9, N[:, 1]), sstep(-.7, -.92, N[:, 1])); c2 = finish(c, col, h, g * (1 - bare) + bare * sc[1], rnd, sc[3] * bare, .82, mouth); return c2[0], c2[1], c2[2] * (1 - beak * .5)
    return B.spec('dodo', 1.1, .0042, 5200, paint, (hexl('d99a34'), hexl('5a2a0a'), .34), jaw_tris=300, relax=8, detail=lambda P: 1 + .9 * sstep(.27, .34, P[:, 2]) * sstep(.8, .86, P[:, 1]))


# ------------------------------------------------------------------ Pteranodon, wings spread
def ptera():
    B = Body()
    B.tube([[0, 1.06, -.86, .012, .012, .012], [0, 1.09, -.60, .055, .055, .055], [0, 1.13, -.30, .115, .105, .115], [0, 1.19, .08, .155, .135, .175], [0, 1.24, .38, .145, .14, .185], [0, 1.33, .60, .088, .095, .11], [0, 1.45, .79, .066, .072, .078], [0, 1.55, .95, .060, .064, .066], [0, 1.61, 1.08, .058, .062, .056]], False, nu=32, sub=7)
    B.tube([[0, 1.61, 1.0, .056, .062, .056], [0, 1.635, 1.13, .072, .078, .050], [0, 1.615, 1.30, .050, .060, .032], [0, 1.575, 1.58, .031, .040, .020], [0, 1.53, 1.90, .019, .024, .012], [0, 1.495, 2.18, .006, .007, .005]], False, nu=22)
    B.tube([[0, 1.63, 1.26, .020, .035, .04], [0, 1.74, .98, .020, .062, .07], [0, 1.85, .68, .015, .048, .055], [0, 1.93, .36, .006, .014, .014]], False, nu=16, ref=(1, 0, 0))
    B.tube([[0, 1.582, 1.10, .040, .010, .030], [0, 1.555, 1.38, .031, .018, .024], [0, 1.518, 1.74, .019, .016, .015], [0, 1.488, 2.12, .006, .004, .005]], False, B.jaw, nu=16)
    B.eye([.0655, 1.655, 1.175], .0165, [.93, .1, .3], lid=.4)
    leg(B, [.095, 1.06, -.40], [.165, .74, -.17], [.15, .37, -.47], [.15, .035, -.36], ((.06, .08, .085), (.030, .032, .038), (.022, .022, .024)), 4, .13, .03, spread=.45)
    S, E, W0, M, T = [np.array(q, float) for q in ([.13, 1.29, .36], [.52, 1.33, .10], [1.02, 1.37, .52], [2.08, 1.43, .14], [3.25, 1.40, -.86])]; L = lambda a, b, u: a + (b - a) * u
    arm = [[.06, 1.27, .36, .07, .07, .075], [*S, .066, .062, .070], [*L(S, E, .5), .050, .046, .052], [*E, .036, .036, .038], [*L(E, W0, .4), .034, .032, .036], [*W0, .034, .032, .034], [*L(W0, M, .5), .021, .020, .021], [*M, .017, .016, .017], [*L(M, T, .5), .010, .010, .010], [*T, .005, .005, .005]]; B.tube(arm, ref=(0, 0, 1), nu=14, sub=6)
    for i, dz in enumerate((.0, .035, .07)): a = W0 + [-.03 + dz * .4, -.01, .02]; B.tube([[*a, .013, .013, .013], [*(a + [dz, -.02, .07]), .011, .011, .011], [*(a + [dz * 1.4, -.05, .12]), .008, .008, .008]], nu=8, sub=3); q = a + [dz * 1.4, -.05, .12]; B._f = getattr(B, '_f', []) + [q]
    # membrane: from the wing bones back to the hip and ankle, plus the small sail ahead of the elbow
    LE = np.array([S + [-.03, 0, 0], L(S, E, .5), E, L(E, W0, .5), W0, L(W0, M, .33), L(W0, M, .66), M, L(M, T, .33), L(M, T, .66), T]); TE = np.array([[.09, 1.09, -.55], [.16, 1.06, -.66], [.34, 1.10, -.62], [.60, 1.18, -.52], [.90, 1.25, -.46], [1.25, 1.32, -.48], [1.62, 1.37, -.56], [2.02, 1.40, -.68], [2.46, 1.405, -.79], [2.88, 1.40, -.86], [3.26, 1.40, -.875]])
    def sheet(A, C, nu, nv, sag, th=.0035):
        from dino_core import catmull
        a, c = [np.stack([np.interp(np.linspace(0, len(q) - 1, nu), np.arange(len(q)), q[:, k]) for k in range(3)], 1) for q in (A, C)]; V, F = [], []
        for s in (1, -1):
            for i in range(nu):
                for k in range(nv): u = k / (nv - 1); p = a[i] + (c[i] - a[i]) * u; p = p + [0, sag * np.sin(u * np.pi) * np.linalg.norm(c[i] - a[i]) + s * th * (1.0 if 0 < k < nv - 1 else .5), 0]; V.append(p)
        q = lambda s, i, k: (0 if s > 0 else nu * nv) + i * nv + k
        for i in range(nu - 1):
            for k in range(nv - 1): F += [(q(1, i, k), q(1, i + 1, k), q(1, i + 1, k + 1)), (q(1, i, k), q(1, i + 1, k + 1), q(1, i, k + 1)), (q(-1, i, k), q(-1, i + 1, k + 1), q(-1, i + 1, k)), (q(-1, i, k), q(-1, i, k + 1), q(-1, i + 1, k + 1))]
        for i in range(nu - 1): F += [(q(1, i, nv - 1), q(1, i + 1, nv - 1), q(-1, i + 1, nv - 1)), (q(1, i, nv - 1), q(-1, i + 1, nv - 1), q(-1, i, nv - 1)), (q(1, i, 0), q(-1, i + 1, 0), q(1, i + 1, 0)), (q(1, i, 0), q(-1, i, 0), q(-1, i + 1, 0))]
        V, F = np.array(V), np.array(F); up = np.cross(V[F[0, 1]] - V[F[0, 0]], V[F[0, 2]] - V[F[0, 0]])[1]; return V, F if up > 0 else F[:, ::-1]
    main = sheet(LE, TE, 46, 13, .035); front = sheet(np.array([[.07, 1.36, .58], [.35, 1.36, .56], [.70, 1.37, .55], [1.0, 1.37, .535]]), np.array([S, L(S, E, .7), L(E, W0, .35), W0]), 12, 4, .01); mem = [*both(main), *both(front)]
    common(B, [[0, 1.10, -.5], [0, 1.09, -.58], [0, 1.08, -.66], [0, 1.07, -.73], [0, 1.065, -.8], [0, 1.06, -.86]], [.08, .06, .05, .04, .03, .02], ([0, 1.14, -.25], [0, 1.16, .0]), ([0, 1.18, .1], [0, 1.24, .42]), ([0, 1.31, .55], [0, 1.44, .77]), ([0, 1.45, .79], [0, 1.58, 1.0]), ([0, 1.61, 1.06], [0, 1.55, 1.8]), ([0, 1.588, 1.11], [0, 1.5, 2.0]), (.16, .19, .10, .08, .09)); leg_bones(B)
    B.bone('arm', S, E, .08, 'chest', True); B.bone('fore', E, W0, .06, 'arm', True); B.bone('wing', W0, M, .05, 'fore', True); B.bone('tip', M, T, .035, 'wing', True)
    for q in B._f: B.spike([q, q + [.0, -.004, .03], q + [0, -.035, .048]], .009, .001, 'fore', CLAW('14110f', '4a3c2e', q, q + [0, -.035, .048]), nu=6, sub=3)
    def mw(V):
        out = {}; X = np.abs(V[:, 0]); z = V[:, 2]
        for sx, t in ((1, '_l'), (-1, '_r')):
            on = (V[:, 0] * sx > 0); lead = np.interp(X, LE[:, 0], LE[:, 2]); tr = np.interp(X, TE[:, 0], TE[:, 2]); back = np.clip((lead - z) / np.maximum(lead - tr, .02), 0, 1); hang = back * sstep(.75, .15, X); a = sstep(.08, .22, X) * (1 - sstep(.42, .62, X)); f = sstep(.42, .62, X) * (1 - sstep(.92, 1.14, X)); w = sstep(.92, 1.14, X) * (1 - sstep(1.94, 2.22, X)); tp = sstep(1.94, 2.22, X); ch = np.clip(1 - a - f - w - tp, 0, 1)
            out['arm' + t] = on * a * (1 - hang); out['fore' + t] = on * f * (1 - hang * .7); out['wing' + t] = on * w; out['tip' + t] = on * tp; out['chest'] = out.get('chest', 0) + on * ch * (1 - hang); out['hips'] = out.get('hips', 0) + on * (hang * (ch + a) * .75 + hang * .7 * f); out['thigh' + t] = on * hang * (ch + a) * .25
        s = sum(out.values()); return {k: q / np.maximum(s, 1e-6) for k, q in out.items()}
    B.relief = []
    def paint(c):
        P, N = c['P'], c['N']; x, y, z = P.T; m = c['mem']; hd = c['W']('head') + c['jaw']; h, g, rnd, w = reptile(c, lambda Q: np.full(len(Q), .011), .10, .8, None); fuzz = fbm(P * [2.5, 2.5, .7], 60, 2); h = h * .35 + (fuzz - .5) * .004 * (1 - hd)
        col = mix(np.tile(hexl('b9ab92'), (len(P), 1)), hexl('4a4038'), sstep(-.5, .6, N[:, 1] + (fbm(P, 6) - .5) * .7)) * (.7 + .6 * fuzz[:, None]); X = np.abs(x); lead = np.interp(X, LE[:, 0], LE[:, 2]); tr = np.interp(X, TE[:, 0], TE[:, 2]); u = np.clip((lead - z) / np.maximum(lead - tr, .02), 0, 1)
        fib = np.sin((u + X * .05) * 90 + (fbm(P, 5) - .5) * 4) * .5 + .5; vein = 1 - sstep(0, .10, np.abs(fbm(P * [1, 1, .55], 7, 4) - .5) * 2); mc = mix(np.tile(hexl('8a6a52'), (len(P), 1)), hexl('3b2c26'), sstep(.55, 1.05, u + (fbm(P, 3, 6) - .5) * .5)); mc = mix(mc, hexl('5a4238'), sstep(1.2, 3.2, X) * .7); band = sstep(.2, .7, np.sin(X * 6.5 + u * 1.5 + (fbm(P, 2, 8) - .5) * 3)); mc = mix(mc, hexl('2c211d'), band * .45 * sstep(.2, .8, u)); mc = mix(mc, hexl('6d2f27'), vein * .5) * (.88 + .24 * fib[:, None]); col = mix(col, mc, m); h = h * (1 - m) + m * (fib * .0012 + vein * .0022)
        cr = hd * sstep(1.70, 1.76, y + (z - .98) * -.02) * sstep(1.2, 1.0, z); col = mix(col, mix(np.tile(hexl('c9511f'), (len(P), 1)), hexl('e8b03c'), sstep(.75, .45, z)), np.clip(cr, 0, 1) * .85); bk = hd * sstep(1.22, 1.36, z); col = mix(col, mix(np.tile(hexl('c9a55a'), (len(P), 1)), hexl('5a3a24'), sstep(1.5, 2.1, z)), bk * .85); h = h * (1 - bk * .9)
        mouth = hd * sstep(1.2, 1.26, z) * np.where(c['jaw'] > .5, sstep(.6, .9, N[:, 1]), sstep(-.7, -.92, N[:, 1])); return finish(c, col, h, g * (1 - m) + m, rnd, w * (1 - m), .78 - .16 * m, mouth)
    sp = B.spec('ptera', 6.5, .0085, 6500, paint, (hexl('b8641c'), hexl('3a1606'), .4), jaw_tris=400, detail=lambda P: 1 + 1.0 * sstep(.95, 1.1, P[:, 2]) * (np.abs(P[:, 0]) < .2)); sp['skins'].append(dict(parts=mem, voxel=.01, tris=1e9, raw=True, weights=mw)); return sp


SPECIES = dict(raptor=raptor, rex=rex, trike=trike, para=para, bronto=bronto, dodo=dodo, ptera=ptera)
if __name__ == '__main__':
    a = sys.argv[1:]; size = int(a.pop()) if a and a[-1].isdigit() else 2048; os.makedirs(OUT, exist_ok=True)
    for n in (SPECIES if a == ['all'] else a): build(SPECIES[n](), os.path.join(OUT, n + '.glb'), size)
