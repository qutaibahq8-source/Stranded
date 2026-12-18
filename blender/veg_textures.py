"""Prepare CC0 Poly Haven bark textures for the web (resize + re-encode). Sources in assets_src/veg/tex/.

palm_tree_bark (Poly Haven, CC0)      -> palm_bark.jpg / palm_bark_n.jpg / palm_bark_arm.jpg   (1024x2048)
chinese_hackberry_bark (Poly Haven)   -> tree_bark.jpg / tree_bark_n.jpg / tree_bark_arm.jpg   (1024x2048)
Download (see CREDITS.md): curl -sfL https://raw.githubusercontent.com/zuujis-cc0/<repo>/HEAD/<asset>/<res>/<file>
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image  # noqa: E402

from veg_common import OUT, TEX_SRC  # noqa: E402

JOBS = [
    ('palm_tree_bark_diff_2k.jpg', 'palm_bark.jpg', (1024, 2048), 84),
    ('palm_tree_bark_nor_gl_2k.jpg', 'palm_bark_n.jpg', (1024, 2048), 86),
    ('palm_tree_bark_arm_2k.jpg', 'palm_bark_arm.jpg', (512, 1024), 84),
    ('chinese_hackberry_bark_diff_1k.jpg', 'tree_bark.jpg', (1024, 2048), 84),
    ('chinese_hackberry_bark_nor_gl_1k.jpg', 'tree_bark_n.jpg', (1024, 2048), 86),
    ('chinese_hackberry_bark_arm_1k.jpg', 'tree_bark_arm.jpg', (512, 1024), 84),
]

if __name__ == '__main__':
    for src, dst, size, q in JOBS:
        im = Image.open(os.path.join(TEX_SRC, src)).convert('RGB')
        if im.size != size:
            im = im.resize(size, Image.LANCZOS)
        p = os.path.join(OUT, dst)
        im.save(p, 'JPEG', quality=q, optimize=True, progressive=True)
        print(dst, im.size, os.path.getsize(p) // 1024, 'KB')
