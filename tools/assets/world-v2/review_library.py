"""The shared library on an imported tiled GLB, for review renders: the same maps and, near enough, the same arithmetic as the
game's materials (game/render/props/prop-materials.ts, and prop-rock.ts for the three-axis rock), written as Blender nodes.

`dress()` rewrites every material that names a library entry (`lib`); others are left alone. The macro map's occlusion is
left out: the game applies it to the sky's light only, never to the colour, and the path tracer already shadows what the
geometry closes off.
"""
import json
import math
import os

import bpy
import numpy as np

import kit
import library

G = kit.G
MOSS = (.075, .095, .03)
NORTH = (0.0, 0.0, -1.0)


def _image(lib, kind):
    path = os.path.join(library.OUT, lib, kind + ".jpg")
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
    return img


_means = {}


def _mean(lib):
    """Linear mean luminance of the scan, as textureLod at the last mip gives it in the game."""
    if lib not in _means:
        m = json.load(open(os.path.join(library.OUT, "library.json")))[lib]["mean"]
        _means[lib] = max(.2126 * m[0] + .7152 * m[1] + .0722 * m[2], .01)
    return _means[lib]


def _vec(g, x, y, z=0.0):
    n = g.node("ShaderNodeCombineXYZ")
    for i, v in enumerate((x, y, z)):
        g._in(n.inputs[i], v)
    return n.outputs[0]


def _split(g, v):
    n = g.node("ShaderNodeSeparateXYZ")
    g.link(v, n.inputs[0])
    return n.outputs[0], n.outputs[1], n.outputs[2]


def _vm(g, op, a, b=None, scale=None):
    n = g.node("ShaderNodeVectorMath", operation=op)
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, tuple):
            n.inputs[i].default_value = v
        else:
            g.link(v, n.inputs[i])
    if scale is not None:
        g._in(n.inputs["Scale"], scale)
    return n.outputs["Value"] if op in ("DOT_PRODUCT", "LENGTH") else n.outputs[0]


def _tex(g, image, vector):
    t = g.node("ShaderNodeTexImage", image=image)
    g.link(vector, t.inputs[0])
    return t.outputs[0]


def _lum(g, c):
    n = g.node("ShaderNodeSeparateColor")
    g.link(c, n.inputs[0])
    return g.math("ADD", g.math("ADD", g.math("MULTIPLY", n.outputs[0], .2126), g.math("MULTIPLY", n.outputs[1], .7152)), g.math("MULTIPLY", n.outputs[2], .0722))


def _channel(g, c, i):
    n = g.node("ShaderNodeSeparateColor")
    g.link(c, n.inputs[0])
    return n.outputs[i]


def _scale_colour(g, c, k):
    return _vm(g, "SCALE", c, scale=k)


def _weighted(g, items):
    """Sum of weight * colour."""
    total = None
    for w, c in items:
        part = _scale_colour(g, c, w)
        total = part if total is None else _vm(g, "ADD", total, part)
    return total


def _grey(g, c, amount):
    lum = _lum(g, c)
    return g.mix(amount, c, _vec(g, lum, lum, lum))


def _macro_image(mat):
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image and "macro" in node.image.name:
            node.image.colorspace_settings.name = "Non-Color"
            return node.image
    return None


def _macro(g, image):
    if image is None:
        return 1.0, 0.0, 0.0, .5
    uv = g.node("ShaderNodeUVMap", uv_map="UVMap.001")
    t = g.node("ShaderNodeTexImage", image=image, extension="EXTEND")
    g.link(uv.outputs[0], t.inputs[0])
    return _channel(g, t.outputs[0], 0), _channel(g, t.outputs[0], 1), _channel(g, t.outputs[0], 2), t.outputs[1]


def _finish(g, mat, colour, rough, metal, normal):
    out = mat.node_tree.nodes["Material Output"]
    bsdf = g.node("ShaderNodeBsdfPrincipled")
    g.link(colour, bsdf.inputs["Base Color"])
    g._in(bsdf.inputs["Roughness"], rough)
    bsdf.inputs["Metallic"].default_value = metal
    if normal is not None:
        g.link(normal, bsdf.inputs["Normal"])
    g.link(bsdf.outputs[0], out.inputs["Surface"])


