"""Creature sculptor. A species is a set of swept tubes (body, limbs, toes), lumps and grooves in metres (+z forward, y up).
Blender fuses them into one skin (voxel remesh), which is relaxed, given muscle relief, reduced and unwrapped; every texel
then gets its own position on the animal, so scales, wrinkles and markings are painted in 3-D and have no seams.
Output: a skinned .glb with colour, normal and roughness maps and joints whose rest rotation is zero."""
import io, json, struct
import bpy
import numpy as np
from scipy.spatial import cKDTree
from scipy import sparse
from scipy import ndimage
from PIL import Image

rng = np.random.default_rng(7)
norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
sstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


# ------------------------------------------------------------------ shapes
def catmull(K, sub):
    K = np.asarray(K, float); n = len(K); out = []
    for i in range(n - 1):
        a, b, c, d = K[max(0, i - 1)], K[i], K[i + 1], K[min(n - 1, i + 2)]
        for s in range(sub):
            t = s / sub; out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(K[-1]); return np.array(out)


def sweep(rings, nu=28, sub=6, cap=True, ref=(1.0, 0, 0)):
    """rings: [x, y, z, half width, reach on the up side, reach on the down side, squareness]. Up = tangent x side (side ~ +x)."""
    R = catmull([list(r) + [1.0] * (7 - len(r)) for r in rings], sub); C = R[:, :3]; R[:, 3:6] = np.maximum(R[:, 3:6], 0.002)
    T = norm(np.gradient(C, axis=0)); X = np.asarray(ref, float); S = norm(X - (T @ X)[:, None] * T); U = np.cross(T, S)
    a = np.arange(nu) / nu * 2 * np.pi; ca, sa = np.cos(a), np.sin(a); P = []
    for i in range(len(R)):
        w, u, d, e = R[i, 3:7]; p = np.sign(ca) * np.abs(ca) ** e * w; q = np.sign(sa) * np.abs(sa) ** e * np.where(sa > 0, u, d); P.append(C[i] + p[:, None] * S[i] + q[:, None] * U[i])
    V = np.concatenate(P); m = len(R); F = []
    for i in range(m - 1):
        for j in range(nu): k = (j + 1) % nu; A, B, c, D = i * nu + j, i * nu + k, (i + 1) * nu + k, (i + 1) * nu + j; F += [(A, B, c), (A, c, D)]
    if cap:
        n0 = len(V); V = np.vstack([V, C[0] - T[0] * R[0, 3] * 0.4, C[-1] + T[-1] * R[-1, 3] * 0.4])
        for j in range(nu): k = (j + 1) % nu; F += [(n0, k, j), (n0 + 1, (m - 1) * nu + j, (m - 1) * nu + k)]
    return V, np.array(F)


def ellipsoid(c, r, rot=None, n=18):
    th = np.linspace(0, np.pi, n + 1)[1:-1]; ph = np.arange(2 * n) / (2 * n) * 2 * np.pi
    V = np.array([[np.sin(t) * np.cos(p), np.cos(t), np.sin(t) * np.sin(p)] for t in th for p in ph] + [[0, 1, 0], [0, -1, 0]]); m = 2 * n; F = []
    for i in range(len(th) - 1):
        for j in range(m): k = (j + 1) % m; F += [(i * m + j, i * m + k, (i + 1) * m + k), (i * m + j, (i + 1) * m + k, (i + 1) * m + j)]
    t, b = len(V) - 2, len(V) - 1; L = (len(th) - 1) * m
    for j in range(m): k = (j + 1) % m; F += [(t, k, j), (b, L + j, L + k)]
    V = V * np.asarray(r); F = np.array(F)[:, ::-1]
    if rot is not None: V = V @ euler(rot).T
    return V + np.asarray(c), F


def euler(r):
    x, y, z = r; cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z)
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])


def mirror(VF): V, F = VF; V = V * [-1, 1, 1]; return V, F[:, ::-1]


