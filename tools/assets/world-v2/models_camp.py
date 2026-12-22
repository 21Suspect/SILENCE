"""A hunters' camp someone left in a hurry, and the logging yard. Both use the shared library materials (tiled.py)."""
import math

import numpy as np

import parts_hq as hq
import parts_small as ps
from kit import Model, frame_along, norm


def _smooth(a, b, x):
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def _peg(m, at, lean, length=.25, r=.017, mat="wood"):
    """A tent stake, pointed below and split at the head, leaning away from its line."""
    at, lean = np.asarray(at, float), np.asarray(lean, float)
    top = at + norm(lean + (0, 1.0, 0)) * length * .8
    foot = at - norm(lean + (0, 1.0, 0)) * length * .2
    ps.lathe(m, mat, [(.002, 0), (r * .8, .14), (r, .2), (r, .82), (r * 1.45, .86), (r * 1.4, .98), (r * .7, 1), (0, 1)], foot, top, 8, sharp=50)


def _surface_at(fn, u, v, outward, lift):
    """A point of a sheet fn(u, v) lifted off it by `lift`, and its normal on the side `outward` points to."""
    e = 1e-3
    p = fn(u, v)
    du = fn(min(u + e, 1), v) - fn(max(u - e, 0), v)
    dv = fn(u, min(v + e, 1)) - fn(u, max(v - e, 0))
    n = norm(np.cross(du, dv))
    if float(n @ outward) < 0:
        n = -n
    return p + n * lift, n


def _seam(m, mat, fn, path, outward, width=.022, lift=.0025):
    pts = [_surface_at(fn, u, v, outward, lift) for u, v in path]
    ps.ribbon(m, mat, [p for p, _ in pts], [n for _, n in pts], width)


def tent(m, length, width, height, mat="tent_olive"):
    """Canvas over a ridge pole: it sags between the poles, creases away from each pull of a guy line and bunches at the foot;
    double-stitched seams and hem tape, grommets, door flaps tied back and a groundsheet."""
    rng = m.rng
    seeds = [rng.uniform(0, 6.3) for _ in range(8)]
    half = width / 2
    slant = math.hypot(half, height)
    anchors = (-length / 2 + .12, 0.0, length / 2 - .12)

    def side(sign):
        out = norm(np.array((sign * height, half, 0)))

        def fn(u, v):
            z = (u - .5) * length
            top = height - .032 * math.sin(u * math.pi) - .006 * math.sin(u * 3 * math.pi)
            wall = _smooth(.82, .9, v)
            x = sign * half * min(v, .86) / .86
            y = top * (1 - v) if v <= .86 else max(.0, (1 - v) / .14) * top * .14
            sc = v * slant
            d = -.085 * math.sin(min(v / .86, 1) * math.pi) * (.55 + .45 * abs(math.sin(u * math.pi * 2 + seeds[0] * .1)))
            # Tension creases fan up from every stake that pulls the hem.
            for k, za in enumerate(anchors):
                dz, ds = z - za, .86 * slant - sc
                dist = math.hypot(dz, ds)
                if ds > -.05 and dist > 1e-6:
                    d += .016 * math.exp(-dist / .55) * _smooth(0, .12, dist) * math.sin(math.atan2(dz, max(ds, 0) + .02) * 8 + seeds[1 + k])
            d += (.008 * math.sin(z * 11 + sc * 4 + seeds[4]) * math.sin(sc * 3 + seeds[5]) + .004 * math.sin(z * 27 - sc * 9 + seeds[6])) * math.sin(math.pi * min(v, 1))
            foot = _smooth(.84, 1.0, v)
            x += sign * .022 * math.sin(z * 17 + seeds[7]) * foot
            p = np.array((x, max(.014, y), z))
            return p + out * d * (1 - wall)
        return fn, out

    for sign in (-1, 1):
        fn, out = side(sign)
        ps.cloth(m, mat, fn, 30, 20, thick=.004, flip=sign < 0, inner="tent_inside")
        # Seams: the two panel joints, the reinforced eave and the muddy hem tape.
        for u0 in (.34, .67):
            _seam(m, mat, fn, [(u0, t) for t in np.linspace(.01, .99, 22)], out, .02)
        _seam(m, "webbing", fn, [(t, .86) for t in np.linspace(.005, .995, 36)], out, .03)
        _seam(m, "webbing", fn, [(t, .975) for t in np.linspace(.005, .995, 36)], out, .034)
        # A stitched patch where something went through once.
        if sign < 0:
            u0, v0 = .24, .46
            _seam(m, "tent_inside", fn, [(u0 + t, v0) for t in np.linspace(0, .07, 5)], out, .13, .004)
        for za in anchors:
            u = za / length + .5
            p, n = _surface_at(fn, u, .862, out, .005)
            ps.disc(m, "iron_old", p, n, .012, 10, inner=.005, density=.3)
            # Stake and guy line: the hem is what the line holds.
            stake = np.array((sign * (half + .34), .0, za + rng.uniform(-.04, .04)))
            _peg(m, stake, (sign * .6, 0, 0))
            head = stake + norm((sign * .6, 1, 0)) * .17
            m.tube([p, (p + head) / 2 + (0, -.012, 0), head], .0042, "rope", 5)
            m.lash(head, (sign * .5, 1, 0), .019, turns=2, width=.008, mat="rope")

    def hw(y):
        return min(half, half * max(0.0, 1 - y / height) / .86)

    def back(u, v):
        y = (height - .012) * v
        x = (u - .5) * 2 * hw(y)
        z = -length / 2 + .035 * math.sin(v * 3 + 1) * math.sin(u * math.pi) + .012 * math.sin(u * 19 + v * 6 + seeds[2]) * math.sin(v * math.pi) * math.sin(u * math.pi)
        return np.array((x, max(.014, y), z))
    ps.cloth(m, mat, back, 16, 14, thick=.004, flip=True, inner="tent_inside")
    _seam(m, mat, back, [(.5, t) for t in np.linspace(.02, .9, 14)], np.array((0, 0, -1.0)), .022)
    # Door flaps gathered to either side and tied there with tape.
    for s in (-1, 1):
        def flap(u, v, s=s):
            y = height * v
            edge = hw(y)
            gather = (.55 * (1 - v) + .08) * (1 - .45 * math.exp(-((v - .42) / .12) ** 2))
            x = s * edge * (1 - gather * u)
            pleat = math.sin(u * 5 * math.pi + v * 3) * .022 * u * (1 - .6 * v)
            z = length / 2 + .012 + .07 * u * math.sin(v * math.pi) + pleat
            return np.array((x, max(.014, y - .002), z))
        ps.cloth(m, mat, flap, 14, 18, thick=.004, flip=s > 0, inner="tent_inside")
        tie = flap(.85, .42)
        ps.lathe(m, "webbing", [(.036, 0), (.04, .5), (.036, 1)], tie + (-s * .002, -.014, -.004), tie + (s * .004, .018, .004), 14)
        m.tube([tie + (0, 0, .035), tie + (s * .02, -.09, .05), tie + (s * .015, -.17, .055)], .006, "webbing", 5)
    # The groundsheet, rucked where someone knelt on it.
    def ground(u, v):
        x, z = (u - .5) * (width - .1), (v - .5) * (length - .08)
        return np.array((x, .003 + .012 * abs(math.sin(x * 9 + z * 4 + seeds[3])) * math.exp(-((x * x + (z - .3) ** 2) / .3)), z))
    g = np.array([[ground(i / 12, j / 14) for i in range(13)] for j in range(15)])
    ps.grid_part(m, "tent_inside", g, flip=True, density=.5)
    # Poles: two uprights and the ridge they carry, a lashing at each joint.
    for z in (length / 2, -length / 2):
        inner = z - math.copysign(.012, z)
        ps.pole(m, (0, -.02, inner), (0, height + .035, inner), .022, "wood", sides=9, sweep=.008)
        m.lash((0, height - .005, inner), (0, 1, 0), .027, turns=3, width=.011, mat="rope")
    ps.pole(m, (0, height - .056, -length / 2 + .012), (0, height - .056, length / 2 - .012), .02, "wood", sides=9, sweep=.0)
    for sz in (-1, 1):
        stake = np.array((0, 0, sz * (length / 2 + .8)))
        _peg(m, stake, (0, 0, sz * .5), .3, .019)
        head = stake + norm((0, 1, sz * .5)) * .2
        top = np.array((0, height + .05, sz * (length / 2 - .012)))
        m.tube([top, (top + head) / 2 + (0, -.03, 0), head], .0045, "rope", 5)


