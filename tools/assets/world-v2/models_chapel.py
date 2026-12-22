"""A white clapboard chapel and its small, crowded graveyard, in the shared library materials (tiled.py): lapped boards
with butt joints and nail heads on a fieldstone footing, pointed sash windows in proper casings, a corrugated iron roof
with a hole and a curled sheet, a louvred belfry with its bell, plank-lined pews inside; chipped granite headstones,
timber crosses and a rusted spear-headed fence. Front is +z; the doorway, the fuse hook, the bell hook and every
collider stay where the game expects them.
"""
import math

import numpy as np

import parts_hq as hq
import parts_buildings as pb
from kit import Model, norm

W, L, H = 2.8, 5.2, 3.6              # wall centre lines x = +-W, z = +-L; wall plate H
RISE = 2.3
FLOOR = .42
SHEATH = .005                        # sheathing face inside the wall line
LINING = .10                         # inner lining face inside the wall line
EXPOSE, BOARD = .14, .17             # clapboard exposure and width
EAVE = W + .55                       # roof edge x
ROOF_TOP = H + RISE + .075           # roof surface plane at x = 0 (troughs of the iron)
SLOPE = RISE / W
WINDOWS_Z = (2.8, 0.0, -2.8)
SILL, SPRING, APEX, HALF = 1.3, 2.5, 3.0, .5
DOOR_HALF = .80                      # the clapboards stop under the door posts

# The graveyard as it was first laid out: positions, sizes and leans, so the colliders never move.
GRAVES = [
    ("stone", -6.6624, -4.8251, .9873, 1.6783, .3071, .0628, 1, .0112), ("stone", -6.7248, -1.9754, .926, 1.5337, .3564, .0654, 2, .0067),
    ("stone", -6.6454, -1.4614, 1.0469, 1.6776, .3525, .0635, 3, .1036), ("stone", -6.9926, .2596, .6001, 1.6883, .2504, .0634, 2, .0161),
    ("stone", -6.4337, 3.1677, .6703, 1.5563, .2442, .0625, 3, -.1003), ("stone", -7.0955, 3.9775, .8182, 1.276, .2489, .0579, 2, .0784),
    ("stone", -9.0814, -4.7893, .8545, 1.663, .3333, .0531, 2, -.0634), ("stone", -9.1014, -2.9783, .7777, 1.7722, .2678, .077, 0, -.001),
    ("stone", -9.0692, -1.5995, .6288, 1.7387, .2727, .078, 3, -.0518), ("cross", -8.9757, 1.1455, 1.8743, .065),
    ("stone", -8.744, 3.1615, .8275, 1.602, .2757, .071, 2, .1097), ("stone", -8.9483, 4.5759, .6252, 1.4809, .2757, .0727, 0, .0262),
    ("cross", -10.8156, -4.458, 1.9194, -.0838), ("cross", -11.0282, -1.9921, 1.8588, -.0053),
    ("stone", -10.5274, -1.0213, .6635, 1.8077, .2455, .0663, 0, .0807), ("stone", -10.5773, 1.1374, 1.044, 1.5581, .2457, .0744, 0, .0418),
    ("cross", -10.0614, 2.136, 1.5598, .092), ("cross", -10.6034, 5.0803, 1.7572, .0995),
]


def roof_y(x):
    return ROOF_TOP - abs(x) * SLOPE


def walls():
    """name -> (at(s, y, d): d metres out of the sheathing face, outward normal, along vector, length)."""
    X, Z = W - SHEATH, L - SHEATH
    return dict(
        right=(lambda s, y, d: np.array((X + d, y, L - s)), np.array((1.0, 0, 0)), np.array((0, 0, -1.0)), 2 * L),
        left=(lambda s, y, d: np.array((-X - d, y, -L + s)), np.array((-1.0, 0, 0)), np.array((0, 0, 1.0)), 2 * L),
        front=(lambda s, y, d: np.array((-W + s, y, Z + d)), np.array((0, 0, 1.0)), np.array((1.0, 0, 0)), 2 * W),
        back=(lambda s, y, d: np.array((W - s, y, -Z - d)), np.array((0, 0, -1.0)), np.array((-1.0, 0, 0)), 2 * W),
    )


def window_centres(name):
    if name == "right":
        return [L - z for z in WINDOWS_Z]
    if name == "left":
        return [z + L for z in WINDOWS_Z]
    return []


def arch(y, half=HALF, pad=0.0):
    """Half-width of a pointed opening at height y (straight-sided head), widened by pad."""
    if y <= SPRING:
        return half + pad
    return max(0.0, (half + pad) * (1 - (y - SPRING) / (APEX - SPRING + pad * 1.2)))


def pieces(s0, s1, cuts):
    """The parts of s0..s1 left after removing each cut ((lo_bottom, lo_top), (hi_bottom, hi_top)), as end pairs."""
    out, start = [], (s0, s0)
    for lo, hi in sorted(cuts, key=lambda c: c[0][0]):
        if max(lo) > max(start) + .06:
            out.append((start, lo))
        start = hi
    if s1 > max(start) + .06:
        out.append((start, (s1, s1)))
    return out


def split_run(rng, a, b):
    """A run of boards between two ends, butted: [(end0, end1)] with a gap of a few millimetres at each joint."""
    out = []
    lo = a
    la, lb = min(a), max(b)
    s = min(a)
    while True:
        length = rng.uniform(1.3, 3.6)
        cut = s + length
        if cut > min(b) - .5:
            out.append((lo, b))
            return out
        gap = rng.uniform(.002, .006)
        j = rng.uniform(-.004, .004)
        out.append((lo, (cut - gap / 2 + j, cut - gap / 2 - j)))
        lo = (cut + gap / 2 + j, cut + gap / 2 - j)
        s = cut


def paint_of(rng, y):
    """Which paint a board has left. Splash off the ground has dirtied and peeled the lowest courses; higher up only the odd
    board has gone as far."""
    return "painted_white" if rng.random() < (.96 if y < .8 else .5 if y < 1.15 else .07) else "chapel_flaked"