def cat(L):
    V, F, o = [], [], 0
    for v, f in L: V.append(v); F.append(np.asarray(f) + o); o += len(v)
    return np.concatenate(V), np.concatenate(F)


def horn(pts, r0, r1, nu=9, sub=5, flat=1.0, power=1.0, **k):
    """tapering spike or claw through points"""
    n = len(pts); return sweep([[*p, (r0 + (r1 - r0) * (i / (n - 1)) ** power) * flat, r0 + (r1 - r0) * (i / (n - 1)) ** power, r0 + (r1 - r0) * (i / (n - 1)) ** power] for i, p in enumerate(pts)], nu, sub, **k)


# ------------------------------------------------------------------ Blender steps
def to_obj(name, V, F):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], [tuple(int(i) for i in f) for f in F]); me.update(); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob


def evaluated(ob):
    dg = bpy.context.evaluated_depsgraph_get(); e = ob.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles()
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); F = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('vertices', F); e.to_mesh_clear(); return V.reshape(-1, 3), F.reshape(-1, 3)


def remesh(V, F, voxel):
    ob = to_obj('r', V, F); m = ob.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel; m.adaptivity = 0; out = evaluated(ob); bpy.data.objects.remove(ob); return biggest(*out)


def biggest(V, F):
    n = len(V); A = sparse.coo_matrix((np.ones(len(F) * 2), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])), (n, n)); k, lab = sparse.csgraph.connected_components(A, False)
    keep = np.bincount(lab) > 0.02 * n; vk = keep[lab]; mp = np.cumsum(vk) - 1; F = F[vk[F].all(1)]; return V[vk], mp[F]


def decimate(V, F, tris):
    if len(F) <= tris: return V, F
    ob = to_obj('d', V, F); m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = tris / len(F); out = evaluated(ob); bpy.data.objects.remove(ob); return out


def charts(V, F, dirs=6, it=14, small=60):
    """group faces into a few large patches that each look one way, so the texture has few seams"""
    n = len(F); E = np.sort(np.r_[F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]], 1); f = np.tile(np.arange(n), 3); o = np.lexsort((E[:, 1], E[:, 0])); E, f = E[o], f[o]; same = np.nonzero((E[1:] == E[:-1]).all(1))[0]; a, b = f[same], f[same + 1]
    A = sparse.coo_matrix((np.ones(len(a) * 2), (np.r_[a, b], np.r_[b, a])), (n, n)).tocsr(); fn = norm(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])); D = np.array([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], float); S = np.maximum(fn @ D.T, 0) ** 2 * [1, 1, .9, .9, .55, .55]
    B = sparse.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    for _ in range(it): S = 0.4 * S + 0.6 * (B @ S)
    lab = S.argmax(1)
    for _ in range(6):
        k = lab[a] == lab[b]; G = sparse.coo_matrix((np.ones(k.sum()), (a[k], b[k])), (n, n)); m, comp = sparse.csgraph.connected_components(G, False); cnt = np.bincount(comp); tiny = cnt[comp] < small
        if not tiny.any(): break
        votes = np.zeros((m, 6)); x = comp[a] != comp[b]; np.add.at(votes, (comp[a[x]], lab[b[x]]), 1); np.add.at(votes, (comp[b[x]], lab[a[x]]), 1); lab = np.where(tiny & (votes[comp].sum(1) > 0), votes[comp].argmax(1), lab)
    k = lab[a] == lab[b]; return sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(k.sum()), (a[k], b[k])), (n, n)), False)


