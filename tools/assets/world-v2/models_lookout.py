"""A timber fire lookout, with real stairs up to a cab above the canopy, in the shared library materials (tiled.py): squared,
checked timbers on concrete piers in bolted steel stirrups, braced with nailed boards and gusset plates; housed stair
treads on cleats; a lapped-board cab with its window frames, a corrugated iron hip roof on rafters and the old fire finder.
Every collider, the stairs and the fuse hook stay where the game expects them.
"""
import math

import numpy as np

import parts_buildings as pb
from kit import Model, norm

LEVEL = 2.4
FLIGHTS = 6
TOP = LEVEL * FLIGHTS
HALF = 2.05
C = 2.45                         # catwalk half-width
B = 1.85                         # cab half-width
# Braces are nailed onto the girts' outer faces, and the second of each cross onto the first.
BRACE = HALF + .185


def piers_and_legs(m, rng, bolts):
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * HALF, sz * HALF
            pb.rounded_box(m, (x, .225, z), (.31, .3, .31), .03, "cast", noise=.006, scale=9, faces=(0, 1, 2, 4, 5), div=2,
                           yaw=rng.uniform(-.03, .03))
            # Steel stirrups carry each leg clear of the wet concrete.
            for s in (-1, 1):
                m.beam((x + s * .107, .45, z), (x + s * .107, 1.0, z), .16, .012, "rust_iron", up=(s, 0, 0), chamfer=.002)
                for y in (.66, .8, .92):
                    bolts.append((np.array((x + s * .113, y, z)), np.array((s * 1.0, 0, 0))))
                m.beam((x + s * .107, .525, z - .09), (x + s * .107, .525, z + .09), .02, .06, "rust_iron", up=(0, 1, 0), chamfer=.003)
            pb.timber(m, (x, .53, z), (x, TOP + 2.3, z), .2, .2, "wood_grey", checks=5, wobble=.006, seg=.55, up=(0, 0, 1))
            m.collide_post(x, z, x, z, .14, 0, TOP + 2.3, "tower leg")
            # A splice two thirds up, strapped on two faces.
            y = 3 * LEVEL + 1.15
            for axis in (0, 1):
                d = np.array((sx, 0, 0.0)) if axis == 0 else np.array((0, 0, sz * 1.0))
                p = np.array((x, y, z)) + d * .106
                m.beam(p - (0, .28, 0), p + (0, .28, 0), .1, .01, "rust_iron", up=d, chamfer=.002)
                for dy in (-.2, -.07, .07, .2):
                    bolts.append((p + (0, dy, 0) + d * .005, d))


def gusset(m, bolts, p, u, v, out, size=.24):
    """A steel plate lapped over a joint and bolted through: square at the leg, its far corners cut off."""
    p, u, v, out = np.asarray(p, float), norm(u), norm(v), norm(out)
    t = .006
    w = size * .34                                 # the width of each arm past the joint
    ring = [p - u * .06 - v * .06, p + u * size - v * .06, p + u * size + v * (w - .06), p + u * (w - .06) + v * size,
            p - u * .06 + v * size]
    centre = sum(ring) / len(ring)
    g = pb.Mesh()
    two = lambda q: (float((q - p) @ u), float((q - p) @ v))
    g.face([q + out * t for q in ring], out, [two(q) for q in ring])
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        e = b - a
        n = norm(np.cross(e, out))
        if n @ (a + b - 2 * centre) < 0:
            n = -n
        length = float(np.linalg.norm(e))
        g.face([a, b, b + out * t, a + out * t], n, [(0, 0), (length, 0), (length, t), (0, t)])
    g.emit(m, "rust_iron")
    for a, b in ((.7, .05), (.05, .7), (.12, .12)):
        bolts.append((p + u * size * a + v * size * b + out * t, out))


