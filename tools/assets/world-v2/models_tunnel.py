"""Where the road goes into the mountain: a 1930s board-marked concrete portal, and the rockfall that shut it (tiled.py)."""
import math
import os
import random

import numpy as np

import rockkit
from kit import Model, ROOT, poster_material
from models_mine import face, stone
from recipes_rock import PORTAL_REPEAT
from rockkit import sdf

ART = os.path.join(ROOT, "assets/world-v2/art")
SP, R, HW, DEPTH = 2.7, 3.1, 7.7, 8.6      # springing height, arch radius, headwall height, lined length
PX = 6.6                                   # half width of the headwall
T = .9
# The concrete scan is itself a board-marked wall. It is laid on its side (u up the wall), and the boards of the mesh end
# exactly on the joints measured in it: these fractions of its width.
JOINTS = (.163, .443, .669, .917)
LIFT = 2                                   # boards to a pour: a V joint between lifts
FRONT = .007                               # boards stand up to this proud of one another


def profile(t):
    """Inner face of the bore, t in 0..1 from the left foot over the crown to the right foot. Returns (x, y, nx, ny) with the normal pointing into the bore."""
    total = 2 * SP + math.pi * R
    s = t * total
    if s < SP:
        return -R, s, 1.0, 0.0
    if s > SP + math.pi * R:
        return R, total - s, -1.0, 0.0
    a = (s - SP) / R
    return -R * math.cos(a), SP + R * math.sin(a), math.cos(a), -math.sin(a)


class Batch:
    """Many flat quads sharing one macro island: uvs in metres that never overlap within it."""

    def __init__(self):
        self.v, self.n, self.uv, self.f = [], [], [], []

    def quad(self, pts, n, uvs):
        pts = [np.asarray(p, float) for p in pts]
        n = np.asarray(n, float)
        n = n / np.linalg.norm(n)
        base = len(self.v)
        order = [0, 1, 2, 3]
        if np.cross(pts[2] - pts[0], pts[3] - pts[1]) @ n < 0:
            order.reverse()
        self.v += pts
        self.n += [n] * 4
        self.uv += list(uvs)
        self.f.append(tuple(base + i for i in order))

    def flush(self, m, mat):
        if self.f:
            m.add(mat, self.v, self.n, self.uv, self.f, metres_per_uv=1)


def board_rows(y0, y1):
    inner = [PORTAL_REPEAT * (k + j) for k in range(-1, 5) for j in JOINTS]
    return [y0] + [t for t in inner if y0 + .2 < t < y1 - .2] + [y1]


