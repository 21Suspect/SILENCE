"""The landing pad and its parts: the helicopter's way out (docs/game-design.md, "Four ways out").

helipad: a 12 m concrete slab in a clearing, its ring and H painted on top (art_pad.py), eight edge lights standing empty (the
bulbs are a part the player brings), a conduit joining them to a junction box with the switch, a windsock and a keep-out board.
Hooks: light0..light7 (where a fitted bulb sits; the game lights them), switch (the lever), cable_in (where the cable from the
pad's generator plugs in), sock (the windsock's top, for the game to stir it).
bulbs: a box of spare bulbs. cable_coil: a coil of rubber cable with its plug: both small parts, carried in the pack.
"""
import math
import os

import numpy as np

from kit import ROOT, Model, poster_material, norm

ART = os.path.join(ROOT, "assets/world-v2/art")

SLAB, TOP = 6.0, .18          # half the slab's side, and its top above the ground
LIGHT_R = 6.45                # edge lights stand just off the slab
LIGHTS = [(LIGHT_R * math.cos(a), LIGHT_R * math.sin(a)) for a in np.arange(8) * math.pi / 4]
LIGHTS = [(x / max(abs(x), abs(z)) * LIGHT_R if max(abs(x), abs(z)) else x, z / max(abs(x), abs(z)) * LIGHT_R) for x, z in LIGHTS]
BOX = np.array((7.3, 0, 1.6))  # the switch box's post, on the east side
SOCKET_Y = .392               # where a fitted lamp's cap meets its socket (hooks light0..7)

# Library looks for the pad (registered beside tiled.py's recipes when it is built). Paint on concrete takes the concrete's own
# pores, so the markings are the concrete scan taken to grey and whitened; the fittings are aviation yellow enamel, the switch
# box grey enamel, both from the chipped 'paint' scan; the windsock is dyed cloth.
PAD_LOOKS = dict(
    # Linear about .1, a mid grey a shade warmer than the paint: brighter and bluer, the scan's pale efflorescence read as frost
    # in the noon sun and the paint lost its edge against it.
    pad_slab=dict(lib="slab", grey=.6, tint=(.6, .61, .64), moss=.35, grime=.9, vary=.1, normal=1.0),
    pad_paint=dict(lib="slab", grey=.85, tint=(3.2, 3.15, 3.0), rough=.85, moss=.04, grime=.5, vary=.05, normal=.9),
    lamp_yellow=dict(lib="paint", grey=1.0, tint=(4.6, 3.1, .45), metal=.1, moss=0, grime=.6, vary=.06, normal=1.0),
    box_grey=dict(lib="paint", grey=1.0, tint=(2.5, 2.7, 2.6), metal=.15, moss=.04, grime=.7, vary=.05, normal=1.0),
    white_mast=dict(lib="paint", grey=1.0, tint=(7.5, 7.4, 7.0), metal=.1, moss=.05, grime=.7, vary=.05, normal=.8),
    sign_white=dict(lib="paint", grey=1.0, tint=(7.0, 7.0, 6.6), moss=.1, grime=.7, vary=.05, normal=.8),
    canvas_orange=dict(lib="canvas", tint=(15.0, 2.9, .4), moss=0, grime=.45, vary=.08, normal=1.0),
    canvas_white=dict(lib="canvas", tint=(9.0, 8.8, 8.0), moss=0, grime=.55, vary=.08, normal=1.0),
    ceramic=dict(lib="mortar", grey=.8, tint=(2.4, 2.35, 2.2), rough=.5, moss=0, grime=.4, vary=.05, normal=.3),
    socket_blue=dict(lib="paint", grey=1.0, tint=(.5, 1.1, 3.6), metal=0, moss=0, grime=.5, vary=.05, normal=.6),
    red=dict(lib="paint", tint=(2.6, .32, .2), grey=1.0, metal=.1, moss=0, grime=.5, vary=.05, normal=.8),
)


