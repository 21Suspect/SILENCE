"""Timber sets, rails and an ore cart in the mouth of the adit (tiled.py). The rock is models_rocks.minerock."""
import math
import os

import numpy as np

import parts_hq
import rockkit
from kit import Model, ROOT, frame_along, norm, poster_material
from models_rocks import _inside_dark

GAUGE = .48                 # half the track gauge: the cart's wheels and the rails share it
SLEEPER_TOP = .085
RAIL_TOP = .158
AXLE = .285                 # tread radius AXLE - RAIL_TOP


def face(m, mat, pts, n, uvs=None, metres=1.0, density=1.0):
    """One flat polygon, wound to agree with its normal."""
    pts = [np.asarray(p, float) for p in pts]
    n = norm(np.asarray(n, float))
    if uvs is None:
        u = norm(pts[1] - pts[0])
        v = np.cross(n, u)
        uvs = [((p - pts[0]) @ u, (p - pts[0]) @ v) for p in pts]
    order = list(range(len(pts)))
    if np.cross(pts[1] - pts[0], pts[2] - pts[0]) @ n < 0:
        order.reverse()
    m.add(mat, pts, [n] * len(pts), uvs, [tuple(order)], metres_per_uv=metres, density=density)


def squared(m, a, b, w, h, mat="mine_timber", cap="mine_endgrain", up=(0, 1, 0), chamfer=.014, segs=3, warp=.006):
    """A hewn or sawn baulk with end grain on both ends."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b, up)
    wa, wb = m.rng.uniform(-1, 1) * warp, m.rng.uniform(-1, 1) * warp
    path = [a + (b - a) * t + x * wa * math.sin(math.pi * t) + y * wb * math.sin(math.pi * t) for t in np.linspace(0, 1, segs + 1)]
    m.sweep(mat, path, w, h, up, chamfer, caps=False)
    c = min(chamfer, w * .45, h * .45)
    ring = [(-w / 2 + c, h / 2), (w / 2 - c, h / 2), (w / 2, h / 2 - c), (w / 2, -h / 2 + c), (w / 2 - c, -h / 2), (-w / 2 + c, -h / 2),
            (-w / 2, -h / 2 + c), (-w / 2, h / 2 - c)]
    big = max(w, h)
    for end, sign in ((a, -1), (b, 1)):
        # Inside the middle of one of the scan's discs, so a turned square never reaches past its bark.
        uvs = [(.5 + q[0] / big * .7, .5 + q[1] / big * .7) for q in ring]
        face(m, cap, [end + x * q[0] + y * q[1] for q in ring], z * sign, uvs, metres=big / .7, density=.8)


def checks(m, grid, count, mat="void"):
    """Drying checks: dark splits that follow the grain of a round_log, laid on its own surface."""
    rng = m.rng
    rings, around = grid.shape[0], grid.shape[1] - 1
    for _ in range(count):
        j = rng.randrange(around)
        i0 = rng.randrange(0, max(1, rings - 4))
        i1 = min(rings - 1, i0 + rng.randint(2, max(3, rings - 2)))
        width = rng.uniform(.006, .014)
        rows = []
        for i in range(i0, i1 + 1):
            centre = grid[i, :-1].mean(axis=0)
            p = grid[i, j]
            n = norm(p - centre)
            along = norm(grid[min(i + 1, rings - 1), j] - grid[max(i - 1, 0), j])
            t = norm(np.cross(n, along))
            s = (i - i0) / max(1, i1 - i0)
            half = width / 2 * max(.08, math.sin(math.pi * min(.96, max(.04, s))))
            drift = t * rng.uniform(-.004, .004)
            rows.append((p + n * .0015 + drift - t * half, p + n * .0015 + drift + t * half, n))
        for (l0, r0, n0), (l1, r1, n1) in zip(rows, rows[1:]):
            face(m, mat, [l0, r0, r1, l1], n0 + n1, density=.3)


def splinters(m, at, axis, r, count=7, mat="mine_lagging"):
    """The torn end of a snapped timber: long three-sided slivers standing out of the break."""
    rng = m.rng
    x, y, z = frame_along(at, at + axis)
    for _ in range(count):
        a, q = rng.random() * 6.28, rng.random() ** .5 * r * .7
        base = at + (x * math.cos(a) + y * math.sin(a)) * q - z * .03
        s = rng.uniform(.018, .045)
        ring = [base + (x * math.cos(k * 2.094 + a) + y * math.sin(k * 2.094 + a)) * s for k in range(3)]
        tip = base + z * rng.uniform(.09, .24) + x * rng.uniform(-.03, .03) + y * rng.uniform(-.03, .03)
        for k in range(3):
            p0, p1 = ring[k], ring[(k + 1) % 3]
            n = np.cross(p1 - p0, tip - p0)
            if n @ ((p0 + p1) / 2 - base) < 0:
                n = -n
            face(m, mat, [p0, p1, tip], n, density=.4)


def extrude(m, mat, path, outline, cap=None):
    """A rolled section run along a path that keeps close to +z: `outline` is its (x, y) polygon, anticlockwise."""
    path = [np.asarray(p, float) for p in path]
    perimeter = 0.0
    for k, p in enumerate(outline):
        q = outline[(k + 1) % len(outline)]
        d = np.array((q[0] - p[0], q[1] - p[1]))
        length = float(np.linalg.norm(d))
        n = np.array((d[1], -d[0], 0.0)) / length
        verts, normals, uvs, faces = [], [], [], []
        dist = 0.0
        for i, c in enumerate(path):
            if i:
                dist += float(np.linalg.norm(c - path[i - 1]))
            for point, u in ((p, perimeter), (q, perimeter + length)):
                verts.append(c + (point[0], point[1], 0))
                normals.append(n)
                uvs.append((u, dist))
        flip = np.cross(verts[1] - verts[0], verts[3] - verts[0]) @ n < 0
        for i in range(len(path) - 1):
            quad = (i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
            faces.append(quad[::-1] if flip else quad)
        m.add(mat, verts, normals, uvs, faces, metres_per_uv=1)
        perimeter += length
    for c, sign in ((path[0], -1), (path[-1], 1)):
        face(m, cap or mat, [c + (p[0], p[1], 0) for p in outline], (0, 0, sign), [(p[0], p[1]) for p in outline])


def stone(m, x, z, size, mat="crag_broken", sink=.25, y=0.0, cuts=8, level=2):
    half = np.array((size * m.rng.uniform(.8, 1.15), size * m.rng.uniform(.45, .7), size * m.rng.uniform(.65, 1.0)))
    rockkit.angular_rock(m, (x, y + half[1] * (1 - 2 * sink), z), half, mat, cuts=cuts, level=level, tilt=.3)
    return half


def timber_sets(m, zs):
    """Post, post, cap and knee braces at each station, wedged to the back, with split lagging behind."""
    rng = m.rng
    W, H = 1.42, 2.72
    lean = {}
    for i, z in enumerate(zs):
        sag = -.04 if i == 1 else 0
        for s in (-1, 1):
            lean[i, s] = -.06 + rng.uniform(-.03, .03)
            stone(m, s * W, z, .25, sink=.3, cuts=10)
            grid = parts_hq.round_log(m, (s * W, .02, z), (s * (W + lean[i, s]), H - .12, z), .148, "mine_timber", "mine_endgrain",
                                      sides=14, seg=.38, taper=.08, sweep=.018, wobble=.04)
            checks(m, grid, rng.randint(3, 5))
            m.collide_post(s * W, z, s * W, z, .16, 0, H, "mine timber")
        grid = parts_hq.round_log(m, (-W - .3, H + sag, z), (W + .3, H - sag, z), .165, "mine_timber", "mine_endgrain",
                                  sides=16, seg=.45, taper=.05, sweep=.02, wobble=.04)
        checks(m, grid, rng.randint(3, 5))
        for s in (-1, 1):
            x = s * (W + lean[i, s])
            squared(m, (x - s * .06, H - .66, z + .02), (s * (W - .55), H - .11 + sag * -s * .5, z + .02), .09, .11, segs=1)
            # Wedges driven over the ends of the cap, tight to the roof.
            # Over the cap where it actually runs (a sagging set drops one end), bitten well down onto it.
            y = H - sag * s * (W + .02) / (W + .3) + .155
            squared(m, (s * (W + .02), y, z - .12), (s * (W + .02), y + .015, z + .14), .2, .07, "mine_lagging", segs=1, chamfer=.006)
    for k in range(len(zs) - 1):
        z0, z1 = zs[k] + .05, zs[k + 1] - .05
        x = -1.3
        while x < 1.3:
            w = rng.uniform(.16, .27)
            if rng.random() > .14 and x + w < 1.45:
                y = H + .168 + rng.uniform(0, .012)
                m.plank((x + w / 2, y, z0 + rng.uniform(0, .07)), (x + w / 2 + rng.uniform(-.03, .03), y, z1 - rng.uniform(0, .07)),
                        w, .045, warp=.012, mat="mine_lagging")
            x += w + rng.uniform(.008, .05)
        for s in (-1, 1):
            y = .0
            while y < H - .2:
                w = rng.uniform(.2, .32)
                gap = rng.random() < .13
                if not gap:
                    cy = y + w / 2
                    # Each end follows its own post's lean, so the board bears on both.
                    x0 = s * (W + lean[k, s] * cy / H + .158)
                    x1 = s * (W + lean[k + 1, s] * cy / H + .158)
                    m.beam((x0, cy, z0 + .01), (x1, cy + rng.uniform(-.012, .012), z1 - .01), .045, w, "mine_lagging",
                           chamfer=.006, segs=3, warp=.01)
                y += w + rng.uniform(.008, .04)
    # One board sprung from its set, lying from the post down to the floor.
    m.beam((-1.36, 1.02, -.75), (-1.05, .03, -1.95), .2, .045, "mine_lagging", chamfer=.006, segs=3, warp=.02)
    # The squared header over the mouth, resting on the first cap, its ends let into the rock.
    squared(m, (-1.95, H + .3, 1.2), (1.95, H + .29, 1.2), .24, .28, segs=5, chamfer=.022, warp=.012)
    for x in (-1.45, -.5, .55, 1.5):
        m.bolt((x, H + .3, 1.308), (0, 0, 1), .022, "rail_rust")


def spoil(m):
    """Offcuts and broken stone from driving the heading, tipped either side of the mouth."""
    rng = m.rng
    for _ in range(11):
        s = rng.choice((-1, 1))
        p = np.array((s * rng.uniform(2.2, 4.6), 0, rng.uniform(.5, 4.2)))
        length, a, r = rng.uniform(.5, 1.4), rng.uniform(0, 6.28), rng.uniform(.05, .1)
        p[1] = r * .86
        q = p + (math.cos(a) * length, 0, math.sin(a) * length)
        parts_hq.round_log(m, p, q, r, "mine_timber" if rng.random() < .7 else "mine_lagging", "mine_endgrain",
                           sides=10, seg=.4, sweep=.01, wobble=.06, cut_tilt=.25)
    for i in range(20):
        s = rng.choice((-1, 1))
        x, z = s * rng.uniform(2.0, 5.2), rng.uniform(-.1, 4.3)
        size = rng.uniform(.07, .3) if i % 5 else rng.uniform(.28, .42)
        stone(m, x, z, size, "crag_broken" if i % 3 else "crag", level=2 if size > .14 else 1)
        for _ in range(3):
            stone(m, x + rng.uniform(-.55, .55), z + rng.uniform(-.55, .55), rng.uniform(.03, .08), level=0, cuts=4)


def collapse(m):
    """The roof came in: a talus of broken rock to the back of the heading, with the set it brought down."""
    rng = m.rng

    def top(x, z):
        across = max(0.0, 1 - (x / 1.56) ** 2) ** .6
        along = max(0.0, 1 - ((z + 6.9) / 1.6) ** 2)
        rough = .09 * math.sin(x * 7.3 + z * 3.1) * math.sin(z * 8.9 - x * 4.2) + .06 * math.sin(x * 15 + z * 13)
        return max(0.0, (1.25 + rough * 1.6) * across * along)
    m.surface("crag_broken", lambda u, v: np.array(((u - .5) * 3.12, top((u - .5) * 3.12, -5.3 - v * 3.2), -5.3 - v * 3.2)), 26, 26,
              (6.24, 6.4))
    for i in range(46):
        x, z = rng.uniform(-1.25, 1.25), rng.uniform(-7.9, -5.45)
        size = rng.uniform(.09, .24) if i > 8 else rng.uniform(.3, .46)
        rockkit.angular_rock(m, (x, top(x, z) + size * .12, z), (size, size * rng.uniform(.5, .75), size * rng.uniform(.7, 1.0)),
                             "crag_broken", cuts=8, level=2 if size > .3 else 1, tilt=.55)
    for _ in range(12):
        x, z = rng.uniform(-1.2, 1.2), rng.uniform(-5.45, -4.6)
        stone(m, x, z, rng.uniform(.05, .13), level=0, cuts=4)
    # The cap and a post that came down with it, torn across.
    for a, b, r in (((-1.15, .45, -5.55), (.55, 1.25, -6.5), .15), ((1.12, .12, -5.1), (-.1, .95, -6.3), .13),
                    ((.35, 1.0, -6.0), (1.3, 1.75, -6.6), .1)):
        a, b = np.array(a), np.array(b)
        grid = parts_hq.round_log(m, a, b, r, "mine_timber", "mine_endgrain", sides=12, seg=.4, sweep=.015, wobble=.05, cut_tilt=.5)
        checks(m, grid, 3)
        splinters(m, a, norm(a - b), r)
    m.collide_box(0, -6.5, 1.5, .9, 0, 3, tag="collapse")


def track(m):
    """Flat-bottomed rail on squared sleepers in broken-stone ballast, ending at a timber stop."""
    rng = m.rng
    for z in np.arange(-5.8, 7.6, .62):
        yaw = rng.uniform(-.035, .035)
        h = SLEEPER_TOP
        squared(m, (-.76 + rng.uniform(-.06, .06), h / 2, z - yaw), (.76 + rng.uniform(-.06, .06), h / 2, z + yaw), .17, h, segs=2,
                warp=.004, chamfer=.012)
        for s in (-GAUGE, GAUGE):
            for side in (-1, 1):
                m.nail((s + side * .046, SLEEPER_TOP, z + side * .03), (0, 1, 0), .016, "rail_rust")
        for x in (-.7, -.4, -.12, .2, .46, .7):
            stone(m, x + rng.uniform(-.14, .14), z + .31 + rng.uniform(-.09, .09), rng.uniform(.04, .09), level=0, cuts=4, sink=.34)
        if rng.random() < .6:
            stone(m, rng.choice((-1, 1)) * rng.uniform(.82, 1.05), z + rng.uniform(-.2, .2), rng.uniform(.03, .08), level=0, cuts=4)
    b, t = SLEEPER_TOP, RAIL_TOP
    outline = [(-.036, b), (.036, b), (.036, b + .009), (.008, b + .017), (.0065, t - .024), (.0185, t - .018), (.0185, t - .004),
               (.013, t), (-.013, t), (-.0185, t - .004), (-.0185, t - .018), (-.0065, t - .024), (-.008, b + .017), (-.036, b + .009)]
    for s in (-GAUGE, GAUGE):
        path = [np.array((s + math.sin(z * .4) * .007, 0, z)) for z in np.linspace(-5.9, 7.6, 17)]
        extrude(m, "rail_rust", path, outline)
        # The head, rubbed bright by the wheels.
        for p, q in zip(path, path[1:]):
            face(m, "rail_head", [p + (-.0115, t + .0006, 0), p + (.0115, t + .0006, 0), q + (.0115, t + .0006, 0), q + (-.0115, t + .0006, 0)],
                 (0, 1, 0))
        # Fishplates at the joint between two lengths.
        for z in (1.05, -3.3):
            x = s + math.sin(z * .4) * .007
            for side in (-1, 1):
                m.beam((x + side * .013, b + .032, z - .16), (x + side * .013, b + .032, z + .16), .008, .036, "rail_rust", chamfer=.002)
                for dz in (-.1, -.035, .035, .1):
                    m.bolt((x + side * .017, b + .032, z + dz), (side, 0, 0), .008, "rail_rust")
    for s in (-GAUGE, GAUGE):
        squared(m, (s, -.04, 7.56), (s, .97, 7.52), .17, .17, up=(0, 0, 1))
        squared(m, (s, .02, 8.3), (s, .78, 7.62), .11, .12)
    squared(m, (-.78, .84, 7.4), (.78, .83, 7.4), .14, .2, segs=4, chamfer=.02)
    for s in (-GAUGE, GAUGE):
        for y in (.79, .89):
            m.bolt((s + .02, y, 7.33), (0, 0, -1), .018, "rail_rust")
    m.collide_box(0, 7.6, .8, .2, 0, 1.0, tag="track buffer")


def wheel(m, a, b, profile, mat, sides=24):
    """kit.lathe's shape, a profile of (radius, t) from a to b, with UVs that keep the grain square: each ring of kit's takes
    its own circumference, which shears the flat faces of a disc some thirtyfold. Faces are laid from their own plane here,
    and each band of the rim at its own radius."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b)
    length = float(np.linalg.norm(b - a))
    verts, normals, uvs, faces = [], [], [], []
    slope = []
    for i in range(len(profile)):
        (r0, t0), (r1, t1) = profile[max(0, i - 1)], profile[min(len(profile) - 1, i + 1)]
        dr, dt = r1 - r0, (t1 - t0) * length
        size = math.hypot(dr, dt) or 1
        slope.append((dt / size, -dr / size))
    along = 0.0
    for i in range(len(profile) - 1):
        (r0, t0), (r1, t1) = profile[i], profile[i + 1]
        run = math.hypot(r1 - r0, (t1 - t0) * length)
        flat = abs((t1 - t0) * length) < abs(r1 - r0)
        first = len(verts)
        for ring, (r, t) in enumerate(((r0, t0), (r1, t1))):
            nr, nz = slope[i + ring]
            for j in range(sides + 1):
                angle = 2 * math.pi * (j % sides) / sides
                d = x * math.cos(angle) + y * math.sin(angle)
                verts.append(a + (b - a) * t + d * r)
                normals.append(d * nr + z * nz)
                uvs.append((r * math.cos(angle), r * math.sin(angle)) if flat
                           else (2 * math.pi * j / sides * max(r0, r1), along + ring * run))
        n = sides + 1
        faces += [(first + j, first + j + 1, first + n + j + 1, first + n + j) for j in range(sides)]
        along += run
    m.add(mat, verts, normals, uvs, faces, metres_per_uv=1)