def unwrap(V, F, margin=0.003, detail=None, cuts=()):
    """uv per corner. detail(P) -> how much finer than average the texture should be at P"""
    m, comp = charts(V, F)
    if len(cuts):                                   # long animals pack badly in one piece: part the side patches at the tail root and the neck
        z = V[F].mean(1)[:, 2]; cnt = np.bincount(comp); comp = comp * 8 + np.where(cnt[comp] > .03 * len(F), np.digitize(z, cuts), 0); comp = np.unique(comp, return_inverse=True)[1].reshape(-1); m = comp.max() + 1
    ob = to_obj('u', V, F); me = ob.data; bpy.context.view_layer.objects.active = ob; ob.select_set(True); own = {}
    for fi, f in enumerate(F):
        for k in range(3): e = (min(f[k], f[(k + 1) % 3]), max(f[k], f[(k + 1) % 3])); own.setdefault(e, []).append(comp[fi])
    for e in me.edges: a, b = e.vertices; c = own.get((min(a, b), max(a, b)), []); e.use_seam = bool(len(c) != 2 or c[0] != c[1])
    U = bpy.ops.uv; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); U.unwrap(method='ANGLE_BASED', margin=0.0); U.select_all(action='SELECT'); U.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
    L = me.uv_layers.active.data; uv = np.empty(len(F) * 6, np.float32); L.foreach_get('uv', uv); uv = uv.reshape(-1, 3, 2)
    if detail is not None:
        d = detail(V[F].mean(1)); q = np.bincount(comp, d, m) / np.bincount(comp, minlength=m); uv = uv * q[comp][:, None, None]; L.foreach_set('uv', uv.astype(np.float32).ravel())
    bpy.ops.object.mode_set(mode='EDIT'); U.select_all(action='SELECT'); U.pack_islands(rotate=True, margin_method='FRACTION', margin=margin, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(F) * 6, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); bpy.data.objects.remove(ob); print('charts', m, flush=True); return uv.reshape(-1, 3, 2)


def adjacency(V, F):
    n = len(V); i = np.r_[F[:, 0], F[:, 1], F[:, 2]]; j = np.r_[F[:, 1], F[:, 2], F[:, 0]]; A = sparse.coo_matrix((np.ones(len(i) * 2), (np.r_[i, j], np.r_[j, i])), (n, n)).tocsr(); A.data[:] = 1; return sparse.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A


def relax(V, F, it, mask=None, lam=0.55, mu=-0.57):
    A = adjacency(V, F); m = 1 if mask is None else mask[:, None]
    for _ in range(it):
        V = V + lam * m * (A @ V - V); V = V + mu * m * (A @ V - V)
    return V


def vnormals(V, F):
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.zeros_like(V)
    for k in range(3): np.add.at(N, F[:, k], fn)
    return norm(N)


def seg_dist(P, a, b):
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; t = np.clip(((P - a) @ d) / max(d @ d, 1e-9), 0, 1); return np.linalg.norm(P - a - t[:, None] * d, axis=1), t


# ------------------------------------------------------------------ noise
_perm = np.random.default_rng(3).random((64, 64, 64)).astype(np.float32)
def noise(P, f=1.0, o=0.0):
    p = P * f + o; i = np.floor(p).astype(int); t = p - i; t = t * t * (3 - 2 * t); g = lambda a, b, c: _perm[(i[:, 0] + a) & 63, (i[:, 1] + b) & 63, (i[:, 2] + c) & 63]; L = lambda a, b, k: a + (b - a) * t[:, k]
    return L(L(L(g(0, 0, 0), g(1, 0, 0), 0), L(g(0, 1, 0), g(1, 1, 0), 0), 1), L(L(g(0, 0, 1), g(1, 0, 1), 0), L(g(0, 1, 1), g(1, 1, 1), 0), 1), 2)
def fbm(P, f=1.0, o=0.0, n=4): return sum(noise(P, f * 2.03 ** k, o + k * 7.7) * 0.5 ** k for k in range(n)) / sum(0.5 ** k for k in range(n))


