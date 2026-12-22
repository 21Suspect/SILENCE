"""The shared material library for buildings: tiling CC0 scans, one copy on the GPU for every prop that uses them.

A prop built in tiled mode (kit.Model(..., tiled=True)) carries no copy of these maps. Its GLB holds geometry with metric
tiling UVs (TEXCOORD_0, already divided by the library entry's `metres`) and a small unique map of its own on TEXCOORD_1
(ambient occlusion, moss and grime masks); each material names its library entry in its extras (`lib`), and the game
(game/render/props/prop-materials.ts) hangs the shared maps on it. That is how a log wall gets 1000 to 2000 texels per
metre where the old one-atlas bake gave the cabin 123 (work/gfx/research/texture-audit.md).

    python3 tools/assets/world-v2/library.py fetch     # downloads the sources (Poly Haven, CC0) into work/materials/src
    python3 tools/assets/world-v2/library.py pack      # writes public/world/materials/<id>/{color,normal,orm}.jpg

ORM is glTF's packing: R ambient occlusion, G roughness, B metalness (Poly Haven's `arm` maps are exactly this).
"""
import hashlib
import json
import os
import sys
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
SRC = os.path.join(ROOT, "work/materials/src")
OUT = os.path.join(ROOT, "public/world/materials")

# id -> source scan, its real width in metres (Poly Haven's `dimensions`), the width one texture repeat covers on a model
# (`metres`; larger than the scan's own width scales its features up), and the shipped size of each map.
LIBRARY = {
    # Weathered, checked timber: logs, beams, boards. The scan is only 0.5 m wide; at 1 m a repeat a log's checks are the
    # size of a real cabin log's and 2048 texels still cover each metre.
    "timber": dict(scan="rough_wood", width=.5, metres=1.0, color=2048, normal=2048, orm=1024),
    # A floor of worn deck boards.
    "floor": dict(scan="plank_flooring_03", width=2.25, metres=2.25, color=2048, normal=2048, orm=1024),
    # Galvanised sheet gone to rust in blooms; the corrugation is geometry.
    "sheet": dict(scan="rusty_metal_sheet", width=2.0, metres=2.0, color=2048, normal=2048, orm=1024),
    # Fieldstone laid in pale lime mortar: the chimney and the footing. Grey, like the island's own stones.
    "fieldstone": dict(scan="castle_wall_slates", width=2.5, metres=2.2, color=2048, normal=2048, orm=1024, height=True, saturation=.6),
    # Lime mortar chinking between the logs.
    "mortar": dict(scan="grey_plaster_02", width=1.0, metres=1.0, color=1024, normal=1024, orm=1024),
    # Wrought and cast iron: stove, hinges, straps.
    "iron": dict(scan="rusty_metal_04", width=2.0, metres=1.0, color=1024, normal=1024, orm=1024),
    # Bark on the firewood.
    "bark": dict(scan="pine_bark", width=2.0, metres=1.2, color=1024, normal=1024, orm=1024),
    # Grey lichened granite: single stones (hearth, lintel, chimney cap), not walls.
    "rock": dict(scan="lichen_rock", width=2.0, metres=1.2, color=2048, normal=2048, orm=1024, saturation=.5),
    # Woven cotton: a mattress, sacking, a tarp. Its colour comes from the material's tint.
    # Weathered outdoor concrete, board-marked and stained: the bridge's piers, abutments and wing walls.
    "concrete": dict(scan="concrete", width=4.0, metres=3.2, color=2048, normal=2048, orm=1024, saturation=.7),
    # A second, dirtier pour for the deck's slab and edge beams, so no two big faces of a bridge show one repeat.
    "canvas": dict(scan="book_pattern", width=.3, metres=.45, color=1024, normal=1024, orm=1024, diffuse="col1", saturation=.08),
    # Painted steel: army-green enamel over pressed sheet, scuffed and chipped, rust in the scratches (a tank's or a canister's).
    # The run's machines and tins: the generator, the switch box, drums, the trunk's fittings. Taken to grey and tinted (`grey`
    # in tiled.py) it is any colour of paint; at a 1 m repeat its chips are the size of real ones.
    "paint": dict(scan="green_metal_rust", width=1.0, metres=1.0, color=2048, normal=2048, orm=1024),
    # A trowelled outdoor slab, stained and mossed in its pores: the landing pad. The 'concrete' scan's board marks read as a
    # plank deck on a flat slab.
    "slab": dict(scan="concrete_floor_02", width=2.0, metres=2.6, color=2048, normal=2048, orm=1024, saturation=.7),
}


