"""Small props, signs and everyday clutter: the pieces that make a place look used."""
import math
import os

import numpy as np

from kit import Model, poster_material, ROOT

ART = os.path.join(ROOT, "assets/world-v2/art")


def noticeboard():
    """The trailhead's and the cabin's notice board: two peeled log posts, a board face lapped over vertical backing boards on
    battens, a ridge roof of boards on rafters, the map poster (its square stays where board-map.ts prints this run's map over
    it: (-.42, 1.62, .027), 1.18 m) and two weathered notices, tacked. Built tiled: the library's timber at 1000 texels a metre."""
    import parts_hq as hq
    for n in ("trail_map",):
        poster_material(n, os.path.join(ART, n + ".png"))
    for n in ("poster_missing", "poster_closed"):
        poster_material(n, os.path.join(ART, n + "_aged.png"))
    m = Model("noticeboard", tex=2048, seed=61, tiled=True)
    for x in (-1.25, 1.25):
        hq.round_log(m, (x, -.1, 0), (x, 2.82, 0), .085, "logwood", sides=16, taper=.06, caps=(False, True))
        m.collide_post(x, 0, x, 0, .1, 0, 2.7, "notice post")
    # Plywood backing with boards lapped over it: no daylight, and fixed to both posts.
    # Rear: real vertical boards on two battens, nailed through.
    for x_ in np.arange(-1.17, 1.2, .195):
        m.plank((x_, .93, -.03), (x_, 2.34, -.03), .19, .02, up=(0, 0, -1), warp=.003, segs=1)
    for y_ in (1.15, 2.1):
        m.beam((-1.3, y_, -.05), (1.3, y_, -.05), .08, .03, "wood_dark", up=(0, 1, 0))
    for y in np.arange(.95, 2.3, .16):
        m.plank((-1.3, y, .01), (1.3, y, .01), .17, .022, up=(0, 0, 1), warp=.002)
        for x in (-1.25, 1.25):
            m.bolt((x, y, .023), (0, 0, 1), .008)
    m.collide_box(0, .02, 1.25, .05, .9, 2.35, tag="noticeboard")
    for y in (.91, 2.35):
        m.beam((-1.34, y, .03), (1.34, y, .03), .08, .08, "wood_dark", up=(0, 0, 1))
    # Roof with a ridge beam, rafters notched over the posts and boards nailed on battens.
    RIDGE, EAVE, OUT = 3.02, 2.62, .72
    m.beam((-1.7, RIDGE - .06, 0), (1.7, RIDGE - .06, 0), .09, .13, "wood_dark")
    for x in (-1.25, 0, 1.25):
        for s in (-1, 1):
            m.beam((x, RIDGE - .05, 0), (x, EAVE - .03, s * OUT), .06, .1, "wood_dark")
    for x in (-1.25, 1.25):
        m.beam((x, 2.82, -.08), (x, 2.98, -.02), .05, .06, "wood_dark", up=(1, 0, 0))
        m.beam((x, 2.82, .08), (x, 2.98, .02), .05, .06, "wood_dark", up=(1, 0, 0))
    for s in (-1, 1):
        for t in (.2, .75):
            m.beam((-1.68, RIDGE - (RIDGE - EAVE) * t + .03, s * OUT * t), (1.68, RIDGE - (RIDGE - EAVE) * t + .03, s * OUT * t), .05, .03, "wood_dark")
        for i in range(11):
            x = -1.66 + i * .332
            m.plank((x, RIDGE + .0, s * .0), (x + m.rng.uniform(-.01, .01), EAVE + .02, s * (OUT + .04)), .325, .022, up=(0, .9, s * .4), mat="wood_dark", segs=1)
    m.poster("trail_map", (-.42, 1.62, .027), (1, 0, 0), (0, 1, 0), 1.18, 1.18)
    m.poster("poster_missing", (.55, 1.72, .029), (.998, .05, 0), (-.05, .998, 0), .56, .77)
    m.poster("poster_closed", (.96, 1.36, .032), (.995, -.09, 0), (.09, .995, 0), .4, .55)
    for x, y in ((-.98, 2.18), (.14, 2.18), (-.98, 1.06), (.14, 1.06), (.3, 2.1), (.82, 2.08), (.28, 1.36), (.82, 1.34)):
        m.bolt((x, y, .03), (0, 0, 1), .005, "steel_bare")
    m.radius = 2
    return m