def board_face(m, origin, along, normal, length, y0, y1, arch=None, holes=(), shifts=None):
    """A board-marked concrete face. `origin` is its left foot at y = 0; points are origin + along*s + up*t + normal*d.
    Each board stands a few millimetres in or out of its neighbours and ends somewhere along the wall; a V joint runs
    where one pour stopped and the next began. `arch` = (s of its centre, radius, springing) cuts the opening out;
    `holes` = (s0, s1, t0, t1) are left for spalls (spall() fills them)."""
    rng = m.rng
    O, A, N = (np.asarray(v, float) for v in (origin, along, normal))
    up = np.array((0.0, 1.0, 0.0))
    front, edges = Batch(), Batch()
    rows = board_rows(y0, y1)
    shifts = shifts or [rng.random() * 3.0 for _ in rows]

    def at(s, t, d):
        return O + A * s + up * t + N * d

    def half(t):
        _c, r, sp = arch
        return r if t <= sp else math.sqrt(max(0.0, r * r - (t - sp) ** 2))
    for row in range(len(rows) - 1):
        t0, t1 = float(rows[row]), float(rows[row + 1])
        joint = row % LIFT == LIFT - 1 and row < len(rows) - 2
        after = row % LIFT == 0 and row > 0
        top = t1 - .022 if joint else t1
        if arch and t0 < arch[2] + arch[1]:
            c = arch[0]
            w0, w1 = half(t0), half(min(t1, arch[2] + arch[1]))
            spans = [(0.0, 0.0, c - w0, c - w1), (c + w0, c + w1, length, length)]
        else:
            spans = [(0.0, 0.0, length, length)]
        for s0, s1, t0_, t1_ in holes:
            if t0 > t0_ - 1e-4 and t1 < t1_ + 1e-4:
                cut = []
                for a0, a1, b0, b1 in spans:
                    if s0 > max(a0, a1) and s1 < min(b0, b1):
                        cut += [(a0, a1, s0, s0), (s1, s1, b0, b1)]
                    else:
                        cut.append((a0, a1, b0, b1))
                spans = cut
        shift = shifts[row]
        for a0, a1, b0, b1 in spans:
            lo, hi = max(a0, a1), min(b0, b1)
            cuts = []
            s = lo + rng.uniform(.5, 2.6)
            while s < hi - .4:
                cuts.append(s)
                s += rng.uniform(1.6, 2.9)
            stations = [(a0, a1)] + [(c, c) for c in cuts] + [(b0, b1)]
            for (p0, p1), (q0, q1) in zip(stations, stations[1:]):
                if q0 - p0 < .004 and q1 - p1 < .004:
                    continue
                d = rng.uniform(0, FRONT)
                pts = [at(p0, t0, d), at(q0, t0, d), at(q1, top, d), at(p1, top, d)]
                front.quad(pts, N, [(t0, p0 + shift), (t0, q0 + shift), (top, q1 + shift), (top, p1 + shift)])
                u = row * .034
                if joint:
                    edges.quad([at(p1, top, d), at(q1, top, d), at(q1, t1, -.016), at(p1, t1, -.016)], N * .6 + up * .8,
                               [(u, p1), (u, q1), (u + .028, q1), (u + .028, p1)])
                else:
                    edges.quad([at(p1, t1, d), at(q1, t1, d), at(q1, t1, -.001), at(p1, t1, -.001)], up,
                               [(u, p1), (u, q1), (u + .008, q1), (u + .008, p1)])
                back = -.016 if after else -.001
                edges.quad([at(p0, t0, d), at(q0, t0, d), at(q0, t0, back), at(p0, t0, back)], -up,
                           [(u + .012, p0), (u + .012, q0), (u + .03, q0), (u + .03, p0)])
    front.flush(m, "portal")
    edges.flush(m, "portal")


def hole_rect(centre, rx, ry, rows):
    """The rectangle of whole boards round a spall."""
    below = [t for t in rows if t <= centre[1] - ry * 1.15]
    above = [t for t in rows if t >= centre[1] + ry * 1.15]
    return (centre[0] - rx * 1.2, centre[0] + rx * 1.2, float(below[-1]), float(above[0]))