def bracing(m, rng, bolts, nails):
    """Girts round each level and crossed braces on every face, bay by bay, with plates at the legs."""
    for k in range(FLIGHTS + 1):
        y = max(.8, k * LEVEL)
        for s in (-1, 1):
            # Keep the entire front ground bay open for the stair approach.
            if not (k == 0 and s == -1):
                pb.timber(m, (-HALF - .16, y, s * (HALF + .12)), (HALF + .16, y, s * (HALF + .12)), .08, .16, "wood_grey", checks=1,
                          wobble=.004, seg=1.1)
            pb.timber(m, (s * (HALF + .12), y, -HALF - .08), (s * (HALF + .12), y, HALF + .08), .08, .16, "wood_grey", checks=1,
                      wobble=.004, seg=1.1)
        for sx in (-1, 1):
            for sz in (-1, 1):
                up_ = (0, 1 if k < FLIGHTS else -1, 0)
                # The plate lies on whichever of the two braces reaches this corner: the first of a cross is nailed to
                # the girt, the second on top of the first, five centimetres further out.
                top = k == FLIGHTS
                front = HALF + (.26 if (sx < 0 if top else sx > 0) else .21)
                side_ = HALF + (.26 if ((sz < 0 if top else sz > 0) != (k == 2 and sx == 1)) else .21)
                if not (k == 0 and sz == -1):
                    gusset(m, bolts, (sx * (HALF - .01), y, sz * front), (-sx, 0, 0), up_, (0, 0, sz))
                gusset(m, bolts, (sx * side_, y, sz * (HALF - .01)), (0, 0, -sz), up_, (sx, 0, 0))
    for k in range(FLIGHTS):
        y0, y1 = max(.8, k * LEVEL), (k + 1) * LEVEL
        ym = (y0 + y1) / 2
        for s in (-1, 1):
            if not (k == 0 and s == -1):
                bolts.append((np.array((0, ym, s * (BRACE + .075))), np.array((0, 0, s * 1.0))))
            if not (k == 2 and s == 1):
                bolts.append((np.array((s * (BRACE + .075), ym, 0)), np.array((s * 1.0, 0, 0))))
        for s in (-1, 1):
            z = s * BRACE
            if not (k == 0 and s == -1):
                for j, (a, b) in enumerate((((-HALF, y0), (HALF, y1)), ((HALF, y0), (-HALF, y1)))):
                    zz = z + s * .05 * j
                    pb.timber(m, (a[0], a[1], zz), (b[0], b[1], zz), .12, .05, "wood_grey", up=(0, 0, 1), checks=1, ch=.008, wobble=.006, seg=1.4)
                    for p in ((a[0], a[1]), (b[0], b[1])):
                        nails.append((np.array((p[0] * .985, p[1] + (.03 if p[1] == y0 else -.03), zz + s * .026)), np.array((0, 0, s * 1.0))))
            if k == 2 and s == 1:
                # One cross gone, its stubs hanging from the nails.
                pb.timber(m, (s * BRACE, y0, -HALF), (s * BRACE, y0 + .42, -HALF + .6), .12, .05, "wood_grey", up=(1, 0, 0), checks=1, ch=.008)
                continue
            x = s * BRACE
            for j, (a, b) in enumerate((((y0, -HALF), (y1, HALF)), ((y0, HALF), (y1, -HALF)))):
                xx = x + s * .05 * j
                pb.timber(m, (xx, a[0], a[1]), (xx, b[0], b[1]), .12, .05, "wood_grey", up=(1, 0, 0), checks=1, ch=.008, wobble=.006, seg=1.4)


