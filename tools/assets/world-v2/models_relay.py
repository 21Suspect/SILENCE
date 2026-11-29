"""Relay station: lattice mast with guy wires, concrete hut, diesel generator."""
import math

import numpy as np

from kit import Model, poster_material, rot_y, ROOT
import os

ART = os.path.join(ROOT, "assets/world-v2/art")


def mast():
    m = Model("mast", tex=2048, seed=21)
    H, sections = 34.0, 17
    R0, R1 = .95, .34
    def leg(i, y):
        t = y / H
        r = R0 + (R1 - R0) * t
        a = i * 2 * math.pi / 3 + .5
        return np.array((math.cos(a) * r, y, math.sin(a) * r))
    # Concrete plinth with bolted feet.
    m.box((0, .15, 0), (3.1, .34, 3.1), "concrete", chamfer=.03)
    m.collide_box(0, 0, 1.55, 1.55, 0, .3, tag="mast plinth")
    for i in range(3):
        p = leg(i, .32)
        m.cyl(p - (0, .02, 0), p + (0, .1, 0), .14, "steel", 10)
        m.box(p + (0, .012, 0), (.44, .03, .44), "steel", chamfer=.006)
        for dx_, dz_ in ((-.17, -.17), (.17, -.17), (-.17, .17), (.17, .17)):
            m.cyl(p + (dx_, .02, dz_), p + (dx_, .1, dz_), .014, "steel_bare", 6)
        m.collide_post(p[0], p[2], p[0], p[2], .1, 0, H, "mast leg")
    for s in range(sections):
        y0, y1 = s * 2.0, (s + 1) * 2.0
        y0 = max(y0, .3)
        band = "red" if (s // 2) % 2 else "white_mast"
        m.density = .7
        for i in range(3):
            m.tube([leg(i, y0), leg(i, y1)], .055 - .022 * y1 / H, band, 6)
        m.density = .35
        for i in range(3):
            a, b = leg(i, y0), leg((i + 1) % 3, y0)
            m.tube([a, b], .018, band, 4)
            top_a = leg((i + 1) % 3, y1)
            m.tube([a, top_a], .017, band, 4)
            m.tube([b, leg(i, y1)], .017, band, 4)
        m.density = 1
    # Ladder up one leg, cable tray up another.
    m.density = .4
    for s in range(sections * 6):
        y = .4 + s * .32
        if y > H:
            break
        p = leg(0, y)
        d = np.array((math.cos(.5), 0, math.sin(.5)))
        t = np.array((-d[2], 0, d[0]))
        m.tube([p + d * .28 - t * .18, p + d * .28 + t * .18], .011, "steel_bare", 4)
    p0, p1 = leg(0, .4), leg(0, H)
    d = np.array((math.cos(.5), 0, math.sin(.5)))
    t = np.array((-d[2], 0, d[0]))
    m.tube([p0 + d * .28 - t * .18, p1 + d * .28 - t * .18], .014, "steel_bare", 4)
    m.tube([p0 + d * .28 + t * .18, p1 + d * .28 + t * .18], .014, "steel_bare", 4)
    # Bundled coax drooping from the mast.
    pts = [leg(1, y) + (.06, 0, .05) for y in np.arange(.3, H - 2, 2.0)]
    m.tube(pts, .02, "rubber", 6)
    # Stand-off brackets hold the ladder clear of the leg, every metre and a half.
    for y in np.arange(1.0, H, 1.5):
        pl = leg(0, y)
        m.tube([pl, pl + d * .28 - t * .18], .012, "steel", 4)
        m.tube([pl, pl + d * .28 + t * .18], .012, "steel", 4)
    m.density = 1
    # Maintenance platform, antennas and the aircraft light.
    for y in (20.0,):
        for a in np.arange(0, 2 * math.pi, .35):
            r = .92
            p0_ = np.array((math.cos(a) * r, y, math.sin(a) * r))
            p1_ = np.array((math.cos(a + .35) * r, y, math.sin(a + .35) * r))
            m.tube([p0_, p1_], .02, "steel", 4)
            m.tube([p0_ * (1, 0, 1) + (0, y + 1.0, 0), p1_ * (1, 0, 1) + (0, y + 1.0, 0)], .016, "steel", 4)
            m.tube([p0_, p0_ + (0, 1.0, 0)], .014, "steel", 4)
        for x in np.arange(-.85, .9, .17):
            m.beam((x, y, -math.sqrt(max(.01, .9 - x * x))), (x, y, math.sqrt(max(.01, .9 - x * x))), .12, .025, "steel", chamfer=.003)
    for i, (y, which, d_) in enumerate(((31.5, 1, .9), (27.0, 2, 1.1), (23.5, 1, .8))):
        # Each dish is clamped to a tower leg.
        ang = which * 2 * math.pi / 3 + .5
        out = np.array((math.cos(ang), 0, math.sin(ang)))
        c = leg(which, y) + out * .32
        m.lathe([(0, 0), (d_ * .3, .0), (d_ * .68, .12), (d_ * .78, .3), (d_ * .8, 1), (d_ * .84, 1.0), (d_ * .84, 1.06)], c, c + out * .38, "galv", 24, wear=.1)
        m.lathe([(d_ * .8, 0), (d_ * .78, .5), (0, 1)], c + out * .38, c + out * .45, "white_mast", 24)
        m.tube([c - out * .34, c + out * .05], .05, "steel", 8)
        # Feed arm out to the horn at the focus.
        m.tube([c + out * .4, c + out * .9], .018, "steel", 6)
        m.lathe([(.02, 0), (.09, 1)], c + out * .9, c + out * .78, "steel", 10)
        for h_ in (-.18, .18):
            m.box(c - out * .32 + (0, h_, 0), (.18, .05, .18), "steel", chamfer=.012)
    # The ladder is climbable up to the service platform.
    lad = d * 1.23
    m.ladder((lad[0], 0, lad[2]), (lad[0], 20.02, lad[2]), (d[0] * .55, 20.02, d[2] * .55), .36)
    m.collide_box(0, 0, .72, .72, 19.88, 20.02, tag="mast platform")
    for k in range(8):
        a_ = k * math.pi / 4
        m.collide_post(math.cos(a_) * .92, math.sin(a_) * .92, math.cos(a_ + math.pi / 4) * .92, math.sin(a_ + math.pi / 4) * .92, .03, 20.0, 21.0, "platform rail")
    m.cyl((0, H - .08, 0), (0, H + .04, 0), .48, "steel", 14)
    m.tube([np.array((0, H, 0)), np.array((0, H + 3.2, 0))], .03, "steel_bare", 6)
    for h in (H + .3, H + 1.0):
        m.tube([np.array((-.8, h, 0)), np.array((.8, h, 0))], .012, "steel_bare", 4)
    m.lathe([(0, 0), (.09, .05), (.1, .5), (.07, .9), (0, 1)], (0, H + 3.2, 0), (0, H + 3.55, 0), "red", 10)
    m.hook("beacon", (0, H + 3.4, 0))
    # Guy wires to anchor blocks.
    for i in range(3):
        a = i * 2 * math.pi / 3 + 1.55
        anchor = np.array((math.cos(a) * 15.5, .72, math.sin(a) * 15.5))
        m.box((anchor[0], .3, anchor[2]), (1.1, .78, 1.1), "concrete", yaw=-a, chamfer=.04)
        m.collide_box(float(anchor[0]), float(anchor[2]), .58, .58, 0, .72, yaw=-a, tag="guy anchor")
        for h, off in ((14.0, .08), (28.0, -.08)):
            top = leg(i, h)
            j = (i + 0) % 3
            m.density = .22
            m.wire(top, anchor + (off, 0, off), .12, .007, "steel_bare", 8)
            m.density = 1
        m.cyl(anchor - (0, .05, 0), anchor + (0, .22, 0), .05, "steel", 8)
        m.tube([anchor + (0, .22, 0), anchor + (0, .32, 0)], .02, "steel_bare", 6)
        def eye(u, v, c=anchor):
            th, ph = u * 2 * math.pi, v * 2 * math.pi
            R_ = .065 + .012 * math.cos(ph)
            return c + (0, .4, 0) + np.array((math.cos(th) * R_, math.sin(th) * R_, .012 * math.sin(ph)))
        m.surface("steel_bare", eye, 12, 4, (.8, .2))
    m.radius = 20
    return m


def hut():
    poster_material("sign_voltage", os.path.join(ART, "sign_voltage.png"))
    m = Model("hut", tex=2048, seed=33)
    W, D, H = 2.2, 1.7, 2.75
    t = .1
    # Block walls with real thickness; the door stands open on the dark inside.
    def wall_x(z, gaps=()):
        x = -W
        for a, b in sorted(gaps):
            m.box(((x + a) / 2, H / 2, z), (a - x, H, 2 * t), "block", chamfer=.008)
            x = b
        m.box(((x + W) / 2, H / 2, z), (W - x, H, 2 * t), "block", chamfer=.008)
    wall_x(-D)
    wall_x(D, ((-1.35, -.45), (.2, 1.1)))
    m.box((-.9, 2.5, D), (.9, .5, 2 * t), "block", chamfer=.008)
    m.box((.65, .5, D), (.9, 1.0, 2 * t), "block", chamfer=.008)
    m.box((.65, 2.4, D), (.9, .7, 2 * t), "block", chamfer=.008)
    for x in (-W, W):
        m.box((x, H / 2, 0), (2 * t, H, 2 * D - 2 * t), "block", chamfer=.008)
    m.box((0, H + .08, 0), (2 * W + .5, .16, 2 * D + .5), "concrete", chamfer=.02)
    # A parapet cast on the slab, so nothing here has a shadow gap.
    for z in (-D - .22, D + .22):
        m.box((0, H + .21, z), (2 * W + .5, .22, .1), "concrete", chamfer=.01)
    for x in (-W - .22, W + .22):
        m.box((x, H + .21, 0), (.1, .22, 2 * D + .5), "concrete", chamfer=.01)
    m.box((0, .06, D + .7), (1.4, .12, .9), "concrete", chamfer=.02)
    m.collide_box(0, D + .7, .7, .45, 0, .12, tag="door slab")
    m.box((0, .05, 0), (2 * W, .1, 2 * D), "concrete", chamfer=.01)
    # Barred window, its glass filthy: the runtime glows this from behind.
    for x in np.arange(.27, 1.08, .16):
        m.cyl((x, 1.0, D + .1), (x, 2.05, D + .1), .012, "steel", 6)
    for y in (1.04, 2.0):
        m.beam((.18, y, D + .1), (1.12, y, D + .1), .05, .01, "steel", up=(0, 0, 1))
        for x in (.18, 1.12):
            m.bolt((x, y, D + .105), (0, 0, 1), .01)
    m.box((.65, 1.52, D - .02), (.9, 1.05, .02), "glass", chamfer=.002)
    m.hook("window", (.65, 1.52, D - .2))
    # Steel door hanging open, frame, hazard sign.
    for x in (-1.37, -.43):
        m.beam((x, 0, D + .08), (x, 2.27, D + .08), .05, .08, "steel")
    m.beam((-1.4, 2.28, D + .08), (-.4, 2.28, D + .08), .05, .08, "steel")
    # The leaf is a separate, hinged model; a fixed steel panel fills the frame above it.
    m.beam((-1.345, 2.2, D + .08), (-.455, 2.2, D + .08), .11, .03, "olive", up=(0, 0, 1), chamfer=.004)
    m.door("door_steel", (-1.335, .03, D + .105), 0.0, -1.9, width=.84, height=2.1, thickness=.045, start=.45)
    m.poster("sign_voltage", (-1.72, 1.62, D + .105), (1, 0, 0), (0, 1, 0), .46, .34)
    # Fuse box on the outside wall: three sockets, cover swung open.
    fx, fy, fz = 1.72, 1.42, D + .17
    m.box((fx, fy, fz), (.52, .72, .14), "steel", chamfer=.012)
    m.box((fx, fy, fz + .072), (.44, .62, .012), "void", chamfer=.002)
    for i in range(3):
        px = fx - .13 + i * .13
        m.cyl((px, fy - .14, fz + .08), (px, fy + .14, fz + .08), .028, "ceramic", 8)
    # Lid hinged on the box's right edge, standing open.
    a2 = math.radians(112)
    hxb, hzb = fx + .26, fz + .08
    lid = np.array((hxb + math.cos(a2) * .25, fy, hzb + math.sin(a2) * .25))
    m.beam(lid - (0, .35, 0), lid + (0, .35, 0), .5, .012, "steel", up=(math.sin(a2), 0, -math.cos(a2)), chamfer=.003)
    for dy in (-.25, .25):
        m.cyl((hxb, fy + dy - .03, hzb), (hxb, fy + dy + .03, hzb), .012, "steel_bare", 6)
    m.hook("fusebox", (fx, fy, fz + .25))
    # Conduit from the box up and along the wall.
    m.tube([(fx, fy + .36, fz), (fx, H - .3, fz), (fx - .9, H - .3, fz), (-1.9, H - .3, fz), (-1.9, H + .3, fz + .1)], .022, "steel_bare", 6)
    for x in np.arange(-1.7, fx, .9):
        m.beam((x, H - .3, D + .1), (x, H - .3, fz + .03), .03, .05, "steel", chamfer=.004)
    # Inside: a radio rack and desk seen through the door.
    m.box((-1.3, 1.05, -D + .35), (.82, 2.0, .5), "steel", chamfer=.012)
    for i in range(6):
        m.box((-1.3, .45 + i * .3, -D + .61), (.72, .22, .02), "olive", chamfer=.004)
    m.hook("radio", (-1.3, 1.25, -D + .85))
    m.collide_box(-1.3, -D + .35, .42, .27, 0, 2.05, tag="radio rack")
    m.box((.8, .76, -D + .5), (1.5, .05, .72), "wood_dark")
    for x in (.15, 1.45):
        for z in (-D + .22, -D + .78):
            m.cyl((x, .08, z), (x, .74, z), .02, "steel", 6)
    m.collide_box(.8, -D + .5, .77, .38, 0, .8, tag="desk")
    # Roof vent and a wall-mounted air box.
    m.cyl((.8, H + .15, -.3), (.8, H + .9, -.3), .1, "tin", 10)
    m.lathe([(0, 0), (.2, .1), (.16, .6), (0, 1)], (.8, H + .92, -.3), (.8, H + 1.15, -.3), "tin", 10)
    # Cable run, lying across the ground toward the mast.
    delta = np.array((-10.0, 0, 6.0)) @ rot_y(.4)
    start = np.array((-W - .05, .12, .4))
    pts = [start + (delta - start) * s * .92 + np.array((math.sin(s * 19) * .12, .02 + .04 * math.sin(s * 11) ** 2, math.cos(s * 13) * .14)) for s in np.linspace(0, 1, 14)]
    m.density = .4
    m.tube([start + (0, 1.3, 0), start + (-.06, .15, 0)] + pts, .03, "rubber", 8)
    m.cyl(start + (.06, 1.3, 0), start + (-.05, 1.3, 0), .05, "steel", 10)
    # Electricity meter with its conduit on the back wall, and a scupper that has stained the block below it.
    m.box((-1.1, 1.5, -D - .14), (.34, .5, .14), "steel", chamfer=.015)
    m.cyl((-1.1, 1.58, -D - .21), (-1.1, 1.58, -D - .225), .1, "ceramic", 16)
    m.tube([(-1.1, 1.25, -D - .14), (-1.1, .4, -D - .14), (-1.1, .08, -D - .14)], .022, "galv", 8)
    m.box((1.6, H + .02, -D - .25), (.16, .05, .2), "galv", chamfer=.006)
    # Rear vent grille and a downpipe take the roof's water.
    for y in np.arange(1.9, 2.42, .07):
        m.box((.4, y, -D - .11), (.8, .03, .02), "galv", chamfer=.002)
    m.tube([(W + .16, H + .05, -D + .3), (W + .16, .12, -D + .3), (W + .42, .05, -D + .3)], .04, "galv", 10)
    m.density = 1
    # Walls.
    for x, z, hx_, hz_ in ((0, -D, W + .1, t), (-W, 0, t, D + .1), (W, 0, t, D + .1), (-1.77, D, .42 + .1, t), (.3, D, .75, t)):
        m.collide_box(x, z, hx_, hz_, 0, H, tag="hut wall")
    m.collide_box(1.65, D, .55, t, 0, H, tag="hut wall")
    m.collide_box(-.9, D, .5, t, 2.25, H, tag="hut lintel")
    m.collide_box(0, 0, W, D, 0, .1, tag="hut floor")
    m.radius = 4
    return m


# The run's machines: painted steel from the library's 'paint' scan (army-green enamel, chipped), a near-black enamel for the
# skid and the frame. Registered here, at build time, beside tiled.py's own recipes.
MACHINE_PAINT = dict(
    gen_paint=dict(lib="paint", tint=(1.25, 1.12, 1.1), metal=.15, moss=.12, grime=.75, vary=.06, normal=1.0),
    gen_dark=dict(lib="paint", tint=(.95, .92, .88), grey=.95, metal=.2, moss=.08, grime=.7, vary=.05, normal=1.0),
    # Signal red enamel (the fuel tap's lever, the run lamp's lens), the same chipped paint taken to grey and reddened.
    red=dict(lib="paint", tint=(2.6, .32, .2), grey=1.0, metal=.1, moss=0, grime=.5, vary=.05, normal=.8),
)


def generator():
    """A skid-mounted single-cylinder diesel set, the Lister-Petter and Hatz kind that stands by a relay hut: an air-cooled engine
    (cast crankcase, finned barrel, the flywheel fan in a sheet cowling with the recoil starter on its face) coupled through a
    bell housing to the alternator, on rubber mounts on a steel skid; a day tank on a tube frame over the alternator with its fuel
    gauge, and the control panel under it, both on the operator's side (-z); the exhaust and its muffler on the far side.
    Hooks: pullcord (the starter's T-handle, at the -x end), gauge (the fuel dial's centre, facing -z, 1.5 mm proud of its face;
    the needle is the game's), exhaust (above the tailpipe), cable_out (the output socket on the panel's +x end, where the pad's
    cable plugs in)."""
    import tiled
    tiled.TILED.update(MACHINE_PAINT)
    for n in ("plate_generator", "dial_fuel", "decal_diesel", "dial_volts"):
        poster_material(n, os.path.join(ART, n + ".png"))
    m = Model("generator", tex=2048, seed=41, tiled=True)
    P, D = "gen_paint", "gen_dark"
    # Skid: two channel rails on the ground, cross members, a lifting lug at each corner.
    for z in (-.29, .29):
        m.beam((-.82, .05, z), (.82, .05, z), .05, .1, D, chamfer=.006)
        for x in (-.76, .76):
            m.tube([(x - .035, .098, z), (x - .03, .135, z), (x, .148, z), (x + .03, .135, z), (x + .035, .098, z)], .009, D, 6)
    for x in (-.7, -.25, .3, .7):
        m.beam((x, .07, -.265), (x, .07, .265), .06, .06, D, chamfer=.005)
    # Rubber mounts under the engine's and the alternator's feet, each on a plate across to its rail.
    for x, z in ((-.6, -.17), (-.6, .17), (-.3, -.17), (-.3, .17), (.08, -.15), (.08, .15), (.44, -.15), (.44, .15)):
        zz = -.29 if z < 0 else .29
        m.box((x, .102, (z + zz) / 2), (.07, .006, abs(zz - z) + .05), D, chamfer=.002)
        m.cyl((x, .104, z), (x, .14, z), .026, "rubber", 10)
        m.cyl((x, .139, z), (x, .146, z), .032, "steel_bare", 10)
    # Crankcase: one casting with its feet, an inspection cover and its bolts, the oil filler, the dipstick.
    m.box((-.45, .155, 0), (.42, .02, .42), P, chamfer=.006)
    m.box((-.45, .34, 0), (.4, .36, .38), P, chamfer=.035)
    m.box((-.45, .33, -.192), (.22, .16, .012), P, chamfer=.007)
    for x in (-.54, -.45, -.36):
        for y in (.268, .392):
            m.bolt((x, y, -.197), (0, 0, -1), .008)
    m.cyl((-.3, .51, .13), (-.3, .55, .13), .024, "rubber", 10)
    m.tube([(-.58, .5, .15), (-.58, .58, .15)], .004, "steel_bare", 4)
    m.lathe([(.006, 0), (.016, .2), (.016, .8), (.006, 1)], (-.58, .58, .15), (-.58, .6, .15), "steel_bare", 8)
    # The finned barrel and the head, the rocker cover bolted on top.
    m.cyl((-.45, .5, 0), (-.45, .83, 0), .085, P, 14)
    for y in np.arange(.545, .79, .024):
        m.box((-.45, y, 0), (.25, .007, .25), P, chamfer=.003)
    m.box((-.45, .86, 0), (.27, .08, .27), P, chamfer=.014)
    m.box((-.45, .93, 0), (.2, .07, .21), P, chamfer=.028)
    for x in (-.52, -.38):
        for z in (-.07, .07):
            m.bolt((x, .963, z), (0, 1, 0), .009)
    # Injection pump on the crankcase's operator side, its steel pipe up to the injector.
    m.box((-.34, .47, -.205), (.08, .1, .05), P, chamfer=.008)
    m.tube([(-.34, .52, -.215), (-.34, .6, -.23), (-.4, .8, -.22), (-.42, .86, -.13)], .004, "steel_bare", 5)
    # The flywheel fan's cowling at the -x end, ducted over the barrel; a guard of rings and spokes over the intake.
    fan = np.array((-.7, .4, 0))
    m.lathe([(0, 0), (.28, .0), (.3, .15), (.3, .85), (.28, 1), (0, 1)], fan + (.04, 0, 0), fan - (.1, 0, 0), D, 24)
    m.box((-.66, .64, 0), (.16, .44, .32), D, chamfer=.03)
    m.box((-.6, .835, 0), (.28, .07, .3), D, chamfer=.025)
    face = fan - (.1, 0, 0)
    for r in (.09, .15, .21, .26):
        m.tube([face + (-.003, math.sin(a) * r, math.cos(a) * r) for a in np.linspace(0, 2 * math.pi, 25)], .004, "steel_bare", 5)
    for a in np.arange(8) * math.pi / 4:
        m.tube([face + (-.003, math.sin(a) * .05, math.cos(a) * .05), face + (-.003, math.sin(a) * .27, math.cos(a) * .27)], .004, "steel_bare", 5)
    # Recoil starter: a domed cup on the fan's face, its cord out of a guide at the bottom to the T-handle, hanging ready.
    m.lathe([(.075, 0), (.08, .25), (.072, .7), (.04, .95), (0, 1)], face + (.004, 0, 0), face - (.075, 0, 0), P, 18)
    for a in np.arange(3) * 2 * math.pi / 3 + .4:
        m.bolt(face - (.022, 0, 0) + (0, math.sin(a) * .07, math.cos(a) * .07), (-1, 0, 0), .006)
    guide = face + (-.05, -.075, 0)
    m.cyl(guide + (.03, 0, 0), guide - (.012, 0, 0), .012, "steel_bare", 8)
    handle = guide + (-.04, -.045, 0)
    m.tube([guide - (.01, 0, 0), handle + (.004, .013, 0)], .0025, "rubber", 4)
    m.lathe([(.012, 0), (.015, .15), (.015, .85), (.012, 1)], handle + (0, 0, -.06), handle + (0, 0, .06), "rubber", 10)
    m.hook("pullcord", handle - (.01, 0, 0))
    # Air cleaner: an oil-bath canister on the operator's side of the head, on a bracket, hosed in.
    m.lathe([(0, 0), (.07, .02), (.075, .1), (.075, .8), (.07, .95), (0, 1)], (-.4, .79, -.25), (-.4, 1.0, -.25), P, 18)
    m.lathe([(.02, 0), (.035, .3), (.035, 1)], (-.4, .995, -.25), (-.4, 1.03, -.25), "steel_bare", 10)
    m.beam((-.4, .81, -.13), (-.4, .81, -.2), .06, .012, P, up=(0, 1, 0), chamfer=.003)
    m.tube([(-.4, .9, -.18), (-.42, .9, -.15), (-.45, .88, -.13)], .025, "rubber", 8)
    # Bell housing and the alternator: a drum with a vent band at each end and a grilled end cover, on two feet.
    m.lathe([(.16, 0), (.2, .55), (.205, 1)], (-.26, .36, 0), (-.08, .36, 0), P, 22)
    m.lathe([(.205, 0), (.2, .02), (.2, .98), (.205, 1)], (-.08, .36, 0), (.46, .36, 0), P, 24)
    for x0 in (-.05, .38):
        for a in np.arange(14) * 2 * math.pi / 14:
            c = np.array((x0 + .025, .36 + math.sin(a) * .199, math.cos(a) * .199))
            m.beam(c - (.022, 0, 0), c + (.022, 0, 0), .014, .004, "void", up=(0, math.sin(a), math.cos(a)), chamfer=.001)
    m.lathe([(.2, 0), (.19, .4), (.14, .8), (0, 1)], (.459, .36, 0), (.54, .36, 0), P, 22)
    for k in range(6):
        m.tube([(.522, .36 + .03 * (k - 2.5), -.09), (.522, .36 + .03 * (k - 2.5), .09)], .005, "steel_bare", 5)
    for x in (.08, .44):
        m.box((x, .2, 0), (.06, .12, .36), P, chamfer=.008)
    # Day tank frame: two inverted U's of square tube on the skid, cross bars under the tank and the panel.
    for x in (.02, .5):
        for z in (-.245, .245):
            m.beam((x, .1, z), (x, .87, z), .03, .03, D, chamfer=.003)
        m.beam((x, .855, -.26), (x, .855, .26), .03, .03, D, chamfer=.003)
    for z in (-.245, .245):
        m.beam((.005, .855, z), (.515, .855, z), .03, .03, D, chamfer=.003)
    m.beam((.005, .58, -.245), (.515, .58, -.245), .03, .03, D, chamfer=.003)
    # The tank: strapped down on the frame; filler and its decal on top, the gauge on the operator's face.
    T0, T1 = .87, 1.07
    m.box((.26, (T0 + T1) / 2, 0), (.54, T1 - T0, .5), P, chamfer=.03)
    for x in (.08, .44):
        m.beam((x, T1 + .003, -.256), (x, T1 + .003, .256), .035, .006, D, up=(0, 1, 0), chamfer=.002)
        for z in (-.253, .253):
            m.beam((x, T1 + .003, z), (x, T0 - .01, z), .035, .006, D, up=(0, 0, 1 if z > 0 else -1), chamfer=.002)
    filler = np.array((.42, T1, .12))
    m.lathe([(.04, 0), (.04, .6), (.034, .7), (.034, 1)], filler - (0, .005, 0), filler + (0, .03, 0), "steel_bare", 16)
    m.lathe([(.046, 0), (.048, .3), (.046, .8), (.03, 1)], filler + (0, .028, 0), filler + (0, .05, 0), D, 16)
    m.tube([filler + (.03, .045, 0), filler + (.06, .045, 0), filler + (.07, .028, 0), filler + (.07, .002, 0)], .003, "steel_bare", 4)
    m.poster("decal_diesel", (.2, T1 + .0012, .12), (-1, 0, 0), (0, 0, 1), .14, .053, density=2)
    # The fuel gauge: a 70 mm dial in a bright bezel on the tank's operator face; the game hangs the needle at the hook.
    g = np.array((.15, .97, -.25))
    m.lathe([(.0, 0), (.044, 0), (.046, .3), (.044, .8), (.038, 1)], g + (0, 0, .004), g - (0, 0, .014), "chrome", 24)
    m.poster("dial_fuel", g - (0, 0, .009), (-1, 0, 0), (0, 1, 0), .062, .062, density=3)
    m.hook("gauge", g - (0, 0, .0105))
    # Fuel line: a tap under the tank, a hose down to the injection pump.
    tap = np.array((.04, T0, -.18))
    m.cyl(tap + (0, .006, 0), tap - (0, .03, 0), .009, "steel_bare", 8)
    m.beam(tap - (0, .012, 0), tap - (.04, .012, 0), .012, .006, "red", chamfer=.002)
    m.tube([tap - (0, .028, 0), tap + (-.08, -.2, -.02), (-.2, .6, -.21), (-.33, .5, -.225)], .007, "rubber", 6)
    # Control panel under the tank, facing the operator: data plate, voltmeter, breaker, run lamp, sockets; the output on its end.
    pc = np.array((.26, .72, -.165))
    m.box(pc, (.42, .25, .13), P, chamfer=.012)
    m.box(pc - (0, 0, .066), (.39, .22, .006), P, chamfer=.003)
    fz = pc[2] - .069
    m.poster("plate_generator", (pc[0] - .1, pc[1] + .04, fz - .0008), (-1, 0, 0), (0, 1, 0), .11, .06, density=3)
    vm = np.array((pc[0] + .09, pc[1] + .05, fz))
    m.lathe([(0, 0), (.032, 0), (.033, .4), (.03, 1)], vm + (0, 0, .001), vm - (0, 0, .01), "chrome", 18)
    m.poster("dial_volts", vm - (0, 0, .006), (-1, 0, 0), (0, 1, 0), .042, .042, density=3)
    m.box((pc[0] - .13, pc[1] - .07, fz - .009), (.04, .05, .02), "rubber", chamfer=.004)
    m.beam((pc[0] - .13, pc[1] - .07, fz - .018), (pc[0] - .13, pc[1] - .05, fz - .032), .008, .008, "steel_bare", chamfer=.002)
    m.lathe([(0, 0), (.012, 0), (.012, .5), (.008, 1)], (pc[0] - .06, pc[1] - .07, fz + .001), (pc[0] - .06, pc[1] - .07, fz - .015), "red", 10)
    for x in (pc[0] + .03, pc[0] + .12):
        so = np.array((x, pc[1] - .065, fz + .001))
        m.lathe([(0, 0), (.03, 0), (.032, .5), (.03, 1)], so, so - (0, 0, .025), "rubber", 14)
        m.cyl(so - (0, 0, .0235), so - (0, 0, .0255), .0298, "void", 14)
    out = np.array((pc[0] + .21, pc[1] - .02, pc[2]))
    m.lathe([(.03, 0), (.032, .3), (.028, .7), (.022, 1)], out - (.002, 0, 0), out + (.05, 0, 0), "rubber", 14)
    m.hook("cable_out", out + (.06, 0, 0))
    m.tube([(pc[0] - .12, pc[1] - .12, pc[2] + .02), (pc[0] - .12, .59, .0), (.2, .555, .0)], .012, "rubber", 6)
    # Exhaust on the far side: out of the head, down to a muffler slung off the frame, a tailpipe up with its rain flap.
    m.box((-.45, .86, .145), (.08, .06, .02), "soot_iron", chamfer=.004)
    m.tube([(-.45, .86, .145), (-.45, .84, .25), (-.3, .7, .33), (-.24, .68, .36)], .022, "steel_bare", 10)
    mu = np.array((-.24, .68, .36))
    m.lathe([(.02, 0), (.065, .08), (.068, .2), (.068, .8), (.065, .92), (.02, 1)], mu, mu + (.46, 0, 0), "soot_iron", 16)
    m.beam((.02, .749, .36), (.02, .749, .235), .03, .006, "steel_bare", up=(0, 1, 0), chamfer=.002)
    m.beam((.02, .752, .36), (.02, .62, .36), .03, .006, "steel_bare", up=(0, 0, 1), chamfer=.002)
    tail = mu + (.46, 0, 0)
    m.tube([tail, tail + (.06, 0, 0), tail + (.08, .06, 0), tail + (.08, .44, 0)], .02, "steel_bare", 10)
    m.beam(tail + (.08, .44, .0), tail + (.08, .455, -.045), .045, .004, "steel_bare", up=(1, 0, 0), chamfer=.001)
    m.hook("exhaust", tail + (.08, .7, 0))
    m.collide_box(0, 0, .84, .4, 0, 1.12, tag="generator")
    m.radius = 1.8
    return m


SHOT_M = [((22, 1.7, 18), (0, 12, 0), 26), ((5, 1.7, 7), (0, 7, 0), 30)]
SHOT_H = [((4.2, 1.7, 7.5), (0, 1.3, 0), 34), ((-4.5, 1.7, 5.5), (-.5, 1.3, 1), 36)]
SHOT_G = [((1.4, 1.5, -2.2), (0, .6, 0), 40), ((-2.4, 1.3, 1.8), (0, .6, 0), 40)]
ASSETS = {"mast": (mast, SHOT_M), "hut": (hut, SHOT_H), "generator": (generator, SHOT_G)}
