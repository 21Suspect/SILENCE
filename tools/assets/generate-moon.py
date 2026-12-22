#!/usr/bin/env python3
"""Bakes the moon the sky draws (game/render/world/sun-moon.ts): public/sky/moon.webp, the near side as an orthographic disc.

The source is NASA's CGI Moon Kit colour map (Lunar Reconnaissance Orbiter camera), an equirectangular albedo map with longitude 0 in
the middle and north up: assets/sky/moon/lroc_color_poles_1k.jpg (https://svs.gsfc.nasa.gov/4720). `--map <file>` takes any map laid
out the same way, such as the kit's larger ones.

    python3 tools/assets/generate-moon.py [--map <file>] [--out public/sky/moon.webp]

The picture is grey: linear albedo in sRGB coding, so the game reads it back linear (texture colorSpace). North is up, east (Mare
Crisium's side) right, as seen from the northern hemisphere. The disc takes DISC of the half width (sun-moon-math.ts MOON_TEXTURE_DISC
must match), and round it the limb's own colour runs out to the corners, so the mip levels the moon is drawn with (16 to 64 texels)
never pull a dark surround into its edge. The disc's edge itself is the shader's.
"""
import argparse
import os

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DISC = 0.94

# The map is flat scientific albedo: the maria read 68 to 90 of 255, the highlands 130 to 160, Tycho 208. On screen the moon is
# added to the night sky's own light and averaged by its mip levels, and both lift the maria; these points (tuned in the lab at the
# night's exposure, grade.ts NIGHT) still land them about .5 of white and the highlands about .8, with headroom for Tycho and
# Aristarchus.
CURVE_IN = [0, 40, 68, 85, 105, 130, 150, 165, 185, 205, 235, 255]
CURVE_OUT = [0.015, 0.02, 0.036, 0.06, 0.13, 0.30, 0.45, 0.56, 0.69, 0.85, 0.96, 1.0]


def bilinear(image, x, y):
    """`image` at pixel coordinates (centres at .5), wrapping in x (longitude) and clamped in y."""
    height, width = image.shape
    x = x - 0.5
    y = np.clip(y - 0.5, 0, height - 1)
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    fx = x - x0
    fy = y - y0
    y1 = np.minimum(y0 + 1, height - 1)
    x1 = (x0 + 1) % width
    x0 = x0 % width
    top = image[y0, x0] * (1 - fx) + image[y0, x1] * fx
    bottom = image[y1, x0] * (1 - fx) + image[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def orthographic(source, size, samples=4):
    """The near side seen face on: size x size, the disc DISC of the half width, the limb's colour outside it. `samples` squared
    per texel, because towards the limb a texel covers a long sweep of longitude."""
    height, width = source.shape
    total = np.zeros((size, size))
    for i in range(samples):
        for j in range(samples):
            xs = ((np.arange(size) + (i + 0.5) / samples) / size * 2 - 1) / DISC
            ys = (1 - (np.arange(size) + (j + 0.5) / samples) / size * 2) / DISC
            x, y = np.meshgrid(xs, ys)
            r = np.hypot(x, y)
            # Outside the disc, the point on the limb in the same direction, a hair inside it.
            pull = np.minimum(1.0, 0.996 / np.maximum(r, 1e-6))
            x = x * pull
            y = y * pull
            z = np.sqrt(np.maximum(0.0, 1 - x * x - y * y))
            latitude = np.arcsin(np.clip(y, -1, 1))
            longitude = np.arctan2(x, z)
            total += bilinear(source, (longitude / (2 * np.pi) + 0.5) * width, (0.5 - latitude / np.pi) * height)
    return total / (samples * samples)


def box_blur(image, radius):
    """Three box blurs, close to a gaussian; no dependency past numpy."""
    out = image
    for _ in range(3):
        for axis in (0, 1):
            pad = [(radius + 1, radius) if a == axis else (0, 0) for a in (0, 1)]
            c = np.cumsum(np.pad(out, pad, mode='edge'), axis=axis)
            n = 2 * radius + 1
            if axis == 0:
                out = (c[n:, :] - c[:-n, :]) / n
            else:
                out = (c[:, n:] - c[:, :-n]) / n
    return out


def srgb(linear):
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(np.clip(linear, 0, None), 1 / 2.4) - 0.055)


def bake(map_path, out_path, size, quality):
    Image.MAX_IMAGE_PIXELS = 200_000_000
    source = np.asarray(Image.open(map_path).convert('L'), dtype=np.float64)
    if source.shape[1] != source.shape[0] * 2:
        raise SystemExit('the map must be equirectangular, twice as wide as it is high')
    # A larger map than the disc can show is shrunk first, or the samples would skip texels and sparkle.
    if source.shape[1] > size * 4:
        source = np.asarray(Image.fromarray(source.astype(np.float32), 'F').resize((size * 4, size * 2), Image.LANCZOS), dtype=np.float64)
    disc = orthographic(source, size)
    albedo = np.interp(disc, CURVE_IN, CURVE_OUT)
    # Drawn 16 to 50 pixels wide the mip levels average the maria's shores and Tycho's rays into the ground round them: a mild
    # local contrast at a thirtieth of the disc keeps them readable.
    albedo = np.clip(albedo + (albedo - box_blur(albedo, max(1, size // 96))) * 0.45, 0, 1)
    # The margin soft: run straight out from the limb it was spokes, which cost bytes and could show as stripes in a low mip.
    xs = ((np.arange(size) + 0.5) / size * 2 - 1) / DISC
    radius = np.hypot(*np.meshgrid(xs, xs))
    outside = np.clip((radius - 1.0) / 0.015, 0, 1)
    albedo = albedo * (1 - outside) + box_blur(albedo, max(1, size // 40)) * outside
    pixels = np.clip(np.round(srgb(albedo) * 255), 0, 255).astype(np.uint8)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    Image.fromarray(pixels, 'L').convert('RGB').save(out_path, 'WEBP', quality=quality, method=6)
    return os.path.getsize(out_path)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--map', default=os.path.join(ROOT, 'assets', 'sky', 'moon', 'lroc_color_poles_1k.jpg'),
                        help='equirectangular albedo map, longitude 0 in the middle, north up')
    parser.add_argument('--out', default=os.path.join(ROOT, 'public', 'sky', 'moon.webp'))
    parser.add_argument('--size', type=int, default=512)
    parser.add_argument('--quality', type=int, default=90)
    args = parser.parse_args()
    bytes_written = bake(args.map, args.out, args.size, args.quality)
    print(f'{args.out}: {args.size} x {args.size}, {bytes_written / 1024:.1f} KB')


if __name__ == '__main__':
    main()