def roadsign():
    poster_material("sign_road", os.path.join(ART, "sign_road.png"))
    m = Model("roadsign", tex=1024, seed=62, tiled=True)
    m.cyl((0, -.15, -.03), (.012, 2.42, -.03), .03, "galv", 10)
    # Plate with a rolled edge, on a strut, clamped to the post.
    m.box((0, 2.06, .0), (.8, .6, .012), "galv", chamfer=.004)
    m.poster("sign_road", (0, 2.06, .008), (1, 0, 0), (0, 1, 0), .76, .56, density=4)
    # Channel stiffeners and a concrete collar where the post goes in.
    for y in (1.88, 2.24):
        m.beam((-.36, y, -.012), (.36, y, -.012), .05, .02, "galv", up=(0, 0, 1), chamfer=.004)
    m.lathe([(.0, 1), (.09, 1), (.12, .6), (.14, 0)], (0, .08, -.03), (0, -.08, -.03), "concrete", 12)
    m.beam((0, 1.74, -.012), (0, 2.38, -.012), .04, .014, "steel", up=(0, 0, 1), chamfer=.003)
    for y in (1.85, 2.27):
        m.tube([(-.05, y, -.03), (.0, y, -.075), (.05, y, -.03)], .005, "steel_bare", 5)
        m.bolt((0, y, .006), (0, 0, 1), .009)
    for i in range(4):
        a = m.rng.uniform(-.28, .28)
        b = m.rng.uniform(1.85, 2.3)
        m.cyl((a, b, .007), (a, b, .0092), .006, "void", 6)
    m.collide_post(0, -.03, 0, -.03, .05, 0, 2.3, "sign post")
    return m


def pole():
    m = Model("pole", tex=1024, seed=63, tiled=True)
    H = 9.6
    m.log((0, -.4, 0), (.07, H, .03), .15, "logwood", sides=10, segs=4, noise=.02, taper=.3, caps=(False, True))
    top = lambda y: (.07 * (y + .4) / (H + .4), y, .03 * (y + .4) / (H + .4))
    arm_y = H - .55
    cx, _, cz = top(arm_y)
    m.beam((cx - 1.15, arm_y, cz + .14), (cx + 1.15, arm_y, cz + .14), .1, .12, "wood_dark")
    m.bolt((cx, arm_y, cz + .19), (0, 0, 1), .018)            # on the arm's face (cz + .14 + half its .1 depth)
    for x in (-.65, .65):
        m.beam((cx + np.sign(x) * .05, arm_y - .9, cz + .15), (cx + x, arm_y - .05, cz + .205), .05, .01, "galv", up=(0, 0, 1))
        m.bolt((cx + x, arm_y - .05, cz + .21), (0, 0, 1), .012)
    wires = {}
    for name, x in (("wire_l", -1.0), ("wire_c", 0.0), ("wire_r", 1.0)):
        m.cyl((cx + x, arm_y + .05, cz + .14), (cx + x, arm_y + .22, cz + .14), .012, "galv", 6)
        m.lathe([(.01, 0), (.05, .1), (.03, .3), (.06, .45), (.03, .65), (.05, .8), (.02, 1)], (cx + x, arm_y + .2, cz + .14), (cx + x, arm_y + .45, cz + .14), "ceramic", 12)
        m.hook(name, (cx + x, arm_y + .46, cz + .14))
    # Transformer, bolted on two hanger straps and wired up.
    tz = cz - .4
    m.lathe([(0, 0), (.22, .03), (.235, .08), (.24, .1), (.25, .18), (.24, .26), (.25, .34), (.24, .42), (.25, .5), (.24, .58), (.25, .66), (.24, .74), (.24, .92), (.2, 1), (0, 1)], (cx, H - 2.65, tz), (cx, H - 1.55, tz), "steel", 18)
    for x_ in (-.1, .1):
        m.lathe([(.03, 0), (.038, .15), (.024, .3), (.036, .45), (.022, .6), (.03, .8), (.012, 1)], (cx + x_, H - 1.53, tz), (cx + x_, H - 1.25, tz), "ceramic", 10)
        m.tube([(cx + x_, H - 1.25, tz), (cx + x_ + np.sign(x_) * .3, arm_y - .1, cz + .05), (cx + np.sign(x_) * 1.0, arm_y + .1, cz + .14)], .005, "steel_bare", 5)
    for y in (H - 2.45, H - 1.75):
        m.beam((cx, y, cz - .12), (cx, y, tz + .22), .16, .03, "steel", up=(0, 1, 0))
    m.tube([(cx + .12, H - 1.55, tz), (cx + .55, arm_y - .1, cz), (cx + 1.0, arm_y + .1, cz + .14)], .006, "steel_bare", 5)
    # Staggered steps for lineman's boots, a tag at eye height, and the ground wire.
    for i in range(14):
        s = 1 if i % 2 else -1
        y = 2.6 + i * .42
        m.cyl((*top(y)[:1], y, top(y)[2]), (top(y)[0] + s * .24, y + .03, top(y)[2]), .012, "steel_bare", 6)
    m.box((top(1.6)[0], 1.6, top(1.6)[2] + .142), (.09, .05, .004), "galv", chamfer=.001)   # nailed flat on the tapered pole (r ~ .14 here)
    m.tube([(top(H - 2)[0], H - 2.0, top(H - 2)[2] + .13), (0, 3.0, .14), (0, 0, .15)], .005, "steel_bare", 5)
    m.collide_post(0, 0, 0, 0, .17, 0, H, "utility pole")
    m.radius = 2
    return m