# ------------------------------------------------------------------ texture space
def raster(uv, size):
    """texel -> (triangle, barycentrics)"""
    tri = np.full((size, size), -1, np.int32); bar = np.zeros((size, size, 3), np.float32); Q = uv.copy(); Q[..., 0] *= size; Q[..., 1] = (1 - Q[..., 1]) * size
    for t in range(len(Q)):
        a, b, c = Q[t]; x0, y0 = np.maximum(np.floor(Q[t].min(0) - 0.5).astype(int), 0); x1, y1 = np.minimum(np.ceil(Q[t].max(0) + 0.5).astype(int), size)
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9 or x1 <= x0 or y1 <= y0: continue
        X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5); u = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den; v = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den; w = 1 - u - v
        ok = (u > -1e-4) & (v > -1e-4) & (w > -1e-4); yy, xx = np.nonzero(ok); tri[yy + y0, xx + x0] = t; bar[yy + y0, xx + x0] = np.stack([u[ok], v[ok], w[ok]], 1)
    return tri, bar


def spread(img, mask):
    """fill the gutters from the nearest painted texel"""
    idx = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True); return img[idx[0], idx[1]]


def cells(P, size_at, seed=1, lloyd=3):
    """blue-noise scales: centres scattered with a local spacing, relaxed over the texels. Returns d1, d2, cell id, spacing"""
    r = np.random.default_rng(seed); s = size_at(P); area = None; prob = 1 / s ** 2; prob /= prob.sum()
    tree = cKDTree(P[r.choice(len(P), min(len(P), 60000), replace=False)]); dens = tree.query(P[r.choice(len(P), 4000)], k=2)[0][:, 1]; texarea = (dens.mean() * 2) ** 2 * min(len(P), 60000) / len(P)
    n = int(texarea * np.sum(1 / s ** 2) * 1.15); n = min(n, len(P) // 12); C = P[r.choice(len(P), n, p=prob, replace=False)]
    for _ in range(lloyd):
        lab = cKDTree(C).query(P, workers=3)[1]; cnt = np.bincount(lab, minlength=n).astype(float); C2 = np.stack([np.bincount(lab, P[:, k], n) for k in range(3)], 1) / np.maximum(cnt, 1)[:, None]; C = np.where(cnt[:, None] > 0, C2, C)
    d, lab = cKDTree(C).query(P, k=2, workers=3); return d[:, 0], d[:, 1], lab[:, 0], n


def feathers(P, N, T, size_at, seed=1, width=.52, length=1.9, k=9):
    """shingled contour feathers: every texel belongs to the feather lying on top. T is the way they point.
    Returns u (0 root .. 1 tip), q (-1..1 across the vane), feather id, count"""
    d1, d2, lab, n = cells(P, size_at, seed, 3); cnt = np.maximum(np.bincount(lab, minlength=n), 1)[:, None]; mean = lambda A: np.stack([np.bincount(lab, A[:, i], n) for i in range(3)], 1) / cnt
    C, Tc, s = mean(P), norm(mean(T)), size_at(P); r = np.random.default_rng(seed + 5); Tc = norm(Tc + r.normal(size=(n, 3)) * .10); Sc = norm(np.cross(mean(N), Tc)); jit = r.random(n) * .35; idx = cKDTree(C).query(P, k=k, workers=3)[1]
    wob = (noise(P, 420, 2) - .5) * .16 + (noise(P, 1100, 5) - .5) * .10; bu, bq, bi = np.full(len(P), -9.0), np.zeros(len(P)), lab.copy()
    for j in range(k):
        i = idx[:, j]; D = P - C[i]; u = ((D * Tc[i]).sum(1) / s + .75) / length + jit[i] * .3 + wob * .5; q = (D * Sc[i]).sum(1) / (s * width) + wob; w = np.sqrt(np.clip(1 - np.clip((u - .45) / .55, 0, 1) ** 2.4, 0, 1)); ok = (u > -.3) & (u < 1) & (np.abs(q) < w) & (u > bu); bu, bq, bi = np.where(ok, u, bu), np.where(ok, q / np.maximum(w, .05), bq), np.where(ok, i, bi)
    return np.where(bu < -1, 0, bu), bq, bi, n


# ------------------------------------------------------------------ skin weights
def weights(V, F, bones, it=8, sharp=2.1):
    W = np.zeros((len(V), len(bones)))
    for i, b in enumerate(bones):
        d, t = seg_dist(V, b['a'], b['b']); r = b['r'] if np.isscalar(b['r']) else b['r'][0] + (b['r'][1] - b['r'][0]) * t; W[:, i] = np.exp(-(np.maximum(0, d / r - 0.55) * sharp) ** 2) * b.get('gain', 1.0)
        if b.get('side'): W[:, i] *= sstep(-0.35, 0.35, V[:, 0] * b['side'] / b.get('sw', b['r'] if np.isscalar(b['r']) else b['r'][0]))
        if b.get('only') is not None: W[:, i] *= b['only'](V)
    miss = W.sum(1) < 1e-5
    if miss.any():
        D = np.stack([seg_dist(V[miss], b['a'], b['b'])[0] / np.max(b['r']) for b in bones], 1); W[miss, D.argmin(1)] = 1
    W /= W.sum(1, keepdims=True); A = adjacency(V, F)
    for _ in range(it): W = 0.5 * W + 0.5 * (A @ W)
    return W


def top4(W):
    J = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, J, 1); w /= w.sum(1, keepdims=True); q = np.floor(w * 255 + 0.5).astype(int); q[:, 0] += 255 - q.sum(1); J = np.where(q > 0, J, 0); return J.astype(np.uint8), q.astype(np.uint8)