def collapsed_tent(m, length, width, height, mat="tarp_blue"):
    """The second shelter, a woven tarp: its back pole has snapped and the sheet has come down over whatever was inside."""
    rng = m.rng
    seeds = [rng.uniform(0, 6.3) for _ in range(6)]
    ridge = lambda u: height * (.1 + .9 * u ** 1.7)
    for sign in (-1, 1):
        def fn(u, v, sign=sign):
            z = (u - .5) * length
            top = ridge(u) + .02 * math.sin(u * 9 + seeds[0])
            down = 1 - u
            belly = .1 * math.sin(v * math.pi) * (.4 + .6 * u)
            x = sign * width / 2 * v * (1 + .3 * down) + .05 * down * math.sin(u * 9 + seeds[1])
            y = top * (1 - v) - belly
            # Where it has fallen the sheet lies in hard folds; where it still hangs, in long soft ones.
            y += down * math.sin(v * math.pi) * (.085 * abs(math.sin(v * 8 + u * 11 + seeds[2])) + .04 * math.sin(u * 27 + v * 7 + seeds[3]) * math.sin(v * 13))
            y += (.012 * math.sin(u * 23 + v * 5 + seeds[4]) + .008 * math.sin(u * 8 - v * 17 + seeds[5])) * math.sin(v * math.pi)
            return np.array((x, max(.016, y), z))
        ps.cloth(m, mat, fn, 28, 16, thick=.0035, flip=sign < 0)
        out = norm(np.array((sign * height * .7, width / 2, 0)))
        _seam(m, mat, fn, [(t, .975) for t in np.linspace(.01, .99, 30)], out, .04, .003)
        _seam(m, mat, fn, [(t, .5) for t in np.linspace(.01, .99, 30)], out, .025, .003)
        for u in (.06, .5, .94):
            p, n = _surface_at(fn, u, .97, out, .006)
            ps.disc(m, "iron_old", p, n, .014, 10, inner=.006, density=.3)
    # Front pole and ridge still up at this end; the ridge runs down to the ground at the other.
    ps.pole(m, (0, -.02, length / 2 - .012), (0, height + .07, length / 2 - .012), .022, "wood", sides=9, sweep=.008)
    ps.pole(m, (0, height - .024, length / 2 + .02), (0, ridge(0) - .02, -length / 2), .02, "wood", sides=9, sweep=.012)
    # The back pole, snapped: one half under the canvas edge, one half thrown clear.
    ps.pole(m, (.1, .004, -length / 2 - .1), (.15, .3, -length / 2 + .05), .022, "wood", sides=9, caps=(True, False))
    ps.pole(m, (.9, .022, -length / 2 - .5), (1.7, .022, -length / 2 + .2), .022, "wood", sides=9)
    for k in range(5):
        a = rng.uniform(0, 6.3)
        base = np.array((.15, .3, -length / 2 + .05))
        m.tube([base, base + (math.cos(a) * .016, .05 + .02 * k % .05, math.sin(a) * .016)], .0035, "wood_fresh", 4)
    for s in (-1, 1):
        def flap(u, v, s=s):
            x = s * width / 2 * (1 - v) * (.95 - .5 * u)
            z = length / 2 + .014 + .08 * u * math.sin(v * math.pi)
            ripple = .02 * math.sin(v * 15 + u * 6 + seeds[1]) * u
            return np.array((x + ripple * s, max(.014, height * v * .99), z + ripple))
        ps.cloth(m, mat, flap, 10, 16, thick=.0035, flip=s > 0)
    # Lines and pegs hold the front half; at the back the pegs have pulled and the lines lie slack.
    for sx in (-1, 1):
        for z, slack in ((length / 2 - .15, False), (0, False), (-length / 2 + .2, True)):
            hem = np.array((sx * width / 2 * (1 + .3 * (.5 - z / length)) * .985, .05, z))
            if slack:
                lies = hem + np.array((sx * .5, -.03, .28))
                m.tube([hem, hem + (sx * .2, -.035, .04), hem + (sx * .33, -.038, .22), lies + (0, -.0, 0)], .0042, "rope", 5)
                ps.lathe(m, "wood", [(.002, 0), (.013, .14), (.017, .2), (.017, .82), (.025, .86), (.022, .99), (0, 1)],
                         lies + (sx * .01, -.0, .0), lies + (sx * .22, .0, .09), 8, sharp=50)
            else:
                stake = hem + np.array((sx * .34, -.05, 0))
                _peg(m, stake, (sx * .6, 0, 0))
                head = stake + norm((sx * .6, 1, 0)) * .17
                m.tube([hem, (hem + head) / 2 + (0, -.012, 0), head], .0042, "rope", 5)
    stake = np.array((0, 0, length / 2 + .8))
    _peg(m, stake, (0, 0, .5), .3, .019)
    head = stake + norm((0, 1, .5)) * .2
    top = np.array((0, height + .045, length / 2 - .012))
    m.tube([top, (top + head) / 2 + (0, -.03, 0), head], .0045, "rope", 5)


