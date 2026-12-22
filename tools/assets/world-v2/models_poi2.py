"""Second batch of places: things a walker comes across between the big sites."""
import math
import os

import numpy as np

from kit import Model, poster_material, ROOT, RECIPES
import parts_places as hp
import parts_hq as hq

# Older, dirtier versions of the kit's finishes: these places have stood open for decades.
RECIPES["block_old"] = dict(proc="concrete", blocks=True, moss=1.0, streak=1.0)
RECIPES["concrete_old"] = dict(proc="concrete", moss=.9, streak=.9)
RECIPES["olive_old"] = dict(proc="metal", age=.62, seam=.3, edgew=.6, paint=(0.1, 0.12, 0.05), metal=0.0, rough=0.6, bump=0.05, streak=.6)
RECIPES["red_old"] = dict(proc="metal", age=.6, seam=.2, edgew=.6, paint=(0.34, 0.035, 0.02), metal=0.0, rough=0.55, bump=0.04)
RECIPES["white_old"] = dict(proc="metal", age=.58, seam=.2, edgew=.6, paint=(0.55, 0.53, 0.47), metal=0.0, rough=0.6, bump=0.04)
RECIPES["tin_old"] = dict(proc="metal", age=0.66, seam=.3, edgew=.3, paint=(0.3, 0.32, 0.32), metal=0.15, rough=0.75, bump=0.12, streak=.5)

ART = os.path.join(ROOT, "assets/world-v2/art")


def ring_of_stones(m, r_in, r_out, y, h, per, mat="fieldrock", twist=0.0, res=(3, 2, 2), top=.86, cuts=4, rough=.06):
    """One course of wedge-shaped fieldstones round a circle, bottom at y, joints staggered by `twist`."""
    rng = m.rng
    a = twist
    while a < twist + math.tau - .02:
        span = math.tau / per * rng.uniform(.62, 1.4)
        if twist + math.tau - a - span < math.tau / per * .55:
            span = twist + math.tau - a
        mid = a + span / 2
        t = np.array((-math.sin(mid), 0, math.cos(mid)))
        rad = np.array((math.cos(mid), 0, math.sin(mid)))
        rm, depth = (r_in + r_out) / 2 + rng.uniform(-.014, .016), (r_out - r_in) / 2
        hy = h / 1.66 * rng.uniform(.9, 1.06)
        length = rm * span / 2 - rng.uniform(.004, .01)
        wedge = depth / rm * .9
        # `ez` of this frame points inward, so the inner end is the narrow one.
        which = "fieldrock_dark" if mat == "fieldrock" and rng.random() < .2 else mat
        hp.stone(m, rad * rm + (0, y + .83 * hy + rng.uniform(-.006, .006), 0), (length, hy, depth * rng.uniform(.93, 1.08)), which, ex=t,
                 res=res, cuts=rng.randrange(cuts - 1, cuts + 2), rough=rough, flat_bottom=.83, flat_top=top, uv_scale=1.5,
                 deform=lambda q, w=wedge: np.array((q[0] * (1 - w * q[2]), q[1], q[2])))
        a += span


def well():
    """A dug well with a windlass under a small roof. The rope still goes down."""
    m = Model("well", tex=512, seed=211, tiled=True)
    rng = m.rng
    RIM = .92415348059348                  # the old collider's height, kept
    # Four courses of fieldstone on a lime bed, then wide capstones overhanging both ways.
    H = .212
    for c in range(4):
        ring_of_stones(m, .5, .8, -.055 + c * H, H, 11, twist=c * .29 + rng.uniform(-.05, .05))
    hp.turn(m, [(.57, 0), (.735, 0), (.735, 1), (.57, 1), (.57, 0)], (0, -.1, 0), (0, .8, 0), "stone_mortar", 44)
    ring_of_stones(m, .458, .856, -.055 + 4 * H - .012, .14, 8, mat="flagstone", twist=.2, res=(5, 2, 3), top=.74, cuts=2, rough=.03)
    # The shaft: black a little way down.
    hp.turn(m, [(0, 0), (.57, 0)], (0, .08, 0), (0, .081, 0), "void", 24)
    m.collide_post(0, 0, 0, 0, .86, 0, RIM, "well")
    # Two posts let into the ground against the wall, braced, carrying the windlass and the roof.
    H = 2.3
    for s in (-1, 1):
        hp.post(m, (s * .93, -.15, 0), (s * .93, H, 0), .074, "logwood", sides=14, checks=3, taper=.08, sweep=.008)
        for e in (-1, 1):
            m.beam((s * .955, .0, e * .62), (s * .945, 1.0, e * .055), .058, .064, "wood_dark", up=(s, 0, 0), chamfer=.008)
            hp.washer_bolt(m, (s * .976, .93, e * .09), (s, 0, 0), r=.011)
            hp.stone(m, (s * .955, .02, e * .63), (.11, .06, .1), "fieldrock", res=(2, 2, 2), cuts=3)
        m.collide_post(s * .93, 0, s * .93, 0, .09, 0, H, "well post")
        # Iron straps round the post above and below the axle, bolted through.
        for y in (1.36, 1.56):
            hp.turn(m, [(.076, 0), (.082, .2), (.082, .8), (.076, 1)], (s * .93, y - .022, 0), (s * .93, y + .022, 0), "hoop_iron", 24)
            hp.washer_bolt(m, (s * 1.012, y, 0), (s, 0, 0), r=.008)
    # Axle, rope drum, the rope wound on it, the crank.
    hp.post(m, (-1.04, 1.46, 0), (1.08, 1.46, 0), .05, "wood_dark", sides=16, checks=2, taper=0, sweep=0, depth=.008, wobble=.006)
    hp.turn(m, [(.05, 0), (.088, .03), (.088, .97), (.05, 1)], (-.29, 1.46, 0), (.29, 1.46, 0), "wood_dark", 20)
    for x in (-.31, .31):
        hp.turn(m, [(.05, 0), (.135, .08), (.14, .2), (.14, .8), (.135, .92), (.05, 1)], (x - .02, 1.46, 0), (x + .02, 1.46, 0), "wood_dark", 22)
        for th in range(4):
            a_ = th * math.pi / 2 + .4
            m.bolt((x + math.copysign(.02, x), 1.46 + math.sin(a_) * .1, math.cos(a_) * .1), (x, 0, 0), .007, "hoop_iron")
    hp.coil(m, (-.27, 1.46, 0), (.12, 1.46, 0), .101, .015, 13)
    hp.coil(m, (-.2, 1.46, 0), (.03, 1.46, 0), .126, .015, 7, start=1.3)
    m.tube([(1.06, 1.46, 0), (1.15, 1.46, 0), (1.15, 1.2, .1), (1.2, 1.2, .1)], .014, "pipe_rust", 10)
    m.tube([(1.18, 1.2, .1), (1.36, 1.2, .1)], .009, "iron_black", 8)
    hp.turn(m, [(0, 0), (.02, 0), (.027, .12), (.022, .5), (.026, .9), (.016, 1), (0, 1)], (1.2, 1.2, .1), (1.34, 1.2, .1), "wood_dark", 14)
    # Rope: off the drum and straight down the shaft, still twisting.
    hp.rope(m, [(.012, 1.46, .127), (.055, 1.32, .132), (.06, 1.1, .1), (.075, .8, .065), (.05, .45, .085), (.06, .1, .07)], .016)
    # Roof: ridge between the posts, short rafters, boards with one slipped.
    hp.post(m, (-1.18, H + .03, 0), (1.18, H + .03, 0), .048, "wood_dark", sides=10, checks=1, taper=0, sweep=0, depth=.008, wobble=.008)
    for x in (-.93, 0, .93):
        for s in (-1, 1):
            m.beam((x, H + .06, s * .015), (x, H - .36, s * .62), .048, .068, "wood_dark", up=(0, .83, s * .56), chamfer=.006)
            hp.washer_bolt(m, (x + .03, H + .02, s * .06), (1, 0, 0), r=.008)
    for s in (-1, 1):
        for i in range(5):
            t0 = i / 5
            y = H + .1 - t0 * .5 + i * .001
            z = s * (t0 * .74 + .02)
            if s == 1 and i == 3:
                # One board is half gone: its stub hangs on two nails, the rest lies in the grass.
                m.plank((-1.12, y, z), (-.55, y - .03, z + .01), .19, .022, "wood", up=(0, .83, s * .56), warp=0, segs=1)
                m.nail(np.array((-.93, y - .01, z + .0033)) + np.array((0, .83, s * .56)) * .0112, (0, .83, s * .56), mat="iron")
                continue
            x0, x1 = -1.12 + rng.uniform(-.05, .04), 1.12 + rng.uniform(-.04, .05)
            m.plank((x0, y, z), (x1, y, z), rng.uniform(.19, .205), .022, "wood", up=(0, .83, s * .56), warp=.0, segs=1)
            n, down = np.array((0, .83, s * .56)), np.array((0, -.56, s * .83))
            for x in (-.93, 0, .93):
                for d_ in (-.05, .055):
                    m.nail(np.array((x + rng.uniform(-.008, .008), y, z)) + n * .0112 + down * d_, n, mat="iron")
    m.plank((-1.5, .013, .95), (-1.2, .016, -1.05), .2, .022, "wood", warp=.012)
    # A worn slab to stand on, and a tin dipper left on the rim.
    hp.stone(m, (-.02, .012, 1.14), (.52, .085, .27), "flagstone", ex=(1, 0, .045), res=(6, 2, 4), cuts=7, flat_bottom=.6, flat_top=.5, rough=.05, k=6, uv_scale=1.5)
    hp.turn(m, [(0, 0), (.055, .03), (.061, .95), (.065, 1), (.058, 1), (.052, .08), (0, .08)], (.35, RIM - .001, .58), (.35, RIM + .1, .58), "galv", 20)
    m.tube([(.41, RIM + .075, .58), (.5, RIM + .09, .59), (.57, RIM + .078, .6)], .006, "galv", 6)
    m.radius = 2.2
    return m


def rubble(m, cx, cz, n, spread, mat="stone", size=(.12, .3)):
    """Stones that came off a wall and stayed where they fell."""
    rng = m.rng
    for _ in range(n):
        a, r = rng.random() * math.tau, rng.random() ** .6 * spread
        s_ = rng.uniform(*size)
        x, z = cx + math.cos(a) * r, cz + math.sin(a) * r
        t = rng.random() * math.tau
        d = np.array((math.cos(t), 0, math.sin(t))) * s_ * .7
        c = np.array((x, s_ * .3, z))
        m.beam(c - d, c + d, s_ * rng.uniform(.7, 1.1), s_ * rng.uniform(.5, .8), mat, chamfer=s_ * .22)


def laid(m, p, along, inward, length, h, depth, mat="fieldrock", res=(3, 2, 3), cuts=4):
    """One stone laid in a course: its face at `p` (bottom middle), `along` the run, its body reaching `inward`."""
    rng = m.rng
    along, inward = np.asarray(along, float), np.asarray(inward, float)
    hy = h / 1.66
    which = "fieldrock_dark" if mat == "fieldrock" and rng.random() < .2 else mat
    c = np.asarray(p, float) + inward * (depth / 2) + (0, .83 * hy - .008, 0)
    hp.stone(m, c, (length / 2, hy, depth / 2 * rng.uniform(1.0, 1.12)), which, ex=along, res=res, cuts=rng.randrange(cuts, cuts + 3),
             rough=.075, flat_bottom=.83, flat_top=.86, uv_scale=1.5)


def footing(m, a, b, top, t=.4, h=.19, y0=-.06, mat="fieldrock"):
    """A low dry-laid footing from a to b (x, z), its ragged height `top(s)`, over a bed of lime."""
    rng = m.rng
    a, b = np.array((a[0], 0, a[1]), float), np.array((b[0], 0, b[1]), float)
    L = float(np.linalg.norm(b - a))
    d = (b - a) / L
    n = np.cross(d, (0, 1, 0))
    y, c = y0, 0
    while y < y0 + 4 * h:
        s = -.04 if c % 2 else .1
        hh = h * rng.uniform(.9, 1.1)
        while s < L - .02:
            ln = min(rng.uniform(.24, .52), L + .08 - s)
            if L - s - ln < .14:
                ln = L + .03 - s
            mid = (s + ln / 2) / L
            if y + hh * .55 < top(min(1.0, max(0.0, mid))):
                p = a + d * (s + ln / 2) + n * (t / 2 + rng.uniform(-.025, .03)) + (0, y - rng.uniform(.0, .008), 0)
                laid(m, p, d, -n, ln - .014, hh, t + rng.uniform(-.04, .03), mat, res=(3, 2, 2))
            s += ln
        y += hh
        c += 1
    lo = min(top(i / 10) for i in range(11))
    m.density = .25
    hp.hewn_box(m, (a + b) / 2 + (0, (lo - .06 + y0) / 2, 0), (L - .06, max(.06, lo - .06 - y0), t - .12), "stone_mortar", ex=d, bevel=.02, jitter=0)
    m.density = 1


def scatter_stones(m, cx, cz, n, spread, size=(.09, .2), mat="fieldrock"):
    """Stones that came off a wall and stayed where they fell, settled into the ground."""
    rng = m.rng
    for _ in range(n):
        a, r = rng.random() * math.tau, rng.random() ** .6 * spread
        s_ = rng.uniform(*size)
        t = rng.random() * math.tau
        tilt = rng.uniform(-.2, .2)
        hp.stone(m, (cx + math.cos(a) * r, s_ * .42, cz + math.sin(a) * r), (s_ * rng.uniform(.85, 1.25), s_ * .62, s_ * rng.uniform(.6, .9)), mat,
                 ex=(math.cos(t), 0, math.sin(t)), ey=(tilt, 1, tilt * .5), res=(2, 2, 2), cuts=5, rough=.09, flat_bottom=.72, uv_scale=1.6)


def chimney(m, cx, cz, hx, hz):
    """A fieldstone hearth and stack, course by course, firebox facing +x. Returns the top height."""
    rng = m.rng
    H_BASE, H_TOP = 1.55, 4.5
    OPEN_HW, OPEN_H = .45, 1.0
    y, c = -.08, 0

    def soot(x, z, yy):
        if x < cx or yy < OPEN_H - .1:
            return False
        w = .56 * (1 - (yy - OPEN_H) / 1.6 * .55) * (1 + .12 * math.sin(yy * 9))
        return yy < 2.45 and abs(z - cz) < w + rng.uniform(-.08, .08)
    while y < H_TOP:
        hh = rng.choice((.15, .17, .19, .21, .24, .27)) * rng.uniform(.94, 1.06)
        if y < H_BASE:
            ex, ez = hx, hz
        else:
            k = min(1, (y - H_BASE) / .5)
            ex, ez = hx - .12 * k, hz - .48 * k
        t = .24
        long_x = c % 2 == 0
        faces = ((np.array((cx + ex, 0, cz)), np.array((0, 0, 1.0)), np.array((-1.0, 0, 0)), ez if long_x else ez - t, 0),
                 (np.array((cx - ex, 0, cz)), np.array((0, 0, -1.0)), np.array((1.0, 0, 0)), ez if long_x else ez - t, 1),
                 (np.array((cx, 0, cz - ez)), np.array((1.0, 0, 0)), np.array((0, 0, 1.0)), ex - t if long_x else ex, 2),
                 (np.array((cx, 0, cz + ez)), np.array((-1.0, 0, 0)), np.array((0, 0, -1.0)), ex - t if long_x else ex, 3))
        for mid, along, inward, half, f in faces:
            s = -half
            while s < half - .02:
                ln = min(rng.uniform(.18, .44) * rng.choice((.8, 1, 1, 1.35)), half - s)
                if half - s - ln < .13:
                    ln = half - s
                p = mid + along * (s + ln / 2)
                s += ln
                # The firebox mouth, and the top that fell.
                if f == 0 and y < OPEN_H - .06 and abs(p[2] - cz) < OPEN_HW + ln / 2 - .03:
                    if abs(p[2] - cz) < OPEN_HW:
                        continue
                    edge = OPEN_HW * np.sign(p[2] - cz) + cz
                    lo, hi = sorted((edge, p[2] + np.sign(p[2] - cz) * ln / 2))
                    p = np.array((p[0], 0, (lo + hi) / 2))
                    ln = hi - lo
                    if ln < .08:
                        continue
                # The top fell unevenly; the threshold depends only on where a stone is, so none is left over a gap.
                if y > H_TOP - .75 and y + hh * .5 > H_TOP - .62 + .5 * ((p[2] - cz) / .5 + (p[0] - cx) / .6) * .5 + .09 * math.sin(p[0] * 13 + p[2] * 17):
                    continue
                mat = "soot_rock" if soot(p[0], p[2], y) else "fieldrock"
                out = rng.uniform(-.012, .018)
                laid(m, p - inward * out + (0, y, 0), along, inward, ln - .012, hh, t + rng.uniform(-.03, .02), mat)
        y += hh
        c += 1
    # The core behind the face stones, set back so the joints are shadowed lime and not daylight.
    m.density = .25
    core = "stone_mortar"
    hp.hewn_box(m, (cx - .17, (H_BASE - .08) / 2, cz), (2 * hx - .46, H_BASE + .06, 2 * hz - .16), core, bevel=.02, jitter=0)
    for s in (-1, 1):
        hp.hewn_box(m, (cx + hx - .2, (OPEN_H - .1) / 2, cz + s * (OPEN_HW + (hz - .08 - OPEN_HW) / 2)), (.28, OPEN_H - .06, hz - .08 - OPEN_HW), core, bevel=.02, jitter=0)
    hp.hewn_box(m, (cx + hx - .2, (OPEN_H + H_BASE) / 2 + .02, cz), (.28, H_BASE - OPEN_H, 2 * hz - .16), core, bevel=.02, jitter=0)
    hp.hewn_box(m, (cx, (H_BASE + H_TOP - .75) / 2, cz), (2 * hx - .4, H_TOP - .75 - H_BASE, 2 * (hz - .48) - .14), core, bevel=.02, jitter=0)
    hp.hewn_box(m, (cx, H_BASE + .2, cz), (2 * hx - .4, .42, 2 * (hz - .28) - .1), core, bevel=.05, jitter=0)
    m.density = 1
    # The firebox: its sides and back lined and black, the ash bed, a charred oak lintel over it.
    fx0, fx1 = cx + hx - .34, cx + hx - .06
    for z, s in ((cz - OPEN_HW, 1), (cz + OPEN_HW, -1)):
        hp.hewn_box(m, ((fx0 + fx1) / 2, OPEN_H / 2, z - s * .02), (fx1 - fx0, OPEN_H + .04, .04), "soot_rock", bevel=.008, jitter=.004)
    for k in range(5):
        y0 = k * .2
        s = -OPEN_HW
        while s < OPEN_HW - .02:
            ln = min(rng.uniform(.2, .38), OPEN_HW - s)
            if OPEN_HW - s - ln < .12:
                ln = OPEN_HW - s
            laid(m, (fx0 + .02, y0 - .02, cz + s + ln / 2), (0, 0, 1), (-1, 0, 0), ln - .01, .2, .1, "soot_rock", res=(3, 2, 2), cuts=3)
            s += ln
    hp.hewn_box(m, ((fx0 + fx1) / 2, .012, cz), (fx1 - fx0 + .02, .02, 2 * OPEN_HW), "soot_rock", bevel=.004, jitter=0)
    hp.charred(m, (cx + hx - .1, OPEN_H + .09, cz - .66), (cx + hx - .1, OPEN_H + .09, cz + .66), .105, square=True, groove=.008, ragged=(False, False))
    return H_TOP