def _fbm(seed):
    """Smooth value noise over the slab, 0..1 (bilinear random lattices, four octaves)."""
    rng = np.random.default_rng(seed)
    grids = [rng.random((40 * 2 ** k + 2, 40 * 2 ** k + 2)) for k in range(4)]

    def f(x, z, scale):
        total, amp, out = 0.0, 1.0, 0.0
        for k, g in enumerate(grids):
            s = scale * 2 ** k
            u, v = (x + 7.3) * s % (len(g) - 2), (z + 3.1) * s % (len(g) - 2)
            i, j = int(u), int(v)
            fu, fv = u - i, v - j
            fu, fv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
            val = (g[i, j] * (1 - fu) + g[i + 1, j] * fu) * (1 - fv) + (g[i, j + 1] * (1 - fu) + g[i + 1, j + 1] * fu) * fv
            out += val * amp
            total += amp
            amp *= .5
        return out / total
    return f


def paint_markings(m, mat="pad_paint", du=.006, seg=.15):
    """The touchdown circle and the H as worn paint: strips a hair proud of the slab, laid in bands along each mark (round the
    circle, down each leg, across the bar) so their outer edges stay true, each band broken wherever the wear field crosses its
    threshold: the paint chips and scuffs away in ragged runs, thickest gone where the skids and boots went."""
    noise = _fbm(77)
    R0, R1 = 4.25, 4.6                             # the circle's inner and outer radius
    HX0, HX1, HZ, BAR = .55, 1.0, 1.55, .22          # the H: legs from 0.55 to 1.0 m off the axis, 3.1 m long, a 0.44 m crossbar

    def worn(x, z):
        # Mostly sound: worn through in a few broad scuffs (skids and boots, low down the noise) with ragged edges.
        skid = math.exp(-((abs(x) - .8) / .5) ** 2) * math.exp(-(z / 2.2) ** 2) * .07
        w = noise(x, z, .6) * .62 + noise(x + 40, z, 3) * .26 + noise(x, z + 40, 14) * .12 + skid
        return w > .64
    verts, faces, uvs = [], [], []
    y = TOP + .0015

    def mark(param, ulen, bands):
        for j in range(bands):
            v0, v1 = j / bands, (j + 1) / bands
            us = np.arange(0, ulen + du / 2, du)
            on = [not worn(*param(u, (v0 + v1) / 2)) for u in us]
            k = 0
            while k < len(us):
                if not on[k]:
                    k += 1
                    continue
                a = k
                while k < len(us) and on[k]:
                    k += 1
                ua, ub = max(0.0, us[a] - du / 2), min(ulen, us[k - 1] + du / 2)
                if ub - ua < .012:
                    continue
                # Ragged ends: each run's ends move a few millimetres, so no two bands end on one line.
                if ua > 0:
                    ua += noise(ua, v0 * 50, 40) * .014
                if ub < ulen:
                    ub -= noise(ub + 3, v1 * 50, 40) * .014
                n = max(1, int(math.ceil((ub - ua) / seg)))
                base = len(verts)
                for i in range(n + 1):
                    u = ua + (ub - ua) * i / n
                    for v in (v0, v1):
                        x, z = param(u, v)
                        verts.append((x, y, z))
                        uvs.append((x, z))
                for i in range(n):
                    p0, p1, p2, p3 = base + 2 * i, base + 2 * i + 2, base + 2 * i + 3, base + 2 * i + 1
                    A, B, C = (np.array(verts[q]) for q in (p0, p1, p2))
                    face = (p0, p1, p2, p3)
                    faces.append(face if np.cross(B - A, C - A)[1] > 0 else face[::-1])
    rm = (R0 + R1) / 2
    mark(lambda u, v: ((R0 + (R1 - R0) * v) * math.cos(u / rm), (R0 + (R1 - R0) * v) * math.sin(u / rm)), 2 * math.pi * rm, 14)
    for sx in (-1, 1):
        mark(lambda u, v, sx=sx: (sx * (HX0 + (HX1 - HX0) * v), -HZ + u), 2 * HZ, 18)
    mark(lambda u, v: (-HX0 + u, -BAR + 2 * BAR * v), 2 * HX0, 18)
    m.add(mat, verts, [(0, 1, 0)] * len(verts), uvs, faces, metres_per_uv=1, density=.35)


