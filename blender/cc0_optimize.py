"""CC0 scanned-asset pipeline for STRANDED.

Turns Poly Haven 1k glTF sources (fetched by tools/cc0_fetch.sh into assets_src/cc0/) into small,
game-ready GLBs in web/assets/cc0/:
  * splits multi-object "sets" into individual assets (rocks, plants, bark pieces, pier modules)
  * decimates (Blender Collapse decimate, UV aware) to per-asset triangle targets, plus a _lod1
  * recentres: pivot at base centre, metres, +Y up, front (or cliff face) toward three.js +Z
  * re-encodes textures (diffuse / normal GL / ARM = AO+rough+metal) as JPEG q85, cropped to the
    piece's UV region; foliage base colour gets a derived alpha mask (WebP, EXT_texture_webp)
  * writes the GLB itself (one root node named after the asset, one primitive per material)
  * writes INDEX.json (runtime metadata) and CREDITS.md

Run (headless, from anywhere):
  /tmp/claude-0/bpyvenv/bin/python blender/cc0_optimize.py            # everything
  /tmp/claude-0/bpyvenv/bin/python blender/cc0_optimize.py -- boulder_01 fern_02_a   # only these outputs
Needs ImageMagick `convert` on PATH. Inputs are read only from assets_src/cc0/<source>/.
"""
import bpy
import numpy as np
import json, os, sys, re, glob, math, struct, subprocess, time, random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets_src', 'cc0')
OUT = os.path.join(ROOT, 'web', 'assets', 'cc0')
TMP = os.path.join(SRC, '_tmp')

# ---------------------------------------------------------------------------------------------
# Asset table
#   name      output asset name (file web/assets/cc0/<name>.glb, runtime key 'cc0/<name>')
#   src       source folder in assets_src/cc0
#   objs      regex list of source object names to include (default: all meshes)
#   cluster   split one object into spatially separate plants and keep cluster #k (sorted by size)
#   cat       rock | cliff | plant | deadwood | prop
#   tris      LOD0 triangle target (only decimates when the source is heavier)
#   tex       max texture sizes {diff, nor, arm}
#   ground    'origin' keeps the scan's authored ground plane (parts below it = embedded skirt),
#             'min' puts the lowest vertex at y = 0
#   face      'auto' turns the steepest side (cliff face) toward +Z; or a fixed Z rotation in degrees
#   alpha     foliage mask source: ('arm_g_lt', t) | ('arm_r_gt', t) | ('diff_lum', t)
# ---------------------------------------------------------------------------------------------
T_BIG = {'diff': 1024, 'nor': 1024, 'arm': 512}
T_MED = {'diff': 512, 'nor': 512, 'arm': 256}
T_PIECE = {'diff': 512, 'nor': 512, 'arm': 256}
T_SMALL = {'diff': 256, 'nor': 256, 'arm': 128}
T_BOULDER = {'diff': 1024, 'nor': 512, 'arm': 256}

A = []


def add(name, src=None, **kw):
    e = dict(name=name, src=src or name)
    e.update(kw)
    A.append(e)


# --- cliffs / rock faces -----------------------------------------------------------------------
add('coastal_cliff_01', cat='cliff', tris=16000, tex=T_BIG, face='auto', biome=['shore', 'cliff'], collider='box',
    notes='92 m sea-cliff strip, ~10 m tall; face toward +Z. Base sits at sea level; back/top edge is open.')
add('coastal_cliff_02', cat='cliff', tris=14000, tex=T_BIG, face='auto', biome=['shore', 'cliff'], collider='box',
    notes='41 m sea-cliff strip, ~10 m tall, grey-green rock with moss; face toward +Z.')
add('namaqualand_cliff_02', cat='cliff', tris=12000, tex=T_BIG, face='auto', biome=['cliff', 'slope', 'gorge'], collider='box',
    notes='20 m blocky outcrop, ~7 m tall. Pinkish granite: tint darker for basalt.')
add('namaqualand_cliff_01', cat='cliff', tris=9000, tex=T_BIG, face='auto', biome=['cliff', 'slope', 'gorge'], collider='box',
    notes='8 m stacked-boulder outcrop, ~5 m tall.')
add('mountainside', cat='cliff', tris=12000, tex=T_BIG, face='auto', biome=['cliff', 'gorge', 'slope'], collider='box',
    notes='10 m wide x 10 m tall dark layered rock wall: best match for the volcanic gorge / falls walls.')
add('rock_face_01', cat='cliff', tris=8000, tex=T_BIG, face='auto', biome=['cliff', 'slope', 'gorge'], collider='box',
    notes='5 m layered rock face with moss, ~3.5 m tall.')
add('rock_face_02', cat='cliff', tris=7000, tex=T_BIG, face='auto', biome=['cliff', 'slope', 'gorge'], collider='box',
    notes='2.7 m mossy rock face / ledge, ~2.5 m tall.')

# --- boulders ---------------------------------------------------------------------------------
add('boulder_01', cat='rock', tris=6000, tex=T_BOULDER, biome=['slope', 'jungle', 'shore'], collider='sphere',
    notes='1.8 m brown boulder.')
add('namaqualand_boulder_02', cat='rock', tris=6000, tex=T_BOULDER, biome=['slope', 'shore'], collider='box',
    notes='2.5 m cluster of fused blocks (one mesh).')
add('namaqualand_boulder_03', cat='rock', tris=6000, tex=T_BOULDER, biome=['slope', 'shore', 'beach'], collider='sphere',
    notes='3 m angular boulder, tan.')
add('namaqualand_boulder_04', cat='rock', tris=6000, tex=T_BOULDER, biome=['slope', 'shore'], collider='sphere',
    notes='2.5 m rounded boulder with orange lichen.')
add('namaqualand_boulder_06', cat='rock', tris=4000, tex=T_MED, biome=['slope', 'jungle', 'beach'], collider='sphere',
    notes='1.2 m dark brown boulder.')
add('coast_rocks_05', cat='rock', tris=8000, tex=T_BOULDER, biome=['shore', 'beach'], collider='box',
    notes='4 m flat shore slab on a sandy skirt; skirt is embedded below y=0.')

for i, k in enumerate(['01', '02', '03', '04', '05', '06']):
    add(f'rock_moss_set_01_{"abcdef"[i]}', 'rock_moss_set_01', objs=[f'rock_moss_set_01_rock{k}$'], cat='rock', tris=3000,
        tex={'diff': 512, 'nor': 512, 'arm': 256}, biome=['jungle', 'slope'], collider='sphere',
        notes='Mossy grey rock (from rock_moss_set_01).')
