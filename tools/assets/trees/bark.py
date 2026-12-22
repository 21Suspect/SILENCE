"""
The trunk bark of the four forest species (game/render/world/forest.ts), made from scans already in the repo or its source
cache. Run from anywhere; needs numpy, scipy and Pillow.

  python3 tools/assets/world-v2/library.py fetch   # once: the pine_bark scan into work/materials/src
  python3 tools/assets/trees/bark.py               # writes public/world/trees/{pine,spruce}/bark-*.jpg and the two broadleaf colours

Why the maps are made here and not taken as scanned: the conifers' film-asset barks are dense, even nubble with almost no
value contrast (linear albedo spread .013 on a mean of .043), which on a 0.6 m trunk reads as grey stucco however it is lit.

  pine    Poly Haven pine_bark (Dimitrios Savva, CC0), 2 m square: deep long plates, the lower Scots pine. It has no height
          map, so one is integrated from its normals (Frankot-Chellappa; the scan tiles, so the periodic FFT solution is
          exact), its occlusion is baked into the colour, and its orange flaking patches are greyed to a grey-brown (calmed).
  spruce  the fir scan's small scales (Poly Haven fir_tree_01) with their contrast put back: the local mean is kept, what
          differs from it is stretched by 1.7, and the crevices (height integrated from the normals) are darkened.
  birch   the cgbookcase birch with its pale bark lifted to a silver birch's (linear .45 to .55 where it read .24) and the
          brown of its broad stripes greyed; the black fissures stay black.
  oak     the jolcham oak without its lichen, moss and stains (evened, calmed): its grain and relief are kept, its furrows
          darkened and its ridges worn pale by the scan's own height, at a mean of .1 linear.

The albedos are physical and the materials in the game are white (times each tree's vertex colour). The originals of the
three derived maps are read from commit b35d6c5 (they were committed there as packed by pack.py), so re-running is exact.
"""
import io, os, subprocess, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
SRC = os.path.join(ROOT, 'work/materials/src/pine_bark')
TREES = os.path.join(ROOT, 'public/world/trees')
VARIETY = os.path.join(ROOT, 'public/plantassets/forest-variety')
ORIGINALS = 'b35d6c5'
Y = np.array([.2126, .7152, .0722], np.float32)

def decode(image, gray=False):
    return np.asarray(image.convert('L' if gray else 'RGB'), np.float32) / 255

def original(path, gray=False):
    data = subprocess.run(['git', '-C', ROOT, 'show', f'{ORIGINALS}:{path}'], capture_output=True, check=True).stdout
    return decode(Image.open(io.BytesIO(data)), gray)

def lin(a): return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)
def srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

def save(path, a, quality, size=None):
    image = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    if size and image.size != size: image = image.resize(size, Image.LANCZOS)
    # 4:4:4 so the orange and the grey of neighbouring plates, and the normals' two axes, do not bleed into each other.
    image.save(path, quality=quality, subsampling=0 if a.ndim == 3 else -1, optimize=True)
    print(f'{os.path.relpath(path, ROOT)}  {image.size[0]}x{image.size[1]}  {os.path.getsize(path) // 1024} KiB')

def height_from_normal(n):
    """OpenGL tangent normals back into height (periodic): the slopes' Fourier transform divided by the frequencies."""
    nx, ny, nz = n[..., 0] * 2 - 1, n[..., 1] * 2 - 1, np.maximum(n[..., 2] * 2 - 1, .2)
    p, q = -nx / nz, ny / nz   # dh/dcolumn, dh/drow (rows run down, the normal's y up)
    h, w = p.shape
    wx, wy = 2 * np.pi * np.fft.fftfreq(w)[None, :], 2 * np.pi * np.fft.fftfreq(h)[:, None]
    d = wx ** 2 + wy ** 2
    d[0, 0] = 1
    spectrum = (-1j * wx * np.fft.fft2(p) - 1j * wy * np.fft.fft2(q)) / d
    spectrum[0, 0] = 0
    return np.real(np.fft.ifft2(spectrum)).astype(np.float32)