def pad_light(m, x, z, i):
    """An elevated edge light (after Crouse-Hinds' ERL: a die-cast body on a frangible coupling, a prismatic globe in a clamp band)
    with a wire guard over the globe, on a cast base can the conduit runs into. Hook light<i>: the socket, where a lamp's cap goes."""
    c = np.array((x, 0, z))
    Y = "lamp_yellow"
    m.lathe([(.0, 0), (.07, 0), (.07, .85), (.074, .88), (.074, 1), (0, 1)], c + (0, -.06, 0), c + (0, .065, 0), Y, 16)
    for a in np.arange(4) * math.pi / 2 + math.pi / 4:
        m.bolt(c + (math.cos(a) * .055, .065, math.sin(a) * .055), (0, 1, 0), .007, "steel_bare")
    m.lathe([(.03, 0), (.026, .3), (.026, .38), (.019, .42), (.019, .52), (.026, .56), (.026, 1)], c + (0, .063, 0), c + (0, .14, 0), "chrome", 10)
    m.cyl(c + (0, .138, 0), c + (0, .3, 0), .019, Y, 10)
    m.lathe([(.019, 0), (.03, .1), (.05, .3), (.056, .42), (.056, .8), (.06, .82), (.06, 1), (.04, 1), (0, 1)], c + (0, .295, 0), c + (0, SOCKET_Y + .004, 0), Y, 18)
    for a in np.arange(4) * math.pi / 2:
        d = np.array((math.cos(a), 0, math.sin(a)))
        m.beam(c + d * .045 + (0, .3, 0), c + d * .058 + (0, .37, 0), .01, .008, Y, up=d, chamfer=.002)
    m.lathe([(0, 0), (.02, 0), (.02, .7), (.016, 1)], c + (0, SOCKET_Y - .012, 0), c + (0, SOCKET_Y + .006, 0), "ceramic", 12)
    # The globe: clear prismatic glass, ribbed in steps like a Fresnel lens, a 120 mm dome on the clamp band.
    prof = [(.056, 0)]
    for k in range(8):
        t = (k + 1) / 9
        r = .058 * math.cos(t * math.pi / 2 * .92) + .002
        prof += [(r + .003, t - .06), (r, t)]
    prof += [(.012, .985), (0, 1)]
    m.lathe(prof, c + (0, SOCKET_Y + .003, 0), c + (0, SOCKET_Y + .13, 0), "glass", 16)
    # Wire guard: four bent rods from the clamp band over the globe to a crown ring, a hoop round its waist.
    top = c + (0, SOCKET_Y + .155, 0)
    for a in np.arange(4) * math.pi / 2 + math.pi / 4:
        d = np.array((math.cos(a), 0, math.sin(a)))
        m.tube([c + d * .06 + (0, SOCKET_Y + .002, 0), c + d * .072 + (0, SOCKET_Y + .06, 0), c + d * .055 + (0, SOCKET_Y + .13, 0), top + d * .02], .0028, "chrome", 4)
    # The crown ring and the waist hoop: short bands of wire, as cheap as a ring can be.
    m.lathe([(.0175, 0), (.0205, .5), (.0175, 1)], top - (0, .003, 0), top + (0, .003, 0), "chrome", 10)
    m.lathe([(.069, 0), (.0725, .5), (.069, 1)], c + (0, SOCKET_Y + .052, 0), c + (0, SOCKET_Y + .058, 0), "chrome", 20)
    m.hook(f"light{i}", c + (0, SOCKET_Y, 0))
    m.collide_post(x, z, x, z, .08, 0, .56, "pad light")