def stairs(m, rng, nails):
    risers, tread, RUN = 12, .26, 1.56
    for k in range(FLIGHTS):
        y0 = k * LEVEL
        side = -1 if k % 2 == 0 else 1
        x = side * .48
        d = 1 if k % 2 == 0 else -1
        z0 = -d * RUN
        for i in range(risers):
            y = y0 + (i + 1) * LEVEL / risers
            z = z0 + d * (i + .5) * tread
            droop = rng.uniform(-.004, .003)
            pb.timber(m, (x - .436, y - .022 + droop, z), (x + .436, y - .022 - droop, z), .245, .042, "wood", checks=1,
                      wobble=.002, seg=1.0, ch=.009)
            for sx in (-1, 1):
                # a cleat under each end, and two nails down through the tread
                m.beam((x + sx * .415, y - .068, z - .1), (x + sx * .415, y - .068, z + .1), .032, .05, "wood_dark", chamfer=.004)
                for dz in (-.06, .06):
                    nails.append((np.array((x + sx * .405, y - .001 + droop * sx * -1, z + dz)), np.array((0, 1.0, 0))))
            m.collide_box(x, z, .45, tread / 2 + .01, y - .12, y, tag="stair tread")
        z1 = z0 + d * risers * tread
        rise = LEVEL
        for sx in (-.46, .46):
            pb.timber(m, (x + sx, y0 + .02, z0), (x + sx, y0 + rise - .02, z1), .06, .2, "wood_dark", checks=1, seg=1.2, up=(0, 1, 0))
            # Handrails: rickety, but they do keep you on the stairs.
            # The last flight's rails stop short, so you can step off into the cab either side.
            last = k == FLIGHTS - 1
            end_t = (risers - 3.5) / risers if last else 1.0
            rail_end = z0 + (z1 - z0) * end_t
            pb.timber(m, (x + sx, y0 + 1.02, z0), (x + sx, y0 + rise * end_t + 1.0, rail_end), .055, .055, "wood_grey", checks=1, seg=1.2)
            m.collide_post(x + sx, z0 + d * .2, x + sx, rail_end if last else z1 - d * .1, .04, y0, y0 + rise + .9, "stair rail")
            for t in ((.08, .5, end_t) if last else (.08, .5, .92)):
                p = np.array((x + sx, y0 + rise * t, z0 + (z1 - z0) * t))
                pb.timber(m, p, p + (0, .985, 0), .05, .05, "wood_grey", checks=0, seg=1.0, up=(0, 0, 1))
                nails.append((p + (math.copysign(.031, sx), .02, 0), np.array((math.copysign(1.0, sx), 0, 0))))
        # Landing at the top of the flight.
        if k < FLIGHTS - 1:
            lz = z1 + d * .38
            for i in range(5):
                z_ = lz + (i - 2) * .16
                pb.timber(m, (-.98, y0 + rise - .022, z_), (.98, y0 + rise - .022, z_), .152, .042, "wood", checks=1, wobble=.002, seg=1.2, ch=.008)
                for xx in (-.92, 0, .92):
                    nails.append((np.array((xx + rng.uniform(-.02, .02), y0 + rise - .001, z_)), np.array((0, 1.0, 0))))
            pb.timber(m, (-.98, y0 + rise - .112, lz), (.98, y0 + rise - .112, lz), .1, .14, "wood_dark", checks=1, seg=1.0)
            for xx in (-.92, 0, .92):
                pb.timber(m, (xx, y0 + rise - .112, lz - .36), (xx, y0 + rise - .112, lz + .36), .06, .1, "wood_dark", checks=0)
            m.collide_box(0, lz, .99, .41, y0 + rise - .14, y0 + rise, tag="stair landing")
            # Rails around the outside of the landing.
            e = lz + d * .4
            pb.timber(m, (-1.0, y0 + rise + 1, e), (1.0, y0 + rise + 1, e), .055, .055, "wood_grey", checks=1, seg=1.0)
            pb.timber(m, (-.98, y0 + rise + .52, e), (.98, y0 + rise + .52, e), .04, .05, "wood_grey", checks=0, seg=1.0)
            for px_ in (-.95, 0, .95):
                pb.timber(m, (px_, y0 + rise - .16, e), (px_, y0 + rise + 1.02, e), .065, .065, "wood_grey", checks=1, seg=.6, up=(0, 0, 1))
            m.collide_post(-.98, e, .98, e, .04, y0 + rise, y0 + rise + 1.1, "landing rail")
    # Entry: bottom-of-stairs board on the ground.
    pb.timber(m, (-.93, .02, -RUN - .4), (-.03, .02, -RUN - .4), .7, .06, "wood_grey", checks=2, wobble=0, seg=1.0)
    return RUN


