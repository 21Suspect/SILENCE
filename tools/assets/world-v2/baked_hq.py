"""Hand-held props built crisp: kit's one-atlas bake (the pickups are drawn without the shared library, see
game/render/props/objectives-runtime.ts), with materials made for things seen at arm's length instead of across a clearing.

    entry = baked_hq.build(model, shots)          # from a models_*.py asset function; returns the world-assets entry

A model uses kit's recipes and poster images as before, plus the recipes here (MATERIALS): printed card and paper that keep
their print sharp and take a fibre relief, plain kraft board, frosted lamp glass, bright and tarnished brass, solder, the
black glass of a lamp cap, and painted pressed steel that chips to bright metal at its edges and rusts in its seams.
The build is kit.build() with these makers in the material slot, and a lit preview of every shot in
assets/world-v2/previews/<name>_<i>.jpg.
"""
import os

import numpy as np

import kit
from kit import G, log, norm

# name -> dict(kind, ...). Image kinds name their picture (an absolute path or a file in assets/world-v2/art).
MATERIALS = {}
ART = os.path.join(kit.ROOT, "assets/world-v2/art")


def printed(name, image, rough=.82, relief=.25, gloss_ink=False, size=None):
    """Card or paper carrying a painted image (art_props.py): the picture is the colour; fibres give the relief. With `size`
    (w, h metres) the faces carry metric UVs (card() below) and the picture is stretched over w x h, so the atlas gives the
    face texels by its true shape instead of a square."""
    MATERIALS[name] = dict(kind="print", image=image if os.path.isabs(image) else os.path.join(ART, image), rough=rough, relief=relief, gloss=gloss_ink, size=size)


def define(name, **recipe):
    MATERIALS[name] = recipe