def switch_box(m):
    """The landing lights' isolator: a grey enamelled safety-switch enclosure bolted to a timber post, its door facing out from
    the pad (+x), the operating handle's boss on its right-hand side (-z; the handle itself is the game's, it swings up for on),
    a rain hood, the conduit down into the ground, and the generator's inlet under it (a blue industrial socket, its lid up).
    Hooks: switch (the handle's pivot), cable_in (the inlet's mouth)."""
    b = BOX
    m.box(b + (-.02, .03, 0), (.32, .1, .32), "concrete_cast", chamfer=.02)
    m.beam(b + (-.02, -.05, 0), b + (-.02, 1.52, 0), .1, .1, "wood_dark", up=(1, 0, 0), chamfer=.01)
    m.box(b + (-.02, 1.525, 0), (.13, .02, .13), "steel_bare", chamfer=.004)
    # The enclosure, door, hinges, the label and the door's screws.
    E = b + (.12, 1.06, 0)                  # the enclosure's centre
    W, Hh, Dp = .3, .42, .18
    m.box(E, (Dp, Hh, W), "box_grey", chamfer=.012)
    m.box(E + (Dp / 2 + .004, 0, 0), (.008, Hh - .03, W - .03), "box_grey", chamfer=.004)
    for y in (-.14, .14):
        m.cyl(E + (Dp / 2 + .004, y - .03, W / 2 - .008), E + (Dp / 2 + .004, y + .03, W / 2 - .008), .007, "steel_bare", 8)
    m.poster("label_switch", E + (Dp / 2 + .0085, .04, 0), (0, 0, -1), (0, 1, 0), .18, .12, density=2.5)
    for y, z in ((-.17, -.11), (.17, -.11), (-.17, .11), (.17, .11)):
        m.bolt(E + (Dp / 2 + .008, y, z), (1, 0, 0), .006)
    m.box(E + (Dp / 2 + .009, -.12, -.1), (.012, .03, .02), "steel_bare", chamfer=.003)
    # Rain hood over the top, two brackets to the post.
    m.beam(b + (.0, Hh / 2 + 1.06 + .045, 0), b + (Dp + .07, Hh / 2 + 1.06 + .005, 0), W + .06, .004, "box_grey", chamfer=.001)
    for z in (-W / 2 - .003, W / 2 + .003):
        m.beam(b + (.05, 1.06, z), b + (.05, 1.32, z), .03, .006, "steel_bare", up=(0, 0, 1), chamfer=.002)
    # The handle's boss on the right-hand side, its quadrant marked ON above and OFF below.
    boss = E + (.035, .02, -W / 2)
    m.lathe([(0, 0), (.035, 0), (.036, .4), (.03, 1), (0, 1)], boss + (0, 0, .004), boss - (0, 0, .022), "steel_bare", 16)
    m.box(boss + (.0, 0, -.0015), (.11, .15, .003), "steel_bare", chamfer=.001)
    m.box(boss + (.03, .055, -.0035), (.03, .012, .002), "red", chamfer=.0005)
    m.box(boss + (.03, -.055, -.0035), (.03, .012, .002), "void", chamfer=.0005)
    m.hook("switch", boss - (0, 0, .024))
    # Conduit down from the bottom hub into the ground, toward the ring.
    m.lathe([(.022, 0), (.03, .3), (.03, 1)], E + (-.03, -Hh / 2 + .004, .05), E + (-.03, -Hh / 2 - .04, .05), "steel_bare", 10)
    m.tube([E + (-.03, -Hh / 2 - .03, .05), b + (.09, .08, .05), b + (.09, -.08, .05)], .014, "galv", 8)
    # The generator's inlet: a blue industrial socket under the box, mouth down, its spring lid open.
    inlet = E + (.03, -Hh / 2, -.06)
    m.lathe([(.034, 0), (.04, .2), (.04, .8), (.036, 1)], inlet + (0, .004, 0), inlet - (0, .08, 0), "socket_blue", 16)
    m.cyl(inlet - (0, .078, 0), inlet - (0, .0795, 0), .0356, "void", 14)
    m.beam(inlet + (.036, -.08, 0), inlet + (.072, -.02, 0), .07, .004, "socket_blue", up=(1, .5, 0), chamfer=.001)
    m.hook("cable_in", inlet - (0, .09, 0))
    m.collide_post(b[0] + .05, b[2], b[0] + .05, b[2], .2, 0, 1.4, "pad switch")


