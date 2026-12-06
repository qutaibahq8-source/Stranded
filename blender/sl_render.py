"""Cycles CPU preview renders of the exported GLBs."""
import math
import os

import addon_utils
import bpy
from mathutils import Vector

from sl_core import mat, reset_scene, scene, V


def enable_cycles():
    try:
        addon_utils.enable('cycles', default_set=True, persistent=True)
    except Exception:
        pass


def import_glb(path, offset=(0, 0, 0), rot_z=0.0):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    for r in roots:
        r.location = V(r.location) + V(offset)
        r.rotation_mode = 'XYZ'
        r.rotation_euler.z += math.radians(rot_z)
    return {o.name: o for o in new}


def setup(res=(1280, 720), samples=32, sun_elev=38, sun_az=-35, strength=2.6, sky=True):
    enable_cycles()
    sc = scene()
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = samples
    try:
        sc.cycles.use_adaptive_sampling = True
    except Exception:
        pass
    try:
        sc.cycles.use_denoising = True
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = False
    try:
        sc.view_settings.view_transform = 'AgX'
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    world = bpy.data.worlds.get('preview_world') or bpy.data.worlds.new('preview_world')
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    nt.links.new(bg.outputs[0], out.inputs[0])
    ok = False
    if sky:
        try:
            st = nt.nodes.new('ShaderNodeTexSky')
            for t in ('MULTIPLE_SCATTERING', 'SINGLE_SCATTERING', 'HOSEK_WILKIE'):
                try:
                    st.sky_type = t
                    break
                except Exception:
                    continue
            try:
                st.sun_elevation = math.radians(sun_elev)
                st.sun_rotation = math.radians(sun_az + 180)
            except Exception:
                pass
            nt.links.new(st.outputs[0], bg.inputs[0])
            bg.inputs[1].default_value = 0.16
            ok = True
        except Exception:
            ok = False
    if not ok:
        bg.inputs[0].default_value = (0.55, 0.7, 0.9, 1.0)
        bg.inputs[1].default_value = 0.8
    sun_d = bpy.data.lights.new('sun', 'SUN')
    sun_d.energy = strength
    sun_d.angle = math.radians(1.5)
    sun_d.color = (1.0, 0.95, 0.88)
    sun = bpy.data.objects.new('sun', sun_d)
    sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(90 - sun_elev), 0, math.radians(sun_az))
    return sc


def ground(size=80, color='#c8b48e', z=0.0, rough=0.95, name='ground'):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, z))
    g = bpy.context.active_object
    g.name = name
    g.data.materials.append(mat(name + '_mat', color, 0.0, rough))
    return g


def camera(loc, target, lens=40):
    cd = bpy.data.cameras.new('cam')
    cd.lens = lens
    cd.clip_end = 2000
    cam = bpy.data.objects.new('cam', cd)
    scene().collection.objects.link(cam)
    cam.location = loc
    d = V(target) - V(loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene().camera = cam
    return cam


def render(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc = scene()
    sc.render.filepath = path
    sc.render.image_settings.file_format = 'PNG'
    bpy.ops.render.render(write_still=True)
    return path