def clapboard_walls(m, nails, missing=()):
    """Every wall's lapped boards, cut round the windows and the door, then the two gables."""
    rng = m.rng
    W_ = walls()
    course = 0
    y = .37
    while y < H - .02:
        for name, (at, out, along, length) in W_.items():
            cuts = []
            for c in window_centres(name):
                if y + .1 > SILL - .08 and y < APEX + .1:
                    hb, ht = arch(y + .02, pad=.045), arch(y + EXPOSE, pad=.045)
                    if hb > .01 or ht > .01:
                        cuts.append(((c - hb, c - ht), (c + hb, c + ht)))
            if name == "front" and y < 2.9:
                cuts.append(((W - DOOR_HALF, W - DOOR_HALF), (W + DOOR_HALF, W + DOOR_HALF)))
            top = min(BOARD, H + .02 - y)
            for i, (e0, e1) in enumerate(pieces(.085, length - .085, cuts)):
                for a, b in split_run(rng, e0, e1):
                    if (name, course, i) in missing and b[0] - a[0] > .5:
                        # Broken off a third of the way along: the old sheathing board shows behind, not a black slot.
                        missing = [x for x in missing if x != (name, course, i)]
                        pb.clapboard(m, at, a[0], b[0], y, out, along, width=top, butt=.002, tip=.002, mat="wood", end0=a, end1=b)
                        cut = a[0] + (b[0] - a[0]) * rng.uniform(.3, .45)
                        b = (cut + .03, cut - .02)
                    lift = (rng.uniform(0, .006) if rng.random() < .2 else 0.0, rng.uniform(0, .006) if rng.random() < .2 else 0.0)
                    face = pb.clapboard(m, at, a[0], b[0], y, out, along, width=top, butt=rng.uniform(.018, .023), tip=.007,
                                        mat=paint_of(rng, y), end0=a, end1=b, lift=lift, sag=rng.uniform(-.004, .002))
                    add_nails(nails, at, out, face, y, a[0], b[0], rng)
        y += EXPOSE
        course += 1
    # Gables: boards cut to the slope of the roof.
    for name in ("front", "back"):
        at, out, along, length = W_[name]
        y = H + .02
        while y < H + RISE - .05:
            top = min(BOARD, H + RISE - y)
            hb, ht = W * (1 - (y - H) / RISE) - .02, max(.0, W * (1 - (y + top - H) / RISE) - .02)
            if hb < .1:
                break
            e0, e1 = (W - hb, W - ht), (W + hb, W + ht)
            for a, b in split_run(rng, e0, e1):
                face = pb.clapboard(m, at, a[0], b[0], y, out, along, width=top, butt=.02, tip=.007, mat=paint_of(rng, y), end0=a, end1=b,
                                    sag=rng.uniform(-.004, .002))
                add_nails(nails, at, out, face, y, max(a), min(b), rng)
            y += EXPOSE


def add_nails(nails, at, out, face, y, a, b, rng):
    """Two nails at every stud (0.6 m apart) and by each end, a finger above the butt edge."""
    spots = [a + .03, b - .03] + [s for s in np.arange(.35, 12, .6) if a + .1 < s < b - .1]
    if y > 2.6:
        spots = spots[:2]                                        # above reach only the ends are worth their triangles
    for s in spots:
        dy = .032 + rng.uniform(-.008, .008)
        nails.append((at(s, y + dy, face(dy) + .0005), out))


def corner_and_trim(m):
    """Corner boards, a water table with its drip, and a frieze under the eaves."""
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.beam((sx * (W + .033), .36, sz * (L - .024)), (sx * (W + .033), H + .03, sz * (L - .024)), .14, .026, "painted_white", up=(sx, 0, 0), chamfer=.005, segs=3, warp=.004)
            m.beam((sx * (W - .0625), .36, sz * (L + .033)), (sx * (W - .0625), H + .03, sz * (L + .033)), .165, .026, "painted_white", up=(0, 0, sz), chamfer=.005, segs=3, warp=.004)
    X, Z = W + .02, L + .02
    for a, b, out in (((X, 0, -L - .07), (X, 0, L + .07), (1, 0, 0)), ((-X, 0, L + .07), (-X, 0, -L - .07), (-1, 0, 0)),
                      ((-W - .02, 0, -Z), (W + .02, 0, -Z), (0, 0, -1)), ((-W - .02, 0, Z), (-DOOR_HALF - .06, 0, Z), (0, 0, 1)),
                      ((DOOR_HALF + .06, 0, Z), (W + .02, 0, Z), (0, 0, 1))):
        a, b, out = np.array(a, float), np.array(b, float), np.array(out, float)
        up = np.array((0, 1.0, 0))
        # The skirting board, and the drip cap over it sloped to throw water off.
        m.beam(a + up * .315 + out * .012, b + up * .315 + out * .012, .03, .13, "painted_white", up=(0, 1, 0), chamfer=.004, segs=4, warp=.003)
        m.beam(a + up * .385 + out * .028, b + up * .385 + out * .028, .07, .022, "painted_white", up=norm(up + out * .35), chamfer=.004, segs=4, warp=.003)
    for a, b, out in (((X + .01, H - .08, -L), (X + .01, H - .08, L), (1, 0, 0)), ((-X - .01, H - .08, L), (-X - .01, H - .08, -L), (-1, 0, 0)),
                      ((-W, H + .02, Z + .022), (W, H + .02, Z + .022), (0, 0, 1)), ((W, H + .02, -Z - .022), (-W, H + .02, -Z - .022), (0, 0, -1))):
        m.beam(a, b, .03, .12, "painted_white", up=(0, 1, 0), chamfer=.005, segs=5, warp=.004)


def footing(m):
    """Fieldstone footing under every wall, its stones standing out by the scan's own relief."""
    a, b = .15, .32
    X, Z = W + .1, L + .1
    for origin, along, out, width in (((-X, -a, Z), (1, 0, 0), (0, 0, 1), 2 * X), ((X, -a, -Z), (-1, 0, 0), (0, 0, -1), 2 * X),
                                      ((X, -a, Z), (0, 0, -1), (1, 0, 0), 2 * Z), ((-X, -a, -Z), (0, 0, 1), (-1, 0, 0), 2 * Z)):
        hq.masonry_face(m, origin, along, (0, 1, 0), width, a + b, .055, "stone", step=.075, inset=(.06, .06, 0, .05),
                        off=(m.rng.random() * 9, m.rng.random() * 9), out=out)
        o, al, n = np.array(origin, float), np.array(along, float), np.array(out, float)
        top = [o + np.array((0, a + b, 0)), o + al * width + np.array((0, a + b, 0)), o + al * width + np.array((0, a + b, 0)) - n * .2, o + np.array((0, a + b, 0)) - n * .2]
        pb.add(m, "stone", top, [(0, 1, 0)] * 4, [(0, 0), (width, 0), (width, .2), (0, .2)], [(0, 1, 2, 3)], density=.6)