def helipad():
    """A 12 m concrete pad in a clearing (docs/game-design.md, the helicopter's way out): the cast slab, its touchdown circle and H
    as worn paint, eight elevated edge lights waiting for lamps (the bulbs are a part the player brings), the conduit joining them
    to the switch box, a windsock and a keep-out board.
    Hooks: light0..light7 (each light's socket: a fitted lamp's cap sits there, crown up; the game draws the lamps and lights
    them), switch (the isolator handle's pivot), cable_in (the inlet the generator's cable plugs into), sock (the windsock's top)."""
    import tiled
    tiled.TILED.update(PAD_LOOKS)
    poster_material("board_keepout", os.path.join(ART, "board_keepout.png"))
    poster_material("label_switch", os.path.join(ART, "label_switch.png"))
    m = Model("helipad", tex=2048, seed=501, tiled=True)
    # The slab, cast in one and set a little into the ground, its paint.
    m.box((0, TOP / 2 - .06, 0), (SLAB * 2, TOP + .12, SLAB * 2), "pad_slab", chamfer=.035)
    paint_markings(m)
    m.collide_box(0, 0, SLAB, SLAB, -.1, TOP, tag="landing pad")
    for i, (x, z) in enumerate(LIGHTS):
        pad_light(m, x, z, i)
    # Conduit: galvanised pipe on short stakes from light to light, into each light's base can, and out to the switch box.
    ring = LIGHTS + [LIGHTS[0]]
    for (ax, az), (bx, bz) in zip(ring, ring[1:]):
        a, b = np.array((ax, .03, az)), np.array((bx, .03, bz))
        d = (b - a) / np.linalg.norm(b - a)
        m.tube([a + d * .068, b - d * .068], .012, "galv", 8)
        for t in (.25, .5, .75):
            p = a + (b - a) * t
            m.box(p + (0, -.01, 0), (.025, .06, .025), "steel_bare", chamfer=.004)
            m.tube([p + np.cross(d, (0, 1, 0)) * .016 + (0, -.01, 0), p + (0, .046, 0), p - np.cross(d, (0, 1, 0)) * .016 + (0, -.01, 0)], .0025, "steel_bare", 4)
    east = np.array((LIGHTS[0][0], .03, LIGHTS[0][1]))
    m.tube([east + (.068, 0, 0), (BOX[0] + .09, .03, east[2] + .3), (BOX[0] + .09, .03, BOX[2] + .05), (BOX[0] + .09, -.05, BOX[2] + .05)], .012, "galv", 8)
    switch_box(m)
    # Windsock: a hinged mast on a footing, a ring at its head, the sock in orange and white bands hanging half full.
    pole = np.array((-7.6, 0, -6.4))
    m.box(pole + (0, .04, 0), (.4, .14, .4), "concrete_cast", chamfer=.02)
    m.box(pole + (0, .115, 0), (.2, .012, .2), "steel_bare", chamfer=.003)
    for dx, dz in ((-.07, -.07), (.07, -.07), (-.07, .07), (.07, .07)):
        m.bolt(pole + (dx, .121, dz), (0, 1, 0), .009)
    m.cyl(pole + (0, .12, 0), pole + (0, 5.2, 0), .045, "white_mast", 12)
    for k in range(3):
        m.tube([pole + np.array((0, .3 + k * 1.6, 0)), pole + np.array((math.cos(k * 2.1) * .9, -.05, math.sin(k * 2.1) * .9))], .004, "steel_bare", 4)
    head = pole + np.array((0, 5.1, 0))
    wind = norm(np.array((.85, -.35, .4)))
    m.tube([head + np.array((.25 * math.cos(a), 0, .25 * math.sin(a))) for a in np.linspace(0, 2 * math.pi, 17)], .01, "steel_bare", 5)
    m.tube([head, head + (.25, 0, 0)], .008, "steel_bare", 5)
    for k in range(5):
        t0, t1 = k / 5, (k + 1) / 5
        r = lambda t: .25 - .14 * t ** 1.2
        m.lathe([(r(t0), 0), (r((t0 + t1) / 2) + .004, .5), (r(t1), 1)], head + wind * 1.8 * t0, head + wind * 1.8 * t1, "canvas_orange" if k % 2 == 0 else "canvas_white", 16)
    m.hook("sock", head)
    m.collide_post(pole[0], pole[2], pole[0], pole[2], .08, 0, 5.2, "windsock")
    # A keep-out board at the path's end of the clearing.
    sign = np.array((0, 0, 8.2))
    for x in (-.45, .45):
        m.beam(sign + np.array((x, -.2, 0)), sign + np.array((x, 1.5, 0)), .07, .07, "wood_dark")
    m.box(sign + np.array((0, 1.15, .045)), (1.1, .62, .025), "sign_white", chamfer=.005)
    m.poster("board_keepout", sign + np.array((0, 1.15, .059)), (1, 0, 0), (0, 1, 0), 1.0, .54)
    for x in (-.45, .45):
        for y in (.95, 1.35):
            m.bolt(sign + (x, y, .058), (0, 0, 1), .007)
    m.collide_box(sign[0], sign[2], .55, .06, 0, 1.5, tag="sign")
    m.radius = 11
    return m