for i, k in enumerate(['07', '08', '09', '10', '11', '12', '13']):
    add(f'rock_moss_set_02_{"abcdefg"[i]}', 'rock_moss_set_02', objs=[f'rock_moss_set_02_rock{k}$'], cat='rock', tris=2500,
        tex={'diff': 512, 'nor': 512, 'arm': 256}, biome=['jungle', 'slope', 'shore'], collider='sphere',
        notes='Lightly mossy grey rock (from rock_moss_set_02).')

# --- small rocks / stones ---------------------------------------------------------------------
add('rock_07', cat='rock', tris=2500, tex=T_MED, ground='min', biome=['beach', 'shore', 'slope'], collider='none',
    notes='0.3 m dark rust-brown rock; reads as dark basalt.')
add('rock_09', cat='rock', tris=1500, tex=T_SMALL, ground='min', biome=['beach', 'shore', 'slope'], collider='none',
    notes='0.14 m dark pebble.')
for c in 'cd':
    add(f'namaqualand_rocks_01_{c}', 'namaqualand_rocks_01', objs=[f'namaqualand_rocks_02_{c}$'], cat='rock', tris=1500,
        tex=T_SMALL, ground='min', biome=['beach', 'slope', 'shore'], collider='none', notes='0.2 m small stone.')

# --- plants -----------------------------------------------------------------------------------
for c, t in zip('abc', [800, 2400, 2300]):
    add(f'fern_02_{c}', 'fern_02', objs=[f'fern_02_{c}$'], cat='plant', tris=t, tex=T_PIECE, alpha=('arm_g_lt', 0.97),
        biome=['jungle'], collider='none', notes='Fern, alpha-masked fronds.')
for nm, t in [('large_a', 2600), ('mid_a', 1500)]:
    add(f'grass_medium_01_{nm}', 'grass_medium_01', objs=[f'grass_medium_01_{nm}_LOD0$'], cat='plant', tris=t, tex=T_PIECE,
        alpha=('diff_lum', 0.06), biome=['jungle', 'slope', 'beach'], collider='none', notes='Grass clump, alpha-masked.')
for c, t in zip('ab', [4000, 4000]):
    add(f'anthurium_botany_01_{c}', 'anthurium_botany_01', objs=[f'anthurium_botany_01_{c}$'], cat='plant', tris=t, tex=T_PIECE,
        biome=['jungle'], collider='none', notes='Tropical anthurium (leaf-cut geometry, opaque double-sided).')
for c, t in zip('ab', [3000, 2400]):
    add(f'calathea_orbifolia_01_{c}', 'calathea_orbifolia_01', objs=[f'calathea_orbifolia_01_{c}$'], cat='plant', tris=t,
        tex=T_PIECE, biome=['jungle'], collider='none', notes='Tropical calathea (leaf-cut geometry, opaque double-sided).')
for c, t in zip('cd', [6000, 6000]):
    add(f'pachira_aquatica_01_{c}', 'pachira_aquatica_01', objs=[f'pachira_aquatica_01_bark_{c}$', f'pachira_aquatica_01_leaves_{c}$'],
        cat='plant', tris=t, tex=T_PIECE, biome=['jungle'], collider='none',
        notes='Young money tree (Pachira), 1-1.7 m; bark + leaf materials.')
for k in range(1):
    add(f'shrub_01_{"abc"[k]}', 'shrub_01', cluster=k, cat='plant', tris=3500, tex=T_PIECE,
        biome=['jungle', 'slope'], collider='none', notes='Leafy herb ~0.4 m (opaque double-sided leaves).')
for c in 'ac':
    add(f'shrub_02_{c}', 'shrub_02', objs=[f'shrub_02_{c}$'], cat='plant', tris=4000, tex=T_PIECE,
        biome=['slope', 'jungle', 'shore'], collider='none', notes='Sparse twiggy shrub 1.3-2.3 m (opaque double-sided leaves).')
for c in 'a':
    add(f'shrub_03_{c}', 'shrub_03', objs=[f'shrub_03_{c}$'], cat='plant', tris=2000, tex=T_PIECE, alpha=('arm_r_gt', 0.25),
        biome=['jungle', 'slope'], collider='none', notes='Small leafy plant ~0.4 m, alpha-masked.')
for k in range(1):
    add(f'shrub_04_{"abc"[k]}', 'shrub_04', cluster=k, cat='plant', tris=2500, tex=T_PIECE, alpha=('arm_r_gt', 0.25),
        biome=['slope', 'beach'], collider='none', notes='Pair of small twiggy plants ~0.2 m, alpha-masked.')
for c in 'a':
    add(f'weed_plant_02_{c}', 'weed_plant_02', objs=[f'weed_plant_02_{c}_LOD0$'], cat='plant', tris=2000, tex=T_PIECE,
        alpha=('diff_lum', 0.06), biome=['jungle', 'slope', 'camp'], collider='none', notes='Low broadleaf weed, alpha-masked.')
for nm in ['tall_a']:
    add(f'nettle_plant_{nm}', 'nettle_plant', objs=[f'nettle_plant_{nm}_LOD0$'], cat='plant', tris=3000, tex=T_PIECE,
        alpha=('diff_lum', 0.06), biome=['jungle'], collider='none', notes='Nettle, alpha-masked.')
for k, t in [('01', 3500)]:
    add(f'periwinkle_plant_{k}', 'periwinkle_plant', objs=[f'periwinkle_plant_{k}_LOD0$'], cat='plant', tris=t, tex=T_PIECE,
        alpha=('diff_lum', 0.06), biome=['jungle', 'beach', 'camp'], collider='none',
        notes='Madagascar periwinkle with pink flowers (pantropical), alpha-masked.')

# --- deadwood ---------------------------------------------------------------------------------
add('dead_tree_trunk', cat='deadwood', tris=4000, tex=T_MED, ground='min', biome=['jungle', 'beach', 'shore'], collider='box',
    notes='3 m fallen log, 0.3 m thick (driftwood on beaches).')
add('dead_tree_trunk_02', cat='deadwood', tris=5000, tex=T_BOULDER, biome=['jungle', 'beach', 'slope'], collider='box',
    notes='4 m fallen trunk with a raised branch.')
add('tree_stump_01', cat='deadwood', tris=5000, tex=T_MED, biome=['jungle', 'slope'], collider='sphere',
    notes='1.5 m wide mossy stump with roots; roots embedded below y=0.')
