"""The five hiding places (docs/next-level.md section 1): things a person could crawl into, that belong in these woods.

Each carries three hooks the game reads: `enter` (where the hiker stands), `eye` (the camera inside) and `look` (what it faces).
What the player sees most is the view OUT from the eye, so the mouths and edges round it get the most work.
"""
import math

import numpy as np

import parts_hq as hq
from kit import Model
from parts_wild import Noise, fade, limb, root_mat, skin, stone


def _hooks(m, enter, eye, look):
    for name, p in (("enter", enter), ("eye", eye), ("look", look)):
        m.hook(name, p)


def hide_log():
    """A fallen oak, hollow from its torn end, 4.2 m along x and open at +x; the root plate stands up at the other end."""
    m = Model("hide_log", tex=512, seed=311, tiled=True)
    N = Noise(311)
    CY, R, BORE = .66, .72, .5
    TH = 132
    th = np.linspace(0, 2 * math.pi, TH + 1)
    c, s = np.cos(th), np.sin(th)             # angle in the (z, y) plane, 0 = +z
    # The torn mouth: long tongues of wood on top and at one side, a low lip to crawl over.
    jag = np.abs(((th * 9.7 + 1.6 * N(c * 3, s * 3, 5.0)) / math.pi) % 1 * 2 - 1) * .5 + np.abs(((th * 23.3 + 2.2 * N(c * 5, s * 5, 6.0)) / math.pi) % 1 * 2 - 1) * .3
    mouth = 1.86 + .2 * N(c * 1.6, s * 1.6, 3.0) + jag * (.16 + .22 * np.clip(N(c * 2.2, s * 2.2, 9.0) + .3, 0, 1)) - .24 * fade(-s, .3, 1)
    mouth[-1] = mouth[0]
    ROWS = 64
    t = np.linspace(0, 1, ROWS)[:, None]
    x = -2.0 + (mouth[None] + 2.0) * t
    # Oak: broad flutes that run the length, a flare into the roots, ridges the bark's own normal map is too small to give.
    flute = .05 * N(c * 2.0, s * 2.0, x * .35) + .02 * N(c * 5, s * 5, x * .8 + 7) + .012 * np.sin(th * 26 + 2.5 * N(x * 1.3, c * 2, s * 2))
    flare = .42 * fade(-x, .9, 2.05) * (1 + .5 * N(c * 2.4, s * 2.4, 40.0))
    r = R * (1 + flute) * (1 - .05 * t) + flare
    y = CY + s * r
    outer = np.stack((x, np.maximum(y, -.06 - .02 * np.abs(c)), c * r), -1)
    outer[:, -1] = outer[:, 0]
    axis = lambda g: g - np.stack((g[..., 0], np.full(g.shape[:2], CY), np.zeros(g.shape[:2])), -1)
    # Around first in the grid's columns: bark runs along x, so the scan's v follows the rows.
    girth = np.stack((np.broadcast_to(th * R, x.shape), x), -1)
    skin(m, "oakbark", outer, out=axis, wrap=True, uv=girth)
    # The bore: rot leaves long vertical fibres and pockets; it closes in a ragged back.
    BR = 44
    u = np.linspace(0, 1, BR)[:, None]
    back = -1.45
    bx = mouth[None] - .015 - (mouth[None] - .015 - back) * u
    shrink = 1 - .85 * fade(u, .86, 1.0)
    br = BORE * (1 + .10 * N(c * 1.7, s * 1.7, bx * .7 + 20) + .035 * N(c * 9, s * 9, bx * .9 + 5)) * shrink * (1 + .1 * fade(.12 - u, 0, .12))
    bore = np.stack((bx, CY + s * br, c * br), -1)
    bore[:, -1] = bore[:, 0]
    skin(m, "rotwood", bore, out=lambda g: -axis(g), wrap=True, uv=np.stack((np.broadcast_to(th * BORE, bx.shape), bx), -1))
    # The rim between them: sound wood torn in splinters.
    k = np.linspace(0, 1, 7)[:, None, None]
    a, b = outer[-1][None], bore[0][None]
    rim = a + (b - a) * k
    rim[..., 0] += np.sin(k[..., 0] * math.pi) * (.13 * N(c[None] * 11, s[None] * 11, k[..., 0] * 2.4) + .05 * N(c[None] * 26, s[None] * 26, k[..., 0] * 5))
    rim[:, -1] = rim[:, 0]
    skin(m, "wood_split", rim, out=lambda g: np.broadcast_to(np.array((1.0, 0, 0)), g.shape), wrap=True, turn=True)
    # Its floor: rot and blown leaves, spilling over the lip.
    fx, fz = np.meshgrid(np.linspace(-1.35, 2.75, 42), np.linspace(-1, 1, 15), indexing="ij")
    half = np.where(fx < 1.7, .40, .40 + .5 * fade(fx, 1.7, 2.5)) * (1 + (.16 * N(fx * 3.1, np.sign(fz) * 3.0, 61.0) + .1 * N(fx * 8, np.sign(fz) * 5.0, 62.0)) * fade(fx, 1.6, 2.0))
    drop = fade(fx, 1.75, 2.35)
    fy = (.265 + .035 * N(fx * 2.2, fz * 2, 60.0) - .05 * (1 - fz ** 2)) * (1 - drop) + drop * (.05 * (1 - fz ** 2) * (1 - fade(fx + .25 * N(fz * 2.5, 1.0, 63.0), 2.05, 2.6)) - .05)
    skin(m, "leaves", np.stack((fx, fy, fz * half), -1), out=lambda g: np.broadcast_to(np.array((0, 1.0, 0)), g.shape))
    root_mat(m, (-1.98, CY + .1, 0), (1, 0, 0), 1.18, .34, N, 80.0, roots=38)
    rng = m.rng
    # Two broken limbs on the trunk and one lying where it fell.
    limb(m, [(-.2, 1.2, .1), (-.05, 1.62, .22), (.22, 2.0, .3)], .15, .085, "bark", sides=12, cap="wood")
    limb(m, [(.95, .95, -.5), (1.12, 1.15, -.9), (1.45, 1.22, -1.32)], .11, .05, "bark", sides=10, cap="wood")
    limb(m, [(-1.1, .1, 1.0), (-.2, .09, 1.2), (.75, .06, 1.12), (1.5, .04, 1.32)], .10, .03, "bark", sides=10, cap="wood")
    # Bracket fungus in a run up the shaded side.
    for (fx0, a0, w) in ((.55, 2.62, .17), (.78, 2.4, .12), (.4, 2.35, .1), (-.5, .35, .13), (-.68, .55, .09)):
        rad = R * 1.0
        base = np.array((fx0, CY + math.sin(a0) * rad, math.cos(a0) * rad))
        dirn = np.array((0, 0, math.copysign(1, math.cos(a0))))
        q = np.linspace(0, math.pi, 13)
        layers = [(0.35, .016), (.8, .02), (1.0, .004), (.9, -.018), (.3, -.04)]
        g = np.array([[base + np.array((1.0, 0, 0)) * math.cos(a) * w * f + dirn * (math.sin(a) * w * f * .8 - .05) + np.array((0, h, 0)) for a in q] for f, h in layers])
        skin(m, "wood_fresh", g, out=base)
    m.collide_box(-.05, 0, 2.05, .66, 0, 1.36)
    m.collide_box(-2.15, 0, .28, 1.0, 0, 1.7)
    _hooks(m, (2.6, 0, 0), (.9, .55, 0), (3, .6, 0))
    m.radius = 3.0
    return m


