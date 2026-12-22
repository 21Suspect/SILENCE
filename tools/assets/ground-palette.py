"""
The forest floor's one palette: the ground scans (public/textures/ground) come from five shoots under different light, and
side by side they read as orange earth, emerald moss and pale straw. Each colour map is brought to one damp Baltic floor here:
its saturation turned down about its own luminance, then scaled so its mean albedo (linear) lands on the target. The height
in the alpha channel is untouched. Always starts from the originals in git, so it can be run again:

  python3 tools/assets/ground-palette.py            # needs Pillow and numpy
"""
import io, os, subprocess
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
ORIGINAL = 'b35d6c5'
# layer: (mean linear albedo, saturation kept). Brown needles, olive-green moss, grey-brown stone; nothing above .12 mean.
# Keep them warm: the floor in shade is lit by blue sky, and a first set with blue at .42 of red turned it grey-teal.
LAYERS = {
    'floor': ((.095, .070, .023), .92),
    'litter': ((.112, .076, .028), .90),
    'roots': ((.088, .061, .029), .92),
    'moss': ((.054, .068, .016), .95),
    'rocky': ((.125, .100, .068), .85),
}
Y = np.array([.2126, .7152, .0722], np.float32)

for layer, (target, kept) in LAYERS.items():
    path = f'public/textures/ground/{layer}-color.webp'
    data = subprocess.run(['git', 'show', f'{ORIGINAL}:{path}'], cwd=ROOT, capture_output=True, check=True).stdout
    a = np.asarray(Image.open(io.BytesIO(data)).convert('RGBA'), np.float32) / 255
    rgb = a[..., :3]
    linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
    luma = (linear @ Y)[..., None]
    linear = np.clip(luma + (linear - luma) * kept, 0, 1)
    for _ in range(3):  # the clip eats a little of the gain
        linear = np.clip(linear * (np.array(target, np.float32) / linear.reshape(-1, 3).mean(0)), 0, 1)
    out = np.where(linear <= .0031308, linear * 12.92, 1.055 * linear ** (1 / 2.4) - .055)
    image = Image.fromarray((np.clip(np.dstack([out, a[..., 3]]), 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    image.save(os.path.join(ROOT, path), quality=90, alpha_quality=100, method=6, exact=True)
    print(layer, 'mean linear', linear.reshape(-1, 3).mean(0).round(3), os.path.getsize(os.path.join(ROOT, path)) // 1024, 'KiB')