def window(m, x_wall, side, z, rng, nails):
    """A pointed sash window in a side wall: jamb boards through the wall, casing and drip hood, a projecting sill, the sash
    with its glazing bars and a forked tracery head, panes (some smashed)."""
    # Local frame: u along the wall (+z), y up, d outward.
    def P(u, y, d):
        return np.array((side * (W - SHEATH + d), y, z + u))
    out = np.array((side, 0, 0.0))
    outline = [(-HALF, SILL), (HALF, SILL), (HALF, SPRING), (0, APEX), (-HALF, SPRING)]
    # jambs / reveal boards through the wall
    for i, ((u0, y0), (u1, y1)) in enumerate(zip(outline, outline[1:] + outline[:1])):
        mid = np.array((0, (SPRING + SILL) / 2))
        e = np.array((u1 - u0, y1 - y0))
        nn = norm(np.array((-e[1], e[0], 0)))[:2]
        if nn @ (np.array(((u0 + u1) / 2, (y0 + y1) / 2)) - mid) < 0:
            nn = -nn
        a, b = P(u0 + nn[0] * .011, y0 + nn[1] * .011, -.07), P(u1 + nn[0] * .011, y1 + nn[1] * .011, -.07)
        ext = norm(b - a) * .012
        m.beam(a - ext, b + ext, .19, .022, "painted_white", up=(0, nn[1], nn[0]), chamfer=.003)
    # outside casing: jambs, and two head boards mitred at the point
    for u in (-1, 1):
        m.beam(P(u * .547, SILL - .02, .041), P(u * .547, SPRING + .035, .041), .1, .03, "painted_white", up=out, chamfer=.005, segs=2, warp=.003)
        m.beam(P(u * .55, SPRING - .005, .045), P(u * -.012, APEX + .105, .045), .1, .032, "painted_white", up=out, chamfer=.005)
        # drip hood over the head, standing out further
        m.beam(P(u * .63, SPRING + .02, .062), P(u * -.02, APEX + .185, .062), .035, .065, "painted_white", up=out, chamfer=.006)
        for t in (.12, .5, .9):
            nails.append((P(u * (.55 - .562 * t), SPRING + (APEX + .1 - SPRING) * t, .062), out))
        for y_ in (1.4, 1.9, 2.4):
            nails.append((P(u * .547, y_, .057), out))
    # apron under the sill, and the sill itself sloped to shed water
    m.beam(P(-.6, SILL - .1, .038), P(.6, SILL - .1, .038), .026, .085, "painted_white", up=(0, 1, 0), chamfer=.004, warp=.003)
    m.beam(P(-.65, SILL - .035, .045), P(.65, SILL - .035, .045), .15, .05, "painted_white", up=norm(np.array((0, 1.0, 0)) + out * .22), chamfer=.007, segs=2, warp=.004)
    # sash, set back from the face
    d = -.035
    inner = [(-HALF + .022, SILL + .02), (HALF - .022, SILL + .02), (HALF - .022, SPRING), (0, APEX - .035), (-HALF + .022, SPRING)]
    for (u0, y0), (u1, y1) in zip(inner, inner[1:] + inner[:1]):
        a, b = P(u0, y0, d), P(u1, y1, d)
        ext = norm(b - a) * .018
        m.beam(a - ext, b + ext, .042, .045, "painted_white", up=out, chamfer=.004)
    m.beam(P(0, SILL + .03, d + .004), P(0, SPRING + .04, d + .004), .024, .032, "painted_white", up=out, chamfer=.003)
    for y_ in (1.7, 2.1, 2.5):
        m.beam(P(-HALF + .03, y_, d + .006), P(HALF - .03, y_, d + .006), .032, .022, "painted_white", up=out, chamfer=.003)
    for u in (-1, 1):
        m.beam(P(0, 2.51, d + .002), P(u * .17, 2.84, d + .002), .022, .03, "painted_white", up=out, chamfer=.003)
    # panes, a few smashed with shards left in the putty
    cells = []
    for y0, y1 in ((SILL + .03, 1.69), (1.71, 2.09), (2.11, 2.49)):
        cells += [[(-.45, y0), (-.012, y0), (-.012, y1), (-.45, y1)], [(.012, y0), (.45, y0), (.45, y1), (.012, y1)]]
    cells += [[(-.45, 2.52), (-.02, 2.52), (-.17, 2.81)], [(.02, 2.52), (.45, 2.52), (.17, 2.81)], [(0, 2.54), (.15, 2.83), (0, 2.93), (-.15, 2.83)]]
    for poly in cells:
        dd = d - .012
        if rng.random() < .28:
            # a jagged remnant along one edge
            k = rng.randrange(len(poly))
            a, b = np.array(poly[k]), np.array(poly[(k + 1) % len(poly)])
            c = np.mean(np.array(poly), axis=0)
            tip = a + (b - a) * rng.uniform(.2, .8) + (c - (a + b) / 2) * rng.uniform(.3, .8)
            tri = [P(a[0], a[1], dd), P(b[0], b[1], dd), P(tip[0], tip[1], dd)]
            m.add("glass", tri, [out] * 3, [(0, 0), (1, 0), (.5, 1)], [(0, 1, 2)])
            continue
        m.add("glass", [P(u, y, dd) for u, y in poly], [out] * len(poly), [(u, y) for u, y in poly], [tuple(range(len(poly)))])


def lining(m, rng):
    """Planed boards lining the inside walls, cut round the openings."""
    y = FLOOR + .005
    inner = dict(right=(lambda s, y_, d: np.array((W - LINING - d, y_, L - s)), np.array((-1.0, 0, 0)), np.array((0, 0, -1.0)), 2 * L),
                 left=(lambda s, y_, d: np.array((-W + LINING + d, y_, -L + s)), np.array((1.0, 0, 0)), np.array((0, 0, 1.0)), 2 * L),
                 front=(lambda s, y_, d: np.array((-W + s, y_, L - LINING - d)), np.array((0, 0, -1.0)), np.array((1.0, 0, 0)), 2 * W),
                 back=(lambda s, y_, d: np.array((W - s, y_, -L + LINING + d)), np.array((0, 0, 1.0)), np.array((-1.0, 0, 0)), 2 * W))
    while y < H - .05:
        wide = min(.1842, H - .02 - y)
        for name, (at, out, along, length) in inner.items():
            cuts = []
            for c in window_centres(name):
                if y + wide > SILL and y < APEX:
                    hb, ht = arch(y, pad=.012), arch(y + wide, pad=.012)
                    if y + wide * .6 > SILL:
                        cuts.append(((c - hb, c - ht), (c + hb, c + ht)))
            if name == "front" and y < 2.75:
                cuts.append(((W - .76, W - .76), (W + .76, W + .76)))
            for e0, e1 in pieces(LINING, length - LINING, cuts):
                for a, b in split_run(rng, e0, e1):
                    pb.clapboard(m, at, a[0], b[0], y, out, along, width=wide - .001, butt=.002, tip=.014, mat="wood", end0=a, end1=b)
        y += .1842


