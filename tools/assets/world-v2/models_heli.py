"""The helicopter that comes for you at dawn (docs/game-design.md, "Four ways out": the helicopter).

A light utility helicopter in the shape of a Bell 206 JetRanger (Wikipedia's specification and photographs): a 9.5 m fuselage
with a rounded glazed nose, a four-seat cabin, the engine cowling behind the mast, a tapering tail boom with a stabiliser and a
swept fin, skids on two arched cross tubes, a two-bladed 10.16 m main rotor about 2.9 m up and a 1.65 m tail rotor on the left of
the fin. Painted as a civil rescue machine, white over red, long out in the weather.

Three assets, because both rotors turn: the body (its nose to +z, skids on the ground at y=0), the main rotor (about its mast,
y up, through the origin) and the tail rotor (about its own axle, along x, through the origin). Hooks on the body: rotor (the
hub), tail_rotor (its hub), door_left / door_right (where a player boards), beacon (the red light on the fin).

One painted material for the whole machine (recipes_small "livery"), its colours per part (parts_small.Livery), so the hull
stays one draw call and the game's door cutting (game/render/props/helicopter-cabin.ts) still works on one mesh.
"""
import math

import numpy as np

import parts_hq as hq
import parts_small as ps
from kit import Model, frame_along, norm

NOSE_Z = 4.0                       # the nose is 4 m ahead of the origin; distances below are from the nose, aft (dn)
# Fuselage stations: distance from the nose (m), half width, half height, centre height, squareness (superellipse exponent).
STATIONS = [
    (0.00, .06, .06, 1.08, 2.0),
    (0.18, .38, .36, 1.12, 2.1),
    (0.50, .58, .58, 1.2, 2.3),
    (1.00, .655, .72, 1.28, 2.5),
    (1.70, .67, .76, 1.31, 2.8),
    (2.90, .67, .76, 1.31, 2.8),
    (3.40, .63, .70, 1.34, 2.6),
    (3.90, .48, .52, 1.46, 2.3),
    (4.50, .29, .3, 1.56, 2.1),
    (5.40, .2, .21, 1.62, 2.0),
    (7.80, .14, .145, 1.7, 2.0),
    (9.08, .11, .115, 1.74, 2.0),
    (9.20, .02, .02, 1.74, 2.0),
]
MAST_DN = 2.62
HUB_Y = 2.88
TAIL_DN = 8.95

# Vertex colours over the livery recipe (white paint is linear .5): the target albedo divided by .5.
WHITE, RED, DARK, BLACK = (1.0, .98, .94), (.44, .045, .028), (.085, .09, .1), (.04, .04, .042)
VOID, METAL, BRIGHT, SOOT = (.022, .026, .03), (.34, .35, .36), (.6, .61, .63), (.05, .042, .035)

MAT = "livery"


def _station(dn):
    """The fuselage's section at dn: linear between stations (they are close enough that the skin reads smooth)."""
    s = STATIONS
    for a, b in zip(s, s[1:]):
        if a[0] <= dn <= b[0]:
            t = (dn - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * t for i in range(1, 5))
    return s[-1][1:]


def hull(dn, th, lift=0.0):
    """A point on the skin: dn aft of the nose, th round the section (0 to the right, pi/2 up), `lift` metres proud of it."""
    hx, hy, cy, n = _station(dn)
    c, s = math.cos(th), math.sin(th)
    x = math.copysign(abs(c) ** (2 / n), c) * (hx + lift)
    y = cy + math.copysign(abs(s) ** (2 / n), s) * (hy + lift)
    return np.array((x, y, NOSE_Z - dn))


def hull_normal(dn, th):
    e = 2e-3
    du = hull(min(dn + e, 9.2), th) - hull(max(dn - e, 0), th)
    dv = hull(dn, th + e) - hull(dn, th - e)
    n = norm(np.cross(du, dv))
    out = hull(dn, th) - np.array((0, _station(dn)[2], NOSE_Z - dn))
    return n if float(n @ out) >= 0 else -n


