"""Printed art for the run's small props: the bulb carton, labels, plates and dials (assets/world-v2/art).

    python tools/assets/world-v2/art_props.py [name ...]

Each piece is painted at its real size (PX pixels to the millimetre) on its own material: kraft board, steel plate, paper, so the
print sits in the stock instead of on it. The models (models_pad.py, models_small.py, models_relay.py) lay them over their faces
as posters. Fonts are Windows' own (C:/Windows/Fonts); on another machine set SILENCE_FONTS to a folder with the same files.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
ART = os.path.join(ROOT, "assets/world-v2/art")
FONTS = os.environ.get("SILENCE_FONTS", "C:/Windows/Fonts")
PX = 6.0      # pixels per millimetre: 6000 a metre, more than the atlas gives a poster, so the bake never sees a pixel edge


def font(name, size_mm):
    return ImageFont.truetype(os.path.join(FONTS, name), max(6, int(size_mm * PX)))


def noise(shape, scale, octaves=4, seed=0):
    """Value noise, 0..1: random grids upsampled and summed over octaves (scale = cells across the short side)."""
    rng = np.random.default_rng(seed)
    h, w = shape
    out = np.zeros(shape, np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        cells = max(2, int(scale * 2 ** o))
        gh, gw = cells, max(2, int(cells * w / h))
        grid = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        out += np.asarray(grid, np.float32) / 255 * amp
        total += amp
        amp *= .5
    return out / total


def streaks(shape, seed, vertical=True, density=.6):
    """Fibre streaks: fine noise stretched along the board's grain."""
    h, w = shape
    rng = np.random.default_rng(seed)
    if vertical:
        small = rng.random((max(2, h // 40), w // 2)).astype(np.float32)
    else:
        small = rng.random((h // 2, max(2, w // 40))).astype(np.float32)
    s = np.asarray(Image.fromarray((small * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255
    return (s - .5) * density


def srgb(c):
    return np.array(c, np.float32) / 255


def kraft(w, h, seed, flutes=True, tone=(168, 126, 82)):
    """Unbleached corrugated board, sRGB 0..1: fibre streaks, mottling, the flutes' faint washboard under the liner."""
    base = np.ones((h, w, 3), np.float32) * srgb(tone)
    mott = noise((h, w), 3, 4, seed) - .5
    fine = noise((h, w), 60, 2, seed + 1) - .5
    tone_v = 1 + mott * .14 + fine * .07 + streaks((h, w), seed + 2, vertical=False, density=.04)
    if flutes:
        # C-flute: about 7.5 mm a wave, running up the wall; the liner sags a little between the crests.
        x = np.arange(w) / PX
        tone_v *= (1 + .016 * np.sin(x / 7.5 * 2 * math.pi + seed))[None, :]
    base *= tone_v[..., None]
    # Little dark fibre flecks.
    rng = np.random.default_rng(seed + 3)
    fleck = np.zeros((h, w), np.float32)
    for _ in range(int(w * h / 4000)):
        y, x = rng.integers(0, h), rng.integers(0, w)
        fleck[y, x] = rng.uniform(.3, 1)
    fleck = np.asarray(Image.fromarray((fleck * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7)), np.float32) / 255
    base *= (1 - fleck * .5)[..., None]
    return base


def ink_layer(w, h):
    return Image.new("L", (w, h), 0)


def apply_ink(base, mask, colour, seed, solid=.92):
    """Lay ink through a mask: flexo ink on kraft is never quite solid, thinner where the board's crests touched the plate."""
    m = np.asarray(mask, np.float32) / 255
    h, w = m.shape
    cover = solid - (noise((h, w), 30, 3, seed) - .5) * .12 - np.clip(noise((h, w), 160, 1, seed + 5) - .8, 0, 1) * .8
    m = m * np.clip(cover, 0, 1)
    ink = srgb(colour)
    # The ink keeps its own colour, with the board's mottle and fibres showing through it.
    rel = base / np.maximum(base.mean(axis=(0, 1), keepdims=True), 1e-3)
    under = ink * (.7 + .3 * rel)
    return base * (1 - m[..., None]) + under * m[..., None]


def wear(base, seed, edges=(1, 1, 1, 1), stain=.0, grime=.1, scuff=.5):
    """Handling: grime at the edges, rubbed-off corners lighter and fuzzy, a water tide-line at the bottom."""
    h, w = base.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.full((h, w), 1e9, np.float32)
    for on, dist in zip(edges, (yy, (w - 1 - xx), (h - 1 - yy), xx)):    # top, right, bottom, left
        if on:
            d = np.minimum(d, dist / PX)
    n = noise((h, w), 8, 4, seed + 11)
    edge = np.clip(1 - d / (3 + 6 * n), 0, 1)
    base = base * (1 - edge[..., None] * grime * 2.2) + np.array((.12, .09, .06)) * edge[..., None] * grime * 2.2 * .4
    # Scuffs: lighter, desaturated patches where the top liner is rubbed through, near corners.
    sc = np.clip((noise((h, w), 14, 3, seed + 12) - .62) * 6, 0, 1) * np.clip(1 - d / 14, 0, 1) * scuff
    base = base * (1 - sc[..., None] * .5) + np.array((.72, .62, .48)) * sc[..., None] * .5
    if stain:
        # Stood in a puddle once: darker below a wavy tide line, the line itself darkest.
        line = h - (stain * PX) * (1 + (noise((1, w), 6, 3, seed + 13)[0] - .5) * .5)
        wet = np.clip((yy - line[None, :]) / (2 * PX), 0, 1)
        tide = np.exp(-((yy - line[None, :]) / (1.2 * PX)) ** 2)
        base = base * (1 - wet[..., None] * .22) * (1 - tide[..., None] * .3)
    dirt = np.clip(noise((h, w), 5, 4, seed + 14) - .55, 0, 1) * 2 * grime
    base = base * (1 - dirt[..., None] * .35)
    return base


def weather(rgb, seed, fade=.25, blotch=.25, rings=1):
    """Age: the inks faded towards the board, broad dirty hand-marks, a water ring or two dried brown at its edge."""
    h, w = rgb.shape[:2]
    grey = rgb.mean(-1, keepdims=True)
    rgb = rgb * (1 - fade) + (grey * .7 + rgb * .3) * fade * 1.04
    dirt = np.clip(noise((h, w), 2.5, 4, seed) - .5, 0, 1) * 2
    rgb = rgb * (1 - dirt[..., None] * blotch)
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    for _ in range(rings):
        cx, cy, r = rng.uniform(.15, .85) * w, rng.uniform(.2, 1.1) * h, rng.uniform(.25, .5) * h
        d = np.hypot(xx - cx, (yy - cy) * 1.1) * (1 + (noise((h, w), 6, 3, seed + 7) - .5) * .25)
        inside = np.clip((r - d) / (2 * PX), 0, 1)
        edge = np.exp(-((d - r) / (1.2 * PX)) ** 2)
        rgb = rgb * (1 - inside[..., None] * .1) * (1 - edge[..., None] * .28) + np.array((.2, .12, .05)) * edge[..., None] * .1
    return rgb


def save(name, rgb):
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(ART, name + ".png"))
    print("wrote", name, rgb.shape[1], "x", rgb.shape[0])


def text(draw, xy, s, f, fill=255, anchor="la", spacing=0):
    if spacing:
        x, y = xy
        for ch in s:
            draw.text((x, y), ch, font=f, fill=fill, anchor=anchor)
            x += f.getlength(ch) + spacing
    else:
        draw.text(xy, s, font=f, fill=fill, anchor=anchor)


def bulb_glyph(draw, cx, top, height, fill=255, width=None):
    """A pear lamp in outline, as printed on the carton: globe, neck, screw base, rays."""
    hgt = height
    r = hgt * .29
    cy = top + r
    w_ = width or max(2, int(hgt * .035))
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=fill, width=w_)
    neck = [(cx - r * .62, cy + r * .8), (cx - r * .42, top + hgt * .7), (cx + r * .42, top + hgt * .7), (cx + r * .62, cy + r * .8)]
    draw.line(neck[:2], fill=fill, width=w_)
    draw.line(neck[2:], fill=fill, width=w_)
    for k in range(4):
        y = top + hgt * (.72 + k * .055)
        draw.line((cx - r * .42, y, cx + r * .42, y + hgt * .02), fill=fill, width=w_)
    draw.polygon([(cx - r * .22, top + hgt * .94), (cx + r * .22, top + hgt * .94), (cx + r * .1, top + hgt), (cx - r * .1, top + hgt)], fill=fill)
    # The filament.
    draw.line((cx - r * .3, cy + r * .1, cx - r * .1, cy - r * .25, cx + r * .1, cy + r * .1, cx + r * .3, cy - r * .25), fill=fill, width=max(1, w_ // 2))
    for a in np.linspace(-2.4, -.7, 4):
        x0, y0 = cx + math.cos(a) * r * 1.25, cy + math.sin(a) * r * 1.25
        x1, y1 = cx + math.cos(a) * r * 1.6, cy + math.sin(a) * r * 1.6
        draw.line((x0, y0, x1, y1), fill=fill, width=w_)
        draw.line((2 * cx - x0, y0, 2 * cx - x1, y1), fill=fill, width=w_)


def glass_glyph(draw, cx, top, h, fill=255):
    """The wine-glass 'fragile' mark."""
    w = h * .5
    draw.polygon([(cx - w / 2, top), (cx + w / 2, top), (cx + w * .32, top + h * .38), (cx + w * .08, top + h * .48), (cx + w * .06, top + h * .86),
                  (cx + w * .36, top + h * .94), (cx + w * .36, top + h), (cx - w * .36, top + h), (cx - w * .36, top + h * .94), (cx - w * .06, top + h * .86),
                  (cx - w * .08, top + h * .48), (cx - w * .32, top + h * .38)], fill=fill)
    # The crack.
    draw.line((cx - w * .1, top + h * .04, cx + w * .05, top + h * .16, cx - w * .06, top + h * .26, cx + w * .08, top + h * .36), fill=0, width=max(2, int(h * .04)))


def arrows_up(draw, cx, top, h, fill=255):
    w = h * .75
    for dx in (-w * .3, w * .3):
        draw.polygon([(cx + dx, top), (cx + dx + w * .22, top + h * .35), (cx + dx + w * .08, top + h * .35), (cx + dx + w * .08, top + h * .82),
                      (cx + dx - w * .08, top + h * .82), (cx + dx - w * .08, top + h * .35), (cx + dx - w * .22, top + h * .35)], fill=fill)
    draw.rectangle((cx - w * .55, top + h * .9, cx + w * .55, top + h), fill=fill)


BLUE, RED, BLACK = (28, 60, 128), (160, 34, 24), (22, 20, 18)
MARKER = (14, 14, 16)


def carton():
    """The bulb carton's printed faces (models_pad.py bulbs): the long side, the end, the outside of the lid flaps."""
    L, D, H = 282, 148, 112          # the carton's outside, millimetres
    # Long side.
    w, h = int(L * PX), int(H * PX)
    base = kraft(w, h, 3)
    blue, red = ink_layer(w, h), ink_layer(w, h)
    db, dr = ImageDraw.Draw(blue), ImageDraw.Draw(red)
    m = 9 * PX
    # The maker's panel: a blue block with the name reversed out of it.
    db.rounded_rectangle((m, m, 140 * PX, H * PX - 26 * PX), radius=4 * PX, fill=255)
    knock = Image.new("L", (w, h), 0)
    dk = ImageDraw.Draw(knock)
    text(dk, (74 * PX, 16 * PX), "VOLTA", font("ROCKEB.TTF", 30), anchor="ma")
    text(dk, (74 * PX, 50 * PX), "HARD GLASS LAMPS", font("GILB____.TTF", 9.5), anchor="ma")
    dk.line((22 * PX, 63 * PX, 126 * PX, 63 * PX), fill=255, width=int(.8 * PX))
    text(dk, (74 * PX, 67 * PX), "FLOOD  ·  PERIMETER  ·  WORKSITE", font("GIL_____.TTF", 5.2), anchor="ma")
    blue = Image.fromarray(np.clip(np.asarray(blue, np.int16) - np.asarray(knock, np.int16), 0, 255).astype(np.uint8))
    db = ImageDraw.Draw(blue)
    bulb_glyph(db, 166 * PX, 13 * PX, 58 * PX, width=int(1.5 * PX))
    f1, f2 = font("ROCKEB.TTF", 15), font("GILB____.TTF", 5.6)
    text(db, (194 * PX, 11 * PX), "8 LAMPS", f1)
    text(db, (194 * PX, 32 * PX), "150 W   230 V   E27", f2)
    text(db, (194 * PX, 41 * PX), "PEARL · INSIDE FROSTED", f2)
    text(db, (194 * PX, 50 * PX), "No. 4415-P   LOT 77-B", font("GIL_____.TTF", 4.8))
    # Fragile band along the foot.
    dr.rectangle((0, h - 22 * PX, w, h - 10 * PX), fill=255)
    rknock = Image.new("L", (w, h), 0)
    dk = ImageDraw.Draw(rknock)
    fr = font("GILB____.TTF", 7.5)
    x = 10 * PX
    for s in ("FRAGILE", "·", "GLASS", "·", "HANDLE WITH CARE", "·", "FRAGILE", "·", "GLASS"):
        text(dk, (x, h - 20.4 * PX), s, fr)
        x += fr.getlength(s) + 7 * PX
    red = Image.fromarray(np.clip(np.asarray(red, np.int16) - np.asarray(rknock, np.int16), 0, 255).astype(np.uint8))
    glass = ink_layer(w, h)
    glass_glyph(ImageDraw.Draw(glass), 150 * PX, (H - 50) * PX, 22 * PX)
    rgb = apply_ink(base, blue, BLUE, 4)
    rgb = apply_ink(rgb, red, RED, 5, solid=.85)
    rgb = apply_ink(rgb, glass, BLACK, 6, solid=.8)
    # Someone's marker across the top: what these are for.
    mk = ink_layer(w, h)
    dm = ImageDraw.Draw(mk)
    scrawl = Image.new("L", (w, h), 0)
    ImageDraw.Draw(scrawl).text((166 * PX, 61 * PX), "PAD LIGHTS - SPARES", font=font("segoeprb.ttf", 9), fill=255)
    scrawl = scrawl.rotate(4, resample=Image.BICUBIC, center=(215 * PX, 68 * PX))
    dm.bitmap((0, 0), scrawl, fill=255)
    ImageDraw.Draw(mk).line((168 * PX, 80 * PX, 270 * PX, 73 * PX), fill=255, width=int(.9 * PX))
    rgb = apply_ink(rgb, mk, MARKER, 7, solid=.97)
    rgb = wear(rgb, 8, stain=9, grime=.2, scuff=.8)
    rgb = weather(rgb, 9, fade=.3, blotch=.3, rings=1)
    save("carton_long", rgb)
    # End.
    w, h = int(D * PX), int(H * PX)
    base = kraft(w, h, 13)
    blue = ink_layer(w, h)
    db = ImageDraw.Draw(blue)
    text(db, (D / 2 * PX, 10 * PX), "VOLTA", font("ROCKEB.TTF", 17), anchor="ma")
    text(db, (D / 2 * PX, 31 * PX), "8 × 150 W  E27  PEARL", font("GILB____.TTF", 6.4), anchor="ma")
    arrows_up(db, D / 2 * PX - 30 * PX, 46 * PX, 34 * PX)
    glass = ink_layer(w, h)
    glass_glyph(ImageDraw.Draw(glass), D / 2 * PX + 30 * PX, 47 * PX, 33 * PX)
    text(db, (D / 2 * PX, 86 * PX), "THIS WAY UP", font("GILB____.TTF", 6.4), anchor="ma")
    rgb = apply_ink(base, blue, BLUE, 14)
    rgb = apply_ink(rgb, glass, BLACK, 15, solid=.8)
    stamp = ink_layer(w, h)
    ds = ImageDraw.Draw(stamp)
    ds.rectangle((8 * PX, 96 * PX, 66 * PX, 106 * PX), outline=255, width=int(.6 * PX))
    text(ds, (11 * PX, 97.5 * PX), "QC 3   04.86", font("courbd.ttf", 5.4))
    rgb = apply_ink(rgb, stamp, (60, 30, 90), 16, solid=.7)
    rgb = wear(rgb, 17, stain=9, grime=.2, scuff=.8)
    rgb = weather(rgb, 18, fade=.3, blotch=.3, rings=1)
    save("carton_end", rgb)
    # Outside of a long lid flap: plain board, the print's register marks, a torn strip of brown tape across its edge.
    for k, (fw, fh, name) in enumerate(((L, D / 2, "carton_flap_long"), (D, D / 2 - 6, "carton_flap_end"))):
        w, h = int(fw * PX), int(fh * PX)
        base = kraft(w, h, 21 + k)
        tape = np.zeros((h, w), np.float32)
        # Tape: 48 mm wide across the flap's free edge (the image's top), torn ragged where the box was opened.
        tw = 48 * PX
        x0 = w / 2 - tw / 2
        rng = np.random.default_rng(31 + k)
        ys = np.arange(h)
        tear = (18 + 8 * k) * PX + np.cumsum(rng.normal(0, .35 * PX, w))
        xs = np.arange(w)
        inside = (xs[None, :] > x0) & (xs[None, :] < x0 + tw) & (ys[:, None] < tear[None, :])
        tape[inside] = 1
        tape = np.asarray(Image.fromarray((tape * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.6)), np.float32) / 255
        tcol = np.array((.55, .36, .16), np.float32) * (1 + (noise((h, w), 20, 2, 40 + k)[..., None] - .5) * .15)
        rgb = base * (1 - tape[..., None] * .85) + tcol * tape[..., None] * .85
        # The tape's edge catches light where it lifted.
        rgb = wear(rgb, 25 + k, edges=(1, 1, 0, 1), grime=.18, scuff=.8)
        rgb = weather(rgb, 27 + k, fade=.2, blotch=.35, rings=0)
        save(name, rgb)


def generator_plates():
    """The generator's plates: a stamped steel data plate, the fuel gauge's dial, and the 'DIESEL ONLY' decal by the filler."""
    # Data plate, 110 x 60 mm, etched aluminium gone dull.
    w, h = int(110 * PX), int(60 * PX)
    base = np.ones((h, w, 3), np.float32) * srgb((150, 148, 140))
    base *= (1 + (noise((h, w), 4, 4, 51) - .5) * .25 + streaks((h, w), 52, vertical=False, density=.12))[..., None]
    ink = ink_layer(w, h)
    d = ImageDraw.Draw(ink)
    d.rectangle((3 * PX, 3 * PX, w - 3 * PX, h - 3 * PX), outline=255, width=int(1 * PX))
    d.rectangle((3 * PX, 3 * PX, w - 3 * PX, 15 * PX), fill=255)
    knock = Image.new("L", (w, h), 0)
    text(ImageDraw.Draw(knock), (w / 2, 5.2 * PX), "HALBERG DIESEL", font("ROCKEB.TTF", 7.5), anchor="ma")
    ink = Image.fromarray(np.clip(np.asarray(ink, np.int16) - np.asarray(knock, np.int16), 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(ink)
    f = font("GILB____.TTF", 4.6)
    rows = (("TYPE", "HD-6 / 1-CYL"), ("OUTPUT", "6 kVA   230 V  50 Hz"), ("SPEED", "3000 rpm"), ("SERIAL", "71-04492"), ("FUEL", "DIESEL  15 L"))
    for i, (k, v) in enumerate(rows):
        text(d, (7 * PX, (19 + i * 7.6) * PX), k, f)
        text(d, (34 * PX, (19 + i * 7.6) * PX), v, f)
    rgb = apply_ink(base, ink, (30, 30, 32), 53, solid=.95)
    for x, y in ((6, 9), (w / PX - 6, 9), (6, h / PX - 6), (w / PX - 6, h / PX - 6)):
        pass
    rgb = wear(rgb, 54, grime=.25, scuff=.2)
    save("plate_generator", rgb)
    # Fuel gauge dial, 70 mm: a cream face, E to F over 120 degrees from the left to the right, a red sector by E.
    n = int(70 * PX)
    face = np.ones((n, n, 3), np.float32) * srgb((214, 206, 182))
    face *= (1 + (noise((n, n), 3, 3, 61) - .5) * .12)[..., None]
    yy, xx = (np.mgrid[0:n, 0:n] + .5) / n * 2 - 1
    rr = np.hypot(xx, yy)
    ink = ink_layer(n, n)
    red = ink_layer(n, n)
    d, dr = ImageDraw.Draw(ink), ImageDraw.Draw(red)
    c = n / 2
    # The needle pivots at the centre; 0 (E) points up-left at -60 degrees from vertical, F up-right at +60.
    R0, R1 = .62 * c, .82 * c
    for k in range(13):
        a = math.radians(-60 + k * 10)
        r0 = R0 if k % 3 == 0 else R0 + .08 * c
        d.line((c + math.sin(a) * r0, c - math.cos(a) * r0, c + math.sin(a) * R1, c - math.cos(a) * R1), fill=255, width=int((1.1 if k % 3 == 0 else .6) * PX))
    dr.pieslice((c - R1, c - R1, c + R1, c + R1), start=-150, end=-133, fill=255)
    dr.ellipse((c - R0 + .05 * c, c - R0 + .05 * c, c + R0 - .05 * c, c + R0 - .05 * c), fill=0)
    fb = font("ROCKEB.TTF", 9)
    text(d, (c + math.sin(math.radians(-60)) * .45 * c, c - math.cos(math.radians(-60)) * .45 * c), "E", fb, anchor="mm")
    text(d, (c + math.sin(math.radians(60)) * .45 * c, c - math.cos(math.radians(60)) * .45 * c), "F", fb, anchor="mm")
    text(d, (c, c + .25 * c), "FUEL", font("GILB____.TTF", 5.5), anchor="mm")
    text(d, (c, c + .45 * c), "½", font("GILB____.TTF", 4.5), anchor="mm")
    rgb = apply_ink(face, ink, (20, 20, 22), 62, solid=.98)
    rgb = apply_ink(rgb, red, (170, 30, 20), 63, solid=.95)
    # Behind old glass: a yellowed, dusty ring at the rim, darker grime in the bottom where condensation dried.
    rgb *= (1 - np.clip((rr - .8) / .2, 0, 1) * .35)[..., None]
    rgb *= (1 - np.clip(yy - .3, 0, 1) * .25 * noise((n, n), 6, 3, 64))[..., None]
    rgb[rr > 1] = srgb((40, 40, 38))
    save("dial_fuel", rgb)
    # The panel's voltmeter, 42 mm: 0 to 300 V on a 90 degree scale, a needle stopped at nothing.
    n = int(42 * PX)
    face = np.ones((n, n, 3), np.float32) * srgb((222, 218, 204))
    yy, xx = (np.mgrid[0:n, 0:n] + .5) / n * 2 - 1
    rr = np.hypot(xx, yy)
    ink = ink_layer(n, n)
    d = ImageDraw.Draw(ink)
    c = n / 2
    for k in range(13):
        a = math.radians(-45 + k * 7.5)
        r0 = .55 * c if k % 4 == 0 else .62 * c
        d.line((c + math.sin(a) * r0, c + .25 * c - math.cos(a) * r0 * 1.0, c + math.sin(a) * .72 * c, c + .25 * c - math.cos(a) * .72 * c), fill=255, width=int(.5 * PX))
    text(d, (c, c + .5 * c), "V", font("GILB____.TTF", 4.5), anchor="mm")
    a = math.radians(-44)
    d.line((c, c + .25 * c, c + math.sin(a) * .6 * c, c + .25 * c - math.cos(a) * .6 * c), fill=255, width=int(.6 * PX))
    rgb = apply_ink(face, ink, (20, 20, 22), 65, solid=.98)
    rgb *= (1 - np.clip((rr - .75) / .25, 0, 1) * .4)[..., None]
    rgb[rr > 1] = srgb((30, 30, 30))
    save("dial_volts", rgb)
    # Decal: 'DIESEL ONLY' and a warning, yellow on black, 90 x 34 mm, half peeled.
    w, h = int(90 * PX), int(34 * PX)
    base = np.ones((h, w, 3), np.float32) * srgb((196, 150, 30))
    base *= (1 + (noise((h, w), 6, 3, 71) - .5) * .18)[..., None]
    ink = ink_layer(w, h)
    d = ImageDraw.Draw(ink)
    d.rectangle((2 * PX, 2 * PX, w - 2 * PX, h - 2 * PX), outline=255, width=int(1.2 * PX))
    text(d, (w / 2, 5 * PX), "DIESEL ONLY", font("ROCKEB.TTF", 10), anchor="ma")
    text(d, (w / 2, 20 * PX), "STOP ENGINE BEFORE REFUELLING", font("GILB____.TTF", 4.2), anchor="ma")
    text(d, (w / 2, 26 * PX), "NO NAKED FLAMES", font("GILB____.TTF", 4.2), anchor="ma")
    rgb = apply_ink(base, ink, (18, 18, 18), 72, solid=.97)
    rgb = wear(rgb, 73, grime=.3, scuff=.6)
    save("decal_diesel", rgb)


def switch_label():
    """The landing lights' switch box door: an enamelled steel plate, 120 x 80 mm."""
    w, h = int(120 * PX), int(80 * PX)
    base = np.ones((h, w, 3), np.float32) * srgb((220, 214, 196))
    base *= (1 + (noise((h, w), 4, 3, 81) - .5) * .1)[..., None]
    red, ink = ink_layer(w, h), ink_layer(w, h)
    dr, d = ImageDraw.Draw(red), ImageDraw.Draw(ink)
    dr.rectangle((0, 0, w, 22 * PX), fill=255)
    knock = Image.new("L", (w, h), 0)
    text(ImageDraw.Draw(knock), (w / 2, 4.5 * PX), "DANGER  400 V", font("ROCKEB.TTF", 10), anchor="ma")
    red = Image.fromarray(np.clip(np.asarray(red, np.int16) - np.asarray(knock, np.int16), 0, 255).astype(np.uint8))
    text(d, (w / 2, 28 * PX), "LANDING LIGHTS", font("ROCKEB.TTF", 10.5), anchor="ma")
    text(d, (w / 2, 44 * PX), "MAIN ISOLATOR", font("GILB____.TTF", 6.5), anchor="ma")
    text(d, (w / 2, 54 * PX), "SUPPLY FROM GENERATOR BELOW", font("GIL_____.TTF", 4.6), anchor="ma")
    d.line((10 * PX, 64 * PX, w - 10 * PX, 64 * PX), fill=255, width=int(.6 * PX))
    text(d, (14 * PX, 67 * PX), "ON  ↑", font("GILB____.TTF", 6.5))
    text(d, (w - 14 * PX, 67 * PX), "↓  OFF", font("GILB____.TTF", 6.5), anchor="ra")
    rgb = apply_ink(base, red, (170, 26, 18), 82, solid=.97)
    rgb = apply_ink(rgb, ink, (16, 16, 18), 83, solid=.98)
    # Enamel chips at the corners and the screw holes, rust bleeding from them.
    for (x, y) in ((4, 4), (w / PX - 4, 4), (4, h / PX - 4), (w / PX - 4, h / PX - 4)):
        yy, xx = np.mgrid[0:h, 0:w]
        r = np.hypot(xx - x * PX, yy - y * PX) / PX
        chip = np.clip(1 - r / (3.5 + 2 * noise((h, w), 10, 2, int(x + y))), 0, 1)
        rgb = rgb * (1 - chip[..., None]) + np.array((.16, .08, .04)) * chip[..., None]
        run = np.clip(1 - np.abs(xx - x * PX) / (2.5 * PX), 0, 1) * np.clip((yy - y * PX) / PX, 0, 1) * np.exp(-np.clip(yy - y * PX, 0, None) / (14 * PX))
        rgb = rgb * (1 - run[..., None] * .35) + np.array((.3, .14, .05)) * run[..., None] * .35
    rgb = wear(rgb, 84, grime=.2, scuff=.2)
    save("label_switch", rgb)


def fuse_label():
    """A cartridge fuse's printed paper barrel label, 64 x 112 mm unrolled (it wraps 300 degrees of a 38 mm barrel)."""
    w, h = int(118 * PX), int(82 * PX)
    base = np.ones((h, w, 3), np.float32) * srgb((206, 192, 158))
    base *= (1 + (noise((h, w), 4, 4, 91) - .5) * .16 + streaks((h, w), 92, vertical=False, density=.08))[..., None]
    red, ink = ink_layer(w, h), ink_layer(w, h)
    dr, d = ImageDraw.Draw(red), ImageDraw.Draw(ink)
    for x in (0, w - 7 * PX):
        dr.rectangle((x, 0, x + 7 * PX, h), fill=255)
    text(d, (36 * PX, 41 * PX), "30A", font("ROCKEB.TTF", 26), anchor="mm")
    text(d, (62 * PX, 24 * PX), "600 V  TIME-DELAY", font("GILB____.TTF", 5.6))
    text(d, (62 * PX, 33 * PX), "CLASS K5", font("GILB____.TTF", 5.6))
    text(d, (62 * PX, 42 * PX), "STILLWATER MINE", font("GILB____.TTF", 5.6))
    text(d, (62 * PX, 51 * PX), "REPLACE ONLY WITH", font("GIL_____.TTF", 4.8))
    text(d, (62 * PX, 58 * PX), "SAME RATING", font("GIL_____.TTF", 4.8))
    rgb = apply_ink(base, red, (140, 26, 18), 93, solid=.95)
    rgb = apply_ink(rgb, ink, (20, 18, 16), 94, solid=.97)
    rgb = wear(rgb, 95, edges=(1, 0, 1, 0), grime=.35, scuff=.4)
    save("label_fuse", rgb)


def paper(w, h, seed, tone=(214, 204, 176)):
    base = np.ones((h, w, 3), np.float32) * srgb(tone)
    return base * (1 + (noise((h, w), 4, 4, seed) - .5) * .14 + streaks((h, w), seed + 1, vertical=False, density=.05))[..., None]


def labels():
    """The stores crate's consignment note (200 x 130 mm) and the trunk's old steamship luggage label (100 x 36 mm)."""
    w, h = int(200 * PX), int(130 * PX)
    base = paper(w, h, 101)
    ink, hand, red = ink_layer(w, h), ink_layer(w, h), ink_layer(w, h)
    d, dh, dr = ImageDraw.Draw(ink), ImageDraw.Draw(hand), ImageDraw.Draw(red)
    d.rectangle((5 * PX, 5 * PX, w - 5 * PX, h - 5 * PX), outline=255, width=int(.8 * PX))
    text(d, (10 * PX, 9 * PX), "HALBERG MARINE & STORES", font("ROCKEB.TTF", 9))
    text(d, (10 * PX, 21 * PX), "CONSIGNMENT NOTE   No. 0731", font("GILB____.TTF", 5))
    d.line((5 * PX, 29 * PX, w - 5 * PX, 29 * PX), fill=255, width=int(.6 * PX))
    fs = font("GIL_____.TTF", 5)
    for i, k in enumerate(("FROM", "TO", "CONTENTS", "PACKAGES", "WEIGHT")):
        y = (34 + i * 17) * PX
        text(d, (10 * PX, y + 4 * PX), k, fs)
        d.line((42 * PX, y + 11 * PX, w - 12 * PX, y + 11 * PX), fill=255, width=int(.35 * PX))
    hf = font("Inkfree.ttf", 8)
    for i, v in enumerate(("Port Ardal quay", "Relay stn 4 / landing pad", "Spares - lamps, fuses, cable", "1 of 3", "38 kg")):
        text(dh, (46 * PX, (34 + i * 17) * PX), v, hf)
    stamp = Image.new("L", (w, h), 0)
    ds = ImageDraw.Draw(stamp)
    ds.rounded_rectangle((120 * PX, 58 * PX, 188 * PX, 84 * PX), radius=3 * PX, outline=255, width=int(1.2 * PX))
    text(ds, (154 * PX, 62 * PX), "RECEIVED", font("ROCKEB.TTF", 7.5), anchor="ma")
    text(ds, (154 * PX, 74 * PX), "12 OCT", font("courbd.ttf", 6), anchor="ma")
    stamp = stamp.rotate(-8, resample=Image.BICUBIC, center=(154 * PX, 71 * PX))
    dr.bitmap((0, 0), stamp, fill=255)
    rgb = apply_ink(base, ink, (30, 30, 34), 102, solid=.95)
    rgb = apply_ink(rgb, hand, (24, 34, 80), 103, solid=.9)
    rgb = apply_ink(rgb, red, (150, 30, 30), 104, solid=.65)
    rgb = wear(rgb, 105, grime=.35, scuff=.3, stain=18)
    rgb = weather(rgb, 106, fade=.35, blotch=.35, rings=2)
    # A torn corner, the wood's darkness behind it.
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    torn = (xx / w + (h - yy) / h * .9) < .28 + (noise((h, w), 30, 2, 107) - .5) * .05
    rgb[torn] = srgb((70, 52, 36))
    save("label_crate", rgb)
    w, h = int(100 * PX), int(36 * PX)
    base = paper(w, h, 111, tone=(210, 170, 90))
    ink = ink_layer(w, h)
    d = ImageDraw.Draw(ink)
    d.rectangle((2 * PX, 2 * PX, w - 2 * PX, h - 2 * PX), outline=255, width=int(.9 * PX))
    text(d, (w / 2, 4 * PX), "NORTH STAR LINE", font("ROCKEB.TTF", 6.5), anchor="ma")
    text(d, (w / 2, 14 * PX), "WANTED ON VOYAGE", font("GILB____.TTF", 6), anchor="ma")
    text(d, (w / 2, 24 * PX), "CABIN  No. 14", font("GIL_____.TTF", 5), anchor="ma")
    rgb = apply_ink(base, ink, (90, 24, 20), 112, solid=.9)
    rgb = wear(rgb, 113, grime=.4, scuff=.6)
    rgb = weather(rgb, 114, fade=.4, blotch=.4, rings=0)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    gone = (xx / w) > .62 + (noise((h, w), 12, 3, 115) - .5) * .4
    rgb[gone] = srgb((48, 34, 26))
    save("label_trunk", rgb)


def stencil_jerry():
    """A stencil mask (white = paint) for the jerrycan's side, 260 x 150 mm: what it holds and how much."""
    w, h = int(260 * 2), int(150 * 2)
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    d.text((w / 2, 18), "DIESEL", font=ImageFont.truetype(os.path.join(FONTS, "STENCIL.TTF"), 96), fill=255, anchor="ma")
    d.text((w / 2, 160), "20 L", font=ImageFont.truetype(os.path.join(FONTS, "STENCIL.TTF"), 70), fill=255, anchor="ma")
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    img.save(os.path.join(ART, "stencil_jerry.png"))
    print("wrote stencil_jerry")


def stencil_drum():
    """The drum's stencil mask (white = paint), 480 x 220 mm: what was in it."""
    w, h = 960, 440
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    d.text((w / 2, 30), "DIESEL", font=ImageFont.truetype(os.path.join(FONTS, "STENCIL.TTF"), 190), fill=255, anchor="ma")
    d.text((w / 2, 280), "55 GAL   DIST. 7", font=ImageFont.truetype(os.path.join(FONTS, "STENCIL.TTF"), 96), fill=255, anchor="ma")
    img = img.filter(ImageFilter.GaussianBlur(1.5))
    img.save(os.path.join(ART, "stencil_drum_mask.png"))
    print("wrote stencil_drum_mask")


def aged_posters():
    """The noticeboard's two paper notices after a few seasons outside: faded, foxed, rain-run, a corner torn off."""
    for k, n in enumerate(("poster_missing", "poster_closed")):
        a = np.asarray(Image.open(os.path.join(ART, n + ".png")).convert("RGB"), np.float32) / 255
        h, w = a.shape[:2]
        a = weather(a, 120 + k, fade=.35, blotch=.3, rings=2)
        a = wear(a, 130 + k, grime=.35, scuff=.3)
        # Rain run down from the top edge, foxing spots.
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        run = np.clip(noise((h, w), 30, 2, 140 + k) - .55, 0, 1) * 3 * np.clip(1 - yy / h * 1.5, 0, 1)
        run = np.asarray(Image.fromarray((np.clip(run, 0, 1) * 255).astype(np.uint8)).resize((w, h)).filter(ImageFilter.GaussianBlur(2)), np.float32) / 255
        a = a * (1 - run[..., None] * .25)
        rng = np.random.default_rng(150 + k)
        for _ in range(30):
            cx, cy, r = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(2, 9)
            spot = np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (r * r))
            a = a * (1 - spot[..., None] * .35) + np.array((.45, .3, .15)) * spot[..., None] * .2
        torn = (xx / w + (h - yy) / h) < .16 + (noise((h, w), 20, 2, 160 + k) - .5) * .06 if k == 0 else ((w - xx) / w + yy / h) < .14 + (noise((h, w), 20, 2, 160 + k) - .5) * .06
        a[torn] = srgb((52, 44, 36))
        Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(ART, n + "_aged.png"))
        print("wrote", n + "_aged")


def stencil_tyre():
    """The tyre's moulded sidewall lettering as a mask (white = raised), seen from above over 0.8 x 0.8 m: maker, size and load
    marks round the sidewall at 30 cm from the axis, each letter turned to the circle."""
    n = 1600
    img = Image.new("L", (n, n), 0)
    c, r = n / 2, .3 / .8 * n
    f, fs = ImageFont.truetype(os.path.join(FONTS, "ariblk.ttf"), 46), ImageFont.truetype(os.path.join(FONTS, "arialbd.ttf"), 26)
    for words, start, font_, radius in (("GOODWAY TRAILMASTER", 100, f, r), ("7.50 R16 LT   8 PLY   TUBELESS", 290, fs, r + 6), ("M+S", 20, f, r)):
        a = math.radians(start)
        for ch in words:
            w = font_.getlength(ch)
            glyph = Image.new("L", (80, 80), 0)
            ImageDraw.Draw(glyph).text((40, 40), ch, font=font_, fill=255, anchor="mm")
            # Letters read upright from outside the tyre: their tops toward the tread.
            glyph = glyph.rotate(-math.degrees(a) - 90, resample=Image.BICUBIC)
            x, y = c + math.cos(a) * radius, c + math.sin(a) * radius
            img.paste(glyph, (int(x - 40), int(y - 40)), glyph)
            a += (w + 4) / radius
    img = img.filter(ImageFilter.GaussianBlur(1.0))
    img.save(os.path.join(ART, "stencil_tyre.png"))
    print("wrote stencil_tyre")


PIECES = dict(tyre=stencil_tyre, posters=aged_posters, drum=stencil_drum, jerry=stencil_jerry, labels=labels, carton=carton, generator=generator_plates, switch=switch_label, fuse=fuse_label)

if __name__ == "__main__":
    for name in sys.argv[1:] or PIECES:
        PIECES[name]()