def door_surround(m, nails):
    """Posts, lintel and a little pointed hood over the doors, the threshold, and boards lining the opening."""
    for x in (-.8, .8):
        m.beam((x, .34, L + .045), (x, 2.82, L + .045), .12, .09, "painted_white", up=(0, 0, 1), chamfer=.008, segs=3, warp=.003)
        # reveal through the wall
        m.beam((x - math.copysign(.052, x), FLOOR - .02, L - .055), (x - math.copysign(.052, x), 2.8, L - .055), .12, .022, "painted_white", up=(-math.copysign(1, x), 0, 0), chamfer=.003)
        for y in (.6, 1.4, 2.2, 2.7):
            nails.append((np.array((x, y, L + .091)), np.array((0, 0, 1.0))))
    m.beam((-.9, 2.87, L + .05), (.9, 2.87, L + .05), .1, .15, "painted_white", up=(0, 1, 0), chamfer=.01)
    m.beam((-.76, 2.79, L - .06), (.76, 2.79, L - .06), .13, .03, "painted_white", up=(0, 1, 0), chamfer=.003)
    m.beam((-.94, 2.975, L + .08), (.94, 2.975, L + .08), .17, .05, "painted_white", up=norm(np.array((0, 1.0, .12))), chamfer=.008)
    for s in (-1, 1):
        a, b = np.array((s * .98, 3.0, L + .085)), np.array((-s * .03, 3.42, L + .085))
        m.beam(a, b, .06, .075, "painted_white", up=(0, 0, 1), chamfer=.008)
        up = norm(np.array((s * (b[1] - a[1]), abs(b[0] - a[0]), 0)))
        m.beam(a + up * .06 + (0, 0, .02), b + up * .06 + (0, 0, .02), .16, .012, "tin", up=up, chamfer=.003)
        for t in (.2, .8):
            nails.append((a + (b - a) * t + (0, 0, .04), np.array((0, 0, 1.0))))
    m.beam((-.77, FLOOR - .025, L - .02), (.77, FLOOR - .025, L - .02), .3, .05, "wood", up=(0, 1, 0), chamfer=.008, warp=.004, segs=4)


def steps(m):
    """Two hewn granite steps."""
    for i in range(2):
        top = FLOOR - .14 * (i + 1) + .004
        z = L + .32 + i * .3
        m_half = (.95, top / 2 + .05, .158)
        pb.rounded_box(m, (0, top / 2 - .05, z), m_half, .035, "granite", noise=.006, scale=9, faces=(0, 1, 2, 4, 5), div=8 if i == 0 else 6,
                       yaw=m.rng.uniform(-.008, .008))


def floor_and_ceiling(m, rng):
    X, Z = W - LINING - .01, L - LINING - .01
    v = [(-X, FLOOR, -Z), (X, FLOOR, -Z), (X, FLOOR, Z), (-X, FLOOR, Z)]
    pb.add(m, "floor", v, [(0, 1, 0)] * 4, [(p[2] + .3, p[0] + .7) for p in v], [(0, 1, 2, 3)])
    # A board or two lifted at the far end.
    m.beam((-1.7, FLOOR + .012, -4.4), (-.2, FLOOR + .03, -4.62), .18, .028, "wood_dark", up=(0, 1, 0), chamfer=.004, segs=3, warp=.01)
    # Ceiling boards on three tie beams.
    for x in np.arange(-W + .17, W - .1, .29):
        m.beam((x, H - .0, -L + .1), (x, H - .0, L - .1), .285, .022, "wood_dark", up=(0, 1, 0), chamfer=.004, segs=4, warp=.004)
    for z in (-2.6, .9, 2.7):
        pb.timber(m, (-W + .1, H - .1, z), (W - .1, H - .1, z), .14, .18, "wood_dark", checks=2, caps=(False, False), seg=.6)


def pews(m, rng, nails):
    for z in np.arange(-3.2, 3.6, 1.15):
        for s in (-1, 1):
            pb.timber(m, (s * .5, FLOOR + .45, z), (s * 2.3, FLOOR + .45, z), .3, .045, "wood_dark", checks=1, seg=.9, ch=.012)
            m.plank((s * .5, FLOOR + .79, z - .15), (s * 2.3, FLOOR + .79, z - .15), .2, .028, mat="wood_dark", up=(0, .08, 1), warp=.004, segs=2)
            m.plank((s * .5, FLOOR + .905, z - .16), (s * 2.3, FLOOR + .905, z - .16), .055, .045, mat="wood", up=(0, 0, 1), warp=.003, segs=2)
            m.plank((s * .55, FLOOR + .14, z - .06), (s * 2.25, FLOOR + .14, z - .06), .07, .035, mat="wood_dark", warp=.002, segs=1)
            for x in (s * .55, s * 2.25):
                # A shaped end board carrying seat and back, rounded at its head.
                prof = [(-.2, 0), (.15, 0), (.15, .06), (.1, .12), (.12, .46), (.16, .5), (.16, .56), (.05, .58),
                        (-.08, .66), (-.1, .9), (-.14, .95), (-.19, .93), (-.19, .1)]
                hq.prism(m, [(u, v) for u, v in prof], (0, 0, 1), (0, 1, 0), (1, 0, 0), .045, "wood_dark")
                shift_last(m, "wood_dark", 2 + 13, np.array((x + .0225, FLOOR, z)))
                for y in (FLOOR + .45, FLOOR + .8):
                    nails.append((np.array((x + .024 * (1 if s * x > 0 else -1), y, z - .02 if y < 1 else z - .15)), np.array((1.0 if s * x > 0 else -1, 0, 0))))
            m.collide_box(s * 1.4, z - .03, .92, .2, FLOOR, FLOOR + .85, tag="pew")


def shift_last(m, mat, count, offset):
    """Move the last `count` parts of a material bucket (hq.prism builds about the origin)."""
    for i in range(1, count + 1):
        m.parts[mat]["v"][-i] = m.parts[mat]["v"][-i] + offset


def furnishings(m, nails):
    """A small side table (the fuse lies on it) and a plain cross on the back wall."""
    x, z, top = 1.4, -4.0, .92
    for dx in (-.23, -.08, .08, .23):
        m.beam((x + dx, top - .014, z - .2), (x + dx, top - .014, z + .2), .152, .028, "wood", up=(0, 1, 0), chamfer=.004, warp=.002)
    for dx in (-.25, .25):
        for dz in (-.16, .16):
            m.beam((x + dx, FLOOR, z + dz), (x + dx, top - .028, z + dz), .045, .045, "wood_dark", chamfer=.006)
        m.beam((x + dx, top - .09, z - .14), (x + dx, top - .09, z + .14), .02, .07, "wood_dark", chamfer=.003)
    for dz in (-.16, .16):
        m.beam((x - .23, top - .09, z + dz), (x + .23, top - .09, z + dz), .02, .07, "wood_dark", chamfer=.003)
    m.beam((x - .25, FLOOR + .15, z + .16), (x + .25, FLOOR + .15, z + .16), .03, .035, "wood_dark", chamfer=.004)
    zc = -L + LINING + .022
    pb.timber(m, (0, 1.55, zc), (0, 2.75, zc), .09, .05, "wood_dark", checks=1)
    pb.timber(m, (-.34, 2.4, zc + .03), (.34, 2.4, zc + .03), .085, .045, "wood_dark", up=(0, 1, 0), checks=1)
    nails.append((np.array((0, 2.4, zc + .056)), np.array((0, 0, 1.0))))


