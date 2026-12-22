"""Relay station: lattice mast with guy wires, concrete hut, diesel generator."""
import math

import numpy as np

import parts_buildings as pb
from kit import Model, poster_material, rot_y, ROOT, norm
import os

ART = os.path.join(ROOT, "assets/world-v2/art")


def plate(m, ring, out, mat, t=.006, both=True):
    """A flat steel plate with a polygonal outline `ring` (world points, in one plane) `t` thick towards `out`."""
    out = norm(out)
    ring = [np.asarray(q, float) for q in ring]
    centre = sum(ring) / len(ring)
    ax = norm(ring[1] - ring[0])
    ay = norm(np.cross(out, ax))
    two = lambda q: (float((q - centre) @ ax), float((q - centre) @ ay))
    g = pb.Mesh()
    g.face([q + out * t for q in ring], out, [two(q) for q in ring])
    if both:
        g.face(ring, -out, [two(q) for q in ring])
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        e = b - a
        n = norm(np.cross(e, out))
        if n @ (a + b - 2 * centre) < 0:
            n = -n
        length = float(np.linalg.norm(e))
        g.face([a, b, b + out * t, a + out * t], n, [(0, 0), (length, 0), (length, t), (0, t)])
    g.emit(m, mat, .6)


def flat(m, a, b, w, t, mat, up):
    """A flat bar: four faces and no caps, for gratings and tray rungs whose ends are housed."""
    pb.poly_sweep(m, mat, a, b, [(-w / 2, -t / 2), (w / 2, -t / 2), (w / 2, t / 2), (-w / 2, t / 2)], up, density=.5)


def dish(m, centre, axis, radius, depth, inner, outer, sides=24, rings=4):
    """A parabolic reflector: the painted face looking along `axis`, the back behind it, a rolled rim between."""
    centre, axis = np.asarray(centre, float), norm(axis)
    x = norm(np.cross((0, 1, 0), axis))
    y = np.cross(axis, x)
    for mat, shift, facing in ((inner, 0.0, 1.0), (outer, -.016, -1.0)):
        verts, normals, uvs, faces = [], [], [], []
        for j in range(rings + 1):
            f = j / rings
            r = radius * f
            for i in range(sides + 1):
                a = i / sides * 2 * math.pi
                radial = x * math.cos(a) + y * math.sin(a)
                verts.append(centre + radial * r + axis * (depth * f * f + shift))
                normals.append(norm(axis - radial * (2 * depth * f / radius)) * facing)
                uvs.append((radial @ x * r, radial @ y * r))
        for j in range(rings):
            for i in range(sides):
                a = j * (sides + 1) + i
                faces.append((a, a + 1, a + sides + 2, a + sides + 1) if j else (a, a + sides + 2, a + sides + 1))
        pb.add(m, mat, verts, normals, uvs, faces)
    lip = [centre + (x * math.cos(a) + y * math.sin(a)) * radius + axis * (depth - .008) for a in np.linspace(0, 2 * math.pi, sides + 1)]
    m.tube(lip, .016, outer, 6)


def leg_radius(y):
    return .055 - .022 * y / 34.0