def hide_boat():
    """A clinker rowing boat turned over for the winter, one gunwale on the ground and the other up on two trestles: open under +z."""
    m = Model("hide_boat", tex=512, seed=312, tiled=True)
    L, STRAKES = 4.2, 7
    # Lines, right way up: half-beam and depth at each station from the stem (-x) to the transom (+x).
    st = np.linspace(0, 1, 33)
    beam = .74 * np.clip(np.sin(np.clip(st * 1.22 + .02, 0, 1.24) * math.pi / 2), 0, 1) ** .72
    beam = np.where(st > .8, beam * (1 - .13 * ((st - .8) / .2) ** 2), beam) + .012
    depth = .50 + .16 * (1 - st) ** 3 + .035 * st ** 4                        # sheer: the stem stands higher
    keel_rise = .10 * np.clip(1 - st / .16, 0, 1) ** 2
    X = -L / 2 + L * st + -.0 * st
    tilt = math.radians(19)
    ct, sn = math.cos(tilt), math.sin(tilt)
    LOW = np.array((0.0, .015, -.70))

    def place(p):
        """From the boat's own frame (x along, y up from the gunwale line, z across) to upside down on its trestles."""
        p = np.asarray(p, float)
        y, z = -p[..., 1], p[..., 2]                           # turned over: what was down is up
        z0 = z + .74                                           # from the low gunwale
        return np.stack((p[..., 0], LOW[1] + z0 * sn + y * ct, LOW[2] + z0 * ct - y * sn), -1)

    def section(k, q, side, out=0.0):
        """A point on the hull at station k, q from the gunwale (0) to the keel (1), `out` metres off the planking."""
        a = q * math.pi / 2
        round_ = 1.0 / (1.15 + .5 * (1 - st[k]))
        z = beam[k] * np.cos(a) ** (round_ * 1.0)
        y = -(depth[k] - keel_rise[k]) * np.sin(a) ** .92
        nz, ny = np.cos(a), -np.sin(a)
        return np.stack((np.full_like(q, X[k]), y + ny * out, side * (z + nz * out)), -1)

    middle = place(np.array((0, -.2, 0.0)))
    away = lambda g: g - np.stack((g[..., 0], np.full(g.shape[:2], middle[1]), np.full(g.shape[:2], middle[2])), -1)
    into = lambda g: -away(g)
    q = np.linspace(0, .985, STRAKES + 1)
    T, LAP = .013, .028
    for side in (-1, 1):
        for i in range(STRAKES):
            # Each strake laps the one nearer the keel: its lower edge (towards the gunwale) stands a board's thickness proud.
            lo, hi = q[i], min(q[i + 1] + LAP, .995)
            w = np.linspace(lo, hi, 5)
            lift = np.interp(w, (lo, hi), (0.0, T * 1.05))
            mat = "boat_white" if i == 0 else "boat_green"
            outside = np.array([place(section(k, w, side, 0) + (section(k, w, side, 1) - section(k, w, side, 0)) * (T + (T - lift))[:, None]) for k in range(len(st))]).transpose(1, 0, 2)
            inside = np.array([place(section(k, w, side, 0) + (section(k, w, side, 1) - section(k, w, side, 0)) * (T - lift)[:, None]) for k in range(len(st))]).transpose(1, 0, 2)
            off = (m.rng.random() * 9, m.rng.random() * 9)
            skin(m, mat, outside, out=away, turn=True, off=off)
            skin(m, "wood_dark", inside, out=into, turn=True, off=off)
            for row in (0, -1):
                edge = np.stack((outside[row], inside[row]))
                d = outside[row].mean(0) - outside[2].mean(0)
                skin(m, mat if row == 0 else "wood_dark", edge, out=lambda g, d=d: np.broadcast_to(d, g.shape), turn=True, off=off, density=.4)
            # Copper rivets along the lap, one a hand's width.
            for k in range(2, len(st) - 1):
                p = place(section(k, np.array([lo + .012]), side, T * 2)[0])
                nrm = place(section(k, np.array([lo + .012]), side, 1)[0]) - place(section(k, np.array([lo + .012]), side, 0)[0])
                m.nail(p, nrm / np.linalg.norm(nrm), .0055, "steel")
    # Transom, stem post, keel, bilge runners.
    k = len(st) - 1
    ring = np.linspace(0, 1, 15)
    left, right = section(k, ring, -1, .012), section(k, ring[::-1], 1, .012)
    outline = place(np.vstack((left, right[1:])))
    hub = place(np.array((X[k], -.22, 0.0)))
    for dx, mat, sign in ((.012, "boat_green", 1), (-.016, "wood_dark", -1)):
        rings = np.stack([outline + (hub - outline) * f for f in (0, .35, .7, 1.0)]) + np.array((dx, 0, 0))
        skin(m, mat, rings, out=lambda g, sign=sign: np.broadcast_to(np.array((float(sign), 0, 0)), g.shape), uv=np.stack((rings[..., 1], rings[..., 2]), -1))
    keel = [place((X[j], -(depth[j] - keel_rise[j]) - .035, 0)) for j in range(2, len(st), 3)] + [place((X[-1] + .02, -depth[-1] - .035, 0))]
    up = place((0, -1, 0.0)) - place((0, 0, 0.0))
    m.sweep("boat_green", keel, .045, .085, tuple(up), .006)
    stem = [place((X[0] - .012, .03, 0)), place((X[0] - .02, -depth[0] * .5, 0)), place((X[1] - .02, -(depth[1] - keel_rise[1]) - .01, 0)), place((X[3], -(depth[3] - keel_rise[3]) - .04, 0))]
    m.sweep("boat_green", stem, .05, .075, (0, 0, 1), .006)
    for side in (-1, 1):
        rail = [place(section(j, np.array([.0]), side, .026)[0] + np.array((0, .004, 0))) for j in range(0, len(st), 2)]
        m.sweep("wood", rail, .034, .042, tuple(up), .006)
        inner = [place(section(j, np.array([.012]), side, -.022)[0]) for j in range(1, len(st), 2)]
        m.sweep("wood", inner, .026, .034, tuple(up), .005)
    # Steamed ribs, thwarts on their risers, bottom boards.
    for j in range(3, len(st) - 1, 3):
        rib = np.linspace(.03, .97, 12)
        path = [place(p) for p in section(j, rib, -1, -.008)] + [place(p) for p in section(j, rib[::-1], 1, -.008)]
        m.sweep("wood_dark", path, .034, .016, (1, 0, 0), .003)
    for side in (-1, 1):
        riser = [place(section(j, np.array([.30]), side, -.025)[0]) for j in range(4, len(st) - 2, 3)]
        m.sweep("wood_dark", riser, .03, .05, tuple(up), .004)
    for j, w in ((9, .24), (18, .26), (28, .3)):
        a, b = section(j, np.array([.27]), -1, -.03)[0], section(j, np.array([.27]), 1, -.03)[0]
        for o in (-.25, .25):
            m.plank(place(a + np.array((o * w, .0, 0))), place(b + np.array((o * w, .0, 0))), w / 2 - .004, .026, mat="boat_white", up=tuple(up), warp=.002, segs=1)
    # Trestles under the high gunwale: crossed poles lashed, a bearer from each back to the ground.
    for x in (-1.12, 1.2):
        k = int(round((x + L / 2) / L * (len(st) - 1)))
        g = place(section(k, np.array([0.0]), 1, .01)[0])
        top = np.array((x, g[1] - .062, g[2] - .02))
        hq.round_log(m, top + (0, -.0, -.42), top + (0, .0, .22), .045, "bark", sides=12, sweep=.004)
        for sx in (-1, 1):
            foot = np.array((x + sx * .30, -.03, top[2] + .02))
            head = np.array((x - sx * .07, top[1] + .10 - .0, top[2] + .02 + sx * .036))
            hq.round_log(m, foot, head, .036, "bark", sides=11, sweep=.006)
        m.lash((x, top[1] - .02, top[2] + .02), (0, 0, 1), .07, 5, .016, "rope")
    # Oars shoved under the low side, a coil of rope and a bailer left on the trestle side.
    for z, x0 in ((-.98, -1.6), (-1.09, -1.45)):
        hq.round_log(m, (x0, .035, z), (x0 + 2.25, .035, z + .05), .023, "wood", sides=10, sweep=.004, taper=.0)
        m.box((x0 + 2.5, .034, z + .055), (.56, .018, .13), "boat_white", chamfer=.006)
    coil = [(1.72 + math.cos(a) * (.17 + .012 * math.sin(a * 3.3)), .016 + .022 * a / 6.28 * .8, 1.02 + math.sin(a) * (.17 - .006 * a / 6.28)) for a in np.linspace(0, 6.28 * 3.6, 80)]
    m.tube(coil, .013, "rope", 7)
    m.collide_box(0, -.62, 2.1, .30, 0, .9)
    m.collide_box(0, -.1, 2.0, .30, .55, 1.1)
    for x in (-1.12, 1.2):
        m.collide_box(x, .62, .16, .12, 0, .7)
    _hooks(m, (0, 0, 1.5), (0, .36, .1), (0, .36, 3))
    m.radius = 2.8
    return m