def ash_mound(m, c, r, h, mat="ashes", nu=40, nv=6):
    """A drift of cold ash, lumpy, its edge ragged where it thins into the floor, studded with charcoal."""
    rng = m.rng
    c = np.asarray(c, float)
    ph = [rng.uniform(0, 6.3) for _ in range(5)]

    def shape(u, v):
        th = u * math.tau
        k = 1 - v
        edge = 1 + .2 * math.sin(3 * th + ph[0]) + .16 * math.sin(5 * th + ph[1]) + .13 * math.sin(11 * th + ph[2]) + .07 * math.sin(23 * th + ph[3])
        rr = r * k * (1 + (edge - 1) * k ** .5)
        y = h * (v ** .7) * (1 + .45 * math.sin(7 * th + v * 9 + ph[4]) * k + .3 * math.sin(13 * th - v * 17 + ph[0]) * k)
        return c + np.array((math.cos(th) * rr, y, math.sin(th) * rr))
    # Mapped from straight above: a low heap has no use for a polar map, which smears to nothing at its middle.
    grid = np.array([[shape(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)])
    normals = hp._grid_normals(grid, wrap_u=True).reshape(-1, 3)
    normals[normals[:, 1] < 0] *= -1
    verts = grid.reshape(-1, 3)
    faces = hp._orient(list(verts), list(normals), hp._grid_faces(nv + 1, nu + 1))
    hp.add(m, mat, verts, normals, verts[:, [0, 2]], faces)
    for _ in range(int(r * 40)):
        a, q = rng.random() * math.tau, rng.random() ** .5 * r * .8
        size = rng.uniform(.018, .06)
        # Bedded in the surface where it lies: the lowest the heap gets along this bearing, out at that radius.
        yy = 0.0
        for k in np.linspace(.02, 1, 50):
            at = shape((a / math.tau) % 1.0, 1 - k)
            if math.hypot(at[0] - c[0], at[2] - c[2]) >= q:
                yy = at[1] - c[1]
                break
        hp.hewn_box(m, c + (math.cos(a) * q, yy * .9 + size * .08, math.sin(a) * q), (size * rng.uniform(1.0, 2.2), size * .5, size * .8), "char_wood",
                    ex=(math.cos(a * 3), rng.uniform(-.12, .12), math.sin(a * 3)), bevel=size * .14, chip=.6, chip_size=(size * .1, size * .22), jitter=size * .08)


def debris(m, cx, cz, rx, rz, n):
    """What a burned house leaves on its floor: charcoal, splinters, shards of crockery, a nail or two."""
    rng = m.rng
    for _ in range(n):
        x, z = cx + rng.uniform(-rx, rx), cz + rng.uniform(-rz, rz)
        a = rng.random() * math.tau
        d = (math.cos(a), rng.uniform(-.06, .06), math.sin(a))
        kind = rng.random()
        if kind < .7:
            s_ = rng.uniform(.015, .055)
            hp.hewn_box(m, (x, s_ * .22, z), (s_ * rng.uniform(1.2, 3.5), s_ * .5, s_ * .8), "char_wood", ex=d, bevel=s_ * .14, chip=.6, chip_size=(s_ * .1, s_ * .22))
        elif kind < .84:
            s_ = rng.uniform(.03, .07)
            hp.hewn_box(m, (x, .006, z), (s_, .009, s_ * .65), "ceramic", ex=d, bevel=.002, chip=1.0, chip_size=(s_ * .12, s_ * .22))
        else:
            hp.stone(m, (x, .02, z), (rng.uniform(.03, .065), .025, rng.uniform(.025, .05)), "fieldrock", ex=d, res=(2, 2, 2), cuts=4, rough=.1, flat_bottom=.7)


def buckled_sheet(m, ox, oz, yaw, lift, seed, mat="tin_burnt", w=.9, L=2.0):
    """A roof sheet that came down in the heat: true corrugations, buckled and curled, lying on whatever is under it."""
    c, s_ = math.cos(yaw), math.sin(yaw)

    def fn(u, v, d=0.0):
        x, z = (u - .5) * w, (v - .5) * L
        y = .02 + lift * (v ** 2) + .045 * math.sin(v * 5 + seed) + .009 * math.cos(x / .076 * math.tau) + .06 * math.sin(u * 3 + seed) * v
        y += .09 * max(0.0, u - .75) ** 2 * 16 * max(0.0, v - .6)
        return np.array((ox + x * c + z * s_, max(.012, y) - d, oz - x * s_ + z * c))
    nu = int(round(w / .076)) * 5
    m.surface(mat, fn, nu, 10, (w * 1.0, L), flip=False, metres_per_uv=1)
    m.surface(mat, lambda u, v: fn(u, v, .0015), nu, 10, (w, L), flip=True, metres_per_uv=1, density=.4)


def ruin():
    """A homestead that burned. The chimney stands; the rest came down round the bed and the stove."""
    m = Model("ruin", tex=1024, seed=231, tiled=True)
    rng = m.rng
    X, Z = 3.0, 2.4
    cx = -X + .2
    chimney(m, cx, 0, .58, .95)
    m.collide_box(cx, 0, .6, .97, 0, 4.5, tag="chimney")
    # Hearth slabs and what is left in the grate.
    for z0, z1 in ((-.8, -.12), (-.11, .8)):
        hp.hewn_box(m, (-X + 1.1, .035, (z0 + z1) / 2), (.62, .11, z1 - z0), "flagstone", bevel=.03, chip=.6, chip_size=(.04, .09), jitter=.006)
    ash_mound(m, (-X + .95, .085, 0), .34, .09)
    ash_mound(m, (cx + .4, .004, .05), .3, .11)
    for a_ in (.3, 1.4, 2.6):
        hp.charred(m, (-X + .95 + math.cos(a_) * .32, .11, math.sin(a_) * .32), (-X + .88, .17, .03), .034, cols=10, ring=.04, groove=.005)
    # Footings: low fieldstone, broken down in places, a gap where the door was.
    def top(base, seed):
        return lambda s: base + .14 * math.sin(s * 7 + seed) + .09 * math.sin(s * 17 + seed * 2)
    footing(m, (-X + .85, -Z), (X - .2, -Z), top(.44, 1.0))
    footing(m, (X, -Z - .18), (X, Z + .18), top(.38, 2.2))
    footing(m, (X - .2, Z), (1.5, Z), top(.42, 3.1))
    footing(m, (.35, Z), (-X + .85, Z), top(.46, 4.0))
    footing(m, (-X + .1, Z), (-X + .1, 1.02), top(.36, 5.0), t=.36)
    footing(m, (-X + .1, -1.02), (-X + .1, -Z), top(.4, 6.0), t=.36)
    for (cx_, cz_, hx_, hz_) in ((.95, -Z, 2.1, .22), (X, 0, .22, Z), (2.25, Z, .78, .22), (-1.0, Z, 1.2, .22), (-X + .1, 1.7, .2, .7), (-X + .1, -1.7, .2, .7)):
        m.collide_box(cx_, cz_, hx_, hz_, 0, .5, tag="foundation")
    # A worn stone at the door.
    hp.stone(m, (.93, .015, Z + .43), (.5, .085, .24), "flagstone", ex=(1, 0, .03), res=(6, 2, 4), cuts=6, k=6, rough=.045, flat_bottom=.55, flat_top=.5, uv_scale=1.5)
    scatter_stones(m, X + .5, -1.2, 9, .7)
    scatter_stones(m, -X - .7, .9, 8, .6)
    scatter_stones(m, -1.6, -Z - .5, 6, .6)
    scatter_stones(m, -X + .9, 1.15, 4, .3, size=(.08, .14))
    # What the fire left standing: corner posts burned to points, the back sill still on the footing.
    for (x, z, h_) in ((X - .02, -Z + .02, 1.95), (X - .02, Z - .02, .95), (-X + .9, Z - .02, 1.35)):
        hp.charred(m, (x, .24, z), (x + rng.uniform(-.05, .05), h_, z + rng.uniform(-.04, .04)), .085, square=True, cols=24, groove=.011)
        m.collide_post(x, z, x, z, .1, 0, h_, "burned post")
    hp.charred(m, (.2, .53, -Z), (X - .08, .47, -Z), .078, square=True, groove=.009, ragged=(True, False))
    # Rafters and joists where they fell.
    fallen = (((-1.9, .08, -1.5), (1.4, .12, -.5), .075), ((-.6, .09, 1.7), (2.3, .5, -2.3), .07), ((1.9, .07, 1.6), (.2, .1, .1), .065), ((-2.1, .07, 1.2), (-.3, .09, 1.9), .06), ((2.4, .068, .4), (2.7, .072, -1.6), .07))
    for a_, b_, r in fallen:
        hp.charred(m, a_, b_, r, cols=18, ring=.055, groove=.008, ragged=(True, True))
    # One rafter still leans where it dropped against the stack.
    hp.charred(m, (.3, .07, -1.1), (-X + .86, 1.72, -.5), .075, cols=18, ring=.055, groove=.008, ragged=(True, False))
    m.collide_post(.3, -1.1, -X + .85, -.5, .1, 0, 1.2, "fallen rafter")
    # Floor boards burned to stubs, lying in the ash.
    for (px, pz, yaw, ln) in ((.6, .5, .3, 1.1), (1.25, .75, .28, .7), (-.3, -.2, 1.45, .9), (2.1, .9, 1.9, .6), (.9, -1.7, -.2, .8)):
        d = np.array((math.cos(yaw), 0, math.sin(yaw))) * ln / 2
        c = np.array((px, .016, pz))
        hp.hewn_box(m, c, (ln, .028, .15), "char_wood", ex=d, bevel=.006, chip=1.0, chip_size=(.02, .07), jitter=.008)
    ash_mound(m, (.45, -.008, -.35), .55, .035)
    ash_mound(m, (-1.45, -.008, .35), .42, .05)
    debris(m, .2, .1, 2.4, 1.9, 150)
    # Roof tin, buckled by heat.
    buckled_sheet(m, 1.0, 1.0, .5, .12, 1.0)
    buckled_sheet(m, -.5, -.8, 2.2, .3, 4.0)
    buckled_sheet(m, 4.1, 1.7, 1.2, .08, 2.0)
    # Iron bedstead, its mattress long gone: hoop ends with balls on the posts, a mesh of wires still slung between.
    close = m.at((1.75, 0, -1.25), .12)
    for z, h_ in ((-.95, .95), (.95, .62)):
        m.tube([(-.42, 0, z), (-.42, h_, z), (.42, h_, z), (.42, 0, z)], .018, "pipe_rust", 12)
        for x in (-.42, .42):
            hp.turn(m, [(0, 0), (.026, .2), (.03, .5), (.022, .85), (0, 1)], (x, h_ - .012, z), (x, h_ + .045, z), "pipe_rust", 12)
        for x in (-.2, 0, .2):
            m.tube([(x, .34, z), (x, h_, z)], .009, "pipe_rust", 8)
        m.tube([(-.42, .34, z), (.42, .34, z)], .013, "pipe_rust", 8)
    for x in (-.42, .42):
        m.beam((x, .34, -.95), (x, .34, .95), .04, .04, "pipe_rust", chamfer=.008)
    for i in range(8):
        x = -.36 + i * .103
        pts = [(x, .355, -.945)] + [(x, .355 - .06 * math.sin((j + 1) / 6 * math.pi) * (1 + .2 * (i % 2)), -.945 + (j + 1) / 6 * 1.89) for j in range(5)] + [(x, .355, .945)]
        m.tube(pts, .0036, "hoop_iron", 5)
    for i in range(10):
        z = -.84 + i * .187
        m.tube([(-.42, .352, z), (-.2, .315 - .02 * (i % 3), z), (.12, .3, z), (.42, .352, z)], .0032, "hoop_iron", 5)
    m.collide_box(0, 0, .45, .97, 0, .4, tag="bedstead")
    close()
    # The stove, split, by the hearth: cast iron, a door on hinges, two ring lids, the flue collar.
    close = m.at((-1.35, 0, 1.05), .5)
    hp.hewn_box(m, (0, .29, 0), (.72, .46, .5), "iron_black", bevel=.022, jitter=0)
    hp.hewn_box(m, (0, .535, 0), (.8, .038, .58), "iron_black", bevel=.01, jitter=0)
    hp.hewn_box(m, (0, .06, 0), (.76, .03, .54), "iron_black", bevel=.008, jitter=0)
    for x in (-.3, .3):
        for z in (-.2, .2):
            m.tube([(x, .05, z), (x * 1.06, .03, z * 1.08), (x * 1.1, .0, z * 1.14)], .022, "iron_black", 8)
    for x in (-.18, .18):
        hp.turn(m, [(0, 0), (.11, 0), (.11, .5), (.1, 1), (.085, .6), (.02, .6), (0, .9)], (x, .552, 0), (x, .57, 0), "hoop_iron", 28)
    hp.hewn_box(m, (.17, .27, .256), (.27, .22, .016), "iron_black", bevel=.006, jitter=0)
    hp.hewn_box(m, (.17, .27, .266), (.2, .15, .006), "iron_black", bevel=.002, jitter=0)
    for y in (.19, .35):
        hp.turn(m, [(.009, 0), (.009, 1)], (.03, y - .025, .262), (.03, y + .025, .262), "pipe_rust", 10)
    m.tube([(.27, .29, .268), (.27, .27, .3), (.33, .255, .3)], .007, "pipe_rust", 8)
    hp.hewn_box(m, (-.17, .15, .254), (.24, .1, .012), "iron_black", bevel=.004, jitter=0)
    hp.turn(m, [(.078, 0), (.078, .8), (.065, 1), (.06, .8), (.06, 0)], (-.24, .552, -.08), (-.24, .64, -.08), "iron_black", 24)
    m.collide_box(0, 0, .38, .27, 0, .56, tag="stove")
    close()
    # The flue section that went with it lies a step away, and a kettle no one came back for.
    hp.turn(m, [(.062, 0), (.07, 0), (.07, .45), (.073, .5), (.07, .55), (.07, 1), (.062, 1), (.062, 0)], (-.9, .071, 1.75), (-.25, .071, 1.5), "iron_black", 24)
    kx, kz = -X + 1.2, .55
    hp.turn(m, [(0, 0), (.08, .0), (.11, .15), (.118, .45), (.1, .8), (.06, .94), (.045, .96), (.045, 1), (0, 1)], (kx, .092, kz), (kx, .252, kz), "iron_black", 28)
    hp.turn(m, [(0, 0), (.016, .2), (.012, 1), (0, 1)], (kx, .25, kz), (kx, .28, kz), "hoop_iron", 12)
    m.tube([(kx - .085, .212, kz), (kx - .095, .32, kz), (kx, .355, kz), (kx + .095, .32, kz), (kx + .085, .212, kz)], .0065, "hoop_iron", 8)
    m.tube([(kx + .1, .14, kz), (kx + .16, .2, kz), (kx + .19, .24, kz)], .014, "iron_black", 10)
    m.radius = 5.5
    return m


def barrier(m, z_len=1.7, mat="conc_old"):
    """A cast road block along z: wide foot, waisted sides, lifting loops of bent rod in the top."""
    profile = [(-.31, 0), (.31, 0), (.31, .12), (.2, .3), (.165, .84), (.135, .87), (-.135, .87), (-.165, .84), (-.2, .3), (-.31, .12)]
    hp.slab(m, profile, (1, 0, 0), (0, 1, 0), (0, 0, 1), (0, 0, z_len / 2), z_len, mat, bevel=.02, chip=.007)
    for zz in (-.5, .5):
        m.tube([(0, .84, zz - .09), (0, .93, zz - .055), (0, .945, zz), (0, .93, zz + .055), (0, .84, zz + .09)], .012, "pipe_rust", 10)


def gate():
    """The road is shut here: a counterweighted boom, padlocked, with blocks either side so nobody drives round."""
    poster_material("sign_roadclosed", os.path.join(ART, "sign_roadclosed.png"))
    m = Model("gate", tex=512, seed=241, tiled=True)
    PX, RX, Y = -4.3, 4.3, 1.02
    # Pivot: two rolled channels in a concrete footing, a pin through both and the boom.
    hp.hewn_box(m, (PX, .0, 0), (.62, .3, .62), "conc_old", bevel=.03, chip=.6, chip_size=(.04, .1), jitter=.006)
    for s in (-1, 1):
        hp.hewn_box(m, (PX, .71, s * .122), (.11, 1.2, .009), "pipe_rust", bevel=.003, jitter=0)
        for e in (-1, 1):
            hp.hewn_box(m, (PX + e * .051, .71, s * .102), (.009, 1.2, .044), "pipe_rust", bevel=.003, jitter=0)
    hp.hewn_box(m, (PX, 1.318, 0), (.17, .016, .29), "pipe_rust", bevel=.004, jitter=0)
    hp.turn(m, [(0, 0), (.022, 0), (.022, 1), (0, 1)], (PX, Y, -.16), (PX, Y, .16), "hoop_iron", 16)
    for z in (-.128, .128):
        m.bolt((PX, Y, z), (0, 0, 1 if z > 0 else -1), .032, "hoop_iron")
    for x in (-.2, .2):
        for z in (-.2, .2):
            m.bolt((PX + x, .148, z), (0, 1, 0), .02, "pipe_rust")
    m.collide_post(PX, 0, PX, 0, .2, 0, 1.3, "gate post")
    # Boom: a tube in red and white bands, a lighter rail under it, uprights between, each joint collared.
    x = PX - 1.05
    i = 0
    while x < RX + .25:
        n = min(.62, RX + .25 - x)
        hp.turn(m, [(.062, 0), (.062, 1)], (x, Y, 0), (x + n, Y, 0), "red" if i % 2 == 0 else "paint_white", 22)
        x += n
        i += 1
    for xe, s in ((PX - 1.05, -1), (RX + .25, 1)):
        hp.turn(m, [(.064, 0), (.064, .5), (.05, .85), (0, 1)], (xe - s * .03, Y, 0), (xe + s * .02, Y, 0), "pipe_rust", 22)
    # The lower rail stops either side of the sign, which hangs in the middle of it.
    for x0, x1 in ((PX + .35, -.662), (.662, RX - .3)):
        m.tube([(x0, Y - .42, 0), (x1, Y - .42, 0)], .03, "paint_white", 14)
    for xs in np.linspace(PX + .35, RX - .3, 8):
        if abs(xs) < .75:
            continue
        m.tube([(xs, Y - .42, 0), (xs, Y - .03, 0)], .018, "paint_white", 10)
        hp.turn(m, [(.025, 0), (.025, 1)], (xs, Y - .085, 0), (xs, Y - .058, 0), "pipe_rust", 10)
        hp.turn(m, [(.037, 0), (.037, 1)], (xs - .022, Y - .42, 0), (xs + .022, Y - .42, 0), "pipe_rust", 12)
    # Counterweight slung under the short arm in two iron straps.
    hp.hewn_box(m, (PX - .78, Y - .3, 0), (.5, .42, .4), "conc_old", bevel=.03, chip=.5, chip_size=(.035, .08), jitter=.005)
    for xs in (PX - .95, PX - .61):
        m.tube([(xs, Y - .505, .19), (xs, Y - .09, .212), (xs, Y + .045, .07), (xs, Y + .064, 0), (xs, Y + .045, -.07), (xs, Y - .09, -.212), (xs, Y - .505, -.19), (xs, Y - .52, 0), (xs, Y - .505, .19)], .009, "hoop_iron", 8)
    # Rest post: a cradle the boom drops into, a pin through it and a padlock on the pin.
    hp.hewn_box(m, (RX, .0, 0), (.5, .3, .5), "conc_old", bevel=.03, chip=.6, chip_size=(.035, .09), jitter=.006)
    m.beam((RX, .1, 0), (RX, Y - .06, 0), .1, .1, "pipe_rust", up=(0, 0, 1), chamfer=.008)
    hp.hewn_box(m, (RX, Y - .072, 0), (.12, .022, .2), "hoop_iron", bevel=.004, jitter=0)
    for z in (-.077, .077):
        m.beam((RX, Y - .068, z), (RX, Y + .13, z), .1, .014, "hoop_iron", up=(1, 0, 0), chamfer=.004)
    m.tube([(RX, Y + .095, -.11), (RX, Y + .095, .11)], .009, "hoop_iron", 10)
    for z in (-.11, .11):
        hp.turn(m, [(0, 0), (.018, .2), (.018, .8), (0, 1)], (RX, Y + .095, z - .008), (RX, Y + .095, z + .008), "hoop_iron", 10)
    hp.padlock(m, (RX, Y + .112, .098), (1, 0, 0), (0, 1, 0), 1.15)
    # A length of chain wrapped round boom and post for good measure.
    pts = [(RX - .2, Y + .066, .012), (RX - .2, Y + .02, .068), (RX - .2, Y - .055, .06), (RX - .15, Y - .1, .03), (RX - .1, Y - .2, .068), (RX - .03, Y - .24, .08),
           (RX + .05, Y - .2, .074), (RX + .068, Y - .12, .062), (RX + .075, Y - .07, .0), (RX + .068, Y - .14, -.062), (RX - .03, Y - .22, -.07),
           (RX - .12, Y - .14, -.066), (RX - .18, Y - .05, -.064), (RX - .19, Y + .03, -.066), (RX - .2, Y + .066, -.012)]
    hp.chain(m, pts, length=.05, wire=.0062, mat="hoop_iron")
    m.collide_post(RX, 0, RX, 0, .16, 0, 1.2, "gate post")
    m.collide_box((PX - 1.05 + RX + .25) / 2, 0, (RX + .25 - PX + 1.05) / 2, .07, Y - .46, Y + .07, tag="boom")
    # The sign, clamped under the boom, readable from both sides.
    sy = Y - .39
    hp.hewn_box(m, (0, sy, 0), (1.36, .606, .034), "galv", bevel=.008, jitter=0)
    for s in (1, -1):
        m.poster("sign_roadclosed", (0, sy, s * .0178), (s, 0, 0), (0, 1, 0), 1.32, .572, density=3)
        for xs in (-.63, .63):
            for dy in (-.26, .26):
                m.bolt((xs, sy + dy, s * .017), (0, 0, s), .011, "hoop_iron")
    for xs in (-.5, .5):
        for s in (1, -1):
            hp.hewn_box(m, (xs, Y - .05, s * .066), (.05, .23, .008), "hoop_iron", bevel=.002, jitter=0)
            hp.hewn_box(m, (xs, sy + .27, s * .043), (.05, .05, .04), "hoop_iron", bevel=.004, jitter=0)
            m.bolt((xs, sy + .272, s * .064), (0, 0, s), .01, "hoop_iron")
        hp.hewn_box(m, (xs, Y + .066, 0), (.05, .008, .14), "hoop_iron", bevel=.002, jitter=0)
    # Red reflectors in iron cups.
    for xs in (-2.6, 2.6):
        for s in (1, -1):
            hp.turn(m, [(.054, 0), (.052, .7), (.046, 1)], (xs, Y, s * .054), (xs, Y, s * .07), "hoop_iron", 20)
            hp.turn(m, [(0, 0), (.044, 0), (.044, .4), (.032, .8), (0, 1)], (xs, Y, s * .058), (xs, Y, s * .078), "red", 20)
    # Blocks on the verges.
    for bx, bz, yaw in ((PX - 1.75, .15, .12), (RX + .75, -.1, -.1)):
        close = m.at((bx, 0, bz), yaw)
        barrier(m)
        m.collide_box(0, 0, .31, .86, 0, .86, tag="road block")
        close()
    m.radius = 7
    return m


def busstop():
    """A halt on a route nobody runs any more. Somebody waited; their case is still on the bench."""
    poster_material("timetable", os.path.join(ART, "timetable.png"))
    m = Model("busstop", tex=512, seed=251, tiled=True)
    rng = m.rng
    W, D = 1.65, .8
    HF, HB = 2.42, 2.1
    # A slab cast in two bays, the joint between them opened by frost.
    for x0, x1, tip in ((-W - .25, .34, .0), (.355, W + .25, .004)):
        hp.hewn_box(m, ((x0 + x1) / 2, .05 + tip / 2, .1), (x1 - x0, .16 + tip, D * 2 + .9), "conc_floor", bevel=.022, chip=.5, chip_size=(.04, .11), jitter=.004)
    m.collide_box(0, .1, W + .25, D + .45, -.1, .13, tag="slab")
    for sx in (-1, 1):
        for sz, h_ in ((-1, HB), (1, HF)):
            m.beam((sx * W, .12, sz * D), (sx * W, h_, sz * D), .1, .1, "weathered", up=(0, 0, 1), chamfer=.01, segs=3, warp=.003)
            hp.hewn_box(m, (sx * W, .136, sz * D), (.17, .014, .17), "hoop_iron", bevel=.003, jitter=0)
            for ax, az in ((.0545, 0), (-.0545, 0), (0, .0545), (0, -.0545)):
                if (ax and ax * sx < 0) or (az and az * sz < 0):
                    continue
                hp.hewn_box(m, (sx * W + ax, .23, sz * D + az), (.009 if ax else .07, .19, .009 if az else .07), "hoop_iron", bevel=.002, jitter=0)
                m.bolt((sx * W + ax * 1.1, .26, sz * D + az * 1.1), (np.sign(ax), 0, np.sign(az)), .011, "hoop_iron")
            for x in (-.062, .062):
                m.bolt((sx * W + x, .143, sz * D + x), (0, 1, 0), .012, "pipe_rust")
    # Plates, rafters and a tin roof falling to the back.
    m.beam((-W - .2, HF + .04, D), (W + .2, HF + .04, D), .09, .1, "weathered", chamfer=.01, segs=4, warp=.004)
    m.beam((-W - .2, HB + .04, -D), (W + .2, HB + .04, -D), .09, .1, "weathered", chamfer=.01, segs=4, warp=.004)
    slope = (HF - HB) / (2 * D)
    ry = lambda z: (HF + HB) / 2 + .13 + z * slope
    for x in (-W, -W / 3, W / 3, W):
        m.beam((x, ry(D + .35), D + .35), (x, ry(-D - .25), -D - .25), .05, .09, "wood_dark", chamfer=.006)
    for sx in (-1, 1):
        for z, h_ in ((D, HF), (-D, HB)):
            m.beam((sx * W, h_ - .36, z), (sx * (W - .36), h_ - .0, z), .06, .035, "weathered", up=(0, 0, 1), chamfer=.006)
    n = 4
    wide = (2 * W + .5) / n
    za, zb = D + .4, -D - .35
    length = math.hypot(za - zb, (za - zb) * slope)
    for i in range(n):
        x0 = -W - .25 + i * wide
        lift = .048 + (i % 2) * .016
        at = hq.corrugated(m, (x0, ry(za) + lift, za), (1, 0, 0), (0, (zb - za) * slope, zb - za), wide + .06, length, mat="tin",
                           droop=.008, curl=.1 if i == 3 else 0.0, lift_edge=.03 if i == 1 else 0.0, per_wave=5)
        for k, y in enumerate((.14, length * .52, length - .2)):
            for x in (at.crests[1], at.crests[len(at.crests) // 2], at.crests[-2]):
                if i == 3 and k == 2:
                    continue
                m.bolt(at(x, y), at.up, .009, "pipe_rust")
    # Back and side walls: painted boards, the paint coming off in sheets.
    for i in range(10):
        y = .26 + i * .19
        z = -D - .062 - (i % 2) * .005
        m.plank((-W - .04 + rng.uniform(-.03, .02), y, z), (W + .04 + rng.uniform(-.02, .03), y + rng.uniform(-.004, .004), z), .178, .024, "weathered" if i in (0, 6) else "painted_shed", up=(0, 0, 1), warp=.0)
        for x in (-W, -W / 2.9, W / 2.9, W):
            for dy in (-.05, .05):
                m.nail((x + rng.uniform(-.008, .008), y + dy, z - .0122), (0, 0, -1), mat="iron")
    for x in (-W / 2.9, W / 2.9):
        m.beam((x, .13, -D - .026), (x, HB, -D - .026), .08, .055, "weathered", up=(0, 0, 1), chamfer=.008)
    m.collide_box(0, -D - .05, W + .05, .06, 0, HB, tag="shelter wall")
    for sx in (-1, 1):
        for i in range(10):
            y = .26 + i * .19
            # The top boards on the side by the road end have been kicked out.
            if sx == 1 and i in (4, 5):
                # Kicked out: a splintered stub still nailed to the back post, the rest on the ground.
                stub = -D + .3 + (i - 4) * .12
                m.plank((sx * (W + .062), y, -D - .04), (sx * (W + .085), y - .025, stub), .178, .024, "painted_shed", up=(1, 0, 0), warp=.0)
                for k, (dy, L) in enumerate(((-.05, .09), (0, .16), (.055, .05))):
                    m.beam((sx * (W + .083), y - .025 + dy, stub - .03), (sx * (W + .088), y - .025 + dy * .6, stub + L), .045 - k * .008, .018, "wood_fresh", up=(1, 0, 0), chamfer=.004)
                m.plank((sx * (W + .5 + (i - 4) * .22), .013, -D + .2), (sx * (W + .75 + (i - 4) * .1), .016, D - .1), .178, .024, "painted_shed", warp=.004)
                continue
            m.plank((sx * (W + .062), y, -D - .04 + rng.uniform(-.02, .02)), (sx * (W + .062), y + rng.uniform(-.004, .004), D + .04 + rng.uniform(-.02, .02)), .178, .024, "weathered" if i in (0, 3) else "painted_shed", up=(1, 0, 0), warp=.005)
            for z in (-D, D):
                for dy in (-.05, .05):
                    m.nail((sx * (W + .0745), y + dy, z + rng.uniform(-.008, .008)), (sx, 0, 0), mat="iron")
        m.collide_box(sx * (W + .05), 0, .06, D + .05, 0, HB, tag="shelter wall")
    # Bench on brackets along the back.
    for x in (-1.2, 0, 1.2):
        m.beam((x, .12, -D + .42), (x, .415, -D + .42), .07, .07, "weathered", up=(0, 0, 1), chamfer=.008)
        m.beam((x, .41, -D - .04), (x, .41, -D + .53), .06, .07, "weathered", chamfer=.008)
        m.beam((x, .15, -D - .01), (x, .39, -D + .3), .035, .05, "weathered", up=(1, 0, 0), chamfer=.005)
    for z in (-D + .14, -D + .32, -D + .49):
        m.plank((-1.45, .46, z), (1.45, .46, z), .16, .03, "weathered", warp=.0025)
        for x in (-1.2, 0, 1.2):
            m.nail((x - .012, .4755, z - .03), (0, 1, 0), mat="iron")
            m.nail((x + .012, .4755, z + .03), (0, 1, 0), mat="iron")
    m.collide_box(0, -D + .3, 1.45, .28, 0, .48, tag="bench")
    # Timetable in a frame on the back wall.
    zf = -D - .045
    hp.hewn_box(m, (.85, 1.5, zf), (.56, .74, .016), "wood_dark", bevel=.003, jitter=0)
    m.poster("timetable", (.85, 1.5, zf + .0095), (1, 0, 0), (0, 1, 0), .46, .64)
    for (a_, b_) in (((.56, 1.155, zf + .016), (1.14, 1.155, zf + .016)), ((.56, 1.845, zf + .016), (1.14, 1.845, zf + .016))):
        m.beam(a_, b_, .045, .02, "weathered", up=(0, 0, 1), chamfer=.005)
    for x in (.592, 1.108):
        m.beam((x, 1.175, zf + .016), (x, 1.825, zf + .016), .045, .02, "weathered", up=(0, 0, 1), chamfer=.005)
    for x in (.592, 1.108):
        for y in (1.155, 1.845):
            m.nail((x, y, zf + .0265), (0, 0, 1), mat="iron")
    # A leather case on the bench, and a hat.
    close = m.at((-.7, .475, -D + .3), .2)
    hp.hewn_box(m, (0, .074, 0), (.58, .148, .38), "leather", bevel=.022, jitter=.0015)
    hp.hewn_box(m, (0, .1725, 0), (.582, .045, .382), "leather", bevel=.018, jitter=.0015)
    hp.hewn_box(m, (0, .149, 0), (.566, .008, .366), "void", bevel=.001, jitter=0)
    for x in (-.29, .29):
        for z in (-.19, .19):
            for y in (.018, .177):
                hp.hewn_box(m, (x * .962, y, z * .945), (.05, .036, .048), "brass_old", bevel=.01, jitter=0)
    for x in (-.14, .14):
        hp.hewn_box(m, (x, .197, 0), (.038, .007, .386), "felt", bevel=.002, jitter=0)
        for s in (-1, 1):
            hp.hewn_box(m, (x, .1, s * .1925), (.038, .2, .006), "felt", bevel=.002, jitter=0)
        hp.hewn_box(m, (x, .12, .197), (.046, .034, .008), "brass_old", bevel=.002, jitter=0)
    m.tube([(-.085, .137, .19), (-.078, .137, .222), (-.045, .141, .236), (.045, .141, .236), (.078, .137, .222), (.085, .137, .19)], .01, "felt", 10)
    close()
    hx, hz = .3, -D + .3
    hp.turn(m, [(0, 0), (.168, 0), (.176, .06), (.17, .1), (.1, .14), (.093, .2), (.084, .75), (.066, .92), (.03, .97), (0, .9)], (hx, .475, hz), (hx, .592, hz), "felt", 40)
    hp.turn(m, [(.0952, 0), (.092, 1)], (hx, .497, hz), (hx, .522, hz), "void", 40)
    # The stop flag on its pole at the kerb.
    fx, fz = W + .55, D + .5
    hp.turn(m, [(.028, 0), (.028, 1)], (fx, -.15, fz), (fx, 2.48, fz), "galv", 18)
    hp.turn(m, [(.029, 0), (.034, .4), (.02, .85), (0, 1)], (fx, 2.475, fz), (fx, 2.52, fz), "pipe_rust", 18)
    hp.turn(m, [(.13, 0), (.125, .25), (.1, .8), (.06, .95), (0, 1)], (fx, -.04, fz), (fx, .075, fz), "conc_old", 24)
    hp.hewn_box(m, (fx, 2.25, fz), (.014, .42, .42), "paint_white", ex=(1, 0, 0), bevel=.004, jitter=0)
    hp.hewn_box(m, (fx, 2.25, fz), (.019, .12, .424), "red", bevel=.003, jitter=0)
    for y in (2.1, 2.4):
        hp.turn(m, [(.035, 0), (.035, 1)], (fx, y - .016, fz), (fx, y + .016, fz), "hoop_iron", 14)
        m.bolt((fx + .035, y, fz), (1, 0, 0), .009, "hoop_iron")
    m.collide_post(fx, fz, fx, fz, .05, 0, 2.5, "stop pole")
    m.radius = 3.4
    return m


def antlers(m, origin, yaw=0.0, scale=1.0):
    """A deer's skull plate and antlers nailed up, facing +z of the given frame."""
    close = m.at(origin, yaw)
    k = scale
    def side_(side):
        pts = [np.array((.0, 0, .07)) * k, np.array((side * .2, .14, .13)) * k, np.array((side * .34, .42, .11)) * k, np.array((side * .29, .68, .03)) * k]
        path, rad = [], (.021 * k, .017 * k, .013 * k, .004 * k)
        for i in range(3):
            hp.turn(m, [(rad[i], 0), (rad[i] * .5 + rad[i + 1] * .5, .5), (rad[i + 1], 1)], pts[i], pts[i + 1], "bone", 12)
            hp.turn(m, [(0, 0), (rad[i] * .9, .25), (rad[i] * .95, .5), (0, 1)], pts[i] - (0, rad[i], 0), pts[i] + (0, rad[i], 0), "bone", 10)
        hp.turn(m, [(.016 * k, 0), (.031 * k, .25), (.029 * k, .7), (.02 * k, 1)], pts[0] - (pts[1] - pts[0]) * .05, pts[0] + (pts[1] - pts[0]) * .14, "bone", 14)
        for t, tl, dz in ((1, .2, .12), (2, .24, .1), (2, .15, -.08)):
            base = pts[t] * .6 + pts[min(t + 1, 3)] * .4
            tip = base + np.array((side * .06, tl, dz)) * k
            mid = (base + tip) / 2 + np.array((side * .012, -.014, dz * .12)) * k
            hp.turn(m, [(.013 * k, 0), (.0085 * k, 1)], base, mid, "bone", 10)
            hp.turn(m, [(.0085 * k, 0), (.005 * k, .65), (0.0, 1)], mid, tip, "bone", 10)
    side_(1)
    side_(-1)
    hp.stone(m, (0, -.01 * k, .082 * k), (.072 * k, .058 * k, .017 * k), "bone", res=(5, 4, 2), cuts=3, rough=.06, k=3.0, flat_bottom=0)
    m.bolt((0, 0, .1 * k), (0, 0, 1), .01, "pipe_rust")
    close()


def twig_man(m, top, size=1.0, yaw=0.0, drop=.22, laid=False):
    """A figure of lashed sticks hanging on a cord from `top`."""
    rng = m.rng
    top = np.asarray(top, float)
    d = np.array((math.cos(yaw), 0, math.sin(yaw)))
    k = size
    hc = top - np.array((0, drop + .05 * k, 0))
    hp.rope(m, [top, top - (0, drop * .5, 0) + d * .004, hc + (0, .05 * k, 0)], .0055, laid=laid)
    ring = [hc + d * math.cos(a) * .05 * k + np.array((0, math.sin(a) * .05 * k, 0)) for a in np.linspace(math.pi / 2, math.pi / 2 + math.tau, 19)]
    m.tube(ring, .013 * k, "bark", 9)
    for i in (2, 7, 11, 15):
        hp.lash(m, ring[i], ring[i + 1] - ring[i - 1], .016 * k, turns=3, width=.006, mat="rope_hemp")
    neck = hc - (0, .05 * k, 0)
    hip = neck - np.array((0, .34 * k, 0)) + d * rng.uniform(-.02, .02) * k
    for j in (-1, 0, 1):
        m.log(neck + (0, .02 * k, 0) + d * j * .012 * k, hip + d * j * .02 * k, .014 * k, "bark", "endgrain", sides=8, segs=3, noise=.14)
    sh = neck - (0, .07 * k, 0)
    m.log(sh - d * .22 * k - (0, rng.uniform(.0, .06) * k, 0), sh + d * .22 * k - (0, rng.uniform(.0, .06) * k, 0), .016 * k, "bark", "endgrain", sides=9, segs=4, noise=.14)
    for s_ in (-1, 1):
        m.log(hip + (0, .03 * k, 0), hip + d * s_ * rng.uniform(.1, .15) * k - (0, .3 * k, 0), .015 * k, "bark", "endgrain", sides=9, segs=3, noise=.14)
    hp.lash(m, sh, (0, 1, 0), .034 * k, turns=5, width=.011, mat="rope_hemp")
    hp.lash(m, hip, (0, 1, 0), .034 * k, turns=4, width=.011, mat="rope_hemp")
    rag(m, hip + (0, .02 * k, 0), d, .2 * k, width=.12 * k, seed=float(top[0] * 7 + top[2]), mat="rag_red")
    return hip


def rag(m, p, along, length, width=.09, seed=0.0, mat="rag_pale"):
    """A torn strip knotted to a cord at p, its end frayed."""
    p, along = np.asarray(p, float), np.asarray(along, float)
    fwd = np.cross(along, (0, 1, 0))
    nu, nv = 8, 10
    grid = np.zeros((nv + 1, nu + 1, 3))
    uv = np.zeros((nv + 1, nu + 1, 2))
    for j in range(nv + 1):
        v = j / nv
        twist = .5 * math.sin(v * 3 + seed)
        side = along * math.cos(twist) + fwd * math.sin(twist)
        w = width * (1 - .35 * v)
        for i in range(nu + 1):
            u = i / nu
            fray = (.035 * math.sin(u * 23 + seed) + .02 * math.sin(u * 51 + seed * 3)) * max(0.0, v - .8) / .2
            fold = .006 * math.sin(u * 9 + seed * 2) * v
            grid[j, i] = p + side * (u - .5) * w + np.array((0, .012 - v * (length + fray), 0)) + fwd * (.02 * math.sin(v * 6 + seed) * v + fold)
            uv[j, i] = ((u - .5) * w, v * (length + fray))
    normals = hp._grid_normals(grid).reshape(-1, 3)
    verts, uvs = grid.reshape(-1, 3), uv.reshape(-1, 2)
    for sign in (1, -1):
        faces = hp._orient(list(verts), list(normals * sign), hp._grid_faces(nv + 1, nu + 1))
        hp.add(m, mat, verts - normals * (.0008 if sign < 0 else 0), normals * sign, uvs, faces, density=1.0 if sign > 0 else .5)


# Plot fence: (x, z, height) as the game's colliders have always had them, going round from the back left corner.
PLOT_POSTS = ((-3.2, -2.4, .9433381624419795), (-1.6, -2.4, .9508576018696825), (0, -2.4, .9044470726254562), (1.6, -2.4, .991666581757995),
              (3.2, -2.4, .9881095045482171), (3.2, -.8, .9477796620718622), (3.2, .8, .9005351032774056), (3.2, 2.4, .9881527481217981),
              (1.6, 2.4, .9972469095882849), (.62, 2.4, 2.05), (-.62, 2.4, 2.05), (-1.6, 2.4, .9492216700450659), (-3.2, 2.4, .9659590627661492),
              (-3.2, .8, .9020673341982679), (-3.2, -.8, .9610033383722842))


def rail(m, a, b, r=.032):
    hp.post(m, a, b, r, "weathered", sides=10, checks=1, seg=.3, taper=.12, sweep=.014, depth=.007, bevel=.007, wobble=.06)


def graves():
    """Six graves in a fenced plot, and a seventh pegged out and waiting."""
    m = Model("graves", tex=512, seed=261, tiled=True)
    rng = m.rng
    Z = 2.4
    posts = [(x, z) for x, z, _ in PLOT_POSTS]
    for i, (x, z, h_) in enumerate(PLOT_POSTS):
        nx, nz = posts[(i + 1) % len(posts)]
        gate_post = z == Z and abs(x) < .7
        lean = (rng.uniform(-.025, .025), rng.uniform(-.025, .025))
        hp.post(m, (x, -.15, z), (x + lean[0], h_, z + lean[1]), .064 if gate_post else .052, "weathered", sides=14, checks=3, seg=.25,
                taper=.1, sweep=.01, depth=.014, bevel=.012, wobble=.05, cut_tilt=.09)
        m.collide_post(x, z, x, z, .07, 0, h_, "plot post")
        if z == Z and x == .62:
            continue   # the gateway
        broken = i == 2
        for k, y in enumerate((.78, .42)):
            if broken and k == 0:
                # This rail has dropped at one end and lies against the next post.
                rail(m, (x, y, z + .05), (nx - .25, .04, nz + .3))
                continue
            rail(m, (x - (nx - x) * .04, y + rng.uniform(-.015, .015), z - (nz - z) * .04 + (.05 if z in (-Z, Z) else 0)),
                 (nx + (nx - x) * .04, y + rng.uniform(-.015, .015), nz + (nz - z) * .04 + (.05 if nz in (-Z, Z) else 0)))
            hp.coil(m, (x + lean[0] * y, y - .026, z + lean[1] * y), (x + lean[0] * y, y + .026, z + lean[1] * y), .057, .0065, 3.0, start=rng.random() * 6)
        m.collide_box((x + nx) / 2, (z + nz) / 2, abs(nx - x) / 2 + .02, abs(nz - z) / 2 + .02, 0, .85, tag="plot rail")
    hp.post(m, (-.78, 1.96, Z), (.78, 1.93, Z), .046, "weathered", sides=12, checks=2, seg=.25, taper=.08, sweep=.012, depth=.01)
    for x in (-.62, .62):
        hp.coil(m, (x, 1.915, Z), (x, 1.99, Z), .07, .0075, 4.0)
    hp.coil(m, (-.03, 1.945, Z), (.03, 1.944, Z), .05, .007, 4.0)
    # The gate leaf: pickets on two ledges, off its bottom hinge and dragging.
    close = m.at((-.62, 0, Z), 1.42)
    for y_ in (.3, .82):
        m.beam((.05, y_ - .03, .048), (1.1, y_ - .09, .048), .03, .07, "weathered", up=(0, 0, 1), chamfer=.005)
    for j in range(6):
        x_ = .12 + j * .19
        foot, head = .05 - j * .012, 1.02 - j * .012 + (.05 if j % 2 else 0)
        hp.slab(m, [(-.037, 0), (.037, 0), (.037, head - foot - .045), (0, head - foot), (-.037, head - foot - .045)], (1, 0, 0), (0, 1, 0), (0, 0, 1),
                (x_, foot, .086), .022, "weathered" if j != 2 else "wood_dark", bevel=.004, chip=.002)
        for y_ in (.28 - j * .012, .77 - j * .012):
            m.nail((x_, y_, .0865), (0, 0, 1), mat="iron")
    m.beam((.1, .3, .022), (1.05, .76, .022), .022, .06, "weathered", up=(0, 0, 1), chamfer=.004)
    m.tube([(.0, .8, .0), (.03, .805, .035), (.08, .8, .05)], .008, "pipe_rust", 8)
    close()
    m.beam((0, 1.96, Z), (0, 2.42, Z), .05, .032, "weathered", up=(0, 0, 1), chamfer=.005)
    m.beam((-.14, 2.29, Z + .02), (.14, 2.29, Z + .02), .05, .03, "weathered", up=(0, 0, 1), chamfer=.005)
    m.nail((0, 2.29, Z + .036), (0, 0, 1), mat="iron")
    # Graves: a kerb of field stones round each, a marker at the head.
    def kerb(cx, cz, w=.42, l=.95):
        for (a_, b_) in (((cx - w, cz - l), (cx + w, cz - l)), ((cx + w, cz - l), (cx + w, cz + l)), ((cx + w, cz + l), (cx - w, cz + l)), ((cx - w, cz + l), (cx - w, cz - l))):
            a2, b2 = np.asarray(a_), np.asarray(b_)
            L = float(np.linalg.norm(b2 - a2))
            d = (b2 - a2) / L
            s = .02
            while s < L - .08:
                ln = min(rng.uniform(.12, .27), L - s)
                q = a2 + d * (s + ln / 2) + (rng.uniform(-.015, .015), rng.uniform(-.015, .015))
                hh = rng.uniform(.05, .085)
                hp.stone(m, (q[0], hh * .45, q[1]), (ln * .53, hh, rng.uniform(.05, .085)), "fieldrock", ex=(d[0], rng.uniform(-.1, .1), d[1]),
                         res=(2, 2, 2), cuts=5, rough=.09, flat_bottom=.72, uv_scale=1.6)
                s += ln
        # Gravel strewn over the bed of it.
        for _ in range(30):
            x, z = cx + rng.uniform(-w + .1, w - .1), cz + rng.uniform(-l + .1, l - .1)
            a = rng.random() * math.tau
            s_ = rng.uniform(.014, .036)
            hp.stone(m, (x, s_ * .3, z), (s_, s_ * .55, s_ * .75), "gravel", ex=(math.cos(a), 0, math.sin(a)), res=(2, 2, 2), cuts=3, rough=.12, k=2.3, flat_bottom=.7)

    def cross(x, z, h_, lean=0.0, arm_drop=0.0, mat="weathered"):
        topp = np.array((x + lean * h_, h_, z + lean * .3 * h_))
        foot = np.array((x, -.12, z))
        up = (topp - foot) / np.linalg.norm(topp - foot)
        side = np.cross(up, (0, 0, 1.0))
        hp.hewn_box(m, (foot + topp) / 2, (.085, float(np.linalg.norm(topp - foot)), .042), mat, ex=side, ey=up, bevel=.008, chip=.7, chip_size=(.008, .022), jitter=.0015)
        ay = h_ * .7
        ax = x + lean * ay
        az = z + lean * .3 * ay
        arm = np.array((.6, -2 * arm_drop, 0.0))
        hp.hewn_box(m, (ax, ay, az + .036), (float(np.linalg.norm(arm)), .08, .034), mat, ex=arm, ey=(-arm[1], arm[0], 0), bevel=.007, chip=.7, chip_size=(.008, .02), jitter=.0015)
        m.nail((ax - .012, ay - .012, az + .0535), (0, 0, 1), r=.007, mat="iron")
        if not arm_drop:
            m.nail((ax + .018, ay + .02, az + .0535), (0, 0, 1), r=.007, mat="iron")
        m.collide_post(x, z, x, z, .06, 0, h_, "grave marker")
    spots = [(-2.05, -1.1), (0, -1.1), (2.05, -1.1), (-2.05, 1.15), (2.05, 1.15)]
    for i, (gx, gz) in enumerate(spots):
        kerb(gx, gz - .0)
    cross(-2.05, -2.0, 1.15)
    cross(0, -2.0, 1.3, lean=.1, mat="wood_dark")
    cross(2.05, .22, 1.05, arm_drop=.09)
    cross(-2.05, .25, .95, lean=-.06, mat="painted_white")
    # One proper headstone, sunk and tilted, a cross cut in relief on its face.
    up = np.array((.075, 1, -.065))
    up = up / np.linalg.norm(up)
    along = np.cross(up, (0, 0, 1.0))
    along = along / np.linalg.norm(along)
    out = np.cross(along, up)
    o = np.array((2.0, -.15, -2.02)) + out * .055
    profile = [(-.25, 0), (.25, 0), (.255, .7)] + [(.255 * math.cos(t), .7 + .2 * math.sin(t)) for t in np.linspace(math.pi / 9, math.pi * 8 / 9, 9)] + [(-.255, .7)]
    hp.slab(m, profile, along, up, out, o, .11, "granite", bevel=.018, chip=.006)
    for cy, w_, h_ in ((.66, .032, .26), (.69, .17, .032)):
        hp.hewn_box(m, o + up * cy + out * .002, (w_, h_, .008), "granite", ex=along, ey=up, bevel=.003, jitter=0)
    for k, (w_, y_) in enumerate(((.3, .46), (.24, .4), (.18, .34))):
        hp.hewn_box(m, o + up * y_ + out * .0002, (w_, .018, .0016), "fieldrock_dark", ex=along, ey=up, bevel=.0005, jitter=0)
    hp.hewn_box(m, (2.03, .03, -1.985), (.66, .13, .22), "granite", bevel=.024, chip=.6, chip_size=(.03, .07), jitter=.005)
    m.collide_box(2.03, -2.04, .27, .08, 0, .78, tag="headstone")
    # Things left at the graves: a bottle of dry stems, a storm lantern long burned out.
    hp.turn(m, [(0, 0), (.04, .02), (.045, .1), (.045, .66), (.02, .82), (.017, .97), (.021, 1), (.015, 1)], (-2.05, 0, -1.7), (-2.05, .18, -1.7), "bottle_glass", 20)
    for a_, h_ in ((.2, .34), (1.5, .3), (2.9, .38), (4.4, .27), (5.5, .31)):
        d = np.array((math.cos(a_), 0, math.sin(a_)))
        tip = np.array((-2.05, h_, -1.7)) + d * .09
        m.tube([(-2.05, .08, -1.7), np.array((-2.05, h_ * .75, -1.7)) + d * .03, tip], .0028, "bark", 5)
        hp.stone(m, tip + (0, .006, 0), (.014, .01, .014), "rag_pale", res=(2, 2, 2), cuts=2, rough=.2, flat_bottom=0)
    lx, lz = .3, -1.72
    hp.turn(m, [(0, 0), (.062, 0), (.065, .5), (.045, 1), (0, 1)], (lx, 0, lz), (lx, .05, lz), "pipe_rust", 24)
    hp.turn(m, [(.034, 0), (.052, .35), (.046, .7), (.03, 1)], (lx, .048, lz), (lx, .175, lz), "glass", 24)
    for a_ in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        d = np.array((math.cos(a_), 0, math.sin(a_)))
        m.tube([np.array((lx, .045, lz)) + d * .05, np.array((lx, .11, lz)) + d * .064, np.array((lx, .18, lz)) + d * .042], .0035, "hoop_iron", 6)
    hp.turn(m, [(.046, 0), (.05, .2), (.022, .7), (.026, .8), (0, 1)], (lx, .172, lz), (lx, .232, lz), "pipe_rust", 24)
    m.tube([(lx - .048, .185, lz), (lx - .05, .25, lz), (lx, .295, lz), (lx + .05, .25, lz), (lx + .048, .185, lz)], .0032, "hoop_iron", 6)
    # The seventh plot: four pegs and a line, no kerb, no name.
    pegs = [(-.42, .25), (.42, .25), (.42, 2.0), (-.42, 2.0)]
    for i, (x, z) in enumerate(pegs):
        hp.post(m, (x, -.05, z), (x + .02, .27, z), .019, "wood_fresh", sides=8, checks=1, seg=.1, taper=.15, sweep=.002, depth=.003, bevel=.004)
        nx, nz = pegs[(i + 1) % 4]
        m.wire((x + .015, .2, z), (nx + .015, .2, nz), .015, .0032, "rope_hemp", 14, soft=False)
        hp.coil(m, (x + .015, .19, z), (x + .016, .212, z), .02, .0032, 3.0, sides=5)
    m.radius = 4.6
    return m


# The ring: (x, z, radius, height) as the game's colliders have always had them.
RING_STONES = ((2.911019486364182, 1.3944029941441987, .23726971263203733, 1.2916392813613746), (.5384063006461401, 3.0589121980026497, .23538940011002923, 1.443048767987206),
               (-2.3677935991046195, 2.5079779907985302, .23940259447620868, 1.5419408747368668), (-3.4175417554669063, -.33290483779435776, .29144092135104516, 1.2655581879734732),
               (-2.108515975104811, -2.8290499165584837, .2855420826620148, .837997573420493), (.48816556063602934, -3.5016155882564584, .29471623516153284, 1.2110071391986406),
               (2.950913238116331, -1.3908610991714236, .20904853770747545, 1.4970906896933265))


def menhir(m, x, z, h, w, yaw, lean):
    """A standing stone: a rough slab, wider than it is thick, narrowing to a broken crown, its foot in the ground."""
    hy = (h + .2) / 1.84

    def taper(q):
        t = min(1.0, max(0.0, (q[1] + .84) / 1.84))
        k = 1 - .34 * t ** 1.6
        return np.array((q[0] * k + .12 * t * t * math.sin(yaw * 3), q[1] - .14 * t * t * max(0.0, q[0]), q[2] * k))
    hp.stone(m, (x + lean[0] * h * .5, h - hy, z + lean[1] * h * .5), (w * 1.22, hy, w * .66), "menhir", ex=(math.cos(yaw), 0, math.sin(yaw)),
             ey=(lean[0], 1, lean[1]), res=(9, 16, 6), cuts=9, rough=.11, k=3.0, flat_bottom=.84, deform=taper)


def shrine():
    """Somebody keeps a place for it: a ring of stones, an altar, figures hung where the wind can turn them."""
    m = Model("shrine", tex=512, seed=271, tiled=True)
    rng = m.rng
    stones = []
    for i, (x, z, w, h_) in enumerate(RING_STONES):
        a = math.atan2(z, x)
        menhir(m, x, z, h_, w, a + rng.uniform(-.5, .5) + math.pi / 2, (rng.uniform(-.09, .09), rng.uniform(-.09, .09)))
        m.collide_post(x, z, x, z, w, 0, h_, "standing stone")
        stones.append((x, h_, z))
        # Packing stones wedged round its foot.
        for k in range(4):
            t = rng.random() * math.tau
            s_ = rng.uniform(.07, .14)
            hp.stone(m, (x + math.cos(t) * w * 1.25, s_ * .35, z + math.sin(t) * w * 1.25), (s_, s_ * .6, s_ * .7), "fieldrock",
                     ex=(math.cos(t + 1.6), 0, math.sin(t + 1.6)), res=(2, 2, 2), cuts=5, rough=.1, flat_bottom=.72)
    # Altar: a slab on two stones, black where things were burned on it.
    for x in (-.52, .52):
        hp.stone(m, (x, .2, -.21), (.22, .27, .29), "fieldrock", res=(4, 5, 5), cuts=7, rough=.07, flat_bottom=.85, uv_scale=1.3)
    hp.stone(m, (.01, .537, -.21), (.84, .092, .38), "flagstone", res=(14, 3, 8), cuts=6, rough=.045, k=6, flat_bottom=.86, flat_top=.9, uv_scale=1.3)
    m.collide_box(0, -.2, .84, .38, 0, .62, tag="altar")
    ash_mound(m, (.08, .619, -.24), .27, .055, nu=36, nv=5)
    for a_ in (.2, 1.3, 2.4, 3.9, 5.1):
        hp.charred(m, (.08 + math.cos(a_) * .24, .647, -.24 + math.sin(a_) * .24), (.08 + math.cos(a_ + .5) * .03, .69, -.24 + math.sin(a_ + .5) * .03), .019, cols=10, ring=.03, groove=.0025, ragged=(False, False))
    hp.turn(m, [(0, 0), (.08, .0), (.09, .1), (.19, .6), (.215, .96), (.21, 1), (.197, .97), (.175, .65), (.06, .25), (0, .25)], (-.52, .619, -.14), (-.52, .755, -.14), "ceramic", 36)
    for (x, z, h_) in ((.56, .02, .16), (.66, -.34, .09), (.44, -.46, .2), (-.14, -.44, .12)):
        hp.turn(m, [(.034, 0), (.037, .06), (.033, .5), (.035, .88), (.031, .96), (.012, 1), (0, .94)], (x, .617, z), (x, .617 + h_, z), "candle", 20)
        m.tube([(x, .617 + h_ * .95, z), (x + .004, .617 + h_ + .012, z)], .0022, "void", 5)
        hp.turn(m, [(0, 0), (.056, 0), (.05, .5), (.036, 1)], (x, .616, z), (x + .006, .626, z - .004), "candle", 20)
    # Long bones laid side by side along the front edge.
    for i in range(5):
        x = -.28 + i * .11
        a_, b_ = np.array((x, .636, .0)), np.array((x + .03, .636, .29))
        hp.turn(m, [(.008, 0), (.022, .05), (.02, .11), (.0105, .25), (.0095, .5), (.0115, .75), (.021, .9), (.02, .96), (.006, 1)], a_, b_, "bone", 14)
        for e, s in ((a_, -1), (b_, 1)):
            for k in (-1, 1):
                hp.turn(m, [(0, 0), (.011, .25), (.012, .6), (0, 1)], e + (k * .011, 0, -s * .012), e + (k * .012, 0, s * .012), "bone", 10)
    # The pole behind it, antlers at the top, a crossbar for the figures.
    P = np.array((0, 0, -1.25))
    hp.post(m, P + (0, -.25, 0), P + (.04, 3.5, 0), .078, "weathered", sides=16, checks=5, seg=.25, taper=.22, sweep=.012, depth=.018, cut_tilt=.2)
    m.collide_post(P[0], P[2], P[0], P[2], .09, 0, 3.4, "pole")
    antlers(m, P + (0.04, 3.2, .0), 0, 1.25)
    bar_y = 2.55
    hp.post(m, P + (-1.05, bar_y - .04, .08), P + (1.05, bar_y + .05, .08), .04, "weathered", sides=10, checks=2, seg=.25, taper=.12, sweep=.016, depth=.009)
    hp.coil(m, P + (.03, bar_y - .06, .02), P + (.03, bar_y + .07, .02), .092, .0085, 6.0)
    for x, size, drop, yaw in ((-.9, 1.7, .3, .3), (-.36, 1.25, .75, 1.2), (.45, 1.55, .2, -.4), (.95, 1.15, .9, .9)):
        twig_man(m, P + (x, bar_y - .04 + (x + 1.05) / 2.1 * .09 - .035, .08), size, yaw, drop, laid=True)
    # Cords from the pole out to two of the stones, hung with rags.
    for (sx, sy, sz) in (stones[1], stones[4]):
        a_ = P + np.array((0.04, 3.0, 0))
        b_ = np.array((sx, sy - .14, sz))
        m.wire(a_, b_, .5, .0065, "rope_hemp", 24, soft=False)
        hp.coil(m, b_ - (0, .025, 0), b_ + (0, .025, 0), rng.uniform(.19, .2), .0075, 2.0)
        along = (b_ - a_) / np.linalg.norm(b_ - a_)
        for t in (.3, .5, .68, .84):
            q = a_ + (b_ - a_) * t - np.array((0, .5 * 4 * t * (1 - t), 0))
            rag(m, q, along, rng.uniform(.3, .65), width=rng.uniform(.1, .2), seed=t * 9 + sx, mat="rag_pale" if rng.random() < .6 else "rag_red")
            hp.coil(m, q - along * .014, q + along * .014, .009, .0042, 2.5, sides=5)
    hp.coil(m, P + (.038, 2.97, 0), P + (.04, 3.04, 0), .072, .008, 3.5)
    m.radius = 4.4
    return m


def effigy():
    """Three branches lashed at the top and something hanging from them. There are more of these the closer you get."""
    m = Model("effigy", tex=256, seed=281, tiled=True)
    rng = m.rng
    apex = np.array((0, 1.95, 0))
    for a in (.4, 2.5, 4.6):
        foot = np.array((math.cos(a) * .85, -.15, math.sin(a) * .85))
        over = apex + (apex - foot) * .14
        mid = (foot + over) / 2 + np.array((rng.uniform(-.05, .05), 0, rng.uniform(-.05, .05)))
        m.log(foot, mid, .04, "bark", "endgrain", sides=12, segs=8, noise=.11, taper=.18)
        m.log(mid, over, .033, "bark", "endgrain", sides=12, segs=8, noise=.11, taper=.3)
        # Snapped-off twig stubs along the branch.
        for t in (.25, .7, 1.25, 1.62):
            p = foot + (mid - foot) * t if t <= 1 else mid + (over - mid) * (t - 1)
            d = np.array((rng.uniform(-1, 1), rng.uniform(.1, .9), rng.uniform(-1, 1)))
            d = d / np.linalg.norm(d)
            m.log(p, p + d * rng.uniform(.07, .16), .011, "bark", "wood_fresh", sides=6, segs=2, noise=.15, taper=.45)
        # A stone kicked against each foot to stop it walking.
        s_ = rng.uniform(.14, .2)
        c = foot * 1.12 + np.array((0, .15 + s_ * .2, 0))
        hp.stone(m, c, (s_ * .62, s_ * .42, s_ * .5), "fieldrock", ex=(math.cos(a + 1.4), 0, math.sin(a + 1.4)), res=(4, 3, 3), cuts=6, rough=.09, flat_bottom=.72, uv_scale=1.4)
    hp.coil(m, apex - (0, .08, 0), apex + (0, .06, 0), .066, .01, 6.5)
    hip = twig_man(m, apex - (0, .1, 0), 1.9, .3, .22)
    # Bones on cords below it, to knock together when the wind gets in.
    for j, (dx, dz, L) in enumerate(((-.07, .02, .24), (.0, -.05, .32), (.08, .03, .2), (.03, .08, .28))):
        top = hip + np.array((dx * .4, -.02, dz * .4))
        end = hip + np.array((dx, -.2 - j * .03, dz))
        m.tube([top, end], .0038, "rope_hemp", 5)
        hp.turn(m, [(.006, 0), (.02, .05), (.018, .11), (.0095, .25), (.0085, .5), (.0105, .75), (.02, .91), (.017, .97), (.005, 1)], end + (0, .01, 0), end - (0, L, 0), "bone", 12)
    m.collide_post(0, 0, 0, 0, .3, 0, 1.2, "effigy")
    m.radius = 1.4
    return m


def wall_run(m, L, gap=None, seed=0.0):
    """Dry stone wall along x, laid in two faces with upright copes. `gap` = (centre, half width) where it has come down."""
    rng = m.rng

    def top(s):
        x = (s - .5) * L
        base = .82 + .05 * math.sin(s * 9 + seed) + .03 * math.sin(s * 23 + seed * 3)
        if gap:
            d = abs(x - gap[0]) / gap[1]
            if d < 1.6:
                base = min(base, .16 + .66 * max(0.0, d - .35) ** 1.3)
        return base
    for side in (1, -1):
        y, c = -.1, 0
        while y < .9:
            h = rng.choice((.11, .13, .15, .17, .2)) * (1.15 if c < 2 else 1.0)
            s = -.02 if c % 2 else .11
            s = -L / 2 - s
            while s < L / 2 - .05:
                ln = min(rng.uniform(.15, .4) * rng.choice((.8, 1, 1, 1.3)), L / 2 + .04 - s)
                if L / 2 - s - ln < .12:
                    ln = L / 2 + .02 - s
                mid = s + ln / 2
                if y + h * .55 < top(min(1.0, max(0.0, mid / L + .5))):
                    out = rng.uniform(-.02, .022)
                    laid(m, (mid, y - rng.uniform(.0, .006), side * (.25 + out)), (side, 0, 0), (0, 0, -side), ln - .012, h, .25 + out * .5, "fieldrock",
                         res=(3, 2, 2), cuts=4)
                s += ln
            y += h
            c += 1
    # Hearting: small stones and earth between the faces, seen only as shadow in the joints.
    m.density = .25
    for i in range(16):
        s = (i + .5) / 16
        hh = min(top(s - .03), top(s), top(s + .03)) - .1
        if hh > .08:
            hp.hewn_box(m, ((s - .5) * L, hh / 2 - .05, 0), (L / 16 + .02, hh, .26), "fieldrock_dark", bevel=.02, jitter=.006)
    m.density = 1
    # Copes on edge, leaning on each other.
    x = -L / 2 + .06
    while x < L / 2 - .05:
        w = rng.uniform(.06, .12)
        s = (x + L / 2) / L
        if not gap or abs(x - gap[0]) > gap[1] * 1.5:
            y = min(top(s), top(s + .02)) - .07
            hh = rng.uniform(.17, .25)
            hp.stone(m, (x + .07, y + hh * .48, rng.uniform(-.02, .02)), (w * .55, hh * .56, .22 + rng.uniform(-.035, .02)), "fieldrock",
                     ex=(1, -.34, 0), ey=(.34, 1, 0), res=(2, 3, 3), cuts=5, rough=.07, flat_bottom=.9, uv_scale=1.5)
        x += w * 1.02 + rng.uniform(.0, .012)
    for xx in np.linspace(-L / 2 + .3, L / 2 - .3, 5):
        scatter_stones(m, xx, rng.choice((-.38, .38)), 2, .13, size=(.05, .11))
    if gap:
        scatter_stones(m, gap[0], .6, 18, .9, size=(.09, .2))
        scatter_stones(m, gap[0] + .2, -.5, 6, .5, size=(.08, .17))
        m.collide_box(-L / 4 - gap[0] / 2 - gap[1] / 2 + gap[0] / 2, 0, max(.1, (gap[0] - gap[1] + L / 2) / 2), .27, 0, .95, tag="stone wall")
        m.collide_box((gap[0] + gap[1] + L / 2) / 2, 0, max(.1, (L / 2 - gap[0] - gap[1]) / 2), .27, 0, .95, tag="stone wall")
    else:
        m.collide_box(0, 0, L / 2, .27, 0, 1.05, tag="stone wall")


def wall():
    m = Model("wall", tex=512, seed=291, tiled=True)
    wall_run(m, 4.0, seed=1.0)
    m.radius = 2.4
    return m


def wall_gap():
    m = Model("wall_gap", tex=512, seed=292, tiled=True)
    wall_run(m, 4.0, gap=(.3, .75), seed=4.0)
    m.radius = 2.6
    return m


def handwheel(m, c, axis, r=.15, mat="red"):
    """A valve wheel on a stem: rim, four spokes, hub."""
    c, axis = np.asarray(c, float), np.asarray(axis, float)
    axis = axis / np.linalg.norm(axis)
    u = np.cross(axis, (0, 1, 0))
    if np.linalg.norm(u) < 1e-6:
        u = np.array((1.0, 0, 0))
    u = u / np.linalg.norm(u)
    v = np.cross(axis, u)
    m.tube([c + (u * math.cos(t) + v * math.sin(t)) * r for t in np.linspace(0, math.tau, 13)], .012, mat, 6, wear=.5)
    for t in (0, math.pi / 2):
        d = u * math.cos(t) + v * math.sin(t)
        m.tube([c - d * r, c + d * r], .008, mat, 5, wear=.5)
    hp.turn(m, [(.03, 0), (.03, 1)], c - axis * .02, c + axis * .02, "steel_bare", 8)


def mirror_z(m, name):
    """The same leaf for a hinge on the other jamb: mirrored front to back, so its outside face is still outside."""
    m.name = name
    for b in m.parts.values():
        for v in b["v"]:
            v[:, 2] *= -1
        for n in b["n"]:
            n[:, 2] *= -1
        b["f"] = [tuple(reversed(f)) for f in b["f"]]
    return m


def door_steel_r():
    return mirror_z(door_steel(), "door_steel_r")


def door_steel():
    """A sheet steel door for the pump house, folded at the edges with pressed panels: hinge edge on the origin, leaf along +x."""
    m = Model("door_steel", tex=256, seed=305, tiled=True)
    W, H, T = .84, 2.1, .045
    hp.hewn_box(m, (W / 2, H / 2, 0), (W, H, T), "paint_green", bevel=.007, jitter=0)
    for s_ in (1, -1):
        z = s_ * (T / 2)
        # Two pressed panels: a raised moulding round each.
        for y0, y1 in ((.17, .93), (1.21, 1.93)):
            for y in (y0, y1):
                hp.hewn_box(m, (W / 2 - .02, y, z), (W - .24, .028, .012), "paint_green", bevel=.005, jitter=0)
            for x in (.11, W - .15):
                hp.hewn_box(m, (x, (y0 + y1) / 2, z), (.028, y1 - y0 - .026, .0116), "paint_green", bevel=.005, jitter=0)
        # A lever on a long plate with its keyhole, the same on both faces.
        hx = W - .075
        hp.hewn_box(m, (hx, 1.02, z + s_ * .004), (.052, .21, .008), "hoop_iron", bevel=.003, jitter=0)
        for y in (.928, 1.112):
            m.nail((hx, y, z + s_ * .0085), (0, 0, s_), r=.006, mat="steel")
        hp.turn(m, [(.017, 0), (.017, .5), (.012, 1), (0, 1)], (hx, 1.065, z + s_ * .006), (hx, 1.065, z + s_ * .03), "hoop_iron", 18)
        m.tube([(hx, 1.065, z + s_ * .022), (hx, 1.065, z + s_ * .052), (hx - .015, 1.065, z + s_ * .06), (hx - .08, 1.063, z + s_ * .06), (hx - .125, 1.058, z + s_ * .056)], .0095, "steel_bare", 12, wear=.6)
        hp.turn(m, [(0, 0), (.014, 0), (.012, 1), (0, 1)], (hx, .975, z + s_ * .007), (hx, .975, z + s_ * .016), "brass_old", 18)
        hp.hewn_box(m, (hx, .973, z + s_ * .0163), (.004, .013, .0012), "void", bevel=.0003, jitter=0)
        # Rivets round the folded edge.
        for y in np.linspace(.09, H - .09, 8):
            for x in (.035, W - .026):
                if not (x > .5 and .88 < y < 1.2):
                    m.nail((x, y, z + s_ * .0004), (0, 0, s_), r=.0055, mat="steel")
        for x in np.linspace(.15, W - .15, 4):
            for y in (.06, H - .06):
                m.nail((x, y, z + s_ * .0004), (0, 0, s_), r=.0055, mat="steel")
    # Hinges on the outside face at the hinge edge: knuckles with their pin caps, and the leaves screwed to the door.
    for y in (.3, 1.05, 1.8):
        for y0, y1 in ((-.062, -.022), (-.02, .02), (.022, .062)):
            hp.turn(m, [(0, 0), (.015, 0), (.017, .15), (.017, .85), (.015, 1), (0, 1)], (.0, y + y0, T / 2 + .012), (.0, y + y1, T / 2 + .012), "pipe_rust", 18)
        for e in (-1, 1):
            hp.turn(m, [(.008, 0), (.008, .5), (0, 1)], (.0, y + e * .06, T / 2 + .012), (.0, y + e * .08, T / 2 + .012), "hoop_iron", 12)
        hp.hewn_box(m, (.064, y, T / 2 + .004), (.11, .108, .008), "pipe_rust", bevel=.002, jitter=0)
        for dx in (.038, .09):
            for dy in (-.032, .032):
                m.bolt((dx, y + dy, T / 2 + .008), (0, 0, 1), .0065, "hoop_iron")
    # Where the bar went in beside the lock: bright scrapes and a torn hasp staple.
    for k, (x, y, L) in enumerate(((W - .036, 1.29, .085), (W - .027, 1.315, .12), (W - .018, 1.3, .055))):
        hp.hewn_box(m, (x, y, T / 2 + .0001), (.0024, L, .0008), "galv", ex=(1, -.22, 0), ey=(.22, 1, 0), bevel=.0003, jitter=0)
    hp.hewn_box(m, (W - .028, 1.45, T / 2 + .003), (.036, .07, .006), "hoop_iron", bevel=.002, jitter=0)
    m.tube([(W - .028, 1.428, T / 2 + .004), (W - .028, 1.432, T / 2 + .028), (W - .02, 1.455, T / 2 + .033), (W - .008, 1.47, T / 2 + .022)], .0048, "steel_bare", 8, wear=.5)
    m.radius = 1.2
    return m


def door_plank():
    """The cabin's ledged and braced board door, in the shared library materials (tiled.py): hinge edge on the origin,
    leaf along +x, outside face +z. Sized to the cabin's 2.2 m doorway."""
    m = Model("door_plank", tex=512, seed=306, tiled=True)
    rng = m.rng
    W, H, T = .88, 2.18, .035
    n = 6
    bw = W / n
    for i in range(n):
        x = (i + .5) * bw
        m.beam((x, rng.uniform(0, .014), 0), (x, H - rng.uniform(0, .01), 0), bw - .005, T, "wood", up=(0, 0, 1), chamfer=.005)
    # Ledges and two braces on the inside face, nails clenched through each board.
    zi = -T / 2 - .015
    for y in (.28, 1.1, 1.92):
        m.beam((.025, y, zi), (W - .025, y, zi), .12, .03, "wood_dark", up=(0, 0, 1), chamfer=.005)
        for i in range(n):
            for dy in (-.03, .03):
                m.nail(((i + .5) * bw + rng.uniform(-.01, .01), y + dy, T / 2 + .001), (0, 0, 1), r=.005, mat="iron")
    m.beam((.08, .36, zi), (W - .08, 1.02, zi), .1, .028, "wood_dark", up=(0, 0, 1), chamfer=.005)
    m.beam((.08, 1.18, zi), (W - .08, 1.84, zi), .1, .028, "wood_dark", up=(0, 0, 1), chamfer=.005)
    # Strap hinges on the outside, tapering from the knuckle, three bolts each.
    zo = T / 2 + .004
    for y in (.28, 1.92):
        for k in range(6):
            x0, x1 = k * .1, (k + 1) * .1
            w0, w1 = .05 - k * .006, .05 - (k + 1) * .006
            m.beam((x0, y, zo), (x1, y, zo), (w0 + w1) / 2, .007, "iron_black", up=(0, 0, 1), chamfer=.0015)
        hp.turn(m, [(.017, 0), (.017, 1)], (.0, y - .055, zo + .006), (.0, y + .055, zo + .006), "iron_black", 10)
        for dx in (.12, .32, .52):
            m.bolt((dx, y, zo + .003), (0, 0, 1), .007, "iron_black")
    # Thumb latch outside, a pull inside.
    hx = W - .1
    m.tube([(hx, 1.0, zo), (hx, 1.0, zo + .05), (hx, 1.16, zo + .05), (hx, 1.16, zo)], .009, "iron_black", 8)
    m.box((hx, 1.08, zo + .002), (.05, .24, .007), "iron_black", chamfer=.0015)
    zb = -T / 2 - .03
    m.tube([(hx, 1.0, zb), (hx, 1.0, zb - .05), (hx, 1.16, zb - .05), (hx, 1.16, zb)], .009, "iron_black", 8)
    m.radius = 1.3
    return m


def block_walls(m, W, D, T, y0, courses, ch, door=None, mat="conc_block"):
    """Four walls of full-depth concrete blocks in running bond, their corners interlocking, on a mortar core set back from
    both faces. `door` = (x0, x1) left open in the +z wall."""
    for k in range(courses):
        y = y0 + k * ch
        off = .2 if k % 2 else 0.0
        long_x = k % 2 == 0
        fx = W if long_x else W - T
        sz = D - T if long_x else D
        for z, cut in ((D - T / 2, door), (-D + T / 2, None)):
            cuts = [(cut[0] + fx, cut[1] + fx)] if cut else []
            hp.block_course(m, (-fx, z), (fx, z), y, ch, T, mat, offset=off, cuts=cuts, chip=.1)
        for x in (W - T / 2, -W + T / 2):
            hp.block_course(m, (x, -sz), (x, sz), y, ch, T, mat, offset=off + .1, chip=.1)


def pumphouse():
    """A block-built pump house on the old water main. The door has been levered open; there is room to stand inside."""
    poster_material("sign_water", os.path.join(ART, "sign_water.png"))
    m = Model("pumphouse", tex=1024, seed=301, tiled=True)
    rng = m.rng
    W, D, H, T = 1.7, 1.4, 2.5, .2
    DX0, DX1, FL, DH = .08, 1.0, .08, 2.22
    CO, FLOORC = "conc_old", "conc_floor"
    # Floor slab, and the apron before the door cracked across into two.
    m.density = .6
    hp.hewn_box(m, (0, FL / 2 - .03, 0), (2 * W - .03, FL + .06, 2 * D - .03), FLOORC, bevel=.006, jitter=.0)
    m.density = 1
    for cx, cz, sx, sz, tip in ((.0, D + .63, .9, 1.23, -.004), (.93, D + .62, .93, 1.25, .006)):
        hp.hewn_box(m, (cx, FL / 2 - .052 + tip, cz), (sx, FL + .06, sz), FLOORC, ex=(1, tip * 4, .002), bevel=.018, chip=.35, chip_size=(.04, .1))
    m.collide_box(0, 0, W, D, -.2, FL, tag="pump house floor")
    m.collide_box(.5, D + .62, .95, .62, -.2, FL - .02, tag="apron")
    # Walls: blocks from below ground to the door head, twelve courses; a cast ring beam on top of them carries the roof and
    # spans the doorway.
    y0 = DH - 12 * .2
    block_walls(m, W, D, T, y0, 12, .2, door=(DX0 - .012, DX1 + .012))
    m.density = .25
    inner = T - .014
    top = DH - .012
    for x0, x1 in ((-W + .008, DX0 - .03), (DX1 + .03, W - .008)):
        m.box(((x0 + x1) / 2, (y0 + top) / 2, D - T / 2), (x1 - x0, top - y0, inner), "conc_joint", chamfer=.002)
    m.box((0, (y0 + top) / 2, -D + T / 2), (2 * W - .016, top - y0, inner), "conc_joint", chamfer=.002)
    for sx in (-1, 1):
        m.box((sx * (W - T / 2), (y0 + top) / 2, 0), (inner, top - y0, 2 * D - 2 * T + .06), "conc_joint", chamfer=.002)
    m.density = 1
    rh = H - DH
    for z in (D - T / 2, -D + T / 2):
        hp.hewn_box(m, (0, DH + rh / 2, z), (2 * W + .012, rh, T + .012), CO, bevel=.009, chip=.3, chip_size=(.02, .05))
    for sx in (-1, 1):
        hp.hewn_box(m, (sx * (W - T / 2), DH + rh / 2, 0), (2 * D - 2 * T + .004, rh - .004, T + .01), CO, ex=(0, 0, 1), bevel=.004, ends=(False, False))
    m.collide_box(0, -D + T / 2, W, T / 2, 0, H, tag="pump house wall")
    for sx in (-1, 1):
        m.collide_box(sx * (W - T / 2), 0, T / 2, D, 0, H, tag="pump house wall")
    m.collide_box((-W + DX0) / 2, D - T / 2, (DX0 + W) / 2, T / 2, 0, H, tag="pump house wall")
    m.collide_box((W + DX1) / 2, D - T / 2, (W - DX1) / 2, T / 2, 0, H, tag="pump house wall")
    m.collide_box((DX0 + DX1) / 2, D - T / 2, (DX1 - DX0) / 2, T / 2, DH, H, tag="door lintel")
    # Roof slab, cast in one, its drip edge broken here and there.
    hp.hewn_box(m, (0, H + .071, 0), (2 * W + .36, .15, 2 * D + .36), CO, bevel=.022, chip=.7, chip_size=(.035, .09), jitter=.004)
    m.collide_box(0, 0, W + .18, D + .18, H, H + .15, tag="pump house roof")
    # Steel frame in the opening. The leaf itself is a separate, hinged model.
    for x, s in ((DX0 + .016, 1), (DX1 - .016, -1)):
        m.beam((x, FL - .02, D - .025), (x, DH, D - .025), .034, .075, "hoop_iron", up=(0, 0, 1), chamfer=.003)
        m.beam((x + s * .024, FL - .02, D + .009), (x + s * .024, DH + .02, D + .009), .05, .008, "hoop_iron", up=(0, 0, 1), chamfer=.002)
        for y in (.4, 1.2, 1.9):
            m.bolt((x + s * .03, y, D + .013), (0, 0, 1), .007, "hoop_iron")
    m.beam((DX0 - .02, DH - .01, D - .025), (DX1 + .02, DH - .01, D - .025), .03, .075, "hoop_iron", up=(0, 0, 1), chamfer=.003)
    m.beam((DX0, FL + .004, D - .08), (DX1, FL + .004, D - .08), .16, .014, "hoop_iron", chamfer=.004)
    m.door("door_steel_r", (DX1 - .04, FL + .012, D + .045), math.pi, 1.85, width=.84, height=2.1, thickness=.045, start=.55)
    # The hasp it was locked with, torn off and left on the apron with the padlock still through it.
    hp.hewn_box(m, (.25, FL + .002, D + .5), (.17, .008, .04), "pipe_rust", ex=(1, 0, .3), bevel=.002, jitter=.001)
    hp.padlock(m, (.34, FL + .014, D + .47), (1, 0, .2), (.15, 0, -1), 1.0)
    # The station's plate, on a folded steel backing.
    hp.slab(m, [(-.34, -.24), (.34, -.24), (.34, .24), (-.34, .24)], (1, 0, 0), (0, 1, 0), (0, 0, 1), (-.85, 1.6, D + .014), .012, "galv", bevel=.008, chip=0)
    m.poster("sign_water", (-.85, 1.6, D + .0155), (1, 0, 0), (0, 1, 0), .62, .42, density=3)
    for (x, y) in ((-1.14, 1.79), (-.56, 1.79), (-1.14, 1.41), (-.56, 1.41)):
        m.bolt((x, y, D + .0155), (0, 0, 1), .0085, "hoop_iron")
    # A bulkhead lamp in a wire guard over the door, fed by conduit from a switch box.
    lx, ly = (DX0 + DX1) / 2, DH + .16
    hp.hewn_box(m, (lx, ly, D + .028), (.15, .19, .045), "hoop_iron", bevel=.014)
    hp.turn(m, [(.055, 0), (.058, .25), (.048, .75), (.025, .95), (0, 1)], (lx, ly, D + .05), (lx, ly, D + .12), "glass", 18)
    for t in (0, math.pi / 2, math.pi, 3 * math.pi / 2):
        cx, cy = math.cos(t) * .064, math.sin(t) * .08
        m.tube([(lx + cx, ly + cy, D + .045), (lx + cx * .95, ly + cy * .9, D + .115), (lx, ly, D + .14)], .004, "pipe_rust", 6)
    hp.turn(m, [(.062, 0), (.064, .5), (.06, 1)], (lx, ly, D + .048), (lx, ly, D + .058), "pipe_rust", 18)
    bx = 1.38
    hp.hewn_box(m, (bx, 1.3, D + .055), (.26, .36, .1), "paint_green", ex=(1, 0, 0), bevel=.008, jitter=0)
    hp.hewn_box(m, (bx, 1.3, D + .11), (.23, .325, .012), "paint_green", bevel=.004, jitter=0)
    for y in (1.19, 1.41):
        hp.turn(m, [(.008, 0), (.008, 1)], (bx - .12, y - .03, D + .116), (bx - .12, y + .03, D + .116), "hoop_iron", 8)
    hp.hewn_box(m, (bx + .085, 1.3, D + .122), (.02, .05, .014), "brass_old", bevel=.003, jitter=0)
    m.tube([(bx, 1.48, D + .032), (bx, H - .36, D + .032), (bx - .06, H - .3, D + .032), (lx + .14, H - .3, D + .032), (lx + .08, ly + .04, D + .045)], .012, "galv", 10)
    m.tube([(bx, 1.12, D + .032), (bx, .0, D + .032)], .012, "galv", 10)
    for y in (.45, 1.85):
        hp.hewn_box(m, (bx, y, D + .022), (.07, .022, .03), "hoop_iron", bevel=.004, jitter=0)
        m.bolt((bx - .028, y, D + .036), (0, 0, 1), .005, "hoop_iron")
    # Louvred vent high on one side: a frame, five slats and the dark behind them.
    vz, vy = -.3, 2.0
    hp.hewn_box(m, (-W - .004, vy, vz), (.008, .42, .62), "void", bevel=.001, jitter=0)
    for dz in (-.31, .31):
        hp.hewn_box(m, (-W - .024, vy, vz + dz), (.046, .46, .036), "hoop_iron", ex=(1, 0, 0), bevel=.004, jitter=0)
    for dy in (-.215, .215):
        hp.hewn_box(m, (-W - .024, vy + dy, vz), (.046, .03, .65), "hoop_iron", bevel=.004, jitter=0)
    for i in range(5):
        y = 1.855 + i * .072
        m.beam((-W - .03, y, vz - .3), (-W - .03, y, vz + .3), .075, .006, "hoop_iron", up=(-.62, .78, 0), chamfer=.002)
    # The main: from the pump, out through the wall, a gate valve, down into the ground.
    py, pz = .6, -.45
    m.tube([(.75, py, pz), (W + .95, py, pz), (W + .95, -.25, pz)], .085, "pipe_rust", 20)
    hp.hewn_box(m, (W + .004, py, pz), (.02, .3, .3), "hoop_iron", bevel=.004)
    for x in (W + .03, W + .3, W + .62, W - T - .02):
        hp.flange(m, (x, py, pz), (1, 0, 0), .085)
    hp.flange(m, (W + .95, .34, pz), (0, 1, 0), .085)
    # The valve: a bellied body, its bonnet bolted on, the stem through a yoke to the wheel.
    hp.turn(m, [(.088, 0), (.115, .14), (.128, .5), (.115, .86), (.088, 1)], (W + .32, py, pz), (W + .6, py, pz), "paint_green", 24)
    hp.turn(m, [(.075, 0), (.07, .55), (.085, .6), (.085, .72), (.05, .8), (.05, 1), (0, 1)], (W + .46, py + .09, pz), (W + .46, py + .27, pz), "paint_green", 20)
    for i in range(6):
        a_ = i / 6 * math.tau
        m.bolt((W + .46 + math.cos(a_) * .068, py + .222, pz + math.sin(a_) * .068), (0, 1, 0), .01, "pipe_rust")
    for s in (-1, 1):
        m.tube([(W + .46 + s * .045, py + .26, pz), (W + .46 + s * .04, py + .4, pz), (W + .46, py + .45, pz)], .011, "paint_green", 8)
    m.tube([(W + .46, py + .25, pz), (W + .46, py + .53, pz)], .012, "pipe_rust", 10)
    handwheel(m, (W + .46, py + .5, pz), (0, 1, 0), .16, "red")
    m.collide_post(W + .2, pz, W + .95, pz, .12, 0, py + .55, "water main")
    # Inside: the pump set on its plinth against the back wall, the suction pipe going down through the floor.
    hp.hewn_box(m, (.35, FL + .11, -.62), (1.5, .22, .85), CO, bevel=.018, chip=.5, chip_size=(.03, .07))
    for z in (pz - .17, pz + .1):
        hp.hewn_box(m, (.3, FL + .255, z), (1.2, .07, .07), "hoop_iron", bevel=.006, jitter=0)
    hp.turn(m, [(0, 0), (.16, .0), (.2, .03), (.2, .12), (.215, .14), (.215, .86), (.2, .88), (.19, .97), (.12, 1), (0, 1)], (-.22, py, pz), (.42, py, pz), "paint_green", 28)
    for i in range(14):
        a_ = i / 14 * math.tau
        d = np.array((0, math.cos(a_), math.sin(a_)))
        m.beam(np.array((-.1, py, pz)) + d * .222, np.array((.3, py, pz)) + d * .222, .014, .02, "paint_green", up=d, chamfer=.004)
    hp.hewn_box(m, (.1, py + .25, pz), (.16, .09, .14), "paint_green", bevel=.012, jitter=0)
    for x in (-.12, .3):
        hp.hewn_box(m, (x, FL + .34, pz), (.09, .11, .32), "paint_green", bevel=.01, jitter=0)
    hp.turn(m, [(.05, 0), (.05, 1)], (.42, py, pz), (.52, py, pz), "galv", 16)
    hp.hewn_box(m, (.47, py, pz), (.075, .14, .14), "hoop_iron", bevel=.02, jitter=0)
    hp.turn(m, [(0, 0), (.12, .0), (.22, .2), (.245, .5), (.22, .8), (.12, 1), (0, 1)], (.52, py, pz), (.78, py, pz), "paint_green", 28)
    hp.flange(m, (.8, py, pz), (1, 0, 0), .085)
    for x in (.64,):
        hp.hewn_box(m, (x, FL + .3, pz), (.2, .12, .2), "hoop_iron", bevel=.01, jitter=0)
    m.tube([(.64, py + .2, pz), (.64, py + .5, pz), (.64, py + .5, pz + .45), (.64, FL - .1, pz + .45)], .06, "pipe_rust", 16)
    hp.flange(m, (.64, py + .3, pz), (0, 1, 0), .06, bolts=4, t=.014)
    hp.flange(m, (.64, py - .2, pz + .45), (0, 1, 0), .06, bolts=4, t=.014)
    m.collide_box(.35, -.62, .76, .43, 0, 1.25, tag="pump set")
    # Starter panel on the back wall with its conduit, and a pressure gauge on the delivery pipe.
    zb = -D + T
    hp.hewn_box(m, (-1.0, 1.45, zb + .062), (.5, .7, .12), "paint_green", bevel=.008, jitter=0)
    hp.hewn_box(m, (-1.0, 1.45, zb + .125), (.45, .64, .012), "paint_green", bevel=.004, jitter=0)
    for (gx, gy) in ((-1.12, 1.62), (-.88, 1.62)):
        hp.turn(m, [(0, 0), (.034, 0), (.03, .6), (.02, 1), (0, 1)], (gx, gy, zb + .13), (gx, gy, zb + .155), "red" if gx < -1 else "paint_green", 16)
    hp.hewn_box(m, (-1.0, 1.26, zb + .15), (.035, .14, .03), "hoop_iron", ex=(1, .25, 0), bevel=.008, jitter=0)
    m.tube([(-1.0, 1.1, zb + .05), (-1.0, .5, zb + .05), (-.3, .5, zb + .05), (-.16, py - .12, pz - .12)], .014, "galv", 8)
    m.tube([(1.0, py + .07, pz), (1.0, py + .22, pz)], .009, "brass_old", 8)
    hp.turn(m, [(0, 0), (.055, 0), (.058, .3), (.055, 1), (0, 1)], (1.0, py + .27, pz - .016), (1.0, py + .27, pz + .016), "brass_old", 24)
    hp.turn(m, [(0, 0), (.046, 0), (.046, 1), (0, 1)], (1.0, py + .27, pz + .016), (1.0, py + .27, pz + .018), "paint_white", 24)
    m.tube([(1.0, py + .27, pz + .019), (1.026, py + .295, pz + .019)], .0022, "void", 5)
    # A shelf on the side wall: an oil can and a rag.
    sx0 = -W + T
    m.plank((sx0 + .13, 1.2, -.75), (sx0 + .13, 1.2, .45), .24, .028, "wood", warp=0)
    for z in (-.6, .3):
        m.beam((sx0 + .004, 1.178, z), (sx0 + .22, 1.178, z), .03, .016, "hoop_iron", chamfer=.002)
        m.beam((sx0 + .004, 1.178, z), (sx0 + .004, .96, z), .03, .012, "hoop_iron", up=(0, 0, 1), chamfer=.002)
        m.beam((sx0 + .008, .99, z), (sx0 + .19, 1.17, z), .022, .01, "hoop_iron", chamfer=.002)
    hp.turn(m, [(0, 0), (.055, .0), (.058, .06), (.055, .72), (.018, .86), (.012, .9), (.014, 1), (0, 1)], (sx0 + .13, 1.213, -.3), (sx0 + .13, 1.37, -.3), "paint_green", 18)
    m.tube([(sx0 + .13, 1.33, -.3), (sx0 + .2, 1.42, -.3), (sx0 + .24, 1.43, -.3)], .004, "brass_old", 6)
    hp.draped(m, "rag_pale", (sx0 + .13, 1.215, .15), (1, 0, .3), (-.3, 0, 1), .19, .24, .008, .012, folds=2, nu=7, nv=8)
    # An upturned crate to sit on: slats on battens.
    close = m.at((-1.0, FL, .75), .3)
    for i in range(3):
        z = -.12 + i * .12
        m.plank((-.23, .32 - .011, z), (.23, .32 - .011, z), .11, .022, "wood", warp=0)
        for s in (-1, 1):
            y = .045 + i * .11
            m.plank((-.23, y, s * .169), (.23, y, s * .169), .095, .022, "wood", up=(0, 0, 1), warp=0)
            m.plank((s * .219, y, -.158), (s * .219, y, .158), .095, .022, "wood", up=(1, 0, 0), warp=0)
    for x in (-.19, .19):
        for z in (-.14, .14):
            m.beam((x, .0, z), (x, .305, z), .035, .035, "wood_dark", chamfer=.004)
            m.nail((x, .045, z / abs(z) * .181), (0, 0, z / abs(z)), mat="iron")
            m.nail((x, .265, z / abs(z) * .181), (0, 0, z / abs(z)), mat="iron")
    close()
    m.collide_box(-1.0, .75, .23, .18, 0, FL + .33, yaw=.3, tag="crate")
    # A second, smaller line outside with a tap, and a drain under it.
    m.tube([(W - .05, 1.0, .5), (W + .16, 1.0, .5), (W + .16, .72, .5), (W + .26, .7, .5)], .022, "galv", 14)
    hp.turn(m, [(.034, 0), (.034, 1)], (W - .01, 1.0, .5), (W + .02, 1.0, .5), "galv", 16)
    hp.turn(m, [(.012, 0), (.012, 1)], (W + .16, 1.0, .5), (W + .16, 1.07, .5), "brass_old", 8)
    handwheel(m, (W + .16, 1.06, .5), (0, 1, 0), .045, "brass_old")
    hp.turn(m, [(.022, 0), (.03, .4), (.03, 1)], (W + .2, .705, .5), (W + .285, .695, .5), "brass_old", 12)
    hp.hewn_box(m, (W + .3, .022, .5), (.5, .1, .5), CO, bevel=.016, chip=.6, chip_size=(.03, .06))
    hp.hewn_box(m, (W + .3, .072, .5), (.3, .012, .3), "void", bevel=.002, jitter=0)
    for i in range(6):
        x = W + .175 + i * .05
        hp.hewn_box(m, (x, .079, .5), (.018, .012, .3), "hoop_iron", bevel=.003, jitter=0)
    for z in (.345, .655):
        hp.hewn_box(m, (W + .3, .079, z), (.32, .014, .022), "hoop_iron", bevel=.003, jitter=0)
    m.radius = 3.6
    return m


def brace(m, a, b, out, mat="weathered", w=.15, t=.042):
    """A cross brace spiked and bolted on the face it lies on; `out` is that face's outward direction."""
    a, b, out = np.asarray(a, float), np.asarray(b, float), np.asarray(out, float)
    m.plank(a, b, w, t, mat, up=out, warp=.006, segs=3)
    d = (b - a) / np.linalg.norm(b - a)
    for p, s in ((a, 1), (b, -1)):
        hp.washer_bolt(m, p + d * s * .1 + out * (t / 2 - .004), out, r=.012)


def watertower():
    """A stave tank on a timber trestle, from when the line ran steam. The gauge board says it is not empty."""
    m = Model("watertower", tex=1024, seed=311, tiled=True)
    rng = m.rng
    TOP = 5.05
    off = lambda y: 1.95 - .45 * (y / TOP)
    # Legs on concrete footings, each shoe strapped with iron so the foot does not sit in the wet.
    for sx in (-1, 1):
        for sz in (-1, 1):
            foot = np.array((sx * 1.95, .0, sz * 1.95))
            hp.hewn_box(m, foot, (.56, .3, .56), "conc_old", bevel=.035, chip=.5, chip_size=(.05, .1), jitter=.006)
            hp.post(m, foot + (0, .1, 0), (sx * 1.5, TOP, sz * 1.5), .132, "weathered", sides=18, checks=5, seg=.33, taper=.1,
                    sweep=.012, depth=.024, caps=(False, False))
            m.collide_post(sx * 1.95, sz * 1.95, sx * 1.6, sz * 1.6, .17, 0, TOP, "tower leg")
            hp.hewn_box(m, foot + (0, .16, 0), (.34, .022, .34), "hoop_iron", bevel=.006, jitter=0)
            for ax in (0, 1):
                for s in (-1, 1):
                    n = np.array((s, 0, 0) if ax == 0 else (0, 0, s), float)
                    up = np.array((-sx * .45 / TOP, 1, -sz * .45 / TOP))
                    c = foot + (0, .3, 0) + n * .134 + up * 0 + np.array((-sx, 0, -sz)) * .45 / TOP * .2
                    hp.hewn_box(m, c, (.06, .28, .012), "hoop_iron", ex=np.cross(up, n), ey=up, bevel=.003, jitter=0)
                    m.bolt(c + up * .08 + n * .006, n, .011, "hoop_iron")
                    m.bolt(c - up * .04 + n * .006, n, .011, "hoop_iron")
    # Girts bolted outside the legs at two levels, and cross braces in three bays.
    levels = (.35, 1.9, 3.5, TOP - .12)
    for y in levels[1:3]:
        o = off(y) + .1
        for s in (-1, 1):
            m.beam((-o - .25, y, s * o), (o + .25, y, s * o), .16, .072, "weathered", up=(0, 0, 1), chamfer=.01)
            m.beam((s * (o + .07), y - .16, -o - .25), (s * (o + .07), y - .16, o + .25), .16, .072, "weathered", up=(1, 0, 0), chamfer=.01)
            for e in (-1, 1):
                hp.washer_bolt(m, (e * (o - .1), y, s * (o + .035)), (0, 0, s), r=.017)
                hp.washer_bolt(m, (s * (o + .105), y - .16, e * (o - .1)), (s, 0, 0), r=.017)
    for b in range(3):
        y0, y1 = levels[b] + .1, levels[b + 1] - .1
        o0, o1 = off(y0) + .12, off(y1) + .12
        for s in (-1, 1):
            for k, flip in enumerate((1, -1)):
                if b == 0 and s == 1 and k == 1:
                    continue   # one low brace has been taken for firewood
                out = .045 * k
                if b == 1 and s == -1 and k == 0:
                    # Snapped: half still bolted on, its end torn; the other half hanging by its top bolt.
                    end = np.array((-flip * o0 * .2, (y0 + y1) / 2 - .1, s * ((o0 + o1) / 2 + .01)))
                    brace(m, (-flip * o0, y0, s * (o0 + .02)), end, (0, 0, s))
                    for i, (dy, L) in enumerate(((-.04, .1), (.0, .17), (.045, .06))):
                        m.beam(end + (-.04 * flip, dy * .8 - .025, 0), end + (L * .7 * flip, dy + L * .55, 0), .035 - i * .006, .02, "wood_fresh", up=(0, 0, 1), chamfer=.004)
                    a_ = np.array((flip * o1, y1, s * (o1 + .02)))
                    b_ = a_ + (-.06 * flip, -.95, s * .03)
                    m.plank(a_, b_, .15, .042, "weathered", up=(0, 0, s), warp=0, segs=2)
                    hp.washer_bolt(m, a_ + (-.005, -.08, s * .017), (0, 0, s), r=.012)
                    brace(m, (s * (o0 + .07), y0, -flip * o0), (s * (o1 + .07), y1, flip * o1), (s, 0, 0))
                    continue
                brace(m, (-flip * o0, y0, s * (o0 + out)), (flip * o1, y1, s * (o1 + out)), (0, 0, s))
                brace(m, (s * (o0 + .07 + out), y0, -flip * o0), (s * (o1 + .07 + out), y1, flip * o1), (s, 0, 0))
    # Bearers, joists, deck.
    for s in (-1, 1):
        m.beam((-2.25, TOP + .1, s * 1.5), (2.25, TOP + .1, s * 1.5), .22, .24, "weathered", chamfer=.016, warp=.004, segs=2)
        for x in (-1.5, 1.5):
            hp.washer_bolt(m, (x, TOP + .1, s * 1.61), (0, 0, s), r=.018)
    for x in np.linspace(-1.95, 1.95, 6):
        m.beam((x, TOP + .3, -2.2), (x, TOP + .3, 2.2), .1, .17, "weathered", chamfer=.01)
    DECK = TOP + .41
    for i, z in enumerate(np.linspace(-2.1, 2.1, 17)):
        a = -2.2 + rng.uniform(-.07, .04)
        b = 2.2 + rng.uniform(-.04, .07)
        if i == 2:
            b = 1.1     # a plank end rotted off
        m.plank((a, DECK, z), (b, DECK, z), rng.uniform(.235, .248), .045, "weathered", warp=.0015, segs=4)
        for x in (-1.95, -1.17, -.39, .39, 1.17, 1.95):
            if a < x < b and abs(z) > 1.62:
                for dz in (-.06, .06):
                    m.nail((x + rng.uniform(-.01, .01), DECK + .0228, z + dz), (0, 1, 0), r=.008, mat="iron")
    BASE = DECK + .023
    # The tank: staves with their V joints, hoops closer together where the water presses hardest, a dark inside.
    R, TH, N = 1.6, 2.45, 40
    for i in range(N):
        a0 = i / N * math.tau
        h_ = TH + rng.uniform(-.018, .022)
        hp.stave(m, BASE, BASE + h_, R + rng.uniform(-.004, .004), a0 + .0012, a0 + math.tau / N - .0012,
                 "stave" if i % 9 != 4 else "wood_dark", segs=4)
    hp.turn(m, [(R - .045, 0), (R - .045, 1)], (0, BASE, 0), (0, BASE + TH - .06, 0), "void", 40)
    hp.turn(m, [(0, 0), (R - .04, 0)], (0, BASE + TH - .06, 0), (0, BASE + TH - .059, 0), "void", 40)
    for j, y in enumerate((BASE + .13, BASE + .48, BASE + .92, BASE + 1.45, BASE + 2.13)):
        hp.hoop(m, y, R + .003, width=.072, t=.008)
        hp.turnbuckle(m, y, R + .004, .55 + j * 1.45 + (j % 2) * .3)
    # A tin cone: sixteen panels lapped at their seams, a rolled drip edge, rafter tails under the eave.
    y_e, y_a, r_e = BASE + TH - .035, BASE + TH + .82, R + .22
    for i in range(16):
        a0 = i / 16 * math.tau + .11
        span = math.tau / 16 + .012
        lift = .004 if i % 2 else 0.0
        def panel(u, v, a0=a0, lift=lift, span=span):
            th = a0 + u * span
            r = r_e * (1 - v * .93)
            y = y_e + (y_a - y_e) * v * .93 + lift - .025 * math.sin(math.pi * u) * (1 - v)
            return np.array((math.cos(th) * r, y, math.sin(th) * r))
        nu_, nv_ = 5, 6
        grid = np.array([[panel(i_ / nu_, j_ / nv_) for i_ in range(nu_ + 1)] for j_ in range(nv_ + 1)])
        slant = math.hypot(r_e, y_a - y_e)
        uv = np.array([[((i_ / nu_ - .5) * span * r_e * (1 - j_ / nv_ * .93), j_ / nv_ * .93 * slant) for i_ in range(nu_ + 1)] for j_ in range(nv_ + 1)])
        normals = hp._grid_normals(grid).reshape(-1, 3)
        normals[normals[:, 1] < 0] *= -1
        verts, uvs = grid.reshape(-1, 3), uv.reshape(-1, 2)
        for sign in (1, -1):
            faces = hp._orient(list(verts), list(normals * sign), hp._grid_faces(nv_ + 1, nu_ + 1))
            hp.add(m, "tin", verts + (0, -.006 if sign < 0 else 0, 0), normals * sign, uvs, faces, density=1.0 if sign > 0 else .4)
        a = a0 + .006
        d = np.array((math.cos(a), 0, math.sin(a)))
        m.tube([d * (r_e + .004) + (0, y_e + .006, 0), d * r_e * .5 + (0, y_e + (y_a - y_e) * .5 + .012, 0), d * r_e * .08 + (0, y_e + (y_a - y_e) * .92 + .01, 0)], .012, "tin", 6)
    hp.turn(m, [(r_e - .012, 0), (r_e + .012, .3), (r_e + .012, .7), (r_e - .012, 1)], (0, y_e - .03, 0), (0, y_e + .006, 0), "hoop_iron", 64)
    hp.turn(m, [(.2, 0), (.17, .3), (.08, .7), (.04, .75), (.055, .85), (.0, 1)], (0, y_a - .095, 0), (0, y_a + .2, 0), "pipe_rust", 20)
    for i in range(16):
        a = i / 16 * math.tau + .11 + math.tau / 32
        d = np.array((math.cos(a), 0, math.sin(a)))
        m.beam(d * (R - .05) + (0, y_e + .03, 0), d * (r_e - .03) + (0, y_e - .03, 0), .06, .045, "weathered", chamfer=.006)
    # Outlet: down through the deck, a valve at hand height, out to a spout beyond the legs.
    m.tube([(.0, BASE - .02, .0), (.0, 1.35, .0), (.14, 1.32, .0), (2.6, 1.25, .0), (2.78, 1.2, .0), (2.85, .9, .0)], .06, "pipe_rust", 18)
    for y in (BASE - .48, 3.3, 1.55):
        hp.flange(m, (0, y, 0), (0, 1, 0), .06, bolts=6, t=.018)
    hp.flange(m, (1.4, 1.284, 0), (1, -.028, 0), .06, bolts=6, t=.018)
    hp.turn(m, [(.064, 0), (.086, .12), (.104, .5), (.086, .88), (.064, 1)], (.0, 1.73, 0), (.0, 2.07, 0), "paint_green", 24)
    hp.turn(m, [(.05, 0), (.048, .5), (.062, .56), (.062, .72), (.03, .8), (.03, 1), (0, 1)], (.07, 1.9, 0), (.24, 1.9, 0), "paint_green", 20)
    m.tube([(.22, 1.9, 0), (.4, 1.9, 0)], .011, "pipe_rust", 10)
    handwheel(m, (.4, 1.9, 0), (1, 0, 0), .15)
    hp.turn(m, [(0, 0), (.045, .1), (.06, .6), (.064, 1)], (2.85, .97, 0), (2.85, .86, 0), "pipe_rust", 18)
    # The pipe is strapped to a girt where it passes, and clamped to two cross timbers higher up.
    o = off(1.9) + .1
    m.tube([(o - .0, 1.9, .12), (o + .06, 1.33, .1), (o + .06, 1.19, 0), (o + .06, 1.33, -.1), (o, 1.9, -.12)], .009, "hoop_iron", 8)
    for yb in (3.5, 4.6):
        m.beam((-off(yb) - .14, yb, -.14), (off(yb) + .14, yb, -.14), .06, .1, "weathered", chamfer=.008)
        m.tube([(-.08, yb, -.11), (-.07, yb, .02), (.0, yb, .075), (.07, yb, .02), (.08, yb, -.11)], .009, "hoop_iron", 8)
        for x in (-.09, .09):
            m.bolt((x, yb, -.17), (0, 0, -1), .012, "hoop_iron")
    m.collide_post(0, 0, 2.8, 0, .08, 0, 1.4, "outlet pipe")
    m.collide_post(0, 0, 0, 0, .1, 0, 5, "outlet pipe")
    # Gauge board down the side of the tank: a weight on a wire over a pulley shows the level.
    gz = R + .045
    m.plank((.0, BASE + .12, gz + .02), (.0, BASE + TH - .08, gz + .02), .2, .026, "painted_white", up=(0, 0, 1), warp=0, segs=1)
    for y in (BASE + .13, BASE + .9, BASE + 2.1):
        m.bolt((0, y, gz + .033), (0, 0, 1), .009, "hoop_iron")
    for i in range(19):
        y = BASE + .28 + i * .11
        long = i % 2 == 0
        hp.hewn_box(m, ((-.05 if long else -.065), y, gz + .0338), (.09 if long else .055, .012, .0016), "iron_black", bevel=.0004, jitter=0)
    hy = BASE + TH + .0
    for dz in (-.022, .022):
        hp.hewn_box(m, (.14, hy - .02, gz + .02 + dz), (.02, .11, .006), "hoop_iron", bevel=.002, jitter=0)
    hp.turn(m, [(.008, 0), (.05, .15), (.038, .5), (.05, .85), (.008, 1)], (.14, hy, gz + .006), (.14, hy, gz + .034), "pipe_rust", 18)
    m.tube([(.14, hy + .046, gz + .02), (.172, hy + .03, gz + .02), (.183, hy - .01, gz + .02), (.183, BASE + 1.5, gz + .024)], .003, "hoop_iron", 5)
    hp.hewn_box(m, (.183, BASE + 1.45, gz + .03), (.05, .09, .04), "red", bevel=.01)
    hp.hewn_box(m, (.09, BASE + 1.45, gz + .036), (.14, .012, .004), "red", bevel=.001, jitter=0)
    m.tube([(.108, hy + .02, gz + .02), (.1, hy + .03, gz - .02), (.1, BASE + TH - .06, R - .03)], .004, "hoop_iron", 5)
    m.radius = 4.6
    return m


def bench():
    """A rest on a long path: a split log on two stumps with a rail to lean on. Somebody has cut tally marks in the seat."""
    m = Model("bench", tex=512, seed=331, tiled=True)
    rng = m.rng
    for x in (-.62, .62):
        m.log((x, -.12, 0), (x + rng.uniform(-.02, .02), .4, rng.uniform(-.02, .02)), .17, "bark", "endgrain", sides=10, segs=2, noise=.06)
    # Seat: a trunk split down its length, flat side up.
    def seat(u, v):
        x = (u - .5) * 1.9
        a = math.pi + v * math.pi
        r = .19 * (1 + .05 * math.sin(u * 9))
        return np.array((x, .41 + .16 + math.sin(a) * r * .85, math.cos(a) * r + .01 * math.sin(u * 14)))
    m.surface("bark", seat, 12, 8, (3.8, 1.2), wear=lambda u, v: .3)
    m.beam((-.95, .565, 0), (.95, .57, 0), .37, .02, "logwood", chamfer=.004, segs=3, warp=.004)
    for x in (-.95, .95):
        m.lathe([(0, 0), (.185, 0)], (x, .46, 0), (x + math.copysign(.002, x), .46, 0), "endgrain", 10)
    # Back rail on two leaning posts let into the ground behind the stumps.
    for x in (-.7, .7):
        m.log((x, -.15, -.26), (x + rng.uniform(-.02, .02), .98, -.36), .04, "logwood", sides=7, segs=1, noise=.05)
        m.lash((x, .9, -.352), (0, 1, 0), .05, turns=3, width=.012)
    m.log((-.95, .9, -.39), (.95, .92, -.4), .036, "logwood", sides=7, segs=2, noise=.05)
    # Tally marks: five, five, and three.
    for g, n_ in ((-.5, 5), (-.2, 5), (.1, 3)):
        for i in range(n_ - (1 if n_ == 5 else 0)):
            m.box((g + i * .035, .581, .04), (.008, .003, .09), "void", chamfer=.001)
        if n_ == 5:
            m.box((g + .05, .5815, .04), (.16, .003, .008), "void", chamfer=.001, yaw=.5)
    m.collide_box(0, 0, .95, .2, 0, .58, tag="bench")
    m.collide_post(-.7, -.38, .7, -.38, .05, 0, .95, "bench rail")
    m.radius = 1.4
    return m


def streetlight():
    """A sodium lamp on a galvanised column, the kind a county puts up at a junction and never comes back to."""
    m = Model("streetlight", tex=256, seed=321, tiled=True)
    H = 6.4
    hp.hewn_box(m, (0, -.02, 0), (.6, .34, .6), "conc_old", bevel=.035, chip=.6, chip_size=(.045, .1), jitter=.006)
    hp.hewn_box(m, (0, .1625, 0), (.34, .028, .34), "pipe_rust", bevel=.005, jitter=0)
    for sx in (-1, 1):
        for sz in (-1, 1):
            hp.turn(m, [(0, 0), (.015, 0), (.015, 1), (0, 1)], (sx * .128, .17, sz * .128), (sx * .128, .235, sz * .128), "hoop_iron", 12)
            for y0, y1, r_ in ((.176, .186, .044), (.186, .212, .028)):
                hp.turn(m, [(0, 0), (r_, 0), (r_, 1), (0, 1)], (sx * .128, y0, sz * .128), (sx * .128, y1, sz * .128), "pipe_rust", 6)
    for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        d = np.array((dx, 0, dz), float)
        m.beam(d * .15 + (0, .178, 0), d * .086 + (0, .34, 0), .012, .04, "galv", up=d, chamfer=.003)
    hp.turn(m, [(.1, 0), (.096, .008), (.092, .02), (.087, .2), (.062, .97), (.058, 1)], (0, .172, 0), (0, H, 0), "galv", 32)
    hp.turn(m, [(.105, 0), (.108, .4), (.094, 1)], (0, .172, 0), (0, .24, 0), "galv", 32)
    # Access hatch near the foot: the dark hole, its cover swung down on one screw.
    hp.hewn_box(m, (0, .95, -.086), (.105, .33, .01), "hoop_iron", bevel=.003, jitter=0)
    hp.hewn_box(m, (0, .95, -.0916), (.082, .29, .002), "void", bevel=.0005, jitter=0)
    hp.hewn_box(m, (.05, .84, -.0975), (.1, .3, .006), "galv", ex=(1, .34, 0), ey=(-.34, 1, 0), bevel=.002, jitter=0)
    m.bolt((.0, .965, -.1), (0, 0, -1), .009, "pipe_rust")
    m.tube([(-.02, 1.02, -.089), (-.03, .9, -.104), (-.012, .83, -.096), (.0, .86, -.087)], .006, "rubber", 8)
    # Swan-neck arm out over the road and the lamp head on the end of it.
    neck = [(0, H - .12, 0), (0, H + .06, .012), (0, H + .2, .1), (0, H + .275, .28), (0, H + .3, .55), (0, H + .285, .8), (0, H + .24, 1.05)]
    m.tube(neck, .031, "galv", 18)
    hp.turn(m, [(.06, 0), (.066, .15), (.066, .85), (.06, 1)], (0, H - .17, 0), (0, H - .02, 0), "galv", 28)
    for dx in (-.066, .066):
        m.bolt((dx, H - .09, 0), (np.sign(dx), 0, 0), .011, "pipe_rust")
    hp.turn(m, [(.028, 0), (.043, .12), (.043, .88), (.028, 1)], (0, H + .256, .97), (0, H + .24, 1.06), "galv", 20)
    m.loft("olive", [(.88, .012, .012, H + .24, 2.4), (.9, .075, .045, H + .24, 3), (.96, .1, .056, H + .24, 3.5), (1.2, .135, .068, H + .228, 3.5),
                     (1.45, .12, .058, H + .217, 3.2), (1.54, .075, .038, H + .212, 2.6), (1.565, .012, .012, H + .21, 2.2)], 32)
    hp.hewn_box(m, (0, H + .166, 1.24), (.18, .05, .4), "ceramic", bevel=.022, jitter=0)
    hp.turn(m, [(0, 0), (.03, .1), (.032, .6), (.018, .9), (0, 1)], (0, H + .28, 1.22), (0, H + .335, 1.22), "hoop_iron", 18)
    # A band clamp with a route marker, and what is left of a notice taped round the column.
    for y in (1.9, 2.3):
        hp.turn(m, [(.082, 0), (.087, .5), (.082, 1)], (0, y, 0), (0, y + .045, 0), "pipe_rust", 28)
        m.bolt((.086, y + .022, 0), (1, 0, 0), .01, "hoop_iron")
    hp.hewn_box(m, (0, 2.12, .084), (.15, .2, .004), "paint_white", bevel=.001, jitter=0)
    for y, w_ in ((2.17, .11), (2.13, .09), (2.09, .1)):
        hp.hewn_box(m, (0, y, .0863), (w_, .012, .001), "void", bevel=.0002, jitter=0)
    hp.hewn_box(m, (0, 2.205, .0862), (.12, .03, .0012), "red", bevel=.0002, jitter=0)
    m.collide_post(0, 0, 0, 0, .13, 0, H, "lamp column")
    m.hook("lamp", (0, H + .15, 1.24))
    m.radius = 2
    return m


ASSETS = {n: (f, None) for n, f in dict(streetlight=streetlight, bench=bench, well=well, ruin=ruin, gate=gate, busstop=busstop, graves=graves, shrine=shrine, effigy=effigy, wall=wall, wall_gap=wall_gap, pumphouse=pumphouse, watertower=watertower, door_steel=door_steel, door_steel_r=door_steel_r, door_plank=door_plank).items()}