def _common(g):
    geo = g.node("ShaderNodeNewGeometry")
    pos = geo.outputs["Position"]
    uv = g.node("ShaderNodeUVMap", uv_map="tile").outputs[0]
    bev = g.node("ShaderNodeBevel", samples=6)
    bev.inputs["Radius"].default_value = .002
    dot = g.node("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    g.link(bev.outputs[0], dot.inputs[0])
    g.link(geo.outputs["Normal"], dot.inputs[1])
    edge = g.ramp(g.math("SUBTRACT", 1.0, dot.outputs["Value"]), .003, .08)
    crevice = g.math("SUBTRACT", 1.0, g.ao(.012, samples=8))
    return geo, pos, uv, edge, crevice


def make(name):
    """Material maker for kit.assemble: this module's recipes, else kit's own."""
    r = MATERIALS.get(name)
    if r is None:
        return kit.build_material(name)
    mat = __import__("bpy").data.materials.new(name)
    mat.use_nodes = True
    g = G(mat.node_tree)
    bsdf = g.n["Principled BSDF"]
    geo, pos, uv, edge, crevice = _common(g)
    kind = r["kind"]
    metal = None
    normal = None
    if kind == "print":
        tex = g.node("ShaderNodeTexImage", image=kit._image(r["image"], True))
        tex.extension = "EXTEND"
        g.link(g.stretch(uv, 1 / r["size"][0], 1 / r["size"][1], 1) if r.get("size") else uv, tex.inputs[0])
        base = tex.outputs[0]
        # Rubbed edges show the board's lighter fluff, dirt sits in creases.
        base = g.mix(g.math("MULTIPLY", edge, .45), base, (.52, .42, .3))
        base = g.mix(g.math("MULTIPLY", crevice, .5), base, (.06, .045, .03), "MULTIPLY")
        lum = g.node("ShaderNodeRGBToBW")
        g.link(tex.outputs[0], lum.inputs[0])
        fibre = g.noise(pos, 900, 3, .6)
        rough = g.mixf(g.ramp(lum.outputs[0], .15, .6), r["rough"] - (.18 if r["gloss"] else .04), r["rough"])
        normal = g.bump(g.math("ADD", g.math("MULTIPLY", fibre, r["relief"]), g.math("MULTIPLY", g.noise(pos, 140, 3, .55), r["relief"] * .6)), .25, .0004)
    elif kind == "board":
        # Plain board (kraft or grey chipboard): mottled, with the fibres' fine relief.
        c = r["colour"]
        mott = g.noise(pos, 38, 4, .55)
        base = g.mix(g.ramp(mott, .3, .7), tuple(v * .82 for v in c), tuple(min(1, v * 1.15) for v in c))
        base = g.mix(g.math("MULTIPLY", g.ramp(g.noise(pos, 300, 2, .5), .62, .75), .5), base, tuple(v * .55 for v in c))
        base = g.mix(g.math("MULTIPLY", edge, .4), base, tuple(min(1, v * 1.3) for v in c))
        base = g.mix(g.math("MULTIPLY", crevice, .55), base, (.05, .04, .03), "MULTIPLY")
        rough = r.get("rough", .92)
        normal = g.bump(g.math("ADD", g.noise(pos, 900, 3, .6), g.math("MULTIPLY", mott, .4)), .2, .0004)
    elif kind == "flutes":
        # A cut edge of corrugated board: two liners and the fluting between them, a wave of 7.5 mm (C flute) in the edge's u.
        sep = g.node("ShaderNodeSeparateXYZ")
        g.link(uv, sep.inputs[0])
        across = g.math("DIVIDE", sep.outputs["Y"], r["t"])
        wave = g.math("ADD", .5, g.math("MULTIPLY", g.math("SINE", g.math("MULTIPLY", sep.outputs["X"], 6.2832 / .0075)), .36))
        line = g.ramp(g.math("ABSOLUTE", g.math("SUBTRACT", across, wave)), .1, .03)
        liner = g.math("MAXIMUM", g.ramp(across, .14, .08), g.ramp(across, .86, .92))
        c = r["colour"]
        base = g.mix(g.math("MAXIMUM", line, liner), tuple(v * .55 for v in c), tuple(min(1, v * 1.25) for v in c))
        base = g.mix(g.math("MULTIPLY", crevice, .5), base, (.05, .04, .03), "MULTIPLY")
        rough = .95
        normal = g.bump(g.math("MAXIMUM", line, liner), .4, .0006)
    elif kind == "enamel":
        # Painted pressed steel that has been carried and dropped for years: the paint chipped to bright steel at every edge and
        # knock, scratched in long strokes, rust in the seams and low down, dust on what faces up, and (optionally) a stencil laid
        # on by its object-space position, worn with the paint under it.
        c = r["colour"]
        sepn = g.node("ShaderNodeSeparateXYZ")
        g.link(geo.outputs["Normal"], sepn.inputs[0])
        obj = g.node("ShaderNodeTexCoord").outputs["Object"]
        sepo = g.node("ShaderNodeSeparateXYZ")
        g.link(obj, sepo.inputs[0])
        broad = g.noise(pos, 6, 4, .6)
        mott = g.noise(pos, 45, 4, .6)
        paint = g.mix(g.ramp(broad, .3, .7), tuple(v * .8 for v in c), tuple(min(1, v * 1.2) for v in c))
        paint = g.mix(g.math("MULTIPLY", g.ramp(mott, .45, .75), .25), paint, tuple(min(1, v * 1.5 + .02) for v in c))
        # Scratches: long thin strokes in two directions, lighter (the primer and steel under them).
        sc1 = g.ramp(g.math("ABSOLUTE", g.math("SUBTRACT", g.noise(g.stretch(pos, 6, 300, 6), 1.0, 0, .5), .5)), .007, .0)
        sc2 = g.ramp(g.math("ABSOLUTE", g.math("SUBTRACT", g.noise(g.stretch(pos, 300, 8, 20), 1.0, 0, .5), .5)), .006, .0)
        scratch = g.math("MULTIPLY", g.math("MAXIMUM", sc1, sc2), g.math("MULTIPLY", g.ramp(g.noise(pos, 9, 3, .5), .55, .7), .6))
        chip = g.ramp(g.math("ADD", g.math("MULTIPLY", edge, r.get("chip", .6)), g.math("MULTIPLY", g.noise(pos, 70, 5, .65), .55)), .66, .72)
        chip = g.math("MAXIMUM", chip, g.math("MULTIPLY", scratch, .8))
        low = g.ramp(sepo.outputs["Z"], .08, .0)
        rustcause = g.math("ADD", g.math("MULTIPLY", crevice, 1.2), g.math("MULTIPLY", low, .5))
        rustmask = g.ramp(g.math("ADD", g.math("MULTIPLY", rustcause, r.get("rust", .6)), g.math("MULTIPLY", g.noise(pos, 30, 5, .6), .5)), .62, .74)
        rustmask = g.math("MAXIMUM", rustmask, g.math("MULTIPLY", chip, g.ramp(g.noise(pos, 12, 3, .6), .55, .7)))
        rust = g.mix(g.ramp(g.noise(pos, 90, 4, .6), .3, .7), (.07, .035, .018), (.2, .085, .035))
        steel = g.mix(g.ramp(g.noise(pos, 200, 3, .6), .3, .7), (.3, .3, .29), (.5, .5, .48))
        base = paint
        st = r.get("stencil")
        if st:
            img = g.node("ShaderNodeTexImage", image=kit._image(st["image"] if os.path.isabs(st["image"]) else os.path.join(ART, st["image"]), False))
            img.extension = "CLIP"
            u = g.math("DIVIDE", g.math("SUBTRACT", sepo.outputs[st.get("u", "X")], st["u0"]), st["u1"] - st["u0"])
            v = g.math("DIVIDE", g.math("SUBTRACT", sepo.outputs[st.get("v", "Z")], st["v0"]), st["v1"] - st["v0"])
            uv2 = g.node("ShaderNodeCombineXYZ")
            g.link(u, uv2.inputs[0])
            g.link(v, uv2.inputs[1])
            g.link(uv2.outputs[0], img.inputs[0])
            bw = g.node("ShaderNodeRGBToBW")
            g.link(img.outputs[0], bw.inputs[0])
            facing = g.ramp(g.math("MULTIPLY", sepn.outputs[st.get("facing", "Y")], st.get("sign", 1.0)), .5, .8)
            mask = g.math("MULTIPLY", g.math("MULTIPLY", bw.outputs[0], facing), g.ramp(g.noise(pos, 25, 4, .6), .25, .45))
            if not st.get("last"):
                base = g.mix(mask, base, st.get("colour", (.55, .52, .42)))
        base = g.mix(scratch, base, tuple(min(1, v * 1.8 + .06) for v in c))
        base = g.mix(chip, base, steel)
        base = g.mix(rustmask, base, rust)
        if r.get("streak"):
            # Run-off: rust carried down the sides by rain, in thin vertical streaks under whatever rusts above.
            upright = g.math("SUBTRACT", 1.0, g.ramp(g.math("ABSOLUTE", sepn.outputs["Z"]), .3, .7))
            run = g.math("MULTIPLY", g.ramp(g.noise(g.stretch(pos, 45, 45, 1.3), 1.0, 3, .55), .56, .78), upright)
            base = g.mix(g.math("MULTIPLY", run, r["streak"]), base, (.13, .05, .02))
        dust = g.math("MULTIPLY", g.ramp(sepn.outputs["Z"], .3, .9), g.ramp(g.noise(pos, 14, 4, .6), .35, .7))
        base = g.mix(g.math("MULTIPLY", dust, r.get("dust", .45)), base, (.32, .28, .21))
        if st and st.get("last"):
            # Moulded, not painted: the letters stand proud of the dust film, cleaner and a shade lighter.
            base = g.mix(mask, base, st.get("colour", (.55, .52, .42)))
        base = g.mix(g.math("MULTIPLY", crevice, .6), base, (.03, .025, .02), "MULTIPLY")
        rough = g.mixf(rustmask, g.mixf(chip, r.get("rough", .5), .32), .9)
        rough = g.mixf(dust, rough, .85)
        metal = g.mixf(rustmask, g.mixf(chip, 0.0, .75), 0.0)
        pits = g.noise(pos, 260, 3, .7)
        height = g.math("ADD", g.math("MULTIPLY", g.math("SUBTRACT", 1.0, chip), .3), g.math("MULTIPLY", g.math("ADD", rustmask, scratch), g.math("MULTIPLY", pits, .5)))
        if st and st.get("last"):
            height = g.math("ADD", height, g.math("MULTIPLY", mask, 2.0))
        normal = g.bump(height, .35, .0006)
    elif kind == "frosted":
        # Inside-frosted glass: milky, brighter where the glass is thick at the crown, a clear glossy skin over it.
        sep = g.node("ShaderNodeSeparateXYZ")
        g.link(g.node("ShaderNodeTexCoord").outputs["Object"], sep.inputs[0])
        base = g.mix(g.ramp(g.noise(pos, 60, 3, .5), .3, .7), (.66, .66, .63), (.76, .76, .73))
        base = g.mix(g.math("MULTIPLY", crevice, .6), base, (.2, .2, .19), "MULTIPLY")
        dust = g.ramp(g.noise(pos, 90, 4, .6), .55, .75)
        base = g.mix(g.math("MULTIPLY", dust, .35), base, (.5, .46, .4), "MULTIPLY")
        rough = g.mixf(dust, .12, .45)
        normal = g.bump(g.noise(pos, 400, 2, .5), .03, .0002)
    elif kind == "metal":
        # Plated or bare metal with a tarnish that gathers in the recesses and rubs off the high points.
        c, t = r["colour"], r.get("tarnish", (.2, .16, .08))
        tarn = g.math("ADD", g.math("MULTIPLY", crevice, .9), g.math("MULTIPLY", g.ramp(g.noise(pos, 70, 4, .6), .4, .75), .5))
        tarn = g.math("SUBTRACT", tarn, g.math("MULTIPLY", edge, .6))
        tarn = g.ramp(tarn, .2, .8)
        base = g.mix(tarn, c, t)
        rough = g.mixf(tarn, r.get("rough", .3), .7)
        metal = g.mixf(tarn, r.get("metal", .9), .2)
        normal = g.bump(g.noise(pos, 600, 3, .6), .08, .0002)
    elif kind == "flat":
        base = g.rgb(r["colour"])
        base = g.mix(g.math("MULTIPLY", crevice, .5), base, (.4, .4, .4), "MULTIPLY")
        rough = r.get("rough", .5)
        if r.get("metal"):
            metal = g.val(r["metal"])
    else:
        raise ValueError(kind)
    if isinstance(base, tuple):
        base = g.rgb(base)
    g.link(base, bsdf.inputs["Base Color"])
    g._in(bsdf.inputs["Roughness"], rough)
    if metal is not None:
        g.link(metal, bsdf.inputs["Metallic"])
    if normal is not None:
        g.link(normal, bsdf.inputs["Normal"])
    mat["has_metal"] = metal is not None
    return mat, metal


def build(model, shots=None, samples=32):
    """kit.build() with this module's materials. Returns the asset's world-assets.json entry."""
    import support
    kit.clear_scene()
    kit.setup_cycles()
    panes = model.parts.pop("glass", None)
    support.report(support.audit(model), log)
    obj, metals = kit.assemble(model, make)
    kit.atlas_uv(obj, model)
    albedo, normal, orm = kit.bake_model(obj, metals, model.tex, samples)
    log(model.name, "baked")
    kit.finalise(obj, albedo, normal, orm)
    kit.export(obj, extra=[kit.glass_object(model.name, panes)] if panes else ())
    if shots and os.environ.get("SILENCE_ASSET_PREVIEW", "1") != "0":
        kit.preview(obj, model.name, shots)
    entry = dict(url=f"/world/{model.name}.glb", radius=model.radius, colliders=model.colliders, hooks=model.hooks, ladders=model.ladders)
    return entry


def card(m, origin, U, V, w, h, t, out_mat, in_mat, edge_mat="flutes", shape=None, nu=10, nv=6, edges=(1, 1, 1, 1), density=1.0):
    """A sheet of board with its thickness: the outer face (out_mat, often a print, with metric UVs over w x h), the inner face,
    and cut edges along the sides flagged in `edges` (v=0, u=w, v=h, u=0). The outer face's normal is U x V; `origin` is the
    corner (u=0, v=0) on the mid-plane. `shape(u, v)` (fractions) bows it along the normal, metres."""
    U, V = norm(U), norm(V)
    N = np.cross(U, V)
    origin = np.asarray(origin, float)
    shape = shape or (lambda u, v: 0.0)

    def at(u, v, s):
        return origin + U * u * w + V * v * h + N * (shape(u, v) + s * t / 2)
    m.surface(out_mat, lambda u, v: at(u, v, 1), nu, nv, uv_scale=(w, h), metres_per_uv=1, density=density)
    m.surface(in_mat, lambda u, v: at(u, v, -1), nu, nv, uv_scale=(w, h), flip=True, metres_per_uv=1, density=density * .8)
    for side, on in enumerate(edges):
        if not on:
            continue
        mat = edge_mat if isinstance(edge_mat, str) else edge_mat[side]
        if side == 0:
            fn, length = (lambda u, v: at(u, 0, 1 - 2 * v)), w
        elif side == 1:
            fn, length = (lambda u, v: at(1, u, 1 - 2 * v)), h
        elif side == 2:
            fn, length = (lambda u, v: at(1 - u, 1, 1 - 2 * v)), w
        else:
            fn, length = (lambda u, v: at(0, 1 - u, 1 - 2 * v)), h
        m.surface(mat, fn, nu if side % 2 == 0 else nv, 1, uv_scale=(length, t), metres_per_uv=1, density=density)


# The common ones.
define("kraft", kind="board", colour=(.36, .23, .12))
define("chipboard", kind="board", colour=(.34, .3, .25))
define("flutes", kind="flutes", colour=(.42, .29, .16), t=.004)
define("frosted", kind="frosted")
# Brass reads by its colour, not its reflection: at metalness .9 the caps mirrored the dark ground and the night and read black.
define("brass_cap", kind="metal", colour=(.78, .6, .3), tarnish=(.3, .21, .09), rough=.35, metal=.55)
define("solder", kind="metal", colour=(.6, .6, .58), tarnish=(.2, .2, .19), rough=.35, metal=.9)
define("vitrite", kind="flat", colour=(.012, .012, .014), rough=.15)