def level(h, sigma, clip=.005):
    """High-passed over a wrap-around blur and its tails clipped, so black and white are the deepest and shallowest bark
    (bark-relief.ts reads the relief depth as the metres between them), as pack.py levels the scans' displacement."""
    h = h - gaussian_filter(h, sigma, mode='wrap')
    lo, hi = np.quantile(h, [clip, 1 - clip])
    return np.clip((h - lo) / (hi - lo), 0, 1)

def scaled(colour, mean):
    """To a mean luminance, by one factor."""
    return colour * (mean / float((colour @ Y).mean()))

def calmed(a, hue=35., spread=4., saturation=.235, ceiling=.34):
    """
    An sRGB colour map brought to a grey-brown, pixel by pixel: every hue to within `spread` degrees of `hue`, saturation
    scaled to a mean of `saturation` and no pixel over `ceiling`, each pixel's linear luminance left as it was (so the
    plates, the furrows and their contrast stay).
    """
    v, low = a.max(-1), a.min(-1)
    c = np.maximum(v - low, 1e-6)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(v == r, ((g - b) / c) % 6, np.where(v == g, (b - r) / c + 2, (r - g) / c + 4)) * 60
    s = (v - low) / np.maximum(v, 1e-6)
    away = (h - hue + 180) % 360 - 180
    h = (hue + np.clip(away * .25, -spread, spread)) % 360
    s = np.minimum(s * (saturation / float(s.mean())), ceiling)
    k = lambda n: (n + h / 60) % 6
    out = np.stack([v - v * s * np.clip(np.minimum(k(n), 4 - k(n)), 0, 1) for n in (5, 3, 1)], -1)
    return srgb(lin(out) * ((lin(a) @ Y) / np.maximum(lin(out) @ Y, 1e-6))[..., None])

def evened(y, sigmas, share):
    """
    A luminance with its patches taken out and its grain left in: what a blur of each `sigma` (pixels) still sees is brought `share` of the
    way to the map's mean, so a lichen disc or a moss cushion is as light as the bark round it and the cracks across it stay.
    """
    for sigma in sigmas:
        local = np.maximum(gaussian_filter(y, sigma, mode='wrap'), 1e-3)
        y = y * (float(y.mean()) / local) ** share
    return y

def pine():
    colour, normal, orm = (decode(Image.open(os.path.join(SRC, f'{m}.jpg'))) for m in ('color', 'normal', 'orm'))
    height = level(height_from_normal(normal), 60)
    c = lin(colour) * orm[..., 0:1] ** .8
    y = (c @ Y)[..., None]
    c = y + (c - y) * .82                       # the scan's orange a shade greyer: a weathered lower stem
    c *= .55 + .75 * height[..., None]          # furrows keep the sky out as the ridges catch it, at any distance
    y = (c @ Y)[..., None]
    c *= np.where(y > .16, (.16 + (y - .16) * .3) / np.maximum(y, 1e-3), 1)   # the scan's white resin runs, which repeat
    out = os.path.join(TREES, 'pine')
    # No orange plates: the pine stands among spruces (their bark: hue 35, saturation .29) and reads as one of their family.
    save(os.path.join(out, 'bark-color.jpg'), calmed(srgb(scaled(c, .088))), 90)
    save(os.path.join(out, 'bark-normal.jpg'), normal, 90)
    save(os.path.join(out, 'bark-height.jpg'), height, 92, (1024, 1024))
    save(os.path.join(out, 'bark-roughness.jpg'), orm[..., 1], 88, (1024, 1024))