BULB_LEN = .09   # a 50 mm pearl lamp on an E27 cap, tip to crown (the pad's fitted bulbs in landing-pad.ts are the same lamp)
# The lamp's outline, (radius, height from the cap's tip), metres: solder tip, black glass insulator, the screw shell's threads,
# the crimp, then the pear of frosted glass. Scaled from an A60 lamp (60 mm, 108 mm long) to 50 mm.
_S = BULB_LEN / .108
SOLDER = [(0, 0), (.0025, .0002), (.0038, .0012), (.0042, .0024)]
VITRITE = [(.0042, .0024), (.0085, .003), (.011, .0055), (.0115, .0068)]
SHELL = [(.0115, .0068), (.0126, .007)] + [(.0129 + .00055 * math.cos(2 * math.pi * (y - .008) / .0036), y) for y in np.arange(.008, .0201, .0006)] + [(.0131, .0206), (.0136, .0215), (.0133, .0224)]
GLASS = [(.013, .022), (.0142, .028), (.0165, .036), (.021, .046), (.0258, .056), (.0288, .066), (.03, .074), (.0293, .082), (.0265, .09), (.0215, .097), (.0145, .1025), (.007, .1063), (0, .108)]


def lamp(m, tip, axis, sides=16, cap_sides=12, threads=True):
    """One pearl lamp, its cap's tip at `tip`, crown along `axis`."""
    tip, axis = np.asarray(tip, float), norm(axis)
    end = tip + axis * BULB_LEN

    def run(profile, mat, n):
        m.lathe([(r * _S, y * _S / BULB_LEN) for r, y in profile], tip, end, mat, n)
    run(SOLDER, "solder", 8)
    run(VITRITE, "vitrite", cap_sides)
    run(SHELL if threads else [SHELL[0], SHELL[1], (.0129, .008), (.0129, .02), SHELL[-3], SHELL[-2], SHELL[-1]], "brass_cap", cap_sides)
    run(GLASS, "frosted", sides)