def mast():
    m = Model("mast", tex=512, seed=21, tiled=True)
    m.crevice_dirt = 0                   # shade stays in the occlusion channel (see tiled.mask_material)
    rng = m.rng
    H, sections = 34.0, 17
    R0, R1 = .95, .34
    bolts_ = []

    def leg(i, y):
        t = y / H
        r = R0 + (R1 - R0) * t
        a = i * 2 * math.pi / 3 + .5
        return np.array((math.cos(a) * r, y, math.sin(a) * r))

    band_of = lambda s: "mast_red" if (s // 2) % 2 else "mast_white"
    # Concrete plinth with bolted feet.
    pb.rounded_box(m, (0, .15, 0), (1.55, .17, 1.55), .035, "cast", noise=.008, scale=5, faces=(0, 1, 2, 4, 5), div=6)
    m.collide_box(0, 0, 1.55, 1.55, 0, .3, tag="mast plinth")
    for i in range(3):
        p = leg(i, .32)
        pb.rounded_box(m, p + (0, .016, 0), (.22, .02, .22), .006, "rust_iron", div=1)
        for dx_, dz_ in ((-.16, -.16), (.16, -.16), (-.16, .16), (.16, .16)):
            q = p + (dx_, .036, dz_)
            m.cyl(q, q + (0, .085, 0), .012, "iron", 8)
            pb.lathe(m, [(.026, 0), (.026, 1)], q, q + (0, .024, 0), "rust_iron", 6, flat=True)
        pb.lathe(m, [(.13, 0), (.13, 1)], p + (0, .036, 0), p + (0, .066, 0), "rust_iron", 16)
        for a in np.arange(6) * math.pi / 3:
            bolts_.append((p + (math.cos(a) * .1, .066, math.sin(a) * .1), np.array((0, 1.0, 0))))
        for a in np.arange(4) * math.pi / 2 + .5:
            d = np.array((math.cos(a), 0, math.sin(a)))
            plate(m, [p + d * .05 + (0, .066, 0), p + d * .125 + (0, .066, 0), p + d * .056 + (0, .25, 0)], np.cross(d, (0, 1, 0)), "rust_iron")
        m.collide_post(p[0], p[2], p[0], p[2], .1, 0, H, "mast leg")
    # The lattice: tube legs in painted bands, angle-iron bracing bolted to plates at every node.
    for s in range(sections):
        y0, y1 = s * 2.0, (s + 1) * 2.0
        y0 = max(y0, .3)
        band = band_of(s)
        for i in range(3):
            m.tube([leg(i, y0), leg(i, y1)], leg_radius(y1), band, 10)
            if s and s % 2 == 0:
                # a flanged, bolted joint between lengths of tube
                c = leg(i, y0 - .16 if y0 > 1 else y0)
                r = leg_radius(c[1])
                for k in (0, 1):
                    pb.lathe(m, [(r * 2.0, 0), (r * 2.0, 1)], c + (0, k * .022 - .022, 0), c + (0, k * .022 - .004, 0), band, 12)
                for a in np.arange(6) * math.pi / 3 + .2:
                    q = c + (math.cos(a) * r * 1.6, 0, math.sin(a) * r * 1.6)
                    bolts_.append((q + (0, .018, 0), np.array((0, 1.0, 0))))
        for i in range(3):
            j = (i + 1) % 3
            a, b = leg(i, y0), leg(j, y0)
            mid = (a + b) / 2
            out = norm((mid[0], 0, mid[2]))
            top_a, top_b = leg(j, y1), leg(i, y1)
            pb.angle(m, a + out * .012, b + out * .012, f=.042, t=.005, mat=band, up=(0, 1, 0), turn=s % 2)
            pb.angle(m, a + out * .024 + (0, .04, 0), top_a + out * .024 - (0, .04, 0), f=.036, t=.004, mat=band, up=out)
            pb.angle(m, b - out * .012 + (0, .04, 0), top_b - out * .012 - (0, .04, 0), f=.036, t=.004, mat=band, up=out, turn=2)
            cross = (a + b + top_a + top_b) / 4
            bolts_.append((cross + out * .03, out))
    for k in range(sections + 1):
        y = max(k * 2.0, .42)
        band = band_of(min(k, sections - 1))
        for i in range(3):
            for j in ((i + 1) % 3, (i + 2) % 3):
                p = leg(i, y)
                u = norm(leg(j, y) - p)
                out = norm((leg(i, y) + leg(j, y)) * (.5, 0, .5))
                p = p + out * .03
                v = np.array((0, 1.0, 0))
                lo, hi = (-.04 if k == 0 else -.13), (.04 if k == sections else .13)
                plate(m, [p + v * lo, p + u * .17 + v * lo * .35, p + u * .17 + v * hi * .35, p + v * hi], out, band, both=False)
                bolts_.append((p + u * .11 + v * (.028 if k < sections else -.028) + out * .006, out))
    # The ladder up one leg: flat rails, round rungs, stand-offs every metre and a half.
    d = np.array((math.cos(.5), 0, math.sin(.5)))
    t = np.array((-d[2], 0, d[0]))
    p0, p1 = leg(0, .34), leg(0, H)
    for s_ in (-1, 1):
        pb.angle(m, p0 + d * .28 + t * s_ * .18, p1 + d * .28 + t * s_ * .18, f=.038, t=.005, mat="galv", up=d, turn=1 if s_ > 0 else 0)
    y = .62
    while y < H - .1:
        p = leg(0, y)
        m.tube([p + d * .28 - t * .18, p + d * .28 + t * .18], .011, "galv", 5)
        y += .32
    for y in np.arange(1.0, H, 1.5):
        pl = leg(0, y)
        for s_ in (-1, 1):
            q = pl + d * .28 + t * s_ * .19
            pb.angle(m, pl + d * .02, q, f=.03, t=.004, mat="galv", up=(0, 1, 0))
            bolts_.append((q + t * s_ * .008, t * s_))
        pb.lathe(m, [(leg_radius(y) * 1.35, 0), (leg_radius(y) * 1.35, 1)], pl - (0, .025, 0), pl + (0, .025, 0), "galv", 10)
    # The cable tray up another leg, three coax runs clipped into it and on down to the ground.
    ang = 2 * math.pi / 3 + .5
    d1 = np.array((math.cos(ang), 0, math.sin(ang)))
    t1 = np.array((-d1[2], 0, d1[0]))
    for s_ in (-1, 1):
        pb.angle(m, leg(1, .4) + d1 * .11 + t1 * s_ * .075, leg(1, 31.2) + d1 * .11 + t1 * s_ * .075, f=.022, t=.003, mat="galv", up=d1)
    ys = np.arange(.7, 31.2, .75)
    for y in ys:
        p = leg(1, y) + d1 * .105
        flat(m, p - t1 * .085, p + t1 * .085, .03, .006, "galv", d1)
        flat(m, leg(1, y) + d1 * .03, p, .018, .01, "galv", (0, 1, 0))
    for k, (off, top) in enumerate(((-.045, 31.2), (0.0, 27.0), (.045, 23.5))):
        pts = [leg(1, top) + d1 * .16 + t1 * off]
        yy = top - .4
        i_ = 0
        while yy > .9:
            sway = .006 * math.sin(i_ * 2.3 + k * 2)
            pts.append(leg(1, yy) + d1 * (.128 + (i_ % 2) * .012) + t1 * (off + sway))
            yy -= 2.25
            i_ += 1
        foot = leg(1, .34)
        pts += [foot + d1 * .14 + t1 * off + (0, .3, 0), foot + d1 * .3 + t1 * off * 2 + (0, .02, 0),
                d1 * 1.6 + t1 * off * 3 + (0, .34, 0), d1 * 1.75 + t1 * off * 4 + (0, .02, 0)]
        m.tube(pts, .016, "rubber", 6)
    mast_platform(m, rng, leg, d, bolts_)
    mast_antennas(m, rng, leg, H, bolts_)
    # The ladder is climbable up to the service platform.
    lad = d * 1.23
    m.ladder((lad[0], 0, lad[2]), (lad[0], 20.02, lad[2]), (d[0] * .55, 20.02, d[2] * .55), .36)
    m.collide_box(0, 0, .72, .72, 19.88, 20.02, tag="mast platform")
    for k in range(8):
        a_ = k * math.pi / 4
        m.collide_post(math.cos(a_) * .92, math.sin(a_) * .92, math.cos(a_ + math.pi / 4) * .92, math.sin(a_ + math.pi / 4) * .92, .03, 20.0, 21.0, "platform rail")
    # Guy wires to anchor blocks, each drawn tight by a turnbuckle.
    for i in range(3):
        a = i * 2 * math.pi / 3 + 1.55
        anchor = np.array((math.cos(a) * 15.5, .72, math.sin(a) * 15.5))
        pb.rounded_box(m, (anchor[0], .3, anchor[2]), (.55, .39, .55), .05, "cast", noise=.012, scale=6, yaw=-a, faces=(0, 1, 2, 4, 5), div=4)
        m.collide_box(float(anchor[0]), float(anchor[2]), .58, .58, 0, .72, yaw=-a, tag="guy anchor")
        inward = np.array((-math.cos(a), 0, -math.sin(a)))
        side = np.array((-inward[2], 0, inward[0]))
        pb.rounded_box(m, anchor - (0, .022, 0), (.2, .012, .2), .004, "rust_iron", yaw=-a, div=1)
        for sx_ in (-.14, .14):
            for sz_ in (-.14, .14):
                bolts_.append((anchor + inward * sx_ + side * sz_ + (0, -.01, 0), np.array((0, 1.0, 0))))
        for h, off in ((14.0, .08), (28.0, -.08)):
            top = leg(i, h)
            foot = anchor + side * off * 1.4 + (0, .1, 0)
            run = norm(top - foot)
            plate(m, [foot - inward * .06 - (0, .11, 0), foot + inward * .06 - (0, .11, 0), foot + run * .045, foot - run * .045], side, "rust_iron", .012)
            a0, a1 = foot + run * .07, foot + run * .42
            pb.lathe(m, [(.011, 0), (.011, 1)], foot - run * .01, a0 + run * .04, "iron", 8)
            for s_ in (-1, 1):
                m.tube([a0 + side * s_ * .004, a0 + run * .06 + side * s_ * .028, a1 - run * .06 + side * s_ * .028, a1 + side * s_ * .004], .008, "rust_iron", 6)
            pb.lathe(m, [(.011, 0), (.011, 1)], a1 - run * .04, a1 + run * .1, "iron", 8)
            for q in (a0 + run * .06, a1 - run * .06):
                pb.lathe(m, [(.017, 0), (.017, 1)], q - run * .014, q + run * .014, "iron", 6, flat=True)
            thimble = a1 + run * .1
            m.tube([thimble - run * .02, thimble + side * .022 + run * .02, thimble + run * .075, thimble - side * .022 + run * .02, thimble - run * .02], .007, "galv", 5)
            m.density = .3
            m.wire(top, thimble + run * .06, .12, .008, "galv", 14)
            m.density = 1
            m.cyl(thimble + run * .09, thimble + run * .2, .015, "iron", 8)        # the pressed ferrule
            out = norm((top[0], 0, top[2]))
            plate(m, [top + out * .02 - (0, .06, 0), top + out * .1, top + out * .02 + (0, .06, 0)], np.cross(out, (0, 1, 0)), "rust_iron", .01)
            pb.lathe(m, [(leg_radius(h) * 1.5, 0), (leg_radius(h) * 1.5, 1)], top - (0, .045, 0), top + (0, .045, 0), "rust_iron", 12)
    pb.bolts(m, bolts_, r=.012, mat="rust_iron")
    m.radius = 20
    return m


def mast_platform(m, rng, leg, d, bolts_):
    """The service platform at twenty metres: bar grating in an angle frame, a toe board and two rails, braced to the legs."""
    Y, R = 20.02, .92
    ring = [np.array((math.cos(k * math.pi / 4) * R, Y - .022, math.sin(k * math.pi / 4) * R)) for k in range(8)]
    t = np.array((-d[2], 0, d[0]))

    def inside(z):
        """The octagon's x extent at z."""
        a = R * math.cos(math.pi / 8)
        k = a * math.sqrt(2)
        return max(0.0, min(R - abs(z) * (math.sqrt(2) - 1), k - abs(z), R))
    for z in np.arange(-R + .05, R - .03, .062):
        hi = inside(z)
        spans = [(-hi, hi)]
        # the hatch the ladder comes up through
        cut = []
        for x0, x1 in spans:
            xs = np.linspace(x0, x1, 80)
            keep = [x for x in xs if not (np.array((x, 0, z)) @ d > .55 and abs(np.array((x, 0, z)) @ t) < .25)]
            run = []
            for x in keep:
                if run and x - run[-1][1] < (x1 - x0) / 79 * 1.5:
                    run[-1][1] = x
                else:
                    run.append([x, x])
            cut += [(a, b) for a, b in run if b - a > .06]
        for x0, x1 in cut:
            flat(m, (x0, Y - .016, z), (x1, Y - .016, z), .008, .032, "galv", (0, 1, 0))
    for x in (-.55, -.18, .18):
        hz = min(R - .05, R - .02 - abs(x) * .4)
        pb.angle(m, (x, Y - .052, -hz), (x, Y - .052, hz), f=.04, t=.004, mat="galv", up=(0, 1, 0))
    for k in range(8):
        a, b = ring[k], ring[(k + 1) % 8]
        out = norm((a + b) * (.5, 0, .5))
        pb.angle(m, a - (0, .012, 0), b - (0, .012, 0), f=.055, t=.005, mat="galv", up=(0, 1, 0))
        plate(m, [a + (0, .03, 0), b + (0, .03, 0), b + (0, .13, 0), a + (0, .13, 0)], out, "galv", .004)
        post = a * (1, 0, 1) + (0, Y - .06, 0)
        pb.angle(m, post, post + (0, 1.04, 0), f=.038, t=.004, mat="galv", up=-norm(a * (1, 0, 1)))
        bolts_.append((a + norm(a * (1, 0, 1)) * .02 + (0, -.012, 0), norm(a * (1, 0, 1))))
        for hh, r_ in ((.98, .021), (.5, .015)):
            m.tube([a * (1, 0, 1) + (0, Y + hh, 0), b * (1, 0, 1) + (0, Y + hh, 0)], r_, "galv", 8)
    for i in range(3):
        foot = leg(i, Y - 1.1)
        out = norm((foot[0], 0, foot[2]))
        end = out * (R - .06) + (0, Y - .05, 0)
        pb.angle(m, foot, end, f=.045, t=.005, mat="galv", up=(0, 1, 0))
        pb.angle(m, leg(i, Y - .05), end, f=.045, t=.005, mat="galv", up=(0, 1, 0))
        bolts_.append((foot + out * .03, out))


def mast_antennas(m, rng, leg, H, bolts_):
    """Three dishes on pipe mounts clamped to the legs, the top plate, the whip and its cross-arms, the aircraft light."""
    for i, (y, which, d_) in enumerate(((31.5, 1, .9), (27.0, 2, 1.1), (23.5, 1, .8))):
        ang = which * 2 * math.pi / 3 + .5
        out = np.array((math.cos(ang), 0, math.sin(ang)))
        side = np.array((-out[2], 0, out[0]))
        lp = leg(which, y)
        c = lp + out * .36
        r = d_ * .72
        dish(m, c, out, r, r * .34, "mast_white", "galv")
        # hub and back ribs on the reflector
        pb.lathe(m, [(.1, 0), (.11, .7), (.06, 1)], c - out * .1, c - out * .01, "galv", 14)
        for a in np.arange(4) * math.pi / 2 + .7:
            radial = side * math.cos(a) + np.array((0, 1.0, 0)) * math.sin(a)
            m.beam(c - out * .06 + radial * .08, c + radial * r * .8 + out * (r * .34 * .64 - .03), .025, .012, "galv", up=out, chamfer=.002)
        # the feed horn on three thin struts at the focus
        focus = c + out * (r * .72)
        for a in (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6):
            radial = side * math.cos(a) + np.array((0, 1.0, 0)) * math.sin(a)
            m.tube([c + radial * r * .96 + out * (r * .31), focus + radial * .03], .007, "galv", 5)
        pb.lathe(m, [(.02, 0), (.035, .2), (.04, .6), (.07, 1), (.062, 1)], focus + out * .08, focus - out * .06, "girder", 12)
        # the pipe mount, its two clamps round the leg and the yoke to the hub
        pipe = lp + out * .16
        m.cyl(pipe - (0, .38, 0), pipe + (0, .38, 0), .038, "galv", 10)
        for dy in (-.28, .28):
            q = leg(which, y + dy)
            grip = leg_radius(y + dy) + .004
            for s_ in (-1, 1):
                m.beam(q + side * s_ * grip - out * (grip + .006), q + out * .205 + side * s_ * grip, .012, .05, "rust_iron", up=(0, 1, 0), chamfer=.002)
                bolts_.append((q + out * .2 + side * s_ * (grip + .006), side * s_))
            m.beam(q - out * grip - side * (grip + .008), q - out * grip + side * (grip + .008), .012, .05, "rust_iron", up=(0, 1, 0), chamfer=.002)
        for dy in (-.09, .09):
            m.beam(pipe + (0, dy, 0), c - out * .07 + (0, dy, 0), .1, .014, "galv", up=(0, 1, 0), chamfer=.002)
        m.tube([focus - out * .06, c - out * .14 - (0, .1, 0), lp + out * .1 - (0, .5, 0), leg(1, y - .9) if which == 1 else lp - (0, .9, 0)], .012, "rubber", 5)
    # Top plate, whip antenna with its cross-arms, and the aircraft light in its guard.
    for i in range(3):
        m.beam(leg(i, H - .03), leg((i + 1) % 3, H - .03), .09, .02, "girder", up=(0, 1, 0), chamfer=.004)
    pb.lathe(m, [(0, 0), (.42, 0), (.44, .5), (.42, 1), (0, 1)], (0, H - .022, 0), (0, H + .015, 0), "girder", 20)
    for a in np.arange(6) * math.pi / 3:
        bolts_.append((np.array((math.cos(a) * .37, H + .015, math.sin(a) * .37)), np.array((0, 1.0, 0))))
    m.cyl((0, H, 0), (0, H + 3.2, 0), .028, "galv", 10)
    for h in (H + .3, H + 1.0):
        m.tube([(-.8, h, 0), (.8, h, 0)], .013, "galv", 6)
        for x in (-.78, -.4, .4, .78):
            m.tube([(x, h - .17, 0), (x, h + .17, 0)], .008, "galv", 5)
    for a in np.arange(3) * 2 * math.pi / 3 + 1.0:
        m.tube([(math.cos(a) * .36, H + .02, math.sin(a) * .36), (0, H + .95, 0)], .008, "galv", 5)
    pb.lathe(m, [(0, 0), (.1, 0), (.1, .7), (.07, 1), (0, 1)], (0, H + 3.19, 0), (0, H + 3.27, 0), "girder", 16)
    pb.lathe(m, [(.072, 0), (.086, .3), (.082, .7), (.05, .92), (0, 1)], (0, H + 3.27, 0), (0, H + 3.53, 0), "red", 16)
    for a in np.arange(4) * math.pi / 2:
        x, z = math.cos(a), math.sin(a)
        m.tube([(x * .098, H + 3.24, z * .098), (x * .105, H + 3.45, z * .105), (0, H + 3.575, 0)], .005, "iron", 4)
    m.hook("beacon", (0, H + 3.4, 0))


HW, HD, HH, HT = 2.2, 1.7, 2.75, .1         # the hut: wall centre lines, height, half the wall's thickness
BLOCK_COURSES = 14
DOOR_X, WINDOW_X = (-1.35, -.45), (.2, 1.1)
DOOR_TOP, SILL_Y, HEAD_Y = 2.25, 1.0, 2.05


def block_wall(m, rng, origin, along, out, length, openings, corner=None, chip=.12, arris=.006):
    """One face of a block wall from `origin` (its foot at u=0): courses of real blocks in running bond, cut round the
    openings [(u0, u1, y0, y1)]. `corner` is the face's parity at the quoins (which courses start with a long block)."""
    origin, along, out = (np.asarray(v, float) for v in (origin, along, out))
    up = np.array((0.0, 1.0, 0.0))
    module = HH / BLOCK_COURSES
    mats = ("cmu", "cmu_b", "cmu_damp")
    groups, filled = [pb.Mesh() for _ in mats], [0.0] * len(mats)
    for k in range(BLOCK_COURSES):
        y0 = k * module
        y1 = y0 + module - .01
        runs = []
        if corner is None:
            lead = .2 if k % 2 else .39
            tail = .39 if k % 2 else .2
        else:
            lead = tail = .39 if (k + corner) % 2 == 0 else .19
        inner = length - lead - tail - .02
        n = max(1, int(round((inner + .01) / .4)))
        each = (inner - (n - 1) * .01) / n
        runs.append((0.0, lead))
        u = lead + .01
        for _ in range(n):
            runs.append((u, u + each))
            u += each + .01
        runs.append((length - tail, length))
        for a, b in runs:
            parts = [(a, b)]
            for u0, u1, oy0, oy1 in openings:
                if y1 <= oy0 + .002 or y0 >= oy1 - .002:
                    continue
                parts = [q for p0, p1 in parts for q in ((p0, min(p1, u0)), (max(p0, u1), p1)) if q[1] - q[0] > .035]
            for p0, p1 in parts:
                # Corner blocks run a hair long: flush ends left a gap at the quoin, longer ones a fin.
                p0, p1 = (-.0015 if p0 <= .001 else p0), (length + .0015 if p1 >= length - .001 else p1)
                # Two batches of blocks, chosen at random, one a shade darker: neighbours differ as separate pours do. The
                # lowest courses outside stand in the splash and wick it up, so they have gone green in patches.
                i = int(rng.random() < .4)
                if corner is not None and rng.random() < (.75, .3, .04, 0)[min(k, 3)]:
                    i = 2
                pb.block_face(groups[i], m.rng, origin + along * p0 + up * y0, along, up, out, p1 - p0, y1 - y0,
                              chip=1.0 if rng.random() < chip else 0.0, jitter=.0028, ch=arris, uv=(filled[i], 0.0))
                filled[i] += p1 - p0 + .06
                if filled[i] > 1.6:                 # a few blocks to an atlas island, side by side in it
                    groups[i].emit(m, mats[i])
                    groups[i], filled[i] = pb.Mesh(), 0.0
    for i, mat in enumerate(mats):
        groups[i].emit(m, mat)


def slab_box(m, lo, hi, mat, faces=(0, 1, 2, 3, 4, 5), density=1.0):
    """A flat box with metric UVs on the chosen faces (0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z)."""
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    quads = [([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], (1, 0, 0), (z1 - z0, y1 - y0)),
             ([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], (-1, 0, 0), (z1 - z0, y1 - y0)),
             ([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], (0, 1, 0), (x1 - x0, z1 - z0)),
             ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0), (x1 - x0, z1 - z0)),
             ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1), (x1 - x0, y1 - y0)),
             ([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], (0, 0, -1), (x1 - x0, y1 - y0))]
    for i in faces:
        v, n, (w, h) = quads[i]
        ou, ov = m.rng.random() * 9, m.rng.random() * 9
        pb.add(m, mat, v, [n] * 4, [(ou, ov), (ou + w, ov), (ou + w, ov + h), (ou, ov + h)], [(0, 1, 2, 3)], density=density)