def fire_pit(m):
    rng = m.rng
    for i in range(13):
        a = i / 13 * 6.28 + rng.uniform(-.07, .07)
        r = rng.uniform(.57, .68)
        half = (rng.uniform(.085, .15), rng.uniform(.065, .12), rng.uniform(.075, .12))
        ps.rock(m, (math.cos(a) * r, half[1] * .55, math.sin(a) * r), half, "stone_fire", n=5, rough=.2, facets=8,
                yaw=-a + rng.uniform(-.35, .35) + math.pi / 2)
    # The ash bed: a low drift with a ragged edge and lumps of what did not burn through.
    ph = [rng.uniform(0, 6.3) for _ in range(5)]
    grid = np.zeros((9, 49, 3))
    for j in range(9):
        q = j / 8
        for i in range(49):
            a = i / 48 * 2 * math.pi
            R = .5 + .05 * math.sin(3 * a + ph[0]) + .03 * math.sin(7 * a + ph[1]) + .01 * math.sin(13 * a + ph[4])
            rr = R * q
            x, z = math.cos(a) * rr, math.sin(a) * rr
            y = -.003 + .082 * (1 - q ** 1.5) + (.014 * math.sin(x * 23 + ph[2]) * math.sin(z * 19 + ph[3]) + .008 * math.sin(x * 41 - z * 37 + ph[4])) * (1 - q)
            grid[j, i] = (x, y, z)
    ps.grid_part(m, "ash", grid, wrap=True, uv=grid[..., (0, 2)])
    # Charred ends collapsed into the middle, as a fire leaves them.
    for a, tilt in ((.4, .2), (1.2, .08), (2.3, .26), (3.4, .06), (4.6, .15), (5.5, .1)):
        L = rng.uniform(.34, .5)
        r = rng.uniform(.038, .058)
        outer = np.array((math.cos(a) * L, .062, math.sin(a) * L))
        inner = np.array((math.cos(a + .4) * .07, .078 + tilt * .8, math.sin(a + .4) * .07))
        mid = outer + (inner - outer) * .38
        ps.pole(m, outer, mid, r, "fire_bark", sides=12, taper=.06, sweep=.006, wobble=.07, seg=.09, caps=(True, False), cap="end_old")
        ps.pole(m, mid, inner, r * .92, "charred", sides=12, taper=.55, sweep=.01, wobble=.13, seg=.06, caps=(False, True), cap="charred_end")
    for i in range(42):
        a, r = rng.random() * math.tau, rng.random() ** .5 * .47
        x, z = math.cos(a) * r, math.sin(a) * r
        s = rng.uniform(.011, .028)
        ps.rock(m, (x, -.003 + .082 * max(0.0, 1 - (r / .5) ** 1.5) + s * .3, z), (s * rng.uniform(1, 1.9), s * .65, s), "charred" if i % 3 else "ash", n=2, rough=.35, facets=4, density=.4)
    # A tripod of green poles lashed at the head, the pot hung from it on a hooked rod.
    for a in (.5, 2.6, 4.7):
        foot = np.array((math.cos(a) * .72, -.02, math.sin(a) * .72))
        ps.pole(m, foot, foot * -.085 + (0, 1.42, 0), .019, "logwood", sides=9, taper=.2, sweep=.014, wobble=.05, seg=.3, cap="end_fresh")
    m.lash((0, 1.31, 0), (0, 1, 0), .034, turns=5, width=.012, mat="rope")
    m.tube([(.0, 1.3, .03), (0, 1.22, .004), (0, .72, 0), (.012, .69, 0), (0, .665, 0), (-.012, .685, 0)], .0045, "iron_old", 6)
    ps.lathe(m, "soot", [(.0, 0), (.115, .0), (.152, .07), (.176, .3), (.18, .55), (.17, .9), (.174, .95), (.186, .985), (.184, 1.0), (.168, 1.0), (.158, .9),
                         (.166, .5), (.15, .2), (.1, .1), (0, .09)], (0, .36, 0), (0, .6, 0), 30, sharp=45)
    m.tube([(-.176, .585, 0), (-.15, .66, 0), (-.06, .668, 0), (0, .672, 0), (.06, .668, 0), (.15, .66, 0), (.176, .585, 0)], .0055, "iron_old", 6)
    for s in (-1, 1):
        ps.disc(m, "iron_old", (s * .178, .585, 0), (s, 0, 0), .016, 10, density=.3)


def sleeping_bag(m):
    """Rolled tight and strapped: quilted channels round it, the layers of the roll showing at both ends."""
    R, half = .215, .41
    straps = (-.2, .2)

    def radial(theta, r, t):
        z = (t - .5) * 2 * half
        pinch = sum(math.exp(-((z - s) / .032) ** 2) for s in straps)
        return r * (1 - .075 * pinch) + .007 * abs(math.sin(theta * 7 + z * 2.1)) * (1 - pinch) * (r > .12) - .004
    profile = [(.17, 0), (.2, .012), (.214, .04)] + [(R, t) for t in np.linspace(.09, .91, 19)] + [(.214, .96), (.2, .988), (.17, 1)]
    ps.lathe(m, "sleepbag", profile, (0, .212, -half), (0, .212, half), 36, radial=radial, sharp=80)
    for end in (-1, 1):
        # The roll seen end on: one layer wound on another.
        grid = np.zeros((11, 37, 3))
        for j in range(11):
            q = j / 10
            for i in range(37):
                a = i / 36 * 2 * math.pi
                rr = .172 * q + 1e-4
                wind = (rr / .047 - a / (2 * math.pi) * end) % 1
                bulge = math.sin(min(wind / .86, 1) * math.pi) ** .6 if wind < .86 else 0
                z = end * (half - .004 + .028 * bulge * (1 - q ** 6) + .012 * (1 - q * q))
                grid[j, i] = (math.cos(a) * rr, .212 + math.sin(a) * rr, z)
        ps.grid_part(m, "sleepbag", grid[:, ::-1] if end > 0 else grid, wrap=True, density=.8)
    for z in straps:
        ps.lathe(m, "webbing", [(.196, 0), (.204, .12), (.206, .5), (.204, .88), (.196, 1)], (0, .212, z - .024), (0, .212, z + .024), 36)
        m.box((.05, .415, z), (.052, .012, .066), "iron_old", chamfer=.004)
        m.box((.075, .405, z), (.075, .006, .04), "webbing", chamfer=.002)