def _get(url):
    request = urllib.request.Request(url, headers={"User-Agent": "silence-game-asset-download"})
    with urllib.request.urlopen(request) as response:
        return response.read()


def fetch(only=()):
    for lib, entry in LIBRARY.items():
        if only and lib not in only:
            continue
        scan = entry["scan"]
        files = json.loads(_get(f"https://api.polyhaven.com/files/{scan}"))
        info = json.loads(_get(f"https://api.polyhaven.com/info/{scan}"))
        folder = os.path.join(SRC, scan)
        os.makedirs(folder, exist_ok=True)
        kinds = [(entry.get("diffuse", "Diffuse"), "color"), ("nor_gl", "normal"), ("arm", "orm")] + ([("Displacement", "height")] if entry.get("height") else [])
        record = dict(scan=scan, authors=sorted(info.get("authors", {})), dimensions=info.get("dimensions"), maps={})
        for key, name in kinds:
            item = files[key]["2k"]["jpg"]
            path = os.path.join(folder, f"{name}.jpg")
            if not (os.path.exists(path) and hashlib.md5(open(path, "rb").read()).hexdigest() == item["md5"]):
                data = _get(item["url"])
                if hashlib.md5(data).hexdigest() != item["md5"]:
                    raise SystemExit(f"checksum mismatch: {scan} {key}")
                open(path, "wb").write(data)
            record["maps"][name] = dict(url=item["url"], md5=item["md5"])
        json.dump(record, open(os.path.join(folder, "source.json"), "w"), indent=1)
        print(scan, "ok")


def pack(only=()):
    """`only`: entries to (re)write; the rest keep their shipped maps, and the credits and means still cover every entry."""
    from PIL import Image
    credits = []
    for lib, entry in LIBRARY.items():
        folder = os.path.join(SRC, entry["scan"])
        source = json.load(open(os.path.join(folder, "source.json")))
        out = os.path.join(OUT, lib)
        os.makedirs(out, exist_ok=True)
        for name in ("color", "normal", "orm") if not only or lib in only else ():
            image = Image.open(os.path.join(folder, f"{name}.jpg")).convert("RGB")
            size = entry[name]
            if image.size[0] != size:
                image = image.resize((size, size), Image.LANCZOS)
            if name == "color" and "saturation" in entry:
                image = _saturate(image, entry["saturation"])
            # 4:4:4: a normal map keeps x and y in chroma, which 4:2:0 would halve (texture audit, section 4.7).
            image.save(os.path.join(out, f"{name}.jpg"), quality=92 if name != "normal" else 95, subsampling=0)
        credits.append(dict(library=lib, asset=entry["scan"], authors=source["authors"], source=f"https://polyhaven.com/a/{entry['scan']}",
                            license="CC0-1.0", license_url="https://polyhaven.com/license", width_m=entry["width"], maps=source["maps"]))
        print(lib, entry["scan"], "packed" if not only or lib in only else "kept")
    if not only or "endgrain" in only:
        endgrain()
    for lib, make in (("painted", painted), ("nylon", nylon), *((k, lambda k=k: from_ground(k)) for k in ("cliff", "turf", "leaves"))):
        if not only or lib in only:
            make()
    # Mean linear albedo of each entry: the lamp bake (tiled.py) bounces light off surfaces of this colour times their tint.
    import numpy as np
    means = {}
    for lib in [*LIBRARY, *DERIVED, "endgrain"]:
        a = np.asarray(Image.open(os.path.join(OUT, lib, "color.jpg")).convert("RGB").resize((256, 256), Image.BOX), np.float32) / 255
        means[lib] = dict(mean=[round(float(v), 4) for v in (a ** 2.2).reshape(-1, 3).mean(axis=0)])
    json.dump(means, open(os.path.join(OUT, "library.json"), "w"), indent=1)
    json.dump(dict(note="Shared tiling materials for the buildings (tools/assets/world-v2/library.py). endgrain/ and nylon/ are generated "
                        "by the same script from nothing but noise, so they carry no credit; painted/, cliff/, turf/ and "
                        "leaves/ are derived from the rough_wood scan and the layers of public/textures (credited there).", assets=credits),
              open(os.path.join(OUT, "attribution.json"), "w"), indent=1)