def cab(m, rng, nails, bolts, RUN):
    y = TOP
    # Cab floor, with the stairwell left open.
    for z in np.arange(-C + .08, C, .16):
        inside_well = -RUN - .02 < z < RUN + .02
        spans = [(-C, .02), (.96, C)] if inside_well else [(-C, C)]
        for a, b in spans:
            pb.timber(m, (a, y - .022, z), (b, y - .022, z), .152, .042, "wood", checks=1, wobble=.002, seg=1.8, ch=.008)
            for xx in (-C + .06, -1.2, 1.2, C - .06):
                if a < xx < b:
                    nails.append((np.array((xx + rng.uniform(-.015, .015), y - .001, z)), np.array((0, 1.0, 0))))
    for x in (-C, -1.2, 0, 1.2, C):
        if x == 0:
            for a, b in ((-C, -RUN - .05), (RUN + .05, C)):
                pb.timber(m, (x, y - .133, a), (x, y - .133, b), .1, .18, "wood_dark", checks=1, seg=1.0)
            continue
        pb.timber(m, (x, y - .133, -C), (x, y - .133, C), .1, .18, "wood_dark", checks=1, seg=1.2)
    for z in (-C, C):
        pb.timber(m, (-C - .05, y - .133, z), (C + .05, y - .133, z), .1, .18, "wood_dark", checks=1, seg=1.2)
    m.collide_box(-C / 2 + .01, 0, C / 2 + .02, C, y - .14, y, tag="cab floor")
    m.collide_box(.96 + (C - .96) / 2, 0, (C - .96) / 2, C, y - .14, y, tag="cab floor")
    m.collide_box(.49, RUN + (C - RUN) / 2, .48, (C - RUN) / 2, y - .14, y, tag="cab floor")
    m.collide_box(.49, -RUN - (C - RUN) / 2, .48, (C - RUN) / 2, y - .14, y, tag="cab floor")
    # Well railing.
    for x_, a, b in ((.0, -RUN + .9, RUN), (.98, -RUN + .9, RUN)):
        pb.timber(m, (x_, y + 1, a), (x_, y + 1, b), .055, .055, "wood_grey", checks=1, seg=1.0)
        for zz in (a, (a + b) / 2, b):
            pb.timber(m, (x_, y - .02, zz), (x_, y + 1.0, zz), .055, .055, "wood_grey", checks=0, up=(0, 0, 1))
    m.collide_post(0, -RUN + .9, 0, RUN, .04, y, y + 1.05, "well rail")
    m.collide_post(.98, -RUN + .9, .98, RUN, .04, y, y + 1.05, "well rail")

    # Cab walls: lapped boards to the sill, windows all round. A door opens on the catwalk.
    H0 = y + 1.0
    H1 = y + 2.25

    def side(a, b, gap=None):
        a, b = np.asarray(a, float), np.asarray(b, float)
        L = float(np.linalg.norm(b - a))
        along = (b - a) / L
        out = np.array((along[2], 0, -along[0]))
        if out @ (a + b) < 0:
            out = -out

        def at(s, yy, d):
            return a + along * s + np.array((0, yy, 0)) + out * d
        runs = [(0.0, gap[0]), (gap[1], L)] if gap else [(0.0, L)]
        for i in range(6):
            h = y + .02 + i * .163
            for s0, s1 in runs:
                face = pb.clapboard(m, at, s0 + .02, s1 - .02, h, out, along, width=.175, butt=.02, tip=.004, mat="wood_grey",
                                    lift=(rng.uniform(0, .006), rng.uniform(0, .006)), sag=rng.uniform(-.004, .002))
                for s in np.arange(s0 + .08, s1 - .05, .9):
                    nails.append((at(s, h + .035, face(.035) + .001), out))
        for s0, s1 in runs:
            # sill, with a drip over it
            pb.timber(m, at(s0 - .03, H0, .012), at(s1 + .03, H0, .012), .1, .055, "wood_grey", up=(0, 1, 0), checks=1, seg=1.2)
        pb.timber(m, at(0, H1, 0), at(L, H1, 0), .09, .11, "wood_dark", up=(0, 1, 0), checks=1, seg=1.2)
        for t in np.arange(0, L + .01, L / 4):
            if gap and gap[0] < t < gap[1]:
                continue
            tt = min(max(t, .035), L - .035)
            pb.timber(m, at(tt, H0, 0), at(tt, H1, 0), .065, .065, "wood_dark", up=out, checks=0, seg=1.0)
        if gap:
            for t in gap:
                pb.timber(m, at(t, y - .02, 0), at(t, H1, 0), .085, .085, "wood_dark", up=out, checks=1, seg=1.0)
        else:
            # Window frames: a light bar a third up each opening, and a shard or two still bedded in the sill.
            for i in range(4):
                s0, s1 = i * L / 4 + .026, (i + 1) * L / 4 - .026
                if rng.random() < .55:
                    m.beam(at(s0, H0 + .78, -.005), at(s1, H0 + .78, -.005), .035, .032, "wood_grey", up=out, chamfer=.004)
                if rng.random() < .4:
                    m.beam(at((s0 + s1) / 2, H0 + .02, -.005), at((s0 + s1) / 2, H1 - .04, -.005), .032, .03, "wood_grey", up=out, chamfer=.004)
            for t in (.11, .62, .86):
                p = at(t * L, H0 + .022, -.005)
                w = rng.uniform(.1, .22)
                h_ = rng.uniform(.1, .22)
                pts = [p - along * w / 2, p + along * w / 2, p + along * rng.uniform(-w / 2, w / 3) + (0, h_, 0)]
                m.add("glass", pts, [out] * 3, [(0, 0), (1, 0), (.5, 1)], [(0, 1, 2)])

    side((-B, 0, B), (B, 0, B))
    side((B, 0, -B), (-B, 0, -B))
    side((-B, 0, -B), (-B, 0, B))
    side((B, 0, B), (B, 0, -B), gap=(1.2, 2.2))
    for x_, z_, hx, hz in ((0, B, B, .08), (0, -B, B, .08), (-B, 0, .08, B)):
        m.collide_box(x_, z_, hx, hz, y, H1, tag="cab wall")
    m.collide_box(B, 1.38 - .1, .08, .55, y, H1, tag="cab wall")
    m.collide_box(B, -1.4, .08, .5, y, H1, tag="cab wall")
    hip_roof(m, rng, nails, H1)
    catwalk(m, rng, nails, y)
    fittings(m, rng, nails, bolts, y)
    # Knee braces from each leg head carry the catwalk.
    for sx in (-1, 1):
        for sz in (-1, 1):
            pb.timber(m, (sx * HALF, y - 1.1, sz * HALF), (sx * C, y - .13, sz * C), .1, .1, "wood_grey", checks=1, seg=.7)