def roof(m, rng, nails):
    """Rafters, ridge, battens, corrugated iron in two lapped courses, the ridge cap and the bargeboards."""
    m.density = .3                       # the framing is seen only at the eaves and verges
    for z in np.arange(-L - .3, L + .4, 1.05):
        for s in (-1, 1):
            pb.timber(m, (0, H + RISE - .03, z), (s * (W + .5), H - .5 * SLOPE - .03, z), .09, .14, "wood_dark", checks=1,
                      up=(0, 1, 0), seg=1.2, caps=(False, True))
    pb.timber(m, (0, H + RISE - .04, -L - .42), (0, H + RISE - .04, L + .42), .11, .13, "wood_dark", checks=1, seg=1.5)
    m.density = .75
    down_len = math.hypot(EAVE, EAVE * SLOPE)
    along_len = 2 * L + .9
    z0 = -L - .45
    pitch = .1
    for s in (-1, 1):
        down = np.array((s * EAVE, -EAVE * SLOPE, 0)) / down_len
        nrm = norm(np.array((s * SLOPE, 1.0, 0)))
        for d in (.25, .8, 1.4, 1.95, 2.5, 3.05, 3.6, 4.15):
            p = np.array((0, ROOF_TOP, 0)) + down * d - nrm * .045
            m.density = .3
            m.beam(p + (0, 0, z0 + .02), p + (0, 0, -z0 - .02), .085, .028, "wood_dark", up=nrm, chamfer=.004, segs=4, warp=.004)
            m.density = .75
        count = int(math.ceil((along_len - pitch) / (8 * pitch)))
        for row, (d0, d1, lift) in enumerate(((0.0, 2.3, .014), (2.16, down_len, .0))):
            for i in range(count):
                zz = z0 + i * 8 * pitch
                width = min(9 * pitch, z0 + along_len - zz)
                if width < 3 * pitch:
                    continue
                if s == 1 and row == 0 and i == 5:
                    continue                                     # a sheet the wind took
                curl = .3 if (s == -1 and row == 1 and i == 9) else rng.uniform(-.004, .012)
                mat = "tin_rusty" if rng.random() < .3 else "tin"
                origin = np.array((0, ROOF_TOP, zz)) + down * (d0 + rng.uniform(-.012, .012)) + nrm * (lift + (i % 2) * .004)
                at = pb.corrugated(m, origin, (0, 0, 1), down, width, d1 - d0, pitch=pitch, depth=.022, mat=mat, curl=curl,
                                   droop=.008, rows=4 if curl > .1 else 3, under=(row == 1), lap=.016)
                for x in at.crests[1::4]:
                    for y in (.12, d1 - d0 - .16):
                        nails.append((at(x, y) + at.up * .002, at.up))
        # ridge cap: a folded strip on each slope
        m.beam(np.array((0, ROOF_TOP, z0 - .01)) + down * .09 + nrm * .045, np.array((0, ROOF_TOP, -z0 + .01)) + down * .09 + nrm * .045,
               .2, .006, "tin", up=nrm, chamfer=.002, segs=6, warp=.004)
        # bargeboards on both gables, with a narrow iron flashing over their top edge
        for zz in (z0 - .02, -z0 + .02):
            a = np.array((0, ROOF_TOP - .11, zz))
            b = np.array((s * (EAVE + .03), ROOF_TOP - .11 - (EAVE + .03) * SLOPE, zz))
            m.beam(a, b, .19, .032, "painted_white", up=(0, 0, math.copysign(1, zz)), chamfer=.006, segs=4, warp=.003)
            m.beam(a + (0, .115, 0), b + (0, .115, 0), .055, .012, "tin_rusty", up=nrm, chamfer=.003, segs=4, warp=.003)
            for t in np.linspace(.08, .92, 6):
                nails.append((a + (b - a) * t + np.array((0, 0, math.copysign(.017, zz))), np.array((0, 0, math.copysign(1.0, zz)))))
    m.tube([(0, ROOF_TOP + .075, z0 - .02), (0, ROOF_TOP + .072, 0), (0, ROOF_TOP + .078, -z0 + .02)], .038, "tin", 8)
    m.density = 1