# ------------------------------------------------------------------ GLB
def webp(img, q): b = io.BytesIO(); Image.fromarray(img).save(b, 'WEBP', quality=q, method=6); return b.getvalue()


class GLB:
    def __init__(s): s.bin = bytearray(); s.j = dict(asset=dict(version='2.0', generator='stranded dino_core'), scene=0, scenes=[], nodes=[], meshes=[], accessors=[], bufferViews=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987)], skins=[], extensionsUsed=['EXT_texture_webp', 'KHR_mesh_quantization'], extensionsRequired=['EXT_texture_webp', 'KHR_mesh_quantization'])
    def view(s, b, target=None, stride=None):
        while len(s.bin) % 4: s.bin.append(0)
        v = dict(buffer=0, byteOffset=len(s.bin), byteLength=len(b)); s.bin += b
        if target: v['target'] = target
        if stride: v['byteStride'] = stride
        s.j['bufferViews'].append(v); return len(s.j['bufferViews']) - 1
    def acc(s, a, kind, normalized=False, target=34962, mm=False):
        ct = {np.dtype('float32'): 5126, np.dtype('uint8'): 5121, np.dtype('int8'): 5120, np.dtype('uint16'): 5123, np.dtype('uint32'): 5125}[a.dtype]; n = len(a); raw = a
        stride = None
        if a.ndim == 2 and a.dtype.itemsize * a.shape[1] % 4: w = -(-a.dtype.itemsize * a.shape[1] // 4) * 4 // a.dtype.itemsize; raw = np.zeros((n, w), a.dtype); raw[:, :a.shape[1]] = a; stride = w * a.dtype.itemsize
        d = dict(bufferView=s.view(raw.tobytes(), target, stride), componentType=ct, count=n, type=kind)
        if normalized: d['normalized'] = True
        if mm: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
        s.j['accessors'].append(d); return len(s.j['accessors']) - 1
    def tex(s, data): s.j['images'].append(dict(bufferView=s.view(data), mimeType='image/webp')); s.j['textures'].append(dict(sampler=0, extensions=dict(EXT_texture_webp=dict(source=len(s.j['images']) - 1)))); return len(s.j['textures']) - 1
    def prim(s, P, N, F, mat, J, W, uv=None, col=None):
        at = dict(POSITION=s.acc(P.astype(np.float32), 'VEC3', mm=True), NORMAL=s.acc(np.clip(np.round(N * 127), -127, 127).astype(np.int8), 'VEC3', True), JOINTS_0=s.acc(J, 'VEC4'), WEIGHTS_0=s.acc(W, 'VEC4', True))
        if uv is not None: at['TEXCOORD_0'] = s.acc(np.clip(np.round(uv * 65535), 0, 65535).astype(np.uint16), 'VEC2', True)
        if col is not None: at['COLOR_0'] = s.acc(np.c_[np.clip(np.round(col * 255), 0, 255), np.full(len(col), 255)].astype(np.uint8), 'VEC4', True)
        F = F.astype(np.uint16 if len(P) < 65535 else np.uint32); return dict(attributes=at, indices=s.acc(F.ravel(), 'SCALAR', target=34963), material=mat)
    def save(s, path):
        while len(s.bin) % 4: s.bin.append(0)
        s.j['buffers'] = [dict(byteLength=len(s.bin))]; js = json.dumps(s.j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(s.bin)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(s.bin), 0x004E4942) + bytes(s.bin))


