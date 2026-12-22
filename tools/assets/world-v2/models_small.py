"""Small props, signs and everyday clutter: the pieces that make a place look used."""
import math
import os

import numpy as np

from kit import Model, poster_material, norm, ROOT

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
    m = Model("roadsign", tex=512, seed=62, tiled=True)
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
    """A hunters' high seat: four peeled poles leaning in, ringed and braced with squared timber, a boarded box on a plank floor
    under a tin roof, and a ladder of nailed rungs. Built tiled: the library's scans, every board its own piece, every nail where
    two pieces meet."""
    import parts_hq as hq
    import parts_small as ps
    m = Model("deerstand", tex=512, seed=64, tiled=True)
    rng = m.rng
    FL = 3.1
    # No two boards weathered alike: some silvered grey, some still brown, each a shade of its own (up to 15 % either way).
    tint, shades = ps.Tint(m), np.random.default_rng(640)

    def timber(a, b, w, h, mat="wood", **k):
        v, kind = shades.uniform(.72, .98), shades.random()
        colour = (v * .9, v * .97, min(1.0, v * 1.12)) if kind < .35 else (min(1.0, v * 1.03), v * .98, v * .9) if kind < .7 else (v, v, v)
        mat = {"wood": "stand_board", "wood_dark": "stand_beam"}.get(mat, mat)
        if mat == "stand_new":
            colour = (1.0, 1.0, 1.0)
        with tint(colour):
            ps.timber(m, a, b, w, h, mat, ends="stand_end", **k)

    def leg(sx, sz, y):
        t = (y + .1) / (FL + 1.85)
        return np.array((sx * (1.05 - .37 * t), y, sz * (1.05 - .37 * t)))
    nails, normals = [], []

    def nail(p, n, k=1, spread=(0, .018, 0)):
        for i in range(k):
            off = np.asarray(spread, float) * (i - (k - 1) / 2) * 2
            nails.append(np.asarray(p, float) + off)
            normals.append(n)
    for sx in (-1, 1):
        for sz in (-1, 1):
            hq.round_log(m, leg(sx, sz, -.1), leg(sx, sz, FL + 1.75), .064, "logwood", cap="end_old", sides=14, seg=.4, taper=.22, sweep=.014, wobble=.045, bevel=.01)
            m.collide_post(sx * 1.0, sz * 1.0, sx * .7, sz * .7, .08, 0, FL, "stand leg")
    # Two rings of braces nailed to the faces of the poles.
    for y, lift in ((1.0, 0.0), (2.0, .06)):
        for s in (-1, 1):
            a, b = leg(-1, s, y), leg(1, s, y)
            z = np.array((0, 0, s * .072))
            timber(a + z - (.1, 0, 0), b + z + (.1, 0, 0), .032, .085, "wood_dark", chamfer=.005, segs=2, warp=.004)
            for p in (a, b):
                nail(p + z + (0, 0, s * .017), (0, 0, s), 2, (0, .02, 0))
            a, b = leg(s, -1, y + .09), leg(s, 1, y + .09)
            x = np.array((s * .072, 0, 0))
            timber(a + x - (0, 0, .1), b + x + (0, 0, .1), .032, .085, "wood_dark", chamfer=.005, segs=2, warp=.004)
            for p in (a, b):
                nail(p + x + (s * .017, 0, 0), (s, 0, 0), 2, (0, .02, 0))
    # Cross bracing on the back and both sides, the two flats lying one over the other and nailed through where they meet.
    faces = [((-1, -1), (1, -1), np.array((0, 0, -1.0))), ((-1, -1), (-1, 1), np.array((-1.0, 0, 0))), ((1, -1), (1, 1), np.array((1.0, 0, 0)))]
    for (ax, az), (bx, bz), out in faces:
        for k, (p, q) in enumerate(((leg(ax, az, .2), leg(bx, bz, FL - .16)), (leg(bx, bz, .2), leg(ax, az, FL - .16)))):
            off = out * (.106 + .022 * k)
            timber(p + off, q + off, .022, .075, "wood", up=np.cross(out, q - p), chamfer=.004, segs=3, warp=.006)
            for e in (p, q):
                nail(e + off + out * .012, tuple(out), 2, tuple(norm(np.cross(out, q - p)) * .018))
        # Where the two flats cross: the legs lean in, so that is above half height.
        low, high = .2, FL - .16
        w0, w1 = abs(leg(1, 1, low)[0]), abs(leg(1, 1, high)[0])
        cross = low + (high - low) * w0 / (w0 + w1)
        mid = (leg(ax, az, cross) + leg(bx, bz, cross)) / 2 + out * .1392
        nail(mid, tuple(out))
    # The floor: joists between the legs, boards across with daylight between them.
    for s in (-1, 1):
        a, b = leg(-1, s, FL - .09), leg(1, s, FL - .09)
        timber((-.83, FL - .075, s * .66), (.83, FL - .075, s * .66), .06, .11, "wood_dark", chamfer=.008, segs=2)
        for p in (a, b):
            m.bolt((p[0], FL - .075, s * .7), (0, 0, s), .012, "iron_old")
    x = -.775
    while x < .77:
        w = rng.uniform(.14, .158)
        timber((x + w / 2, FL + .0, -.82 - rng.uniform(0, .025)), (x + w / 2, FL + .0, .82 + rng.uniform(0, .025)), w, .034, "wood", chamfer=.005, segs=3, warp=.004)
        for s in (-1, 1):
            nail((x + w / 2, FL + .018, s * .66), (0, 1, 0), 2, (w * .25, 0, 0))
        x += w + rng.uniform(.006, .016)
    for s in (-1, 1):
        timber((s * .805, FL - .05, -.82), (s * .805, FL - .05, .82), .045, .11, "wood_dark", chamfer=.008)
    # The box: corner posts and boards nailed to them, none quite alike.
    for sx in (-.8, .8):
        for sz in (-.8, .8):
            timber((sx * .94, FL - .02, sz * .94), (sx * .86, FL + 1.7, sz * .86), .06, .06, "wood_dark", up=(0, 0, 1), chamfer=.007)
    widths = [rng.uniform(.15, .175) for _ in range(5)]
    for i in range(5):
        y_ = FL + .13 + i * .17
        lean = 1 - (y_ - FL) * .045
        walls = [((-.84, y_, -.79), (.84, y_, -.79), (0, 0, -1)), ((-.84, y_, .79), (-.3, y_, .79), (0, 0, 1)), ((.3, y_, .79), (.84, y_, .79), (0, 0, 1)),
                 ((-.79, y_, -.84), (-.79, y_, .84), (-1, 0, 0)), ((.79, y_, -.84), (.79, y_, .84), (1, 0, 0))]
        for w_, (a, b, out) in enumerate(walls):
            a, b, out = np.asarray(a, float), np.asarray(b, float), np.asarray(out, float)
            if i == 2 and w_ == 4:      # the board somebody replaced: pale, a touch narrow, nailed on a little askew and proud
                a, b = a * (lean, 1, lean) + out * .004, b * (lean, 1, lean) + out * .004
                timber(a + (0, -.008, .015), b + (0, .012, -.01), .022, widths[i] - .022, "stand_new", chamfer=.0025, segs=3, warp=.002)
                d = norm(b - a)
                for k, e in enumerate((a + d * .06, b - d * .07)):
                    for dy in (-.035, .038):
                        m.nail(e + out * .0116 + (0, dy - .008 + .02 * k, 0), tuple(out), .006, "steel_worn")
                continue
            a, b = a * (lean, 1, lean), b * (lean, 1, lean)
            tip = rng.uniform(-.008, .008)
            d = norm(b - a)
            timber(a - d * rng.uniform(0, .03) + (0, tip, 0), b + d * rng.uniform(0, .03) - (0, tip, 0), .022, widths[i] - rng.uniform(0, .012), "wood",
                      chamfer=.0035, segs=3, warp=.006)
            for e in (a + d * .05, b - d * .05):
                nail(e + out * .0115, tuple(out), 2, (0, .04, 0))
    # Roof on purlins, carried by the leg tops.
    for z in (-.7, .7):
        y = FL + 1.728 - z * .11
        timber((-.86, y, z), (.86, y, z), .055, .075, "wood_dark", chamfer=.008)
    for i in range(3):
        ps.roof_sheet(m, (-1.02 + i * .68, FL + 1.875 + (i % 2) * .017, -1.05), (1, 0, 0), (0, -.23, 2.1), .73, 2.11, droop=.0, curl=.05 if i == 2 else 0.0, rows=5)
    heads_on_roof = [(-1.02 + i * .68 + dx, FL + 1.875 - .23 * (z + 1.05) / 2.1 + .02 + (i % 2) * .017, z) for i in range(3) for dx in (.114, .342, .57) for z in (-.7, .7)]
    ps.heads(m, "iron_old", heads_on_roof, [(0, 1, .1)] * len(heads_on_roof), r=.009, height=.6)
    # Ladder: two squared rails, the rungs nailed across their faces; the rails carry on above the deck as handholds.
    for s in (-.2, .2):
        timber((s, -.08, 1.45), (s, FL + .95, .54), .05, .072, "wood", up=(0, .25, 1), chamfer=.009, segs=4, warp=.008)
    slope = (.54 - 1.45) / (FL + 1.03)
    front = norm((0, .91, FL + 1.03))
    front = np.array((0, abs(front[1]), abs(front[2])))
    for i in range(10):
        t = (i + .6) / 10.4
        y = t * (FL + .3) + rng.uniform(-.008, .008)
        z = 1.45 + slope * (y + .08)
        c = np.array((0, y, z)) + front * .05
        tip = rng.uniform(-.006, .006)
        timber(c + (-.27 - rng.uniform(0, .02), tip, 0), c + (.27 + rng.uniform(0, .02), -tip, 0), .032, .052, "wood_dark" if i % 4 == 1 else "wood",
                  up=tuple(np.cross((1, 0, 0), front)), chamfer=.006)
        for s in (-.2, .2):
            nail(c + (s, -tip * s / .27, 0) + front * .018, tuple(front), 2, (.012, 0, 0))
    y_l, z_l = FL + .02, 1.45 + (.54 - 1.45) * (FL + .1) / (FL + 1.03)
    for s in (-.2, .2):
        m.lash((s, y_l - .02, z_l - .005), (0, 1, 0), .047, turns=5, width=.012, mat="rope")
    timber((-.34, y_l - .02, z_l - .05), (.34, y_l - .02, z_l - .05), .05, .05, "wood_dark")
    ps.heads(m, "iron_old", nails, normals, r=.0065, height=.45)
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
    import parts_hq as hq
    import parts_small as ps
    baked_hq.define("jerry_paint", kind="enamel", colour=(.085, .1, .045), chip=.75, rust=.7, dust=.5, rough=.55,
                    stencil=dict(image="stencil_jerry.png", u="X", u0=-.13, u1=.13, v="Z", v0=.17, v1=.32, facing="Y", sign=-1.0, colour=(.6, .57, .48)))
    baked_hq.define("jerry_steel", kind="metal", colour=(.36, .35, .33), tarnish=(.12, .07, .04), rough=.45, metal=.7)
    m = Model("jerrycan", tex=2048, seed=65)        # carried in the hand: about 2000 texels a metre
    P = "jerry_paint"
    W, H, D = .17, .46, .085
    # The can's edge and the rim round each pressing. Nothing is modelled behind the pressings (they cover it, and it would
    # take texels from what is seen), and each strip is cut in four so the pieces pack.
    def rounded(hx, y0, y1, r, z):
        sides = []
        corners = [((hx - r, y0 + r), -90), ((hx - r, y1 - r), 0), ((-hx + r, y1 - r), 90), ((-hx + r, y0 + r), 180)]
        for k in range(4):
            (cx_, cy_), a0 = corners[k]
            (nx_, ny_), _ = corners[(k + 1) % 4]
            arc = [np.array((cx_ + r * math.cos(math.radians(a0 + 90 * t)), cy_ + r * math.sin(math.radians(a0 + 90 * t)), z)) for t in np.linspace(0, 1, 7)]
            end = np.array((nx_ + r * math.cos(math.radians(a0 + 90)), ny_ + r * math.sin(math.radians(a0 + 90)), z))
            sides.append(arc + [arc[-1] + (end - arc[-1]) * t for t in np.linspace(0, 1, 6)[1:]])
        return sides

    def strip(a, b, facing):
        grid = np.array((a, b))
        n = hq._grid_normals(grid)
        flip = float((n * facing(grid)).sum()) < 0
        ps.grid_part(m, P, grid, flip=flip, normals=n)
    mid = np.array((0, H / 2 + .012, 0))
    x0, y0, y1, z0 = W - .002, .012, H + .012, D - .006
    out_ = lambda g: g - mid - (g - mid) * np.array((0, 0, 1))
    rings = [rounded(x0 - .006, y0 + .006, y1 - .006, .03, -z0), rounded(x0, y0, y1, .032, -z0 + .006),
             rounded(x0, y0, y1, .032, z0 - .006), rounded(x0 - .006, y0 + .006, y1 - .006, .03, z0)]
    for a, b in zip(rings, rings[1:]):
        for side_a, side_b in zip(a, b):
            strip(side_a, side_b, out_)
    for s_ in (-1, 1):
        outer, inner = rings[3 if s_ > 0 else 0], rounded(W - .022, .034, H - .006, .032, s_ * z0)
        for side_a, side_b in zip(outer, inner):
            strip(side_a, side_b, lambda g, s_=s_: np.broadcast_to(np.array((0, 0, s_), float), g.shape))

    def ridge(dist, width):
        return max(0.0, 1 - (dist / width) ** 2)
    for s in (-1, 1):
        def panel(u, v, s=s):
            y = .03 + v * (H - .03)
            # The pressing's corners are rounded with the can's (the sheet stood out past them as little ears).
            near, corner = min(y - .03, H - y), .036
            inset = corner - math.sqrt(max(corner ** 2 - (corner - near) ** 2, 0.0)) if near < corner else 0.0
            x = (u - .5) * 2 * (W - .018 - inset)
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
    for run in (corners[0:4], corners[3:5], corners[4:8], corners[7:9]):     # by sides: one loop unwraps 1.6 m long and caps the atlas
        m.tube([(x, y, 0) for x, y in run], .0055, P, 6)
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
    m = Model("crate", tex=512, seed=67, tiled=True)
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
    m = Model("chest", tex=512, seed=71, tiled=True)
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
    more than once and left standing a long time: dents, the side seam's weld, oxide-red enamel gone to rust at the foot and the
    chimes where the water stands, DIESEL stencilled on. Built tiled."""
    import parts_small as ps
    m = Model("drum", tex=256, seed=68, tiled=True)
    dents = ((1.1, .28, .05, .24, .1), (3.9, .62, .035, .18, .08), (5.4, .86, .02, .14, .05), (4.6, .15, .02, .3, .06))
    ps.drum(m, (0, 0, 0), dents=dents, sides=56, facing=math.pi / 2)
    m.collide_post(0, 0, 0, 0, .3, 0, .9, "drum")
    m.radius = .6
    return m


def tire():
    """A dumped light-truck tyre (7.50 R16, about 80 cm across) lying flat: a lug tread in staggered blocks, shouldered
    sidewalls with their raised rings and moulded size, the beads either side of the hole, sun-greyed and dusty where it faces
    up, soil in every groove. Built tiled."""
    import parts_hq as hq
    import parts_small as ps
    m = Model("tire", tex=256, seed=69, tiled=True)
    # The section from the lower bead out to the crown and back to the upper bead: (height off the middle, radius).
    half = [(.064, .212), (.082, .216), (.087, .234), (.102, .255), (.101, .262), (.111, .288), (.117, .308), (.112, .316), (.119, .334), (.11, .358), (.094, .374),
            (.052, .38), (.044, .371), (.03, .372), (.008, .3805), (0, .374)]
    sections = [(-w, r) for w, r in half] + [(w, r) for w, r in reversed(half[:-1])]
    LUGS, around = 22, 80
    squash = lambda th: 1 + .025 * math.cos(2 * th + 1)         # a slow oval: tyres left flat take a set
    ths = np.linspace(0, 2 * math.pi, around + 1)
    grid = np.array([[(math.cos(t) * r * squash(t), .125 + w, math.sin(t) * r * squash(t)) for t in ths] for w, r in sections])
    normals = hq._grid_normals(grid, wrap_u=True)
    ring = np.stack((np.cos(ths) * .29, np.full(around + 1, .125), np.sin(ths) * .29), -1)
    flip = float(((grid - ring[None]) * normals).sum()) < 0
    split = len(half) + 4                                      # rubber below, sun-greyed above
    # Rolled out at one radius for every ring (each at its own, the rings slid past each other and the rubber smeared 8 to 1).
    def rolled(g):
        along = np.concatenate(([0.0], np.cumsum(np.linalg.norm(np.diff(g[:, 0], axis=0), axis=1))))
        return np.stack(np.broadcast_arrays(ths[None, :] * .3, along[:, None]), -1)
    for a, b, mat in ((0, split, "rubber_s"), (split - 1, len(sections), "rubber_dry")):
        ps.grid_part(m, mat, grid[a:b], flip=flip, normals=normals[a:b], wrap=True, uv=rolled(grid[a:b]))
    # The inside of the carcass, showing through the hole.
    inner = [(-.064, .212), (-.07, .25), (-.08, .33), (-.05, .355), (0, .36), (.05, .355), (.08, .33), (.07, .25), (.064, .212)]
    g2 = np.array([[(math.cos(t) * r * squash(t), .125 + w, math.sin(t) * r * squash(t)) for t in ths] for w, r in inner])
    n2 = hq._grid_normals(g2, wrap_u=True)
    ring2 = np.stack((np.cos(ths) * .29, np.full(around + 1, .125), np.sin(ths) * .29), -1)
    ps.grid_part(m, "rubber_s", g2, flip=float(((g2 - ring2[None]) * n2).sum()) > 0, normals=n2, wrap=True, density=.4, uv=rolled(g2))
    # Lug blocks: two staggered rows either side of the centre groove, each block sipes and a chamfer, stopping at the shoulder.
    for k in range(LUGS):
        for row, off in ((1, 0.0), (-1, .5)):
            t0 = (k + off) / LUGS * 2 * math.pi
            span = 2 * math.pi / LUGS * .7
            rows = [(.014, .3795), (.02, .3885), (.072, .3875), (.098, .3815), (.114, .354)]
            steps = 4
            top = np.zeros((len(rows), steps, 3))
            for i, (w, r) in enumerate(rows):
                for j in range(steps):
                    f = j / (steps - 1)
                    t = t0 + span * f + (w - .06) * .55 * row        # the blocks sweep back in a shallow chevron
                    rr = (r - (.0035 if j in (0, steps - 1) else 0)) * squash(t)
                    top[i, j] = (math.cos(t) * rr, .125 + row * w, math.sin(t) * rr)
            nt = hq._grid_normals(top)
            centre = np.array((0, .125, 0))
            ps.grid_part(m, "rubber_dry" if row > 0 else "rubber_s", top, flip=float(((top - centre) * nt).sum()) < 0, normals=nt)
            loop = [top[0, j] for j in range(steps)] + [top[i, -1] for i in range(1, len(rows))] + [top[-1, j] for j in range(steps - 2, -1, -1)] + [top[i, 0] for i in range(len(rows) - 2, -1, -1)]
            base = []
            for p in loop:
                radial = np.array((p[0], 0, p[2]))
                base.append(p - norm(radial) * .014)
            band = np.array((base, loop))
            nb = hq._grid_normals(band)
            mid = np.mean(loop, axis=0)
            ps.grid_part(m, "rubber_s", band, flip=float(((band[1] - mid) * nb[1]).sum()) < 0, normals=nb, density=.3)
    # The size moulded round the upper sidewall, twice.
    for face, text in ((math.pi / 2, "7.50 R16"), (-math.pi / 2, "DIAGONAL")):
        def at(x, y, face=face):
            r = .287 + y
            t = face + x / .287
            w = float(np.interp(r, [s for _, s in half[:10]], [s for s, _ in half[:10]]))
            rr = r * squash(t)
            return np.array((math.cos(t) * rr, .125 + w + .0022, math.sin(t) * rr)), np.array((0, 1.0, 0))
        ps.stencil(m, "rubber_letter", text, at, .028, weight=.16, density=.4, step=.014)
    m.radius = .6
    return m


SHOT = None
ASSETS = {
    "noticeboard": (noticeboard, None), "roadsign": (roadsign, None), "pole": (pole, None),
    "deerstand": (deerstand, None), "jerrycan": (jerrycan_built, None), "fuse": (fuse_built, None),
    "crate": (crate, None), "chest": (chest, None), "drum": (drum, None), "tire": (tire, None),
}