def hip_roof(m, rng, nails, H1):
    """Corrugated iron on four faces, the ribs running up the slope and cut to the hips, on rafters; hip caps, eave boards
    and a lightning rod with its conductor down a leg."""
    ROOF = H1 + 1.25
    O = B + .85
    apex = np.array((0, ROOF, 0))
    corners = [np.array((-O, H1 + .1, O)), np.array((O, H1 + .1, O)), np.array((O, H1 + .1, -O)), np.array((-O, H1 + .1, -O))]
    pitch, depth, per = .11, .022, 4
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        along = norm(b - a)
        width = float(np.linalg.norm(b - a))
        mid = (a + b) / 2
        up = apex - mid
        slant = float(np.linalg.norm(up))
        up = up / slant
        nn = norm(np.cross(along, up))
        if nn[1] < 0:
            nn = -nn
        waves = int(width / pitch)
        xs = np.linspace(0, width, waves * per + 1)
        rows = 4
        grid = np.zeros((rows, len(xs), 3))
        uv = np.zeros((rows, len(xs), 2))
        ou, ov = rng.random() * 9, rng.random() * 9
        sag = rng.uniform(.005, .02)
        for j in range(rows):
            for k, xx in enumerate(xs):
                reach = slant * max(0.0, 1 - abs(xx - width / 2) / (width / 2))
                v = reach * j / (rows - 1) - (.03 if j == 0 else 0)
                rib = depth * .5 * (1 - math.cos(xx / pitch * 2 * math.pi))
                bend = -sag * math.sin(math.pi * j / (rows - 1))
                grid[j, k] = a + along * xx + up * v + nn * (rib + bend)
                uv[j, k] = (ou + xx, ov + v)
        du, dv = np.gradient(grid, axis=1), np.gradient(grid, axis=0)
        normals = np.cross(du, dv)
        lens = np.linalg.norm(normals, axis=2, keepdims=True)
        normals = np.where(lens > 1e-9, normals / np.maximum(lens, 1e-9), nn)
        if (normals.reshape(-1, 3) @ nn).mean() < 0:
            normals = -normals
        n_ = len(xs)
        faces = [(j * n_ + k, j * n_ + k + 1, (j + 1) * n_ + k + 1, (j + 1) * n_ + k) for j in range(rows - 1) for k in range(n_ - 1)]
        mat = "tin_rusty" if i == 2 else "tin"
        pb.add(m, mat, grid.reshape(-1, 3), normals.reshape(-1, 3), uv.reshape(-1, 2), faces)
        below = grid - nn * .0015
        pb.add(m, mat, below.reshape(-1, 3), -normals.reshape(-1, 3), uv.reshape(-1, 2), faces, density=.6)
        # eave board, rafters under the iron, and nails along the eave
        pb.timber(m, a + (0, -.045, 0) - nn * .0, b + (0, -.045, 0), .04, .09, "wood_grey", up=(0, 1, 0), checks=1, seg=1.3)
        for t in (.25, .5, .75):
            foot = a + along * width * t - nn * .05
            reach = 1 - abs(t - .5) * 2
            tip = foot + up * slant * reach * .98
            pb.timber(m, foot + up * .02, tip, .06, .08, "wood_dark", up=nn, checks=0, seg=1.2)
        for t in np.arange(.2, width - .1, .44):
            v = .12
            p = a + along * (math.floor(t / pitch) * pitch + pitch / 2) + up * v + nn * (depth + .001)
            nails.append((p, nn))
    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        pb.timber(m, (sx * O, H1 + .03, sz * O), (0, ROOF - .05, 0), .08, .11, "wood_dark", checks=1, seg=1.2)
        m.tube([(sx * (O + .02), H1 + .12, sz * (O + .02)), (0, ROOF + .035, 0)], .03, "tin_rusty", 6)
        # King struts carry each hip rafter down onto the cab's corner posts.
        pb.timber(m, (sx * B, H1 - .05, sz * B), (sx * B, H1 + .46, sz * B), .1, .1, "wood_dark", up=(0, 0, 1), checks=0)
    pb.lathe(m, [(.07, 0), (.05, .4), (.02, 1)], apex - (0, .02, 0), apex + (0, .12, 0), "tin", 10)
    m.cyl((0, ROOF, 0), (0, ROOF + 1.5, 0), .012, "iron", 6)
    pb.lathe(m, [(0, 0), (.022, .3), (.012, .7), (0, 1)], (0, ROOF + 1.49, 0), (0, ROOF + 1.6, 0), "brass_old", 8)
    m.tube([(0, ROOF + .1, .02), (-.75, ROOF - .34, .75), (-B - .06, H1 + .2, B + .06), (-HALF - .11, H1 - .5, HALF + .06),
            (-HALF - .112, TOP - 2, HALF + .03), (-HALF - .112, 1.2, HALF + .03), (-HALF - .2, .2, HALF + .1), (-HALF - .5, -.03, HALF + .4)], .006, "iron", 4)