def _saturate(image, amount):
    """Scale chroma in linear light about each pixel's own luminance, keeping its brightness."""
    import numpy as np
    from PIL import Image
    a = (np.asarray(image).astype(np.float32) / 255) ** 2.2
    y = a[..., 0] * .2126 + a[..., 1] * .7152 + a[..., 2] * .0722
    a = y[..., None] + (a - y[..., None]) * amount
    return Image.fromarray((np.clip(a, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8))


# Sawn log ends, weathered grey like the faces: four discs in a 2 x 2 sheet, each filling its quarter, so a cap's UVs (a
# unit disc) take one whole (tiled.py picks the quarter and turns it).
ENDGRAIN = dict(size=1024)

# Entries made here from the scans above instead of downloaded: id -> the width one repeat covers and what it is made from.
# They sit beside LIBRARY for anyone who only asks how wide a repeat is (tiled.py, metres()).
DERIVED = {
    # Old oil paint on weathered boards: chalky, cracked along the grain, flaked back to grey wood. Painted white; a recipe's
    # tint makes it any colour, and leaves the bare wood nearly alone (the paint is the bright part of the map).
    "painted": dict(metres=1.0, made_from="rough_wood"),
    # Quarried and natural rock for faces over about 2 m: the island's own crag scan, so a mine mouth and the mountain behind it
    # are one stone. `rock` (lichened granite, 1.2 m) stays for single stones.
    "cliff": dict(metres=2.4, made_from="public/textures/mountain/crag"),
    # The forest floor's own ground, for earth that is part of a prop (a root cellar's mound, the bank over a drain, the bed of a
    # hollow log), so it is the same moss, needles and leaves as the ground it rises out of.
    "turf": dict(metres=2.2, made_from="public/textures/ground/floor"),
    "leaves": dict(metres=1.6, made_from="public/textures/ground/litter"),
    # Coated ripstop nylon: tents, rain jackets, pack covers. White, so a tint is its colour. The crumple is in the normal map only.
    "nylon": dict(metres=.6, made_from="nothing but noise"),
}


def metres(lib):
    """How wide one repeat of a library entry is on a model, scanned or derived."""
    return (LIBRARY.get(lib) or DERIVED[lib])["metres"]


def _tiling_noise(n, scale, rng, stretch=1.0, falloff=1.7):
    """Smooth noise that repeats exactly over the sheet: random phases under a power law, 0 mean and unit deviation. `scale` is the
    number of features across, `stretch` > 1 draws them out along v (the grain)."""
    import numpy as np
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing="ij")
    f = np.hypot(fx, fy * stretch) / scale
    spectrum = np.where(f > 0, 1 / (1 + f ** 2) ** falloff, 0) * np.exp(2j * np.pi * rng.random((n, n)))
    out = np.fft.ifft2(spectrum).real
    return ((out - out.mean()) / out.std()).astype(np.float32)


def _blur(a, radius):
    """A box blur that wraps at the edges, three times over (close to a Gaussian)."""
    import numpy as np
    for _ in range(3):
        for axis in (0, 1):
            a = sum(np.roll(a, k, axis) for k in range(-radius, radius + 1)) / (2 * radius + 1)
    return a


