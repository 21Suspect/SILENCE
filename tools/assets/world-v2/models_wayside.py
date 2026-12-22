"""Sites along the trails (docs/next-level.md section 5): each makes a stretch of path somewhere, is recognised from a distance, and tells what
people did there. All stand on a levelled patch, with +z towards the path.
"""
import math

import numpy as np

import parts_hq as hq
from kit import Model
from parts_wild import Noise, fade, limb, root_mat, skin, stone

UP = lambda g: np.broadcast_to(np.array((0, 1.0, 0)), g.shape)


def _fire_ring(m, x, z, r=.46, seed=1):
    """Stones in a ring, soot on their inner faces' side, charred ends and a bed of ash."""
    rng, N = m.rng, Noise(seed)
    k = 9
    for i in range(k):
        a = i / k * 2 * math.pi + rng.uniform(-.08, .08)
        w = rng.uniform(.2, .29)
        stone(m, (x + math.cos(a) * r, w * .2, z + math.sin(a) * r), (w, w * .72, w * .8), "rock", yaw=-a + rng.uniform(-.4, .4), square=.42, rough=.14, n=6)
    rr, th = np.meshgrid(np.linspace(0, 1, 6), np.linspace(0, 2 * math.pi, 25), indexing="ij")
    ash = np.stack((x + rr * np.cos(th) * r, .05 * (1 - rr ** 2) + .012 * N(rr * np.cos(th) * 6, rr * np.sin(th) * 6, 1.0), z + rr * np.sin(th) * r), -1)
    skin(m, "ash", ash, out=UP, uv=np.stack((ash[..., 0], ash[..., 2]), -1))
    for a, l in ((.4, .42), (2.3, .36), (4.2, .4), (5.3, .3)):
        d = np.array((math.cos(a), 0, math.sin(a)))
        c = np.array((x, .055, z))
        hq.round_log(m, c + d * .04, c + d * l + (0, .05, 0), .036, "char", cap="char", sides=9, seg=.12, taper=.3)


def _log_seat(m, a, b, r=.17):
    hq.round_log(m, a, b, r, "bark", sides=18)


def stones():
    """A ring of raised stones older than anything else on the island: nine standing, two down, one leaning, a flat one in the middle."""
    m = Model("site_stones", tex=512, seed=401, tiled=True)
    rng = m.rng
    RX, RZ, K = 4.6, 3.7, 11
    for i in range(K):
        a = (i + .5) / K * 2 * math.pi
        x, z = math.cos(a) * RX + rng.uniform(-.25, .25), math.sin(a) * RZ + rng.uniform(-.2, .2)
        h = rng.uniform(1.25, 2.0) + (.75 if i in (2, 3) else 0)
        w, t = rng.uniform(.62, 1.0), rng.uniform(.34, .5)
        yaw = -a + math.pi / 2 + rng.uniform(-.2, .2)
        N = Noise(500 + i)
        if i in (6, 9):
            # Fallen outwards, half taken by the ground.
            d = np.array((math.cos(a), 0, math.sin(a)))
            c = np.array((x, .1, z)) + d * .5
            stone(m, c, (w, t, h * .95), "monolith", yaw=math.pi / 2 - a, tilt=(rng.uniform(-.05, .05), rng.uniform(-.1, .1)), square=.62, rough=.12, n=14, noise=N)
            m.collide_box(c[0], c[2], w / 2, h * .46, 0, .34, yaw=math.pi / 2 - a)
            continue
        lean = (rng.uniform(-.07, .07), rng.uniform(-.06, .06)) if i != 4 else (.27, .1)
        stone(m, (x, h / 2 - .22, z), (w, h + .3, t), "monolith", yaw=yaw, tilt=lean, square=.66, rough=.13, n=15, noise=N)
        m.collide_box(x, z, w / 2 * .9, t / 2, 0, h, yaw=yaw)
        # Packing stones at the foot.
        for _ in range(3):
            q, s_ = rng.uniform(0, 6.28), rng.uniform(.14, .26)
            stone(m, (x + math.cos(q) * w * .55, s_ * .15, z + math.sin(q) * t * .95), (s_, s_ * .6, s_ * .8), "rock", yaw=q, square=.4, rough=.15, n=5)
    stone(m, (0, .12, 0), (1.9, .36, 1.25), "monolith", yaw=.35, square=.72, rough=.08, n=15)
    m.collide_box(0, 0, .9, .58, 0, .3, yaw=.35)
    # What someone still leaves on it.
    for x, z, r, h in ((.32, .1, .032, .09), (.42, -.05, .028, .06), (-.35, .14, .03, .075)):
        m.lathe([(0, 0), (r, 0), (r * 1.02, .1), (r * .96, .9), (r * .7, 1), (0, .93)], (x, .285, z), (x, .285 + h, z), "candle", 14)
    limb(m, [(-.1, .29, -.2), (.1, .3, -.1), (.28, .29, -.16)], .014, .006, "bark", sides=7, tip=False, step=.05)
    m.radius = 6
    return m