def eye_texture(iris, iris2, slit=0.16, size=128):
    y, x = np.mgrid[0:size, 0:size] / size; th = y * np.pi; ph = x * 2 * np.pi; r = th / (np.pi * 0.5)   # pole = centre of the pupil
    f = 0.5 + 0.5 * np.sin(ph * 23 + np.sin(ph * 7) * 2); irr = np.clip(r / 0.62, 0, 1); c = np.asarray(iris)[None, None] * (1 - irr[..., None] * 0.55) + np.asarray(iris2)[None, None] * (irr[..., None] ** 2) * 0.6; c = c * (0.72 + 0.4 * f[..., None])
    px, py = r * np.cos(ph), r * np.sin(ph); pup = (px / max(slit, 1e-3)) ** 2 + (py / 0.42) ** 2 < 1; c[pup] = 0.004; c[r > 0.62] = [0.05, 0.035, 0.025]; c = np.where(((r > 0.56) & (r <= 0.62))[..., None], c * 0.25, c)
    return (np.clip(c, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)


# ------------------------------------------------------------------ build
def build(sp, path, size=2048):
    """sp: species module-like dict, see dino_species.py"""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    skins = []
    for grp in sp['skins']:                      # the body, then the lower jaw
        V, F = cat(grp['parts']); raw = grp.get('raw')
        if not raw: V, F = remesh(V, F, grp['voxel']); V = relax(V, F, grp.get('relax', 14))
        N = vnormals(V, F)
        if sp.get('relief') and not raw:                       # muscles, tendons, folds
            h = np.zeros(len(V))
            for a, b, r, d in sp['relief']:
                for sx in ([1, -1] if abs(a[0]) + abs(b[0]) > 1e-6 else [1]): q = np.array([sx, 1, 1]); dd, _ = seg_dist(V, np.array(a) * q, np.array(b) * q); h += d * np.exp(-(dd / r) ** 2)
            V = V + N * h[:, None]; V = relax(V, F, 3); N = vnormals(V, F)
        Vh, Nh = V, N
        if not raw: V, F = decimate(V, F, grp['tris']); N = Nh[cKDTree(Vh).query(V)[1]]
        skins.append((V, F, N, grp))
    bones = sp['bones']; names = [b['name'] for b in bones]
    allV, allF = cat([(V, F) for V, F, _, _ in skins]); allN = np.concatenate([s[2] for s in skins]); W = []
    for V, F, N, g in skins:
        if g.get('bone'): w = np.zeros((len(V), len(bones))); w[:, names.index(g['bone'])] = 1; W.append(w)
        elif g.get('weights'): w = g['weights'](V); W.append(np.stack([w.get(n, np.zeros(len(V))) for n in names], 1))
        else: W.append(weights(V, F, bones, sp.get('wsmooth', 8)))
    W = np.concatenate(W)
    # occlusion: rays from every vertex
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons([tuple(v) for v in allV], [tuple(int(i) for i in f) for f in allF]); D = norm(np.random.default_rng(5).normal(size=(48, 3))); L = sp['length'] * 0.12; ao = np.zeros(len(allV))
    for i in range(len(allV)):
        d = D * np.sign(D @ allN[i])[:, None]; o = allV[i] + allN[i] * L * 0.01; hit = 0
        for k in range(24):
            r = bvh.ray_cast(tuple(o), tuple(d[k]), L)[3]
            if r is not None: hit += 1 - r / L
        ao[i] = 1 - hit / 24
    ao = 0.5 * ao + 0.5 * (adjacency(allV, allF) @ ao)
    uv = unwrap(allV, allF, sp.get('margin', 0.0025), sp.get('detail'), sp.get('cuts', ())); tri, bar = raster(uv, size); m = tri >= 0; t = tri[m]; b = bar[m]
    lerp = lambda A: sum(A[allF[t, k]] * (b[:, k:k + 1] if A.ndim > 1 else b[:, k]) for k in range(3))
    P = lerp(allV); Nn = norm(lerp(allN)); A = lerp(ao); Wt = lerp(W); jaw = lerp(np.concatenate([np.full(len(s[0]), 1.0 if s[3].get('bone') else 0.0) for s in skins])); mem = lerp(np.concatenate([np.full(len(s[0]), 1.0 if s[3].get('raw') else 0.0) for s in skins]))
    # metres per texel, per triangle
    e1, e2 = allV[allF[:, 1]] - allV[allF[:, 0]], allV[allF[:, 2]] - allV[allF[:, 0]]; ar3 = np.linalg.norm(np.cross(e1, e2), axis=1); d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; aruv = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]) * size * size; mpt = np.sqrt(ar3 / np.maximum(aruv, 1e-9))[t]; mpt = np.clip(mpt, np.percentile(mpt, 2), np.percentile(mpt, 98))
    print(sp['name'], 'tris', len(allF), 'texels', len(t), 'mm/texel %.1f' % (np.median(mpt) * 1000), flush=True)
    ctx = dict(P=P, N=Nn, ao=A, W=lambda *n: sum(Wt[:, names.index(k)] for k in n), jaw=jaw, mem=mem, mpt=mpt, cells=cells, noise=noise, fbm=fbm, sstep=sstep)
    col, height, rough = sp['paint'](ctx)
    H = np.zeros((size, size), np.float32); H[m] = height; H = spread(H, m); M = np.zeros((size, size), np.float32); M[m] = mpt; M = spread(M, m)
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / (2 * M); gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / (2 * M); n = norm(np.stack([-gx, gy, np.ones_like(gx)], -1)); nimg = np.round((n * 0.5 + 0.5) * 255).astype(np.uint8)
    C = np.zeros((size, size, 3), np.float32); C[m] = np.clip(col, 0, 1); C = spread(C, m); C = np.where(C <= 0.0031308, C * 12.92, 1.055 * np.maximum(C, 1e-9) ** (1 / 2.4) - 0.055); cimg = np.round(C * 255).astype(np.uint8)
    R = np.zeros((size, size, 3), np.float32); R[m] = np.stack([0.35 + 0.65 * A, np.clip(rough, 0.05, 1), np.zeros(len(t))], 1); R = spread(R, m); rimg = np.asarray(Image.fromarray(np.round(R * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BOX))
    # split vertices along the uv islands
    key = np.concatenate([allF.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 65535).astype(int)], 1); u, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1); vi = u[:, 0]; suv = u[:, 1:] / 65535; suv = np.c_[suv[:, 0], 1 - suv[:, 1]]; J, w4 = top4(W)
    g = GLB(); g.j['materials'] = [dict(name='skin', pbrMetallicRoughness=dict(baseColorTexture=dict(index=g.tex(webp(cimg, 82))), metallicRoughnessTexture=dict(index=g.tex(webp(rimg, 74)))), normalTexture=dict(index=g.tex(webp(nimg, 82))), occlusionTexture=dict(index=1)), dict(name='hard', pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=0.42)), dict(name='eye', pbrMetallicRoughness=dict(baseColorTexture=dict(index=g.tex(webp(eye_texture(*sp['eye_col']), 90))), metallicFactor=0, roughnessFactor=0.06))]
    prims = [g.prim(allV[vi], allN[vi], inv.reshape(-1, 3), 0, J[vi], w4[vi], uv=suv)]
    # claws, teeth, horns: flat colours per vertex, bound to one bone each
    if sp['hard']:
        HV, HF, HN, HC, HJ, o = [], [], [], [], [], 0
        for (V, F), bone, colf in sp['hard']:
            HV.append(V); HF.append(F + o); HN.append(vnormals(V, F)); HC.append(colf(V) if callable(colf) else np.tile(colf, (len(V), 1))); j = np.zeros((len(V), 4), np.uint8); j[:, 0] = names.index(bone); HJ.append(j); o += len(V)
        HV = np.concatenate(HV); w = np.zeros((len(HV), 4), np.uint8); w[:, 0] = 255; prims.append(g.prim(HV, np.concatenate(HN), np.concatenate(HF), 1, np.concatenate(HJ), w, col=np.concatenate(HC)))
    EV, EF, EN, EU, EJ, o = [], [], [], [], [], 0
    for c, r, look, bone in sp['eyes']:
        n1, n2 = 14, 22; th = np.linspace(0, np.pi, n1 + 1); ph = np.linspace(0, 2 * np.pi, n2 + 1); z = norm(np.asarray(look, float)); x = norm(np.cross([0, 1, 0], z)); y = np.cross(z, x); V = np.array([np.sin(a) * np.cos(q) * x + np.sin(a) * np.sin(q) * y + np.cos(a) * z for a in th for q in ph]); f = []
        for i in range(n1):
            for k in range(n2): a = i * (n2 + 1) + k; f += [(a, a + n2 + 1, a + 1), (a + 1, a + n2 + 1, a + n2 + 2)]
        EV.append(V * r + c); EN.append(V); EF.append(np.array(f) + o); EU.append(np.array([[q / (2 * np.pi), a / np.pi] for a in th for q in ph])); j = np.zeros((len(V), 4), np.uint8); j[:, 0] = names.index(bone); EJ.append(j); o += len(V)
    EV = np.concatenate(EV); w = np.zeros((len(EV), 4), np.uint8); w[:, 0] = 255; prims.append(g.prim(EV, np.concatenate(EN), np.concatenate(EF), 2, np.concatenate(EJ), w, uv=np.concatenate(EU)))
    g.j['meshes'] = [dict(name=sp['name'], primitives=prims)]
    pos = {b['name']: np.asarray(b['a'], float) for b in bones}; nodes = []
    for b in bones: p = b.get('parent'); nodes.append(dict(name=b['name'], translation=[float(x) for x in (pos[b['name']] - (pos[p] if p else 0))]))
    for i, b in enumerate(bones):
        if b.get('parent'): nodes[names.index(b['parent'])].setdefault('children', []).append(i)
    nodes.append(dict(name=sp['name'] + '_mesh', mesh=0, skin=0)); g.j['nodes'] = nodes; ib = np.tile(np.eye(4, dtype=np.float32), (len(bones), 1, 1))
    for i, b in enumerate(bones): ib[i, 3, :3] = -pos[b['name']]
    g.j['skins'] = [dict(joints=list(range(len(bones))), skeleton=0, inverseBindMatrices=g.acc(ib.reshape(-1, 16), 'MAT4', target=None))]; g.j['scenes'] = [dict(nodes=[0, len(bones)])]
    g.save(path); import os; print(sp['name'], 'saved', os.path.getsize(path) // 1024, 'KB', len(allF), 'tris', len(vi), 'verts', flush=True)
