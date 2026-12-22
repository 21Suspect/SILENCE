"""The needle bed under the conifers (game/render/world/ground-layers.ts, layer 'needles'): fallen spruce and pine needles,
twigs and scales laid over the root-laced soil scan (roots-color.webp / roots-surface.jpg, Poly Haven, CC0). No scan of a
needle mat is in the set, so the needles are drawn one by one, each with its own colour, height and place in the heap; the
normals come from that height. Deterministic: python tools/assets/needles.py writes needles-color.webp and needles-surface.jpg
beside the other layers (commit both)."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'public' / 'textures' / 'ground'
N = 2048
METRES = 1.67                      # the tile, as the roots scan it lies on
PX = N / METRES                    # 1226 px a metre: a needle 1.1 mm wide is 1.35 px
rng = np.random.default_rng(1977)

base = np.asarray(Image.open(ROOT / 'roots-color.webp').convert('RGBA'), dtype=np.float32) / 255.0
rgb, rheight = base[..., :3].copy(), base[..., 3].copy()


def smooth_noise(cells: int) -> np.ndarray:
    """Tileable value noise, `cells` across the tile."""
    g = rng.random((cells, cells)).astype(np.float32)
    x = np.arange(N) * cells / N
    i = x.astype(int)
    f = (x - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    a = g[np.ix_(i % cells, i % cells)]
    b = g[np.ix_(i % cells, (i + 1) % cells)]
    c = g[np.ix_((i + 1) % cells, i % cells)]
    d = g[np.ix_((i + 1) % cells, (i + 1) % cells)]
    fx, fy = f[None, :], f[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


# Patches: where the fall is fresh (orange-brown) or old (grey, dark), and where it lies thin over the roots.
fresh = smooth_noise(9) * .65 + smooth_noise(23) * .35
damp = smooth_noise(6) * .6 + smooth_noise(17) * .4
thick = smooth_noise(11) * .5 + smooth_noise(31) * .5

# The soil under them: the scan, darker and warmer (a damp humus), its roots still showing where the needles are thin.
lum = rgb @ np.array([.299, .587, .114], dtype=np.float32)
rgb = rgb * .35 + lum[..., None] * .65
rgb *= np.array([.93, .72, .52], dtype=np.float32)
rgb *= (.82 + .3 * (1 - damp))[..., None]

# Height in millimetres above the soil: the scan's own relief as 12 mm, the needles on it.
height = rheight * 12.0
roots = np.clip((rheight - np.percentile(rheight, 78)) / (np.percentile(rheight, 98) - np.percentile(rheight, 78) + 1e-6), 0, 1)


def stroke(x0, y0, x1, y1, width, colour, lift, shade=.0, taper=.35):
    """One rounded, tapering stick from (x0,y0) to (x1,y1) in pixels, laid on whatever is there."""
    pad = int(width) + 2
    xa, xb = int(np.floor(min(x0, x1))) - pad, int(np.ceil(max(x0, x1))) + pad
    ya, yb = int(np.floor(min(y0, y1))) - pad, int(np.ceil(max(y0, y1))) + pad
    xs = np.arange(xa, xb + 1)
    ys = np.arange(ya, yb + 1)
    X, Y = np.meshgrid(xs + .5, ys + .5)
    dx, dy = x1 - x0, y1 - y0
    L2 = dx * dx + dy * dy + 1e-6
    t = np.clip(((X - x0) * dx + (Y - y0) * dy) / L2, 0, 1)
    d = np.hypot(X - x0 - dx * t, Y - y0 - dy * t)
    half = width * .5 * (1 - taper * np.abs(t * 2 - 1) ** 3)
    a = np.clip(half - d + .5, 0, 1).astype(np.float32)
    if not a.any():
        return
    ix = np.ix_(ys % N, xs % N)
    round_ = np.sqrt(np.clip(1 - (d / np.maximum(half, .6)) ** 2, 0, 1)).astype(np.float32)
    h = height[ix]
    top = np.maximum(h, lift + round_ * width / PX * 1000 * .8)
    height[ix] = h * (1 - a) + top * a
    c = rgb[ix]
    tone = (.82 + .3 * round_ + shade * (t - .5)).astype(np.float32)
    rgb[ix] = c * (1 - a)[..., None] + np.asarray(colour, dtype=np.float32)[None, None, :] * tone[..., None] * a[..., None]


def srgb(r, g, b):
    return np.array([r, g, b], dtype=np.float32) / 255.0


FRESH = [srgb(146, 98, 52), srgb(158, 112, 60), srgb(128, 82, 42)]
MID = [srgb(112, 80, 50), srgb(96, 68, 44), srgb(124, 92, 60)]
OLD = [srgb(98, 84, 68), srgb(72, 56, 42), srgb(52, 40, 30), srgb(112, 100, 84)]


def needle_colour(x, y):
    f = fresh[y % N, x % N] + rng.random() * .8 - .4
    pool = FRESH if f > .7 else MID if f > .4 else OLD
    c = pool[rng.integers(len(pool))].copy()
    c *= (.82 + .36 * rng.random()) * (.82 + .3 * (1 - damp[y % N, x % N]))
    return c


def scatter_needles(count, layer_base, layer_span, pine_share):
    for k in range(count):
        x, y = rng.integers(N), rng.integers(N)
        # Thin over the roots and in the sparse patches.
        if rng.random() < roots[y, x] * .8 or rng.random() > .55 + thick[y, x] * .9:
            continue
        a = rng.random() * np.pi * 2
        lift = height[y, x] * .55 + layer_base + layer_span * (k / count)
        pine = rng.random() < pine_share
        L = (.04 + rng.random() * .03 if pine else .011 + rng.random() * .013) * PX
        w = (.0013 + rng.random() * .0005 if pine else .0011 + rng.random() * .0006) * PX
        c = needle_colour(x, y)
        bend = (rng.random() - .5) * (.35 if pine else .5)
        mx, my = x + np.cos(a) * L * .5, y + np.sin(a) * L * .5
        ex, ey = mx + np.cos(a + bend) * L * .5, my + np.sin(a + bend) * L * .5
        stroke(x, y, mx, my, w, c, lift, shade=.1, taper=.2)
        stroke(mx, my, ex, ey, w, c * .97, lift, shade=-.1, taper=.45)
        if pine:  # a Scots pine's needles fall in pairs from one foot
            a2 = a + (rng.random() - .5) * .5
            stroke(x, y, x + np.cos(a2) * L * .9, y + np.sin(a2) * L * .9, w, c * (.9 + .2 * rng.random()), lift + .4, taper=.45)


def twigs(count):
    for _ in range(count):
        x, y = float(rng.integers(N)), float(rng.integers(N))
        a = rng.random() * np.pi * 2
        L = (.03 + rng.random() ** 2 * .13) * PX
        w = (.002 + rng.random() * .0035) * PX
        c = srgb(70, 56, 43) * (.6 + .7 * rng.random())
        lift = height[int(y) % N, int(x) % N] + 2.0 + rng.random() * 4
        steps = 4
        px, py = x, y
        for s in range(steps):
            a += (rng.random() - .5) * .55
            nx, ny = px + np.cos(a) * L / steps, py + np.sin(a) * L / steps
            stroke(px, py, nx, ny, w * (1 - .5 * s / steps), c * (.92 + .16 * rng.random()), lift, taper=.05)
            if rng.random() < .3:
                b = a + (1 if rng.random() < .5 else -1) * (.7 + rng.random() * .5)
                stroke(px, py, px + np.cos(b) * L / steps * .8, py + np.sin(b) * L / steps * .8, w * .5, c, lift, taper=.4)
            px, py = nx, ny


def flakes(count):
    """Bark flakes fallen off the stems: flat angular chips, ridged and speckled, grey outside or red-brown where fresh."""
    for _ in range(count):
        x, y = int(rng.integers(N)), int(rng.integers(N))
        a = rng.random() * np.pi * 2
        L = (.012 + rng.random() ** 2 * .03) * PX
        w = L * (.35 + rng.random() * .3)
        c = (srgb(108, 72, 50) if rng.random() < .45 else srgb(82, 72, 63)) * (.65 + .55 * rng.random())
        lift = height[y, x] + 1.0 + rng.random() * 1.5
        # A ragged outline: points round an ellipse, each pushed in or out.
        corners = 9
        turn = np.arange(corners) / corners * np.pi * 2
        reach = .55 + rng.random(corners) * .65
        px, py = np.cos(turn) * reach * L * .5, np.sin(turn) * reach * w * .5
        px, py = px * np.cos(a) - py * np.sin(a), px * np.sin(a) + py * np.cos(a)
        size = int(L * 1.4) + 4
        mask = Image.new('L', (size * 4, size * 4), 0)
        ImageDraw.Draw(mask).polygon([((size / 2 + u) * 4, (size / 2 + v) * 4) for u, v in zip(px, py)], fill=255)
        alpha = np.asarray(mask.resize((size, size), Image.BOX), dtype=np.float32) / 255.0
        ys, xs = (np.arange(size) + y - size // 2) % N, (np.arange(size) + x - size // 2) % N
        ix = np.ix_(ys, xs)
        # Grain along the chip, and pits in it.
        U, V = np.meshgrid(np.arange(size) - size / 2, np.arange(size) - size / 2)
        across = -U * np.sin(a) + V * np.cos(a)
        grain = (.82 + .2 * np.sin(across * 1.3 + rng.random() * 6) + (rng.random((size, size)) - .5) * .5).astype(np.float32)
        rgb[ix] = rgb[ix] * (1 - alpha)[..., None] + c[None, None, :] * grain[..., None] * alpha[..., None]
        height[ix] = height[ix] * (1 - alpha) + np.maximum(height[ix], lift + (grain - .82) * 1.5) * alpha


def cones(count):
    """Fallen spruce cones: a brown spindle 8 to 12 cm long, its scales in overlapping rows, lying half sunk."""
    for _ in range(count):
        x, y = float(rng.integers(N)), float(rng.integers(N))
        a = rng.random() * np.pi * 2
        L = (.08 + rng.random() * .045) * PX
        w = L * (.24 + rng.random() * .07)
        c = srgb(122, 82, 50) * (.7 + .45 * rng.random())
        ux, uy = np.cos(a), np.sin(a)
        lift = height[int(y) % N, int(x) % N] + 2.5
        stroke(x, y, x + ux * L, y + uy * L, w * .8, c * .55, lift - 6.0, taper=.55)
        rows = 9
        for r in range(rows):
            t = (r + .5) / rows
            half = w * .5 * (1 - .55 * abs(t * 2 - 1) ** 2)
            for side in (-1, -.34, .34, 1):
                off = side * half * .8 + (.33 * half if r % 2 else 0)
                sx, sy = x + ux * L * t - uy * off, y + uy * L * t + ux * off
                stroke(sx - ux * L * .045, sy - uy * L * .045, sx + ux * L * .05, sy + uy * L * .05, half * .55, c * (.8 + .5 * rng.random()), lift - 1.0 - abs(side) * 1.6, shade=.35, taper=.55)


def scales(count):
    """Cone scales and bud husks: small pale-brown ovals."""
    for _ in range(count):
        x, y = float(rng.integers(N)), float(rng.integers(N))
        a = rng.random() * np.pi * 2
        L = (.005 + rng.random() * .007) * PX
        w = L * (.55 + rng.random() * .3)
        c = srgb(136, 104, 72) * (.6 + .6 * rng.random())
        stroke(x, y, x + np.cos(a) * L, y + np.sin(a) * L, w, c, height[int(y) % N, int(x) % N] + 1.5, taper=.6)


scatter_needles(62000, .5, 3.5, .03)
twigs(230)
scatter_needles(58000, 2.0, 4.5, .06)
scales(900)
twigs(90)
flakes(150)
scatter_needles(34000, 3.5, 4.5, .09)
flakes(45)
twigs(40)
cones(14)


def dead_twigs(count):
    """Bleached grey-brown twigs on top of the bed, long enough to be seen from eye height."""
    for _ in range(count):
        x, y = float(rng.integers(N)), float(rng.integers(N))
        a = rng.random() * np.pi * 2
        L = (.07 + rng.random() * .14) * PX
        w = (.004 + rng.random() * .004) * PX
        c = srgb(128, 112, 92) * (.7 + .4 * rng.random())
        lift = height[int(y) % N, int(x) % N] + 4.0
        px, py = x, y
        for s in range(4):
            a += (rng.random() - .5) * .6
            nx, ny = px + np.cos(a) * L / 4, py + np.sin(a) * L / 4
            stroke(px, py, nx, ny, w * (1 - .45 * s / 4), c, lift, taper=.05)
            if rng.random() < .35:
                b = a + (1 if rng.random() < .5 else -1) * (.7 + rng.random() * .5)
                stroke(px, py, px + np.cos(b) * L * .2, py + np.sin(b) * L * .2, w * .5, c, lift, taper=.4)
            px, py = nx, ny


dead_twigs(34)

# Height, 0..1 as the other scans keep theirs (their relief sits in a band inside the range).
lo, hi = np.percentile(height, [.3, 99.7])
h01 = np.clip(.08 + (height - lo) / (hi - lo) * .8, 0, 1)
# The relief march reads this height: a needle one texel wide standing a few millimetres drew itself as an upright strand. The
# bed lies flat: the height is softened over some 3 mm and the fine heap is left to the normals.
pad = np.pad((h01 * 255).astype(np.uint8), 16, mode='wrap')
h01 = np.asarray(Image.fromarray(pad).filter(ImageFilter.GaussianBlur(2.6)), dtype=np.float32)[16:-16, 16:-16] / 255.0
# No occlusion is painted in: the lights shade the bed by its normals and the relief. The colour is the material's alone.
out = np.clip(rgb * .86, 0, 1)
Image.fromarray(np.dstack([np.round(out * 255), np.round(h01 * 255)]).astype(np.uint8), 'RGBA').save(ROOT / 'needles-color.webp', quality=90, method=6, exact=True)

# Normals (OpenGL, x right, y up the image) from the height in millimetres, at 1024.
small = (height.reshape(1024, 2, 1024, 2).mean(axis=(1, 3)))
mm = METRES / 1024 * 1000
gx = (np.roll(small, -1, 1) - np.roll(small, 1, 1)) / (2 * mm)
gy = (np.roll(small, -1, 0) - np.roll(small, 1, 0)) / (2 * mm)
n = np.dstack([-gx * .8, gy * .8, np.ones_like(gx)])
n /= np.linalg.norm(n, axis=2, keepdims=True)
rough = .92 + .06 * np.asarray(Image.fromarray((damp * 255).astype(np.uint8)).resize((1024, 1024), Image.BOX), dtype=np.float32) / 255.0
surface = np.dstack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, rough])
Image.fromarray(np.round(np.clip(surface, 0, 1) * 255).astype(np.uint8), 'RGB').save(ROOT / 'needles-surface.jpg', quality=92, subsampling=0)

lin = np.where(out <= .04045, out / 12.92, ((out + .055) / 1.055) ** 2.4)
print('linear mean', np.round(lin.reshape(-1, 3).mean(0), 3), 'height band', np.round(np.percentile(h01, [99.5, .5]), 3), 'depth mm', round(float(hi - lo) / .8, 1))