def bulbs():
    """A carton of eight spare pearl lamps for the pad's edge lights, opened: printed corrugated board (art_props.py carton,
    after the GE Edison-Mazda and Westinghouse Mazda cartons, two rows in a grid of card cells), a corrugated pad in the bottom,
    the lamps standing in their cells head and cap alternately the way they were packed, the flaps sprung open with the
    tape torn. Small enough to hold: 23 x 12 x 9.5 cm."""
    import baked_hq
    CELL, t = .057, .004
    L, D, H = 4 * CELL + 2 * t, 2 * CELL + 2 * t, .095
    FL, FE = D / 2, D / 2 - .006                 # depth of the long flaps and of the end flaps
    for n, size in (("carton_long", (L - 2 * t, H)), ("carton_end", (D, H)), ("carton_flap_long", (L - 2 * t, FL)), ("carton_flap_end", (D - 2 * t, FE))):
        baked_hq.printed(n, n + ".png", size=size)
    m = Model("bulbs", tex=2048, seed=502)
    PAD = .014                                   # floor board and the corrugated pad on it
    card = baked_hq.card
    # Walls: board with its thickness and flutes showing at the cut top edge, bowed out a few millimetres at the top where
    # nothing holds them, the end walls folded round the corners; one long wall's rim crushed in where it was carried.
    bow = lambda k, dent=0.0: (lambda u, v: k * math.sin(math.pi * u) * v ** .8 - dent * math.exp(-((u - .68) / .1) ** 2 - ((v - 1) / .3) ** 2))
    card(m, (-L / 2 + t, 0, D / 2 - t / 2), (1, 0, 0), (0, 1, 0), L - 2 * t, H, t, "carton_long", "kraft", shape=bow(.0032, .004), edges=(0, 0, 1, 0), nu=10, nv=4)
    card(m, (L / 2 - t, 0, -D / 2 + t / 2), (-1, 0, 0), (0, 1, 0), L - 2 * t, H, t, "carton_long", "kraft", shape=bow(.0025), edges=(0, 0, 1, 0), nu=10, nv=4)
    for sx in (1, -1):
        card(m, (sx * (L / 2 - t / 2), 0, sx * D / 2), (0, 0, -sx), (0, 1, 0), D, H, t, "carton_end", "kraft", shape=bow(.0018),
             edge_mat=("kraft", "kraft", "flutes", "kraft"), edges=(0, 1, 1, 1), nu=6, nv=4)
    m.box((0, t / 2, 0), (L - 2 * t + .001, t, D - 2 * t + .001), "kraft", chamfer=.001)
    m.box((0, t + (PAD - t) / 2, 0), (L - 2 * t - .001, PAD - t, D - 2 * t - .001), "chipboard", chamfer=.002)
    # The cells: one long partition and three across, slotted into each other, standing on the pad.
    DH = .078
    m.box((0, PAD + DH / 2, 0), (L - 2 * t, DH, .0018), "chipboard", chamfer=.0006)
    for x in (-CELL, 0, CELL):
        m.box((x, PAD + DH / 2, 0), (.0018, DH, D - 2 * t), "chipboard", chamfer=.0006)
    # Flaps sprung open on their creases, curling back the way they were folded: the long ones up and out (the tape torn across
    # their edges), one end flap upright, the other fallen back.
    curl = lambda k: (lambda u, v: -k * v * v + .0015 * math.sin(u * 9.0) * v)
    ft = .003
    for s, phi, k in ((1, 112, .007), (-1, 133, .01)):
        p = math.radians(phi)
        d = np.array((0, math.sin(p), -s * math.cos(p)))
        origin = np.array((-s * (L / 2 - t), H, s * (D / 2 - t / 2))) - d * .002
        card(m, origin, (s, 0, 0), d, L - 2 * t, FL + .002, ft, "carton_flap_long", "kraft", shape=curl(k), edges=(0, 1, 1, 1), nu=10, nv=4)
    for s, phi, k in ((1, 97, .005), (-1, 154, .008)):
        p = math.radians(phi)
        d = np.array((-s * math.cos(p), math.sin(p), 0))
        origin = np.array((s * (L / 2 - t / 2), H, s * (D / 2 - t))) - d * .002
        card(m, origin, (0, 0, -s), d, D - 2 * t, FE + .002, ft, "carton_flap_end", "kraft", shape=curl(k), edges=(0, 1, 1, 1), nu=6, nv=4)
    # The lamps, crowns up but for two packed cap up: their brass catches a torch, the pearl crowns stand just proud of the rim.
    for i, x in enumerate((-1.5 * CELL, -.5 * CELL, .5 * CELL, 1.5 * CELL)):
        for j, z in enumerate((-CELL / 2, CELL / 2)):
            up = (i, j) not in ((1, 0), (3, 1))
            jitter = (m.rng.uniform(-.003, .003), 0, m.rng.uniform(-.003, .003))
            if up:
                lamp(m, np.array((x, PAD, z)) + jitter, (m.rng.uniform(-.03, .03), 1, m.rng.uniform(-.03, .03)), 16, 10, threads=False)
            else:
                # Crown down, its glass resting on the pad.
                lamp(m, np.array((x, PAD + BULB_LEN, z)) + jitter, (m.rng.uniform(-.03, .03), -1, m.rng.uniform(-.03, .03)), 12, 14, threads=True)
    m.radius = .2
    return m