def painted():
    import numpy as np
    from PIL import Image
    src = os.path.join(SRC, LIBRARY["timber"]["scan"])
    read = lambda name: np.asarray(Image.open(os.path.join(src, name + ".jpg")).convert("RGB").resize((2048, 2048), Image.LANCZOS), np.float32) / 255
    wood, normal, orm = read("color") ** 2.2, read("normal") * 2 - 1, read("orm")
    n, rng = 2048, np.random.default_rng(417)
    lum = wood @ np.array((.2126, .7152, .0722), np.float32)
    # Dark in the scan is a check or an open grain line: paint breaks there first, and lifts in flakes round the longest of them.
    local = np.clip((_blur(lum, 12) - lum) / (_blur(lum, 12) + 1e-3), 0, 1)
    worn = _tiling_noise(n, 3, rng, .45) * .55 + _tiling_noise(n, 14, rng, .3) * .35 + _tiling_noise(n, 90, rng, .35) * .22
    hold = 1.36 - worn * .62 - _blur(local, 3) * 5.2 - local * 1.5
    flake = np.clip((hold + .02) / .09, 0, 1)
    film = flake * flake * (3 - 2 * flake)                      # 1 painted, 0 bare
    # Fine alligatoring: hairlines through the film, closer across the grain than along it.
    cell = np.abs(_tiling_noise(n, 64, rng, .55, 1.2))
    hair = np.clip(1 - cell / .05, 0, 1) * film * np.clip(.5 + _tiling_noise(n, 5, rng) * .5, 0, 1)
    chalk = 1 + .045 * _tiling_noise(n, 7, rng) + .03 * _tiling_noise(n, 120, rng, .3)
    dirt = np.clip(.5 + .35 * _tiling_noise(n, 4, rng, .25), 0, 1)
    paint = np.array((.64, .625, .575), np.float32) * chalk[..., None] * (1 - .17 * dirt[..., None] * np.array((.75, 1.0, 1.35), np.float32))
    paint *= .82 + .18 * np.clip(lum / _blur(lum, 40), .4, 1.3)[..., None]          # the grain telegraphs through old paint
    paint *= (1 - .45 * hair)[..., None]
    edge = np.clip(_blur(film, 3) - film, 0, 1) + np.clip(film - _blur(film, 3), 0, 1) * .4
    colour = wood * .92 * (1 - film[..., None]) + paint * film[..., None]
    colour *= (1 - .55 * np.clip(edge * 1.6, 0, 1))[..., None]
    h = film * 1.0 - hair * .5
    gx, gy = np.roll(h, 1, 1) - np.roll(h, -1, 1), np.roll(h, -1, 0) - np.roll(h, 1, 0)
    keep = (1 - .55 * film)[..., None]
    nn = np.stack((normal[..., 0] * keep[..., 0] + gx * 1.3, normal[..., 1] * keep[..., 0] + gy * 1.3, normal[..., 2] + .35 * film), -1)
    nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    rough = orm[..., 1] * (1 - film) + (.62 + .05 * _tiling_noise(n, 30, rng) + .2 * hair) * film
    ao = orm[..., 0] * (1 - .35 * np.clip(edge * 2, 0, 1))
    out = os.path.join(OUT, "painted")
    os.makedirs(out, exist_ok=True)
    save = lambda a, name, size, q: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).resize((size, size), Image.LANCZOS).save(os.path.join(out, name + ".jpg"), quality=q, subsampling=0)
    save(np.clip(colour, 0, 1) ** (1 / 2.2), "color", 2048, 92)
    save(nn * .5 + .5, "normal", 2048, 95)
    save(np.stack((ao, rough, np.zeros_like(ao)), -1), "orm", 1024, 92)
    print("painted derived from", LIBRARY["timber"]["scan"])


def nylon():
    """Ripstop: a fine plain weave, a heavier thread every 6 mm both ways, and the soft creases a coated cloth keeps from being stuffed in a bag."""
    import numpy as np
    from PIL import Image
    n, rng = 1024, np.random.default_rng(88)
    ridge = lambda scale: 1 - np.abs(np.clip(_tiling_noise(n, scale, rng, 1.0, 1.35) * .9, -1, 1))
    crease = ridge(5) ** 5 * .55 + ridge(11) ** 4 * .35 + ridge(24) ** 3 * .16
    swell = _tiling_noise(n, 4, rng) * .5 + _tiling_noise(n, 9, rng) * .25
    x = np.arange(n)
    weave = (np.sin(x * 2 * np.pi * 256 / n)[None] * np.sin(x * 2 * np.pi * 256 / n)[:, None]).astype(np.float32)
    rip = np.maximum(np.clip(np.cos(x * 2 * np.pi * 100 / n) * 6 - 5, 0, 1)[None], np.clip(np.cos(x * 2 * np.pi * 100 / n) * 6 - 5, 0, 1)[:, None]).astype(np.float32)
    h = crease * 5.0 + swell * 3.2 + weave * .035 + rip * .11
    gx, gy = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * .8, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .8
    nn = np.stack((gx, gy, np.ones_like(h)), -1)
    nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    dust = np.clip(.5 + .3 * _tiling_noise(n, 6, rng) + .2 * _tiling_noise(n, 40, rng), 0, 1)
    tone = .60 * (1 - .07 * rip - .03 * (weave * .5 + .5) - .10 * dust - .10 * np.clip(crease - .55, 0, 1))
    colour = np.stack((tone, tone * (1 - .015 * dust), tone * (1 - .05 * dust)), -1)
    orm = np.stack((1 - .18 * np.clip(.35 - crease, 0, 1), .52 + .16 * dust + .05 * rip, np.zeros_like(tone)), -1)
    out = os.path.join(OUT, "nylon")
    os.makedirs(out, exist_ok=True)
    for a, name, q in ((np.clip(colour, 0, 1) ** (1 / 2.2), "color", 92), (nn * .5 + .5, "normal", 95), (orm, "orm", 92)):
        Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(out, name + ".jpg"), quality=q, subsampling=0)
    print("nylon generated")


