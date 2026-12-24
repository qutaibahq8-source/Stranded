"""Turns Poly Haven (CC0) 1K texture sets into the small web textures the game uses for man-made things.

    python3 tools/textures/surfaces.py <folder with <name>_diff.jpg, <name>_nor_gl.jpg, <name>_arm.jpg>

Writes web/assets/surf/<name>_a.webp (colour), _n.webp (normal) and _r.webp (ambient occlusion,
roughness, metalness). Sources are listed in web/assets/surf/CREDITS.md.
"""
import sys, os
from PIL import Image
import numpy as np

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'web', 'assets', 'surf')
# name: (colour size, normal size, neutral). neutral = grey the colour so the game can tint it (canvas, paint).
SETS = {
    'wood': (1024, 1024, None), 'deck': (1024, 1024, None), 'planks': (1024, 1024, None), 'painted': (1024, 1024, None),
    'tin': (1024, 1024, None), 'tinrust': (1024, 1024, None), 'rust': (1024, 512, None), 'hull': (1024, 512, None),
    'flake': (1024, 512, None), 'green': (1024, 512, None), 'concrete': (1024, 1024, None), 'plaster': (1024, 1024, None),
    'canvas': (512, 512, 0.82), 'burlap': (512, 512, None), 'thatch': (1024, 1024, None), 'bamboo': (1024, 1024, None),
}
total = 0
for name, (sa, sn, neutral) in SETS.items():
    a = Image.open(f'{SRC}/{name}_diff.jpg').convert('RGB').resize((sa, sa), Image.LANCZOS)
    if neutral:
        v = np.asarray(a).astype(np.float32) / 255
        l = v.mean(axis=2, keepdims=True); l = l / l.mean() * neutral
        a = Image.fromarray((np.clip(np.repeat(l, 3, axis=2), 0, 1) * 255).astype(np.uint8))
    if name == 'hull':      # keep the strong rust patches, clean the faint speckle back to chalky white paint
        v = np.asarray(a).astype(np.float32) / 255
        sat = (v.max(axis=2) - v.min(axis=2)) / np.maximum(v.max(axis=2), 1e-3)
        k = np.clip((sat - 0.5) / 0.35, 0, 1)[..., None]; k = k * k * (3 - 2 * k)
        paint = np.repeat(v.max(axis=2, keepdims=True), 3, axis=2) * np.array([0.98, 0.97, 0.93])
        rust = v * np.array([0.72, 0.62, 0.6])
        a = Image.fromarray((np.clip(paint * (1 - k) + rust * k, 0, 1) * 255).astype(np.uint8))
    n = Image.open(f'{SRC}/{name}_nor_gl.jpg').convert('RGB').resize((sn, sn), Image.LANCZOS)
    r = Image.open(f'{SRC}/{name}_arm.jpg').convert('RGB').resize((512, 512), Image.LANCZOS)
    for img, k, q in ((a, 'a', 78), (n, 'n', 84), (r, 'r', 74)):
        p = f'{OUT}/{name}_{k}.webp'; img.save(p, quality=q, method=6); total += os.path.getsize(p)
    m = np.asarray(a).reshape(-1, 3).mean(axis=0) / 255
    rm = np.asarray(r).reshape(-1, 3).mean(axis=0) / 255
    print(f'{name:9s} colour {m.round(2)}  ao/rough/metal {rm.round(2)}')
print(f'{total / 1048576:.1f} MB')