def catwalk(m, rng, nails, y):
    for sz, a, b in ((1, -C, C), (-1, -C, C)):
        z = sz * C
        pb.timber(m, (a - .03, y + 1.02, z), (b + .03, y + 1.02, z), .06, .06, "wood_grey", checks=1, seg=1.0)
        m.collide_post(a, z, b, z, .04, y, y + 1.1, "catwalk rail")
        pb.timber(m, (a, y + .55, z), (b, y + .55, z), .04, .05, "wood_grey", checks=0, seg=1.5)
    for sx in (-1, 1):
        x = sx * C
        pb.timber(m, (x, y + 1.02, -C), (x, y + 1.02, sx * 1.0), .06, .06, "wood_grey", checks=1, seg=1.0)
        pb.timber(m, (x, y + .55, -C), (x, y + .55, sx * .2), .04, .05, "wood_grey", checks=0, seg=1.5)
        m.collide_post(x, -C, x, C, .04, y, y + 1.1, "catwalk rail")
    for a in np.arange(-C, C + .1, .9):
        for z in (-C, C):
            pb.timber(m, (a, y - .1, z), (a, y + 1.05, z), .065, .065, "wood_grey", checks=0, seg=1.2, up=(0, 0, 1))
        for x in (-C, C):
            pb.timber(m, (x, y - .1, a), (x, y + 1.05, a), .065, .065, "wood_grey", checks=0, seg=1.2, up=(1, 0, 0))