def shirt(m):
    """A work shirt pegged to the line by its shoulders, sleeves hanging."""
    x0, z0, top = 3.597, 1.0, 1.878
    W = .5
    ph = m.rng.uniform(0, 6.3)

    def body(u, v):
        dip = .02 * math.sin(u * math.pi) + .05 * math.exp(-((u - .5) / .1) ** 2)
        y = top - dip * (1 - v) - v * .68 - .012 * v * math.sin(u * 9 + ph)
        waist = 1 - .07 * math.sin(v * math.pi)
        z = z0 + .25 + (u - .5) * W * .86 * waist
        fold = (.022 * math.sin(u * 13 + v * 2 + ph) + .01 * math.sin(u * 31 - v * 5)) * (.3 + .7 * v) + .02 * math.sin(v * 5 + u * 3)
        return np.array((x0 + fold, y, z))
    ps.cloth(m, "shirt", body, 18, 18, thick=.003, flip=True)
    for s in (-1, 1):
        def sleeve(u, v, s=s):
            y = top - .025 - v * .6
            z = z0 + .25 + s * (W * .43 - .02 + v * .075) + s * (u - .5) * (.12 - .05 * v)
            fold = .016 * math.sin(v * 17 + u * 4 + ph + s) * v + .02 * math.sin(u * math.pi)
            return np.array((x0 + s * .006 + fold * s, y, z))
        ps.cloth(m, "shirt", sleeve, 8, 18, thick=.003, flip=s > 0)
        ps.ribbon(m, "shirt", [sleeve(u, .95) + (-.004, 0, 0) for u in np.linspace(0, 1, 7)], [(-1, 0, 0)] * 7, .045)
    for face in (-1, 1):
        ps.ribbon(m, "shirt", [body(.5, v) + (face * .004, 0, 0) for v in np.linspace(.05, .98, 20)], [(face, 0, 0)] * 20, .032)
    ps.heads(m, "enamel_white", [body(.5, v) + (-.0065, 0, 0) for v in np.linspace(.12, .9, 6)], [(-1, 0, 0)] * 6, r=.007, height=.4)
    for s in (-1, 1):
        def collar(u, v, s=s):
            base = body(.5 + s * (.04 + .12 * u), .0)
            return base + np.array((-.0006 - .014 * v, -.055 * v * (1 - .5 * u), 0))
        ps.cloth(m, "shirt", collar, 4, 3, thick=.0025, flip=s > 0)
    for z in (z0 + .25 - .2, z0 + .25 + .2):
        for dx in (-1, 1):
            ps.timber(m, (x0 + dx * .006, top - .045, z), (x0 + dx * .012, top + .03, z), .012, .011, "wood", up=(1, 0, 0), chamfer=.002, ends="end_fresh")
        ps.lathe(m, "steel_worn", [(.009, 0), (.009, 1)], (x0 - .008, top - .002, z), (x0 + .008, top - .002, z), 8)


def boot(m):
    """A leather work boot left standing: lugged sole, creased vamp, laces loose."""
    def ring(z, hw, top_y, n=18):
        pts = []
        for i in range(n + 1):
            a = i / n * 2 * math.pi
            c, s = math.cos(a), math.sin(a)
            x = math.copysign(abs(c) ** .8, c) * hw
            mid, half = (top_y + .024) / 2, (top_y - .024) / 2
            y = mid + math.copysign(abs(s) ** (.75 if s > 0 else .35), s) * half
            pts.append((x, y, z))
        return pts
    stations = [(-.128, .012, .05), (-.12, .046, .098), (-.095, .056, .11), (-.05, .056, .112), (-.012, .054, .102), (.03, .056, .086), (.075, .058, .074),
                (.112, .052, .066), (.138, .036, .054), (.148, .008, .042)]
    ps.grid_part(m, "leather", np.array([ring(*s) for s in stations]), wrap=True)
    outline = [(z, hw) for z, hw, _ in stations]
    loop = [(-hw * 1.07 - .003, z * 1.03) for z, hw in outline] + [(hw * 1.07 + .003, z * 1.03) for z, hw in reversed(outline)]
    rows = []
    for y, k in ((.0, .97), (.006, 1.03), (.02, 1.05), (.028, .99)):
        ring_ = [(x * k, y, z * (1 + (k - 1) * .4)) for x, z in loop]
        rows.append(ring_ + ring_[:1])
    ps.grid_part(m, "rubber_s", np.array(rows), wrap=True)
    ps.end_cap(m, "rubber_s", (0, 0, .01), (0, -1, 0), [(x * .97, 0, z) for x, z in loop])
    # The shaft, creased over the ankle, open at the top with its lining and collar.
    def shaft(u, v):
        a = u * 2 * math.pi
        crease = .0045 * math.sin(v * 17 + math.sin(a * 2) * 1.6) * math.exp(-((v - .28) / .22) ** 2)
        rx, rz = .054 + crease + .004 * v, .058 + crease + .006 * v
        lean = .012 * v
        return np.array((math.cos(a) * rx, .095 + .155 * v - .012 * math.cos(a * 2) * v * v, -.066 - lean + math.sin(a) * rz))
    g = np.array([[shaft(i / 24, j / 12) for i in range(25)] for j in range(13)])
    ps.grid_part(m, "leather", g[:, ::-1], wrap=True)
    inner = g.copy()
    centre = inner.mean(axis=1, keepdims=True)
    inner = centre + (inner - centre) * np.array((.9, 1.0, .9))
    ps.grid_part(m, "webbing", inner[4:], wrap=True, density=.5)
    ps.tube(m, "leather", [shaft(i / 24, 1.0) for i in range(25)], .0075, 6)
    # Tongue and laces down the front.
    for k in range(4):
        z = -.012 + k * .026
        y = float(np.interp(z, [s[0] for s in stations], [s[2] for s in stations])) - .0035
        ps.disc(m, "iron_old", (-.022, y, z), (-.3, 1, .25), .0055, 8, inner=.0025, density=.3)
        ps.disc(m, "iron_old", (.022, y, z), (.3, 1, .25), .0055, 8, inner=.0025, density=.3)
        m.tube([(-.022, y + .001, z), (0, y + .009, z + .013), (.022, y + .001, z + .022)], .0028, "rope", 5)
    m.tube([(.028, .11, -.01), (.07, .06, .0), (.085, .008, .05), (.11, .006, .09)], .0028, "rope", 5)
    m.tube([(-.028, .11, -.01), (-.062, .08, -.03), (-.078, .007, -.02), (-.1, .006, .02)], .0028, "rope", 5)