def cable_coil():
    """Twenty metres of rubber cable, coiled and tied with cloth tape, its plug hanging off. Built crisp (baked_hq.py): carried
    in the hand, so about 2000 texels a metre; the cable is unwrapped in half turns, which pack."""
    import baked_hq
    import parts_small as ps
    baked_hq.define("cable_rubber", kind="enamel", colour=(.018, .018, .02), chip=0.0, rust=0.0, dust=.55, rough=.62)
    m = Model("cable_coil", tex=2048, seed=503)
    turns, R, r = 7, .17, .011

    def at(t):
        k = t / (turns * 2 * math.pi)
        return np.array((math.cos(t) * (R + .012 * math.sin(t * 3.3)), .012 + k * .05 + .008 * math.sin(t * 1.7), math.sin(t) * (R + .012 * math.sin(t * 3.3))))
    for half in range(turns * 2):
        ps.tube(m, "cable_rubber", [at(t) for t in np.linspace(half * math.pi, (half + 1) * math.pi, 23)], r, 10)
    end = at(turns * 2 * math.pi)
    tail = [end, end + np.array((.06, -.01, .03)), end + np.array((.13, -.04, .05)), end + np.array((.18, -.05, .04))]
    m.tube(tail, r, "cable_rubber", 10)
    plug = tail[-1]
    # The plug: its moulded body, a strain relief on the cable's side, the face plate and two brass pins.
    m.lathe([(0, 0), (.0135, .02), (.0125, .35), (.0145, .4), (.0125, .45), (.0155, .5), (.0135, .55), (.0165, .62), (.0165, .98), (.015, 1), (0, 1)],
            plug + np.array((-.012, 0, 0)), plug + np.array((.038, 0, 0)), "cable_rubber", 18)
    m.box(plug + np.array((.051, .0, 0)), (.028, .035, .035), "cable_rubber", chamfer=.006)
    for z in (-.008, .008):
        m.cyl(plug + np.array((.065, 0, z)), plug + np.array((.085, 0, z)), .0025, "brass", 10)
    # Ties: a few turns of cloth tape round the whole bundle.
    for a in (0, 2.1, 4.2):
        radial = np.array((math.cos(a), 0, math.sin(a)))
        along = np.array((-math.sin(a), 0, math.cos(a)))
        for k in range(3):
            centre = radial * R + np.array((0, .037, 0)) + along * (k - 1) * .0085
            loop = [centre + radial * math.cos(q) * (.0255 + k % 2 * .0006) + np.array((0, math.sin(q) * (.0362 + k % 2 * .0006), 0)) for q in np.linspace(0, 2 * math.pi, 25)]
            ps.tube(m, "canvas", loop, .0045, 5)
        m.tube([radial * (R + .022) + (0, .05, 0), radial * (R + .027) + along * .008 + (0, .03, 0), radial * (R + .028) + along * .014 + (0, .006, 0)], .0032, "canvas", 5)
    m.radius = .3
    return m


def cable_coil_built():
    import baked_hq
    return baked_hq.build(cable_coil(), [((.34, .36, .42), (0, .04, 0), 50), ((-.42, .3, -.22), (0, .04, 0), 50)])


def bulbs_built():
    import baked_hq
    return baked_hq.build(bulbs(), SHOTS_BULBS)


SHOTS_BULBS = [((.34, .36, .42), (0, .05, 0), 50), ((-.42, .3, -.22), (0, .05, 0), 50), ((.06, .58, .14), (0, .05, 0), 50), ((.16, .14, .24), (.02, .07, 0), 40)]
ASSETS = {"helipad": (helipad, None), "bulbs": (bulbs_built, None), "cable_coil": (cable_coil_built, None)}