def block_walls(m, rng):
    """The four walls: blocks outside and in, the mortar bed behind them showing in every joint."""
    xo, zo = HW + HT, HD + HT
    xi, zi = HW - HT, HD - HT
    joint = .012
    door = lambda x0: (DOOR_X[0] - x0, DOOR_X[1] - x0, -1, DOOR_TOP + .2)
    win = lambda x0: (WINDOW_X[0] - x0, WINDOW_X[1] - x0, SILL_Y - .085, HEAD_Y + .2)
    lintel_cut = lambda x0: [(DOOR_X[0] - .2 - x0, DOOR_X[1] + .2 - x0, DOOR_TOP, DOOR_TOP + .2), (WINDOW_X[0] - .2 - x0, WINDOW_X[1] + .2 - x0, HEAD_Y, HEAD_Y + .2)]
    opening = lambda x0: [(DOOR_X[0] - x0, DOOR_X[1] - x0, -1, DOOR_TOP), (WINDOW_X[0] - x0, WINDOW_X[1] - x0, SILL_Y - .085, HEAD_Y)] + lintel_cut(x0)
    # outside
    block_wall(m, rng, (-xo, 0, zo), (1, 0, 0), (0, 0, 1), 2 * xo, opening(-xo), corner=0)
    block_wall(m, rng, (xo, 0, -zo), (-1, 0, 0), (0, 0, -1), 2 * xo, [], corner=0)
    block_wall(m, rng, (xo, 0, zo), (0, 0, -1), (1, 0, 0), 2 * zo, [], corner=1)
    block_wall(m, rng, (-xo, 0, -zo), (0, 0, 1), (-1, 0, 0), 2 * zo, [], corner=1)
    # inside, in the dim
    m.density = .6
    block_wall(m, rng, (xi, 0, zi), (-1, 0, 0), (0, 0, -1), 2 * xi,
               [(xi - x1, xi - x0, y0, y1) for x0, x1, y0, y1 in ((DOOR_X[0], DOOR_X[1], -1, DOOR_TOP), (WINDOW_X[0], WINDOW_X[1], SILL_Y - .085, HEAD_Y))], chip=.05, arris=0)
    block_wall(m, rng, (-xi, 0, -zi), (1, 0, 0), (0, 0, 1), 2 * xi, [], chip=.05, arris=0)
    block_wall(m, rng, (xi, 0, -zi), (0, 0, 1), (-1, 0, 0), 2 * zi, [], chip=.05, arris=0)
    block_wall(m, rng, (-xi, 0, zi), (0, 0, -1), (1, 0, 0), 2 * zi, [], chip=.05, arris=0)
    m.density = 1
    # mortar bed, recessed behind the faces
    a, b = xo - joint, zo - joint
    ai, bi = xi + joint, zi + joint
    for lo_x, hi_x, lo_y, hi_y in ((-a, DOOR_X[0], 0, HH), (DOOR_X[1], WINDOW_X[0], 0, HH), (WINDOW_X[1], a, 0, HH),
                                   (DOOR_X[0], DOOR_X[1], DOOR_TOP + .2, HH), (WINDOW_X[0], WINDOW_X[1], HEAD_Y + .2, HH),
                                   (WINDOW_X[0], WINDOW_X[1], 0, SILL_Y - .085)):
        slab_box(m, (lo_x, lo_y, bi), (hi_x, hi_y, b), "cmu_joint", faces=(4, 5), density=.35)
    slab_box(m, (-a, 0, -b), (a, HH, -bi), "cmu_joint", faces=(4, 5), density=.35)
    for x0, x1 in ((ai, a), (-a, -ai)):
        slab_box(m, (x0, 0, -b), (x1, HH, b), "cmu_joint", faces=(0, 1), density=.35)
    # the openings' reveals rendered in cement, precast lintels and the window's sill
    for x0, x1, top, foot in ((DOOR_X[0], DOOR_X[1], DOOR_TOP, .08), (WINDOW_X[0], WINDOW_X[1], HEAD_Y, SILL_Y - .01)):
        for x, side in ((x0, 1), (x1, -1)):
            pb.rounded_box(m, (x + side * .006, (top + foot) / 2, HD), (.008, (top - foot) / 2, HT - .001), .004, "cast", div=1)
        pb.rounded_box(m, ((x0 + x1) / 2, top + .1, HD), ((x1 - x0) / 2 + .2, .097, HT + .006), .008, "cast", noise=.0025, scale=11, div=3)
    pb.rounded_box(m, ((WINDOW_X[0] + WINDOW_X[1]) / 2, SILL_Y - .042, HD + .035), ((WINDOW_X[1] - WINDOW_X[0]) / 2 + .07, .042, HT + .045), .01, "cast",
                   noise=.003, div=4, tilt=(.1, 0))


