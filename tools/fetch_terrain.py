"""Download the CC0 Poly Haven ground materials used by the terrain (via the zuujis-cc0 GitHub mirror)
and pack each into three game textures in web/assets/terrain/:
  <layer>_a.jpg  albedo (diffuse x ambient occlusion), 1024
  <layer>_m.jpg  R,G = tangent normal xy (OpenGL), B = roughness, 1024
  <layer>_h.jpg  height (displacement), 512
Run: python3 tools/fetch_terrain.py"""
import os, sys, urllib.request, io
from PIL import Image, ImageChops, ImageEnhance

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'assets_src', 'terrain')
OUT = os.path.join(ROOT, 'web', 'assets', 'terrain')
os.makedirs(SRC, exist_ok=True); os.makedirs(OUT, exist_ok=True)

# order = texture-array layer index used by web/js/world/terrain.js
LAYERS = [
    ('sand',    'polyhaven-textures-ground-and-terrain',   'coast_sand_01'),
    ('wetsand', 'polyhaven-textures-ground-and-terrain',   'damp_beach_sand'),
    ('grass',   'polyhaven-textures-ground-and-terrain-5', 'sparse_grass'),
    ('jungle',  'polyhaven-textures-ground-and-terrain-2', 'forest_leaves_02'),
    ('dirt',    'polyhaven-textures-ground-and-terrain-4', 'rocky_trail'),
    ('basalt',  'polyhaven-textures-stone-3',              'rock_face_04'),
    ('rock',    'polyhaven-textures-stone',                'cliff_side'),
    ('ash',     'polyhaven-textures-ground-and-terrain',   'burned_ground_01'),
    ('scoria',  'polyhaven-textures-ground-and-terrain-4', 'red_laterite_soil_stones'),
    ('reef',    'polyhaven-textures-ground-and-terrain',   'coral_gravel'),
]

# per-layer grading: saturation multiplier and a roughness floor (volcanic ash and rock are matte)
GRADE = {'rock': {'sat': 0.42}, 'basalt': {'sat': 0.8, 'rough_min': 0.7}, 'ash': {'sat': 0.7, 'rough_min': 0.82}}

def get(repo, asset, kind):
    # Poly Haven names the colour map either _diff or _diffuse
    for k in ([kind, 'diffuse'] if kind == 'diff' else [kind]):
        fn = f'{asset}_{k}_1k.jpg'
        path = os.path.join(SRC, fn)
        if os.path.exists(path): return Image.open(path)
        url = f'https://raw.githubusercontent.com/zuujis-cc0/{repo}/HEAD/{asset}/1k/{fn}'
        try:
            with urllib.request.urlopen(url, timeout=120) as r: data = r.read()
        except Exception as e:
            last = e; continue
        open(path, 'wb').write(data)
        return Image.open(path)
    raise last

for name, repo, asset in LAYERS:
    diff = get(repo, asset, 'diff').convert('RGB').resize((1024, 1024), Image.LANCZOS)
    arm = get(repo, asset, 'arm').convert('RGB').resize((1024, 1024), Image.LANCZOS)
    nor = get(repo, asset, 'nor_gl').convert('RGB').resize((1024, 1024), Image.LANCZOS)
    disp = get(repo, asset, 'disp').convert('L').resize((512, 512), Image.LANCZOS)
    ao, rough, _ = arm.split()
    # soften AO a little so it reads as crevice darkening, not dirt
    ao = ao.point(lambda v: int(255 - (255 - v) * 0.75))
    albedo = ImageChops.multiply(diff, Image.merge('RGB', (ao, ao, ao)))
    g = GRADE.get(name, {})
    if 'sat' in g: albedo = ImageEnhance.Color(albedo).enhance(g['sat'])
    if 'rough_min' in g:
        lo = g['rough_min']; rough = rough.point(lambda v: int(255 * lo + v * (1 - lo)))
    nr, ng, _ = nor.split()
    albedo.save(os.path.join(OUT, f'{name}_a.jpg'), quality=88, subsampling=0)
    Image.merge('RGB', (nr, ng, rough)).save(os.path.join(OUT, f'{name}_m.jpg'), quality=90, subsampling=0)
    disp.save(os.path.join(OUT, f'{name}_h.jpg'), quality=88)
    print('packed', name, asset)

open(os.path.join(OUT, 'CREDITS.md'), 'w').write('# Terrain materials\n\nAll from Poly Haven (polyhaven.com), CC0, via the zuujis-cc0 mirror:\n\n' + '\n'.join(f'- {n}: {a}' for n, _, a in LAYERS) + '\n')
