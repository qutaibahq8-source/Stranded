"""Bake 8-direction impostor atlases for the big vegetation (palms, trees) and register them in INDEX.json.

Rendering is done by three.js itself (tools/vegview/impostor.html, headless Chromium via Playwright) so the impostors use
exactly the GLB materials; this script drives it, then dilates colour under the alpha (no dark mip fringes) and writes
  web/assets/veg/palm_impostors.png   (+ _n.jpg normal atlas, + .json frame info)
  web/assets/veg/tree_impostors.png   (+ _n.jpg, + .json)
Needs the vegview server: node tools/serve.mjs 8082 tools/vegview   (tools/vegview/assets -> web/assets)
Run: /tmp/claude-0/bpyvenv/bin/python blender/veg_impostors.py   (plain python3 with numpy + Pillow also works)
"""
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from veg_common import OUT, RENDER_TMP, ROOT, dilate_rgb, index_update, save_image  # noqa: E402

SETS = {
    'palm_impostors': ['palm_tall', 'palm_medium', 'palm_beach_lean'],
    'tree_impostors': ['tree_tropical_a', 'tree_tropical_b'],
}
FRAME, VIEWS = 256, 8
PORT = os.environ.get('VEGVIEW_PORT', '8082')

DOC = ('Impostor atlas: one row per item, one column per view; view k was rendered by an orthographic camera at object-space '
       'direction (sin(k*2pi/N), 0, cos(k*2pi/N)) looking at the Y axis. Frame k for a viewer at world angle '
       'a = atan2(dx, dz) (object->camera) of an instance with yaw psi is round((a - psi) / (2pi/N)) mod N. Each frame is a '
       'square of `size` metres centred at height `centerY` above the asset origin (billboard: cylindrical, rotate about Y '
       'to face the camera; image right = camera right). Albedo is unlit sRGB with alpha cut-out (alphaTest 0.5) and canopy '
       'occlusion baked in; the normal atlas is in frame space (x right, y up, z toward the viewer) = tangent space of the '
       'billboard quad, so it works as a regular normalMap. See web/js/world/vegimpostor.js.')


def main():
    entries = {}
    for name, items in SETS.items():
        cmd = ['node', f'{ROOT}/tools/vegview/bake_impostors.mjs', RENDER_TMP, name, ','.join(items), str(FRAME), str(VIEWS), PORT]
        r = subprocess.run(cmd, capture_output=True, text=True)
        print(r.stdout.strip(), r.stderr.strip()[-400:])
        if r.returncode:
            raise SystemExit('bake failed')
        meta = json.load(open(f'{RENDER_TMP}/{name}_raw.json'))
        a = np.asarray(Image.open(f'{RENDER_TMP}/{name}_albedo_raw.png').convert('RGBA'), dtype=np.float64) / 255.0
        n = np.asarray(Image.open(f'{RENDER_TMP}/{name}_normal_raw.png').convert('RGBA'), dtype=np.float64) / 255.0
        alpha = a[..., 3]
        col = dilate_rgb(a[..., :3], alpha)
        nrm = dilate_rgb(np.where(alpha[..., None] > 0.02, n[..., :3], np.array([0.5, 0.5, 1.0])), alpha)
        s1 = save_image(col, f'{OUT}/{name}.png', alpha=alpha)
        s2 = save_image(nrm, f'{OUT}/{name}_n.jpg', quality=88)
        meta.update({'albedo': f'{name}.png', 'normal': f'{name}_n.jpg', 'doc': DOC})
        json.dump(meta, open(f'{OUT}/{name}.json', 'w'), indent=1)
        print(name, meta['atlas'], s1 // 1024, 'KB', s2 // 1024, 'KB', flush=True)
        for it, m in meta['items'].items():
            entries[it] = {'impostor': {'atlas': f'{name}.png', 'normal': f'{name}_n.jpg', 'json': f'{name}.json',
                                        'row': m['row'], 'views': VIEWS, 'size': m['size'], 'centerY': m['centerY']}}
    index_update(entries)


if __name__ == '__main__':
    main()
