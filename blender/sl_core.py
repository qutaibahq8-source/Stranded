"""STRANDED asset library: scene reset, materials, bmesh primitives, objects, export.

Conventions (see ARCHITECTURE.md):
  * meters, Blender Z-up, model FRONT faces Blender -Y  (-> glTF/Three.js +Z)
  * a model's LEFT side is Blender +X
  * every object is built in world coordinates, then its origin is moved to its pivot
"""
import math
import random
import warnings

import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

warnings.filterwarnings("ignore", category=DeprecationWarning)

V = Vector
TAU = math.pi * 2.0


# ---------------------------------------------------------------------------
# scene
# ---------------------------------------------------------------------------
def reset_scene():
    """Remove every datablock that could collide with names of the next asset."""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.curves, bpy.data.cameras,
                 bpy.data.lights, bpy.data.images, bpy.data.textures, bpy.data.node_groups):
        for b in list(coll):
            try:
                coll.remove(b)
            except Exception:
                pass
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    random.seed(1943)


def scene():
    return bpy.context.scene


# ---------------------------------------------------------------------------
# colour & materials
# ---------------------------------------------------------------------------
def _s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexcol(h, a=1.0):
    h = h.lstrip('#')
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (_s2l(r), _s2l(g), _s2l(b), a)


def mat(name, color, metallic=0.0, roughness=0.5, emission=None, strength=1.0,
        alpha=1.0, double=False, spec=0.5):
    """Principled-BSDF-only material (glTF safe). color is '#rrggbb' or linear tuple."""
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(bsdf.outputs[0], out.inputs[0])
    col = hexcol(color) if isinstance(color, str) else tuple(color)
    bsdf.inputs['Base Color'].default_value = col
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    try:
        bsdf.inputs['Specular IOR Level'].default_value = spec
    except KeyError:
        pass
    if emission is not None:
        ec = hexcol(emission) if isinstance(emission, str) else tuple(emission)
        bsdf.inputs['Emission Color'].default_value = ec
        bsdf.inputs['Emission Strength'].default_value = strength
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            m.blend_method = 'BLEND'
    m.use_backface_culling = not double
    m.diffuse_color = col
    m.roughness = roughness
    m.metallic = metallic
    return m


# ---------------------------------------------------------------------------
# temp-bmesh primitives (each returns a fresh bmesh centred on the origin)
# ---------------------------------------------------------------------------
def _finish(tb, recalc=True):
    if recalc and len(tb.faces):
        bmesh.ops.recalc_face_normals(tb, faces=list(tb.faces))
    return tb