def outward(m, grid, centre=None, density=1.0, wrap=False, mat=MAT):
    """A lofted grid turned so its faces point away from `centre` (a point, or one per column)."""
    grid = np.asarray(grid, float)
    n = hq._grid_normals(grid, wrap_u=wrap)
    centre = grid.reshape(-1, 3).mean(axis=0) if centre is None else np.asarray(centre, float)
    flip = float(((grid - centre) * n).sum()) < 0
    ps.grid_part(m, mat, grid, flip=flip, normals=n, density=density, wrap=wrap)


def patch(m, dns, ths, lift=0.0, density=1.0, mat=MAT):
    """A piece of the skin over the stations `dns` and the angles `ths`: paint regions, windows."""
    grid = np.array([[hull(dn, th, lift) for dn in dns] for th in ths])
    normals = np.array([[hull_normal(dn, th) for dn in dns] for th in ths])
    flip = float((normals * hq._grid_normals(grid)).sum()) < 0
    ps.grid_part(m, mat, grid, flip=flip, normals=-normals if flip else normals, density=density)


def _samples(a, b, step):
    """Stations from a to b about `step` apart, keeping every section of the table so its shoulders stay crisp."""
    keys = [a] + [s[0] for s in STATIONS if a < s[0] < b] + [b]
    out = []
    for p, q in zip(keys, keys[1:]):
        out += list(np.linspace(p, q, max(1, int(math.ceil((q - p) / step))) + 1))[:-1]
    return out + [b]


def seam(m, path, width=.006, lift=.002):
    """A panel line: a thin dark strip laid along (dn, th) points on the skin."""
    pts, nrm = [], []
    for (a, b) in zip(path, path[1:]):
        for t in np.linspace(0, 1, 5)[:-1]:
            dn, th = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            pts.append(hull(dn, th, lift))
            nrm.append(hull_normal(dn, th))
    pts.append(hull(path[-1][0], path[-1][1], lift))
    nrm.append(hull_normal(*path[-1]))
    ps.ribbon(m, MAT, pts, nrm, width, density=.4)


def rivet_line(store, path, spacing=.065, offset=(0, 0)):
    """Collect rivet points along (dn, th) points on the skin, a row beside a panel line."""
    for a, b in zip(path, path[1:]):
        pa, pb = hull(*a), hull(*b)
        length = float(np.linalg.norm(pb - pa))
        k = max(1, int(length / spacing))
        for i in range(k):
            t = (i + .5) / k
            dn, th = a[0] + (b[0] - a[0]) * t + offset[0], a[1] + (b[1] - a[1]) * t + offset[1]
            store.append((dn, th))


def fin(m, root_le, tip_le, root_chord, tip_chord, thick):
    """A tapered, swept fin: an aerofoil section (chord aft of the leading edge) lofted from root to tip, its tip closed."""
    def f(u, v):
        th = u * 2 * math.pi
        c = root_chord + (tip_chord - root_chord) * v
        le = root_le + (tip_le - root_le) * v
        along = (1 - math.cos(th)) / 2           # 0 at the leading edge, 1 at the trailing edge
        half = thick * (1 - .6 * v) * math.sin(th) * (1 - along * .7)
        return np.array((half, le[1], le[2] - along * c))
    grid = np.array([[f(i / 24, j / 6) for i in range(25)] for j in range(7)])
    outward(m, grid)
    tip = grid[-1]
    ps.end_cap(m, MAT, tip.mean(axis=0), (0, float(np.sign(tip_le[1] - root_le[1])), 0), tip[:-1])