def cart(m, x, z):
    """A side-plate ore tub on an angle frame, flanged wheels sitting on the rails."""
    rng = m.rng
    close = m.at((x, 0, z), -.02)
    for sz in (-.36, .36):
        for s in (-1, 1):
            a, b = (s * (GAUGE - .042), AXLE, sz), (s * (GAUGE + .045), AXLE, sz)
            wheel(m, a, b, [(0, 0), (.146, 0), (.149, .14), (.129, .25), (AXLE - RAIL_TOP, .3), (AXLE - RAIL_TOP - .003, .9),
                            (.06, .93), (.045, 1), (0, 1)], "iron_black")
            m.box((s * .355, AXLE + .015, sz), (.085, .13, .13), "tub_rust", chamfer=.012)
            m.bolt((s * (GAUGE + .048), AXLE, sz), (s, 0, 0), .022, "rail_rust")
        m.cyl((-.47, AXLE, sz), (.47, AXLE, sz), .024, "iron_black", 10)
    frame_top = .43
    for s in (-.355, .355):
        m.beam((s, frame_top - .04, -.73), (s, frame_top - .04, .73), .07, .08, "tub_rust", chamfer=.006)
    for dz in (-.7, 0, .7):
        m.beam((-.39, frame_top - .03, dz), (.39, frame_top - .03, dz), .06, .06, "tub_rust", chamfer=.006)
    for sz in (-1, 1):
        m.beam((0, frame_top - .04, sz * .72), (0, frame_top - .04, sz * .9), .09, .05, "iron_black", chamfer=.008)
        m.tube([np.array((math.cos(a) * .05, frame_top - .04, sz * .93 + math.sin(a) * .05)) for a in np.linspace(0, 2 * math.pi, 13)],
               .012, "rail_rust", 6)
    y0, y1 = frame_top, 1.04
    wb, wt, lb, lt, t = .39, .52, .55, .69, .012
    corners = lambda w, l, y: [np.array(p, float) for p in ((-w, y, l), (w, y, l), (w, y, -l), (-w, y, -l))]
    low, high = corners(wb, lb, y0), corners(wt, lt, y1)
    in_low, in_high = corners(wb - t, lb - t, y0 + t), corners(wt - t, lt - t, y1)
    for k in range(4):
        a, b, c, d = low[k], low[(k + 1) % 4], high[(k + 1) % 4], high[k]
        out = np.cross(b - a, d - a)
        out = norm(out if out @ (a + b) > 0 else -out)
        dents = [(rng.uniform(.2, .8), rng.uniform(.25, .75), rng.uniform(-.022, .006), rng.uniform(.012, .05)) for _ in range(3)]

        def side(u, v, a=a, b=b, c=c, d=d, out=out, dents=dents):
            p = a * (1 - u) * (1 - v) + b * u * (1 - v) + c * u * v + d * (1 - u) * v
            push = sum(h * math.exp(-((u - du) ** 2 + (v - dv) ** 2) / s) for du, dv, h, s in dents)
            return p + out * push * math.sin(math.pi * u) * math.sin(math.pi * v)
        span = float(np.linalg.norm(b - a) + np.linalg.norm(c - d)) / 2
        flip = np.cross(b - a, d - a) @ out < 0
        m.surface("tub", lambda u, v: side(u, v * .72 + .28), 12, 8, (span * 2, .9), flip=flip)
        m.surface("tub_rust", lambda u, v: side(u, v * .28), 12, 3, (span * 2, .36), flip=flip)
        face(m, "tub_rust", [in_low[k], in_low[(k + 1) % 4], in_high[(k + 1) % 4], in_high[k]], -out)
        # Corner angle and the riveted seams.
        m.beam(a + out * .006, d + out * .006, .045, .045, "tub_rust", up=(0, 0, 1), chamfer=.004)
        count = int(span / .095)
        for i in range(1, count):
            u = i / count
            for v in (.06, .28, .93):
                m.nail(side(u, v), out, .012, "tub_rust")
        for v in np.linspace(.12, .9, 6):
            m.nail(side(.04, v), out, .012, "tub_rust")
            m.nail(side(.96, v), out, .012, "tub_rust")
    for k in range(4):
        m.tube([high[k], high[(k + 1) % 4]], .022, "tub_rust", 10)
        m.lathe([(0, 0), (.02, .15), (.026, .5), (.02, .85), (0, 1)], high[k] - (0, .026, 0), high[k] + (0, .026, 0), "tub_rust", 10)
    face(m, "tub_rust", in_low, (0, 1, 0))
    face(m, "tub_rust", low, (0, -1, 0))

    def heap(u, v):
        px, pz = (u - .5) * 2 * (wt - .05), (v - .5) * 2 * (lt - .05)
        edge = max(0.0, 1 - (px / (wt - .03)) ** 2) * max(0.0, 1 - (pz / (lt - .03)) ** 2)
        return np.array((px, .9 + .17 * edge + .025 * math.sin(px * 31 + pz * 17) * edge, pz))
    m.surface("ore", heap, 14, 18, (1.9, 2.6), flip=True)
    for _ in range(46):
        px, pz = rng.uniform(-wt + .1, wt - .1), rng.uniform(-lt + .11, lt - .11)
        size = rng.uniform(.045, .11)
        base = heap(px / (2 * (wt - .05)) + .5, pz / (2 * (lt - .05)) + .5)[1]
        rockkit.angular_rock(m, (px, base + size * .25, pz), (size, size * .7, size * .85), "ore", cuts=7, level=1, tilt=.6)
    close()
    m.collide_box(x, z, .58, .78, 0, 1.3, tag="mine cart")