def spall(m, origin, along, normal, rect, centre, rx, ry, deep, rows, shifts, bars=True):
    """Concrete that has burst off its rusting steel: a ragged hollow in the face with a broken lip, the bars showing in it.
    A radial mesh, so the torn outline is its own edge loop and not a staircase of grid squares. Returns the places (s, t)
    the rust runs down from."""
    rng = m.rng
    O, A, N = (np.asarray(v, float) for v in (origin, along, normal))
    up = np.array((0.0, 1.0, 0.0))
    s0, s1, t0, t1 = rect
    cs, ct = centre
    seed = rng.uniform(0, 40)
    shift = shifts[min(len(rows) - 2, max(0, int(np.searchsorted(rows, ct)) - 1))]     # the crop of the board at its middle
    corners = [math.atan2((t - ct) / ry, (a - cs) / rx) for a in (s0, s1) for t in (t0, t1)]
    angles = np.sort(np.concatenate((np.linspace(-math.pi, math.pi, 72, endpoint=False), corners)))
    cos, sin = np.cos(angles), np.sin(angles)

    def reach(c, sn):
        """How far along each ray (in radii) the rectangle's side is."""
        k = np.full(len(c), 1e9)
        for along_, lo, hi in ((c * rx, s0 - cs, s1 - cs), (sn * ry, t0 - ct, t1 - ct)):
            with np.errstate(divide="ignore", invalid="ignore"):
                k = np.minimum(k, np.where(along_ > 1e-9, hi / along_, np.where(along_ < -1e-9, lo / along_, 1e9)))
        return k
    edge = reach(cos, sin)

    def torn(c, sn):
        z = c * 0 + seed
        return 1 + .75 * sdf.fbm(c * 1.6 + seed, sn * 1.6, z, 3) + .3 * sdf.fbm(c * 6.5 - seed, sn * 6.5, z, 2)
    radius = np.clip(torn(cos, sin), .45, edge - .06 / np.minimum(rx, ry) * .5)

    def point(f, hollow):
        """The ring at `f` radii (per angle), `hollow` metres behind the face: (positions, uvs)."""
        a, t = cs + cos * rx * f, ct + sin * ry * f
        pts = O + A * a[:, None] + up * t[:, None] + N * (.0035 - hollow)[:, None]
        return pts, np.stack((t, a + shift), 1)

    def floor(k):
        f = radius * k
        a, t = cs + cos * rx * f, ct + sin * ry * f
        lumps = rockkit.facets(a, t, a * 0 + seed, .09, int(seed)) * .045
        return point(f, np.maximum(deep * (1 - .42 * k ** 4) + lumps, deep * .3))
    rings = [floor(k) for k in (.08, .36, .62, .84, 1.0)]
    # The broken lip, back at the face. Its grain is unrolled outward by the depth of the wall below it, which laid flat
    # from the front would smear it some tenfold.
    lip, lip_uv = point(radius + .012 / rx, np.zeros(len(angles)))
    wall = .0035 - (rings[-1][0] - O) @ N
    out = np.stack((sin * ry, cos * rx), 1) / np.hypot(cos * rx, sin * ry)[:, None]
    rings.append((lip, lip_uv + out * wall[:, None]))
    outer = point(np.maximum(edge, radius + .02 / rx), np.zeros(len(angles)))

    def mesh(mat, triangles):
        places, points, uvs, faces = {}, [], [], []
        for tri in triangles:
            face_ = []
            for point_, uv in tri:
                key = tuple(np.round(point_ / 1e-4).astype(int))
                if key not in places:
                    places[key] = len(points)
                    points.append(point_)
                    uvs.append(uv)
                face_.append(places[key])
            if len(set(face_)) == 3:
                faces.append(face_)
        # Broken concrete: shared where it is nearly flat, split at its arrises.
        source, nrm, indexed = rockkit.smooth_groups(points, faces)
        m.add(mat, [points[k] for k in source], nrm, [uvs[k] for k in source], [tuple(int(k) for k in f) for f in indexed], metres_per_uv=1)

    def band(a, b):
        out = []
        for i in range(len(angles)):
            k = (i + 1) % len(angles)
            p, q, r, w = (a[0][i], a[1][i]), (b[0][i], b[1][i]), (b[0][k], b[1][k]), (a[0][k], a[1][k])
            out += [(p, q, r), (p, r, w)]
        return out
    # The hollow's floor: a fan to the middle, then ring to ring, then the lip.
    middle = (rings[0][0].mean(axis=0), rings[0][1].mean(axis=0))
    broken = [(middle, (rings[0][0][i], rings[0][1][i]), (rings[0][0][(i + 1) % len(angles)], rings[0][1][(i + 1) % len(angles)]))
              for i in range(len(angles))]
    for a, b in zip(rings, rings[1:]):
        broken += band(a, b)
    mesh("portal_spall", broken)
    mesh("portal", band(rings[-1], outer))

    sources = []
    if bars:
        def inside(a, t):
            u, v = (a - cs) / rx, (t - ct) / ry
            angle = np.arctan2(v, u)
            limit = np.interp(angle, angles, radius, period=2 * math.pi)
            return np.hypot(u, v) / limit

        # A bar's own bends and thickness come from a source of their own, so the stones laid after this stay where they are.
        own = random.Random(int(seed * 1000))

        def run(a, b, hold, snapped=False):
            pts = [O + A * s_ + up * t_ + N * (.0035 - hold) for s_, t_ in (a, b)]
            out = N * (rng.uniform(-.004, .016) + own.uniform(-.008, .01))
            side = A * (rng.uniform(-.008, .008) * 3)
            if snapped:     # rusted through: it stops partway, its end sprung out of the hole
                pts[1] = pts[0] + (pts[1] - pts[0]) * own.uniform(.4, .65) + N * .035 + A * own.uniform(-.05, .05)
            m.tube([pts[0], (pts[0] + pts[1]) / 2 + out + side, pts[1]], own.uniform(.0075, .0115), "rebar", 6)

        def chord(points):
            keep = [p for p, e in zip(points, inside(np.array([p[0] for p in points]), np.array([p[1] for p in points]))) if e < 1.07]
            return (keep[0], keep[-1]) if len(keep) > 8 else None
        # Half sunk in the broken floor, whose lumps swallow and bare them: standing clear and even they read as a grille.
        a = cs - rx * .55
        snapped = own.randrange(3)
        k = 0
        while a < cs + rx * .6:
            c = chord([(a + rng.uniform(-.004, .004), t) for t in np.arange(t0, t1, .02)])
            if c:
                run(c[0], c[1], deep * (rng.uniform(.34, .5) + .36), snapped=k == snapped)
                sources.append((a, c[0][1]))
                k += 1
            a += rng.uniform(.19, .32)
        c = chord([(a, ct + rng.uniform(-.05, .05)) for a in np.arange(s0, s1, .02)])
        if c:
            run(c[0], c[1], deep * .95)
    return sources