def from_ground(lib):
    """One of the terrain's packed layers (colour + height, normal x and y + roughness) in the library's layout."""
    import numpy as np
    from PIL import Image
    folder, stem = os.path.split(os.path.join(ROOT, DERIVED[lib]["made_from"]))
    colour = Image.open(os.path.join(folder, stem + "-color.webp"))
    height = np.asarray(colour.getchannel("A") if "A" in colour.getbands() else colour.convert("L"), np.float32) / 255
    surface = np.asarray(Image.open(os.path.join(folder, stem + "-surface.jpg")).convert("RGB").resize((2048, 2048), Image.LANCZOS), np.float32) / 255
    x, y = surface[..., 0] * 2 - 1, surface[..., 1] * 2 - 1
    # The packed normal is 1024: the full-size height gives the fine half back.
    fine = height - _blur(height, 2)
    x = x + (np.roll(fine, 1, 1) - np.roll(fine, -1, 1)) * 2.2
    y = y + (np.roll(fine, -1, 0) - np.roll(fine, 1, 0)) * 2.2
    z = np.sqrt(np.clip(1 - x * x - y * y, .04, 1))
    nn = np.stack((x, y, z), -1)
    nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    ao = np.clip(1 - (_blur(height, 14) - height) * 2.4, .25, 1)
    out = os.path.join(OUT, lib)
    os.makedirs(out, exist_ok=True)
    colour.convert("RGB").resize((2048, 2048), Image.LANCZOS).save(os.path.join(out, "color.jpg"), quality=92, subsampling=0)
    Image.fromarray(((nn * .5 + .5) * 255 + .5).astype(np.uint8)).save(os.path.join(out, "normal.jpg"), quality=95, subsampling=0)
    orm = np.stack((ao, surface[..., 2], np.zeros_like(ao)), -1)
    Image.fromarray((orm * 255 + .5).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, "orm.jpg"), quality=92, subsampling=0)
    print(lib, "derived from", DERIVED[lib]["made_from"])


def endgrain():
    import numpy as np
    from PIL import Image
    sheets = [_endgrain_disc(seed) for seed in (11, 23, 37, 51)]
    out = os.path.join(OUT, "endgrain")
    os.makedirs(out, exist_ok=True)
    for i, (name, q) in enumerate((("color", 92), ("normal", 95), ("orm", 92))):
        # Image rows run top-down: quarter q sits at column q % 2, row 1 - q // 2 (UV v runs bottom-up).
        top = np.concatenate((sheets[2][i], sheets[3][i]), 1)
        bottom = np.concatenate((sheets[0][i], sheets[1][i]), 1)
        Image.fromarray(np.concatenate((top, bottom), 0)).save(os.path.join(out, f"{name}.jpg"), quality=q, subsampling=0)
    print("endgrain generated")