def belfry(m, rng, nails):
    cz = L - 1.0
    bh = H + RISE - .4
    bw = .85
    base_side = roof_y(bw) - .06
    sill = H + RISE + .16
    for sx in (-1, 1):
        for sz in (-1, 1):
            pb.timber(m, (sx * bw, base_side - .14, cz + sz * bw), (sx * bw, bh + 2.02, cz + sz * bw), .14, .14, "painted_white",
                      checks=1, caps=(False, False), up=(0, 0, 1), seg=.7)
    # Clad base, following the roof on the front and back.
    faces = [(lambda s, y, d, k=k: np.array((-bw + s, y, cz + k * (bw + .02 + d))), np.array((0, 0, k * 1.0)), np.array((1.0, 0, 0))) for k in (-1, 1)]
    for at, out, along in faces:
        y = base_side
        while y < sill - .05:
            wide = min(.16, sill - y)
            # left of the ridge: from the corner to where the roof reaches this height
            left = (bw - max(0.0, (ROOF_TOP - y) / SLOPE), bw - max(0.0, (ROOF_TOP - y - wide) / SLOPE))
            if y + wide * .5 < ROOF_TOP - .03:
                for a, b in (((.02, .02), (left[0], left[1])), ((2 * bw - left[0], 2 * bw - left[1]), (2 * bw - .02, 2 * bw - .02))):
                    if b[0] - a[0] > .05:
                        pb.clapboard(m, at, a[0], b[0], y, out, along, width=wide, butt=.016, tip=.007, end0=a, end1=b)
            else:
                pb.clapboard(m, at, .02, 2 * bw - .02, y, out, along, width=wide, butt=.016, tip=.007)
            y += .12
    for k in (-1, 1):
        at = lambda s, y, d, k=k: np.array((k * (bw + .02 + d), y, cz - bw + s))
        y = base_side
        while y < sill - .05:
            pb.clapboard(m, at, .02, 2 * bw - .02, y, np.array((k * 1.0, 0, 0)), np.array((0, 0, 1.0)), width=min(.16, sill - y), butt=.016, tip=.007)
            y += .12
    # Flashing where the tower meets the iron.
    for k in (-1, 1):
        x = k * (bw + .1)
        m.beam((x, roof_y(x) + .035, cz - bw - .1), (x, roof_y(x) + .035, cz + bw + .1), .14, .008, "tin_rusty", up=norm(np.array((k * SLOPE, 1, 0))), chamfer=.002, segs=3, warp=.004)
        for z in (cz - bw - .08, cz + bw + .08):
            m.beam((0, ROOF_TOP + .04, z), (k * (bw + .14), roof_y(bw + .14) + .04, z), .14, .008, "tin_rusty", up=norm(np.array((k * SLOPE, 1, 0))), chamfer=.002, segs=3, warp=.004)
    # Ledge above the roof, then the louvred openings between the posts.
    for s in (-1, 1):
        m.beam((-bw - .1, sill, cz + s * (bw + .03)), (bw + .1, sill, cz + s * (bw + .03)), .11, .06, "painted_white", up=norm(np.array((0, 1.0, s * .3))), chamfer=.008)
        m.beam((s * (bw + .03), sill, cz - bw - .1), (s * (bw + .03), sill, cz + bw + .1), .11, .06, "painted_white", up=norm(np.array((s * .3, 1.0, 0))), chamfer=.008)
    y = sill + .16
    while y < bh + 1.92:
        broken = 0
        for s in (-1, 1):
            tilt = rng.uniform(-.018, .018) if rng.random() < .15 else 0.0
            m.plank((-bw + .06, y + .05 + tilt, cz + s * (bw - .01)), (bw - .06, y - .05 + .1 - tilt, cz + s * (bw - .01)), .22, .02, mat="painted_white", up=(0, .62, s), segs=2, warp=.004)
            m.plank((s * (bw - .01), y + .05, cz - bw + .06), (s * (bw - .01), y + .05 + tilt, cz + bw - .06), .22, .02, mat="painted_white", up=(s, .62, 0), segs=2, warp=.004)
        y += .2
    B = bw + .2
    for s in (-1, 1):
        m.beam((-B, bh + 2.0, cz + s * bw), (B, bh + 2.0, cz + s * bw), .14, .12, "painted_white", chamfer=.01)
        m.beam((s * bw, bh + 2.0, cz - B), (s * bw, bh + 2.0, cz + B), .12, .14, "painted_white", chamfer=.01)
        m.beam((-B - .04, bh + 2.075, cz + s * (bw + .09)), (B + .04, bh + 2.075, cz + s * (bw + .09)), .1, .035, "painted_white", up=(0, 1, 0), chamfer=.006)
        m.beam((s * (bw + .09), bh + 2.075, cz - B - .04), (s * (bw + .09), bh + 2.075, cz + B + .04), .1, .035, "painted_white", up=(0, 1, 0), chamfer=.006)
    # The bell on its yoke, seen through the louvres.
    pb.timber(m, (-bw, 6.86, cz), (bw, 6.86, cz), .09, .1, "wood_dark", checks=1, caps=(False, False))
    pb.lathe(m, [(.205, 0), (.195, .06), (.15, .18), (.125, .45), (.115, .72), (.09, .9), (.03, .98), (0, 1)], (0, 6.42, cz), (0, 6.76, cz), "bronze", 20)
    pb.lathe(m, [(.195, 0), (.135, .5), (.02, 1)], (0, 6.425, cz), (0, 6.64, cz), "bronze", 16)
    m.tube([(0, 6.74, cz), (0, 6.84, cz)], .02, "iron_black", 6)
    m.tube([(0, 6.78, cz), (.02, 6.42, cz)], .009, "iron_black", 6)
    # Pyramid roof: iron on boards, seams running up, rolls on the hips.
    ex, ey, apex = B, bh + 2.09, np.array((0, bh + 3.76, cz))
    corners = [np.array((-ex, ey, cz + ex)), np.array((ex, ey, cz + ex)), np.array((ex, ey, cz - ex)), np.array((-ex, ey, cz - ex))]
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        nn = norm(np.cross(b - a, apex - a))
        if nn[1] < 0:
            nn = -nn
        ab = b - a
        slant = np.linalg.norm(apex - (a + b) / 2)
        width = float(np.linalg.norm(ab))
        for mat, off, sg in (("tin", .018, 1), ("wood_dark", -.012, -1)):
            pts = [a + nn * off, b + nn * off, apex + nn * off]
            pb.add(m, mat, pts, [nn * sg] * 3, [(0, 0), (width, 0), (width / 2, slant)], [(0, 1, 2)])
        for t in (.16, .34, .66, .84):
            foot = a + ab * t
            # seams stop where the hips close in
            reach = 2 * min(t, 1 - t)
            top = foot + (apex - (a + b) / 2) * reach
            m.beam(foot + nn * .03, top + nn * .03, .014, .026, "tin", up=nn, chamfer=.003)
        m.tube([a + nn * .02, apex + np.array((0, .03, 0))], .024, "tin_rusty", 6)
        m.beam(a + (0, -.035, 0), b + (0, -.035, 0), .03, .08, "painted_white", up=(0, 1, 0), chamfer=.005)
    pb.lathe(m, [(.075, 0), (.06, .3), (.085, .55), (.04, .8), (.012, 1)], apex - (0, .08, 0), apex + (0, .14, 0), "tin", 12)
    top = bh + 3.72
    m.beam((0, top, cz), (.09, top + 1.1, cz), .055, .022, "iron_black", up=(0, 0, 1), chamfer=.006)
    m.beam((-.34, top + .68, cz), (.46, top + .78, cz), .055, .022, "iron_black", up=(0, 0, 1), chamfer=.006)
    for p in ((.095, top + 1.12, cz), (-.36, top + .677, cz), (.48, top + .783, cz)):
        pb.lathe(m, [(0, 0), (.04, .25), (.045, .5), (.04, .75), (0, 1)], np.array(p) - (0, .045, 0), np.array(p) + (0, .045, 0), "iron_black", 8)
    m.hook("bell", (0, bh + 1.1, cz))