add('tree_stump_02', cat='deadwood', tris=5000, tex=T_MED, biome=['jungle', 'slope'], collider='sphere',
    notes='1.5 m wide stump with root flare; embedded below y=0.')
add('root_cluster_01', cat='deadwood', tris=7000, tex=T_BOULDER, biome=['jungle', 'slope'], collider='box',
    notes='4 m exposed root mound on soil.')
for c in 'ac':
    add(f'bark_debris_01_{c}', 'bark_debris_01', objs=[f'bark_debris_01_{c}$'], cat='deadwood', tris=1200, tex=T_SMALL,
        ground='min', biome=['jungle'], collider='none', notes='Bark slab ~0.5 m.')
for c in 'abc':
    add(f'dry_branches_medium_01_{c}', 'dry_branches_medium_01', objs=[f'dry_branches_medium_01_{c}$'], cat='deadwood',
        tris=2000, tex=T_SMALL, ground='min', biome=['jungle', 'beach', 'camp'], collider='none',
        notes='Dry branch ~1 m (firewood / driftwood).')

# --- props ------------------------------------------------------------------------------------
P = dict(cat='prop', ground='min', tex=T_MED)
add('Barrel_01', tris=3000, biome=['camp'], collider='box', notes='Red 200 L steel drum, explosive markings.', **P)
add('Barrel_02', tris=3000, biome=['camp', 'beach'], collider='box', notes='Blue plastic drum.', **P)
add('barrel_03', tris=3000, biome=['camp', 'beach'], collider='box', notes='Blue steel drum, rusty.', **P)
add('wooden_crate_01', tris=4000, biome=['camp'], collider='box', notes='Wooden chest with lid and rope handles.', **P)
add('wooden_crate_02', tris=4000, biome=['camp'], collider='box', notes='Long wooden crate with lid.', **P)
add('wooden_military_crate', tris=5000, biome=['camp'], collider='box', notes='Long military ammo crate.', **P)
add('old_military_crate', objs=['old_military_crate_(a|cloth_a|latch_a|lid_a|loop_a)$'], tris=5000, biome=['camp'],
    collider='box', notes='Green military crate (variant a of the source set).', **P)
add('ammo_box', tris=4400, biome=['camp'], collider='box', notes='Metal ammo can.', **P)
add('metal_jerrycan', tris=4000, biome=['camp'], collider='box', notes='Red 20 L metal jerrycan.', **P)
add('metal_jerrycan_green', tris=4000, biome=['camp'], collider='box', notes='Green 20 L metal jerrycan.', **P)
add('plastic_jerrycan', tris=3500, biome=['camp', 'beach'], collider='box', notes='Red plastic fuel can.', **P)
add('propane_tank', tris=4000, biome=['camp'], collider='box', notes='Red propane bottle.', **P)
add('portable_generator', tris=6000, biome=['camp'], collider='box', notes='Yellow portable generator (glass gauge = BLEND).', **P)
add('metal_toolbox', tris=4500, biome=['camp'], collider='box', notes='Green metal toolbox.', **P)
add('lifebuoy', tris=3000, biome=['shore', 'beach', 'camp'], collider='none',
    notes='Upright ring (rotate 90 deg about X to lay flat).', **P)
add('ocean_buoy', tris=4500, biome=['shore'], collider='box',
    notes='Navigation buoy, emissive lamp. Waterline is ~0.8 m above the base.', **P)
add('old_tyre', tris=2900, biome=['beach', 'camp', 'shore'], collider='none', notes='Upright tyre; rotate to lay flat.', **P)
add('stone_fire_pit', tris=3900, tex=T_MED, ground='origin', biome=['camp'], collider='none',
    notes='1.45 m ring of stones; stones embedded ~0.2 m below y=0.', **{k: v for k, v in P.items() if k not in ('tex', 'ground')})
add('trashbag', tris=4500, biome=['camp', 'beach'], collider='none', notes='Black trash bag.', **P)
add('cardboard_box_01', tris=2500, biome=['camp'], collider='box', notes='Taped cardboard box.', **P)
add('can_rusted', tris=1500, biome=['camp', 'beach'], collider='none', notes='Rusty tin can.',
    **{**P, 'tex': T_SMALL})
add('oil_tin', tris=2800, biome=['camp'], collider='none', notes='Black oil tin.', **{**P, 'tex': T_SMALL})
add('wooden_bucket_01', tris=3000, biome=['camp'], collider='none', notes='Wooden bucket with rope handle.', **P)
add('cement_bag', tris=900, biome=['camp'], collider='box', notes='Cement sack.', **P)
add('rusted_spade_01', tris=2000, biome=['camp'], collider='none', notes='Spade, lying flat would need a 90 deg X rotation.',
    **{**P, 'tex': T_SMALL})
add('crowbar_01', tris=2300, biome=['camp'], collider='none', notes='Crowbar (standing on its end).', **{**P, 'tex': T_SMALL})
add('pipe_wrench', tris=2000, biome=['camp'], collider='none', notes='Pipe wrench (standing on its end).', **{**P, 'tex': T_SMALL})
for s in ['01', '02']:
    add(f'modular_wooden_pier_section_{s}', 'modular_wooden_pier', objs=[f'modular_wooden_pier_section_{s}$'], cat='prop',
        tris=5000, tex=T_MED, ground='origin', biome=['shore'], collider='mesh',
        notes='Pier module; deck top ~1 m above y=0 (y=0 = water/ground line, poles go below).')

BY_NAME = {e['name']: e for e in A}

DEFAULTS = dict(objs=None, cluster=None, scatter=None, ground='origin', face=None, alpha=None, tex=T_MED, biome=[],
                collider='none', notes='')

CREDIT = {}  # src -> pretty name (filled from the asset table)


# ---------------------------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------------------------
def log(*a):
    print('[cc0]', *a, flush=True)


def tri_count(me):
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def import_source(src, cat):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = glob.glob(os.path.join(SRC, src, '*_1k.gltf'))[0]
    shading = 'NORMALS' if cat == 'prop' else 'SMOOTH'
    bpy.ops.import_scene.gltf(filepath=path, merge_vertices=True, import_shading=shading, import_pack_images=False)
    with open(path) as f:
        gj = json.load(f)
    return gj, path


def source_meshes(e):
    objs = [o for o in bpy.data.objects if o.type == 'MESH' and not o.get('_cc0_work')]
    if e['objs']:
        pats = [re.compile(p) for p in e['objs']]
        objs = [o for o in objs if any(p.match(o.name) for p in pats)]
    return objs