def crate(m, centre, size=(.72, .32, .5)):
    """A nailed crate of rough boards with corner posts and end battens; its lid boards level at size[1]."""
    cx, cz = centre
    W, H, D = size
    rng = m.rng
    t = .018
    nails, normals = [], []
    for sx in (-1, 1):
        for sz in (-1, 1):
            ps.timber(m, (cx + sx * (W / 2 - .03), .0, cz + sz * (D / 2 - .03)), (cx + sx * (W / 2 - .03), H - t + .004, cz + sz * (D / 2 - .03)), .045, .045, "wood_dark", up=(0, 0, 1), ends="endgrain")
    for k, y in enumerate((.052, .156, .261)):
        h = .086
        for sz in (-1, 1):
            z = cz + sz * (D / 2 - t / 2)
            ps.timber(m, (cx - W / 2, y, z), (cx + W / 2, y + rng.uniform(-.003, .003), z), t, h, "wood", chamfer=.003, ends="end_fresh")
            for sx in (-1, 1):
                for dy in (-.022, .022):
                    nails.append((cx + sx * (W / 2 - .03), y + dy, z + sz * t / 2))
                    normals.append((0, 0, sz))
        for sx in (-1, 1):
            x = cx + sx * (W / 2 - t / 2)
            ps.timber(m, (x, y, cz - D / 2 + t), (x, y, cz + D / 2 - t), t, h, "wood", chamfer=.003, ends="end_fresh")
            for sz in (-1, 1):
                nails.append((x + sx * t / 2, y, cz + sz * (D / 2 - .03)))
                normals.append((sx, 0, 0))
    z = cz - D / 2
    for w in (.118, .13, .122, .116):
        ps.timber(m, (cx - W / 2 - rng.uniform(.0, .012), H - t / 2, z + w / 2), (cx + W / 2 + rng.uniform(.0, .012), H - t / 2, z + w / 2), w - .005, t, "wood", chamfer=.003, ends="end_fresh")
        for sx in (-1, 1):
            for dz in (-w * .25, w * .25):
                nails.append((cx + sx * (W / 2 - .03), H, z + w / 2 + dz))
                normals.append((0, 1, 0))
        z += w
    ps.timber(m, (cx - W / 2 + .03, .012, cz), (cx + W / 2 - .03, .012, cz), D - .06, .02, "wood_dark", chamfer=.002, ends=None)
    ps.heads(m, "iron_old", nails, normals, r=.0055)


def camp():
    m = Model("camp", tex=512, seed=101, tiled=True)
    rng = m.rng
    fire_pit(m)
    m.collide_post(0, 0, 0, 0, .75, 0, .2, "fire ring")
    # Log seats drawn up around the fire: bark still on in patches, the tops worn.
    for a, r in ((1.0, 1.55), (2.6, 1.6), (5.2, 1.55)):
        c = np.array((math.cos(a) * r, .212, math.sin(a) * r))
        d = np.array((math.sin(a) * .7, 0, -math.cos(a) * .7))
        grid = hq.round_log(m, c - d, c + d, .205, "yard_log", cap="end_old", sides=26, seg=.14, taper=.08, sweep=.008, wobble=.035)
        ps.bark_plates(m, grid, 8, mat="yard_bark", thick=(.007, .014), length=(.25, .8), around=(.8, 2.4), step=.09)
        for k in range(2):
            kz = c - d + 2 * d * rng.uniform(.2, .8)
            ka = rng.uniform(.15, 1.0)
            out = norm(np.cross(d, (0, 1, 0))) * math.cos(ka) * (1 if k else -1) + np.array((0, math.sin(ka), 0))
            ps.pole(m, kz + out * .17, kz + out * .235, rng.uniform(.028, .045), "yard_bark", sides=10, taper=.3, sweep=0, wobble=.08, caps=(False, True))
        m.collide_post(*(c - d)[[0, 2]], *(c + d)[[0, 2]], .23, 0, .44, "log seat")
    close = m.at((-2.5, 0, -1.8), .55)
    tent(m, 2.5, 2.0, 1.4)
    m.collide_box(0, 0, 1.0, 1.28, 0, 1.3, tag="tent")
    close()
    close = m.at((2.6, 0, -2.3), -.7)
    collapsed_tent(m, 2.6, 2.0, 1.35)
    m.collide_box(0, .5, .9, .8, 0, 1.1, tag="tent")
    close()
    # A cooler: its lid sat a little askew, a rope handle at one end.
    close = m.at((2.05, 0, 1.8), .3)
    m.box((0, .235, 0), (.74, .43, .42), "cooler_red", chamfer=.045)
    m.box((0, .457, 0), (.748, .016, .428), "rubber_s", chamfer=.004)
    m.box((0, .494, 0), (.78, .064, .46), "cooler_white", chamfer=.026)
    m.box((0, .531, 0), (.6, .014, .3), "cooler_white", chamfer=.006)
    for s in (-1, 1):
        m.tube([(s * .372, .36, -.09), (s * .42, .355, -.085), (s * .44, .31, 0), (s * .42, .355, .085), (s * .372, .36, .09)], .011, "steel_worn", 8)
        for z in (-.09, .09):
            m.box((s * .375, .362, z), (.012, .05, .036), "cooler_white", chamfer=.004)
        m.box((s * .2, .45, .222), (.05, .11, .016), "steel_worn", chamfer=.004)
        m.box((s * .2, .41, .226), (.062, .026, .022), "rubber_s", chamfer=.004)
        ps.heads(m, "iron_old", [(s * .2 + dx, .487, .231) for dx in (-.012, .012)], [(0, 0, 1)] * 2, r=.005)
    for z in (-.12, .12):
        ps.lathe(m, "iron_old", [(.008, 0), (.008, 1)], (z * 2.0 - .05, .466, -.222), (z * 2.0 + .05, .466, -.222), 10)
    ps.lathe(m, "rubber_s", [(.022, 0), (.024, .7), (.014, 1), (0, 1)], (.31, .06, .205), (.31, .06, .232), 14)
    close()
    m.collide_box(2.05, 1.8, .4, .24, 0, .52, yaw=.3, tag="cooler")
    # Rolled sleeping bag, strapped, dropped beside the fire.
    close = m.at((-1.25, 0, 1.55), 1.2)
    sleeping_bag(m)
    close()
    # A line between two braced posts, a shirt pegged to it.
    for p, brace in (((3.6, .1), (.8, .2)), ((3.55, 2.6), (.8, -.2))):
        ps.pole(m, (p[0], -.1, p[1]), (p[0] + .02, 2.05, p[1]), .048, "logwood", sides=14, sweep=.014, wobble=.05, seg=.3, cap="end_fresh")
        ps.pole(m, (p[0] + brace[0], -.015, p[1] + brace[1]), (p[0] + .055, 1.22, p[1]), .03, "logwood", sides=10, seg=.3, cap="end_fresh")
        m.lash((p[0] + .012, 1.21, p[1]), (0, 1, 0), .056, turns=4, width=.011, mat="rope")
        m.lash((p[0] + .02, 1.975, p[1]), (0, 1, 0), .049, turns=2, width=.009, mat="rope")
        m.collide_post(p[0], p[1], p[0], p[1], .07, 0, 2, "line post")
    ps.tube(m, "rope", [(3.62 - .05 * t, 1.98 - .1 * 4 * t * (1 - t), .1 + 2.5 * t) for t in np.linspace(0, 1, 28)], .0045, 5)
    shirt(m)
    # What was left: an enamel cup by the fire, a boot.
    ps.lathe(m, "enamel_white", [(0, .05), (.034, 0), (.039, .06), (.042, .97), (.0445, 1.0), (.042, 1.015), (.039, .99), (.036, .12), (0, .12)],
             (.95, .0, .5), (.95, .09, .5), 26, sharp=50)
    m.tube([(.989, .076, .5), (1.022, .07, .5), (1.03, .048, .5), (1.02, .026, .5), (.988, .02, .5)], .0055, "enamel_white", 8)
    ps.lathe(m, "iron_old", [(.0447, 0), (.0452, .5), (.0447, 1)], (.95, .0865, .5), (.95, .0915, .5), 26)
    close = m.at((-.9, 0, .55), 2.1)
    boot(m)
    close()
    # Jerry can on a crate by the standing tent.
    crate(m, (-1.15, -3.2))
    m.collide_box(-1.15, -3.2, .38, .27, 0, .34, tag="crate")
    m.hook("jerrycan", (-1.15, .32, -3.2))
    m.hook("lantern", (1.0, .44, -.9))
    m.radius = 7
    return m