def _tiled(mat):
    lib = mat["lib"]
    macro = _macro_image(mat)
    tree = mat.node_tree
    for node in list(tree.nodes):
        if node.type != "OUTPUT_MATERIAL":
            tree.nodes.remove(node)
    g = G(tree)
    uv = g.node("ShaderNodeUVMap", uv_map="UVMap").outputs[0]
    tint = tuple(mat.get("tint", (1, 1, 1)))
    ao, gm, gb, ga = _macro(g, macro)
    base = _tex(g, _image(lib, "color"), uv)
    rel = g.math("DIVIDE", _lum(g, base), _mean(lib))
    colour = _grey(g, base, mat.get("grey", 0.0))
    colour = _vm(g, "MULTIPLY", colour, tint)
    vary = mat.get("vary", .15)
    colour = _scale_colour(g, colour, g.math("ADD", 1.0, g.math("MULTIPLY", g.math("SUBTRACT", ga, .5), 2 * vary)))
    crack = g.math("MINIMUM", g.math("MAXIMUM", g.math("SUBTRACT", 1.0, rel), 0.0), 1.0)
    colour = _scale_colour(g, colour, g.math("SUBTRACT", 1.0, g.math("MULTIPLY", gb, g.math("ADD", .32, g.math("MULTIPLY", crack, .2)))))
    moss = g.ramp(g.math("ADD", gm, g.math("MULTIPLY", g.math("MULTIPLY", g.math("SUBTRACT", 1.0, rel), .35), gm)), .25, .6)
    colour = g.mix(moss, colour, _scale_colour(g, _vec(g, *MOSS), g.math("ADD", .55, g.math("MULTIPLY", rel, .6))))
    if "stain" in mat.keys():
        colour = g.mix(ga, colour, _vm(g, "MULTIPLY", colour, tuple(mat["stain"])))
    orm = _tex(g, _image(lib, "orm"), uv)
    bsdf_rough = mat.get("rough_factor", None)
    rough = g.math("MULTIPLY", _channel(g, orm, 1), 1.0 if bsdf_rough is None else bsdf_rough)
    rough = g.mixf(moss, g.math("MINIMUM", g.math("ADD", rough, g.math("MULTIPLY", gb, .08)), 1.0), .95)
    nm = g.node("ShaderNodeNormalMap", uv_map="UVMap")
    g._in(nm.inputs["Strength"], g.mixf(moss, mat.get("normal", 1.0), mat.get("normal", 1.0) * .45))
    g.link(_tex(g, _image(lib, "normal"), uv), nm.inputs["Color"])
    _finish(g, mat, colour, rough, mat.get("metal_factor", 0.0), nm.outputs[0])