def hide_locker():
    """A works locker: folded sheet steel, two louvred doors that open on a dark inside. The view out is through the louvres."""
    m = Model("hide_locker", tex=512, seed=313, tiled=True)
    W, D, H, T = 1.1, .62, 2.0, .012
    hw, hd = W / 2, D / 2
    FLOOR = .11
    rng = m.rng
    # Plinth and feet, floor, back, sides, top: each its own folded sheet, outside and inside skins.
    for x in (-hw + .03, hw - .03):
        for z in (-hd + .03, hd - .03):
            m.box((x, FLOOR / 2, z), (.045, FLOOR, .045), "steel", chamfer=.004)
    N = Noise(313)

    def panel(o, a, b, na, nb, nrm, mat, dent=.006, seed=0.0):
        """A sheet from corner o along a and b, dented a little, facing nrm."""
        o, a, b, nrm = (np.asarray(v, float) for v in (o, a, b, nrm))
        s, t = np.meshgrid(np.linspace(0, 1, na), np.linspace(0, 1, nb))
        edge = np.clip(np.minimum(np.minimum(s, 1 - s), np.minimum(t, 1 - t)) * 8, 0, 1)
        bulge = dent * N(s * 2.2 + seed, t * 3.1, seed) * edge
        g = o + s[..., None] * a + t[..., None] * b + bulge[..., None] * nrm
        skin(m, mat, g, out=lambda q: np.broadcast_to(nrm, q.shape), uv=np.stack((s * np.linalg.norm(a), t * np.linalg.norm(b)), -1))

    y0, h = FLOOR, H - FLOOR
    for sx in (-1, 1):
        panel((sx * hw, y0, -hd), (0, 0, D), (0, h, 0), 9, 21, (sx, 0, 0), "locker", .01, 3.0 + sx)
        panel((sx * (hw - T), y0, -hd), (0, 0, D), (0, h, 0), 9, 21, (-sx, 0, 0), "locker_in", .004, 5.0 + sx)
        m.box((sx * (hw - T / 2), y0 + h / 2, hd - .001), (T, h, .003), "locker", chamfer=.001)
        # Stamped vents near the top of each side.
        for i in range(5):
            m.box((sx * (hw + .001), 1.74 + i * .028, -.02), (.008, .009, .2), "steel", chamfer=.003)
    panel((-hw, y0, -hd), (W, 0, 0), (0, h, 0), 13, 21, (0, 0, -1), "locker", .01, 11.0)
    panel((-hw + T, y0, -hd + T), (W - 2 * T, 0, 0), (0, h, 0), 13, 21, (0, 0, 1), "locker_in", .004, 13.0)
    m.box((0, H + .004, .004), (W + .024, .018, D + .024), "locker", chamfer=.006)
    m.box((0, H - .012, 0), (W - 2 * T, .012, D - .02), "locker_in", chamfer=.002)
    m.box((0, FLOOR + .006, 0), (W - .004, .014, D - .004), "locker_in", chamfer=.003)
    # Front frame.
    FZ = hd
    m.box((0, H - .03, FZ - .008), (W - .004, .05, .02), "locker", chamfer=.003)
    m.box((0, FLOOR + .03, FZ - .008), (W - .004, .05, .02), "locker", chamfer=.003)
    # Doors: folded stiles and rails, louvres pressed at eye height and at the foot, a flat panel between.
    DW, gap = hw - .012, .004
    y_lo, y_hi = FLOOR + .058, H - .058
    LOUVRES = ((1.40, 1.76), (.26, .48))
    for sx in (-1, 1):
        x0, x1 = (gap, DW) if sx > 0 else (-DW, -gap)
        xc, w = (x0 + x1) / 2, x1 - x0
        for x in (x0 + .032, x1 - .032):
            m.box((x, (y_lo + y_hi) / 2, FZ + .006), (.064, y_hi - y_lo, .022), "locker", chamfer=.004)
        spans, y = [], y_lo
        for a, b in sorted(LOUVRES):
            spans.append((y, a))
            y = b
        spans.append((y, y_hi))
        for a, b in spans:
            panel((x0 + .06, a, FZ + .013), (w - .12, 0, 0), (0, b - a, 0), 7, max(3, int((b - a) / .12)), (0, 0, 1), "locker", .005, 20.0 + sx + a)
            panel((x0 + .06, a, FZ + .001), (w - .12, 0, 0), (0, b - a, 0), 5, max(3, int((b - a) / .2)), (0, 0, -1), "locker_in", .002, 30.0 + sx + a)
            for ye in (a, b):
                m.box((xc, ye, FZ + .007), (w - .12, .004, .014), "locker", chamfer=.001)
        for a, b in LOUVRES:
            n = int(round((b - a) / .045))
            for i in range(n):
                yc = a + (i + .5) * (b - a) / n
                # A slat 30 mm deep leaning down and out at 38 degrees: 24 mm of daylight between it and the next.
                lean = np.array((0, -math.sin(math.radians(38)), math.cos(math.radians(38))))
                p = np.array((xc, yc, FZ + .007))
                m.beam(p - (w / 2 - .055, 0, 0), p + (w / 2 - .055, 0, 0), .030, .0022, "locker", up=tuple(np.cross(lean, (1, 0, 0)) * -1), chamfer=.0008)
        # Hinges on the outer edge.
        for y in (.42, 1.05, 1.68):
            m.cyl((sx * (hw - .003), y - .045, FZ + .012), (sx * (hw - .003), y + .045, FZ + .012), .0085, "steel", 10)
    # A dented enamel number plate, the lever handle and its rods, a hasp with an open padlock.
    m.box((-.28, 1.27, FZ + .0165), (.13, .055, .002), "steel_bare", chamfer=.001)
    for x in (-.335, -.225):
        m.bolt((x, 1.27, FZ + .0175), (0, 0, 1), .0035)
    m.cyl((.045, 1.06, FZ + .016), (.045, 1.06, FZ + .026), .026, "steel_bare", 16)
    m.tube([(.045, 1.06, FZ + .03), (.045, 1.06, FZ + .05), (.052, 1.02, FZ + .056), (.058, .93, FZ + .05)], .0075, "steel_bare", 10)
    m.cyl((.045, 1.06, FZ + .012), (.045, 1.06, FZ + .034), .0095, "steel", 10)
    for a, b in ((1.09, 1.92), (.17, 1.03)):
        m.cyl((.022, a, FZ - .006), (.022, b, FZ - .006), .0045, "steel", 8)
    # Inside: a shelf at the back above head height, a rail with a coat hook, an oil tin on the shelf.
    m.box((0, 1.86, -.13), (W - 2 * T - .002, .012, .32), "locker_in", chamfer=.003)
    m.cyl((-hw + T, 1.8, -.12), (hw - T, 1.8, -.12), .009, "steel_bare", 10)
    m.tube([(.36, 1.8, -.12), (.36, 1.77, -.12), (.36, 1.74, -.10), (.36, 1.735, -.075), (.36, 1.76, -.06)], .003, "steel_bare", 6)
    m.collide_box(0, 0, hw, hd + .02, 0, H)
    _hooks(m, (0, 0, .95), (0, 1.56, 0), (0, 1.5, 3))
    m.radius = 1.3
    return m