def leanto():
    """A walkers' shelter: three walls of notched logs under one long slope of boards and turf, a sleeping platform, a fire in front."""
    m = Model("site_leanto", tex=512, seed=402, tiled=True)
    rng = m.rng
    W, D, HF, HB, R = 1.85, 1.25, 1.95, .98, .095
    # Walls: logs laid butt to tip, the side logs notched over the back ones.
    course = 2 * R * .93
    rows = int((HB + .02) / course)
    for i in range(rows + 1):
        y = .1 + i * course
        hq.round_log(m, (-W - .28, y, -D), (W + .28, y, -D), R * rng.uniform(.95, 1.05), "logwood", sides=16, taper=.08 * (-1) ** i)
    y, i = .1 + course / 2, 0
    slope = (HF - HB) / (2 * D)
    while y < HF - .06:
        z_end = D + .02
        z_start = -D - .28 if y < HB + .06 else -D + (y - HB) / slope + .06
        if z_end - z_start > .25:
            for sx in (-1, 1):
                hq.round_log(m, (sx * W, y, z_start), (sx * W, y, z_end), R * rng.uniform(.95, 1.05), "logwood", sides=16, taper=.08 * (-1) ** i)
        y += course
        i += 1
    for sx in (-1, 1):
        hq.round_log(m, (sx * W, -.05, D + .1), (sx * W, HF + .08, D + .1), .085, "logwood", sides=16)
        # Rafters over the walls.
    pitch = math.atan(slope)
    down = np.array((0, -math.sin(pitch), -math.cos(pitch)))
    normal = np.array((0, math.cos(pitch), -math.sin(pitch)))
    hq.round_log(m, (-W - .4, HF + .13, D + .1), (W + .4, HF + .13, D + .1), .09, "logwood", sides=16)
    top = np.array((0, HF + .235, D + .45))
    LEN = 3.35
    for x in np.linspace(-W + .05, W - .05, 5):
        a = top + (x, -.045, 0)
        hq.round_log(m, a, a + down * LEN, .05, "logwood", sides=12)
    # Roof boards across, birch-bark, then turf held by a pole at the eave.
    n = 17
    for i in range(n):
        c = top + down * (LEN * (i + .5) / n) + normal * .018
        m.plank(c - (W + .34, 0, 0), c + (W + .34, 0, 0), LEN / n - .006, .024, "wood", tuple(normal), .006, 3)
    N = Noise(402)
    s, t = np.meshgrid(np.linspace(-1, 1, 31), np.linspace(0, 1, 26))
    thick = (.085 + .035 * N(s * 5, t * 5, 1.0) + .02 * N(s * 14, t * 13, 2.0)) * fade(1 - np.abs(s), 0, .06) * fade(t, 0, .05) * fade(1 - t, 0, .06) + .031
    g = top + s[..., None] * np.array((W + .31, 0, 0)) + (t * LEN * .985 + .02)[..., None] * down + thick[..., None] * normal
    skin(m, "turf", g, out=UP)
    hq.round_log(m, top + down * (LEN - .06) + normal * .09 - (W + .4, 0, 0), top + down * (LEN - .06) + normal * .09 + (W + .4, 0, 0), .05, "bark", sides=12)
    # Platform and what was left on it.
    for z in (-D + .25, D - .35):
        hq.round_log(m, (-W + .09, .17, z), (W - .09, .17, z), .085, "logwood", sides=12)
    n = 12
    for i in range(n):
        x = -W + .13 + (i + .5) * (2 * W - .26) / n
        m.plank((x, .268, -D + .1), (x, .268, D - .12), (2 * W - .26) / n - .006, .028, "wood", (0, 1, 0), .004, 2)
    s, t = np.meshgrid(np.linspace(0, 1, 17), np.linspace(0, 1, 33))
    bag = np.stack((-1.35 + s * .66, .286 + .10 * np.sin(np.clip(s, 0, 1) * math.pi) ** .6 * (.75 + .35 * N(s * 3, t * 7, 3.0)) * fade(t, 0, .1) * fade(1 - t, 0, .08), -D + .22 + t * 1.75), -1)
    skin(m, "bedroll", bag, out=UP, turn=True)
    # Notches cut into the wall log: somebody counted days.
    for i in range(11):
        m.box((W - R + .004, .945 + .006 * (i % 2), -.55 + i * .05), (.03, .06, .009), "void", chamfer=.002)
    _fire_ring(m, 0, D + 1.75, .47, 7)
    _log_seat(m, (-1.55, .15, D + 1.25), (-1.35, .15, D + 2.7))
    _log_seat(m, (1.45, .14, D + 1.1), (1.62, .14, D + 2.45), .155)
    # A split pile kept dry at the side.
    for r_ in range(3):
        for i in range(5 - r_):
            z = -D + .35 + i * .19 + r_ * .095
            hq.round_log(m, (W + .22, .078 + r_ * .132, z), (W + .66, .078 + r_ * .132, z + rng.uniform(-.02, .02)), .082, "bark", sides=11, seg=.2)
    m.collide_box(0, -D, W + .28, .12, 0, 1.3)
    for sx in (-1, 1):
        m.collide_box(sx * W, 0, .12, D + .15, 0, 2.0)
    m.collide_box(0, -.05, W - .1, D - .1, 0, .28)
    m.collide_box(W + .44, -D + .75, .26, .55, 0, .5)
    m.collide_post(-1.55, D + 1.25, -1.35, D + 2.7, .17, 0, .32)
    m.collide_post(1.45, D + 1.1, 1.62, D + 2.45, .155, 0, .3)
    m.radius = 4.4
    return m


