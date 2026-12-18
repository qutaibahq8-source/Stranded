"""STRANDED vegetation toolkit (shared by blender/veg_*.py).

Geometry is generated with numpy directly in three.js / glTF space (metres, +Y up, front = +Z) and written
with a tiny GLB writer (external, shared textures; exact COLOR_0 wind data; MASK alpha).  Blender (bpy 5.3,
Cycles CPU) is only used to *render* texture atlases from high-detail procedural geometry and impostors.

Coordinate helpers:  three (x, y, z)  <->  blender (x, -z, y)
UV convention: glTF (u right, v DOWN from the top-left of the image).
Normal maps: glTF / OpenGL convention (+X = +u, +Y = image up).
"""
import json
import math
import os
import struct
import sys

import numpy as np

ROOT = '/home/user/stranded'
OUT = ROOT + '/web/assets/veg'
SRC = ROOT + '/assets_src/veg'
TEX_SRC = SRC + '/tex'
RENDER_TMP = SRC + '/_render'
for _d in (OUT, SRC, RENDER_TMP):
    os.makedirs(_d, exist_ok=True)

TAU = math.pi * 2


def srgb2lin(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(np.asarray(c, dtype=np.float64), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def rgb255(r, g, b):
    """sRGB 0..255 -> linear tuple."""
    return tuple(float(x) for x in srgb2lin(np.array([r, g, b]) / 255.0))


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x, dtype=np.float64) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def normalize(v, axis=-1):
    v = np.asarray(v, dtype=np.float64)
    n = np.linalg.norm(v, axis=axis, keepdims=True)
    return v / np.maximum(n, 1e-12)


# ---------------------------------------------------------------------------------------------
# mesh builder (three.js space)
# ---------------------------------------------------------------------------------------------
class MB:
    """Accumulates triangles with per-vertex position / normal / uv / colour(RGBA)."""

    def __init__(self):
        self.P, self.N, self.UV, self.C, self.I = [], [], [], [], []
        self.n = 0

    def add(self, P, I, UV=None, C=None, N=None, weld_normals=True, orient=True, face=None):
        P = np.asarray(P, dtype=np.float64).reshape(-1, 3)
        I = np.asarray(I, dtype=np.int64).reshape(-1, 3)
        if face is not None and len(I):
            fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
            fl = (fn @ np.asarray(face, dtype=np.float64)) < 0
            I = I.copy()
            I[fl] = I[fl][:, ::-1]
        k = len(P)
        UV = np.zeros((k, 2)) if UV is None else np.asarray(UV, dtype=np.float64).reshape(-1, 2)
        C = np.tile([0, 0, 0, 1.0], (k, 1)) if C is None else np.asarray(C, dtype=np.float64).reshape(-1, 4)
        if N is None:
            N = vertex_normals(P, I, weld=weld_normals)
        N = normalize(np.asarray(N, dtype=np.float64).reshape(-1, 3))
        if orient and len(I):
            fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
            vn = N[I[:, 0]] + N[I[:, 1]] + N[I[:, 2]]
            flip = (fn * vn).sum(1) < 0
            I = I.copy()
            I[flip] = I[flip][:, ::-1]
        self.P.append(P); self.N.append(N); self.UV.append(UV); self.C.append(C)
        self.I.append(I + self.n)
        self.n += k
        return self

    def grid(self, P, UV, C=None, N=None, flip=False, closed_u=False, face=None):
        """P: (rows, cols, 3) grid -> quads split into triangles."""
        P = np.asarray(P, dtype=np.float64)
        R, Cn = P.shape[:2]
        idx = np.arange(R * Cn).reshape(R, Cn)
        a = idx[:-1, :-1].ravel(); b = idx[:-1, 1:].ravel(); c = idx[1:, 1:].ravel(); d = idx[1:, :-1].ravel()
        if flip:
            I = np.concatenate([np.stack([a, c, b], 1), np.stack([a, d, c], 1)])
        else:
            I = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])
        Cc = None if C is None else np.asarray(C).reshape(-1, 4)
        Nn = None if N is None else np.asarray(N).reshape(-1, 3)
        return self.add(P.reshape(-1, 3), I, np.asarray(UV).reshape(-1, 2), Cc, Nn, face=face)

    def extend(self, other):
        a = other.arrays()
        if a is not None:
            P, N, UV, C, I = a
            self.add(P, I, UV, C, N, orient=False)
        return self

    def arrays(self):
        if not self.P:
            return None
        return (np.concatenate(self.P), np.concatenate(self.N), np.concatenate(self.UV),
                np.concatenate(self.C), np.concatenate(self.I))

    @property
    def tris(self):
        return int(sum(len(i) for i in self.I))