def cowling(m, sections, around=34):
    """The engine cowling: superellipse sections lofted, rounded between stations."""
    def at(k, t):
        a, b = sections[k], sections[k + 1]
        p0, p3 = sections[max(k - 1, 0)], sections[min(k + 2, len(sections) - 1)]
        out = []
        for i in range(1, 5):
            m1, m2 = (b[i] - p0[i]) / 2, (p3[i] - a[i]) / 2
            t2, t3 = t * t, t * t * t
            out.append((2 * t3 - 3 * t2 + 1) * a[i] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * b[i] + (t3 - t2) * m2)
        return (a[0] + (b[0] - a[0]) * t, *out)
    rows = []
    for k in range(len(sections) - 1):
        for t in np.linspace(0, 1, 5)[:-1]:
            rows.append(at(k, t))
    rows.append(sections[-1])
    def point(dn, hx, hy, cy, n, th):
        c, s = math.cos(th), math.sin(th)
        return np.array((math.copysign(abs(c) ** (2 / n), c) * hx, cy + math.copysign(abs(s) ** (2 / n), s) * hy, NOSE_Z - dn))
    ths = np.linspace(0, 2 * math.pi, around + 1)
    grid = np.array([[point(*r, th) for r in rows] for th in ths])
    centres = np.array([[0, r[3], NOSE_Z - r[0]] for r in rows])
    n = hq._grid_normals(grid)
    flip = float(((grid - centres[None]) * n).sum()) < 0
    ps.grid_part(m, MAT, grid, flip=flip, normals=n)
    return lambda dn, th, lift=0.0: point(dn, *[float(np.interp(dn, [r[0] for r in rows], [r[i] for r in rows])) + (lift if i < 3 else 0) for i in (1, 2, 3, 4)], th)