def hut_roof(m, rng, screws):
    W, D, H = HW, HD, HH
    pb.rounded_box(m, (0, H + .08, 0), (W + .25, .08, D + .25), .012, "cast", noise=.002, scale=5, div=2)
    for z in (-D - .2, D + .2):                        # drip lips under the edges
        slab_box(m, (-W - .22, H - .018, z - .012), (W + .22, H + .002, z + .012), "cast")
    for x in (-W - .2, W + .2):
        slab_box(m, (x - .012, H - .018, -D - .2), (x + .012, H + .002, D + .2), "cast")
    for z in (-D - .2, D + .2):
        pb.rounded_box(m, (0, H + .25, z), (W + .25, .1, .05), .012, "cast", noise=.003, div=3, faces=(0, 1, 2, 4, 5))
        m.beam((-W - .27, H + .362, z), (W + .27, H + .362, z), .14, .012, "galv", up=(0, 1, 0), chamfer=.003, segs=5, warp=.006)
    for x in (-W - .2, W + .2):
        pb.rounded_box(m, (x, H + .25, 0), (.05, .1, D + .15), .012, "cast", noise=.003, div=2, faces=(0, 1, 2))
        m.beam((x, H + .362, -D - .25), (x, H + .362, D + .25), .14, .012, "galv", up=(0, 1, 0), chamfer=.003, segs=4, warp=.006)
    # felt laid in strips, lapped, with a patch or two
    y = H + .162
    for i, z in enumerate(np.arange(-D - .1, D + .1, .9)):
        slab_box(m, (-W - .14, y + i * .004, z - .02), (W + .14, y + i * .004 + .006, min(D + .14, z + .9)), "bitumen", faces=(0, 1, 2, 4, 5))
    for px, pz, w_, d_, a in ((-.9, .5, .7, .45, .12), (1.3, -.7, .5, .6, -.2)):
        top = y + int((pz + D + .1) / .9) * .004 + .006
        m.box((px, top + .003, pz), (w_, .006, d_), "bitumen", yaw=a, chamfer=.002)
    # the scupper through the parapet, its head and the downpipe taking the water away
    x = W + .26
    m.beam((W + .2, H + .19, -D + .3), (x + .06, H + .17, -D + .3), .12, .05, "galv", chamfer=.004)
    pb.lathe(m, [(.05, 0), (.09, .7), (.095, 1)], (W + .32, H - .02, -D + .3), (W + .32, H + .15, -D + .3), "galv", 12)
    m.tube([(W + .32, H - .02, -D + .3), (W + .32, H - .2, -D + .3), (W + .17, H - .35, -D + .3), (W + .17, .2, -D + .3), (W + .2, .1, -D + .3), (W + .45, .04, -D + .3)], .038, "galv", 10)
    for by in (2.25, 1.3, .45):
        m.beam((W + .1, by, -D + .3), (W + .215, by, -D + .3), .03, .09, "iron", up=(0, 1, 0), chamfer=.003)
        pb.lathe(m, [(.046, 0), (.046, 1)], (W + .17, by - .02, -D + .3), (W + .17, by + .02, -D + .3), "iron", 10)
        screws.append((np.array((W + .1001, by + .03, -D + .3)), np.array((1.0, 0, 0))))
    # vent pipe with its flashing and a mushroom cap on three legs
    m.cyl((.8, H + .15, -.3), (.8, H + .9, -.3), .1, "tin", 14)
    pb.lathe(m, [(.2, 0), (.19, .15), (.11, .8), (.105, 1)], (.8, H + .158, -.3), (.8, H + .27, -.3), "galv", 18)
    for a in np.arange(3) * 2 * math.pi / 3:
        p = np.array((.8 + math.cos(a) * .095, H + .84, -.3 + math.sin(a) * .095))
        m.beam(p, p + (0, .16, 0), .02, .004, "iron", up=(math.cos(a), 0, math.sin(a)), chamfer=.001)
    pb.lathe(m, [(0, 0), (.21, .08), (.17, .55), (.07, .9), (0, 1)], (.8, H + .97, -.3), (.8, H + 1.16, -.3), "tin", 18)