def make_work_object(objs, name):
    """Copy objs (world transforms baked) and join into one mesh object."""
    copies = []
    for o in objs:
        mw = o.matrix_world.copy()
        me = o.data.copy()
        me.transform(mw)
        c = bpy.data.objects.new(name + '_part', me)
        c['_cc0_work'] = 1
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)
    if len(copies) > 1:
        with bpy.context.temp_override(active_object=copies[0], object=copies[0], selected_objects=copies,
                                       selected_editable_objects=copies):
            bpy.ops.object.join()
    w = copies[0]
    w.name = name
    return w


def delete_object(o):
    me = o.data
    bpy.data.objects.remove(o, do_unlink=True)
    if me and me.users == 0:
        bpy.data.meshes.remove(me)


def mesh_from_faces(src_me, face_mask, name):
    """New mesh object containing only the faces where face_mask is True."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(src_me)
    bm.faces.ensure_lookup_table()
    kill = [f for f, keep in zip(bm.faces, face_mask) if not keep]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in src_me.materials:
        me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    o['_cc0_work'] = 1
    bpy.context.scene.collection.objects.link(o)
    return o


def split_clusters(o, margin=0.02):
    """Group loose parts whose XY footprints overlap into plants. Returns list of face masks, largest first."""
    me = o.data
    nv = len(me.vertices)
    ev = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get('vertices', ev)
    ev = ev.reshape(-1, 2)
    parent = np.arange(nv)

    def find(a):
        r = a
        while parent[r] != r:
            r = parent[r]
        while parent[a] != r:
            parent[a], a = r, parent[a]
        return r
    for a, b in ev:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    roots = np.array([find(i) for i in range(nv)])
    co = np.empty(nv * 3, np.float32)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    comps = {}
    for r in np.unique(roots):
        m = roots == r
        p = co[m]
        comps[r] = [p[:, 0].min() - margin, p[:, 1].min() - margin, p[:, 0].max() + margin, p[:, 1].max() + margin, m.sum()]
    keys = list(comps)
    # union components whose footprints overlap
    cp = {k: k for k in keys}

    def cf(a):
        while cp[a] != a:
            a = cp[a]
        return a
    changed = True
    boxes = {k: comps[k][:4] for k in keys}
    while changed:
        changed = False
        reps = sorted({cf(k) for k in keys})
        for i in range(len(reps)):
            for j in range(i + 1, len(reps)):
                a, b = boxes[reps[i]], boxes[reps[j]]
                if a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]:
                    cp[reps[j]] = reps[i]
                    boxes[reps[i]] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                    changed = True
                    break
            if changed:
                break
    groups = {}
    for k in keys:
        groups.setdefault(cf(k), []).append(k)
    # per-vertex group id -> per-face group
    vg = np.zeros(nv, np.int64)
    gl = list(groups.values())
    for gi, ks in enumerate(gl):
        for k in ks:
            vg[roots == k] = gi
    fv = np.empty(len(me.polygons), np.int64)
    me.polygons.foreach_get('loop_start', fv)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', lv)
    fg = vg[lv[fv]]
    sizes = [(fg == gi).sum() for gi in range(len(gl))]
    order = np.argsort(sizes)[::-1]
    return [fg == gi for gi in order]


def scatter_patch(objs, name, count, radius, scale, seed=7):
    """Build a ground-cover patch by scattering copies of small source pieces over a disc."""
    import bmesh
    rnd = random.Random(seed)
    bm = bmesh.new()
    pieces = []
    for o in objs:
        me = o.data.copy()
        me.transform(o.matrix_world)
        # move piece to its own base centre
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        cx, cy = (co[:, 0].min() + co[:, 0].max()) / 2, (co[:, 1].min() + co[:, 1].max()) / 2
        from mathutils import Matrix
        me.transform(Matrix.Translation((-cx, -cy, -co[:, 2].min())))
        pieces.append(me)
    from mathutils import Matrix
    for i in range(count):
        me = pieces[rnd.randrange(len(pieces))]
        r = radius * math.sqrt(rnd.random())
        a = rnd.random() * math.tau
        s = rnd.uniform(*scale) * (1.0 - 0.35 * (r / radius))
        m = Matrix.Translation((r * math.cos(a), r * math.sin(a), -0.004)) @ Matrix.Rotation(rnd.random() * math.tau, 4, 'Z') \
            @ Matrix.Scale(s, 4)
        tmp = me.copy()
        tmp.transform(m)
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    out = bpy.data.meshes.new(name)
    bm.to_mesh(out)
    bm.free()
    for m in objs[0].data.materials:
        out.materials.append(m)
    for me in pieces:
        bpy.data.meshes.remove(me)
    o = bpy.data.objects.new(name, out)
    o['_cc0_work'] = 1
    bpy.context.scene.collection.objects.link(o)
    return o


def decimate(o, target):
    t = tri_count(o.data)
    if t <= target * 1.05:
        return o
    m = o.modifiers.new('dec', 'DECIMATE')
    m.decimate_type = 'COLLAPSE'
    m.ratio = max(0.0005, target / t)
    m.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.remove(m)
    old = o.data
    o.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    o['_decimated'] = 1
    return o


def fix_normals(o, cat):
    me = o.data
    if cat == 'prop':
        if o.get('_decimated') and me.has_custom_normals:
            with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        if not me.has_custom_normals:
            me.shade_smooth()
            me.set_sharp_from_angle(angle=math.radians(35))
    else:
        if me.has_custom_normals:
            with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        me.shade_smooth()


def verts(me):
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def auto_face_angle(me):
    """Z rotation (radians) that turns the dominant steep face toward Blender -Y (= three.js +Z)."""
    me.calc_loop_triangles()
    n = len(me.polygons)
    nor = np.empty(n * 3, np.float32)
    me.polygons.foreach_get('normal', nor)
    nor = nor.reshape(-1, 3)
    area = np.empty(n, np.float32)
    me.polygons.foreach_get('area', area)
    steep = np.abs(nor[:, 2]) < 0.6
    v = (nor[steep, :2] * area[steep, None]).sum(0)
    if np.hypot(*v) < 1e-6:
        return 0.0
    ang = math.atan2(v[1], v[0])           # current facing direction
    return (-math.pi / 2) - ang            # rotate so that it points to -Y


# ---------------------------------------------------------------------------------------------
# images (ImageMagick for decode/encode, numpy for masks)
# ---------------------------------------------------------------------------------------------
def im_size(path):
    w, h = subprocess.check_output(['identify', '-format', '%w %h', path + '[0]']).decode().split()
    return int(w), int(h)


def im_read(path, crop=None):
    w, h = im_size(path)
    args = ['convert', path]
    if crop:
        x0, y0, cw, ch = crop
        args += ['-crop', f'{cw}x{ch}+{x0}+{y0}', '+repage']
        w, h = cw, ch
    args += ['-depth', '8', 'rgb:-']
    raw = subprocess.check_output(args)
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3)


def im_write(arr, path, size, kind):
    h, w = arr.shape[:2]
    ch = arr.shape[2]
    args = ['convert', '-size', f'{w}x{h}', '-depth', '8', ('rgba:-' if ch == 4 else 'rgb:-')]
    if (w, h) != size:
        args += ['-filter', 'Triangle' if kind == 'diff_alpha' else 'Lanczos', '-resize', f'{size[0]}x{size[1]}!']
    if path.endswith('.webp'):
        args += ['-quality', '85', '-define', 'webp:method=6']
        if ch == 4:
            args += ['-define', 'webp:alpha-quality=100', '-define', 'webp:alpha-filtering=2', '-define', 'webp:exact=true']
        if kind in ('nor', 'arm'):
            args += ['-define', 'webp:use-sharp-yuv=true']
    else:
        args += ['-quality', '85', '-interlace', 'none', '-strip']
        args += ['-sampling-factor', '4:2:0' if kind == 'diff' else '1x1']
    args.append(path)
    subprocess.run(args, input=np.ascontiguousarray(arr).tobytes(), check=True)


def push_pull(rgb, w):
    """Fill pixels with w==0 by smoothly extrapolating colours from w>0 pixels (mip push-pull)."""
    rgb = rgb.astype(np.float32)
    w = w.astype(np.float32)
    levels = [(rgb * w[..., None], w)]
    while min(levels[-1][1].shape) > 1:
        c, a = levels[-1]
        H, W = a.shape
        if H % 2:
            c = np.concatenate([c, c[-1:]], 0); a = np.concatenate([a, a[-1:]], 0)
        if W % 2:
            c = np.concatenate([c, c[:, -1:]], 1); a = np.concatenate([a, a[:, -1:]], 1)
        c2 = c[0::2, 0::2] + c[1::2, 0::2] + c[0::2, 1::2] + c[1::2, 1::2]
        a2 = a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]
        levels.append((c2, a2))
    c, a = levels[-1]
    col = c / np.maximum(a, 1e-6)[..., None]
    for c, a in reversed(levels[:-1]):
        H, W = a.shape
        up = np.repeat(np.repeat(col, 2, 0), 2, 1)[:H, :W]
        own = c / np.maximum(a, 1e-6)[..., None]
        t = np.clip(a, 0, 1)[..., None]
        col = own * t + up * (1 - t)
    return np.clip(col, 0, 255).astype(np.uint8)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------------------------------------
# material / texture extraction
# ---------------------------------------------------------------------------------------------
def gltf_material(gj, name):
    base = re.sub(r'\.\d{3}$', '', name)
    for m in gj['materials']:
        if m.get('name') == base:
            return m
    return gj['materials'][0]


def tex_uri(gj, gltf_dir, info):
    if not info:
        return None
    t = gj['textures'][info['index']]
    src = t.get('source')
    if src is None:
        src = list(t.get('extensions', {}).values())[0]['source']
    return os.path.join(gltf_dir, gj['images'][src]['uri'])


def mat_uris(gj, gltf_dir, mat):
    pbr = mat.get('pbrMetallicRoughness', {})
    return (tex_uri(gj, gltf_dir, pbr.get('baseColorTexture')), tex_uri(gj, gltf_dir, mat.get('normalTexture')),
            tex_uri(gj, gltf_dir, pbr.get('metallicRoughnessTexture')), tex_uri(gj, gltf_dir, mat.get('emissiveTexture')))


def build_textures(e, uris, uvbox, out_prefix, lod=False):
    """Writes processed textures (WebP) for one set of source images, cropped to uvbox (glTF UV space).
    Returns {slot: (path, mime), 'crop': (crop, W, H), 'mean': rgb, 'has_ao': bool}."""
    diff, nor, mr, emi = uris
    ref = diff or nor or mr
    W, H = im_size(ref)
    crop = None
    if uvbox is not None:
        u0, v0, u1, v1 = uvbox
        pad = 6
        x0 = max(0, int(math.floor(u0 * W)) - pad); x1 = min(W, int(math.ceil(u1 * W)) + pad)
        y0 = max(0, int(math.floor(v0 * H)) - pad); y1 = min(H, int(math.ceil(v1 * H)) + pad)
        if (x1 - x0) * (y1 - y0) < 0.8 * W * H:
            crop = (x0, y0, x1 - x0, y1 - y0)
    cw, ch = (crop[2], crop[3]) if crop else (W, H)
    tex = e['tex']
    if lod:
        tex = {'diff': 64, 'nor': 64, 'arm': 32} if lod == 'lod2' else {'diff': 128, 'nor': 128, 'arm': 64}

    def osize(kind):
        cap = tex[kind]
        if crop:   # up to 2x the texel density of the full atlas at `cap`, never upscaled, never above cap
            s = min(1.0, cap / max(W, H) * 2.0, cap / max(cw, ch))
        else:
            s = min(1.0, cap / max(W, H))
        return max(16, int(round(cw * s))), max(16, int(round(ch * s)))

    out = {'crop': (crop, W, H)}
    if diff:
        rgb = im_read(diff, crop)
        if e['alpha']:
            mode, thr = e['alpha']
            if mode == 'diff_lum':
                lum = rgb.max(2).astype(np.float32) / 255.0
                a = smoothstep(thr * 0.6, thr * 1.6, lum)
            else:
                arm = im_read(mr, crop).astype(np.float32) / 255.0
                if arm.shape[:2] != rgb.shape[:2]:
                    raise RuntimeError('arm/diff size mismatch')
                if mode == 'arm_g_lt':
                    a = 1.0 - smoothstep(thr - 0.04, thr, arm[..., 1])
                else:  # arm_r_gt
                    a = smoothstep(thr * 0.5, thr * 1.5, arm[..., 0])
            rgbf = push_pull(rgb, (a > 0.5).astype(np.float32))
            rgba = np.concatenate([rgbf, (a * 255).astype(np.uint8)[..., None]], 2)
            p = out_prefix + '_diff.webp'
            im_write(rgba, p, osize('diff'), 'diff_alpha')
            m = a > 0.5
            out['mean'] = (rgb[m].mean(0) / 255.0).tolist() if m.any() else [0.5, 0.5, 0.5]
            out['alpha'] = True
        else:
            p = out_prefix + '_diff.webp'
            im_write(rgb, p, osize('diff'), 'diff')
            out['mean'] = (rgb.reshape(-1, 3).mean(0) / 255.0).tolist()
        out['diff'] = (p, 'image/webp')
    if nor:
        p = out_prefix + '_nor.webp'
        im_write(im_read(nor, crop), p, osize('nor'), 'nor')
        out['nor'] = (p, 'image/webp')
    if mr:
        arm = im_read(mr, crop)
        if not re.search(r'_arm_', os.path.basename(mr)):
            # roughness-only source: AO = 1, metal = 0
            g = arm[..., 1].copy()
            arm = np.stack([np.full_like(g, 255), g, np.zeros_like(g)], 2)
            out['has_ao'] = False
        else:
            out['has_ao'] = True
        p = out_prefix + '_arm.webp'
        im_write(arm, p, osize('arm'), 'arm')
        out['arm'] = (p, 'image/webp')
    if emi:
        p = out_prefix + '_emi.webp'
        im_write(im_read(emi, crop), p, osize('arm'), 'diff')
        out['emi'] = (p, 'image/webp')
    return out


# ---------------------------------------------------------------------------------------------
# GLB writer
# ---------------------------------------------------------------------------------------------
class GLB:
    def __init__(self):
        self.bin = bytearray()
        self.j = {'asset': {'version': '2.0', 'generator': 'stranded cc0_optimize.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
                  'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': [], 'materials': [], 'textures': [],
                  'images': [], 'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
                  'buffers': [{'byteLength': 0}]}
        self.ext = set()
        self.img_cache = {}

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin)
        self.bin += data
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            bv['target'] = target
        self.j['bufferViews'].append(bv)
        return len(self.j['bufferViews']) - 1

    def accessor(self, arr, typ, target, minmax=False):
        comp = {np.dtype(np.float32): 5126, np.dtype(np.uint16): 5123, np.dtype(np.uint32): 5125}[arr.dtype]
        bv = self.view(arr.tobytes(), target)
        a = {'bufferView': bv, 'componentType': comp, 'count': int(arr.shape[0]), 'type': typ}
        if minmax:
            a['min'] = [float(x) for x in arr.min(0)]
            a['max'] = [float(x) for x in arr.max(0)]
        self.j['accessors'].append(a)
        return len(self.j['accessors']) - 1

    def texture(self, path, mime):
        if path in self.img_cache:
            return self.img_cache[path]
        with open(path, 'rb') as f:
            data = f.read()
        bv = self.view(data)
        self.j['images'].append({'bufferView': bv, 'mimeType': mime, 'name': os.path.splitext(os.path.basename(path))[0]})
        ii = len(self.j['images']) - 1
        if mime == 'image/webp':
            self.j['textures'].append({'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': ii}}})
            self.ext.add('EXT_texture_webp')
        else:
            self.j['textures'].append({'sampler': 0, 'source': ii})
        ti = len(self.j['textures']) - 1
        self.img_cache[path] = ti
        return ti

    def write(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.j['buffers'][0]['byteLength'] = len(self.bin)
        if self.ext:
            self.j['extensionsUsed'] = sorted(self.ext)
            self.j['extensionsRequired'] = sorted(self.ext)
        for k in ['textures', 'images']:
            if not self.j[k]:
                del self.j[k]
        if 'textures' not in self.j:
            del self.j['samplers']
        js = json.dumps(self.j, separators=(',', ':')).encode()
        while len(js) % 4:
            js += b' '
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, total))
            f.write(struct.pack('<II', len(js), 0x4E4F534A))
            f.write(js)
            f.write(struct.pack('<II', len(self.bin), 0x004E4942))
            f.write(self.bin)


def extract(me, uv_index=0):
    """Triangulated, deduplicated vertex arrays per material slot (three.js space)."""
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    lt = np.empty(nt * 3, np.int64)
    me.loop_triangles.foreach_get('loops', lt)
    lt = lt.reshape(-1, 3)
    mi = np.empty(nt, np.int64)
    me.loop_triangles.foreach_get('material_index', mi)
    lv = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', lv)
    co = verts(me)
    cn = np.empty(len(me.loops) * 3, np.float32)
    me.corner_normals.foreach_get('vector', cn)
    cn = cn.reshape(-1, 3)
    if len(me.uv_layers):
        uvl = me.uv_layers[min(uv_index, len(me.uv_layers) - 1)]
        uv = np.empty(len(me.loops) * 2, np.float32)
        uvl.data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
    else:
        uv = np.zeros((len(me.loops), 2), np.float32)
    prims = []
    for m in np.unique(mi):
        loops = lt[mi == m].reshape(-1)
        key = np.concatenate([lv[loops][:, None], np.round(cn[loops] * 2000).astype(np.int64),
                              np.round(uv[loops] * 200000).astype(np.int64)], 1)
        uk, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        L = loops[first]
        p = co[lv[L]]
        n = cn[L]
        t = uv[L]
        pos = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1).astype(np.float32)
        nor = np.stack([n[:, 0], n[:, 2], -n[:, 1]], 1)
        nor = (nor / np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-8)).astype(np.float32)
        tc = np.stack([t[:, 0], 1.0 - t[:, 1]], 1).astype(np.float32)
        idx = inv.reshape(-1)
        prims.append(dict(mat=int(m), pos=pos, nor=nor, uv=tc, idx=idx))
    return prims


def write_asset(path, name, prims, materials):
    g = GLB()
    gprims = []
    for p in prims:
        mdef = materials[p['mat']]
        a_pos = g.accessor(p['pos'], 'VEC3', 34962, True)
        a_nor = g.accessor(p['nor'], 'VEC3', 34962)
        a_uv = g.accessor(p['uv'], 'VEC2', 34962)
        idx = p['idx'].astype(np.uint16 if p['pos'].shape[0] < 65535 else np.uint32)
        a_idx = g.accessor(idx, 'SCALAR', 34963)
        # material
        mj = {'name': mdef['name'], 'pbrMetallicRoughness': {'metallicFactor': mdef['metal'], 'roughnessFactor': mdef['rough']}}
        tx = mdef['tex']
        if 'diff' in tx:
            mj['pbrMetallicRoughness']['baseColorTexture'] = {'index': g.texture(*tx['diff'])}
        if mdef.get('baseColorFactor'):
            mj['pbrMetallicRoughness']['baseColorFactor'] = mdef['baseColorFactor']
        if 'arm' in tx:
            ti = g.texture(*tx['arm'])
            mj['pbrMetallicRoughness']['metallicRoughnessTexture'] = {'index': ti}
            if tx.get('has_ao'):
                mj['occlusionTexture'] = {'index': ti}
        if 'nor' in tx:
            mj['normalTexture'] = {'index': g.texture(*tx['nor'])}
        if 'emi' in tx:
            mj['emissiveTexture'] = {'index': g.texture(*tx['emi'])}
            mj['emissiveFactor'] = mdef.get('emissiveFactor', [1, 1, 1])
        if mdef['alphaMode'] != 'OPAQUE':
            mj['alphaMode'] = mdef['alphaMode']
            if mdef['alphaMode'] == 'MASK':
                mj['alphaCutoff'] = 0.5
        if mdef['doubleSided']:
            mj['doubleSided'] = True
        g.j['materials'].append(mj)
        gprims.append({'attributes': {'POSITION': a_pos, 'NORMAL': a_nor, 'TEXCOORD_0': a_uv}, 'indices': a_idx,
                       'material': len(g.j['materials']) - 1, 'mode': 4})
    g.j['meshes'].append({'name': name, 'primitives': gprims})
    g.j['nodes'].append({'name': name, 'mesh': 0})
    g.write(path)


# ---------------------------------------------------------------------------------------------
# per-asset processing
# ---------------------------------------------------------------------------------------------
def process(e, gj, gltf_path, index):
    name = e['name']
    t0 = time.time()
    objs = source_meshes(e)
    if not objs:
        raise RuntimeError(f'{name}: no source objects match {e["objs"]}')
    if e['scatter']:
        sc = e['scatter']
        w = scatter_patch(objs, name, sc['count'], sc['radius'], sc['scale'])
    else:
        w = make_work_object(objs, name)
    if e['cluster'] is not None:
        masks = split_clusters(w)
        if e['cluster'] >= len(masks):
            raise RuntimeError(f'{name}: only {len(masks)} clusters')
        piece = mesh_from_faces(w.data, masks[e['cluster']], name)
        delete_object(w)
        w = piece
    src_tris = tri_count(w.data)
    me = w.data
    from mathutils import Matrix
    # orientation
    if e['face'] == 'auto':
        ang = auto_face_angle(me)
        me.transform(Matrix.Rotation(ang, 4, 'Z'))
        e['_rot'] = round(math.degrees(ang), 1)
    elif isinstance(e['face'], (int, float)):
        me.transform(Matrix.Rotation(math.radians(e['face']), 4, 'Z'))
    # pivot: base centre
    co = verts(me)
    cx, cy = (co[:, 0].min() + co[:, 0].max()) / 2, (co[:, 1].min() + co[:, 1].max()) / 2
    zmin, zmax = float(co[:, 2].min()), float(co[:, 2].max())
    height = zmax - zmin
    ground = e['ground']
    if ground == 'origin' and (zmin > 0 or -zmin > 0.45 * height):
        ground = 'min'   # authored origin is not a ground plane (floating or centred model)
    dz = -zmin if ground == 'min' else 0.0
    me.transform(Matrix.Translation((-cx, -cy, dz)))
    # decimate + normals
    decimate(w, e['tris'])
    fix_normals(w, e['cat'])
    lods = []   # (tag, object): lod1 ~22% for natural assets, plus a ~6% lod2 for cliffs (hundreds are visible at once)
    if e['cat'] in ('rock', 'cliff', 'plant', 'deadwood'):
        ratios = [('lod1', 0.22)] + ([('lod2', 0.06)] if e['cat'] == 'cliff' else [])
        for tag, ratio in ratios:
            lod = w.copy()
            lod.data = w.data.copy()
            lod['_cc0_work'] = 1
            bpy.context.scene.collection.objects.link(lod)
            decimate(lod, max(150, int(tri_count(w.data) * ratio)))
            fix_normals(lod, e['cat'])
            lods.append((tag, lod))

    gltf_dir = os.path.dirname(gltf_path)
    os.makedirs(os.path.join(TMP, name), exist_ok=True)

    def materials_for(o, prims, lodflag):
        # group primitives by their source images so materials that share textures share one cropped set
        groups = {}
        for p in prims:
            bm = o.data.materials[p['mat']] if p['mat'] < len(o.data.materials) else None
            gm = gltf_material(gj, bm.name if bm else '')
            p['_gm'] = gm
            groups.setdefault(mat_uris(gj, gltf_dir, gm), []).append(p)
        out = {}
        means = []
        for gi, (uris, ps) in enumerate(groups.items()):
            box = [1e9, 1e9, -1e9, -1e9]
            for p in ps:
                uvs = p['uv']
                if uvs.min() < -0.001 or uvs.max() > 1.001:
                    box = None
                    break
                box = [min(box[0], float(uvs[:, 0].min())), min(box[1], float(uvs[:, 1].min())),
                       max(box[2], float(uvs[:, 0].max())), max(box[3], float(uvs[:, 1].max()))]
            pre = os.path.join(TMP, name, f'{lodflag or "lod0"}_t{gi}')
            tx = build_textures(e, uris, box, pre, lod=lodflag)
            means.append(tx.get('mean'))
            crop, W, H = tx['crop']
            for p in ps:
                gm = p.pop('_gm')
                if crop:
                    x0, y0, cw, ch = crop
                    p['uv'] = np.stack([(p['uv'][:, 0] * W - x0) / cw, (p['uv'][:, 1] * H - y0) / ch], 1).astype(np.float32)
                pbr = gm.get('pbrMetallicRoughness', {})
                amode = gm.get('alphaMode', 'OPAQUE')
                if e['cat'] == 'plant':
                    amode = 'MASK' if tx.get('alpha') else 'OPAQUE'
                elif amode == 'MASK':
                    amode = 'OPAQUE'
                ds = e['cat'] in ('plant', 'cliff') or amode != 'OPAQUE'
                md = dict(name=gm.get('name', name), metal=float(pbr.get('metallicFactor', 1.0)),
                          rough=float(pbr.get('roughnessFactor', 1.0)), tex=tx, alphaMode=amode, doubleSided=ds)
                if amode == 'BLEND':
                    md['baseColorFactor'] = pbr.get('baseColorFactor', [1, 1, 1, 0.35])
                if 'emissiveFactor' in gm:
                    md['emissiveFactor'] = gm['emissiveFactor']
                out[p['mat']] = md
        return out, means

    me = w.data
    gm0 = gltf_material(gj, me.materials[0].name if me.materials else '')
    uv_index = gm0.get('pbrMetallicRoughness', {}).get('baseColorTexture', {}).get('texCoord', 0)
    prims = extract(w.data, uv_index)
    mats, means = materials_for(w, prims, False)
    os.makedirs(OUT, exist_ok=True)
    write_asset(os.path.join(OUT, name + '.glb'), name, prims, mats)
    tris = int(sum(len(p['idx']) // 3 for p in prims))
    lod_info = {}
    for tag, lod in lods:
        lprims = extract(lod.data, uv_index)
        lmats, _ = materials_for(lod, lprims, tag)
        lname = name + '_' + tag
        write_asset(os.path.join(OUT, lname + '.glb'), lname, lprims, lmats)
        lod_info[tag] = (lname, int(sum(len(p['idx']) // 3 for p in lprims)), os.path.getsize(os.path.join(OUT, lname + '.glb')))
        delete_object(lod)
    lod_name, lod_tris, lsize = lod_info.get('lod1', (None, None, 0))
    # metadata (three.js space: x, y up, z)
    allp = np.concatenate([p['pos'] for p in prims])
    mn, mx = allp.min(0), allp.max(0)
    ctr = (mn + mx) / 2
    radius = float(np.linalg.norm(allp - ctr, axis=1).max())
    mean = [c for c in means if c]
    mcol = np.mean(np.array(mean), 0).tolist() if mean else [0.5, 0.5, 0.5]
    lum = 0.2126 * mcol[0] + 0.7152 * mcol[1] + 0.0722 * mcol[2]
    size = os.path.getsize(os.path.join(OUT, name + '.glb'))
    entry = {
        'tris': tris, 'lod1': lod_name, 'lod1Tris': lod_tris,
        'bbox': [round(float(x), 3) for x in (mx - mn)],
        'center': [0.0, round(float(ctr[1]), 3), 0.0],
        'radius': round(radius, 3),
        'embed': round(float(max(0.0, -mn[1])), 3),
        'category': e['cat'], 'biome': e['biome'], 'collider': e['collider'],
        'meanColor': [round(c, 3) for c in mcol], 'dark': bool(lum < 0.2),
        'bytes': size, 'lod1Bytes': lsize, 'source': e['src'], 'notes': e['notes'],
    }
    if 'lod2' in lod_info:
        entry['lod2'], entry['lod2Tris'], entry['lod2Bytes'] = lod_info['lod2']
    if e['alpha'] or e['cat'] == 'plant':
        entry['alpha'] = any(m['alphaMode'] == 'MASK' for m in mats.values())
    index[name] = entry
    delete_object(w)
    log(f'{name:34s} {src_tris:8d} -> {tris:6d} tris (lod1 {lod_tris}) {size/1024:7.0f} KB + {lsize/1024:5.0f} KB'
        f'  bbox {entry["bbox"]}  {time.time()-t0:5.1f}s')


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    only = set(argv)
    todo = [dict(DEFAULTS, **e) for e in A if not only or e['name'] in only or e['src'] in only]
    os.makedirs(TMP, exist_ok=True)
    idx_path = os.path.join(OUT, 'INDEX.json')
    index = {}
    if only and os.path.exists(idx_path):
        with open(idx_path) as f:
            index = json.load(f).get('assets', {})
    by_src = {}
    for e in todo:
        by_src.setdefault(e['src'], []).append(e)
    for src, es in by_src.items():
        gj, path = import_source(src, es[0]['cat'])
        for e in es:
            try:
                process(e, gj, path, index)
            except Exception as ex:  # keep going; report at the end
                import traceback
                traceback.print_exc()
                log('FAILED', e['name'], ex)
    # drop stale files from assets no longer in the table
    names = {e['name'] for e in A}
    index = {k: v for k, v in index.items() if k in names}
    for f in glob.glob(os.path.join(OUT, '*.glb')):
        n = os.path.basename(f)[:-4]
        if n.endswith('_lod1') or n.endswith('_lod2'):
            n = n[:-5]
        if n not in names:
            os.remove(f)
    total = sum(os.path.getsize(f) for f in glob.glob(os.path.join(OUT, '*.glb')))
    meta = {
        'version': 1,
        'about': 'Scanned CC0 assets (Poly Haven). Meters, +Y up, pivot at base centre, front/cliff face toward +Z. '
                 'embed = metres of the mesh below y=0 (scan skirt; keep it buried). LOD1 files embed 128 px fallback '
                 'textures: for best results reuse the LOD0 materials on LOD1 geometry (same UV layout). Cliffs also have a ~6% '
                 'lod2 (64 px fallback textures) for far distances. '
                 'dark = mean albedo luminance < 0.2 (reads as basalt).',
        'totalBytes': total,
        'assets': dict(sorted(index.items())),
    }
    with open(idx_path, 'w') as f:
        json.dump(meta, f, indent=1)
    write_credits()
    log(f'done: {len(index)} assets, {total/1048576:.1f} MB')


PRETTY = lambda s: s.replace('_', ' ').title()


def write_credits():
    srcs = sorted({e['src'] for e in A}, key=str.lower)
    lines = ['# CC0 asset credits', '',
             'All models in this folder are derived from **Poly Haven** assets (https://polyhaven.com), released under '
             '**CC0 1.0** (public domain). Sources were fetched from the GitHub mirror `zuujis-cc0/polyhaven-models-*` '
             'and decimated / re-textured for the game by `blender/cc0_optimize.py`. Attribution is not required; '
             'we credit Poly Haven and its artists anyway.', '',
             '| Game asset(s) | Poly Haven source | Link |', '|---|---|---|']
    for s in srcs:
        outs = [e['name'] for e in A if e['src'] == s]
        lines.append(f'| {", ".join(outs)} | {PRETTY(s)} (`{s}`) | https://polyhaven.com/a/{s} |')
    lines.append('')
    with open(os.path.join(OUT, 'CREDITS.md'), 'w') as f:
        f.write('\n'.join(lines))


if __name__ == '__main__':
    main()