def body():
    m = Model("helicopter", tex=1024, seed=601, tiled=True)
    livery = ps.Livery(m, MAT, WHITE)
    tau = 2 * math.pi
    # --- Skin: white above the belt line, red below. The skin is closed: the nose and tail caps are the stations' near-zero
    # sections, and the paint pieces share their edges exactly.
    belt = math.radians(-12)
    for dn0, dn1, step, up, down in ((0.0, 1.6, .06, 30, 24), (1.6, 4.5, .14, 30, 24), (4.5, 9.2, .2, 16, 14)):
        dns = _samples(dn0, dn1, step)
        patch(m, dns, np.linspace(belt, math.pi - belt, up + 1))
        with livery(RED):
            patch(m, dns, np.linspace(math.pi - belt, tau + belt, down + 1))
    with livery(RED):
        ps.disc(m, MAT, (0, 1.08, NOSE_Z - .001), (0, 0, 1), .062, 20)
        ps.disc(m, MAT, (0, 1.74, NOSE_Z - 9.199), (0, 0, -1), .022, 12)
    # A dark stripe along the belt line, a thin white one under it.
    with livery(DARK):
        for th in (belt, math.pi - belt):
            patch(m, _samples(.3, 8.6, .18), np.linspace(th - .034, th + .034, 3), lift=.004, density=.6)
    for th in (belt - .08, math.pi - belt + .08):
        patch(m, _samples(.6, 4.4, .2), np.linspace(th - .012, th + .012, 2), lift=.004, density=.5)
    # --- Glazing: each window is a dark panel on the skin (the cabin behind it) with glass just over it.
    windows = [
        (.16, 1.3, math.radians(24), math.radians(156)),    # the windscreen, wrapping the nose top
        (.55, 1.05, math.radians(-26), math.radians(2)),    # small chin windows by the pedals
        (.55, 1.05, math.radians(178), math.radians(206)),
        (1.4, 2.15, math.radians(8), math.radians(62)),     # front door windows
        (1.4, 2.15, math.radians(118), math.radians(172)),
        (2.3, 3.05, math.radians(10), math.radians(60)),    # rear door windows
        (2.3, 3.05, math.radians(120), math.radians(170)),
    ]
    for dn0, dn1, th0, th1 in windows:
        big = dn1 - dn0 > 1
        nu, nv = (24, 22) if big else (14, 12)
        # The panel lies on the skin (fine rows, so no facet of the hull shows through it), the pane 2 cm proud of it.
        with livery(VOID):
            # The chin windows cross the belt line: their panel covers the stripes (lift .004).
            patch(m, np.linspace(dn0, dn1, nu), np.linspace(th0, th1, nv), lift=.0062 if dn1 < 1.2 else .0022, density=.5)
        patch(m, np.linspace(dn0 + .01, dn1 - .01, nu), np.linspace(th0 + .01, th1 - .01, nv), lift=.021, mat="glass")
    # Rubber glazing seals round the rear windows (the cockpit's are fitted in the game, with its wipers).
    with livery(BLACK):
        for dn0, dn1, th0, th1 in windows[5:]:
            loop = [(dn0 + (dn1 - dn0) * t, th0) for t in np.linspace(0, 1, 8)] + [(dn1, th0 + (th1 - th0) * t) for t in np.linspace(0, 1, 8)] \
                + [(dn1 + (dn0 - dn1) * t, th1) for t in np.linspace(0, 1, 8)] + [(dn0, th1 + (th0 - th1) * t) for t in np.linspace(0, 1, 8)]
            ps.tube(m, MAT, [hull(dn, th, .014) for dn, th in loop], .012, 5)
    # --- Door seams and frames: recessed gaps round the four doors, hinges at the front doors.
    with livery(BLACK):
        for th0, th1 in ((math.radians(-25), math.radians(68)), (math.radians(112), math.radians(205))):
            for dn in (1.3, 2.22, 3.15):
                ps.tube(m, MAT, [hull(dn, th0 + (th1 - th0) * t, .002) for t in np.linspace(0, 1, 14)], .0065, 4)
            for th in (th0, th1):
                ps.tube(m, MAT, [hull(dn, th, .002) for dn in np.linspace(1.3, 3.15, 16)], .0065, 4)
    # --- Panel lines and their rows of rivets: the nose moulding, the belly, the boom's joints, access hatches.
    lines = [
        [(1.3, math.radians(a)) for a in (156, 170, 200)],
        [(1.3, math.radians(a)) for a in (24, 10, -20)],
        [(3.45, math.radians(a)) for a in range(-12, 193, 17)],
        [(3.45, math.radians(a)) for a in range(192, 349, 17)],
        [(4.5, math.radians(a)) for a in range(-12, 349, 24)],
        [(6.15, math.radians(a)) for a in range(-12, 349, 30)],
        [(7.7, math.radians(a)) for a in range(-12, 349, 36)],
        [(dn, math.radians(90)) for dn in np.linspace(3.5, 4.5, 4)],
        [(dn, math.radians(-90)) for dn in np.linspace(1.0, 4.4, 10)],
        [(dn, math.radians(-52)) for dn in np.linspace(1.2, 3.4, 7)],
        [(dn, math.radians(232)) for dn in np.linspace(1.2, 3.4, 7)],
    ]
    for hatch_th in (math.radians(20), math.radians(160)):
        a, b = hatch_th - .22, hatch_th + .22
        lines.append([(3.6, a), (3.95, a), (3.95, b), (3.6, b), (3.6, a)])
    rivets = []
    with livery(DARK):
        for path in lines:
            seam(m, path)
    for path in lines:
        closed_ring = abs(path[0][0] - path[-1][0]) < 1e-6
        rivet_line(rivets, path, offset=(.03, 0) if closed_ring else (0, .05))
    for colour, upper in ((WHITE, True), (RED, False)):
        chosen = [(dn, th) for dn, th in rivets if (math.sin(th) > math.sin(belt)) == upper and dn < 9.0]
        with livery(colour):
            ps.heads(m, MAT, [hull(dn, th, .0004) for dn, th in chosen], [hull_normal(dn, th) for dn, th in chosen], r=.0062, height=.42)
    # Door handles in shallow wells.
    for th in (math.radians(-8), math.radians(188)):
        for dn in (2.05, 2.95):
            p = hull(dn, th, .004)
            with livery(BLACK):
                m.box(p, (.012, .05, .16), MAT, chamfer=.005)
            with livery(BRIGHT):
                ps.tube(m, MAT, [hull(dn - .06, th, .012), hull(dn - .045, th, .026), hull(dn + .045, th, .026), hull(dn + .06, th, .012)], .008, 6)
    # Fuel filler and static port.
    with livery(BRIGHT):
        ps.disc(m, MAT, hull(3.3, math.radians(14), .006), hull_normal(3.3, math.radians(14)), .045, 20)
    with livery(BLACK):
        ps.disc(m, MAT, hull(3.3, math.radians(14), .008), hull_normal(3.3, math.radians(14)), .028, 16)
    # --- Engine cowling on the roof behind the mast, with its seams, intake screens and the exhaust.
    roof = hull(2.6, math.pi / 2)[1]
    cowl = [(dn, hx, hy, roof + hy * .55, n) for dn, hx, hy, n in ((1.95, .03, .03, 2), (2.02, .24, .15, 2.3), (2.2, .4, .26, 2.6), (3.0, .44, .3, 2.8), (3.85, .385, .272, 2.6), (4.3, .22, .17, 2.2), (4.55, .02, .02, 2))]
    skin = cowling(m, cowl)
    for dn, hy, cy, face in ((cowl[0][0], cowl[0][2], cowl[0][3], 1), (cowl[-1][0], cowl[-1][2], cowl[-1][3], -1)):
        ps.disc(m, MAT, (0, cy, NOSE_Z - dn), (0, 0, face), hy * 1.35, 14)
    with livery(DARK):
        for dn in (2.55, 3.45, 4.0):
            ps.tube(m, MAT, [skin(dn, th, .001) for th in np.linspace(-.4, math.pi + .4, 26)], .005, 4)
        for th in (math.radians(52), math.radians(128)):
            ps.tube(m, MAT, [skin(dn, th, .001) for dn in np.linspace(2.2, 4.2, 18)], .005, 4)
    bolts, normals = [], []
    for dn in (2.55, 3.45, 4.0):
        for th in np.linspace(0, math.pi, 17):
            p = skin(dn + .03, th, .001)
            bolts.append(p)
            normals.append(norm(p - np.array((0, roof + .15, NOSE_Z - dn - .03))))
    ps.heads(m, MAT, bolts, normals, r=.0062, height=.42)
    for s in (-1, 1):
        th = 0.05 if s > 0 else math.pi - .05
        with livery(BLACK):
            face = skin(3.14, th)
            m.box((face[0], face[1] + .02, face[2]), (.03, .19, .56), MAT, chamfer=.012)
        with livery(METAL):
            for k in range(7):
                z = NOSE_Z - 2.9 - k * .08
                m.box((face[0] + s * .014, face[1] + .02, z), (.014, .165, .022), MAT, chamfer=.003)
            for y in (-.075, .115):
                m.box((face[0] + s * .016, face[1] + y, NOSE_Z - 3.14), (.016, .016, .56), MAT, chamfer=.004)
    stack = np.array((0, roof + .44, NOSE_Z - 4.05))
    lo, hi = stack + (0, -.14, 0), stack + (0, .1, -.12)
    with livery(SOOT):
        ps.lathe(m, MAT, [(.11, 0), (.118, .4), (.108, .96), (.116, .97), (.116, 1.0), (.096, 1.0), (.09, .7), (0, .7)], lo, hi, 26)
    # --- Mast, swashplate, pitch links and the hub's stub (the rotor itself is its own asset).
    mast = np.array((0, 0, NOSE_Z - MAST_DN))
    with livery(METAL):
        ps.lathe(m, MAT, [(.11, 0), (.1, .06), (.07, .1), (.07, .84), (.085, .86), (.085, .9), (.062, .92), (.062, 1), (0, 1)],
                 mast + (0, roof + .26, 0), mast + (0, HUB_Y - .08, 0), 22)
    with livery(DARK):
        ps.lathe(m, MAT, [(0, 0), (.19, 0), (.205, .2), (.205, .8), (.19, 1), (0, 1)], mast + (0, roof + .42, 0), mast + (0, roof + .485, 0), 28)
    for a in (0, 2.1, 4.2):
        p = mast + (math.cos(a) * .17, roof + .48, math.sin(a) * .17)
        with livery(BRIGHT):
            ps.tube(m, MAT, [p, p + (0, .26, 0)], .011, 8)
        with livery(DARK):
            for y in (.015, .245):
                ps.lathe(m, MAT, [(0, 0), (.022, .15), (.024, .5), (.022, .85), (0, 1)], p + (0, y - .025, 0), p + (0, y + .025, 0), 8)
    # --- Skids: two tubes on arched cross tubes, turned up in front, clamped and bolted, with a step bracket at each door.
    for s in (-1, 1):
        x = s * .95
        skid = [np.array((x, .34, NOSE_Z - .72)), np.array((x, .22, NOSE_Z - .84)), np.array((x, .12, NOSE_Z - .98)), np.array((x, .075, NOSE_Z - 1.15)),
                np.array((x, .07, NOSE_Z - 1.3)), np.array((x, .07, NOSE_Z - 3.55))]
        with livery(DARK):
            m.tube(skid, .04, MAT, 14)
        with livery(BLACK):
            ps.lathe(m, MAT, [(.042, 0), (.042, .7), (.03, 1), (0, 1)], (x, .07, NOSE_Z - 3.53), (x, .07, NOSE_Z - 3.62), 14)
            ps.lathe(m, MAT, [(0, 0), (.03, 0), (.042, .4), (.042, 1)], (x, .358, NOSE_Z - .7), (x, .32, NOSE_Z - .74), 14)
        for dn in (2.05, 2.95):
            with livery(METAL):
                m.box((x * .93, .26, NOSE_Z - dn), (.18, .03, .3), MAT, chamfer=.006)
            with livery(DARK):
                m.tube([np.array((x, .09, NOSE_Z - dn)), np.array((x * .93, .25, NOSE_Z - dn))], .018, MAT, 8)
    for dn in (1.55, 3.05):
        belly = hull(dn, -math.pi / 2)[1]
        z = NOSE_Z - dn
        cross = [np.array((-.95, .085, z)), np.array((-.86, .17, z)), np.array((-.75, belly - .05, z)), np.array((0, belly + .03, z)),
                 np.array((.75, belly - .05, z)), np.array((.86, .17, z)), np.array((.95, .085, z))]
        with livery(DARK):
            m.tube(cross, .044, MAT, 14)
        for s in (-1, 1):
            with livery(METAL):
                ps.lathe(m, MAT, [(.049, 0), (.052, .08), (.052, .92), (.049, 1)], (s * .95, .07, z - .045), (s * .95, .07, z + .045), 14)
                m.box((s * .56, belly - .035, z), (.11, .055, .14), MAT, chamfer=.012)
            for dz in (-.045, .045):
                m.bolt((s * .56, belly - .066, z + dz), (0, -1, 0), .011, MAT)
    # --- Tail: a stabiliser across the boom with small end plates, the drive shaft's cover, the swept fin above and below, the
    # tail rotor's gearbox.
    st = hull(7.0, 0)
    for s in (-1, 1):
        def wing(u, v, s=s):
            x = s * (.09 + .93 * u)
            a = v * 2 * math.pi
            along = (1 - math.cos(a)) / 2
            chord = .42 - .1 * u
            return np.array((x, st[1] - .02 + .03 * math.sin(a) * (1 - along * .75) + .015 * u, st[2] + .2 - along * chord - .03 * u))
        outward(m, np.array([[wing(i / 8, j / 20) for i in range(9)] for j in range(21)]))
        with livery(RED):
            y0, z0 = st[1] - .015, st[2]
            outline = [(-.2, -.13), (-.06, -.17), (.16, -.14), (.19, .04), (.12, .17), (-.08, .19), (-.19, .08)]
            close = m.at((s * 1.035, y0 + .01, z0))
            hq.prism(m, [(a, b) for a, b in outline], (0, 0, 1), (0, 1, 0), (s, 0, 0), .022, mat=MAT)
            close()
        with livery((.6, .02, .02) if s < 0 else (.02, .5, .12)):
            ps.lathe(m, MAT, [(.022, 0), (.02, .5), (.012, .85), (0, 1)], (s * 1.033, st[1] + .05, st[2] + .07), (s * 1.078, st[1] + .05, st[2] + .07), 10)
    cover_dn = np.linspace(4.45, 8.7, 22)
    grid = np.array([[hull(dn, math.pi / 2) + (math.cos(a) * .062, math.sin(a) * .058 - .012, 0) for dn in cover_dn] for a in np.linspace(0, math.pi, 9)])
    outward(m, grid, centre=np.array([hull(dn, math.pi / 2) - (0, .03, 0) for dn in cover_dn])[None])
    with livery(DARK):
        for dn in (5.2, 6.1, 7.0, 7.9):
            ps.tube(m, MAT, [hull(dn, math.pi / 2) + (math.cos(a) * .065, math.sin(a) * .061 - .012, 0) for a in np.linspace(0, math.pi, 9)], .004, 4)
    top_y = hull(TAIL_DN - .2, math.pi / 2)[1]
    bottom_y = hull(TAIL_DN - .2, -math.pi / 2)[1]
    low_tip = np.array((0, 1.12, NOSE_Z - TAIL_DN - .28))
    with livery(RED):
        fin(m, np.array((0, top_y - .06, NOSE_Z - TAIL_DN + .25)), np.array((0, 2.75, NOSE_Z - TAIL_DN - .3)), .8, .38, .05)
        fin(m, np.array((0, bottom_y + .06, NOSE_Z - TAIL_DN + .15)), low_tip + np.array((0, 0, .1)), .55, .28, .04)
    with livery(DARK):
        ps.tube(m, MAT, [low_tip, low_tip + np.array((0, -.02, -.18))], .012, 6)   # the tail skid
    gear = np.array((-.15, hull(TAIL_DN, math.pi / 2)[1] - .02, NOSE_Z - TAIL_DN))
    with livery(DARK):
        ps.lathe(m, MAT, [(0, 0), (.07, 0), (.095, .25), (.095, .75), (.075, 1), (0, 1)], (0, gear[1], gear[2]), gear, 20)
    with livery(METAL):
        m.cyl(gear, gear + np.array((-.09, 0, 0)), .03, MAT, 14)
        for a in range(6):
            ang = a / 6 * tau
            m.bolt(gear + np.array((-.002, math.cos(ang) * .055, math.sin(ang) * .055)), (-1, 0, 0), .009, MAT)
    beacon = np.array((0, 2.78, NOSE_Z - TAIL_DN - .36))
    with livery((.7, .02, .01)):
        ps.lathe(m, MAT, [(.032, 0), (.032, .45), (.024, .85), (0, 1)], beacon - (0, .03, 0), beacon + (0, .045, 0), 14)
    # --- Small things: a landing light under the nose and an antenna under the boom. Nothing stands on the glazing: a pitot tube
    # and a roof antenna there read as a rod stuck through the windscreen.
    with livery(BRIGHT):
        m.cyl(hull(.6, -math.pi / 2, -.03), hull(.6, -math.pi / 2, .05), .07, MAT, 18)
    p = hull(5.6, -math.pi / 2, -.01)
    with livery(DARK):
        ps.tube(m, MAT, [p, p + np.array((0, -.35, -.25))], .006, 5)
        m.box(p + (0, -.01, 0), (.03, .03, .09), MAT, chamfer=.008)
    # The registration on the boom, sprayed through a stencil.
    with livery(DARK):
        for s in (-1, 1):
            def at(x, y, s=s):
                dn = 5.75 + x * s
                hx, hy, cy, _ = _station(dn)
                a = math.asin(max(-.9, min(.9, y / hy)))
                th = a if s > 0 else math.pi - a
                return hull(dn, th, .0018), hull_normal(dn, th)
            ps.stencil(m, MAT, "ES-SAR", at, .15, weight=.15, density=.5, step=.03)
    # --- Hooks and collision.
    m.hook("rotor", (0, HUB_Y, NOSE_Z - MAST_DN))
    m.hook("tail_rotor", gear + np.array((-.1, 0, 0)))
    m.hook("door_left", hull(2.2, math.pi, .3) * np.array((1, 0, 1)) + np.array((0, .3, 0)))
    m.hook("door_right", hull(2.2, 0, .3) * np.array((1, 0, 1)) + np.array((0, .3, 0)))
    m.hook("beacon", beacon)
    m.collide_box(0, NOSE_Z - 2.0, .75, 2.0, 0, 2.1, tag="helicopter")
    m.collide_box(0, NOSE_Z - 6.4, .3, 2.8, 1.3, 2.0, tag="helicopter boom")
    m.radius = 7
    return m