def _bank(m, half_x, z0, z1, height, seed, hole=None, step=.16, mat="turf", foot=.5):
    """A turf bank: `height(x, z)` in metres over a rectangle, roughened, its outer edge set under the ground."""
    N = Noise(seed)
    nx, nz = int(2 * half_x / step) + 1, int((z1 - z0) / step) + 1
    x, z = np.meshgrid(np.linspace(-half_x, half_x, nx), np.linspace(z0, z1, nz))
    h = height(x, z)
    rough = .06 * N(x * 1.3, z * 1.3, seed * .1) + .025 * N(x * 4.5, z * 4.5, seed * .3)
    y = h + rough * fade(h, .02, .4) - .05 * (1 - fade(h, 0, .12))
    grid = np.stack((x, y, z), -1)
    # The turf is laid along the slope, outwards from the middle: seen from straight above (x, z) a steep side drew its texture down in streaks.
    def along(axis, of):
        step_ = np.sqrt(np.diff(of, axis=axis) ** 2 + np.diff(h, axis=axis) ** 2)
        run = np.concatenate((np.zeros_like(np.take(h, [0], axis)), np.cumsum(step_, axis)), axis)
        return run - np.take(run, [h.shape[axis] // 2], axis)
    skin(m, mat, grid, out=lambda g: np.broadcast_to(np.array((0, 1.0, 0)), g.shape), uv=np.stack((along(1, x), -along(0, z)), -1), keep=hole)
    return lambda px, pz: float(height(np.array(px), np.array(pz)))


def hide_cellar():
    """A root cellar dug into its own mound: fieldstone face, timber lintel, a plank door left ajar, crocks and a potato bin inside."""
    m = Model("hide_cellar", tex=512, seed=314, tiled=True)
    rng = m.rng
    N = Noise(314)
    FACE, DW, DH, IN = 1.80, .47, 1.72, .98
    # Mound over the vault: steep at the sides, trailing off behind, cut by the stone face.
    def height(x, z):
        side = np.clip(1 - (np.abs(x) / 2.75) ** 2.5, 0, 1) ** .8
        back = np.clip(1 - np.clip((-z - .2) / 2.75, 0, 1) ** 2.2, 0, 1) ** .8
        return 2.32 * side * back
    _bank(m, 3.0, -3.1, FACE - .16, height, 314)
    top = lambda x: 2.46 - .26 * np.abs(x) ** 1.7 - .02 * np.cos(x * 9)
    for sx in (-1, 1):
        X, K = np.meshgrid(np.linspace(1.86, 3.0, 13), np.linspace(0, 1, 9))
        h0 = height(X, np.full_like(X, FACE - .16))
        y = h0 * (1 - K) ** 1.25 + .05 * N(X * 2.4, K * 3, sx * 2.0) * fade(h0 * (1 - K), .05, .5) - .07 * fade(K, .8, 1)
        z = FACE - .17 + K * (.12 + 1.0 * np.clip((X - 1.95) / .5, 0, 1))
        skin(m, "turf", np.stack((sx * X, y, z), -1), out=lambda q: np.broadcast_to(np.array((sx * .4, 1.0, .4)), q.shape), uv=np.stack((X, K * 1.5), -1))
    # The face, built round the doorway: two piers and the wall over the lintel, all one displaced run of stone.
    hm = hq.height_map("fieldstone")
    med = np.median(hm)

    def wall(x0, x1, lo, hi, z, sign, depth=.05, seed=(0, 0), mat="stone"):
        nx, ny = max(3, int((x1 - x0) / .036)), max(3, int(2.0 / .036))
        X = np.linspace(x0, x1, nx)[None]
        tt = np.linspace(0, 1, ny)[:, None]
        lo_, hi_ = lo(X) if callable(lo) else np.full_like(X, lo), hi(X) if callable(hi) else np.full_like(X, hi)
        Y = lo_ + (hi_ - lo_) * tt
        X = np.broadcast_to(X, Y.shape)
        rel = np.clip((hq.sample_height(hm, (X + seed[0]) / 2.2, (Y + seed[1]) / 2.2) - med) * 2.2 + .5, 0, 1)
        g = np.stack((X, Y, np.broadcast_to(z, Y.shape) + sign * rel * depth), -1)
        skin(m, mat, g, out=lambda q: np.broadcast_to(np.array((0, 0, float(sign))), q.shape), uv=np.stack((X, Y), -1), off=seed)
    LINTEL = DH + .17
    wall(-2.05, -DW, -.04, lambda x: np.minimum(top(x), 9), FACE, 1)
    wall(DW, 2.05, -.04, lambda x: np.minimum(top(x), 9), FACE, 1)
    wall(-DW, DW, LINTEL, lambda x: top(x), FACE, 1)
    # Reveals of the doorway and the ends of the face.
    for sx in (-1, 1):
        for x, dirn, z0, z1, hi in ((sx * DW, -sx, 1.36, FACE + .02, DH + .02), (sx * 2.05, sx, FACE - .45, FACE + .02, float(top(np.array(2.05))))):
            hq.masonry_face(m, (x, -.04, z0 if dirn < 0 else z1), (0, 0, 1) if dirn < 0 else (0, 0, -1), (0, 1, 0), z1 - z0, hi + .04, .03, "stone", out=(dirn, 0, 0), off=(rng.random() * 9, rng.random() * 9))
    # Coping: flat stones laid along the curve of the top.
    x = -2.1
    while x < 2.08:
        w = rng.uniform(.26, .44)
        xc = x + w / 2
        slope = (float(top(np.array(xc + .1))) - float(top(np.array(xc - .1)))) / .2
        stone(m, (xc, float(top(np.array(xc))) + .02, FACE - .06), (w * 1.04, rng.uniform(.09, .13), .46), "rock", yaw=rng.uniform(-.05, .05), tilt=(rng.uniform(-.05, .05), math.atan(slope)), square=.74, rough=.09, n=6)
        x += w * .96
    # Timber: lintel, jamb posts, a sill stone.
    m.beam((-DW - .24, DH + .08, FACE - .06), (DW + .24, DH + .08, FACE - .06), .28, .18, "wood_dark", chamfer=.018, segs=3, warp=.006)
    m.beam((-DW - .12, DH + .08, 1.44), (DW + .12, DH + .08, 1.44), .2, .16, "wood_dark", chamfer=.014)
    for sx in (-1, 1):
        m.beam((sx * (DW - .035), .0, FACE - .10), (sx * (DW - .035), DH, FACE - .10), .11, .075, "wood_dark", up=(0, 0, 1), chamfer=.008)
    for sx in (-1, 1):
        m.beam((sx * (DW + .015), .02, FACE + .035), (sx * (DW + .015), DH + .0, FACE + .035), .13, .05, "wood_dark", up=(0, 0, 1), chamfer=.006, segs=2, warp=.004)
        m.beam((sx * (DW + .01), .02, 1.375), (sx * (DW + .01), DH + .06, 1.375), .13, .05, "wood_dark", up=(0, 0, -1), chamfer=.006)
    stone(m, (0, .015, FACE + .05), (1.15, .11, .42), "rock", square=.82, rough=.05, n=9)
    # Inside: stone sides, a boarded vault on hooped ribs, a back wall, an earth floor.
    Z0, Z1, SPR = -1.62, 1.42, 1.12
    for sx in (-1, 1):
        hq.masonry_face(m, (sx * IN, -.03, Z0 if sx < 0 else Z1), (0, 0, 1) if sx < 0 else (0, 0, -1), (0, 1, 0), Z1 - Z0, SPR + .05, .035, "stone", step=.05, out=(-sx, 0, 0), off=(rng.random() * 9, rng.random() * 9))
        # Inner side of the front wall beside the door.
        hq.masonry_face(m, (sx * IN if sx > 0 else -DW, -.03, 1.40), (-1, 0, 0), (0, 1, 0), IN - DW, 1.95, .02, "stone", step=.06, out=(0, 0, -1), off=(rng.random() * 9, rng.random() * 9))
    arch = lambda a, r=1.0: (math.cos(a) * IN * r, SPR + math.sin(a) * .86 * r)
    hq.masonry_face(m, (-IN, -.03, Z0), (1, 0, 0), (0, 1, 0), 2 * IN, 2.1, .035, "stone", step=.05, out=(0, 0, 1), off=(2.3, 4.1))
    boards = 15
    for i in range(boards):
        a0, a1 = math.pi * i / boards, math.pi * (i + 1) / boards
        am = (a0 + a1) / 2
        px, py = arch(am, 1.012)
        nx, ny = math.cos(am) * .86, math.sin(am)
        w = math.dist(arch(a0), arch(a1))
        m.plank((px, py, Z0 - .02), (px, py, Z1 + .06), w - .003, .026, mat="wood_dark", up=(-nx, -ny, 0), warp=.004, segs=3)
    for z in (-1.1, -.1, .9):
        m.sweep("wood_dark", [(*arch(a, .962), z) for a in np.linspace(0, math.pi, 15)], .07, .05, (0, 0, 1), .008)
        for sx in (-1, 1):
            m.beam((sx * IN * .955, 0, z), (sx * IN * .955, SPR + .02, z), .07, .07, "wood_dark", chamfer=.008)
    gx, gz = np.meshgrid(np.linspace(-1.02, 1.02, 13), np.linspace(Z0 - .02, 2.35, 25))
    out_ = fade(gz, 1.7, 2.35)
    gy = (.022 + .018 * N(gx * 2.5, gz * 2.5, 4.0)) * (1 - out_) - .03 * out_
    skin(m, "leaves", np.stack((gx * (1 - .35 * fade(gz, 1.3, 1.6) * (1 - fade(gz, 1.75, 2.0))), gy, gz), -1), out=lambda g: np.broadcast_to(np.array((0, 1.0, 0)), g.shape), uv=np.stack((gx, -gz), -1))
    # Door: ledged and braced, on strap hinges, dragged open against the face.
    a = math.radians(108)
    hinge = np.array((-DW + .02, 0, FACE + .078))
    along, outw = np.array((math.cos(a), 0, math.sin(a))), np.array((-math.sin(a), 0, math.cos(a)))
    n, dw = 6, 2 * DW - .05
    for i in range(n):
        p = hinge + along * (i + .5) * dw / n
        m.plank(p + (0, .05 + rng.uniform(0, .015), 0), p + (0, DH - .02 - rng.uniform(0, .02), 0), dw / n - .004, .03, "wood", tuple(outw), .004, 3)
    for y in (.3, 1.38):
        m.plank(hinge + along * .03 + outw * -.027 + (0, y, 0), hinge + along * (dw - .03) + outw * -.027 + (0, y, 0), .12, .026, "wood_dark", tuple(-outw), .002, 1)
        m.box(hinge + along * .29 + outw * .018 + (0, y, 0), (.58, .05, .006), "steel", yaw=-a, chamfer=.002)
        m.cyl(hinge + outw * .012 + (0, y - .045, 0) - along * .012, hinge + outw * .012 + (0, y + .045, 0) - along * .012, .013, "steel", 10)
        for s_ in (.08, .26, .44):
            m.bolt(hinge + along * s_ + outw * .0215 + (0, y, 0), tuple(outw), .007)
    m.plank(hinge + along * .08 + outw * -.027 + (0, .37, 0), hinge + along * (dw - .1) + outw * -.027 + (0, 1.31, 0), .1, .026, "wood_dark", tuple(-outw), .002, 1)
    ring = hinge + along * (dw - .09) + outw * .02 + (0, .98, 0)
    m.tube([ring + (0, .05, 0) - outw * .012, ring + outw * .035 + (0, .03, 0), ring + outw * .035 + (0, -.05, 0), ring + (0, -.07, 0) - outw * .012], .007, "steel", 8)
    # What was stored: a shelf of crocks, a bin of split boards, sacks slumped in the corner.
    for y in (.72, 1.12):
        m.plank((-IN + .16, y, -1.52), (-IN + .16, y, .55), .26, .03, "wood", (0, 1, 0), .004, 3)
        for z in (-1.05, -.05):
            m.beam((-IN + .02, y - .045, z), (-IN + .28, y - .045, z), .05, .06, "wood_dark")
    for z, r, h, y in ((-1.3, .085, .2, .735), (-1.02, .07, .16, .735), (-.7, .09, .23, .735), (-.33, .065, .14, .735), (-1.2, .06, .13, 1.135), (-.9, .075, .17, 1.135), (.25, .07, .15, 1.135)):
        c = np.array((-IN + .17 + rng.uniform(-.02, .02), y, z))
        m.lathe([(0, 0), (r * .8, 0), (r, .22), (r * 1.02, .55), (r * .78, .84), (r * .72, .9), (r * .82, 1), (r * .66, 1), (r * .62, .8), (0, .78)], c, c + (0, h, 0), "crock", 16)
    for i, y in enumerate((.09, .23, .37)):
        m.plank((.28, y, -1.5), (.28, y, -.55), .13, .022, "wood", (-1, 0, 0), .004, 2)
        m.plank((.28, y, -.54), (IN + .0, y, -.54), .13, .022, "wood", (0, 0, 1), .004, 2)
    for z in (-1.46, -.58):
        m.beam((.305, 0, z), (.305, .46, z), .05, .05, "wood_dark")
    bx, bz = np.meshgrid(np.linspace(.29, IN, 12), np.linspace(-1.58, -.56, 15))
    skin(m, "leaves", np.stack((bx, .24 + .1 * N(bx * 3, bz * 3, 8.0) + .05 * N(bx * 11, bz * 11, 9.0), bz), -1), out=lambda g: np.broadcast_to(np.array((0, 1.0, 0)), g.shape))
    # Loose stones and a root or two at the foot of the face.
    for x, z, w in ((-1.5, 2.02, .3), (-1.15, 2.1, .18), (1.62, 1.98, .34), (1.2, 2.12, .16), (2.12, 1.7, .4), (-2.2, 1.62, .36)):
        stone(m, (x, w * .18, z), (w, w * .62, w * .8), "rock", yaw=rng.uniform(0, 6), square=.4, rough=.16, n=7)
    m.collide_box(-1.5, 0, 1.03, 1.82, 0, 2.2)
    m.collide_box(1.5, 0, 1.03, 1.82, 0, 2.2)
    m.collide_box(0, -.45, .6, 2.1, 0, 2.3)
    m.collide_box(0, 1.6, .5, .25, 1.75, 2.45)
    _hooks(m, (0, 0, 2.3), (0, 1.25, .6), (0, 1.2, 4))
    m.radius = 3.6
    return m


def hide_culvert():
    """A storm drain under a bank: spun concrete pipe between two cast headwalls, silted along its floor, barred at the far end."""
    m = Model("hide_culvert", tex=512, seed=315, tiled=True)
    rng = m.rng
    N = Noise(315)
    R, WALL, CY, ZE = .55, .11, .52, 1.5
    corners = [math.atan2(y, x) % (2 * math.pi) for x in (1.3, -1.3) for y in (1.72 - CY, -CY - .12)]
    th = np.array(sorted(set(np.linspace(0, 2 * math.pi, 57)) | set(corners)))
    c, s = np.cos(th), np.sin(th)
    # Three lengths of pipe, each a hair out of line, so the joints show inside.
    for i in range(3):
        z = np.linspace(-ZE + i * 1.0 + .004, -ZE + (i + 1) * 1.0 - .004, 9)[:, None]
        ox, oy = rng.uniform(-.008, .008), rng.uniform(-.007, .007)
        r = R + .004 * N(c * 4, s * 4, z * 3 + i * 9)
        r = r + .012 * (fade(np.abs(z - z.mean()), .47, .496))
        g = np.stack((ox + c * r, CY + oy + s * r, np.broadcast_to(z, r.shape)), -1)
        g[:, -1] = g[:, 0]
        skin(m, "concrete_cast", g, out=lambda q: np.stack((-q[..., 0], CY - q[..., 1], np.zeros(q.shape[:2])), -1), wrap=True, uv=np.stack((np.broadcast_to(th * R, r.shape), np.broadcast_to(z, r.shape)), -1))
    for z in (-.5, .5):
        # Dark packing in each joint.
        ring = np.stack([np.stack((c * (R + .012), CY + s * (R + .012), np.full_like(c, z + d)), -1) for d in (-.02, .02)])
        skin(m, "void", ring, out=lambda q: np.stack((-q[..., 0], CY - q[..., 1], np.zeros(q.shape[:2])), -1), wrap=True)
    HW, HT, HD = 1.3, 1.72, .24
    for sign in (1, -1):
        zf, zb = sign * (ZE + .02), sign * (ZE + .02 - HD)
        # The face as rings from the bore to the rectangle: formwork boards show in the scan, the edge of the bore is chamfered.
        k = np.linspace(0, 1, 7)
        reach = np.minimum(HW / np.maximum(np.abs(c), 1e-6), np.where(s > 0, (HT - CY) / np.maximum(s, 1e-6), (CY + .12) / np.maximum(-s, 1e-6)))
        rows = [np.stack((c * (R + .0), CY + s * (R + .0), np.full_like(c, zf - sign * .03)), -1), np.stack((c * (R + .026), CY + s * (R + .026), np.full_like(c, zf)), -1)]
        for f in k[1:]:
            rr = (R + .026) + (reach - R - .026) * f
            x_, y_ = c * rr, CY + s * rr
            rows.append(np.stack((x_, y_, zf + sign * .003 * N(x_ * 3, y_ * 3, sign * 5.0)), -1))
        g = np.array(rows)
        g[:, -1] = g[:, 0]
        skin(m, "concrete_cast", g, out=lambda q, sign=sign: np.broadcast_to(np.array((0, 0, float(sign))), q.shape), uv=np.stack((g[..., 0], g[..., 1]), -1), wrap=True)
        for sx in (-1, 1):
            m.box((sx * (HW - .012), HT / 2 - .04, (zf + zb) / 2 - sign * .004), (.03, HT + .12, HD), "concrete_cast", chamfer=.006)
        m.box((0, HT + .05, (zf + zb) / 2 - sign * .0), (2 * HW + .1, .13, HD + .1), "concrete_cast", chamfer=.022)
        # Back of the headwall over the bank.
        m.box((0, HT - .16, zb), (2 * HW - .02, .34, .012), "concrete_cast", chamfer=.003)
        # Wing walls: they fall away and splay out.
        for sx in (-1, 1):
            a0 = np.array((sx * (HW - .10), 0, zf - sign * .16))
            d = np.array((sx * .80, 0, sign * .60))
            nrm = np.array((-sx * .60, 0, sign * .80))
            for off_, face in ((0.0, 1), (-.16, -1)):
                S, Tt = np.meshgrid(np.linspace(0, 1.35, 12), np.linspace(0, 1, 9))
                h = 1.55 - .82 * S
                p = a0 + S[..., None] * d + nrm * off_ + np.stack((np.zeros_like(S), -.1 + (h + .1) * Tt, np.zeros_like(S)), -1)
                skin(m, "concrete_cast", p, out=lambda q, face=face: np.broadcast_to(nrm * face, q.shape), uv=np.stack((S, h * Tt), -1))
            S = np.linspace(0, 1.35, 12)
            cap = np.stack([a0 + S[:, None] * d + nrm * o + np.stack((np.zeros_like(S), 1.55 - .82 * S + .012, np.zeros_like(S)), -1) for o in (.02, -.18)])
            skin(m, "concrete_cast", cap, out=lambda q: np.broadcast_to(np.array((0, 1.0, 0)), q.shape))
            end = a0 + 1.35 * d
            for y in (0,):
                e = np.array([[end + nrm * o + np.array((0, yy, 0)) for o in (.02, -.18)] for yy in np.linspace(-.1, 1.55 - .82 * 1.35 + .012, 4)])
                skin(m, "concrete_cast", e, out=lambda q: np.broadcast_to(d, q.shape))
    # The bank it carries, higher in the middle, spilling round the wing walls.
    def height(x, z):
        across = np.clip(1 - np.clip((np.abs(x) - .9) / 2.6, 0, 1) ** 1.5, 0, 1) ** 1.4
        return (1.74 + .16 * np.cos(np.clip(z, -1.3, 1.3))) * across
    _bank(m, 3.7, -1.32, 1.32, height, 316)
    for sign in (1, -1):
        # Its shoulders beside the headwall, down to the wing wall's end.
        X, K = np.meshgrid(np.linspace(1.24, 3.7, 17), np.linspace(0, 1, 9))
        for sx in (-1, 1):
            h0 = height(X, np.full_like(X, 1.32))
            y = h0 * (1 - K) ** 1.15 + .04 * N(X * 2.2, K * 3, sign * 3 + sx) * fade(h0 * (1 - K), .05, .5) - .06 * fade(K, .8, 1)
            reach = .05 + np.clip((X - 1.24) / 1.0, 0, 1) * .75
            z = sign * (1.32 + K * reach * (1.0 + .25 * N(X, 2.0, sx)))
            skin(m, "turf", np.stack((sx * X, y, z), -1), out=lambda q: np.broadcast_to(np.array((0, 1.0, 0)), q.shape), uv=np.stack((X, K * 1.6), -1))
    # Silt and leaves along the bottom, fanning out of the mouth.
    X, Z = np.meshgrid(np.linspace(-1, 1, 15), np.linspace(-1.55, 2.65, 43))
    spread = (.30 + .6 * fade(Z, 1.35, 2.4)) * (1 + (.2 * N(Z * 2.6, np.sign(X) * 3.0, 71.0) + .1 * N(Z * 7, np.sign(X) * 3.0, 72.0)) * fade(Z, 1.5, 1.9))
    y = np.where(Z < 1.5, .055 + .03 * N(X * 1.5, Z * 2, 2.0) + .035 * X ** 2, .055 * (1 - fade(Z, 1.5, 2.6)) + .02 * N(X * 2, Z * 2, 2.0) * (1 - fade(Z, 2.0, 2.6)) - .03 * fade(Z, 2.2, 2.65)) - .05 * fade(np.abs(X), .82, 1.0)
    skin(m, "leaves", np.stack((X * spread, y, Z), -1), out=lambda q: np.broadcast_to(np.array((0, 1.0, 0)), q.shape), uv=np.stack((X * spread, -Z), -1))
    # Bars at the far end, one bent aside, set in a flat ring.
    zb = -ZE - .01
    for i, x in enumerate((-.38, -.23, -.08, .08, .23, .38)):
        h = math.sqrt(R ** 2 - x ** 2)
        bend = .05 if i == 2 else 0
        m.tube([(x, CY - h - .03, zb), (x + bend, CY - .1, zb), (x + bend * 1.2, CY + .1, zb), (x, CY + h + .03, zb)], .011, "steel_bare", 9)
    for y in (CY - .2, CY + .24):
        h = math.sqrt(R ** 2 - (y - CY) ** 2)
        m.tube([(-h - .03, y, zb - .013), (h + .03, y, zb - .013)], .011, "steel_bare", 9)
    # Riprap at the outfall, a branch washed against it.
    for x, z, w in ((-.95, 2.3, .34), (-.62, 2.62, .22), (.9, 2.36, .3), (1.2, 2.05, .24), (.66, 2.72, .18), (-1.32, 2.0, .28), (.42, 2.95, .14)):
        stone(m, (x, w * .16, z), (w, w * .6, w * .78), "rock", yaw=rng.uniform(0, 6), square=.4, rough=.17, n=7)
    limb(m, [(-1.25, .1, 2.42), (-.7, .2, 2.35), (-.2, .13, 2.55), (.5, .06, 2.5)], .035, .012, "bark", sides=8, cap="wood")
    for sx in (-1, 1):
        m.collide_box(sx * 1.55, 0, .98, 1.5, 0, 1.6)
        m.collide_box(sx * 1.7, 1.75, .5, .25, 0, .9)
        m.collide_box(sx * 1.7, -1.75, .5, .25, 0, .9)
    m.collide_box(0, 0, .6, 1.52, 1.07, 1.95)
    m.collide_box(0, -.3, .58, 1.2, 0, 1.1)
    _hooks(m, (0, 0, 2.2), (0, .55, .5), (0, .5, 4))
    m.radius = 3.9
    return m


ASSETS = {
    "hide_log": (hide_log, None), "hide_boat": (hide_boat, None), "hide_locker": (hide_locker, None),
    "hide_cellar": (hide_cellar, None), "hide_culvert": (hide_culvert, None),
}