def sign(m):
    rng = m.rng
    grid = parts_hq.round_log(m, (-2.9, -.08, 2.5), (-2.885, 2.22, 2.505), .072, "mine_timber", "mine_endgrain", sides=14, seg=.35, sweep=.008)
    checks(m, grid, 3)
    m.collide_post(-2.9, 2.5, -2.9, 2.5, .09, 0, 2.2, "sign post")
    for i in range(4):
        y = 1.34 + i * .15
        m.beam((-3.65 + rng.uniform(-.02, .02), y, 2.586), (-2.15 + rng.uniform(-.02, .02), y + rng.uniform(-.004, .004), 2.586),
               .024, .146, "mine_lagging", chamfer=.005, segs=2)
    m.poster("sign_mine", (-2.9, 1.565, 2.601), (1, 0, 0), (0, 1, 0), 1.42, .55)
    for x in (-3.55, -2.25):
        for y in (1.38, 1.75):
            m.nail((x, y, 2.601), (0, 0, 1), .012, "rail_rust")


def crate(m):
    """A plank crate with corner battens, its lid nailed down: the fuses are kept on it."""
    rng = m.rng
    close = m.at((1.0, 0, -1.6), .0)
    hx, hz, top = .31, .25, .63
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.beam((sx * (hx - .03), 0, sz * (hz - .03)), (sx * (hx - .03), top - .025, sz * (hz - .03)), .05, .05, "wood_dark",
                   up=(0, 0, 1), chamfer=.005)
    for i in range(4):
        y = .077 + i * .1525
        for sz in (-1, 1):
            m.beam((-hx, y, sz * (hz - .008)), (hx, y + rng.uniform(-.003, .003), sz * (hz - .008)), .018, .138, "wood", chamfer=.004)
            for sx in (-1, 1):
                m.nail((sx * (hx - .035), y, sz * (hz + .001)), (0, 0, sz), .007, "rail_rust")
        for sx in (-1, 1):
            m.beam((sx * (hx - .008), y, -hz + .017), (sx * (hx - .008), y, hz - .017), .018, .138, "wood", chamfer=.004)
    w = 2 * hz / 4
    for i in range(4):
        z = -hz + w * (i + .5)
        m.beam((-hx - .008, top - .016, z), (hx + .008, top - .016 + rng.uniform(-.001, .001), z), w - .008, .026, "wood", chamfer=.004)
        for sx in (-1, 1):
            m.nail((sx * (hx - .03), top - .004, z), (0, 1, 0), .007, "rail_rust")
    close()
    m.collide_box(1.0, -1.6, .33, .27, 0, .65, tag="crate")