def _endgrain_disc(seed):
    import numpy as np
    from PIL import Image
    n = ENDGRAIN["size"]
    rng = np.random.default_rng(seed)
    yy, xx = (np.mgrid[0:n, 0:n] + .5) / n * 2 - 1

    def noise(scale, octaves=4):
        """Value noise by summing bilinear-upsampled random grids."""
        out = np.zeros((n, n), np.float32)
        amp, total = 1.0, 0.0
        for o in range(octaves):
            k = int(scale * 2 ** o) + 2
            grid = Image.fromarray((rng.random((k, k)) * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
            out += amp * (np.asarray(grid, np.float32) / 255 - .5)
            total += amp
            amp *= .5
        return out / total

    # The pith is off centre, as it nearly always is; years differ in width (good and bad summers) and rings wobble.
    px, py = rng.uniform(-.1, .1), rng.uniform(-.1, .1)
    warp = noise(3) * .05
    r = np.hypot(xx - px, yy - py) * (1 + warp)
    theta = np.arctan2(yy - py, xx - px)
    years = int(rng.integers(30, 60))
    widths = np.exp(rng.normal(0, .35, years)) * np.linspace(1.6, .7, years)
    bounds = np.concatenate(([0], np.cumsum(widths))) / widths.sum() * .9
    k = np.clip(np.searchsorted(bounds, r) - 1, 0, len(widths) - 1)
    f = np.clip((r - bounds[k]) / (bounds[k + 1] - bounds[k]), 0, 1.5)
    late = np.clip((f - .7) / .3, 0, 1) ** 1.3 * (f <= 1)
    # Drying checks: wedges from the rim inwards, widest at the rim, wandering a little; one runs through the pith.
    cracks = np.zeros((n, n), np.float32)
    checks = [(rng.uniform(-np.pi, np.pi), rng.uniform(.18, .45), rng.uniform(.006, .016)) for _ in range(rng.integers(3, 7))] + [(rng.uniform(-np.pi, np.pi), rng.uniform(.5, .9), .02)]
    for a0, length, wide in checks:
        phase = rng.uniform(0, 6)
        along = np.angle(np.exp(1j * (theta - a0 - .025 * np.sin(r * 7 + phase)))) * r
        open_ = np.clip((r - (.9 - length)) / length, 0, 1) ** 1.4 * wide
        cracks = np.maximum(cracks, np.clip(1 - np.abs(along) / np.maximum(open_, 1e-4), 0, 1) ** .6 * (open_ > 1e-4))
    rim = np.clip((r - .9) / .04, 0, 1)                   # bark at the edge
    grain = noise(40, 2) * .5 + noise(160, 1) * .5
    # Chainsaw marks across the face: faint arcs, lighter where the chain polished the fibres.
    saw = np.sin((xx * .95 + yy * .31 + .03 * np.sin(yy * 9)) * 210) * .5 + .5
    saw = saw ** 3 * (.5 + .5 * noise(4, 2) + .5)
    # Weathered silver-brown: pale earlywood, dark latewood and checks, dirtier and greyer towards the rim.
    base = np.array((.47, .43, .38), np.float32) ** 2.2
    tone = (1 + .22 * noise(2.5, 3) + .2 * noise(9, 3) + .14 * grain + .05 * saw)[..., None] * base
    tone *= (1 - .3 * late)[..., None]
    grey = np.clip((r - .4) / .5, 0, 1)[..., None] * .5
    tone = tone * (1 - grey) + tone.mean(-1, keepdims=True) * grey * .92
    dirt = np.clip(cracks * 3, 0, 1)
    tone *= (1 - .55 * dirt)[..., None]
    tone *= (1 - .85 * cracks)[..., None]
    bark = (np.array((.21, .18, .145), np.float32) ** 2.2) * (1 + .5 * noise(30, 2))[..., None]
    tone = tone * (1 - rim[..., None]) + bark * rim[..., None]
    pith = np.exp(-(np.hypot(xx - px, yy - py) / .025) ** 2)
    tone *= (1 - .45 * pith)[..., None]
    colour = (np.clip(tone, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8)
    # Height: latewood stands proud after weathering, checks are deep, the bark is rough.
    h = .12 * late + .08 * grain + .03 * saw - 1.4 * cracks + rim * (.25 + .3 * noise(25, 2))
    gy, gx = np.gradient(h * 6)
    nn = np.stack((-gx, gy, np.ones_like(h)), -1)
    nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    normal = ((nn * .5 + .5) * 255 + .5).astype(np.uint8)
    orm = np.stack((np.clip(1 - .7 * cracks, 0, 1), np.clip(.82 + .1 * grain + .1 * rim, 0, 1), np.zeros_like(h)), -1)
    orm = (orm * 255 + .5).astype(np.uint8)
    return colour, normal, orm


def height_path(lib):
    """The scan's height map, for displacing geometry at build time (not shipped)."""
    return os.path.join(SRC, LIBRARY[lib]["scan"], "height.jpg")


if __name__ == "__main__":
    # Entry names after the command limit it to those: `library.py fetch paint`, `library.py pack paint`.
    {"fetch": fetch, "pack": pack}[sys.argv[1]](tuple(sys.argv[2:]))