def t_box(sx, sy, sz, bevel=0.0, seg=1):
    tb = bmesh.new()
    bmesh.ops.create_cube(tb, size=1.0)
    for v in tb.verts:
        v.co = V((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if bevel > 0.0:
        bmesh.ops.bevel(tb, geom=list(tb.edges) + list(tb.verts), offset=bevel, segments=seg,
                        profile=0.5, affect='EDGES', clamp_overlap=True)
    return _finish(tb)


def t_cyl(r1, r2, depth, seg=16, caps=True, bevel=0.0):
    """Cylinder/cone along Z, centred."""
    tb = bmesh.new()
    bmesh.ops.create_cone(tb, cap_ends=caps, cap_tris=False, segments=seg,
                          radius1=r1, radius2=r2, depth=depth)
    if bevel > 0.0 and caps:
        rim = [e for e in tb.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6
               and abs(abs(e.verts[0].co.z) - depth / 2) < 1e-6]
        bmesh.ops.bevel(tb, geom=rim, offset=bevel, segments=1, profile=0.5,
                        affect='EDGES', clamp_overlap=True)
    return _finish(tb)


def t_sphere(r, u=16, v=10, scale=(1, 1, 1)):
    tb = bmesh.new()
    bmesh.ops.create_uvsphere(tb, u_segments=u, v_segments=v, radius=r)
    for vv in tb.verts:
        vv.co = V((vv.co.x * scale[0], vv.co.y * scale[1], vv.co.z * scale[2]))
    return _finish(tb)


def t_ico(r, sub=1, scale=(1, 1, 1), jitter=0.0, rng=None):
    tb = bmesh.new()
    bmesh.ops.create_icosphere(tb, subdivisions=sub, radius=r)
    rng = rng or random
    for vv in tb.verts:
        j = 1.0 + (rng.uniform(-jitter, jitter) if jitter else 0.0)
        vv.co = V((vv.co.x * scale[0] * j, vv.co.y * scale[1] * j, vv.co.z * scale[2] * j))
    return _finish(tb)


def t_loft(rings, cap0=True, cap1=True, closed=True, recalc=True):
    """Bridge consecutive rings of points. A ring of length 1 is an apex (triangle fan)."""
    tb = bmesh.new()
    vr = [[tb.verts.new(V(p)) for p in ring] for ring in rings]
    for i in range(len(vr) - 1):
        a, b = vr[i], vr[i + 1]
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            n = len(b)
            for j in range(n if closed else n - 1):
                tb.faces.new([a[0], b[j], b[(j + 1) % n]])
            continue
        if len(b) == 1:
            n = len(a)
            for j in range(n if closed else n - 1):
                tb.faces.new([a[(j + 1) % n], a[j], b[0]])
            continue
        n = len(a)
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n
            tb.faces.new([a[j], a[j2], b[j2], b[j]])
    if closed:
        if cap0 and len(vr[0]) > 2:
            tb.faces.new(list(reversed(vr[0])))
        if cap1 and len(vr[-1]) > 2:
            tb.faces.new(vr[-1])
    return _finish(tb, recalc)


def t_lathe(profile, seg=24, axis='Z', cap0=False, cap1=False):
    """Revolve [(radius, height)] around an axis. Radius 0 collapses to an apex."""
    rings = []
    for r, h in profile:
        if r <= 1e-6:
            rings.append([_axis_pt(0, 0, h, axis)])
            continue
        ring = []
        for i in range(seg):
            a = TAU * i / seg
            ring.append(_axis_pt(math.cos(a) * r, math.sin(a) * r, h, axis))
        rings.append(ring)
    return t_loft(rings, cap0=cap0, cap1=cap1)


def _axis_pt(a, b, h, axis):
    if axis == 'Z':
        return (a, b, h)
    if axis == 'Y':
        return (a, h, b)
    return (h, a, b)


def ellipse_ring(cx, cy, cz, rx, rz, n=12, axis='Y', phase=0.0, power=2.0):
    """Ring perpendicular to `axis`. power>2 gives superellipse (boxier)."""
    pts = []
    for i in range(n):
        a = TAU * i / n + phase
        c, s = math.cos(a), math.sin(a)
        e = 2.0 / power
        x = math.copysign(abs(c) ** e, c) * rx
        z = math.copysign(abs(s) ** e, s) * rz
        if axis == 'Y':
            pts.append((cx + x, cy, cz + z))
        elif axis == 'Z':
            pts.append((cx + x, cy + z, cz))
        else:
            pts.append((cx, cy + x, cz + z))
    return pts


def frames_along(points, up_hint=V((0, 0, 1))):
    """Parallel-transport frames (T, N, B) along a polyline."""
    pts = [V(p) for p in points]
    n = len(pts)
    tans = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tans.append(t.normalized())
    nrm = up_hint - tans[0] * up_hint.dot(tans[0])
    if nrm.length < 1e-4:
        nrm = V((1, 0, 0)) - tans[0] * tans[0].x
    nrm.normalize()
    frames = []
    for i in range(n):
        t = tans[i]
        nrm = (nrm - t * nrm.dot(t))
        if nrm.length < 1e-6:
            nrm = t.orthogonal()
        nrm.normalize()
        b = t.cross(nrm).normalized()
        frames.append((t, nrm, b))
    return pts, frames


def t_tube(points, radii, seg=8, cap0=True, cap1=True, ellipse=(1.0, 1.0), up_hint=V((0, 0, 1)),
           twist=0.0, ring_fn=None):
    """Sweep a circle/ellipse along a polyline. radii: float or list per point."""
    pts, frames = frames_along(points, up_hint)
    if not isinstance(radii, (list, tuple)):
        radii = [radii] * len(pts)
    rings = []
    for i, (p, (t, nrm, b)) in enumerate(zip(pts, frames)):
        r = radii[i]
        if r <= 1e-6:
            rings.append([p])
            continue
        ring = []
        tw = twist * i / max(1, len(pts) - 1)
        for k in range(seg):
            a = TAU * k / seg + tw
            rr = r * (ring_fn(i, k) if ring_fn else 1.0)
            ring.append(p + (nrm * math.cos(a) * ellipse[0] + b * math.sin(a) * ellipse[1]) * rr)
        rings.append(ring)
    return t_loft(rings, cap0=cap0, cap1=cap1)


def t_rod(p0, p1, r0, r1=None, seg=8, caps=True):
    r1 = r0 if r1 is None else r1
    return t_tube([p0, p1], [r0, r1], seg=seg, cap0=caps, cap1=caps)


def t_prism(poly2d, depth, plane='XZ', bevel=0.0, seg=1):
    """Extrude a 2-D polygon. plane 'XZ' extrudes along Y (centred), 'YZ' along X, 'XY' along Z."""
    tb = bmesh.new()
    half = depth / 2.0

    def P(u, v, w):
        if plane == 'XZ':
            return V((u, w, v))
        if plane == 'YZ':
            return V((w, u, v))
        return V((u, v, w))
    a = [tb.verts.new(P(u, v, -half)) for u, v in poly2d]
    b = [tb.verts.new(P(u, v, half)) for u, v in poly2d]
    n = len(poly2d)
    tb.faces.new(a)
    tb.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        tb.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(tb, faces=list(tb.faces))
    if bevel > 0:
        bmesh.ops.bevel(tb, geom=list(tb.edges) + list(tb.verts), offset=bevel, segments=seg,
                        profile=0.5, affect='EDGES', clamp_overlap=True)
    return _finish(tb)


def t_text(text, size=0.3, align='CENTER', extrude=0.0, resolution=2):
    """Real mesh text (Blender built-in font). Lies in the XY plane, reading +X, up +Y."""
    font = bpy.data.fonts.get('Bfont Regular') or bpy.data.fonts.load('<builtin>')
    cu = bpy.data.curves.new('tmp_text', 'FONT')
    cu.body = text
    cu.font = font
    cu.size = size
    cu.extrude = extrude
    cu.resolution_u = resolution
    cu.align_x = align
    cu.align_y = 'CENTER'
    ob = bpy.data.objects.new('tmp_text', cu)
    scene().collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    tb = bmesh.new()
    tb.from_mesh(me)
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.curves.remove(cu)
    bpy.data.meshes.remove(me)
    bmesh.ops.triangulate(tb, faces=list(tb.faces))
    return tb


# ---------------------------------------------------------------------------
# mesh builder
# ---------------------------------------------------------------------------
def xform(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """rot in degrees (XYZ euler)."""
    r = Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()
    s = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    return Matrix.Translation(V(loc)) @ r @ s


def look_matrix(p0, p1, roll_up=V((0, 0, 1))):
    """Matrix whose local Z points from p0 to p1, origin at p0."""
    d = (V(p1) - V(p0))
    z = d.normalized()
    x = roll_up.cross(z)
    if x.length < 1e-5:
        x = V((1, 0, 0)).cross(z)
    x.normalize()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = V(p0)
    return m


class MB:
    """Accumulates temp bmeshes into one object mesh with material slots."""

    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def add(self, tb, m, matrix=None, loc=None, rot=None, scale=None, free=True):
        if matrix is None:
            matrix = xform(loc or (0, 0, 0), rot or (0, 0, 0), scale or (1, 1, 1))
        idx = self.mi(m)
        vmap = {}
        for v in tb.verts:
            vmap[v] = self.bm.verts.new(matrix @ v.co)
        flip = matrix.to_3x3().determinant() < 0
        for f in tb.faces:
            vs = [vmap[v] for v in f.verts]
            if flip:
                vs.reverse()
            try:
                nf = self.bm.faces.new(vs)
            except ValueError:
                continue
            nf.material_index = idx
        if free:
            tb.free()
        return self

    def recolor(self, fn):
        """fn(face_center_world, face_normal, current_mat) -> material or None (keep)."""
        self.bm.normal_update()
        for f in self.bm.faces:
            cur = self.mats[f.material_index]
            m = fn(f.calc_center_median(), f.normal, cur)
            if m is not None and m is not cur:
                f.material_index = self.mi(m)

    def tri_count(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)


def world_loc(ob):
    if ob is None:
        return V((0, 0, 0))
    return ob.location.copy() + world_loc(ob.parent)


def make_obj(name, mb, origin=(0, 0, 0), parent=None, smooth_angle=35.0, flat=False,
             vcol=None):
    """Turn an MB into an object whose origin is `origin` (world space).

    vcol: optional fn(world_co, normal) -> (r,g,b) linear multiplier written to colour attribute 'Col'.
    """
    bm = mb.bm
    o = V(origin)
    bm.normal_update()
    if vcol is not None:
        layer = bm.verts.layers.float_color.new('Col')
        for v in bm.verts:
            c = vcol(v.co.copy(), v.normal.copy())
            if not isinstance(c, (tuple, list)):
                c = (c, c, c)
            v[layer] = (min(1.0, max(0.0, c[0])), min(1.0, max(0.0, c[1])), min(1.0, max(0.0, c[2])), 1.0)
    for v in bm.verts:
        v.co -= o
    thr = math.radians(smooth_angle)
    for f in bm.faces:
        f.smooth = not flat
    if not flat:
        for e in bm.edges:
            ang = e.calc_face_angle(None)
            if ang is None or ang > thr:
                e.smooth = False
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mb.mats:
        me.materials.append(m)
    if vcol is not None and 'Col' in me.color_attributes:
        me.color_attributes.active_color = me.color_attributes['Col']
        try:
            me.color_attributes.render_color_index = me.color_attributes.active_color_index
        except Exception:
            pass
    ob = bpy.data.objects.new(name, me)
    scene().collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
        ob.location = o - world_loc(parent)
    else:
        ob.location = o
    return ob


def empty(name, pos, parent=None, size=0.1):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_type = 'PLAIN_AXES'
    ob.empty_display_size = size
    scene().collection.objects.link(ob)
    p = V(pos)
    if parent is not None:
        ob.parent = parent
        ob.location = p - world_loc(parent)
    else:
        ob.location = p
    return ob


def single(name, tb, m, origin=(0, 0, 0), parent=None, matrix=None, **kw):
    mb = MB()
    mb.add(tb, m, matrix=matrix)
    return make_obj(name, mb, origin=origin, parent=parent, **kw)


# ---------------------------------------------------------------------------
# stats / export
# ---------------------------------------------------------------------------
def scene_tris():
    n = 0
    for ob in scene().objects:
        if ob.type == 'MESH':
            n += sum(len(p.vertices) - 2 for p in ob.data.polygons)
    return n


def export(glb_path, fbx_path):
    bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(
        filepath=glb_path, export_format='GLB', use_selection=False,
        export_apply=True, export_yup=True, export_animations=False, export_extras=False,
        export_cameras=False, export_lights=False, export_draco_mesh_compression_enable=False,
        export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_materials='EXPORT', export_texcoords=True, export_normals=True,
        export_tangents=False)
    if fbx_path:
        bpy.ops.export_scene.fbx(
            filepath=fbx_path, use_selection=False, object_types={'EMPTY', 'MESH'},
            apply_unit_scale=True, apply_scale_options='FBX_SCALE_ALL',
            axis_forward='-Z', axis_up='Y', bake_space_transform=False,
            mesh_smooth_type='FACE', use_mesh_modifiers=True, add_leaf_bones=False,
            colors_type='SRGB', path_mode='AUTO')