def _trunk(m, a, b, r, peeled, seen, fresh):
    """One felled trunk in a stack. Those on the outside of the stack are round at arm's length and carry their limb stubs
    and loose bark; those buried in it only ever show their ends."""
    rng = m.rng
    a, b = np.asarray(a, float), np.asarray(b, float)
    m.density = 1.0 if seen else .5
    cap = "end_fresh" if fresh else "end_old"
    wood, rind = "yard_log", "yard_bark"
    grid = hq.round_log(m, a, b, r, wood if peeled else rind, cap=cap, sides=24 if seen else 20, seg=.68 if seen else 2.2,
                        taper=rng.uniform(.04, .13), sweep=.012 if seen else .006, wobble=.028, bevel=.02, cut_tilt=.06)
    m.density = 1.0
    if not seen:
        return
    if peeled:
        ps.bark_plates(m, grid, rng.randrange(1, 4), mat=rind, thick=(.008, .016), length=(.4, 1.5), around=(.5, 1.7), step=.11)
    else:
        ps.bark_plates(m, grid, 1, mat=rind, thick=(.008, .014), length=(.3, .8), around=(.5, 1.2), step=.1)
    z = norm(b - a)
    x, y, _ = frame_along(a, b)
    for _ in range(rng.randrange(0, 3)):
        along = a + (b - a) * rng.uniform(.15, .85)
        ka = rng.uniform(.2, 2.9)
        out = np.array((math.cos(ka), math.sin(ka), 0))
        out = norm(np.array((out[0], abs(out[1]), 0)) + z * rng.uniform(-.2, .5))
        kr = rng.uniform(.03, .055)
        hq.round_log(m, along + out * r * .72, along + out * (r + rng.uniform(.03, .1)), kr, wood if peeled else rind, cap=cap,
                     sides=10, seg=.3, taper=.35, sweep=0, wobble=.09, caps=(False, True), bevel=.007, cut_tilt=.3)


def stack(m, sx, sz, yaw, L, rows):
    """Trunks settle into the hollows of the row below, chained between tall stakes."""
    rng = m.rng
    close = m.at((sx, 0, sz), yaw)
    R = .27
    y = .24
    for row in range(rows):
        n = rows - row + 2
        for i in range(n):
            x = (i - (n - 1) / 2) * R * 2.0
            r = rng.uniform(.268, .305)      # every trunk bears on its neighbours: none hangs in the stack
            off = rng.uniform(-.55, .55)
            # No two trunks alike: some still in bark, some peeled and silvered, a few sawn lately.
            peeled = rng.random() < .38
            seen = i in (0, n - 1) or row == rows - 1
            _trunk(m, (x, y, -L / 2 + off), (x + rng.uniform(-.02, .02), y, L / 2 + off), r, peeled, seen, rng.random() < .3)
        y += R * 1.73
    half = (rows + 2) * R + .1
    for z in (-L * .3, L * .3):
        ps.pole(m, (-half - .12, .1, z), (half + .12, .1, z), .11, "logwood", sides=14, taper=.08, sweep=.01, seg=.8, cap="end_fresh")
        for s in (-1, 1):
            top = np.array((s * (half + .05), y * .92, z))
            foot = np.array((s * half, -.1, z))
            ps.pole(m, foot, top, .08, "logwood", sides=14, taper=.14, sweep=.014, wobble=.05, seg=.45, cap="end_fresh")
            # Three turns of wire rope round each stake head.
            axis = norm(top - foot)
            u, v, _ = frame_along(foot, top)
            at = foot + (top - foot) * ((y * .9 + .1) / (y * .92 + .1))
            ps.tube(m, "wire_rope", [at + axis * (k / 36 - .5) * .075 + (u * math.cos(k / 12 * 2 * math.pi) + v * math.sin(k / 12 * 2 * math.pi)) * .086
                                     for k in range(37)], .0105, 5)
        ps.tube(m, "wire_rope", [(-half - .05 + (2 * half + .1) * t, y * .9 - .02 * 4 * t * (1 - t), z + .086) for t in np.linspace(0, 1, 12)], .011, 5)
    m.collide_box(0, 0, half, L / 2, 0, y, tag="log stack")
    close()