def vertex_normals(P, I, weld=True):
    P = np.asarray(P, dtype=np.float64)
    fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])  # area weighted
    if weld:
        key = np.round(P / 1e-4).astype(np.int64)
        _, inv = np.unique(key, axis=0, return_inverse=True)
        inv = inv.ravel()
        acc = np.zeros((inv.max() + 1, 3))
        for j in range(3):
            np.add.at(acc, inv[I[:, j]], fn)
        N = acc[inv]
    else:
        N = np.zeros_like(P)
        for j in range(3):
            np.add.at(N, I[:, j], fn)
    bad = np.linalg.norm(N, axis=1) < 1e-12
    N[bad] = (0, 1, 0)
    return normalize(N)


def transform(P, M):
    P = np.asarray(P, dtype=np.float64)
    return P @ M[:3, :3].T + M[:3, 3]


def rot_axis(axis, ang):
    axis = normalize(np.asarray(axis, dtype=np.float64))
    x, y, z = axis
    c, s = math.cos(ang), math.sin(ang)
    C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def frames_along(pts, up=(0, 1, 0)):
    """Parallel-transport frames (T, N, B) along a polyline (k,3)."""
    pts = np.asarray(pts, dtype=np.float64)
    T = np.gradient(pts, axis=0)
    T = normalize(T)
    up = np.asarray(up, dtype=np.float64)
    ref = up if abs(np.dot(T[0], up)) < 0.95 else np.array([1.0, 0, 0])
    N0 = normalize(np.cross(np.cross(T[0], ref), T[0]))
    Ns = [N0]
    for i in range(1, len(pts)):
        n = Ns[-1] - np.dot(Ns[-1], T[i]) * T[i]
        Ns.append(normalize(n))
    Nn = np.array(Ns)
    B = np.cross(T, Nn)
    return T, Nn, B


def tube(mb, pts, radii, sides, uv_u=(0.0, 1.0), uv_v=None, colors=None, cap_end=False, ellipse=None,
         up=(0, 1, 0), twist=0.0, rad_fn=None):
    """Generalised tube along pts (k,3) with per-ring radii. uv_u: (u0, u1) around; uv_v: (k,) v per ring.
    colors: (k,4) per ring. rad_fn(ring_index, angle_array) -> radius multipliers (for bumps)."""
    pts = np.asarray(pts, dtype=np.float64)
    k = len(pts)
    T, Nn, B = frames_along(pts, up)
    ang = np.linspace(0, TAU, sides + 1)
    P = np.zeros((k, sides + 1, 3)); NR = np.zeros((k, sides + 1, 3))
    for i in range(k):
        a = ang + twist * i
        r = radii[i] * (rad_fn(i, a) if rad_fn else 1.0)
        ex, ey = (1, 1) if ellipse is None else ellipse
        d = np.outer(np.cos(a) * ex, Nn[i]) + np.outer(np.sin(a) * ey, B[i])
        P[i] = pts[i] + d * np.asarray(r).reshape(-1, 1)
        NR[i] = normalize(d)
    # slope-correct normals for taper
    dr = np.gradient(np.asarray(radii, dtype=np.float64))
    seg = np.linalg.norm(np.gradient(pts, axis=0), axis=1)
    slope = -dr / np.maximum(seg, 1e-6)
    NR = normalize(NR + slope[:, None, None] * T[:, None, :])
    u = np.linspace(uv_u[0], uv_u[1], sides + 1)
    vv = np.linspace(0, 1, k) if uv_v is None else np.asarray(uv_v)
    UV = np.stack(np.broadcast_arrays(u[None, :], vv[:, None]), -1)
    C = None if colors is None else np.repeat(np.asarray(colors)[:, None, :], sides + 1, 1)
    mb.grid(P, UV, C, NR, flip=True)
    return P


