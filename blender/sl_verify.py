"""Re-import every exported GLB, check node names / dimensions / tri budgets, then render previews."""
import importlib
import json
import math
import os
import struct

import bpy
from mathutils import Vector

from sl_core import reset_scene, scene, V
import sl_render


def glb_json(path):
    with open(path, 'rb') as f:
        data = f.read()
    length = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + length].decode('utf-8'))


def bbox(objs):
    bpy.context.view_layer.update()
    lo = V((1e9, 1e9, 1e9))
    hi = V((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != 'MESH':
            continue
        for c in o.bound_box:
            w = o.matrix_world @ V(c)
            lo = V((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = V((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
    return lo, hi


def verify(registry, out_glb, only, stats, tri_limits):
    rows = []
    ok_all = True
    for name, modname, fn, req_attr, checks in registry:
        if only and name not in only:
            continue
        path = os.path.join(out_glb, name + '.glb')
        if not os.path.exists(path):
            rows.append((name, 'MISSING', '', '', ''))
            ok_all = False
            continue
        reset_scene()
        objs = sl_render.import_glb(path)
        mod = importlib.import_module(modname)
        req = getattr(mod, req_attr) if req_attr else []
        missing = [n for n in req if n not in objs]
        lo, hi = bbox(objs.values())
        d = hi - lo
        dims = {'x': d.x, 'y': d.y, 'z': d.z}
        bad = [f'{k}={dims[k]:.2f} not in [{a},{b}]' for k, (a, b) in checks.items() if not (a <= dims[k] <= b)]
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs.values() if o.type == 'MESH')
        if name in tri_limits and tris > tri_limits[name]:
            bad.append(f'tris {tris} > {tri_limits[name]}')
        if name == 'plane':
            js = glb_json(path)
            g = [m for m in js.get('materials', []) if m.get('name') == 'cockpit_glass']
            if not g or g[0].get('alphaMode') != 'BLEND':
                bad.append('cockpit_glass alphaMode != BLEND')
        status = 'OK' if not missing and not bad else 'FAIL'
        ok_all &= status == 'OK'
        kb = os.path.getsize(path) / 1024
        rows.append((name, status, f'{d.x:.2f} x {d.y:.2f} x {d.z:.2f}', f'{tris}', f'{kb:.0f} KB',
                     ('missing ' + ','.join(missing) + ' ' if missing else '') + '; '.join(bad)))
    print('\n[verify] asset            status  size W x L x H (m)       tris    glb      notes')
    for r in rows:
        r = list(r) + [''] * (6 - len(r))
        print(f'[verify] {r[0]:16s} {r[1]:6s}  {r[2]:24s} {r[3]:>6s}  {r[4]:>7s}  {r[5]}')
    print('[verify] ALL OK' if ok_all else '[verify] SOME CHECKS FAILED')
    return ok_all


def render_previews(out_glb, out_dir, samples=32):
    G = lambda n: os.path.join(out_glb, n + '.glb')  # noqa: E731
    os.makedirs(out_dir, exist_ok=True)

    # 1. plane, 3/4 front on a sand bar at the water's edge
    reset_scene()
    sl_render.setup(samples=samples, sun_elev=32, sun_az=-50)
    sl_render.import_glb(G('plane'))
    sl_render.ground(400, '#c9b48c', z=0.0)
    water = sl_render.ground(400, '#1f6f78', z=0.0, rough=0.08, name='water')
    water.location = (0, -215, 0.02)
    sl_render.import_glb(G('palm_a'), offset=(-9, 9, 0), rot_z=40)
    sl_render.import_glb(G('palm_b'), offset=(10, 12, 0), rot_z=-20)
    sl_render.camera((9.5, -12.5, 3.6), (0, -0.8, 2.2), lens=36)
    sl_render.render(os.path.join(out_dir, 'plane_preview.png'))

    # 2. smuggler holding the rifle at the low ready
    reset_scene()
    sl_render.setup(samples=samples, sun_elev=40, sun_az=-30)
    so = sl_render.import_glb(G('smuggler'))
    ro = sl_render.import_glb(G('rifle'))
    bpy.context.view_layer.update()
    sock = so['hand_r_socket'].matrix_world.translation.copy()
    r = ro['rifle']
    r.location = sock
    r.rotation_mode = 'XYZ'
    r.rotation_euler = (math.radians(-55), 0, math.radians(8))
    sl_render.ground(60, '#9a8a6a')
    sl_render.import_glb(G('crate'), offset=(0.9, 0.8, 0), rot_z=15)
    sl_render.import_glb(G('barrel'), offset=(-0.9, 1.0, 0))
    sl_render.camera((2.0, -3.7, 1.25), (0, 0, 0.93), lens=40)
    sl_render.render(os.path.join(out_dir, 'smuggler_preview.png'))

    # 3. props & creatures lineup
    reset_scene()
    sl_render.setup(samples=samples, sun_elev=35, sun_az=-40)
    sl_render.ground(80, '#b9a57f')
    line = [('tent', -5.2, 0), ('workbench', -2.4, 0), ('generator', -0.6, 0), ('barrel', 0.6, 0),
            ('crate', 1.8, 0), ('jerrycan', 2.9, 0), ('boar', 4.2, 30), ('crab', 5.3, 20), ('bush', 6.6, 0),
            ('fern', 7.8, 0)]
    for n, x, rz in line:
        sl_render.import_glb(G(n), offset=(x, 0, 0), rot_z=rz)
    wb = [('pistol', -2.6, -0.2), ('hatchet', -2.1, -0.15), ('torch', -1.7, 0.05)]
    for n, x, y in wb:
        o = sl_render.import_glb(G(n), offset=(x, y, 0.93))
    sp = sl_render.import_glb(G('spear'), offset=(-3.5, -0.9, 0.02))
    bw = sl_render.import_glb(G('bow'), offset=(-0.6, -0.8, 0.03))
    bw['bow'].rotation_euler = (0, math.radians(90), 0)
    sl_render.camera((1.4, -10.5, 3.2), (1.3, 0, 0.55), lens=38)
    sl_render.render(os.path.join(out_dir, 'props_lineup.png'))

    # 4. structures & vegetation
    reset_scene()
    sl_render.setup(samples=samples, sun_elev=28, sun_az=-55)
    sl_render.ground(600, '#b7a27a')
    sl_render.import_glb(G('lighthouse'), offset=(-22, 18, 0))
    sl_render.import_glb(G('bunker'), offset=(-10, 6, 0), rot_z=180)
    sl_render.import_glb(G('shack'), offset=(1, 7, 0))
    sl_render.import_glb(G('watchtower'), offset=(10, 6, 0))
    sl_render.import_glb(G('fuel_tank'), offset=(19, 9, 0))
    sl_render.import_glb(G('speedboat'), offset=(-4, -6, 0.3), rot_z=90)
    sl_render.import_glb(G('dock'), offset=(8, -2, -0.1), rot_z=90)
    sl_render.import_glb(G('tree_broadleaf'), offset=(-15, 26, 0))
    sl_render.import_glb(G('palm_a'), offset=(4, 16, 0))
    sl_render.import_glb(G('palm_b'), offset=(-4, 15, 0), rot_z=60)
    sl_render.camera((4, -34, 9), (0, 6, 4), lens=30)
    sl_render.render(os.path.join(out_dir, 'structures_lineup.png'))