def plug(m, p, n, r):
    """A dark hole in a board face (a form tie's, a weep hole): a shallow disc through the face, so it sits on every board."""
    p, n = np.asarray(p, float), np.asarray(n, float)
    m.lathe([(r * 1.1, 0), (r, 1), (0, 1)], p - n * .004, p + n * (FRONT + .0016), "void", 9)


def tunnel():
    for n in ("sign_tunnel", "plate_tunnel"):
        poster_material(n, os.path.join(ART, n + ".png"))
    m = Model("tunnel", tex=1024, seed=401, tiled=True)
    m.crevice_grime = 0.0
    rng = m.rng
    stains = []            # (x, y, width, length, strength) of rust running down the front

    # Headwall: board-marked, the arch cut out of it, spalled where the steel has rusted through.
    O, A, N = (-PX, 0, 0), (1, 0, 0), (0, 0, 1)
    rows = board_rows(-.4, HW)
    shifts = [rng.random() * 3.0 for _ in rows]
    wanted = (((-5.0, 4.15), .5, .34, .1), ((4.95, 5.72), .36, .3, .085), ((-4.45, .98), .42, .3, .09), ((-2.8, 6.52), .6, .25, .095))
    spalls = [((c[0] + PX, c[1]), rx, ry, d) for c, rx, ry, d in wanted]
    holes = [hole_rect(c, rx, ry, rows) for c, rx, ry, _d in spalls]
    board_face(m, O, A, N, 2 * PX, -.4, HW, arch=(PX, R, SP), holes=holes, shifts=shifts)
    for (c, rx, ry, d), rect in zip(spalls, holes):
        for s, t in spall(m, O, A, N, rect, c, rx, ry, d, rows, shifts):
            stains.append((s - PX, t, rng.uniform(.035, .08), rng.uniform(.7, 1.9), rng.uniform(.6, 1.0)))
    for s in (-1, 1):
        face(m, "portal", [(s * PX, -.4, .004), (s * PX, HW, .004), (s * PX, HW, -T), (s * PX, -.4, -T)], (s, 0, 0))
        m.collide_box(s * (PX + R) / 2, -T / 2, (PX - R) / 2, T / 2, -.4, HW, tag="tunnel headwall")
    m.collide_box(0, -T / 2, R, T / 2, SP + R - .9, HW, tag="tunnel headwall")
    # Form ties: the holes they left, in rows, some weeping rust.
    for t in (1.55, 2.9, 4.25, 5.6, 6.95):
        for x in np.arange(-6.05, 6.3, 1.21):
            if t < SP + R + .55 and abs(x) < (R + .75 if t < SP else math.sqrt(max(0.0, (R + .75) ** 2 - (t - SP) ** 2))):
                continue
            if any(h[0] - .1 < x + PX < h[1] + .1 and h[2] - .1 < t < h[3] + .1 for h in holes):
                continue
            if abs(x) < 1.5 and t > 6.4 or 3.8 < x < 5.7 and 1.7 < t < 2.7:
                continue
            plug(m, (x, t, 0), (0, 0, 1), .022)
            if rng.random() < .3:
                stains.append((x, t, .022, rng.uniform(.25, .8), rng.uniform(.4, .8)))
    # The coping, cast in lengths.
    xs = np.linspace(-PX - .25, PX + .25, 8)
    for x0, x1 in zip(xs, xs[1:]):
        y = HW + .15 + rng.uniform(-.006, .006)
        m.beam((x0 + .007, y, -T / 2 + .1), (x1 - .007, y + rng.uniform(-.004, .004), -T / 2 + .1), T + .5, .34, "portal_coping", chamfer=.045)
    # Dressed granite round the opening: quoins up the jambs, voussoirs over the arch, a keystone.
    for s in (-1, 1):
        y = -.1
        k = 0
        while y < SP - .1:
            h_ = rng.uniform(.4, .52)
            deep = .62 if k % 2 == 0 else .42
            z = -.07 + rng.uniform(-.006, .012)
            m.beam((s * (R + deep / 2), y, z), (s * (R + deep / 2), min(y + h_, SP) - .014, z), deep, .34, "granite_dressed",
                   up=(0, 0, 1), chamfer=.038)
            y += h_
            k += 1
    NV = 17
    for i in range(NV):
        a0, a1 = math.pi * i / NV, math.pi * (i + 1) / NV
        am = (a0 + a1) / 2
        key = i == NV // 2
        deep = .78 if key else rng.uniform(.5, .6)
        rad = np.array((-math.cos(am), math.sin(am), 0))
        tan = np.array((math.sin(am), math.cos(am), 0))
        c = np.array((0, SP, -.07 + (.05 if key else rng.uniform(-.006, .012)))) + rad * (R + deep / 2)
        L = (R + deep / 2) * (a1 - a0) - .016
        m.beam(c - tan * L / 2, c + tan * L / 2, .34 + (.08 if key else 0), deep, "granite_dressed", up=rad, chamfer=.038)
    # The name of the tunnel cast into the wall over the keystone, and the closure notice bolted to a pier.
    m.beam((-1.38, HW - .62, .0), (1.38, HW - .62, .0), .92, .03, "portal_coping", up=(0, 0, 1), chamfer=.008)
    m.poster("plate_tunnel", (0, HW - .62, .0165), (1, 0, 0), (0, 1, 0), 2.6, .82, density=2)
    m.box((4.75, 2.2, .022), (1.56, .7, .034), "galv", chamfer=.004)
    m.poster("sign_tunnel", (4.75, 2.2, .0405), (1, 0, 0), (0, 1, 0), 1.5, .64, density=3)
    for (x, y) in ((4.05, 2.48), (5.45, 2.48), (4.05, 1.92), (5.45, 1.92)):
        m.bolt((x, y, .04), (0, 0, 1), .014, "rail_rust")
        stains.append((x, y - .36 if y < 2.2 else y, .02, rng.uniform(.3, .7), .75))

    # Wing walls step down along the cutting on both sides.
    for s in (-1, 1):
        a = np.array((s * (PX - .3), 0.0, .0))
        d = np.array((s * .42, 0, .907))           # as the colliders have always had it (a hair short of unit)
        unit = d / np.linalg.norm(d)
        inward = np.array((-s * unit[2], 0, s * unit[0]))
        if inward[0] * s > 0:
            inward = -inward
        hs = (6.2, 4.9, 3.6, 2.3)
        for i, h_ in enumerate(hs):
            p0, p1 = a + d * (i * 2.1), a + d * ((i + 1) * 2.1 + .02)
            w = .62 - i * .014
            length = float(np.linalg.norm(p1 - p0))
            board_face(m, p0 + inward * w / 2, unit, inward, length, -.5, h_)
            board_face(m, p1 - inward * w / 2, -unit, -inward, length, -.5, h_)
            for q, way in ((p1, d),) + (((p0, -d),) if i == 0 else ()):
                e = inward * (w / 2 + .004)
                face(m, "portal", [q + e + (0, -.5, 0), q - e + (0, -.5, 0), q - e + (0, h_, 0), q + e + (0, h_, 0)], way)
            m.beam(p0 + (0, h_ + .08, 0) - d * .05, p1 + (0, h_ + .08, 0) + d * .05, .82 - i * .014, .2, "portal_coping", chamfer=.04)
            # Weep holes at the foot, where the hill behind drains.
            for k in (.55, 1.55):
                plug(m, p0 + d * k + inward * w / 2 + (0, .42, 0), inward, .045)
            m.collide_post(p0[0], p0[2], p1[0], p1[2], .36, 0, h_, "wing wall")

    # The lining: concrete with ribs, a cable run and dead lamps.
    def lining(u, v):
        # Six millimetres inside the masonry, so the lining never shares a plane with the piers or the dressed stone.
        x, y, nx, ny = profile(u)
        return np.array((x + nx * .006, y + ny * .006, .0 - v * DEPTH))
    m.surface("portal_lining", lining, 48, 10, (2 * (2 * SP + math.pi * R), 2 * DEPTH), flip=True, density=.7)
    for zr in (-1.6, -3.6, -5.6):
        NS = 26
        for i in range(NS):
            x0, y0, nx0, ny0 = profile(i / NS)
            x1, y1, nx1, ny1 = profile((i + 1) / NS)
            nx, ny = (nx0 + nx1) / 2, (ny0 + ny1) / 2
            m.beam((x0 + nx * .06, y0 + ny * .06, zr), (x1 + nx * .06, y1 + ny * .06, zr), .34, .16, "portal_lining", up=(nx, ny, 0), chamfer=.025)
    m.box((0, HW / 2, -DEPTH - .2), (2 * R + .4, HW, .3), "void", chamfer=.002)
    for s in (-1, 1):
        m.collide_box(s * (R + .3), -DEPTH / 2, .3, DEPTH / 2, 0, HW, tag="tunnel wall")
    m.tube([(-R + .1, 3.0, .4), (-R + .1, 3.0, -DEPTH + 2.5)], .03, "rubber", 8)
    m.tube([(-R + .13, 3.12, .4), (-R + .13, 3.1, -1.9), (-R + .5, 2.2, -2.6), (-R + .9, .4, -2.9)], .016, "rubber", 6)
    for z in (-.3, -1.0, -2.2):
        m.box((-R + .06, 3.0, z), (.1, .1, .05), "iron", chamfer=.006)
    for z in (-.8, -2.8):
        m.box((0, SP + R - .14, z), (.34, .12, .7), "iron_black", chamfer=.012)
        m.lathe([(.12, 0), (.14, .5), (.12, 1)], (0, SP + R - .26, z - .26), (0, SP + R - .26, z + .26), "glass", 10)
        m.tube([(0, SP + R - .02, z), (0, SP + R - .09, z)], .02, "iron", 6)

    # Roadway: the tarmac runs a few metres in under the fall, a drain either side between a kerb and the wall.
    m.box((0, -.03, -DEPTH / 2 + .6), (2 * R - .02, .14, DEPTH + 1.2), "tunnel_road", chamfer=.004)
    m.collide_box(0, -DEPTH / 2 + .6, R, DEPTH / 2 + .6, -.2, .04, tag="tunnel road")
    for s in (-1, 1):
        z = 2.6
        while z > -3.6:
            length = rng.uniform(.85, 1.05)
            tilt = rng.uniform(-.008, .008)
            m.beam((s * (R - .44), .07 + tilt, z), (s * (R - .44) + rng.uniform(-.012, .012), .07 - tilt, z - length + .025), .15, .13,
                   "portal_coping", chamfer=.022)
            z -= length
        # The wet floor of the drain.
        m.beam((s * (R - .2), .038, 2.6), (s * (R - .2), .038, -3.6), .3, .012, "portal_lining", chamfer=.002)

    # The fall: a talus slope from the road to the crown, big blocks bedded in it, smaller stuff run out towards the mouth.
    def pile(x, z):
        t = max(0.0, min(1.0, (-2.0 - z) / 3.4))
        edge = 1 - .12 * (abs(x) / R) ** 2
        lumps = float(rockkit.facets(np.array(x), np.array(z * 1.3), np.array(.0), .55, 77)) * .42 * min(1.0, t * 3)
        return (SP + R + .3) * (t ** .85) * edge + lumps
    m.surface("crag_broken", lambda u, v: np.array(((u - .5) * (2 * R - .04), pile((u - .5) * 2 * R, -2.0 - v * 3.6) + .02, -2.0 - v * 3.6)),
              34, 36, (12, 9), density=1.3)
    spots = [(-1.9, -2.5, 1.0), (.6, -2.9, 1.25), (2.2, -2.7, .85), (-.8, -3.6, 1.2), (1.7, -3.9, 1.15), (-2.3, -3.9, .9), (.2, -4.5, 1.3),
             (-1.5, -4.8, 1.0), (2.1, -4.9, .95), (.6, -5.4, 1.1), (-.9, -5.6, .9)]
    for i, (x, z, r) in enumerate(spots):
        rockkit.angular_rock(m, (x, pile(x, z) + r * .2, z), (r * .7, r * .5, r * .62), "crag" if i % 3 else "crag_broken",
                             cuts=12, level=3, tilt=.6, chip=.16 * r)
    for _ in range(70):
        x, z = rng.uniform(-2.8, 2.8), rng.uniform(-5.2, -2.1)
        size = rng.uniform(.13, .38)
        rockkit.angular_rock(m, (x, pile(x, z) + size * .2, z), (size, size * .65, size * .8), "crag_broken", cuts=8, level=1, tilt=.7)
    # Blocks that came all the way out.
    out = [(-1.3, -1.1, .62), (1.5, -.6, .5), (.3, -1.5, .7), (2.4, -1.5, .42), (-2.3, .2, .38), (.9, .6, .3)]
    for i, (x, z, r) in enumerate(out):
        rockkit.angular_rock(m, (x, r * .46, z), (r * .98, r * .7, r * .86), "crag" if i % 2 else "crag_broken",
                             cuts=11, level=3 if r > .4 else 2, tilt=.3, chip=.15 * r)
        m.collide_post(x, z, x, z, r * .9, 0, r * 1.1, "fallen rock")
    road = lambda z: .04 if z < 1.15 else 0.0      # the slab ends just outside the mouth
    for cx, cz, count, spread, lo, hi in ((.2, -.6, 34, 2.6, .08, .26), (-.6, 1.6, 16, 2.2, .05, .16)):
        for _ in range(count):
            a, q = rng.random() * 6.28, rng.random() ** .6 * spread
            x, z = max(-2.45, min(2.45, cx + math.cos(a) * q)), cz + math.sin(a) * q * .8
            size = rng.uniform(lo, hi)
            stone(m, x, z, size, "crag_broken", level=1 if size > .13 else 0, cuts=6, sink=.3, y=road(z))
            for _ in range(2):
                a, b = x + rng.uniform(-.4, .4), z + rng.uniform(-.4, .4)
                stone(m, a, b, rng.uniform(.025, .06), level=0, cuts=4, y=road(b))
    # Lumps of the portal's own concrete among the stones.
    for x, z, size in ((-2.2, 1.3, .2), (1.9, .9, .15), (-.4, .2, .24)):
        stone(m, x, z, size, "portal_spall", level=2, cuts=7, y=road(z))
    m.collide_box(0, -4.6, R, 2.4, 0, HW, tag="rockfall")
    m.collide_box(0, -2.6, R, .5, 0, 1.6, tag="rockfall")
    m.radius = 13
    weather(m, stains)
    return m