def darken_heading(model):
    """The macro map's say on the dark: daylight dies along the heading (as on the rock round it), in the occlusion channel
    only, and no lichen grows in it. A is lichen on the sculpted stone and tone on everything else, so only stone loses it."""
    fade = _inside_dark(1.75, 3.3, .9, -6.0)

    def finish(obj, macro):
        size = macro.shape[0]
        mask, position, _normal, material = rockkit.raster(obj, size)
        stone_ = np.isin(material[mask], rockkit.sculpted_slots(model))
        factor = np.ones((size, size, 2), np.float32)
        p = position[mask].astype(float)
        factor[..., 0][mask] = fade(p)
        factor[..., 1][mask] = np.where(stone_ & (p[:, 2] < .2) & (np.abs(p[:, 0]) < 1.75), 0.0, 1.0)
        factor = rockkit.dilate(factor, mask)
        macro = macro.copy()
        macro[..., 0] *= factor[..., 0]
        macro[..., 3] *= factor[..., 1]
        return macro
    model.finish_macro = finish


def mine():
    poster_material("sign_mine", os.path.join(ROOT, "assets/world-v2/art/sign_mine.png"))
    m = Model("mine", tex=1024, seed=91, tiled=True)
    m.crevice_grime = 0.0
    timber_sets(m, [1.1, -.7, -2.5, -4.3, -6.1])
    spoil(m)
    collapse(m)
    track(m)
    cart(m, 0, 3.2)
    sign(m)
    crate(m)
    m.hook("fuse", (1.0, .68, -1.6))
    m.hook("depths", (0, 1.4, -5.0))
    m.radius = 9
    darken_heading(m)
    return m


ASSETS = {"mine": (mine, None)}