def window_and_door(m, rng, screws):
    W, D = HW, HD
    x0, x1 = WINDOW_X
    # the barred window: a steel frame in the reveal, bars bolted across the face, filthy glass the runtime glows behind
    for x in (x0 + .03, x1 - .03):
        m.beam((x, SILL_Y, D + .02), (x, HEAD_Y, D + .02), .05, .05, "girder", up=(0, 0, 1), chamfer=.004)
    for y in (SILL_Y + .03, HEAD_Y - .025):
        m.beam((x0 + .02, y, D + .02), (x1 - .02, y, D + .02), .05, .05, "girder", up=(0, 0, 1), chamfer=.004)
    cx = (x0 + x1) / 2
    m.beam((cx, SILL_Y + .05, D - .02), (cx, HEAD_Y - .045, D - .02), .03, .03, "girder", up=(0, 0, 1), chamfer=.003)
    m.beam((x0 + .05, 1.55, D - .02), (x1 - .05, 1.55, D - .02), .03, .03, "girder", up=(0, 0, 1), chamfer=.003)
    for x in np.arange(.27, 1.08, .16):
        m.tube([(x, SILL_Y + .005, D + .125), (x, HEAD_Y + .02, D + .125)], .0115, "iron", 6)
    for y in (1.06, 1.53, 1.98):
        m.beam((.15, y, D + .114), (1.15, y, D + .114), .045, .009, "iron", up=(0, 0, 1), chamfer=.002)
        for x in (.172, 1.128):
            screws.append((np.array((x, y, D + .119)), np.array((0, 0, 1.0))))
    for x in (.172, 1.128):
        for y in (1.06, 1.98):
            m.beam((x, y, D + .09), (x, y, D + .114), .025, .025, "iron", up=(0, 1, 0), chamfer=.002)
    m.box((.65, 1.52, D - .02), (.86, 1.03, .012), "glass", chamfer=.002)
    m.hook("window", (.65, 1.52, D - .2))
    # steel door frame, its hinge leaves, a fixed panel above the leaf, a worn threshold and a broken padlock hasp
    for x in (-1.37, -.43):
        m.beam((x, 0, D + .085), (x, 2.29, D + .085), .05, .08, "girder", up=(0, 0, 1), chamfer=.004)
        for y in (.25, 1.1, 1.95):
            screws.append((np.array((x, y, D + .126)), np.array((0, 0, 1.0))))
    m.beam((-1.4, 2.29, D + .085), (-.4, 2.29, D + .085), .06, .082, "girder", up=(0, 0, 1), chamfer=.004)
    m.beam((-1.345, 2.2, D + .08), (-.455, 2.2, D + .08), .11, .03, "olive", up=(0, 0, 1), chamfer=.004)
    for x in (-1.3, -.9, -.5):
        screws.append((np.array((x, 2.2, D + .096)), np.array((0, 0, 1.0))))
    m.door("door_steel", (-1.335, .03, D + .105), 0.0, -1.9, width=.84, height=2.1, thickness=.045, start=.45)
    m.beam((-1.36, .06, D - .02), (-.44, .06, D - .02), .22, .025, "girder", up=(0, 1, 0), chamfer=.004)
    m.beam((-.43, 1.18, D + .128), (-.36, 1.18, D + .128), .05, .006, "iron", up=(0, 0, 1), chamfer=.002)
    m.tube([(-.375, 1.2, D + .13), (-.375, 1.2, D + .165), (-.36, 1.17, D + .172), (-.352, 1.13, D + .16), (-.355, 1.1, D + .14)], .006, "iron", 6)
    # the hazard sign, on its plate
    m.box((-1.72, 1.62, D + .106), (.49, .37, .005), "galv", chamfer=.002)
    m.poster("sign_voltage", (-1.72, 1.62, D + .1095), (1, 0, 0), (0, 1, 0), .46, .34)
    for dx in (-.232, .232):
        for dy in (-.172, .172):
            screws.append((np.array((-1.72 + dx, 1.62 + dy, D + .11)), np.array((0, 0, 1.0))))