def _rock(mat):
    lib, metres = mat["lib"], mat["metres"]
    macro = _macro_image(mat)
    tree = mat.node_tree
    for node in list(tree.nodes):
        if node.type != "OUTPUT_MATERIAL":
            tree.nodes.remove(node)
    g = G(tree)
    geo = g.node("ShaderNodeNewGeometry")
    px, py, pz = _split(g, geo.outputs["Position"])
    p = (px, pz, g.math("MULTIPLY", py, -1.0))          # game coordinates
    nx, ny, nz = _split(g, geo.outputs["True Normal"])
    sx, sy, sz = _split(g, geo.outputs["Normal"])
    n = (sx, sz, g.math("MULTIPLY", sy, -1.0))
    nv = _vec(g, *n)
    w = []
    for c in n:
        v = g.math("POWER", g.math("ABSOLUTE", c), 5.0)
        w.append(g.math("MAXIMUM", g.math("SUBTRACT", v, .03), 0.0))
    total = g.math("ADD", g.math("ADD", w[0], w[1]), w[2])
    w = [g.math("DIVIDE", v, total) for v in w]
    sign = [g.math("SUBTRACT", g.math("MULTIPLY", g.math("GREATER_THAN", c, 0.0), 2.0), 1.0) for c in n]
    neg = lambda v: g.math("MULTIPLY", v, -1.0)
    # Blender's image v runs up: (u, -v) of the game's coordinates.
    # The scan turned on the upright faces so its bedding runs with the beds: (u, v) rotated in the glTF's own sense.
    ct, st = math.cos(mat.get("strata", 0.0)), math.sin(mat.get("strata", 0.0))

    def turned(u, up_):
        v = g.math("MULTIPLY", up_, -1.0)
        ru = g.math("SUBTRACT", g.math("MULTIPLY", u, ct), g.math("MULTIPLY", v, st))
        rv = g.math("ADD", g.math("MULTIPLY", u, st), g.math("MULTIPLY", v, ct))
        return ru, g.math("MULTIPLY", rv, -1.0)

    def axes(t, u):
        return _vm(g, "ADD", _scale_colour(g, t, ct), _scale_colour(g, u, st)), _vm(g, "ADD", _scale_colour(g, t, -st), _scale_colour(g, u, ct))
    uvs = [turned(g.math("MULTIPLY", neg(sign[0]), p[2]), p[1]), (p[0], neg(p[2])), turned(g.math("MULTIPLY", sign[2], p[0]), p[1])]
    tx_, ux_ = axes(_vec(g, 0.0, 0.0, neg(sign[0])), _vec(g, 0.0, 1.0, 0.0))
    tz_, uz_ = axes(_vec(g, sign[2], 0.0, 0.0), _vec(g, 0.0, 1.0, 0.0))
    tangent = [tx_, _vec(g, 1.0, 0.0, 0.0), tz_]
    upward = [ux_, _vec(g, 0.0, 0.0, -1.0), uz_]

    def lay(image, scale, shift=(0.0, 0.0)):
        return [_tex(g, image, _vec(g, g.math("ADD", g.math("MULTIPLY", u, scale), shift[0]), g.math("ADD", g.math("MULTIPLY", v, scale), shift[1]))) for u, v in uvs]

    k = 1.0 / metres
    base = _weighted(g, zip(w, lay(_image(lib, "color"), k)))
    mean = _mean(lib)
    rel = g.math("DIVIDE", _lum(g, base), mean)
    broad = _weighted(g, zip(w, lay(_image(lib, "color"), k * .23, (.37, -.11))))
    broad_rel = g.math("DIVIDE", _lum(g, broad), mean)
    colour = _scale_colour(g, base, g.mixf(.6, 1.0, g.math("MINIMUM", g.math("MAXIMUM", broad_rel, .55), 1.6)))
    tint = tuple(mat.get("tint", (1, 1, 1)))
    colour = _vm(g, "MULTIPLY", colour, tint)
    if mat.get("vmacro"):
        vc = g.node("ShaderNodeVertexColor", layer_name="Color")
        ao, gm, gb, ga = _channel(g, vc.outputs[0], 0), _channel(g, vc.outputs[0], 1), _channel(g, vc.outputs[0], 2), vc.outputs[1]
    else:
        ao, gm, gb, ga = _macro(g, macro)
    lichen_at = g.math("ADD", ga, g.math("ADD", g.math("MULTIPLY", g.math("SUBTRACT", rel, 1.0), .22), g.math("MULTIPLY", g.math("SUBTRACT", broad_rel, 1.0), .12)))
    lichen = g.math("MULTIPLY", g.ramp(lichen_at, .56, .74), mat.get("lichenAmount", 1.0))
    lc = _weighted(g, zip(w, lay(_image(mat["lichen"], "color"), 1.0 / mat["lichenMetres"], (.5, .5))))
    colour = g.mix(lichen, colour, _vm(g, "MULTIPLY", lc, tuple(mat["lichenTint"])))
    crack = g.math("MINIMUM", g.math("MAXIMUM", g.math("SUBTRACT", 1.0, rel), 0.0), 1.0)
    colour = _scale_colour(g, colour, g.math("SUBTRACT", 1.0, g.math("MULTIPLY", gb, g.math("ADD", .42, g.math("MULTIPLY", crack, .2)))))
    soil_at = g.math("ADD", p[1], g.math("ADD", g.math("MULTIPLY", g.math("SUBTRACT", broad_rel, 1.0), .5), g.math("MULTIPLY", g.math("SUBTRACT", rel, 1.0), .12)))
    soil = g.math("MULTIPLY", g.ramp(soil_at, .5, .02), mat.get("soil", 1.0))
    earth = _scale_colour(g, _vec(g, .052, .04, .028), g.math("ADD", .6, g.math("MULTIPLY", rel, .5)))
    colour = g.mix(g.math("MULTIPLY", soil, .85), colour, earth)
    north = g.math("MAXIMUM", neg(n[2]), 0.0)
    patch = g.ramp(broad_rel, 1.15, .7)
    fine = _weighted(g, zip(w, lay(_image(mat["lichen"], "color"), 2.6 / mat["lichenMetres"], (.19, -.73))))
    fine_rel = g.math("DIVIDE", _lum(g, fine), _mean(mat["lichen"]))
    field = g.math("ADD", gm, g.math("MULTIPLY", g.math("MULTIPLY", north, g.math("ADD", .15, g.math("MULTIPLY", patch, .55))), g.math("MINIMUM", mat.get("soil", 1.0), 1.0)))
    field = g.math("MULTIPLY", field, g.math("ADD", 1.0, g.math("MULTIPLY", g.math("SUBTRACT", 1.0, rel), .35)))
    field = g.math("ADD", field, g.math("MULTIPLY", g.math("SUBTRACT", fine_rel, 1.0), .3))
    moss = g.math("MULTIPLY", g.ramp(field, .4, .62), g.math("GREATER_THAN", mat.get("soil", 1.0), 0.0))
    cushion = g.mix(g.ramp(fine_rel, .45, 2.0), (.02, .032, .007), (.12, .135, .033))
    mc = _scale_colour(g, g.mix(g.ramp(broad_rel, .8, 1.35), cushion, _scale_colour(g, cushion, 1.0)), g.math("ADD", .75, g.math("MULTIPLY", rel, .3)))
    mc = g.mix(g.math("MULTIPLY", g.ramp(broad_rel, .85, 1.3), .55), mc, _vm(g, "MULTIPLY", mc, (1.5, 1.12, .8)))
    colour = g.mix(moss, colour, mc)
    orm = _weighted(g, zip(w, lay(_image(lib, "orm"), k)))
    rough = g.math("MAXIMUM", g.math("SUBTRACT", _channel(g, orm, 1), g.math("MULTIPLY", gb, .2)), .5)
    rough = g.mixf(g.math("MAXIMUM", moss, soil), rough, .96)
    def relief(samples):
        bump = None
        for wi, t, up, sample in zip(w, tangent, upward, samples):
            ts = _vm(g, "SUBTRACT", _scale_colour(g, sample, 2.0), (1.0, 1.0, 1.0))
            tx, ty, _ = _split(g, ts)
            part = _scale_colour(g, _vm(g, "ADD", _scale_colour(g, t, tx), _scale_colour(g, up, ty)), wi)
            bump = part if bump is None else _vm(g, "ADD", bump, part)
        return _vm(g, "SUBTRACT", bump, _scale_colour(g, nv, _vm(g, "DOT_PRODUCT", nv, bump)))
    # Moss has its own lumpy surface: the scan's relief at a fifth of the size.
    rock_bump = _scale_colour(g, relief(lay(_image(lib, "normal"), k)), g.mixf(moss, mat.get("normal", 1.0), 0.15))
    moss_bump = _scale_colour(g, relief(lay(_image(lib, "normal"), k * 5.3, (.19, -.73))), g.math("MULTIPLY", moss, .9))
    out_game = _vm(g, "NORMALIZE", _vm(g, "ADD", nv, _vm(g, "ADD", rock_bump, moss_bump)))
    ox, oy, oz = _split(g, out_game)
    _finish(g, mat, colour, rough, 0.0, _vec(g, ox, neg(oz), oy))


def dress():
    count = 0
    for mat in list(bpy.data.materials):
        if not mat.use_nodes or "lib" not in mat.keys():
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is not None:
            mat["rough_factor"] = float(bsdf.inputs["Roughness"].default_value)
            mat["metal_factor"] = float(bsdf.inputs["Metallic"].default_value)
        if mat.get("tri"):
            _rock(mat)
        else:
            _tiled(mat)
        count += 1
    return count