def hives():
    """A row of box hives on rails, painted by different hands in different years. One has been pushed over and opened."""
    m = Model("site_hives", tex=512, seed=403, tiled=True)
    rng = m.rng
    paints = ("hive_white", "hive_blue", "hive_ochre", "hive_white", "hive_green", "hive_blue")

    def box_hive(origin, yaw, paint, supers, lid=True):
        close = m.at(origin, yaw)
        w, d, y = .46, .52, 0
        m.box((0, y + .014, .03), (w + .02, .028, d + .1), "wood", chamfer=.004)
        y += .03
        for k in range(supers):
            h = .245 if k == 0 else .17
            for sx in (-1, 1):
                m.box((sx * (w / 2 - .011), y + h / 2, 0), (.022, h - .003, d), paint, chamfer=.003)
                m.box((sx * (w / 2 + .012), y + h * .72, 0), (.026, .032, .3), paint, chamfer=.004)
            for sz in (-1, 1):
                lift = .012 if (k == 0 and sz > 0) else 0
                m.box((0, y + h / 2 + lift, sz * (d / 2 - .011)), (w - .044, h - .003 - 2 * lift, .022), paint, chamfer=.003)
            for i in range(7):
                m.box(((i - 3) * .052, y + h - .02, 0), (.026, .02, d - .05), "wood", chamfer=.002)
            y += h
        if lid:
            m.box((0, y + .014, 0), (w + .04, .028, d + .05), paint, chamfer=.004)
            m.box((0, y + .033, 0), (w + .06, .007, d + .07), "tin", chamfer=.002)
            for sx in (-1, 1):
                m.box((sx * (w / 2 + .028), y + .012, 0), (.004, .04, d + .07), "tin", chamfer=.001)
            stone(m, (rng.uniform(-.08, .08), y + .075, rng.uniform(-.08, .08)), (.2, .1, .16), "rock", yaw=rng.uniform(0, 6), square=.5, rough=.12, n=6)
        close()

    RAIL = .36
    for z in (-.18, .2):
        m.beam((-2.7, RAIL - .045, z), (1.95, RAIL - .045, z), .07, .09, "wood_dark", segs=4, warp=.008)
    for x in (-2.5, -.95, .55, 1.8):
        for z in (-.18, .2):
            m.beam((x, -.05, z), (x, RAIL - .088, z), .085, .085, "wood_dark")
        m.beam((x + .06, .12, -.27), (x + .06, .12, .29), .08, .03, "wood_dark", up=(1, 0, 0))
    for i, (x, sup) in enumerate(((-2.3, 3), (-1.5, 2), (-.72, 4), (.02, 2), (1.4, 3))):
        box_hive((x, RAIL, .01), rng.uniform(-.04, .04), paints[i], sup)
    # The one pushed over: its boxes slid apart, frames dragged out over the grass.
    def slid(c, yaw, roll):
        w, d, h = .46, .52, .17
        ca, sa = math.cos(yaw), math.sin(yaw)
        ax, az, ay = np.array((ca, 0, -sa)), np.array((sa, 0, ca)), np.array((0, 1.0, 0))
        cr, sr = math.cos(roll), math.sin(roll)
        ax, ay = ax * cr + ay * sr, ay * cr - ax * sr
        c = np.asarray(c, float)
        for s_ in (-1, 1):
            p = c + ax * s_ * (w / 2 - .011)
            m.beam(p - az * d / 2, p + az * d / 2, .022, h, "hive_white", up=tuple(ay), chamfer=.003)
            q = c + az * s_ * (d / 2 - .011)
            m.beam(q - ax * (w / 2 - .022), q + ax * (w / 2 - .022), .022, h, "hive_white", up=tuple(ay), chamfer=.003)
    slid((.62, .235, .86), .5, 1.45)
    slid((.98, .085, 1.18), 1.1, .0)
    for i, (x, z, a) in enumerate(((.25, 1.35, .3), (.55, 1.62, 1.2), (-.1, 1.12, 2.2), (1.3, 1.62, .8))):
        d = np.array((math.cos(a), 0, math.sin(a)))
        e = np.array((-d[2], 0, d[0]))
        c = np.array((x, .014, z))
        for s_ in (-1, 1):
            m.beam(c + e * s_ * .1 - d * .2, c + e * s_ * .1 + d * .2, .022, .022, "wood", chamfer=.002)
            m.beam(c + d * s_ * .19 - e * .1, c + d * s_ * .19 + e * .1, .022, .022, "wood", chamfer=.002)
        m.box(c, (.36, .012, .18), "comb", yaw=-a, chamfer=.004)
    m.box((1.75, .012, .95), (.5, .024, .56), "hive_white", yaw=.5, chamfer=.004)
    # Smoker by the post, still stood upright.
    m.lathe([(0, 0), (.05, 0), (.052, .03), (.052, .7), (.046, .76), (.018, 1), (.012, 1), (0, .9)], (-2.85, 0, .42), (-2.85, .24, .42), "tin", 16)
    m.box((-2.918, .11, .42), (.05, .16, .11), "wood_dark", chamfer=.006)
    m.collide_box(-.38, .01, 2.35, .32, 0, 1.25)
    m.collide_box(.75, 1.0, .5, .4, 0, .38)
    m.radius = 3.6
    return m


def windfall():
    """Two old spruces a storm laid across each other, their root plates torn up on edge, dead limbs like ribs."""
    m = Model("site_windfall", tex=512, seed=404, tiled=True)
    rng = m.rng
    N = Noise(404)

    def tree(base, tip, r0, r1, seed, limbs):
        base, tip = np.asarray(base, float), np.asarray(tip, float)
        axis = tip - base
        L = np.linalg.norm(axis)
        axis /= L
        mid = base + axis * L * .5 + (0, rng.uniform(-.05, .05), 0)
        limb(m, [base, base + axis * L * .22, mid, base + axis * L * .8, tip], r0, r1, "sprucebark", sides=22, rough=.06, cap="wood", step=.28)
        side = np.cross(axis, (0, 1, 0))
        side /= np.linalg.norm(side)
        up = np.cross(side, axis)
        root_mat(m, base + axis * .05, axis, 1.28, .3, N, seed, roots=36)
        # Dead limbs in whorls, broken at uneven lengths; those beneath are crushed.
        for t in np.linspace(.2, .95, limbs):
            c = base + axis * L * t
            for k in range(5):
                a = rng.uniform(-.5, math.pi + .5)
                d = side * math.cos(a) + up * math.sin(a) + axis * .35
                l = rng.uniform(.25, 1.9) ** 1.2 * (1.2 - t * .6)
                e = c + d * l + (0, -.12 * l, 0)
                # On the ground's far side, or a stub shorter than the trunk is thick (it would lie unseen inside it).
                if e[1] < .02 or l < (r0 + (r1 - r0) * t) * 1.15:
                    continue
                limb(m, [c + d * r1, c + d * l * .5, e], .034 * (1.2 - t * .5), .009, "bark", sides=6, rough=.1, tip=False, step=.25)
        m.collide_post(base[0], base[2], tip[0], tip[2], r0 * .9, max(0, min(base[1], tip[1]) - r0), max(base[1], tip[1]) + r0)
        m.collide_box(base[0], base[2], 1.15, .3, 0, 2.0, yaw=math.atan2(-side[2], side[0]))
    tree((-4.0, .98, -.7), (4.6, .3, 1.0), .33, .13, 1.0, 15)
    tree((2.3, 1.02, -3.4), (-1.5, 1.32, 4.4), .29, .12, 9.0, 13)
    m.radius = 6.2
    return m