def rotor():
    """The main rotor: a two-bladed teetering hub on the mast top, blades 5.08 m long with a slight droop at rest."""
    m = Model("helicopter_rotor", tex=256, seed=602, tiled=True)
    livery = ps.Livery(m, MAT, DARK)
    with livery(METAL):
        ps.lathe(m, MAT, [(0, 0), (.07, 0), (.085, .15), (.085, .85), (.06, 1), (0, 1)], (0, -.12, 0), (0, .12, 0), 22)
        for s in (-1, 1):
            root = np.array((s * .3, .02, 0))
            m.box(root + np.array((s * .08, 0, 0)), (.22, .08, .14), MAT, chamfer=.015)
            for dx in (.02, .14):
                for dz in (-.04, .04):
                    m.bolt(root + (s * dx, .04, dz), (0, 1, 0), .012, MAT)
    m.box((0, .02, 0), (.62, .1, .16), MAT, chamfer=.02)
    for s in (-1, 1):
        def blade(u, v, s=s):
            x = s * (.42 + (5.08 - .42) * u)
            a = v * 2 * math.pi
            chord, thick = .33, .036
            z = math.cos(a) * .5 * chord
            y = math.sin(a) * thick * .5 * (1 - abs(math.cos(a)) ** 3) - .06 * u ** 2
            return np.array((x, .02 + y, z))
        us = list(np.linspace(0, .9, 30)) + [.9, .945, .945, 1.0]
        for u0, u1, colour, n in ((0, .9, DARK, 30), (.9, .945, WHITE, 2), (.945, 1.0, RED, 3)):
            with livery(colour):
                grid = np.array([[blade(u0 + (u1 - u0) * i / n, j / 14) for i in range(n + 1)] for j in range(15)])
                outward(m, grid, centre=grid.mean(axis=0)[None])
        with livery(RED):
            tip = [blade(1.0, j / 14) for j in range(14)]
            ps.end_cap(m, MAT, np.mean(tip, axis=0), (s, 0, 0), tip)
    m.radius = 5.2
    return m