def deerstand():
    m = Model("deerstand", tex=1024, seed=64)
    FL = 3.1
    def leg(sx, sz, y):
        t = (y + .1) / (FL + 1.85)
        return np.array((sx * (1.05 - .37 * t), y, sz * (1.05 - .37 * t)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.log(leg(sx, sz, -.1), leg(sx, sz, FL + 1.75), .06, "logwood", sides=8, segs=3)
            m.collide_post(sx * 1.0, sz * 1.0, sx * .7, sz * .7, .08, 0, FL, "stand leg")
    for y in (1.0, 2.0):
        for s in (-1, 1):
            a, b = leg(-1, s, y), leg(1, s, y)
            m.beam(a, b, .05, .05, "wood_dark", up=(0, 1, 0))
            m.lash(a, (0, 1, 0), .07)
            m.lash(b, (0, 1, 0), .07)
            a, b = leg(s, -1, y), leg(s, 1, y)
            m.beam(a, b, .05, .05, "wood_dark", up=(0, 1, 0))
    # Cross bracing on the back and both sides, bolted where the pieces meet.
    for (p, q, r_, s_) in ((leg(-1, -1, .2), leg(1, -1, FL - .1), leg(1, -1, .2), leg(-1, -1, FL - .1)), (leg(-1, -1, .2), leg(-1, 1, FL - .1), leg(-1, 1, .2), leg(-1, -1, FL - .1)), (leg(1, -1, .2), leg(1, 1, FL - .1), leg(1, 1, .2), leg(1, -1, FL - .1))):
        m.beam(p, q, .06, .025, "wood_dark", up=(0, 0, 1) if abs(p[2] - q[2]) < .05 else (1, 0, 0))
        m.beam(r_, s_, .06, .025, "wood_dark", up=(0, 0, 1) if abs(p[2] - q[2]) < .05 else (1, 0, 0))
    for s in (-1, 1):
        a, b = leg(-1, s, FL - .08), leg(1, s, FL - .08)
        m.beam(a, b, .06, .1, "wood_dark")
    for x in np.arange(-.77, .8, .155):
        m.plank((x, FL + .01, -.82), (x, FL + .01, .82), .15, .03, warp=.004, segs=2)
    for s in (-1, 1):
        m.beam((s * .79, FL - .08, -.82), (s * .79, FL - .08, .82), .06, .1, "wood_dark")
    for i in range(5):
        y_ = FL + .13 + i * .17
        m.plank((-.84, y_, -.78), (.84, y_, -.78), .165, .02, up=(0, 0, 1), warp=.004, segs=1)
        m.plank((-.84, y_, .78), (-.3, y_, .78), .165, .02, up=(0, 0, 1), warp=.004, segs=1)
        m.plank((.3, y_, .78), (.84, y_, .78), .165, .02, up=(0, 0, 1), warp=.004, segs=1)
    for x in (-.78, .78):
        for i in range(5):
            y_ = FL + .13 + i * .17
            m.plank((x, y_, -.84), (x, y_, .84), .165, .02, up=(1, 0, 0), warp=.004, segs=1)
    for sx in (-.8, .8):
        for sz in (-.8, .8):
            m.beam((sx, FL, sz), (sx * .9, FL + 1.68, sz * .9), .05, .05, "wood_dark")
    # Roof on purlins, carried by the leg tops.
    for z in (-.7, .7):
        y = FL + 1.72 - z * .11
        m.beam((-.8, y, z), (.8, y, z), .05, .07, "wood_dark")
    for i in range(7):
        m.tin_sheet((-.9 + i * .3, FL + 1.88, -1.05), (1, 0, 0), (0, -.23, 2.1), .31, 2.11, waves=2, droop=.0, curl=0)
    # Ladder lashed at the head; its rails carry on above the deck as handholds.
    for s in (-.2, .2):
        m.log((s, -.08, 1.45), (s, FL + .95, .54), .03, "logwood", sides=7, segs=2)
    for i in range(10):
        t = (i + .6) / 10.4
        y = t * (FL + .3)
        z = 1.45 + (.54 - 1.45) * (y + .08) / (FL + 1.03)
        m.log((-.24, y, z), (.24, y, z), .02, "logwood", sides=6, segs=1)
    y_l, z_l = FL + .02, 1.45 + (.54 - 1.45) * (FL + .1) / (FL + 1.03)
    for s in (-.2, .2):
        m.lash((s, y_l, z_l - .01), (0, 1, 0), .036, turns=5, width=.014)
    m.beam((-.32, y_l, z_l - .03), (.32, y_l, z_l - .03), .05, .05, "wood_dark")
    m.collide_box(0, 0, .82, .82, FL - .12, FL + .03, tag="stand floor")
    m.collide_box(0, -.78, .84, .05, FL, FL + .95, tag="stand wall")
    for x_ in (-.78, .78):
        m.collide_box(x_, 0, .05, .84, FL, FL + .95, tag="stand wall")
    m.ladder((0, 0, 1.45), (0, FL + .03, z_l), (0, FL + .03, .3))
    m.hook("fuse", (0, FL + .1, 0))
    m.radius = 2
    return m


def jerrycan():
    """A 20-litre jerrycan of the classic pattern (47 x 34 x 16.5 cm): two pressed halves welded round the edge, the X pressings
    in each side, three handles, a cam-locked cap on a short neck. Olive enamel worn to steel at every edge and knock, rust in the
    seams, dust on top, dented on one side, DIESEL stencilled on the other (art_props.py jerry). Baked crisp (baked_hq.py)."""
    import baked_hq
    baked_hq.define("jerry_paint", kind="enamel", colour=(.085, .1, .045), chip=.75, rust=.7, dust=.5, rough=.55,
                    stencil=dict(image="stencil_jerry.png", u="X", u0=-.13, u1=.13, v="Z", v0=.17, v1=.32, facing="Y", sign=-1.0, colour=(.6, .57, .48)))
    baked_hq.define("jerry_steel", kind="metal", colour=(.36, .35, .33), tarnish=(.12, .07, .04), rough=.45, metal=.7)
    m = Model("jerrycan", tex=1024, seed=65)
    P = "jerry_paint"
    W, H, D = .17, .46, .085
    m.box((0, H / 2 + .012, 0), (W * 2 - .004, H, D * 2 - .012), P, chamfer=.032)

    def ridge(dist, width):
        return max(0.0, 1 - (dist / width) ** 2)
    for s in (-1, 1):
        def panel(u, v, s=s):
            x = (u - .5) * 2 * (W - .018)
            y = .03 + v * (H - .03)
            a = (x / .125 - (y - .247) / .185) / 2
            b = (x / .125 + (y - .247) / .185) / 2
            # Two diagonal pressings and a rectangular rim, as raised beads in the sheet.
            x_lines = min(abs(a) * .16, abs(b) * .16)
            inside = abs(x) < .135 and abs(y - .247) < .195
            rim = min(abs(abs(x) - .135), abs(abs(y - .247) - .195))
            h = .007 * max(ridge(x_lines, .018) if inside else 0.0, ridge(rim, .012))
            bulge = .004 * (1 - (x / W) ** 2) * (1 - ((y - .24) / .24) ** 2)
            # The back took a knock low on one corner: a dent pushed into the sheet.
            dent = -.009 * math.exp(-((x + .08) / .045) ** 2 - ((y - .13) / .06) ** 2) if s < 0 else 0.0
            return np.array((x, y, s * (D - .003 + h + bulge + dent)))
        m.surface(P, panel, 30, 38, (.7, .9), flip=s < 0)
    # The weld runs right around the can between the two halves.
    corners = [(-W, .03), (-W + .02, .012), (W - .02, .012), (W, .03), (W, H - .01), (W - .03, H + .012), (-W + .03, H + .012), (-W, H - .01), (-W, .03)]
    m.tube([(x, y, 0) for x, y in corners], .0055, P, 6)
    # Three parallel handles welded on across the top.
    for x in (-.115, -.055, .005):
        pts = [(x, H + .004, -.05), (x, H + .05, -.045), (x, H + .056, 0), (x, H + .05, .045), (x, H + .004, .05)]
        m.tube(pts, .0065, P, 7)
    # Short collar, a flat cap on a hinge, and the cam lever that locks it; the safety pin on its chain.
    cx = .1
    m.lathe([(.034, 0), (.034, .5), (.038, .55), (.038, 1)], (cx, H + .008, 0), (cx, H + .036, 0), P, 18)
    m.lathe([(0, 1), (.03, .97), (.04, .9), (.042, .2), (.04, 0)], (cx, H + .036, 0), (cx, H + .052, 0), P, 18)
    m.cyl((cx + .036, H + .05, -.03), (cx + .036, H + .05, .03), .006, "jerry_steel", 8)
    m.tube([(cx - .036, H + .044, 0), (cx - .05, H + .062, 0), (cx - .005, H + .07, 0), (cx + .03, H + .06, 0)], .0055, "jerry_steel", 6)
    m.tube([(cx - .05, H + .06, .005), (cx - .07, H + .03, .02), (cx - .075, H + .006, .03)], .0018, "jerry_steel", 4)
    m.collide_box(0, 0, W + .01, D + .01, 0, H + .1, tag="jerry can")
    return m


def jerrycan_built():
    import baked_hq
    return baked_hq.build(jerrycan(), [((.75, .75, .95), (0, .25, 0), 40), ((-.85, .6, -.7), (0, .25, 0), 40), ((.1, .45, .55), (0, .25, .05), 45)])


def fuse():
    """A mine-grade knife-blade cartridge fuse, 24 cm over its blades and 38 mm through (a 600 V time-delay class, as in a mine's
    switchgear): a vulcanised-fibre barrel under a printed paper label (art_props.py fuse), brass ferrules crimped and riveted on,
    a drilled blade at each end. Lying on its side, so it rests where it is put. Baked crisp (baked_hq.py)."""
    import baked_hq
    baked_hq.printed("label_fuse_wrap", "label_fuse.png", rough=.75, size=(.118, .082))
    baked_hq.define("fibre", kind="board", colour=(.3, .12, .06), rough=.55)
    baked_hq.define("fuse_brass", kind="metal", colour=(.74, .56, .28), tarnish=(.24, .15, .06), rough=.35, metal=.6)
    m = Model("fuse", tex=1024, seed=66)
    L, Y = .085, .0205                 # half the barrel's length; its axis's height, lying down
    m.lathe([(0, 0), (.019, .0), (.019, .1), (.0175, .13), (.0175, .87), (.019, .9), (.019, 1), (0, 1)], (0, Y, -L), (0, Y, L), "fibre", 24)

    def label(u, v):
        th = 2.7 - v * 4.6
        return np.array((math.cos(th) * .0179, Y + math.sin(th) * .0179, (u - .5) * .118))
    m.surface("label_fuse_wrap", label, 1, 16, (.118, .082), metres_per_uv=1, density=2.5)
    for s in (-1, 1):
        m.lathe([(.0195, 0), (.0205, .08), (.0205, .85), (.0212, .9), (.0212, .96), (.0195, 1)], (0, Y, s * (L - .02)), (0, Y, s * L), "fuse_brass", 24)
        m.lathe([(.0195, 0), (.012, .4), (.006, 1)], (0, Y, s * L), (0, Y, s * (L + .004)), "fuse_brass", 16)
        for a in (.4, 2.5, 4.6):
            m.bolt((math.cos(a) * .0205, Y + math.sin(a) * .0205, s * (L - .01)), (math.cos(a), math.sin(a), 0), .0025, "fuse_brass")
        m.beam((0, Y, s * (L + .002)), (0, Y, s * (L + .034)), .024, .0035, "fuse_brass", up=(0, 1, 0), chamfer=.0008)
        m.cyl((0, Y - .0021, s * (L + .022)), (0, Y + .0021, s * (L + .022)), .0058, "void", 14)
    m.radius = .2
    return m


def fuse_built():
    import baked_hq
    return baked_hq.build(fuse(), [((.2, .16, .22), (0, .02, 0), 50), ((-.18, .12, -.1), (0, .02, 0), 50), ((.02, .3, .04), (0, .02, 0), 50)])


# Wood, paint and fittings for the stores crate and the cabin's trunk, registered beside tiled.py's recipes at build time.
STORES = dict(
    crate_board=dict(lib="timber", tint=(1.36, 1.22, 1.02), moss=.2, grime=.65, vary=.24, normal=1.0),
    crate_batten=dict(lib="timber", tint=(1.24, 1.1, .92), moss=.25, grime=.7, vary=.16, normal=1.0),
    trunk_tin=dict(lib="paint", tint=(1.0, .62, .4), grey=1.0, metal=.2, moss=0, grime=.6, vary=.06, normal=1.0),
    trunk_brass=dict(lib="sheet", tint=(1.5, 1.08, .52), grey=.7, metal=.45, rough=.7, moss=0, grime=.5, vary=.08, normal=.8),
    trunk_leather=dict(lib="canvas", tint=(1.25, .66, .36), rough=.75, moss=0, grime=.5, vary=.1, normal=.8),
    paper=dict(lib="mortar", tint=(1.5, 1.45, 1.28), moss=0, grime=.5, vary=.1, normal=.4),
)


def crate():
    """A nailed softwood stores crate, 72 x 62 x 69 cm (the kind spares come in by boat): rough boards with gaps between them on
    a frame of battens and a diagonal brace on each side, rope handles at the ends, a lid of boards on two cleats, a paper
    consignment label stapled on, nail heads wherever a board meets a batten."""
    import tiled
    tiled.TILED.update(STORES)
    poster_material("label_crate", os.path.join(ART, "label_crate.png"))
    m = Model("crate", tex=1024, seed=67, tiled=True)
    X, Z, Y0, TOP = .36, .31, .07, .69
    rng = m.rng
    B, BT = "crate_board", "crate_batten"
    # Skids under it, the floor on them.
    for z in (-Z + .06, Z - .06):
        m.beam((-X - .01, .035, z), (X + .01, .035, z), .07, .07, BT, chamfer=.006)
    for x in np.linspace(-X + .06, X - .06, 5):
        m.plank((x, Y0 + .01, -Z + .005), (x, Y0 + .01, Z - .005), .125, .02, B, up=(0, 1, 0), warp=.002, segs=1)
    # Side boards: three to a face, gaps between them; battens round each face's edges and a brace across.
    rows = [(Y0 + .02, Y0 + .215), (Y0 + .221, Y0 + .415), (Y0 + .421, TOP - .03)]
    for s in (-1, 1):
        for y0, y1 in rows:
            yc, h = (y0 + y1) / 2 + rng.uniform(-.003, .003), y1 - y0 - .004
            m.plank((-X - .011, yc, s * (Z + .011)), (X + .011, yc, s * (Z + .011)), h, .02, B, up=(0, 1, 0), warp=.002, segs=2)
            m.plank((s * (X + .011), yc, -Z), (s * (X + .011), yc, Z), h, .02, B, up=(0, 1, 0), warp=.002, segs=2)
    for s in (-1, 1):
        zf = s * (Z + .036)
        for x in (-X + .02, X - .02):
            m.beam((x, Y0 + .02, zf), (x, TOP - .03, zf), .07, .03, BT, up=(0, 0, s), chamfer=.004)
        for y in (Y0 + .045, TOP - .055):
            m.beam((-X + .055, y, zf), (X - .055, y, zf), .07, .03, BT, up=(0, 0, s), chamfer=.004)
        m.beam((-X + .06, Y0 + .075, zf), (X - .06, TOP - .085, zf), .07, .03, BT, up=(0, 0, s), chamfer=.004)
        xf = s * (X + .036)
        for z in (-Z + .045, Z - .045):
            m.beam((xf, Y0 + .02, z), (xf, TOP - .03, z), .07, .03, BT, up=(s, 0, 0), chamfer=.004)
        for y in (Y0 + .045, TOP - .055):
            m.beam((xf, y, -Z + .08), (xf, y, Z - .08), .07, .03, BT, up=(s, 0, 0), chamfer=.004)
        # Rope handle through two holes in the end's top batten.
        rope = [(xf + s * .018, TOP - .055, -.11), (xf + s * .05, TOP - .1, -.08), (xf + s * .055, TOP - .13, 0), (xf + s * .05, TOP - .1, .08), (xf + s * .018, TOP - .055, .11)]
        m.tube(rope, .009, "canvas", 7)
        for z in (-.11, .11):
            m.lathe([(.016, 0), (.019, .5), (.016, 1)], (xf + s * .012, TOP - .055, z), (xf + s * .024, TOP - .055, z), "canvas", 8)
    # Nails: two through every board into each batten it crosses.
    for s in (-1, 1):
        for y0, y1 in rows:
            for x in (-X + .02, X - .02):
                for dy in (.04, (y1 - y0) - .04):
                    m.nail((x + rng.uniform(-.008, .008), y0 + dy, s * (Z + .052)), (0, 0, s), .0045, "steel_bare")
            for z in (-Z + .045, Z - .045):
                for dy in (.04, (y1 - y0) - .04):
                    m.nail((s * (X + .052), y0 + dy, z + rng.uniform(-.008, .008)), (s, 0, 0), .0045, "steel_bare")
    # The lid: five boards on two cleats underneath, its nails in rows over the cleats.
    for x_ in (-.2, .2):
        m.beam((x_, TOP - .015, -Z + .02), (x_, TOP - .015, Z - .02), .05, .03, BT, up=(0, 1, 0), chamfer=.004)
    for i in range(5):
        z_ = -Z - .012 + (i + .5) * (2 * Z + .024) / 5
        m.plank((-X - .035, TOP + .012, z_ + rng.uniform(-.003, .003)), (X + .035, TOP + .012, z_ + rng.uniform(-.003, .003)), (2 * Z + .024) / 5 - .006, .022, B, up=(0, 1, 0), warp=.003, segs=2)
        for x_ in (-.2, .2):
            m.nail((x_ + rng.uniform(-.006, .006), TOP + .023, z_ + .03), (0, 1, 0), .0045, "steel_bare")
            m.nail((x_ + rng.uniform(-.006, .006), TOP + .023, z_ - .03), (0, 1, 0), .0045, "steel_bare")
    # The consignment label, stapled to the middle board of the front.
    m.poster("label_crate", (-.18, .45, Z + .0222), (1, 0, 0), (0, 1, 0), .2, .13, density=2)
    for x, y in ((-.272, .508), (-.088, .508), (-.272, .392), (-.088, .392)):
        m.nail((x, y, Z + .0225), (0, 0, 1), .003, "steel_bare")
    m.collide_box(0, 0, X + .06, Z + .06, 0, TOP + .03, tag="crate")
    m.radius = .6
    return m


def chest():
    """The cabin's trunk: a flat-top steamer trunk of the 1890s to 1920s, 84 x 48 x 56 cm (after the canvas-and-oak and
    tin-covered trunks sold as antiques): a pine box covered in japanned tin, banded with oak slats clinched with brass nails,
    brass corner caps and edge clamps, a lock plate and two draw-bolt latches at the lid's seam, strap hinges behind, leather
    handles on the ends, oak runners underneath. The lid is shut; what is banked in it is not drawn."""
    import tiled
    tiled.TILED.update(STORES)
    poster_material("label_trunk", os.path.join(ART, "label_trunk.png"))
    m = Model("chest", tex=1024, seed=71, tiled=True)
    X, Z, H, SEAM = .42, .24, .56, .43
    T, OAK, BR = "trunk_tin", "wood_clean", "trunk_brass"
    # Runners, the body and the lid (a hair's gap at the seam, the dark of the inside showing through it).
    for x in (-X + .07, X - .07):
        m.beam((x, .012, -Z + .01), (x, .012, Z - .01), .05, .024, "wood_dark", up=(0, 1, 0), chamfer=.004)
    m.box((0, .024 + (SEAM - .024) / 2, 0), (2 * X, SEAM - .024, 2 * Z), T, chamfer=.012)
    m.box((0, SEAM + (H - SEAM) / 2 + .003, 0), (2 * X, H - SEAM - .006, 2 * Z), T, chamfer=.014)
    m.box((0, SEAM + .002, 0), (2 * X - .01, .012, 2 * Z - .01), "void", chamfer=.002)
    # Oak bands round the body and the lid, and slats over the lid front to back.
    def band(y, h):
        for s in (-1, 1):
            m.beam((-X + .03, y, s * (Z + .007)), (X - .03, y, s * (Z + .007)), h, .014, OAK, up=(0, 1, 0), chamfer=.004)
            m.beam((s * (X + .007), y, -Z + .03), (s * (X + .007), y, Z - .03), h, .014, OAK, up=(0, 1, 0), chamfer=.004)
    band(.09, .045)
    band(.3, .045)
    band(SEAM + .07, .04)
    for x in (-.27, -.09, .09, .27):
        m.beam((x, H + .007, -Z + .03), (x, H + .007, Z - .03), .05, .014, OAK, up=(0, 1, 0), chamfer=.004)
        for z in (-Z + .06, 0, Z - .06):
            m.nail((x, H + .0145, z), (0, 1, 0), .004, BR)
    for x in (-X + .1, -.2, 0, .2, X - .1):
        for y in (.09, .3, SEAM + .07):
            for s in (-1, 1):
                m.nail((x, y, s * (Z + .0145)), (0, 0, s), .004, BR)
    # Brass corner caps on all eight corners and clamps up the four upright edges.
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y in (.04, H - .035):
                m.box((sx * (X - .022), y, sz * (Z - .022)), (.056, .07, .056), BR, chamfer=.012)
            for y0, y1 in ((.075, SEAM - .01), (SEAM + .014, H - .07)):
                m.beam((sx * (X + .002), y0, sz * (Z - .012)), (sx * (X + .002), y1, sz * (Z - .012)), .03, .004, BR, up=(sx, 0, 0), chamfer=.001)
                m.beam((sx * (X - .012), y0, sz * (Z + .002)), (sx * (X - .012), y1, sz * (Z + .002)), .03, .004, BR, up=(0, 0, sz), chamfer=.001)
    # Lock plate and its hasp at the middle of the seam; two draw-bolt latches either side.
    m.box((0, SEAM - .03, Z + .0038), (.075, .085, .008), BR, chamfer=.003)
    m.box((0, SEAM + .035, Z + .0038), (.05, .06, .008), BR, chamfer=.003)
    m.cyl((0, SEAM - .045, Z + .0072), (0, SEAM - .045, Z + .0092), .007, "void", 10)
    for x in (-.25, .25):
        m.box((x, SEAM - .025, Z + .0028), (.04, .05, .006), BR, chamfer=.002)
        m.box((x, SEAM + .028, Z + .0028), (.03, .03, .006), BR, chamfer=.002)
        m.tube([(x - .012, SEAM - .01, Z + .0055), (x, SEAM + .02, Z + .012), (x + .012, SEAM - .01, Z + .0055)], .003, BR, 5)
    # Strap hinges behind, over the lid's back edge.
    for x in (-.24, .24):
        m.box((x, SEAM - .05, -Z - .0024), (.035, .1, .005), BR, chamfer=.0015)
        m.beam((x, SEAM + .004, -Z - .0024), (x, H + .002, -Z - .0024), .035, .005, BR, up=(0, 0, -1), chamfer=.0015)
        m.beam((x, H + .0024, -Z - .004), (x, H + .0024, -Z + .1), .035, .005, BR, up=(0, 1, 0), chamfer=.0015)
        m.cyl((x - .02, SEAM + .002, -Z - .009), (x + .02, SEAM + .002, -Z - .009), .005, BR, 8)
    # Leather handles hung in iron loops on the ends.
    for s in (-1, 1):
        xe = s * (X + .016)
        for z in (-.1, .1):
            m.box((xe, .33, z), (.008, .04, .03), "iron_black", chamfer=.002)
        m.tube([(xe + s * .006, .34, -.1), (xe + s * .014, .31, -.07), (xe + s * .016, .3, 0), (xe + s * .014, .31, .07), (xe + s * .006, .34, .1)], .008, "trunk_leather", 6)
    # An old shipping label pasted on the lid's front, half gone.
    m.poster("label_trunk", (-.125, SEAM + .026, Z + .0006), (1, 0, 0), (0, 1, 0), .1, .036, density=2)
    m.collide_box(0, 0, X + .03, Z + .03, 0, H + .02, tag="chest")
    m.hook("lid", (0, H + .02, 0))
    m.radius = .6
    return m


def drum():
    """A 200-litre steel drum (58.5 cm through, 88 cm tall: two rolling hoops, a chime top and bottom, two bungs in the lid), struck
    more than once and left standing a long time: dents, the side seam's weld, oxide-red enamel chipped to steel at every edge,
    rust grown out of the hoops and the chime and run down from them, DIESEL stencilled on (art_props.py drum). Baked crisp."""
    import baked_hq
    baked_hq.define("drum_paint", kind="enamel", colour=(.2, .04, .025), chip=.7, rust=1.0, dust=.4, rough=.55, streak=.55,
                    stencil=dict(image="stencil_drum_mask.png", u="X", u0=-.24, u1=.24, v="Z", v0=.38, v1=.6, facing="Y", sign=-1.0, colour=(.62, .58, .5)))
    baked_hq.define("drum_steel", kind="metal", colour=(.34, .33, .31), tarnish=(.13, .07, .035), rough=.5, metal=.6)
    m = Model("drum", tex=2048, seed=68)
    P = "drum_paint"
    R, H = .29, .89
    dents = ((1.1, .28, .05, .24, .1), (3.9, .62, .035, .18, .08), (5.4, .86, .02, .14, .05), (4.6, .15, .02, .3, .06))
    prof = [(R - .03, .0), (R - .004, .02), (R, .03), (R, .325), (R + .012, .335), (R + .012, .345), (R, .355), (R, .645), (R + .012, .655), (R + .012, .665), (R, .675), (R, .97), (R + .008, .98), (R + .006, 1.0)]

    def body(u, v):
        k = v * (len(prof) - 1)
        i = min(int(k), len(prof) - 2)
        a, b = prof[i], prof[i + 1]
        r, t = a[0] + (b[0] - a[0]) * (k - i), a[1] + (b[1] - a[1]) * (k - i)
        th = u * 2 * math.pi
        push = sum(depth * math.exp(-(math.atan2(math.sin(th - c), math.cos(th - c)) / wa) ** 2 - ((t - tc) / wt) ** 2) for c, tc, depth, wa, wt in dents)
        return np.array((math.cos(th) * (r - push), t * H, math.sin(th) * (r - push)))
    m.surface(P, body, 48, 40, (3.6, 1.8), flip=True)
    m.beam((math.cos(2.4) * (R + .001), .03, math.sin(2.4) * (R + .001)), (math.cos(2.4) * (R + .001), H - .03, math.sin(2.4) * (R + .001)), .01, .005, P, up=(math.cos(2.4), 0, math.sin(2.4)), chamfer=.002)
    # The lid, a little below the chime, and its two bungs; the bottom shut likewise.
    for y, rr in ((H - .014, R + .001), (.014, R - .009)):
        ring = [(0, y, 0)] + [(math.cos(a) * rr, y, math.sin(a) * rr) for a in np.arange(40) * 2 * math.pi / 40]
        tris = [(0, 1 + (i + 1) % 40, 1 + i) if y > .5 else (0, 1 + i, 1 + (i + 1) % 40) for i in range(40)]
        m.add(P, ring, [(0, 1 if y > .5 else -1, 0)] * 41, [(p[0], p[2]) for p in ring], tris, metres_per_uv=1)
    for x, z, r in ((.14, .06, .032), (-.15, -.05, .02)):
        m.lathe([(r * 1.25, 0), (r * 1.25, .7), (r, .75), (r, 1), (0, 1)], (x, H - .015, z), (x, H + .004, z), "drum_steel", 12)
        m.lathe([(0, 0), (r * .55, 0), (r * .55, 1), (0, 1)], (x, H + .0038, z), (x, H + .0046, z), "void", 8)
    m.collide_post(0, 0, 0, 0, .3, 0, .9, "drum")
    m.radius = .6
    return m


def drum_built():
    import baked_hq
    return baked_hq.build(drum(), [((1.3, 1.5, 1.6), (0, .45, 0), 40), ((-1.6, 1.2, -1.0), (0, .45, 0), 40)])


def tire():
    """A dumped light-truck tyre (7.50 R16, about 80 cm across) lying flat: a lug tread in staggered blocks, a shouldered
    sidewall with its moulded lettering (art_props.py tyre, raised a shade lighter than the rubber), sun-greyed and dusty where it
    faces up, soil in every groove. Baked crisp (baked_hq.py)."""
    import baked_hq
    baked_hq.define("tyre_rubber", kind="enamel", colour=(.03, .03, .028), chip=0.0, rust=0.0, dust=.75, rough=.88,
                    stencil=dict(image="stencil_tyre.png", u="X", u0=-.4, u1=.4, v="Y", v0=-.4, v1=.4, facing="Z", sign=1.0, colour=(.07, .068, .064), last=True))
    m = Model("tire", tex=2048, seed=69)
    rows = [(.075, .215), (.083, .235), (.1, .262), (.112, .3), (.116, .312), (.112, .324), (.118, .342), (.112, .362), (.096, .375), (.075, .379), (.05, .38), (.025, .38), (.0, .38)]
    sections = [(-w, r) for w, r in rows] + [(w, r) for w, r in reversed(rows[:-1])]
    n = len(sections) - 1
    LUGS = 22

    def fn(u, v):
        j = int(round(v * n))
        wx, r = sections[j]
        th = u * 2 * math.pi
        # A slow oval: tyres left flat take a set.
        r *= 1 + .025 * math.cos(2 * th + 1)
        return np.array((math.cos(th) * r, .125 + wx, math.sin(th) * r))
    m.surface("tyre_rubber", fn, 72, n, (9, 1.6))
    # Lug blocks with hard edges, two staggered rows either side of the centre groove.
    for k in range(LUGS):
        for row, (yc, off) in enumerate(((.125 + .046, 0.0), (.125 - .046, .5))):
            th = (k + off) / LUGS * 2 * math.pi
            r = .38 * (1 + .025 * math.cos(2 * th + 1)) + .0075
            m.box((math.cos(th) * r, yc, math.sin(th) * r), (.058, .068, .018), "tyre_rubber", yaw=-(th + math.pi / 2), chamfer=.004)
    m.radius = .6
    return m


def tire_built():
    import baked_hq
    return baked_hq.build(tire(), [((1.1, 1.3, 1.3), (0, .1, 0), 40), ((.3, 1.2, .2), (0, .1, 0), 40)])


SHOT = None
ASSETS = {
    "noticeboard": (noticeboard, None), "roadsign": (roadsign, None), "pole": (pole, None),
    "deerstand": (deerstand, None), "jerrycan": (jerrycan_built, None), "fuse": (fuse_built, None),
    "crate": (crate, None), "chest": (chest, None), "drum": (drum_built, None), "tire": (tire_built, None),
}
