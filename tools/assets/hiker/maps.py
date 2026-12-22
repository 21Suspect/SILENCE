"""
Packs work/hiker/low.npz (build.py -- bake) for the game: public/world/hiker/hiker.bin with game/data/hiker.json saying where everything lies,
and three maps: color.jpg (sRGB), normal.jpg (OpenGL), surface.jpg (occlusion, roughness, cloth).

  python tools/assets/hiker/maps.py
"""
import json, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
OUT = os.path.join(ROOT, 'public/world/hiker'); os.makedirs(OUT, exist_ok=True)
d = np.load(os.path.join(ROOT, 'work/hiker/low.npz'))
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.clip(x, 1e-6, 1) ** (1 / 2.4) - .055)


def save(name, a, quality):
    im = Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255 + .5)); im.save(os.path.join(OUT, name), quality=quality, subsampling=0 if name != 'color.jpg' else 2, optimize=True); print(name, im.size, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB')


ao = d['map_ao'].astype(np.float32)[..., 0]; rough = d['map_rough'].astype(np.float32)[..., 0]
def mend(a, bad):
    """Fills the marked texels from round about them, coarse to fine."""
    levels, v, w = [], a * ~bad[..., None], (~bad).astype(np.float32); half = lambda x: (x[::2, ::2] + x[1::2, ::2] + x[::2, 1::2] + x[1::2, 1::2]) / 4
    while v.shape[0] > 1: levels.append((v, w)); v, w = half(v), half(w)
    out = v / np.maximum(w, 1e-6)[..., None]
    for v, w in reversed(levels): up = out.repeat(2, 0).repeat(2, 1); out = v + up * (1 - w)[..., None] if w.max() <= 1 else v; out = np.where(w[..., None] > 1e-6, v / np.maximum(w, 1e-6)[..., None] * np.minimum(w, 1)[..., None] + up * (1 - np.minimum(w, 1))[..., None], up)
    return np.where(bad[..., None], out, a)


# A ray that starts inside a neighbouring fold meets the cloth's dark inside: black nicks. No outside is that dark, so those texels are filled in.
baked = np.abs(d['map_normal'].astype(np.float32)).sum(-1) > .1; bad = baked & (ao < .09); wide = bad.copy()
for _ in range(2): wide |= np.roll(wide, 1, 0) | np.roll(wide, -1, 0) | np.roll(wide, 1, 1) | np.roll(wide, -1, 1)
hole = wide | ~baked; print('mended', round(100 * wide[baked].mean(), 2), '% of the texels')
# Colour does not care about shade: there only what no ray reached is filled, or a dark crease would take the tone of the next chart.
missed = d['map_color'].astype(np.float32).sum(-1) < 1e-4
fields = {k: mend(d['map_' + k].astype(np.float32), missed if k in ('color', 'rough') else hole) for k in ('color', 'rough', 'normal', 'ao')}; ao, rough = np.where(wide & ~missed, np.minimum(fields['ao'][..., 0], .55), fields['ao'][..., 0]), fields['rough'][..., 0]
# The folds' own shade is partly in the colour: under a flat grey sky the game's occlusion alone leaves them too shallow.
color = fields['color'] * (.62 + .38 * ao)[..., None]
save('color.jpg', srgb(color), 92); save('normal.jpg', fields['normal'], 93); save('surface.jpg', np.stack((ao, rough, np.zeros_like(ao)), -1), 88)

# UVs as Blender has them (v up): the game loads the maps the usual way for a plain image, flipped, not as a GLB's.
n = len(d['position']); parts = []; layout = {}; at = 0
w = d['weight']; q = np.floor(w * 255 + .5).astype(int); q[:, 0] += 255 - q.sum(1)
for name, a in (('position', d['position'].astype('<f4')), ('uv', d['uv'].astype('<f4')), ('normal', np.int8(np.clip(np.round(d['normal'] * 127), -127, 127))), ('joint', d['joint'].astype(np.uint8)), ('weight', q.astype(np.uint8)), ('kind', d['kind'].astype(np.uint8)), ('index', d['index'].astype('<u2' if n < 65536 else '<u4'))):
    a = np.asarray(a, '<f4') if name in ('position', 'uv') else a
    if name == 'normal': a = np.concatenate((a, np.zeros((n, 1), np.int8)), 1)
    b = a.tobytes(); layout[name] = [at, a.size]; b += b'\0' * (-len(b) % 4); parts.append(b); at += len(b)
open(os.path.join(OUT, 'hiker.bin'), 'wb').write(b''.join(parts)); starts = np.concatenate(((0,), np.cumsum(d['counts'])))
meta = dict(vertices=n, layout=layout, kinds=[str(k) for k in d['kinds']], regions={str(r): [int(starts[i]) * 3, int(d['counts'][i]) * 3] for i, r in enumerate(d['regions'])}, bindArm=38)
json.dump(meta, open(os.path.join(ROOT, 'game/data/hiker.json'), 'w', newline='\n'), separators=(',', ':')); print('hiker.bin', at // 1024, 'KB', n, 'vertices', len(d['index']), 'triangles')
import subprocess
subprocess.run(['node', os.path.join(ROOT, 'tools/assets/hiker/lod.mjs')], check=True, cwd=ROOT)