def headstone(m, rng, x, z, tall, yaw, w, t, kind, lean, nails):
    """One slab: its outline in one of four shapes, chipped, the arris knocked off both faces, standing a little askew."""
    close = m.at((x, 0, z), yaw)

    def outline(a):
        xx = -w + 2 * w * a
        if kind == 0:     # round
            yy = tall - w + math.sqrt(max(0, w * w - xx * xx))
        elif kind == 1:   # gothic point
            yy = tall - w * 1.2 + (1 - abs(xx) / w) * w * 1.2
        elif kind == 2:   # shouldered
            yy = tall - .1 if abs(xx) > w * .6 else tall - .1 + math.sqrt(max(0, (w * .6) ** 2 - xx * xx)) * .7
        else:             # broken off at an angle
            yy = tall * (.72 + .28 * a) + .03 * math.sin(a * 23) + .012 * math.sin(a * 61)
        return xx, yy
    N = 16
    ring = [(-w, -.12), (-w, tall * .28), (-w, tall * .52)] + [outline(i / N) for i in range(N + 1)] + [(w, tall * .52), (w, tall * .28), (w, -.12)]
    # chips and weathered edges
    ring = [(px + rng.uniform(-.008, .008), py + (rng.uniform(-.012, .006) if py > .2 else 0)) for px, py in ring]
    for _ in range(3):
        k = rng.randrange(3, len(ring) - 3)
        cx, cy = 0.0, tall * .5
        px, py = ring[k]
        f = rng.uniform(.03, .07)
        ring[k] = (px + (cx - px) * f, py + (cy - py) * f * .7)
    mat = "gravestone_cast" if kind == 2 or (kind == 0 and tall < .7) else "gravestone"
    n = len(ring)
    centre = np.array((sum(p[0] for p in ring) / n, sum(p[1] for p in ring) / n))
    lx = lambda px, py: px + lean * max(0.0, py) / tall
    bev = .016
    inner = []
    for px, py in ring:
        d = centre - np.array((px, py))
        d = d / max(np.linalg.norm(d), 1e-9)
        inner.append((px + d[0] * bev, py + d[1] * bev if py > -.1 else py))
    ou, ov = rng.random() * 9, rng.random() * 9
    for s in (-1, 1):
        face = pb.Mesh()
        fp = [np.array((lx(px, py), py, s * t)) for px, py in inner]
        c3 = np.array((lx(*centre), centre[1], s * (t + .004)))
        for i in range(n):
            j = (i + 1) % n
            face.face([c3, fp[i], fp[j]], (0, 0, s * 1.0), [(ou + centre[0], ov + centre[1]), (ou + inner[i][0], ov + inner[i][1]), (ou + inner[j][0], ov + inner[j][1])])
        for i in range(n):
            j = (i + 1) % n
            op = [np.array((lx(*ring[k]), ring[k][1], s * (t - bev * .7))) for k in (i, j)]
            e = np.array((ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]))
            on = norm(np.array((e[1], -e[0], 0)))
            if (np.array(ring[i]) - centre) @ on[:2] < 0:
                on = -on
            face.face([fp[i], op[0], op[1], fp[j]], [(0, 0, s), norm(on + (0, 0, s)), norm(on + (0, 0, s)), (0, 0, s)],
                      [(ou + inner[i][0], ov + inner[i][1]), (ou + ring[i][0], ov + ring[i][1]), (ou + ring[j][0], ov + ring[j][1]), (ou + inner[j][0], ov + inner[j][1])])
        face.emit(m, mat)
    side = pb.Mesh()
    run = 0.0
    for i in range(n - 1):
        j = i + 1
        e = np.array((ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]))
        on = norm(np.array((e[1], -e[0], 0)))
        if ((np.array(ring[i]) + ring[j]) / 2 - centre) @ on[:2] < 0:
            on = -on
        q = [np.array((lx(*ring[k]), ring[k][1], zz)) for k, zz in ((i, -t + bev * .7), (j, -t + bev * .7), (j, t - bev * .7), (i, t - bev * .7))]
        ln = float(np.linalg.norm(e))
        side.face(q, on, [(ou + run, ov), (ou + run + ln, ov), (ou + run + ln, ov + 2 * t), (ou + run, ov + 2 * t)])
        run += ln
    side.emit(m, mat)
    top = tall - (w if kind == 0 else .12)
    if kind in (0, 2):
        # a cross cut in relief
        cy = top * .72
        for a_, b_ in (((0, cy - .11), (0, cy + .12)), ((-.065, cy + .045), (.065, cy + .045))):
            m.beam((lx(*a_), a_[1], t + .004), (lx(*b_), b_[1], t + .004), .026, .014, mat, up=(0, 0, 1), chamfer=.006)
    elif kind == 1:
        # a raised border panel
        for a_, b_ in (((-w * .6, top * .3), (w * .6, top * .3)), ((-w * .6, top * .3), (-w * .6, top * .78)), ((w * .6, top * .3), (w * .6, top * .78)),
                       ((-w * .6, top * .78), (0, top * .93)), ((w * .6, top * .78), (0, top * .93))):
            m.beam((lx(*a_), a_[1], t + .002), (lx(*b_), b_[1], t + .002), .022, .012, mat, up=(0, 0, 1), chamfer=.004)
    if kind != 3 and rng.random() < .6:
        pb.rounded_box(m, (lean * .02, .025, 0), (w + .06, .07, t + .07), .02, mat, noise=.008, faces=(0, 1, 2, 4, 5), div=2)
    m.collide_post(0, 0, 0, 0, w, 0, tall, "headstone")
    close()


def cross(m, x, z, yaw, lean, nails):
    close = m.at((x, 0, z), yaw)
    pb.timber(m, (0, -.1, 0), (lean, 1.0, 0), .085, .065, "wood_grey", up=(0, 0, 1), checks=2, ch=.01, seg=.4)
    pb.timber(m, (-.26 + lean * .7, .68, .042), (.26 + lean * .7, .7, .042), .08, .048, "wood_grey", up=(0, 1, 0), checks=1, ch=.008)
    for p in ((lean * .68, .69, .072), (lean * .68 + .02, .665, .072)):
        nails.append((m._p(p), m._d((0, 0, 1.0))))              # the list is emitted outside this frame
    m.collide_post(0, 0, 0, 0, .07, 0, 1.0, "grave marker")
    close()


def fence_and_graves(m, rng, nails):
    for g in GRAVES:
        if g[0] == "stone":
            headstone(m, rng, *g[1:], nails=nails)
        else:
            cross(m, *g[1:], nails=nails)
    fx0, fx1, fz0, fz1 = -12.4, -5.2, -6.4, 6.4

    def fence(a, b):
        a, b = np.asarray(a, float), np.asarray(b, float)
        L_ = float(np.linalg.norm(b - a))
        d = (b - a) / L_
        side = norm(np.cross(d, (0, 1.0, 0)))
        for y in (.18, .92):
            m.beam(a + (0, y, 0) - d * .02, b + (0, y, 0) + d * .02, .014, .034, "rust_iron", up=(0, 1, 0), chamfer=.003, segs=max(1, int(L_ / 1.2)), warp=.01)
        for i, t_ in enumerate(np.arange(.07, L_, .14)):
            p = a + d * t_ + side * .012
            lean = rng.uniform(-.014, .014)
            top = p + np.array((0, 1.06 + rng.uniform(-.012, .012), 0)) + d * lean
            m.tube([p + (0, .04, 0), top], .0078, "rust_iron", 4)
            pb.lathe(m, [(.0078, 0), (.019, .3), (0, 1)], top - (0, .004, 0), top + (0, .08, 0), "rust_iron", 4)
        m.collide_post(a[0], a[2], b[0], b[2], .04, 0, 1.1, "iron fence")
    fence((fx0, 0, fz0), (fx0, 0, -.8))
    fence((fx0, 0, .8), (fx0, 0, fz1))
    fence((fx0, 0, fz1), (fx1, 0, fz1))
    # A gate left open, and posts that give the iron something to hang from.
    fence((fx0, 0, .8), (fx0 - 1.25, 0, 1.75))
    for z_ in (fz0, -.8, .8, fz1):
        pb.rounded_box(m, (fx0, .59, z_), (.065, .66, .065), .018, "gravestone", noise=.004, faces=(0, 1, 4, 5), div=3)
        pb.rounded_box(m, (fx0, 1.27, z_), (.085, .045, .085), .022, "gravestone", noise=.004, div=2)
    fence((fx1, 0, fz0), (fx0, 0, fz0))