def saw_blade(m, centre, R=.42, teeth=46):
    """A circular saw blade hung on a nail: hooked teeth, arbor hole, the plate gone to rust."""
    c = np.asarray(centre, float)
    outline = []
    for k in range(teeth):
        a = k / teeth * 2 * math.pi
        step = 2 * math.pi / teeth
        for da, rr in ((0, R * .935), (step * .12, R), (step * .32, R * .985), (step * .72, R * .925)):
            outline.append((math.cos(a + da) * rr, math.sin(a + da) * rr))
    n = len(outline)
    for face, z in ((1, .002), (-1, -.002)):
        verts = [c + (0, 0, z)] + [c + (x, y, z) for x, y in outline]
        faces = [(0, 1 + k, 1 + (k + 1) % n) if face > 0 else (0, 1 + (k + 1) % n, 1 + k) for k in range(n)]
        uv = [((p - c)[0], (p - c)[1]) for p in verts]
        m.add("rust_steel", verts, [(0, 0, face)] * len(verts), uv, faces, metres_per_uv=1, density=1.0 if face > 0 else .3)
    ring = [c + (x, y, .002) for x, y in outline] + [c + (outline[0][0], outline[0][1], .002)]
    back = [p - (0, 0, .004) for p in ring]
    ps.grid_part(m, "iron_old", np.array((back, ring)), density=.4)
    for rr, z in ((.055, .0035), (.19, .0028)):
        ps.disc(m, "iron_old", c + (0, 0, z), (0, 0, 1), rr, 30, inner=rr - .012, density=.5)
    m.bolt(c + (0, .0, .002), (0, 0, 1), .014, "iron_old")


def vise(m, at):
    """A bench vise bolted to the edge of the workbench: fixed and sliding jaws, screw and tommy bar."""
    c = np.asarray(at, float)
    m.box(c + (0, .012, 0), (.15, .024, .19), "iron_old", chamfer=.006)
    ps.lathe(m, "iron_old", [(.062, 0), (.058, .5), (.042, 1)], c + (0, .022, -.015), c + (0, .075, -.015), 20)
    for z, h in ((-.03, .085), (.055, .075)):
        m.box(c + (0, .066 + h / 2, z), (.11, h, .04), "iron_old", chamfer=.012)
        m.box(c + (0, .068 + h, z + (.022 if z < 0 else -.022)), (.125, .026, .008), "steel_worn", chamfer=.002)
    m.box(c + (0, .074, .03), (.052, .048, .17), "iron_old", chamfer=.008)
    ps.lathe(m, "steel_worn", [(.017, 0), (.019, .1), (.019, .9), (.015, 1), (0, 1)], c + (0, .074, .11), c + (0, .074, .165), 16)
    m.tube([c + (-.09, .07, .148), c + (.09, .082, .148)], .0075, "steel_worn", 8)
    for s, y in ((-1, .07), (1, .082)):
        ps.rock(m, c + (s * .093, y, .148), (.012, .012, .012), "steel_worn", n=3, rough=0, facets=0)
    for x, z in ((-.055, -.07), (.055, -.07), (-.055, .07), (.055, .07)):
        m.bolt(c + (x, .024, z), (0, 1, 0), .009, "iron_old")


def cable_reel(m):
    """A spool of wire rope on its side: flanges of two crossed layers of boards, bolted, a barrel of staves and the rope
    wound on it."""
    a, b = np.array((-1.2, .822, -6.6)), np.array((-.2, .822, -6.3))
    x, y, z = frame_along(a, b)
    length = float(np.linalg.norm(b - a))
    R = .82
    rng = m.rng
    for end, t0 in ((-1, .0), (1, length)):
        for layer in (0, 1):
            turn = layer * math.pi / 2 + .35
            ex, ey = x * math.cos(turn) + y * math.sin(turn), -x * math.sin(turn) + y * math.cos(turn)
            face = a + z * (t0 - end * .05 * layer)
            edges = np.linspace(-R, R, 8)
            for k in range(7):
                ss = np.linspace(edges[k] + .003, edges[k + 1] - .003, 5)
                lim = [math.sqrt(max(R * R - q * q, 4e-3)) + rng.uniform(-.006, .002) for q in ss]
                close = m.at(face)
                outline = [(q, -h) for q, h in zip(ss, lim)] + [(q, h) for q, h in zip(ss[::-1], lim[::-1])]
                hq.prism(m, outline[4:] + outline[:4], ex, ey, z * end, .049, mat="wood_dark")
                close()
        for k in range(8):
            ang = k / 8 * 2 * math.pi + .2
            off = (x * math.cos(ang) + y * math.sin(ang)) * .5
            outer = a + z * (.0 if end < 0 else length) + off
            m.bolt(outer, z * end, .018, "iron_old")
            m.bolt(a + z * (.1 if end < 0 else length - .1) + off, -z * end, .014, "iron_old")
        outer = a + z * t0
        ps.lathe(m, "rust_steel", [(.15, 0), (.145, 1), (.07, 1), (.062, 0)], outer, outer + z * end * .008, 24, sharp=30)
        ps.disc(m, "charred", outer + z * end * .004, z * end, .062, 20, density=.3)
    # Staves of the barrel, showing between the rope and the flanges.
    ps.lathe(m, "wood_dark", [(.43, 0), (.43, 1)], a + z * .1, b - z * .1, 28, grain_round=False)
    # The rope: turn by turn, a second layer begun and left off.
    inner = length - .2
    turns = int(inner / .034)
    profile = [(.43, 0.001)]
    for k in range(turns):
        u0 = k / turns
        r = .615 if k < turns * .62 else .565
        r += .006 * math.sin(k * 2.7)
        profile += [(r - .016, u0 + .06 / turns), (r - .003, u0 + .24 / turns), (r + .006, u0 + .5 / turns), (r - .003, u0 + .76 / turns), (r - .016, u0 + .94 / turns)]
    profile.append((.43, .999))
    ps.lathe(m, "wire_rope", profile, a + z * .1, b - z * .1, 30, sharp=75)
    # A loose end over the flange and along the ground.
    top = a + z * (.1 + inner * .3) + (0, .62, 0)
    side = norm(np.array((-z[2], 0, z[0])))
    m.tube([top, top + side * .42 + (0, -.14, 0), top + side * .66 + (0, -.55, 0), a + side * .8 + z * .2 + (0, -.805, 0),
            a + side * 1.15 + z * .6 + (0, -.806, 0), a + side * 1.2 + z * 1.15 + (0, -.806, 0)], .016, "wire_rope", 8)