def tail_rotor():
    """The tail rotor about its axle (x): two blades of .82 m on a small hub."""
    m = Model("helicopter_tail_rotor", tex=256, seed=603, tiled=True)
    livery = ps.Livery(m, MAT, DARK)
    with livery(METAL):
        ps.lathe(m, MAT, [(0, 0), (.04, 0), (.05, .2), (.05, .8), (.035, 1), (0, 1)], (-.06, 0, 0), (.06, 0, 0), 18)
    for s in (-1, 1):
        def blade(u, v, s=s):
            r = .045 + .775 * u
            a = v * 2 * math.pi
            return np.array((math.sin(a) * .012 * (1 - abs(math.cos(a)) ** 3), s * r, math.cos(a) * .07))
        for u0, u1, colour, n in ((0, .87, DARK, 10), (.87, 1.0, RED, 3)):
            with livery(colour):
                grid = np.array([[blade(u0 + (u1 - u0) * i / n, j / 12) for i in range(n + 1)] for j in range(13)])
                outward(m, grid, centre=grid.mean(axis=0)[None])
        with livery(RED):
            tip = [blade(1.0, j / 12) for j in range(12)]
            ps.end_cap(m, MAT, np.mean(tip, axis=0), (0, s, 0), tip)
    m.radius = .9
    return m


ASSETS = {"helicopter": (body, None), "helicopter_rotor": (rotor, None), "helicopter_tail_rotor": (tail_rotor, None)}
