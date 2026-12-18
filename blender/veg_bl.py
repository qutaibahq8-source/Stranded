"""Blender (bpy 5.3) side of the vegetation toolkit: numpy -> mesh, shader node builder, ortho atlas renders."""
import math
import os

import bpy  # noqa: I001  (must precede addon_utils)
import addon_utils
import numpy as np

from veg_common import RENDER_TMP, load_png, normalize

THREADS = int(os.environ.get('VEG_THREADS', '2'))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        addon_utils.enable('cycles', default_set=True, persistent=True)
    except Exception:
        pass


def to_bl(P):
    P = np.asarray(P, dtype=np.float64)
    return np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)


def mesh_obj(name, P, I, UV=None, attrs=None, N=None, mat=None, three_space=True, smooth=True):
    """Create a mesh object. P (n,3), I (m,3). attrs: {name: (n,4) float colour attributes (POINT)}."""
    P = to_bl(P) if three_space else np.asarray(P, dtype=np.float64)
    I = np.asarray(I, dtype=np.int64)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(P))
    me.vertices.foreach_set('co', P.astype(np.float32).ravel())
    me.loops.add(len(I) * 3)
    me.loops.foreach_set('vertex_index', I.astype(np.int32).ravel())
    me.polygons.add(len(I))
    me.polygons.foreach_set('loop_start', np.arange(0, len(I) * 3, 3, dtype=np.int32))
    me.update(calc_edges=True)
    if UV is not None:
        uvl = me.uv_layers.new(name='UVMap')
        uv = np.asarray(UV, dtype=np.float64)[I.ravel()]
        uv = np.stack([uv[:, 0], 1.0 - uv[:, 1]], 1)  # glTF v-down -> blender v-up
        uvl.data.foreach_set('uv', uv.astype(np.float32).ravel())
    for an, av in (attrs or {}).items():
        a = me.color_attributes.new(an, 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.asarray(av, dtype=np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.full(len(I), smooth))
    if N is not None:
        Nb = to_bl(N) if three_space else np.asarray(N)
        me.normals_split_custom_set_from_vertices([tuple(x) for x in normalize(Nb)])
    if mat is not None:
        if isinstance(mat, (list, tuple)):
            for m in mat:
                me.materials.append(m)
        else:
            me.materials.append(mat)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def mb_obj(name, mb, mat=None, extra_attrs=None):
    P, N, UV, C, I = mb.arrays()
    attrs = {'Col': C}
    if extra_attrs:
        attrs.update(extra_attrs)
    return mesh_obj(name, P, I, UV, attrs, N, mat)


# ---------------------------------------------------------------------------------------------
# shader node builder
# ---------------------------------------------------------------------------------------------
class NB:
    def __init__(self, name):
        self.mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self.out = self.nt.nodes.new('ShaderNodeOutputMaterial')

    def _in(self, node, key, val):
        sock = node.inputs[key]
        if isinstance(val, bpy.types.NodeSocket):
            self.nt.links.new(val, sock)
        elif val is not None:
            try:
                sock.default_value = val
            except TypeError:
                if isinstance(val, (int, float)):
                    sock.default_value = (val, val, val, 1.0)[:len(sock.default_value)]
                else:
                    v = list(val) + [1.0] * 4
                    sock.default_value = v[:len(sock.default_value)]

    def node(self, typ, inputs=None, **props):
        n = self.nt.nodes.new(typ)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            self._in(n, k, v)
        return n

    def attr(self, name):
        n = self.node('ShaderNodeAttribute', attribute_name=name, attribute_type='GEOMETRY')
        return n

    def math(self, op, a, b=None, c=None, clamp=False):
        n = self.node('ShaderNodeMath', operation=op, use_clamp=clamp)
        self._in(n, 0, a)
        if b is not None:
            self._in(n, 1, b)
        if c is not None:
            self._in(n, 2, c)
        return n.outputs[0]

    def vmath(self, op, a, b=None, c=None):
        n = self.node('ShaderNodeVectorMath', operation=op)
        self._in(n, 0, a)
        if b is not None:
            self._in(n, 1, b)
        if c is not None:
            self._in(n, 2, c)
        return n.outputs[1] if op in ('DOT_PRODUCT', 'LENGTH', 'DISTANCE') else n.outputs[0]

    def mix(self, a, b, t):
        n = self.node('ShaderNodeMix', data_type='RGBA', blend_type='MIX')
        self._in(n, 'Factor', t)
        self._in(n, 6, a)
        self._in(n, 7, b)
        return n.outputs[2]

    def mul_rgb(self, a, b):
        n = self.node('ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY')
        self._in(n, 'Factor', 1.0)
        self._in(n, 6, a)
        self._in(n, 7, b)
        return n.outputs[2]

    def sep(self, col):
        n = self.node('ShaderNodeSeparateColor')
        self._in(n, 0, col)
        return n.outputs

    def comb(self, r, g, b):
        n = self.node('ShaderNodeCombineColor')
        self._in(n, 0, r); self._in(n, 1, g); self._in(n, 2, b)
        return n.outputs[0]

    def smooth(self, e0, e1, x):
        n = self.node('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        self._in(n, 'Value', x)
        self._in(n, 'From Min', e0)
        self._in(n, 'From Max', e1)
        return n.outputs[0]

    def noise(self, vec=None, scale=5.0, detail=3.0, rough=0.5):
        n = self.node('ShaderNodeTexNoise', inputs={'Scale': scale, 'Detail': detail, 'Roughness': rough})
        if vec is not None:
            self._in(n, 'Vector', vec)
        return n.outputs[0]  # Fac

    def position(self):
        return self.node('ShaderNodeNewGeometry').outputs['Position']

    def emit(self, col):
        e = self.node('ShaderNodeEmission', inputs={'Strength': 1.0})
        self._in(e, 'Color', col)
        self.nt.links.new(e.outputs[0], self.out.inputs[0])
        return self.mat

    def image(self, path, non_color=False, vec=None, interp='Linear', ext='REPEAT'):
        img = bpy.data.images.load(path, check_existing=True)
        if non_color:
            img.colorspace_settings.name = 'Non-Color'
        n = self.node('ShaderNodeTexImage', interpolation=interp, extension=ext)
        n.image = img
        if vec is not None:
            self._in(n, 'Vector', vec)
        return n


def normal_material(height_fn=None, strength=0.6, distance=0.01):
    """Emission of world normal (n*0.5+0.5). height_fn(nb) -> height socket for fine bump detail."""
    nb = NB('_normal_pass')
    geo = nb.node('ShaderNodeNewGeometry')
    n = geo.outputs['Normal']
    if height_fn is not None:
        h = height_fn(nb)
        bump = nb.node('ShaderNodeBump', inputs={'Strength': strength, 'Distance': distance})
        nb._in(bump, 'Height', h)
        nb._in(bump, 'Normal', n)
        n = bump.outputs[0]
    v = nb.vmath('MULTIPLY_ADD', n, (0.5, 0.5, 0.5), (0.5, 0.5, 0.5))
    return nb.emit(v)


def ao_material(distance=0.1, samples=16):
    nb = NB('_ao_pass')
    ao = nb.node('ShaderNodeAmbientOcclusion', samples=samples, inputs={'Distance': distance})
    return nb.emit(nb.comb(ao.outputs['AO'], ao.outputs['AO'], ao.outputs['AO']))


# ---------------------------------------------------------------------------------------------
# render setup
# ---------------------------------------------------------------------------------------------
def cycles(res, samples=16, transparent=True):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = THREADS
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 1
    sc.cycles.diffuse_bounces = 1
    sc.cycles.glossy_bounces = 0
    sc.cycles.transmission_bounces = 0
    sc.cycles.transparent_max_bounces = 8
    sc.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    sc.cycles.filter_width = 1.5
    sc.render.film_transparent = transparent
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.dither_intensity = 0.0
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '8'
    if sc.world is None:
        sc.world = bpy.data.worlds.new('w')
    sc.world.color = (0, 0, 0)
    return sc


def set_view(raw):
    sc = bpy.context.scene
    sc.view_settings.view_transform = 'Raw' if raw else 'Standard'
    try:
        sc.view_settings.look = 'None'
    except Exception:
        pass
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0


def ortho_cam(cx, cy, scale, z=50.0, three_space=False, name='cam'):
    """Camera looking down -Z (blender) at (cx, cy); image right=+X, up=+Y."""
    cd = bpy.data.cameras.new(name)
    cd.type = 'ORTHO'
    cd.ortho_scale = scale
    cd.clip_start = 0.01
    cd.clip_end = 1000
    cam = bpy.data.objects.new(name, cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (cx, cy, z)
    cam.rotation_euler = (0, 0, 0)
    bpy.context.scene.camera = cam
    return cam


def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def render_passes(tag, normal_mat=None, ao_mat=None, ao_samples=16, samples=16):
    """Render albedo (scene materials, sRGB), normal (raw) and optional AO passes. Returns dict of arrays."""
    sc = bpy.context.scene
    vl = bpy.context.view_layer
    res = {}
    sc.cycles.samples = samples
    set_view(False)
    vl.material_override = None
    p = render_to(os.path.join(RENDER_TMP, tag + '_albedo.png'))
    res['albedo'] = load_png(p)
    if normal_mat is not None:
        set_view(True)
        vl.material_override = normal_mat
        p = render_to(os.path.join(RENDER_TMP, tag + '_normal.png'))
        res['normal'] = load_png(p)
    if ao_mat is not None:
        set_view(True)
        vl.material_override = ao_mat
        sc.cycles.samples = ao_samples
        sc.cycles.use_denoising = True
        try:
            sc.cycles.denoiser = 'OPENIMAGEDENOISE'
        except Exception:
            pass
        p = render_to(os.path.join(RENDER_TMP, tag + '_ao.png'))
        res['ao'] = load_png(p)
        sc.cycles.use_denoising = False
    vl.material_override = None
    set_view(False)
    sc.cycles.samples = samples
    return res