def weather(model, stains):
    """What the generic bake cannot know, painted into the macro map per texel: rust running down from the burst steel and
    the fixings, rain and lime streaks under the copings, a wet ring round the arch, water lying in the drains, and the
    daylight dying down the bore."""
    def finish(obj, macro):
        size = macro.shape[0]
        mask, position, normal, material = rockkit.raster(obj, size)
        names = sorted(model.parts)
        p = position[mask].astype(float)
        nz = normal[mask][:, 2]
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        concrete = np.isin(material[mask], [i for i, n in enumerate(names) if n.startswith("portal")])
        ragged = sdf.fbm(x * 9.0, y * 2.4, z * 9.0, 3)
        fine = sdf.fbm(x * 31.0, y * 7.0, z * 31.0, 2)
        rust = np.zeros(len(p))
        front = (z > -.12) & (z < .12) & (np.abs(x) < PX + .05)
        for sx, sy, width, length, strength in stains:
            wander = x - sx + .035 * np.sin(y * 7.3 + sx * 5) + .05 * ragged
            run = np.clip((sy - y) / length, 0, 1)
            f = np.exp(-(wander / (width * (1 + 1.6 * run))) ** 2) * (y <= sy + .05) * np.clip(1 - run, 0, 1) ** .7
            rust = np.maximum(rust, f * strength * np.clip(1 + .9 * fine, 0, 1.3))
        rust = np.where(front, rust, 0)
        # Streaks under the copings: the same rain on the headwall and the wing walls, along whichever way the face runs.
        wing = (np.abs(x) > PX - .45) & (z > .12)
        run = np.where(wing, z * 1.1 + np.abs(x) * .45, x)
        comb = np.sin(run * 9.7) + np.sin(run * 23.3 + 1.3) + np.sin(run * 4.1 + 2.0) + 1.6 * ragged
        top = np.where(wing, np.interp(z, (0, 1.9, 1.95, 3.8, 3.85, 5.7, 5.75, 8), (6.2, 6.2, 4.9, 4.9, 3.6, 3.6, 2.3, 2.3)), HW)
        drop = np.clip((top - y) / (1.2 + 1.5 * np.clip(np.sin(run * 3.3) * .5 + .5, 0, 1)), 0, 1)
        outer = (front | wing) & (np.abs(nz) + wing > .5)
        streak = np.where(outer, sdf.smoothstep(.5, 2.1, comb) * (1 - drop) ** .8 * .85, 0)
        ring = np.sqrt(x ** 2 + np.maximum(y - SP, 0) ** 2) - R
        wet = np.where(front, sdf.smoothstep(.95, .35, ring + .22 * ragged) * sdf.smoothstep(3.4, 5.4, y) * .7, 0)
        # Each board took the light and the damp its own way, and each pour was mixed a little differently.
        board = np.searchsorted(board_rows(-.4, HW), y)
        lift = np.floor(board / LIFT)
        tone = np.where(outer, ((np.sin(board * 12.9898) * 43758.5453) % 1) * .07 + ((np.sin(lift * 7.233 + 2) * 1573.1) % 1) * .1, 0)
        # Water through the joints of the lining, and lying in the drains.
        inside = (z < -.15) & (np.abs(x) < R + .1) & (y < SP + R + .1)
        seep = np.where(inside, sdf.smoothstep(.3, 1.7, np.sin(z * 7.1) + np.sin(z * 2.3 + 1) + 1.4 * ragged) * .75, 0)
        drain = np.where((y < .075) & (np.abs(np.abs(x) - (R - .22)) < .2), 1.0, 0)
        # Broad blooms of dirt and damp, so the boards' own stripes never read as one regular pattern.
        bloom = np.where(outer, sdf.smoothstep(-.05, .55, sdf.fbm(x * .75 + 4, y * 1.05, z * .75, 3) + .25 * ragged) * .55, 0)
        damp = np.clip(np.maximum.reduce((streak + tone, wet, seep, drain * .9, bloom)) * np.where(concrete, 1, 0), 0, 1)
        fade = np.where(np.abs(x) < R + .25, 1 - .82 * sdf.smoothstep(-.9, -6.2, z) * sdf.smoothstep(HW, SP + R, y), 1.0)
        fill = np.zeros((size, size, 4), np.float32)
        unlit = np.isin(material[mask], rockkit.sculpted_slots(model)) & (z < -.5) & (np.abs(x) < R + .25)
        fill[mask] = np.stack((fade, damp, rust * concrete, np.where(unlit, 1.0, 0.0)), 1)
        fill = rockkit.dilate(fill, mask)
        solid = np.zeros((size, size), np.float32)
        solid[mask] = concrete
        solid = rockkit.dilate(solid[..., None], mask)[..., 0] > .5
        macro = macro.copy()
        macro[..., 0] *= fill[..., 0]
        macro[..., 2] = np.maximum(macro[..., 2], fill[..., 1])
        # Concrete has no tone of its own in A: that channel is the rust. On the sculpted stone A is lichen, and none grows
        # down the bore; everything else keeps its tone there (the dark is the occlusion's alone).
        macro[..., 3] = np.where(solid, fill[..., 2], macro[..., 3] * (1 - fill[..., 3]))
        return macro
    model.finish_macro = finish


ASSETS = {"tunnel": (tunnel, None)}