def sawyard():
    """A one-man sawmill in the trees: log on the carriage, the blade guard, boards stacked on stickers, slabs and dust."""
    m = Model("site_sawyard", tex=512, seed=405, tiled=True)
    rng = m.rng
    N = Noise(405)
    # Track on sleepers, and the log dogged down on it.
    for x in np.arange(-2.6, 2.7, .75):
        m.beam((x, .055, -.55), (x, .055, .55), .16, .11, "wood_dark", up=(0, 1, 0), chamfer=.012)
    for z in (-.38, .38):
        m.beam((-2.8, .15, z), (2.8, .15, z), .055, .08, "steel_bare", chamfer=.006)
    for x in (-1.6, -.4, .8, 1.9):
        m.beam((x, .225, -.45), (x, .225, .45), .09, .07, "steel", chamfer=.005)
        m.box((x, .33, -.33), (.05, .2, .03), "steel_bare", chamfer=.004)
    hq.round_log(m, (-2.3, .46, .02), (2.2, .46, .0), .21, "bark", sides=26)
    # Saw head: two band wheels in a painted housing on four posts, with a motor and a lever.
    X = .3
    for z in (-.62, .62):
        for dx in (-.24, .24):
            m.beam((X + dx, .16, z), (X + dx, 1.5, z), .06, .06, "steel", chamfer=.004)
        m.beam((X - .34, .20, z), (X + .34, .20, z), .08, .06, "steel", chamfer=.004)
        m.cyl((X - .05, .98, z * .98), (X + .05, .98, z * .98), .29, "machine", 32)
        m.box((X, 1.0, z * .98), (.16, .66, .64), "machine", chamfer=.03)
        m.cyl((X - .1, .98, z * .98), (X + .1, .98, z * .98), .05, "steel_bare", 16)
    m.box((X, 1.36, 0), (.2, .1, 1.5), "machine", chamfer=.014)
    m.box((X, .705, 0), (.032, .0016, .86), "steel_bare", chamfer=.0004)
    m.box((X + .02, 1.55, .3), (.34, .28, .42), "machine", chamfer=.03)
    m.cyl((X + .02, 1.55, .5), (X + .02, 1.55, .58), .1, "steel", 18)
    for i in range(6):
        m.box((X + .02, 1.45 + i * .036, .3), (.36, .008, .4), "steel", chamfer=.002)
    m.tube([(X - .24, 1.42, .62), (X - .24, 1.62, .66), (X - .32, 1.72, .68)], .012, "steel_bare", 8)
    m.tube([(X + .15, 1.65, .12), (X + .15, 1.8, .06), (X + .15, 1.84, -.1)], .022, "steel", 10)
    # Stack of boards on bearers with stickers between, its top held down by offcuts.
    for x in (-2.0, -.7, .6):
        m.beam((x, .06, -2.75), (x, .06, -1.75), .12, .12, "wood_dark")
    for r_ in range(6):
        y = .133 + r_ * .056
        for i in range(5):
            z = -2.62 + i * .19 + rng.uniform(-.012, .012)
            e = rng.uniform(-.09, .09)
            m.plank((-2.35 + e, y, z), (.95 + e, y, z), .17, .026, "wood_fresh" if r_ > 3 else "wood", (0, 1, 0), .006, 3)
        if r_ < 5:
            for x in (-2.0, -.7, .6):
                m.beam((x, y + .028, -2.72), (x, y + .028, -1.76), .03, .03, "wood_dark", chamfer=.002)
    # Slab heap and a cone of sawdust under the outfeed.
    for i in range(13):
        a = rng.uniform(-.16, .16)
        z, y = 1.75 + (i % 5) * .16 + rng.uniform(-.03, .03), .045 + (i // 5) * .085
        hq.round_log(m, (-2.3 + rng.uniform(-.2, .2), y, z), (.2 + rng.uniform(-.3, .3), y + rng.uniform(0, .03), z + a), .055, "bark", sides=9)
    s, t = np.meshgrid(np.linspace(0, 1, 13), np.linspace(0, 2 * math.pi, 37), indexing="ij")
    rr = s * 1.05 * (1 + .2 * N(np.cos(t) * 1.6, np.sin(t) * 1.6, 5.0) + .09 * N(np.cos(t) * 5, np.sin(t) * 5, 6.0))
    cone = np.stack((1.1 + rr * np.cos(t) * 1.15, .40 * (1 - s) ** 1.25 + .02 * N(rr * np.cos(t) * 5, rr * np.sin(t) * 5, 2.0) * (1 - s) - .05 * s ** 3, 1.45 + rr * np.sin(t)), -1)
    skin(m, "sawdust", cone, out=UP, uv=np.stack((cone[..., 0], cone[..., 2]), -1))
    m.collide_box(0, 0, 2.7, .5, 0, .7)
    m.collide_box(X, 0, .3, .95, 0, 1.75)
    m.collide_box(-.7, -2.25, 1.75, .52, 0, .5)
    m.collide_box(-1.05, 2.05, 1.4, .42, 0, .3)
    m.radius = 4.2
    return m


def racks():
    """Drying racks by the shore: crossed poles, long rails, a net left hanging with its cork floats, a fish box."""
    m = Model("site_racks", tex=512, seed=406, tiled=True)
    rng = m.rng
    H, XS = 1.86, (-3.1, -1.05, 1.0, 3.05)
    for x in XS:
        for sz in (-1, 1):
            hq.round_log(m, (x + sz * .03, -.05, sz * .85), (x - sz * .03, H + .28, -sz * .13), .045, "logwood", sides=12, sweep=.02)
        hq.round_log(m, (x + .07, .82, -.56), (x + .07, .82, .56), .032, "logwood", sides=10)
        m.lash((x, H + .02, 0), (0, 0, 1), .055, 5, .014, "rope")
    for y, z, r in ((H + .11, 0, .042), (.875, .5, .033), (.875, -.5, .033)):
        hq.round_log(m, (-3.75, y, z), (3.7, y + .02, z), r, "logwood", sides=12, sweep=.05, taper=.5)
    # The net: hanging swags of cord, thinned to what a hand can see, floats along the head rope.
    y0 = H + .15
    drop = lambda x: 1.12 + .22 * math.sin(x * 1.9 + .6) + .1 * math.sin(x * 5.1)
    xs = np.linspace(-2.7, 1.5, 36)
    zf = lambda x, t: .055 + .11 * math.sin(x * 3.3) * t + .05 * t
    for i, x in enumerate(xs):
        for lean in (-1, 1):
            pts = []
            for t in np.linspace(0, 1, 7):
                xx = x + lean * t * .52 + .02 * math.sin(t * 9 + i)
                pts.append((xx, y0 - drop(xx) * t, zf(xx, t)))
            m.tube(pts, .0032, "rope", 3)
    m.tube([(x, y0 - drop(x), zf(x, 1)) for x in np.linspace(-3.1, 1.95, 40)], .006, "rope", 5)
    for x in np.linspace(-2.6, 1.4, 11):
        yb = y0 - drop(x)
        m.lathe([(0, 0), (.028, 0), (.036, .15), (.036, .85), (.028, 1), (0, 1)], (x - .045, yb, zf(x, 1)), (x + .045, yb, zf(x, 1)), "cork", 12)
    # A fish box and a coil under the rail.
    c = m.at((2.2, 0, .1), .3)
    for sz in (-1, 1):
        for k in range(2):
            m.plank((-.36, .07 + k * .115, sz * .2), (.36, .07 + k * .115, sz * .2), .105, .016, "wood", (0, 0, sz), .002, 1)
    for sx in (-1, 1):
        m.plank((sx * .35, .125, -.19), (sx * .35, .125, .19), .2, .02, "wood", (sx, 0, 0), .001, 1)
    for i in range(4):
        m.plank((-.35, .02, -.15 + i * .1), (.35, .02, -.15 + i * .1), .092, .016, "wood", (0, 1, 0), .001, 1)
    c()
    m.tube([(-1.9 + math.cos(a) * (.2 + .01 * math.sin(a * 3)), .016 + a * .0035, .35 + math.sin(a) * .19) for a in np.linspace(0, 6.28 * 4, 90)], .012, "rope", 6)
    for x in XS:
        m.collide_box(x, 0, .1, .75, 0, 1.0)
    m.collide_box(0, 0, 3.6, .06, 1.75, 2.1)
    m.collide_box(2.2, .1, .4, .24, 0, .25)
    m.radius = 4.4
    return m


def bunker():
    """A coast-watch bunker from the war, sunk to its slit in a turf bank: cast concrete, a rusted door jammed open, bunks gone, the slit looking out."""
    m = Model("site_bunker", tex=768, seed=407, tiled=True)
    rng = m.rng
    N = Noise(407)
    HX, ZB, ZF, T, H, IN = 2.2, -2.0, 1.7, .42, 2.3, 2.0        # outer half-width, back, front, wall, roof underside + slab, room height
    ROOF = 2.02
    def slab(o, a, b, nrm, mat="concrete_cast", hole=None, step=.2, amp=.006, off=(0, 0)):
        """A cast face: a rectangle from o along a and b, faintly uneven, with an optional rectangular opening (a0, a1, b0, b1) in metres."""
        o, a, b, nrm = (np.asarray(q, float) for q in (o, a, b, nrm))
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        def cuts(l, extra):
            c = list(np.linspace(0, l, max(2, int(l / step)) + 1))
            if extra:
                c = [q for q in c if min(abs(q - e) for e in extra) > .05] + list(extra)
            return np.array(sorted(c))
        A, B = cuts(la, hole[:2] if hole else ()), cuts(lb, hole[2:] if hole else ())
        S, Tt = np.meshgrid(A, B)
        g = o + (S / la)[..., None] * a + (Tt / lb)[..., None] * b + (amp * N(S * 1.7 + off[0], Tt * 1.7 + off[1], la))[..., None] * nrm
        keep = None
        if hole:
            def keep(p):
                q = p - o
                s_, t_ = q @ a / la, q @ b / lb
                return not (hole[0] < s_ < hole[1] and hole[2] < t_ < hole[3])
        skin(m, mat, g, out=lambda q: np.broadcast_to(nrm, q.shape), uv=np.stack((S, Tt), -1), off=(rng.random() * 9, rng.random() * 9), keep=keep)
    # Doorway in the right half of the front, the slit in the left.
    DX0, DX1, DH = .55, 1.38, 1.86
    SX0, SX1, SY0, SY1 = -1.75, -.15, 1.28, 1.56
    def pierced(z, nrm, x0, x1, y1, flare=0.0):
        # Two openings in one wall: split it between them.
        mid = .2
        s = 1 if nrm > 0 else -1
        slab((x0, 0, z), (mid - x0, 0, 0), (0, y1, 0), (0, 0, s), hole=(SX0 - flare - x0, SX1 + flare - x0, SY0 - flare * .5, SY1 + flare * .5))
        slab((mid, 0, z), (x1 - mid, 0, 0), (0, y1, 0), (0, 0, s), hole=(DX0 - mid, DX1 - mid, -.01, DH))
    pierced(ZF, 1, -HX, HX, ROOF + .02, .16)
    pierced(ZF - T, -1, -HX + T, HX - T, ROOF)
    for sx in (-1, 1):
        slab((sx * HX, -.1, ZB), (0, 0, ZF - ZB), (0, ROOF + .12, 0), (sx, 0, 0))
        slab((sx * (HX - T), 0, ZB + T), (0, 0, ZF - ZB - 2 * T), (0, ROOF, 0), (-sx, 0, 0))
    slab((-HX, -.1, ZB), (2 * HX, 0, 0), (0, ROOF + .12, 0), (0, 0, -1))
    slab((-HX + T, 0, ZB + T), (2 * (HX - T), 0, 0), (0, ROOF, 0), (0, 0, 1))
    slab((-HX + T, ROOF, ZB + T), (2 * (HX - T), 0, 0), (0, 0, ZF - ZB - 2 * T), (0, -1, 0))
    slab((-HX + T - .02, .02, ZB + T - .02), (2 * (HX - T) + .04, 0, 0), (0, 0, ZF - ZB - T + .05), (0, 1, 0), amp=.012)
    # Reveals: the doorway straight, the slit stepped and splayed as they were cast to turn bullets.
    for x, s in ((DX0, 1), (DX1, -1)):
        slab((x, 0, ZF - T), (0, 0, T), (0, DH, 0), (s, 0, 0), step=.15)
    slab((DX0, DH, ZF - T), (DX1 - DX0, 0, 0), (0, 0, T), (0, -1, 0), step=.15)
    for k in range(3):
        e0, e1 = .16 * (1 - k / 3), .16 * (1 - (k + 1) / 3)
        z1, z0 = ZF - T * k / 3, ZF - T * (k + 1) / 3
        for y, s in ((SY0, 1), (SY1, -1)):
            yy = y - s * e1 * .5 if k < 2 else y
            slab((SX0 - e1, yy, z0), (SX1 - SX0 + 2 * e1, 0, 0), (0, 0, z1 - z0), (0, s, 0), step=.3)
        for x, s in ((SX0, 1), (SX1, -1)):
            slab((x - s * e1, SY0 - e1 * .5, z0), (0, 0, z1 - z0), (0, SY1 - SY0 + e1, 0), (s, 0, 0), step=.3)
        if k < 3:
            o0, o1 = SX0 - e0, SX1 + e0
            slab((o0, SY0 - e0 * .5, z1 - .001), (o1 - o0, 0, 0), (0, SY1 - SY0 + e0, 0), (0, 0, 1), hole=(e0 - e1, o1 - o0 - (e0 - e1), (e0 - e1) * .5, SY1 - SY0 + e0 - (e0 - e1) * .5), step=.4)
    # Roof slab with a drip edge over the front, spalled at one corner to its bars.
    m.box((0, ROOF + .19, (ZB + ZF) / 2 + .1), (2 * HX + .3, .36, ZF - ZB + .34), "concrete_cast", chamfer=.035)
    for i in range(4):
        m.tube([(HX - .25 + i * .09, ROOF + .28 - i * .05, ZF + .2), (HX - .22 + i * .1, ROOF + .27 - i * .05, ZF + .36), (HX - .18 + i * .12, ROOF + .18 - i * .06, ZF + .42)], .008, "steel_bare", 7)
    # Turf banked over the back and the sides and lapping on to the roof.
    def bank(x, z):
        ax = np.abs(x)
        side = 1 - fade(ax, HX + .1, HX + 2.3)
        back = 1 - fade(-z, -ZB + .1, -ZB + 2.3)
        front = fade(ZF + .15 - z, 0, .55 + 1.2 * fade(ax, HX, HX + 1.4))
        return (ROOF + .52) * side ** 1.1 * back ** 1.1 * front
    x, z = np.meshgrid(np.linspace(-4.6, 4.6, 47), np.linspace(-4.3, 1.86, 33))
    h = bank(x, z)
    y = h + (.07 * N(x * 1.4, z * 1.4, 3.0) + .03 * N(x * 4.4, z * 4.4, 4.0)) * fade(h, .03, .4) - .06 * (1 - fade(h, 0, .15))
    y = np.where((np.abs(x) < HX + .02) & (z > ZF - .5), np.minimum(y, ROOF + .3), y)
    skin(m, "turf", np.stack((x, y, z), -1), out=UP, uv=np.stack((x, -z), -1), keep=lambda p: not (abs(p[0]) < HX - T + .05 and ZB + T < p[2] and p[1] < ROOF + .3) and not (abs(p[0]) < HX and p[2] > ZF - .02 and p[1] < ROOF + .3))
    # Door: a riveted plate jammed half open on its lowest hinge.
    hx = np.array((DX1 - .02, 0, ZF + .035))
    al = np.array((math.cos(math.radians(62)), 0, math.sin(math.radians(62))))
    ou = np.array((-al[2], 0, al[0]))
    w = DX1 - DX0 - .04
    m.beam(hx + al * w / 2 + (0, .05, 0), hx + al * w / 2 + (0, DH - .03, 0), w, .012, "rustplate", up=tuple(ou), chamfer=.002)
    for s_ in (.03, w - .03):
        m.beam(hx + al * s_ + ou * .012 + (0, .05, 0), hx + al * s_ + ou * .012 + (0, DH - .03, 0), .055, .012, "rustplate", up=tuple(ou), chamfer=.002)
    for y_ in (.09, .95, DH - .07):
        m.beam(hx + al * .0 + ou * .013 + (0, y_, 0), hx + al * w + ou * .013 + (0, y_, 0), .06, .012, "rustplate", up=tuple(ou), chamfer=.002)
        for s_ in np.linspace(.05, w - .05, 6):
            m.bolt(hx + al * s_ + ou * .02 + (0, y_, 0), tuple(ou), .009, "steel_bare")
    for y_ in (.32, 1.5):
        m.cyl(hx + (0, y_ - .07, 0) - al * .01, hx + (0, y_ + .07, 0) - al * .01, .018, "steel_bare", 12)
    m.tube([hx + al * (w - .14) - ou * .008 + (0, .98, 0), hx + al * (w - .14) - ou * .06 + (0, .98, 0), hx + al * (w - .3) - ou * .06 + (0, .96, 0)], .011, "steel_bare", 8)
    # Inside: a bunk frame against the back, a bench under the slit, leaves blown in, tins.
    for x_ in (-1.7, -.05):
        for z_ in (ZB + T + .05, ZB + T + .7):
            m.beam((x_, 0, z_), (x_, 1.45, z_), .035, .035, "steel_bare", chamfer=.003)
    for y_ in (.42, 1.2):
        for z_ in (ZB + T + .05, ZB + T + .7):
            m.beam((-1.7, y_, z_), (-.05, y_, z_), .03, .035, "steel_bare", chamfer=.003)
        for x_ in np.linspace(-1.6, -.15, 11):
            m.beam((x_, y_ + .012, ZB + T + .05), (x_, y_ + .012, ZB + T + .7), .022, .004, "steel_bare", chamfer=.001)
    m.plank((-1.78, 1.0, ZF - T - .19), (-.2, 1.0, ZF - T - .19), .36, .04, "wood_dark", (0, 1, 0), .003, 2)
    for x_ in (-1.7, -.3):
        m.beam((x_, 0, ZF - T - .3), (x_, .98, ZF - T - .3), .07, .07, "wood_dark")
        m.beam((x_, .945, ZF - T - .34), (x_, .945, ZF - T - .02), .06, .07, "wood_dark")
    for x_, z_, r in ((-.5, ZF - T - .16, .038), (-.62, ZF - T - .24, .038), (-1.4, ZF - T - .15, .05)):
        m.cyl((x_, 1.02, z_), (x_, 1.02 + r * 2.4, z_), r, "tin", 16)
    gx, gz = np.meshgrid(np.linspace(-1.74, 1.74, 19), np.linspace(ZB + T, 2.6, 27))
    keepx = np.where(gz > ZF - T, np.clip(gx * .24 + .965, DX0 + .0, DX1), gx)
    ly = .035 + .035 * np.clip(N(gx * 1.6, gz * 1.6, 7.0) + .25, -.6, 1) + .05 * fade(gx + gz * .3, .9, 1.9) * (1 - fade(gz, 1.2, 1.6)) - .05 * fade(gz, 2.0, 2.6)
    skin(m, "leaves", np.stack((np.where(gz > ZF + .1, .965 + gx * .5, keepx), ly, gz), -1), out=UP, uv=np.stack((gx, -gz), -1))
    # Colliders: the walls either side of the door, the rest solid.
    m.collide_box((-HX + DX0) / 2, ZF - T / 2, (DX0 + HX) / 2, T / 2, 0, 2.4)
    m.collide_box((HX + DX1) / 2, ZF - T / 2, (HX - DX1) / 2, T / 2, 0, 2.4)
    m.collide_box((DX0 + DX1) / 2, ZF - T / 2, (DX1 - DX0) / 2, T / 2, DH, 2.4)
    for sx in (-1, 1):
        m.collide_box(sx * (HX - T / 2 + .35), (ZB + ZF) / 2 - .1, T / 2 + .35, (ZF - ZB) / 2 - .1, 0, 2.4)
    m.collide_box(0, ZB + T / 2 - .35, HX, T / 2 + .35, 0, 2.4)
    m.collide_box(0, (ZB + ZF) / 2, HX, (ZF - ZB) / 2, ROOF, 2.45)
    m.collide_box(-.88, ZB + T + .38, .86, .36, 0, 1.3)
    m.collide_box(-1.0, ZF - T - .19, .82, .18, 0, 1.05)
    m.hook("inside", (.9, 0, -.2))
    m.radius = 5.4
    return m


def tentsite():
    """Four hikers' last camp but one: a tent gone down on its poles and slit along one side, a stove, a boot, a bag dragged towards the trees."""
    m = Model("site_tent", tex=512, seed=408, tiled=True)
    rng = m.rng
    N = Noise(408)
    L, W = 1.55, 1.05
    # The flysheet: over one standing hoop and one collapsed, sagging between, its hem pegged on one side and loose on the other.
    s, t = np.meshgrid(np.linspace(-1, 1, 57), np.linspace(-1, 1, 65))
    hoop = lambda s_, h: h * np.clip(1 - np.abs(s_) ** 2.3, 0, 1) ** .62
    peak = 1.12 * np.exp(-((t - .42) / .34) ** 2) + .46 * np.exp(-((t + .5) / .26) ** 2)
    base = .16 + .13 * N(s * 2.2, t * 2.6, 2.0)
    y = np.maximum(hoop(s, np.maximum(peak, 0)) * (1 - .1 * np.abs(s)), base * np.clip(1.15 - np.abs(s) ** 6 - np.abs(t) ** 8 * .6, 0, 1))
    y -= .10 * fade(peak, .1, .5) * (1 - fade(peak, .5, 1.05)) * np.exp(-(s / .55) ** 2)
    # Folds: tension lines running from the hoop to the pegs, crumple where it lies slack.
    slack = 1 - fade(y, .25, .8)
    y += slack * (.045 * np.abs(N(s * 5 + t * 2, t * 5, 5.0)) + .009 * np.abs(N(s * 11, t * 9 + s * 4, 6.0))) + .007 * np.sin(s * 34 + 4 * N(t * 3, s * 2, 8.0)) * (1 - slack)
    edge = np.maximum(np.abs(s), np.abs(t))
    y = y * (1 - fade(edge, .93, 1.0) * .9) + .008
    x = s * (W + .10 * N(t * 3, 0, 9.0) * fade(np.abs(s), .6, 1))
    z = t * (L + .12 * N(s * 3, 1.0, 9.0) * fade(np.abs(t), .6, 1))
    fly = np.stack((x, y, z), -1)
    # The slit: points inside it are pushed to its lips, and the faces left spanning it are dropped, so the cut edge runs clean.
    middle = lambda x_: .62 + (x_ - .3) * .22 + .015 * np.sin(x_ * 21)
    gape = lambda x_: .10 * fade(x_, .26, .62) * (1 - .45 * fade(x_, .8, 1.05))
    d = fly[..., 2] - middle(fly[..., 0])
    inside = (np.abs(d) < gape(fly[..., 0])) & (fly[..., 0] > .26)
    fly[..., 2] = np.where(inside, middle(fly[..., 0]) + np.where(d >= 0, 1, -1) * gape(fly[..., 0]), fly[..., 2])
    slit = lambda p: not (p[0] > .27 and abs(p[2] - middle(p[0])) < gape(p[0]) * .97)
    n = hq._grid_normals(fly)
    n = -n if (n[..., 1]).mean() < 0 else n
    skin(m, "tentfly", fly, out=UP, keep=slit)
    skin(m, "tentfly", fly - n * .003, out=lambda g: -UP(g), keep=slit, density=.5)
    # Poles: the standing hoop, and one snapped and sprung out through the sheet.
    zz = .42 * L
    m.tube([(q * (W - .02), float(hoop(np.array(abs(q)), 1.12) * (1 - .1 * abs(q))) - .012, zz) for q in np.linspace(-1, 1, 25)], .0055, "steel_bare", 7)
    m.tube([(-.5, .02, -1.1), (-.44, .5, -.86), (-.2, .82, -.72), (.02, .90, -.66)], .0055, "steel_bare", 7)
    m.tube([(.62, .02, -.9), (.98, .3, -.95), (1.22, .42, -1.02)], .0055, "steel_bare", 7)
    # Guy lines to pegs on the side that held.
    for q, tz in ((-1, .42), (-1, -.5), (1, .42)):
        a = np.array((q * W * .8, .52 if tz > 0 else .22, tz * L))
        b = np.array((q * (W + .85), .02, tz * L + rng.uniform(-.15, .15)))
        m.tube([a, (a + b) / 2 - (0, .02, 0), b], .002, "rope", 4)
        m.beam(b + (0, .05, 0), b - (q * .03, .1, 0), .012, .012, "steel_bare", chamfer=.002)
    # A sleeping bag dragged out of the slit and away.
    s2, t2 = np.meshgrid(np.linspace(-1, 1, 17), np.linspace(0, 1, 41))
    path = lambda q: np.stack((1.0 + 1.45 * q, np.zeros_like(q), .75 + .55 * np.sin(q * 2.1)), -1)
    c = path(t2)
    d = np.stack((np.full_like(t2, 1.45), np.zeros_like(t2), .55 * 2.1 * np.cos(t2 * 2.1)), -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    side = np.stack((-d[..., 2], np.zeros_like(t2), d[..., 0]), -1)
    wide = .27 * (.75 + .25 * np.sin(t2 * 7 + 1) * .5) * (1 - .35 * t2)
    puff = np.clip(1 - np.abs(s2) ** 3, 0, 1) * (.055 + .06 * np.abs(N(s2 * 1.5, t2 * 9, 12.0)) + .012 * np.cos(t2 * 90)) * (1 - .3 * t2) + .006
    bag = c + side * (s2 * wide)[..., None]
    bag[..., 1] = puff
    skin(m, "bedroll", bag, out=UP, turn=True)
    # Stove and pot, a mug on its side, a boot, a torch's worth of scattered tins.
    m.cyl((-1.55, 0, .95), (-1.55, .1, .95), .055, "red", 18)
    m.cyl((-1.55, .1, .95), (-1.55, .135, .95), .02, "steel_bare", 12)
    for a in (0, 2.09, 4.19):
        m.tube([(-1.55 + math.cos(a) * .02, .13, .95 + math.sin(a) * .02), (-1.55 + math.cos(a) * .075, .155, .95 + math.sin(a) * .075)], .003, "steel_bare", 5)
    m.lathe([(0, 0), (.082, 0), (.088, .06), (.088, 1), (.084, 1), (.082, .1), (0, .1)], (-1.55, .155, .95), (-1.55, .265, .95), "chrome", 24)
    m.lathe([(0, 0), (.036, 0), (.04, .1), (.04, 1), (.036, 1), (.036, .1), (0, .1)], (-1.3, .04, 1.22), (-1.22, .04, 1.27), "chrome", 18)
    _fire_ring(m, -1.75, 2.15, .4, 9)
    _log_seat(m, (-2.75, .13, 1.75), (-2.55, .13, 2.9), .145)
    m.collide_box(0, .1, .85, 1.25, 0, .75)
    m.collide_post(-2.75, 1.75, -2.55, 2.9, .145, 0, .28)
    m.radius = 3.8
    return m


ASSETS = {n: (f, None) for n, f in (
    ("site_stones", stones), ("site_leanto", leanto), ("site_hives", hives), ("site_windfall", windfall),
    ("site_sawyard", sawyard), ("site_racks", racks), ("site_bunker", bunker), ("site_tent", tentsite))}