def fuse_box(m, rng, screws):
    """The fuse box on the outside wall: a steel cabinet, three ceramic fuse carriers in brass clips, the lid swung open."""
    fx, fy, fz = 1.72, 1.42, HD + .17
    back = HD + HT + .002
    d = fz + .07 - back
    slab_box(m, (fx - .26, fy - .36, back), (fx + .26, fy + .36, back + .012), "box_green")
    for x in (fx - .26, fx + .247):
        slab_box(m, (x, fy - .36, back + .012), (x + .013, fy + .36, back + d), "box_green")
    for y in (fy - .36, fy + .347):
        slab_box(m, (fx - .247, y, back + .012), (fx + .247, y + .013, back + d), "box_green")
    slab_box(m, (fx - .22, fy - .31, back + .012), (fx + .22, fy + .31, back + .022), "panel_grey", faces=(4,))
    for i in range(3):
        px = fx - .13 + i * .13
        pz = back + .048
        for y in (fy - .12, fy + .12):
            m.beam((px - .03, y, back + .022), (px + .03, y, back + .022), .045, .006, "brass_old", up=(0, 0, 1), chamfer=.001)
            for s in (-1, 1):
                m.beam((px + s * .019, y, back + .022), (px + s * .019, y, pz + .012), .004, .034, "brass_old", up=(0, 1, 0), chamfer=.001)
            screws.append((np.array((px, y - math.copysign(.03, y - fy), back + .023)), np.array((0, 0, 1.0))))
        m.cyl((px, fy - .11, pz), (px, fy + .11, pz), .024, "ceramic", 14)
        for y in (fy - .14, fy + .11):
            pb.lathe(m, [(.027, 0), (.029, .2), (.029, .8), (.027, 1)], (px, y, pz), (px, y + .03, pz), "brass_old", 14)
        m.tube([(px, fy + .15, back + .03), (px, fy + .24, back + .03), (fx + (i - 1) * .02, fy + .3, back + .03), (fx + (i - 1) * .02, fy + .36, back + .03)], .006, "rubber", 6)
        m.tube([(px, fy - .15, back + .03), (px, fy - .26, back + .03), (px - .02, fy - .34, back + .03)], .006, "rubber", 6)
    # lid hinged on the right edge, standing open, with a rolled rim
    a2 = math.radians(36)                       # swung well open, so the carriers show
    hxb, hzb = fx + .262, back + d
    dirn = np.array((math.cos(a2), 0, math.sin(a2)))
    nrm = np.array((math.sin(a2), 0, -math.cos(a2)))
    mid = np.array((hxb, fy, hzb)) + dirn * .262
    m.beam(mid - (0, .358, 0), mid + (0, .358, 0), .524, .008, "box_green", up=nrm, chamfer=.002)
    for t in (.008, .516):
        p = np.array((hxb, fy, hzb)) + dirn * t - nrm * .012
        m.beam(p - (0, .358, 0), p + (0, .358, 0), .016, .018, "box_green", up=nrm, chamfer=.002)
    for y in (fy - .35, fy + .35):
        a_ = np.array((hxb, y, hzb)) + dirn * .016 - nrm * .012
        m.beam(a_, a_ + dirn * .492, .018, .016, "box_green", up=nrm, chamfer=.002)
    m.beam(mid + dirn * .2 - nrm * .01 - (0, .03, 0), mid + dirn * .2 - nrm * .01 + (0, .03, 0), .03, .014, "iron", up=nrm, chamfer=.002)
    for dy in (-.25, .25):
        m.cyl((hxb, fy + dy - .04, hzb), (hxb, fy + dy + .04, hzb), .012, "iron", 8)
    m.hook("fusebox", (fx, fy, fz + .25))
    for dx in (-.23, .23):
        for dy in (-.33, .33):
            screws.append((np.array((fx + dx, fy + dy, back + .013)), np.array((0, 0, 1.0))))


