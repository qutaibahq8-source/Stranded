"""STRANDED — build every 3D asset with Blender (bpy, headless).

Run from the repo root:
    python blender/build_assets.py            # build + export + verify + renders
    ... build_assets.py --only plane,smuggler                           # subset
    ... build_assets.py --no-render                                     # skip Cycles previews
    ... build_assets.py --render-only                                   # previews from existing GLBs

Outputs:
    web/assets/<name>.glb      game-ready glTF binaries (+Y up, front = +Z)
    unreal_export/<name>.fbx   FBX copies for Unreal Engine 5
    blender/renders/*.png      Cycles preview stills
"""
import argparse
import importlib
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)
OUT_GLB = os.path.join(ROOT, 'web', 'assets')
OUT_FBX = os.path.join(ROOT, 'unreal_export')
RENDERS = os.path.join(HERE, 'renders')

import bpy  # noqa: E402
from sl_core import reset_scene, export, scene_tris  # noqa: E402

# name -> (module, builder function, required node names, checks)
# checks: dict of axis -> (min, max) on the re-imported Blender bounding box (x = span, y = length, z = height)
REGISTRY = [
    ('plane', 'sl_plane', 'build_plane', 'REQUIRED', {'x': (14.4, 14.8), 'y': (9.3, 9.7), 'z': (4.2, 4.7)}),
    ('smuggler', 'sl_characters', 'build_smuggler', 'SMUGGLER_NODES', {'z': (1.75, 1.85)}),
    ('palm_a', 'sl_vegetation', 'build_palm_a', 'PALM_NODES', {'z': (11.0, 14.5)}),
    ('palm_b', 'sl_vegetation', 'build_palm_b', 'PALM_NODES', {'z': (11.0, 14.5)}),
    ('tree_broadleaf', 'sl_vegetation', 'build_tree', None, {'z': (14.5, 17.5)}),
    ('bush', 'sl_vegetation', 'build_bush', None, {'z': (0.8, 1.6)}),
    ('fern', 'sl_vegetation', 'build_fern', None, {'z': (0.4, 1.2)}),
    ('shack', 'sl_structures', 'build_shack', None, {'x': (5.5, 8.0)}),
    ('dock', 'sl_structures', 'build_dock', None, {'y': (29.0, 31.5)}),
    ('speedboat', 'sl_structures', 'build_speedboat', None, {'y': (6.7, 7.6)}),
    ('bunker', 'sl_structures', 'build_bunker', None, {'x': (7.0, 8.5), 'y': (5.0, 7.0)}),
    ('lighthouse', 'sl_structures', 'build_lighthouse', None, {'z': (21.0, 23.0)}),
    ('watchtower', 'sl_structures', 'build_watchtower', None, {'z': (6.5, 8.0)}),
    ('fuel_tank', 'sl_structures', 'build_fuel_tank', None, {'x': (5.5, 7.0)}),
    ('crate', 'sl_props', 'build_crate', None, {}),
    ('barrel', 'sl_props', 'build_barrel', None, {'z': (0.85, 0.92)}),
    ('jerrycan', 'sl_props', 'build_jerrycan', None, {'z': (0.44, 0.56)}),
    ('workbench', 'sl_props', 'build_workbench', None, {}),
    ('generator', 'sl_props', 'build_generator', None, {}),
    ('tent', 'sl_props', 'build_tent', None, {}),
    ('rifle', 'sl_weapons', 'build_rifle', 'RIFLE_NODES', {'y': (0.8, 1.0)}),
    ('pistol', 'sl_weapons', 'build_pistol', 'PISTOL_NODES', {'y': (0.17, 0.24)}),
    ('hatchet', 'sl_weapons', 'build_hatchet', None, {}),
    ('spear', 'sl_weapons', 'build_spear', None, {'y': (1.7, 2.1)}),
    ('bow', 'sl_weapons', 'build_bow', 'BOW_NODES', {'z': (1.3, 1.6)}),
    ('torch', 'sl_weapons', 'build_torch', 'TORCH_NODES', {}),
    ('boar', 'sl_characters', 'build_boar', 'BOAR_NODES', {'y': (1.25, 1.6)}),
    ('crab', 'sl_characters', 'build_crab', None, {}),
]

TRI_LIMITS = {'palm_a': 2500, 'palm_b': 2500, 'tree_broadleaf': 3000, 'bush': 600, 'fern': 600}


def build_one(name, modname, fn, quiet=False):
    mod = importlib.import_module(modname)
    reset_scene()
    t = time.time()
    getattr(mod, fn)()
    tris = scene_tris()
    glb = os.path.join(OUT_GLB, name + '.glb')
    fbx = os.path.join(OUT_FBX, name + '.fbx')
    export(glb, fbx)
    kb = os.path.getsize(glb) / 1024
    print(f'[asset] {name:16s} tris={tris:6d}  glb={kb:8.1f} KB  ({time.time() - t:.1f}s)', flush=True)
    return tris, kb


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--no-render', action='store_true')
    ap.add_argument('--no-verify', action='store_true')
    ap.add_argument('--render-only', action='store_true')
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    args = ap.parse_args(argv)
    os.makedirs(OUT_GLB, exist_ok=True)
    os.makedirs(OUT_FBX, exist_ok=True)
    only = set(a for a in args.only.split(',') if a)
    stats = {}
    failed = []
    if not args.render_only:
        for name, modname, fn, _, _ in REGISTRY:
            if only and name not in only:
                continue
            try:
                stats[name] = build_one(name, modname, fn)
            except Exception:
                failed.append(name)
                print(f'[asset] {name} FAILED', flush=True)
                traceback.print_exc()
        if not args.no_verify:
            import sl_verify
            sl_verify.verify(REGISTRY, OUT_GLB, only, stats, TRI_LIMITS)
    if not args.no_render and not only:
        import sl_verify
        sl_verify.render_previews(OUT_GLB, RENDERS)
    total = sum(os.path.getsize(os.path.join(OUT_GLB, f)) for f in os.listdir(OUT_GLB) if f.endswith('.glb'))
    print(f'[asset] total web/assets size: {total / 1024 / 1024:.2f} MB')
    if failed:
        print('[asset] FAILED:', ', '.join(failed))
        sys.exit(1)


if __name__ == '__main__':
    main()