def spruce():
    colour = lin(original('public/world/trees/spruce/bark-color.jpg'))
    normal = original('public/world/trees/spruce/bark-normal.jpg')
    height = level(height_from_normal(normal), 24)
    y = (colour @ Y)[..., None]
    local = gaussian_filter(y[..., 0], 24, mode='wrap')[..., None]
    lum = np.maximum(local + (y - local) * 1.7, .004) * (.45 + 1.1 * height[..., None])
    c = colour / np.maximum(y, 1e-3) * lum
    c *= np.array([1.06, .99, .92], np.float32)   # Norway spruce: a reddish grey-brown, not the fir's ash
    out = os.path.join(TREES, 'spruce')
    # Its green and ochre algae patches went by at arm's length as blotches: one hue, one tone, only the scales differ.
    y = (c @ Y)
    c = c * (evened(y, (90,), .8) / np.maximum(y, 1e-4))[..., None]
    save(os.path.join(out, 'bark-color.jpg'), calmed(srgb(scaled(c, .088)), 33, 5, .24, .36), 90)
    save(os.path.join(out, 'bark-height.jpg'), height, 92, (1024, 1024))

def birch():
    c = lin(original('public/plantassets/forest-variety/birch-diff.jpg'))
    y = (c @ Y)[..., None]
    # The pale paper is lifted, the black fissures are left as they were; the middle tones lose most of their brown.
    pale = smooth(y, .09, .3)
    grey = y + (c - y) * (1 - .45 * smooth(y, .03, .12) * (1 - .35 * pale))
    out = grey * (1 + .95 * pale) * (1 - .12 * (1 - pale) * smooth(y, .04, .1))
    out *= 1 + pale * (np.array([1.02, 1, .94], np.float32) - 1)   # cream rather than blue-white under the sky
    # The moss in its rough stripes is greyed to bark, or a stand of them was spotted green.
    grey = calmed(srgb(np.clip(out, 0, 1)), 34, 6, .2, .3)
    out = out + (lin(grey) - out) * (1 - pale) * .85
    out = .54 - np.log1p(np.exp((.54 - out) * 14)) / 14   # a soft ceiling: nothing on bark reflects more than about .52
    normal = original('public/plantassets/forest-variety/birch-normal.jpg')
    normal[..., 1] = 1 - normal[..., 1]   # DirectX
    save(os.path.join(VARIETY, 'birch-height.jpg'), level(height_from_normal(normal), 128), 92, (1024, 2048))
    save(os.path.join(VARIETY, 'birch-diff.jpg'), srgb(np.maximum(out, .012)), 88)

def oak():
    """The scanned stem is spotted all over (mint lichen discs, moss, a red-brown stain): its grain and its relief are kept, its spots not."""
    c = lin(original('public/plantassets/forest-variety/oak-diff.jpg'))
    # Its packed height map stood upside down against its normals (correlation -.89: every crack a ridge), and so did the birch's; both
    # are read off the normals here, as the conifers' are.
    stand = height_from_normal(original('public/plantassets/forest-variety/oak-normal.jpg'))
    h, fine = level(stand, 64), level(stand, 10)
    save(os.path.join(VARIETY, 'oak-height.jpg'), h, 92, (1024, 2048))
    y = evened(np.maximum(c @ Y, .004), (60, 18, 7, 3), .9)
    # Under the spots the bark is told by its relief: grey worn ridges, brown dark furrows, as the pine's scan is packed. Of the scan's
    # own colour only the finest grain is left: the lichen's hue came through any calming as grey scabs.
    y = y ** .45 * (.4 + .95 * h) * (.42 + 1.16 * fine)
    ridge = smooth(h * .6 + fine * .4, .25, .7)[..., None]
    tint = np.array([1.26, .96, .64], np.float32) * (1 - ridge) + np.array([1.16, .98, .76], np.float32) * ridge
    save(os.path.join(VARIETY, 'oak-diff.jpg'), srgb(np.maximum(scaled(y[..., None] * tint, .1), .008)), 90)

if __name__ == '__main__':
    for name in sys.argv[1:] or ['pine', 'spruce', 'birch', 'oak']:
        {'pine': pine, 'spruce': spruce, 'birch': birch, 'oak': oak}[name]()