def chapel():
    m = Model("chapel", tex=1024, seed=121, tiled=True)
    m.indoor = .34                       # six open windows and a door that stands open: a dim room, not a closed one
    m.crevice_dirt = 0                   # shade stays in the occlusion channel (see tiled.mask_material)
    rng = m.rng
    nails = []
    footing(m)
    clapboard_walls(m, nails, missing=[("back", 2, 0), ("right", 1, 1), ("left", 3, 0)])
    corner_and_trim(m)
    for z in WINDOWS_Z:
        for side in (1, -1):
            window(m, W, side, z, rng, nails)
    m.density = .55                      # indoors: dim, and the macro's detail matters less than on the weathered face
    lining(m, rng)
    m.density = 1
    door_surround(m, nails)
    # Two leaves, each its own hinged model: one stands wide, the other has swung most of the way shut.
    m.door("door_chapel", (-.74, FLOOR + .02, L + .05), 0.0, -1.7, width=.73, height=2.34, thickness=.035, start=.8)
    m.door("door_chapel_r", (.74, FLOOR + .02, L + .05), math.pi, 1.7, width=.73, height=2.34, thickness=.035, start=.3)
    steps(m)
    for i in range(2):
        m.collide_box(0, L + .32 + i * .3, .95, .15, 0, FLOOR - .14 * (i + 1), tag="step")
    m.density = .5
    floor_and_ceiling(m, rng)
    m.density = 1
    m.collide_box(0, 0, W, L, 0, FLOOR, tag="chapel floor")
    m.collide_box(1.4, -4.0, .29, .23, FLOOR, FLOOR + .55, tag="table")
    pews(m, rng, nails)
    roof(m, rng, nails)
    belfry(m, rng, nails)
    # Walls as colliders, with the doorway open.
    t = .12
    m.collide_box(0, -L, W, t, 0, H + 1, tag="chapel wall")
    m.collide_box(-W, 0, t, L, 0, H + 1, tag="chapel wall")
    m.collide_box(W, 0, t, L, 0, H + 1, tag="chapel wall")
    m.collide_box(-(W + .8) / 2, L, (W - .8) / 2, t, 0, H + 1, tag="chapel wall")
    m.collide_box((W + .8) / 2, L, (W - .8) / 2, t, 0, H + 1, tag="chapel wall")
    fence_and_graves(m, rng, nails)
    furnishings(m, nails)
    pb.heads(m, nails, r=.0055, mat="rust_iron")
    m.hook("fuse", (1.4, FLOOR + .5, -4.0))
    m.radius = 14
    return m


def door_chapel():
    """One leaf of the chapel door: four boards, three ledges and braces, long spade-ended strap hinges on pintles and an
    iron ring. Hinge edge on the origin, leaf along +x, outside +z."""
    m = Model("door_chapel", tex=256, seed=75, tiled=True)
    m.crevice_dirt = 0                   # shade stays in the occlusion channel (see tiled.mask_material)
    rng = m.rng
    W_, H_, T_ = .73, 2.34, .035
    n = 4
    bw = W_ / n
    nails = []
    for i in range(n):
        x = (i + .5) * bw
        pb.timber(m, (x, rng.uniform(.002, .012), 0), (x, H_ - rng.uniform(0, .012), 0), bw - .0045, T_, "wood_dark", up=(0, 0, 1),
                  ch=.006, checks=1, wobble=.0012, seg=.6)
    zi = -T_ / 2 - .014
    for y in (.32, 1.2, 2.05):
        pb.timber(m, (.02, y, zi), (W_ - .02, y, zi), .12, .028, "wood_dark", up=(0, 0, 1), ch=.007, checks=1, wobble=.001)
        for i in range(n):
            for dy in (-.035, .035):
                nails.append((np.array(((i + .5) * bw + rng.uniform(-.015, .015), y + dy, T_ / 2 + .0005)), np.array((0, 0, 1.0))))
                nails.append((np.array(((i + .5) * bw, y + dy, zi - .0143)), np.array((0, 0, -1.0))))
    for y0, y1 in ((.4, 1.12), (1.28, 1.97)):
        pb.timber(m, (.06, y0, zi), (W_ - .06, y1, zi), .09, .026, "wood_dark", up=(0, 0, 1), ch=.006, checks=1, wobble=.001)
    zo = T_ / 2 + .004
    for y in (.32, 2.05):
        strap = [(-.01, -.028), (.42, -.018), (.48, -.04), (.54, -.028), (.62, 0), (.54, .028), (.48, .04), (.42, .018), (-.01, .028)]
        hq.prism(m, [(x, v + y) for x, v in strap], (1, 0, 0), (0, 1, 0), (0, 0, 1), .007, "iron_black")
        shift_last(m, "iron_black", 2 + len(strap), np.array((0, 0, T_ / 2 + .007)))
        # the pintle: knuckle and pin, proud at the hinge edge
        pb.lathe(m, [(.0, 0), (.019, .02), (.019, .98), (0, 1)], (.0, y - .065, zo + .016), (.0, y + .065, zo + .016), "iron_black", 10)
        pb.lathe(m, [(.008, 0), (.008, .7), (.012, .85), (0, 1)], (.0, y + .065, zo + .016), (.0, y + .095, zo + .016), "iron_black", 8)
        pb.bolts(m, [(np.array((x, y, T_ / 2 + .007)), np.array((0, 0, 1.0))) for x in (.08, .26, .44)], r=.01, mat="iron_black")
    # A ring handle on a round plate on both faces, and a keyhole escutcheon below it.
    for z, s_ in ((zo, 1), (zi - .014, -1)):
        hx = W_ - .1
        pb.lathe(m, [(0, 0), (.042, 0), (.038, .5), (.02, 1), (0, 1)], (hx, 1.1, z - s_ * .001), (hx, 1.1, z + s_ * .012), "iron_black", 16)
        m.tube([(hx + math.cos(t) * .045, 1.055 + math.sin(t) * .045, z + s_ * (.022 - .006 * math.sin(t))) for t in np.linspace(0, math.tau, 17)], .007, "iron_black", 8)
        m.tube([(hx, 1.1, z), (hx, 1.102, z + s_ * .026)], .009, "iron_black", 8)
        m.beam((hx, .94, z + s_ * .002), (hx, 1.0, z + s_ * .002), .03, .004, "iron_black", up=(0, 0, s_), chamfer=.001)
        m.beam((hx, .955, z + s_ * .005), (hx, .975, z + s_ * .005), .006, .002, "iron_black", up=(0, 0, s_), chamfer=.0005)
    pb.heads(m, nails, r=.0065, mat="iron_black")
    m.radius = 1.3
    return m


SHOTS = [((9, 1.7, 15), (0, 3.2, 0), 34), ((-15, 1.7, 7), (-6, 1.0, 0), 34)]
ASSETS = {"chapel": (chapel, SHOTS)}
ASSETS["door_chapel"] = (door_chapel, None)


def door_chapel_r():
    from models_poi2 import mirror_z
    return mirror_z(door_chapel(), "door_chapel_r")


ASSETS["door_chapel_r"] = (door_chapel_r, None)