def fittings(m, rng, nails, bolts, y):
    """The fire finder on its pedestal, a shelf with a fuse, the lookout's stool."""
    fx, fz = -.9, .4
    pb.lathe(m, [(0, 0), (.19, 0), (.19, .02), (.09, .04), (.07, .1), (.065, .9), (.1, .97), (.1, 1), (0, 1)], (fx, y, fz), (fx, y + .95, fz), "iron_black", 16)
    for a in np.arange(4) * math.pi / 2 + .4:
        bolts.append((np.array((fx + math.cos(a) * .15, y + .019, fz + math.sin(a) * .15)), np.array((0, 1.0, 0))))
    top = y + .95
    pb.lathe(m, [(0, 0), (.4, 0), (.415, .4), (.41, 1), (.385, 1), (.38, .55), (0, .55)], (fx, top, fz), (fx, top + .05, fz), "brass_old", 36)
    # the faded map and the sighting frame that turns over it
    pb.lathe(m, [(.378, 0), (.02, .5), (0, 1)], (fx, top + .03, fz), (fx, top + .034, fz), "paper_old", 36)
    a0 = .7
    ax = np.array((math.cos(a0), 0, math.sin(a0)))
    for s, h in ((-1, .2), (1, .14)):
        p = np.array((fx, top + .05, fz)) + ax * s * .39
        m.beam(p, p + (0, h, 0), .03, .006, "brass_old", up=ax, chamfer=.001)
        m.beam(p + (0, h, 0), p + (0, h + .02, 0), .012, .006, "brass_old", up=ax, chamfer=.001)
    m.beam(np.array((fx, top + .05, fz)) - ax * .39, np.array((fx, top + .05, fz)) + ax * .39, .035, .008, "brass_old", up=(0, 1, 0), chamfer=.002)
    pb.lathe(m, [(0, 0), (.025, 0), (.022, .7), (0, 1)], (fx, top + .054, fz), (fx, top + .09, fz), "brass_old", 12)
    m.collide_post(fx, fz, fx, fz, .3, y, y + 1.0, "fire finder")
    # the shelf: its top at the fuse's hook
    sx_, sz_ = -1.5, -1.5
    for dz in (-.11, 0, .11):
        pb.timber(m, (sx_ - .3, y + 1.011, sz_ + dz), (sx_ + .3, y + 1.011, sz_ + dz), .11, .038, "wood", checks=0, ch=.006)
        for dx in (-.27, .27):
            nails.append((np.array((sx_ + dx, y + 1.031, sz_ + dz)), np.array((0, 1.0, 0))))
    for dx in (-.25, .25):
        pb.timber(m, (sx_ + dx, y - .02, sz_ - .06), (sx_ + dx, y + .992, sz_ - .06), .055, .055, "wood_dark", checks=0, up=(0, 0, 1))
        pb.timber(m, (sx_ + dx, y + .965, sz_ - .15), (sx_ + dx, y + .965, sz_ + .15), .045, .055, "wood_dark", checks=0)
    pb.timber(m, (sx_ - .25, y + .3, sz_ - .06), (sx_ + .25, y + .3, sz_ - .06), .03, .07, "wood_dark", checks=0)
    # a stool pushed back from the desk
    for dx, dz in ((-.13, -.13), (.13, -.13), (-.13, .13), (.13, .13)):
        pb.timber(m, (1.35 + dx, y - .005, -.6 + dz), (1.35 + dx * .7, y + .48, -.6 + dz * .7), .042, .042, "wood_dark", checks=0, caps=(True, True), up=(0, 0, 1))
    pb.lathe(m, [(0, 0), (.165, 0), (.17, .5), (.155, 1), (0, 1)], (1.35, y + .47, -.6), (1.35, y + .51, -.6), "wood", 18)


def lookout():
    m = Model("lookout", tex=1024, seed=55, tiled=True)
    m.indoor = .45                       # the cab is open to the sky on every side
    m.crevice_dirt = 0                   # shade stays in the occlusion channel (see tiled.mask_material)
    rng = m.rng
    nails, bolts = [], []
    piers_and_legs(m, rng, bolts)
    bracing(m, rng, bolts, nails)
    RUN = stairs(m, rng, nails)
    cab(m, rng, nails, bolts, RUN)
    pb.heads(m, nails, r=.0065, mat="iron_black")
    pb.bolts(m, bolts, r=.017, mat="rust_iron")
    m.hook("fuse", (-1.5, TOP + 1.03, -1.5))
    m.radius = 8
    return m


SHOTS = [((24, 2.2, 22), (0, 10, 0), 28), ((6, 1.7, 8), (-.3, 3.5, 0), 30), ((.2, 16.1, 2.2), (-1.0, 15.2, -1), 42)]
ASSETS = {"lookout": (lookout, SHOTS)}