# ---------------------------------------------------------------------------------------------
# GLB writer
# ---------------------------------------------------------------------------------------------
class GLB:
    def __init__(self):
        self.j = {'asset': {'version': '2.0', 'generator': 'STRANDED blender/veg_*.py'},
                  'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'accessors': [],
                  'bufferViews': [], 'buffers': [], 'materials': [], 'textures': [], 'images': [],
                  'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497},
                               {'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}]}
        self.bin = bytearray()
        self._tex = {}
        self._img = {}
        self.ext = set()

    def _view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin += data
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            bv['target'] = target
        self.j['bufferViews'].append(bv)
        return len(self.j['bufferViews']) - 1

    def accessor(self, arr, typ, normalized=False, target=34962, minmax=False):
        arr = np.ascontiguousarray(arr)
        comp = {np.dtype('float32'): 5126, np.dtype('uint8'): 5121, np.dtype('uint16'): 5123,
                np.dtype('uint32'): 5125}[arr.dtype]
        bv = self._view(arr.tobytes(), target)
        acc = {'bufferView': bv, 'componentType': comp, 'count': int(arr.shape[0]), 'type': typ}
        if normalized:
            acc['normalized'] = True
        if minmax:
            acc['min'] = [float(x) for x in arr.min(0)]
            acc['max'] = [float(x) for x in arr.max(0)]
        self.j['accessors'].append(acc)
        return len(self.j['accessors']) - 1

    def texture(self, uri, clamp=False):
        key = (uri, clamp)
        if key in self._tex:
            return self._tex[key]
        if uri not in self._img:
            mime = 'image/webp' if uri.endswith('.webp') else 'image/png' if uri.endswith('.png') else 'image/jpeg'
            self.j['images'].append({'uri': uri, 'mimeType': mime, 'name': uri})
            self._img[uri] = len(self.j['images']) - 1
        src = self._img[uri]
        t = {'sampler': 1 if clamp else 0, 'name': uri}
        if uri.endswith('.webp'):
            t['extensions'] = {'EXT_texture_webp': {'source': src}}
            self.ext.add('EXT_texture_webp')
        else:
            t['source'] = src
        self.j['textures'].append(t)
        self._tex[key] = len(self.j['textures']) - 1
        return self._tex[key]

    def material(self, name, base=None, normal=None, mr=None, ao=None, color=(1, 1, 1, 1), rough=0.8, metal=0.0,
                 mask=False, cutoff=0.5, double=False, normal_scale=1.0, clamp=False, extras=None):
        pbr = {'baseColorFactor': list(color), 'metallicFactor': metal, 'roughnessFactor': rough}
        if base:
            pbr['baseColorTexture'] = {'index': self.texture(base, clamp)}
        if mr:
            pbr['metallicRoughnessTexture'] = {'index': self.texture(mr, clamp)}
        m = {'name': name, 'pbrMetallicRoughness': pbr}
        if normal:
            m['normalTexture'] = {'index': self.texture(normal, clamp), 'scale': normal_scale}
        if ao:
            m['occlusionTexture'] = {'index': self.texture(ao, clamp), 'strength': 1.0}
        if mask:
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = cutoff
        if double:
            m['doubleSided'] = True
        if extras:
            m['extras'] = extras
        self.j['materials'].append(m)
        return len(self.j['materials']) - 1

    def mesh(self, name, prims):
        """prims: list of (MB, material_index)."""
        out = []
        for mb, mi in prims:
            a = mb.arrays()
            if a is None:
                continue
            P, N, UV, C, I = a
            attrs = {'POSITION': self.accessor(P.astype(np.float32), 'VEC3', minmax=True),
                     'NORMAL': self.accessor(normalize(N).astype(np.float32), 'VEC3'),
                     'TEXCOORD_0': self.accessor(UV.astype(np.float32), 'VEC2'),
                     'COLOR_0': self.accessor(np.clip(np.round(C * 255), 0, 255).astype(np.uint8), 'VEC4',
                                              normalized=True)}
            it = np.uint16 if len(P) < 65536 else np.uint32
            ind = self.accessor(I.ravel().astype(it), 'SCALAR', target=34963)
            out.append({'attributes': attrs, 'indices': ind, 'material': mi, 'mode': 4})
        self.j['meshes'].append({'name': name, 'primitives': out})
        return len(self.j['meshes']) - 1

    def node(self, name, mesh=None, children=None, translation=None, rotation=None, scale=None, extras=None,
             root=False):
        n = {'name': name}
        if mesh is not None:
            n['mesh'] = mesh
        if children:
            n['children'] = children
        if translation is not None:
            n['translation'] = [float(x) for x in translation]
        if rotation is not None:
            n['rotation'] = [float(x) for x in rotation]
        if scale is not None:
            n['scale'] = [float(x) for x in scale]
        if extras:
            n['extras'] = extras
        self.j['nodes'].append(n)
        idx = len(self.j['nodes']) - 1
        if root:
            self.j['scenes'][0]['nodes'].append(idx)
        return idx

    def write(self, path):
        j = dict(self.j)
        for k in ('textures', 'images', 'materials'):
            if not j[k]:
                j.pop(k)
        if self.ext:
            j['extensionsUsed'] = sorted(self.ext)
            j['extensionsRequired'] = sorted(self.ext)
        while len(self.bin) % 4:
            self.bin.append(0)
        j['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(j, separators=(',', ':')).encode()
        while len(js) % 4:
            js += b' '
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, total))
            f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
            f.write(struct.pack('<II', len(self.bin), 0x004E4942)); f.write(self.bin)
        return total


def mb_bounds(*mbs):
    P = np.concatenate([m.arrays()[0] for m in mbs if m.arrays() is not None])
    return P.min(0), P.max(0)


# ---------------------------------------------------------------------------------------------
# image post-processing
# ---------------------------------------------------------------------------------------------
def load_png(path):
    from PIL import Image
    im = Image.open(path)
    a = np.asarray(im).astype(np.float64)
    mx = 65535.0 if a.max() > 255 or im.mode in ('I;16', 'I;16B', 'I') else 255.0
    if im.mode in ('RGBA', 'RGB', 'LA', 'L'):
        mx = 255.0
    a = a / mx
    if a.ndim == 2:
        a = a[..., None]
    if a.shape[2] == 3:
        a = np.concatenate([a, np.ones(a.shape[:2] + (1,))], 2)
    return a


def downsample2(img):
    h, w = img.shape[:2]
    return img[:h // 2 * 2, :w // 2 * 2].reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3))


def dilate_rgb(rgb, alpha, iters=None):
    """Push-pull fill: extend colours of covered pixels (alpha>0) into transparent areas (avoids mip fringes)."""
    h, w = alpha.shape
    wgt = (alpha > 0.02).astype(np.float64)
    levels = []
    c = rgb * wgt[..., None]
    ww = wgt.copy()
    while min(c.shape[:2]) > 1:
        levels.append((c, ww))
        if c.shape[0] % 2 or c.shape[1] % 2:
            break
        c = downsample2(c) * 4
        ww = downsample2(ww[..., None])[..., 0] * 4
    # pull back up
    cur = c / np.maximum(ww[..., None], 1e-9)
    for c, ww in reversed(levels):
        up = np.repeat(np.repeat(cur, 2, 0), 2, 1)[:c.shape[0], :c.shape[1]]
        if up.shape[:2] != c.shape[:2]:
            pad = np.zeros(c.shape[:2] + (rgb.shape[2],))
            pad[:up.shape[0], :up.shape[1]] = up
            up = pad
        known = ww > 1e-9
        cur = np.where(known[..., None], c / np.maximum(ww[..., None], 1e-9), up)
    out = np.where(wgt[..., None] > 0, rgb, cur)
    return out


def save_image(arr, path, quality=88, alpha=None, lossless=False):
    """arr float (H,W,3) 0..1 (already encoded: sRGB for colour, raw for data). alpha optional (H,W)."""
    from PIL import Image
    a8 = np.clip(np.round(arr * 255), 0, 255).astype(np.uint8)
    if alpha is not None:
        al = np.clip(np.round(alpha * 255), 0, 255).astype(np.uint8)
        im = Image.fromarray(np.dstack([a8, al]), 'RGBA')
    else:
        im = Image.fromarray(a8, 'RGB')
    if path.endswith('.webp'):
        im.save(path, 'WEBP', quality=quality, method=6, lossless=lossless, alpha_quality=100, exact=False)
    elif path.endswith('.png'):
        im.save(path, 'PNG', optimize=True)
    else:
        im.save(path, 'JPEG', quality=quality, optimize=True, progressive=True, subsampling=0 if quality >= 90 else 2)
    return os.path.getsize(path)


def encode_normals(n):
    """unit normals (H,W,3) -> 0..1 encoding."""
    return np.clip(normalize(n) * 0.5 + 0.5, 0, 1)


# ---------------------------------------------------------------------------------------------
# INDEX.json helpers (each generator merges its own entries)
# ---------------------------------------------------------------------------------------------
INDEX_PATH = OUT + '/INDEX.json'


def index_update(entries, meta=None):
    try:
        with open(INDEX_PATH) as f:
            idx = json.load(f)
    except Exception:
        idx = {}
    idx.setdefault('assets', {})
    for k, v in entries.items():   # merge per asset (impostor / doc keys written by other scripts survive)
        idx['assets'].setdefault(k, {}).update(v)
    if meta:
        for k, v in meta.items():
            if isinstance(v, dict) and isinstance(idx.get(k), dict):
                idx[k].update(v)
            else:
                idx[k] = v
    idx['assets'] = dict(sorted(idx['assets'].items()))
    with open(INDEX_PATH, 'w') as f:
        json.dump(idx, f, indent=1)


def glb_tris(mbs):
    return int(sum(m.tris for m in mbs))