def outside_services(m, rng, screws):
    W, D, H = HW, HD, HH
    fx, fy = 1.72, 1.42
    face = D + HT + .002
    # conduit from the box up and along the front wall, clipped, into a junction box by the corner
    m.tube([(fx, fy + .37, face + .04), (fx, H - .3, face + .03), (fx - .9, H - .3, face + .03), (-1.9, H - .3, face + .03), (-1.9, H - .1, face + .03)], .019, "galv", 8)
    pb.rounded_box(m, (-1.9, H - .08, face + .04), (.07, .07, .04), .012, "box_green", div=2)
    for x in np.arange(-1.7, fx, .85):
        m.beam((x, H - .3, face), (x, H - .3, face + .034), .05, .014, "iron", up=(1, 0, 0), chamfer=.002)
        pb.lathe(m, [(.022, 0), (.022, 1)], (x - .012, H - .3, face + .03), (x + .012, H - .3, face + .03), "iron", 8)
        screws.append((np.array((x, H - .3 + .032, face + .001)), np.array((0, 0, 1.0))))
        m.beam((x, H - .3 + .032, face - .001), (x, H - .3 + .016, face + .004), .03, .01, "iron", up=(0, 0, 1), chamfer=.002)
    # the electricity meter and its conduit on the back wall
    zb = -D - HT - .002
    pb.rounded_box(m, (-1.1, 1.5, zb - .065), (.17, .25, .065), .03, "box_green", div=2)
    pb.lathe(m, [(.115, 0), (.112, .5), (.095, 1)], (-1.1, 1.57, zb - .128), (-1.1, 1.57, zb - .155), "chrome", 24)
    m.poster("dial_volts", (-1.1, 1.57, zb - .1565), (-1, 0, 0), (0, 1, 0), .17, .17, density=2)
    pb.lathe(m, [(.096, 0), (.085, .5), (.05, .85), (0, 1)], (-1.1, 1.57, zb - .155), (-1.1, 1.57, zb - .19), "glass", 24)
    for y in (1.34, 1.33):
        screws.append((np.array((-1.2, y, zb - .131)), np.array((0, 0, -1.0))))
    m.tube([(-1.1, 1.25, zb - .05), (-1.1, .7, zb - .05), (-1.1, .08, zb - .05), (-1.1, -.02, zb - .05)], .022, "galv", 8)
    for y in (.35, .95):
        m.beam((-1.135, y, zb - .075), (-1.065, y, zb - .075), .025, .008, "iron", up=(0, 0, -1), chamfer=.002)
        screws.append((np.array((-1.13, y, zb - .079)), np.array((0, 0, -1.0))))
    # rear vent grille: a frame, angled louvres and the dark behind them
    cx, cy = .4, 2.14
    slab_box(m, (cx - .4, cy - .27, zb - .002), (cx + .4, cy + .27, zb), "cmu_joint", faces=(5,))
    for x in (cx - .42, cx + .42):
        m.beam((x, cy - .3, zb - .025), (x, cy + .3, zb - .025), .045, .05, "galv", up=(0, 0, -1), chamfer=.004)
    for y in (cy - .29, cy + .29):
        m.beam((cx - .42, y, zb - .025), (cx + .42, y, zb - .025), .045, .05, "galv", up=(0, 0, -1), chamfer=.004)
    for y in np.arange(cy - .23, cy + .25, .068):
        m.beam((cx - .41, y, zb - .025), (cx + .41, y, zb - .025), .062, .004, "galv", up=norm(np.array((0, .75, .66))), chamfer=.001)
    # cable run, lying across the ground toward the mast, in at a gland on the side wall
    delta = np.array((-10.0, 0, 6.0)) @ rot_y(.4)
    start = np.array((-W - HT - .02, .12, .4))
    pts = [start + (delta - start) * s * .92 + np.array((math.sin(s * 19) * .12, .02 + .04 * math.sin(s * 11) ** 2, math.cos(s * 13) * .14)) for s in np.linspace(0, 1, 28)]
    m.density = .3
    m.tube([start + (0, 1.3, 0), start + (-.05, .2, 0), start + (-.14, .04, .02)] + pts[1:], .028, "rubber", 8)
    m.density = 1
    pb.rounded_box(m, start + (.02, 1.36, 0), (.045, .08, .08), .015, "box_green", div=2)
    m.cyl(start + (.04, 1.3, 0), start + (-.035, 1.3, 0), .045, "iron", 10)
    for y in (.45, .9):
        m.beam(start + (.03, y, 0), start + (-.05, y, 0), .07, .012, "iron", up=(0, 1, 0), chamfer=.002)