def logstack():
    m = Model("logstack", tex=1024, seed=111, tiled=True)
    rng = m.rng
    stack(m, -5.5, -2.5, .1, 8.6, 5)
    stack(m, 5.2, -5.5, -.25, 7.4, 4)
    stack(m, 2.5, 6.5, .9, 6.8, 3)
    # Open-sided shed with a workbench.
    close = m.at((-3.5, 0, 6.5), 2.5)
    W, D, H = 3.1, 2.1, 2.8
    for sx in (-1, 0, 1):
        for sz in (-1, 1):
            h = H + sz * -.35
            ps.pole(m, (sx * W, -.1, sz * D), (sx * W, h + .02, sz * D), .09, "logwood", sides=16, taper=.12, sweep=.012, wobble=.04, seg=.6)
            m.collide_post(sx * W, sz * D, sx * W, sz * D, .1, 0, h, "shed post")
    for sz in (-1, 1):
        h = H + sz * -.35
        ps.pole(m, (-W - .3, h, sz * D), (W + .3, h, sz * D), .1, "logwood", sides=16, taper=.06, sweep=.012, seg=.8)
    ridge_at = lambda z: H + .08 - z * .35 / D
    nails, nail_n = [], []
    for x in np.arange(-W, W + .1, .78):
        ps.timber(m, (x, ridge_at(-D - .4) + .08, -D - .4), (x, ridge_at(D + .4) + .08, D + .4), .07, .12, "wood_dark", segs=3, warp=.006)
    # One sheet has torn free and lies against the post, bent over itself.
    def fallen(u, v):
        arch = max(0.0, math.sin(v * 2.6))
        return np.array((-W + 1.2 + (u - .5) * .9, .016 + arch * .55 + .009 * math.cos((u - .5) * .9 / .076 * 2 * math.pi) + .02 * u * v, D + .6 + v * 1.7 + .02 * math.sin(u * 9) * v))
    grid = np.array([[fallen(i / 40, j / 10) for i in range(41)] for j in range(11)])
    ps.grid_part(m, "tin", grid, flip=True)
    ps.grid_part(m, "tin", grid - np.array((0, .0016, 0)), density=.5)
    for i in range(7):
        if i == 2:
            continue
        x = -W - .35 + i * (2 * W + .7) / 7
        y0 = ridge_at(-D - .55) + .142 + i % 2 * .016
        y1 = ridge_at(D + .55) + .142 + i % 2 * .016
        ps.roof_sheet(m, (x, y0, -D - .55), (1, 0, 0), (0, y1 - y0, 2 * D + 1.1), (2 * W + .7) / 7 + .06, math.hypot(y1 - y0, 2 * D + 1.1), curl=.22 if i == 5 else 0.0, rows=6)
    # Back wall: weathered boards nailed to the posts, none quite level.
    for i in range(12):
        h = .25 + i * .205
        z = -D - .1 - (i % 2) * .012
        ps.timber(m, (-W - .08 - rng.uniform(0, .05), h + rng.uniform(-.006, .006), z), (W + .08 + rng.uniform(0, .05), h + rng.uniform(-.006, .006), z),
                  .025, rng.uniform(.19, .2), "wood", up=(0, 1, 0), chamfer=.004, segs=4, warp=.008)
        for x in (-W, 0, W):
            for dy in (-.05, .05):
                nails.append((x + rng.uniform(-.015, .015), h + dy, z + .0128))
                nail_n.append((0, 0, 1))
    for x in (-W * .5, W * .5):
        ps.timber(m, (x, .1, -D - .135), (x, 2.55, -D - .135), .09, .04, "wood_dark")
    m.collide_box(0, -D, W, .1, 0, 2.3, tag="shed wall")
    # The workbench: three thick planks on braced legs.
    for k, (w, dz) in enumerate(((.235, -.24), (.245, .002), (.23, .242))):
        ps.timber(m, (1.0 - 1.2 - rng.uniform(0, .02), .92, -D + .45 + dz), (1.0 + 1.2 + rng.uniform(0, .02), .92, -D + .45 + dz), w, .07, "wood", chamfer=.008, segs=3)
        for x in (-.1, 2.1):
            for q in (-.06, .06):
                nails.append((x, .955, -D + .45 + dz + q))
                nail_n.append((0, 1, 0))
    for x in (-.1, 2.1):
        for z in (-D + .15, -D + .75):
            ps.timber(m, (x, 0, z), (x, .885, z), .08, .08, "wood_dark", up=(0, 0, 1))
        ps.timber(m, (x, .84, -D + .15), (x, .84, -D + .75), .05, .09, "wood_dark", chamfer=.005)
    ps.timber(m, (-.1, .3, -D + .15), (2.1, .3, -D + .15), .06, .1, "wood_dark")
    ps.timber(m, (-.1, .34, -D + .12), (1.0, .84, -D + .12), .035, .08, "wood_dark", chamfer=.004)
    ps.heads(m, "iron_old", nails, nail_n, r=.007)
    m.collide_box(1.0, -D + .45, 1.22, .37, 0, .98, tag="workbench")
    vise(m, (.2, .955, -D + .62))
    m.hook("fuse", (1.2, 1.0, -D + .42))
    saw_blade(m, (-1.6, 1.33, -D - .07))
    close()
    # Drums, a reel of wire rope.
    for k, (x, z) in enumerate(((.6, 1.5), (1.25, 1.1), (.85, .7))):
        dents = [(rng.uniform(0, 6.3), rng.uniform(.15, .85), rng.uniform(.008, .022), rng.uniform(.18, .35), rng.uniform(.05, .12)) for _ in range(2 + k % 2)]
        ps.drum(m, (x, 0, z), dents=dents, sides=36, facing=(2.2, .4, -1.4)[k])
        m.collide_post(x, z, x, z, .3, 0, .9, "drum")
    cable_reel(m)
    m.collide_box(-.7, -6.45, .55, .85, 0, 1.6, yaw=.3, tag="cable reel")
    m.radius = 13
    return m


ASSETS = {"camp": (camp, None), "logstack": (logstack, None)}