def inside_the_hut(m, rng, screws):
    W, D = HW, HD
    wall = -D + HT
    pb.rounded_box(m, (0, .05, 0), (W - HT, .05, D - HT), .01, "cast", noise=.002, faces=(2, 4), div=3)
    # radio rack: a steel frame of front panels with knobs, meters, switches and handles
    z = -D + .61
    for x in (-1.71, -.89):
        for dz in (-D + .12, z - .01):
            m.beam((x, .1, dz), (x, 2.06, dz), .04, .04, "panel_grey", chamfer=.004)
        slab_box(m, (x - .006, .12, -D + .14), (x + .006, 2.0, z - .03), "panel_grey", faces=(0, 1))
    slab_box(m, (-1.73, 2.04, -D + .1), (-.87, 2.07, z + .01), "panel_grey")
    slab_box(m, (-1.69, .1, wall + .02), (-.91, 2.04, wall + .03), "panel_grey", faces=(4,))
    for i in range(6):
        y = .45 + i * .3
        if i == 4:
            continue                                                     # a panel pulled out and gone
        pb.rounded_box(m, (-1.3, y, z), (.39, .13, .012), .006, "panel_grey", faces=(0, 1, 2, 3, 4), div=1)
        for dx in (-.355, .355):
            for dy in (-.1, .1):
                screws.append((np.array((-1.3 + dx, y + dy, z + .013)), np.array((0, 0, 1.0))))
        for dx in (-.3, .3):
            m.tube([(-1.3 + dx, y - .07, z + .012), (-1.3 + dx, y - .07, z + .045), (-1.3 + dx, y + .07, z + .045), (-1.3 + dx, y + .07, z + .012)], .007, "chrome", 6)
        if i % 3 == 0:
            for k in range(4):
                c = np.array((-1.47 + k * .12, y - .02, z + .012))
                pb.lathe(m, [(.026, 0), (.024, .5), (.018, 1), (0, 1)], c, c + (0, 0, .03), "rubber", 9)
                m.beam(c + (0, .008, .0305), c + (0, .022, .0305), .004, .002, "paper_old", up=(0, 0, 1), chamfer=.0005)
        elif i % 3 == 1:
            for dx in (-.14, .12):
                c = np.array((-1.3 + dx, y, z + .012))
                pb.lathe(m, [(.062, 0), (.06, .4), (.052, 1)], c, c + (0, 0, .016), "chrome", 18)
                m.poster("dial_volts", c + (0, 0, .012), (1, 0, 0), (0, 1, 0), .095, .095, density=2)
        else:
            for k in range(6):
                c = np.array((-1.5 + k * .08, y - .03, z + .012))
                pb.lathe(m, [(.011, 0), (.009, .5), (0, 1)], c, c + (0, 0, .01), "brass_old", 8)
                m.beam(c + (0, 0, .008), c + (rng.uniform(-.004, .004), .026 * rng.choice((-1, 1)), .024), .006, .006, "chrome", chamfer=.001)
    m.hook("radio", (-1.3, 1.25, -D + .85))
    m.collide_box(-1.3, -D + .35, .42, .27, 0, 2.05, tag="radio rack")
    # desk with the transceiver, a microphone, the log and a mug
    for k, x in enumerate((.17, .39, .61, .83, 1.05, 1.27, 1.45)):
        w = .215 if k < 6 else .15
        m.beam((x, .758, -D + .14), (x, .758, -D + .86), w, .042, "wood_dark", up=(0, 1, 0), chamfer=.005, warp=.002, segs=2)
    for x in (.16, 1.44):
        for dz in (-D + .22, -D + .78):
            m.beam((x, .1, dz), (x, .74, dz), .045, .045, "girder", chamfer=.004)
        m.beam((x, .3, -D + .22), (x, .3, -D + .78), .03, .03, "girder", chamfer=.003)
        m.beam((x, .72, -D + .2), (x, .72, -D + .8), .02, .05, "girder", chamfer=.003)
    for dz in (-D + .22, -D + .78):
        m.beam((.14, .72, dz), (1.46, .72, dz), .02, .05, "girder", up=(0, 1, 0), chamfer=.003)
    pb.rounded_box(m, (1.0, .895, -D + .4), (.25, .115, .16), .018, "box_green", div=3)
    slab_box(m, (.78, .81, -D + .561), (1.22, .985, -D + .566), "panel_grey", faces=(4,))
    for k in range(5):
        c = np.array((.83 + k * .085, .845, -D + .566))
        pb.lathe(m, [(.022, 0), (.02, .5), (.015, 1), (0, 1)], c, c + (0, 0, .024), "rubber", 10)
    pb.lathe(m, [(.04, 0), (.038, .5), (.034, 1)], (.9, .94, -D + .566), (.9, .94, -D + .578), "chrome", 16)
    m.poster("dial_volts", (.9, .94, -D + .576), (1, 0, 0), (0, 1, 0), .064, .064, density=2)
    pb.lathe(m, [(.055, 0), (.05, .2), (.012, .4), (.012, 1)], (.45, .778, -D + .6), (.45, .9, -D + .58), "panel_grey", 12)
    pb.rounded_box(m, (.45, .925, -D + .585), (.028, .045, .026), .018, "rubber", div=1)
    m.tube([(.45, .79, -D + .62), (.55, .785, -D + .68), (.68, .79, -D + .6), (.76, .82, -D + .5)], .004, "rubber", 5)
    for k, (dx, a) in enumerate(((.0, .06), (.012, -.03))):
        m.box((.62 + dx, .783 + k * .007, -D + .42), (.22, .006, .3), "paper_old", yaw=a, chamfer=.001)
    pb.lathe(m, [(0, 0), (.035, 0), (.037, 1), (.033, 1), (.031, .12), (0, .1)], (1.36, .779, -D + .7), (1.36, .87, -D + .7), "ceramic", 14)
    m.tube([(1.398, .85, -D + .7), (1.42, .84, -D + .7), (1.418, .808, -D + .7), (1.395, .798, -D + .7)], .006, "ceramic", 6)
    m.collide_box(.8, -D + .5, .77, .38, 0, .8, tag="desk")
    # a shelf of spares on the end wall
    xw = W - HT
    m.beam((xw - .13, 1.62, -.95), (xw - .13, 1.62, .35), .24, .025, "wood", up=(0, 1, 0), chamfer=.004, segs=3, warp=.004)
    for zz in (-.82, .22):
        m.beam((xw - .24, 1.6, zz), (xw, 1.6, zz), .025, .02, "iron", up=(0, 1, 0), chamfer=.002)
        m.beam((xw - .2, 1.6, zz), (xw - .005, 1.42, zz), .02, .008, "iron", up=(0, 1, 0), chamfer=.002)
    for zz, h, r_, mat in ((-.75, .16, .06, "box_green"), (-.55, .12, .05, "iron"), (-.1, .2, .045, "ceramic"), (.12, .1, .07, "box_green")):
        m.cyl((xw - .13, 1.632, zz), (xw - .13, 1.632 + h, zz), r_, mat, 14)
    # a dead bulb on its conduit under the slab
    m.tube([(1.9, HH - .02, -.2), (.2, HH - .02, -.2), (.1, HH - .02, .0)], .011, "galv", 6)
    pb.lathe(m, [(.05, 0), (.045, .5), (.025, 1)], (.1, HH - .01, .0), (.1, HH - .07, .0), "ceramic", 12)
    pb.lathe(m, [(.022, 0), (.04, .5), (.035, .85), (0, 1)], (.1, HH - .07, .0), (.1, HH - .17, .0), "glass", 12)


def hut():
    poster_material("sign_voltage", os.path.join(ART, "sign_voltage.png"))
    poster_material("dial_volts", os.path.join(ART, "dial_volts.png"))
    m = Model("hut", tex=512, seed=33, tiled=True)
    m.indoor = .24                       # one door and one small window: a dim room
    m.crevice_dirt = 0                   # shade stays in the occlusion channel (see tiled.mask_material)
    rng = m.rng
    W, D, H = HW, HD, HH
    t = HT
    screws = []
    block_walls(m, rng)
    m.density = .6                       # the roof is seen from the lookout and the hill, not from arm's length
    hut_roof(m, rng, screws)
    m.density = 1
    window_and_door(m, rng, screws)
    fuse_box(m, rng, screws)
    outside_services(m, rng, screws)
    pb.rounded_box(m, (0, .055, D + .7), (.7, .065, .45), .018, "cast", noise=.006, scale=8, faces=(0, 1, 2, 4, 5), div=5)
    m.collide_box(0, D + .7, .7, .45, 0, .12, tag="door slab")
    m.density = .6                       # inside, in the dim
    inside_the_hut(m, rng, screws)
    m.density = 1
    pb.heads(m, screws, r=.007, mat="iron", proud=.6)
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
    m = Model("generator", tex=1024, seed=41, tiled=True)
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
