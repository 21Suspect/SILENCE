"""Close-up parts shared by the chapel, hut, lookout and mast (tiled.py): lapped clapboards, squared timbers with drying
checks, concrete blocks in real courses, rounded stones, angle iron, and batched nail and bolt heads.

Every part emits metric UVs (metres_per_uv=1, grain along v) from a random place in the scan, so neighbours never repeat in
step; every face is wound to agree with its normal, because the materials are double-sided and flip the normal of a back face.
"""
import math

import numpy as np

from kit import frame_along, norm


def add(m, mat, verts, normals, uvs, faces, mpu=1, density=1.0):
    """m.add with every face wound to agree with its normals."""
    V = np.asarray(verts, float)
    N = np.asarray(normals, float)
    out = []
    for f in faces:
        a, b, c = V[f[0]], V[f[1]], V[f[2]]
        cr = np.cross(b - a, c - a)
        if len(f) > 3 and np.linalg.norm(cr) < 1e-12:
            cr = np.cross(c - a, V[f[3]] - a)
        out.append(tuple(f) if cr @ N[list(f)].sum(axis=0) >= 0 else tuple(reversed(f)))
    m.add(mat, V, N, uvs, out, metres_per_uv=mpu, density=density)


class Mesh:
    """Collects faces of one part (one atlas island) before adding them."""

    def __init__(self):
        self.v, self.n, self.uv, self.f = [], [], [], []

    def face(self, pts, normals, uvs):
        base = len(self.v)
        self.v += [np.asarray(p, float) for p in pts]
        if np.ndim(normals) == 1:
            normals = [normals] * len(pts)
        self.n += [np.asarray(q, float) for q in normals]
        self.uv += [tuple(q) for q in uvs]
        self.f.append(tuple(range(base, base + len(pts))))

    def emit(self, m, mat, density=1.0, mpu=1):
        if self.f:
            add(m, mat, self.v, self.n, self.uv, self.f, mpu=mpu, density=density)


# ----------------------------------------------------------------------------------------------------------------- fixings
def heads(m, items, r=.006, mat="iron", proud=.45, density=.6):
    """Nail heads, batched into one part: [(point on the surface, its normal)]. Six triangles each."""
    g = Mesh()
    for p, n in items:
        p, n = np.asarray(p, float), norm(n)
        x, y, _ = frame_along(p, p + n)
        rim = [p + n * r * .08 + (x * math.cos(a) + y * math.sin(a)) * r for a in np.arange(6) * math.pi / 3]
        c = p + n * r * proud
        for i in range(6):
            j = (i + 1) % 6
            g.face([c, rim[i], rim[j]], [n, norm(n + (rim[i] - p) / r), norm(n + (rim[j] - p) / r)], [(.5, .5), (.9, .5), (.5, .9)])
    g.emit(m, mat, density, mpu=2 * r)


def bolts(m, items, r=.011, mat="iron", density=.6):
    """Hex bolt heads with their sides, batched: [(point, normal)]."""
    g = Mesh()
    for p, n in items:
        p, n = np.asarray(p, float), norm(n)
        x, y, _ = frame_along(p, p + n)
        angs = np.arange(6) * math.pi / 3 + .3
        low = [p + (x * math.cos(a) + y * math.sin(a)) * r for a in angs]
        top = [q + n * r * .8 for q in low]
        for i in range(6):
            j = (i + 1) % 6
            side = norm((low[i] + low[j]) / 2 - p)
            g.face([low[i], low[j], top[j], top[i]], side, [(0, 0), (1, 0), (1, .8), (0, .8)])
            g.face([p + n * r * .8, top[i], top[j]], n, [(.5, .5), (1, .5), (.5, 1)])
    g.emit(m, mat, density, mpu=r)


# ------------------------------------------------------------------------------------------------------------------ sweeps
def poly_sweep(m, mat, a, b, poly, up=(0, 1, 0), caps=None, offset=None, density=1.0):
    """A straight prism of a 2D cross-section `poly` [(x, y)] (metres across / up in the member's frame) from a to b, flat
    shaded: angle iron, mouldings, straps. `caps` is a list of index tuples triangulating the section."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b, up)
    L = float(np.linalg.norm(b - a))
    rng = m.rng
    ou, ov = offset if offset is not None else (rng.random() * 9, rng.random() * 9)
    g = Mesh()
    n = len(poly)
    centre = np.mean(np.asarray(poly, float), axis=0)
    u = 0.0
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    for i in range(n):
        p0, p1 = np.asarray(poly[i], float), np.asarray(poly[(i + 1) % n], float)
        e = p1 - p0
        w = float(np.linalg.norm(e))
        if w < 1e-9:
            continue
        nn = np.array((e[1], -e[0])) / w * (1 if area > 0 else -1)
        nrm = x * nn[0] + y * nn[1]
        q = [a + x * p0[0] + y * p0[1], a + x * p1[0] + y * p1[1], b + x * p1[0] + y * p1[1], b + x * p0[0] + y * p0[1]]
        g.face(q, nrm, [(ou + u, ov), (ou + u + w, ov), (ou + u + w, ov + L), (ou + u, ov + L)])
        u += w
    for end, p, s in ((0, a, -1), (1, b, 1)):
        for face in caps or []:
            pts = [p + x * poly[k][0] + y * poly[k][1] for k in face]
            g.face(pts, z * s, [(ou + u + .02 + poly[k][0], ov + end * .05 + poly[k][1]) for k in face])
    g.emit(m, mat, density)


def angle(m, a, b, f=.045, t=.005, mat="girder", up=(0, 1, 0), turn=0, density=.6):
    """Angle iron: an L section of flange `f`. `turn` rotates the L about the member by quarter turns."""
    poly = [(0, 0), (f, 0), (f, t), (t, t), (t, f), (0, f)]
    c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][turn % 4]
    poly = [(x * c - y * s - f / 3 * (c - s), x * s + y * c - f / 3 * (s + c)) for x, y in poly]
    poly_sweep(m, mat, a, b, poly, up, caps=[(0, 1, 2, 3), (3, 4, 5, 0)], density=density)


def timber(m, a, b, w, h=None, mat="wood", up=(0, 1, 0), ch=None, checks=1, wobble=.004, seg=.45, caps=(True, True),
           cap="endgrain", density=1.0, twist=0.0):
    """A squared, weathered timber: rounded arrises, a slightly wandering section and drying checks - V grooves that open and
    close along the grain - on its faces. End grain on its sawn ends."""
    if mat == "wood_grey" and cap == "endgrain":
        cap = "endgrain_grey"
    h = w if h is None else h
    rng = m.rng
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b, up)
    L = float(np.linalg.norm(b - a))
    ch = min(.012, .14 * min(w, h)) if ch is None else ch
    hw, hh = w / 2, h / 2
    n = max(2, int(math.ceil(L / seg)) + 1)
    ss = np.linspace(0, L, n)
    # faces: top, right, bottom, left as (start, end, outward normal) in the section plane, clockwise from the top left.
    faces = [((-hw + ch, hh), (hw - ch, hh), (0, 1)), ((hw, hh - ch), (hw, -hh + ch), (1, 0)),
             ((hw - ch, -hh), (-hw + ch, -hh), (0, -1)), ((-hw, -hh + ch), (-hw, hh - ch), (-1, 0))]
    grooves = []
    for k in range(int(checks)):
        face = rng.randrange(4)
        width = w if face in (0, 2) else h
        if width < .05 or L < .25:
            continue
        span = rng.uniform(.25, .8) * L
        s0 = rng.uniform(-.1 * L, L - span * .8)
        grooves.append(dict(face=face, q=rng.uniform(.3, .7), half=min(.007, width * .06) * rng.uniform(.6, 1.2),
                            depth=min(.018, width * .14) * rng.uniform(.5, 1.0), s0=s0, s1=s0 + span, wander=rng.uniform(.004, .012), ph=rng.random() * 6))
    bend = (rng.uniform(-1, 1) * wobble, rng.uniform(-1, 1) * wobble)
    wob = [(rng.uniform(2, 5), rng.random() * 6) for _ in range(2)]

    def centre(s):
        t = s / L
        dx = bend[0] * math.sin(math.pi * t) + wobble * .5 * math.sin(wob[0][0] * s + wob[0][1])
        dy = bend[1] * math.sin(math.pi * t) + wobble * .5 * math.sin(wob[1][0] * s + wob[1][1])
        return a + z * s + x * dx + y * dy

    def rot(s, p):
        c, sn = math.cos(twist * s / L), math.sin(twist * s / L)
        return (p[0] * c - p[1] * sn, p[0] * sn + p[1] * c)

    def section(s):
        """The closed ring at s as a list of (2D point, 2D normal, u) with smooth chamfers and flat faces."""
        ring, u = [], 0.0
        for i, (p0, p1, nn) in enumerate(faces):
            p0, p1, nn = np.asarray(p0, float), np.asarray(p1, float), np.asarray(nn, float)
            fl = float(np.linalg.norm(p1 - p0))
            pts = [(0.0, p0, nn)]
            for gr in [g for g in grooves if g["face"] == i]:
                t = (s - gr["s0"]) / (gr["s1"] - gr["s0"])
                d = gr["depth"] * max(0.0, math.sin(math.pi * t)) if 0 <= t <= 1 else 0.0
                q = gr["q"] + gr["wander"] / max(fl, 1e-3) * math.sin(s * 9 + gr["ph"])
                half = gr["half"] * (.3 + .7 * min(1.0, d / max(gr["depth"], 1e-6))) / max(fl, 1e-3)
                dirn = (p1 - p0)
                e0, mid, e1 = p0 + dirn * (q - half), p0 + dirn * q - nn * d, p0 + dirn * (q + half)
                wall0, wall1 = norm2(nn * gr["half"] * 2 + (dirn / fl) * d), norm2(nn * gr["half"] * 2 - (dirn / fl) * d)
                pts += [((q - half) * fl, e0, nn), ((q - half) * fl, e0, wall0), (q * fl, mid, wall0), (q * fl, mid, wall1), ((q + half) * fl, e1, wall1), ((q + half) * fl, e1, nn)]
            pts.append((fl, p1, nn))
            for k, (du, p, pn) in enumerate(pts):
                ring.append((p, pn, u + du))
            u += fl
            # chamfer to the next face
            nxt = faces[(i + 1) % 4]
            q0, qn = np.asarray(nxt[0], float), np.asarray(nxt[2], float)
            cl = float(np.linalg.norm(q0 - p1))
            ring.append((p1, nn, u))
            ring.append((q0, qn, u + cl))
            u += cl
        return ring

    ou, ov = rng.random() * 9, rng.random() * 9
    rings = [section(s) for s in ss]
    cs = [centre(s) for s in ss]
    g = Mesh()
    K = len(rings[0])
    for i in range(n - 1):
        for k in range(0, K - 1):
            p0, p1 = rings[i][k], rings[i][k + 1]
            q0, q1 = rings[i + 1][k], rings[i + 1][k + 1]
            if np.linalg.norm(p0[0] - p1[0]) < 1e-7 and np.linalg.norm(q0[0] - q1[0]) < 1e-7:
                continue

            def P(c, s, p):
                r = rot(s, p)
                return c + x * r[0] + y * r[1]
            def N(s, q):
                r = rot(s, q)
                return x * r[0] + y * r[1]
            g.face([P(cs[i], ss[i], p0[0]), P(cs[i], ss[i], p1[0]), P(cs[i + 1], ss[i + 1], q1[0]), P(cs[i + 1], ss[i + 1], q0[0])],
                   [N(ss[i], p0[1]), N(ss[i], p1[1]), N(ss[i + 1], q1[1]), N(ss[i + 1], q0[1])],
                   [(ou + p0[2], ov + ss[i]), (ou + p1[2], ov + ss[i]), (ou + q1[2], ov + ss[i + 1]), (ou + q0[2], ov + ss[i + 1])])
    g.emit(m, mat, density)
    hd = math.hypot(hw, hh)
    for end, i, s in ((0, 0, -1), (1, n - 1, 1)):
        if not caps[end]:
            continue
        ring = []
        for p, _, _ in rings[i]:
            if not ring or np.linalg.norm(ring[-1] - p) > 1e-6:
                ring.append(p)
        pts = [cs[i] + x * rot(ss[i], p)[0] + y * rot(ss[i], p)[1] for p in ring]
        uv = [(.5 + p[0] / (2.4 * hd), .5 + p[1] / (2.4 * hd)) for p in ring]
        c = Mesh()
        for k in range(len(pts)):
            j = (k + 1) % len(pts)
            c.face([cs[i], pts[k], pts[j]], z * s, [(.5, .5), uv[k], uv[j]])
        c.emit(m, cap, density * .8, mpu=2.4 * hd)


def norm2(v):
    return v / max(float(np.linalg.norm(v)), 1e-9)


# --------------------------------------------------------------------------------------------------------------- clapboards
def clapboard(m, at, s0, s1, y0, out, along, width=.17, butt=.02, tip=.008, mat="painted_white", end0=None, end1=None,
              lift=(0.0, 0.0), sag=0.0, density=1.0):
    """One lapped board on a wall: `at(s, y, d)` gives the world point at distance s along the wall, height y and d metres out
    of the sheathing. The board's thick butt edge (d = tip + butt) stands over the board below, its thin top tucks under the
    next. `end0`/`end1` are (s at its bottom edge, s at its top edge) for ends cut on the slant (arches, gables);
    `lift` raises each end off the wall, `sag` bows it."""
    rng = m.rng
    out, along = np.asarray(out, float), np.asarray(along, float)
    e0 = end0 or (s0, s0)
    e1 = end1 or (s1, s1)
    c = .004
    # profile: (d, y, normal as (out, up), u)
    n_front = norm2(np.array((width - c, butt), float))
    profile = [(tip, 0.0), (tip + butt - c, 0.0), (tip + butt, c), (tip, width)]
    L = (e1[0] + e1[1] - e0[0] - e0[1]) / 2
    n = max(2, int(math.ceil(max(L, .05) / 1.25)) + 1)
    ou, ov = rng.random() * 9, rng.random() * 9
    v0 = min(e0)
    up = np.array((0.0, 1.0, 0.0))

    def vec(o, u_):
        return out * o + up * u_

    def point(t, k):
        d, dy = profile[k]
        f = dy / width
        sa = e0[0] + (e0[1] - e0[0]) * f
        sb = e1[0] + (e1[1] - e1[0]) * f
        s = sa + (sb - sa) * t
        bow = math.sin(math.pi * t) * sag
        lf = lift[0] * max(0.0, 1 - t * L / .5) + lift[1] * max(0.0, 1 - (1 - t) * L / .5)
        return at(s, y0 + dy + bow, d + lf), s

    g = Mesh()
    normals = [[vec(0, -1), vec(0, -1)], [vec(0, -1), vec(n_front[0], n_front[1])], [vec(n_front[0], n_front[1])] * 2]
    u_at = [0.0, butt, butt + c * 1.4, butt + c * 1.4 + math.hypot(butt, width - c)]
    for i in range(n - 1):
        t0, t1 = i / (n - 1), (i + 1) / (n - 1)
        for k in range(3):
            (a, sa), (b, sb) = point(t0, k), point(t0, k + 1)
            (d_, sd), (c_, sc) = point(t1, k), point(t1, k + 1)
            na, nb = normals[k]
            g.face([a, b, c_, d_], [na, nb, nb, na], [(ou + u_at[k], ov + sa - v0), (ou + u_at[k + 1], ov + sb - v0), (ou + u_at[k + 1], ov + sc - v0), (ou + u_at[k], ov + sd - v0)])
    # ends: the board's cut section, unfolded past its ends
    for end, t, sgn in ((0, 0.0, -1), (1, 1.0, 1)):
        pts = [point(t, k)[0] for k in range(4)] + [at(e0[1] if end == 0 else e1[1], y0 + width, 0.0), at(e0[0] if end == 0 else e1[0], y0, 0.0)]
        uvs = [(ou + .05 + d, ov - .08 - end * .05 + dy * .2) for d, dy in ((tip, 0), (tip + butt - c, 0), (tip + butt, c), (tip, width), (0, width), (0, 0))]
        g.face(pts, along * sgn, uvs)
    g.emit(m, mat, density)
    # where the board's front face stands at height y0 + dy (for nails)
    return lambda dy: tip + butt - max(0.0, dy - c) / (width - c) * butt


# --------------------------------------------------------------------------------------------------------- blocks and stones
def block_face(g, rng, origin, along, up, out, w, h, depth=.024, ch=.006, jitter=.0025, chip=0.0, uv=(0.0, 0.0)):
    """One concrete block's face in a wall, added to Mesh `g`: a flat front with its arrises broken and its sides going back
    into the mortar. `chip` knocks a corner off. `uv` is where the block lies in its island: blocks side by side keep the
    island compact while each still shows its own piece of the scan. ch=0 leaves the arris sharp (dim inner faces)."""
    o = np.asarray(origin, float)
    a, u, n = np.asarray(along, float), np.asarray(up, float), np.asarray(out, float)
    d0 = rng.uniform(-jitter, jitter)
    tilt = (rng.uniform(-jitter, jitter) / max(w, .05), rng.uniform(-jitter, jitter) / max(h, .05))
    front = [[ch, ch], [w - ch, ch], [w - ch, h - ch], [ch, h - ch]]
    rim = [[0, 0], [w, 0], [w, h], [0, h]]
    fd = [d0 + tilt[0] * (p[0] - w / 2) + tilt[1] * (p[1] - h / 2) for p in front]
    rd = [d - ch for d in fd]
    if chip > 0:
        k = rng.randrange(4)
        cx, cy = rng.uniform(.012, .03) * chip, rng.uniform(.008, .022) * chip
        sx, sy = (1 if k in (0, 3) else -1), (1 if k in (0, 1) else -1)
        for ring, depth_, f in ((front, fd, 1.0), (rim, rd, .75)):
            ring[k][0] += sx * cx * f
            ring[k][1] += sy * cy * f
            depth_[k] -= .008 * chip
    ou, ov = uv
    P = lambda p, d: o + a * p[0] + u * p[1] + n * d
    F = [P(p, d) for p, d in zip(front, fd)]
    R = [P(p, d) for p, d in zip(rim, rd)]
    B = [P(p, -depth) for p in rim]
    g.face(F, n, [(ou + p[0], ov + p[1]) for p in front])
    sides = [-u, a, u, -a]
    offs = [(0, -1), (1, 0), (0, 1), (-1, 0)]
    for i in range(4):
        j = (i + 1) % 4
        s, (ux, uy) = sides[i], offs[i]
        uvr = lambda k, e: (ou + rim[k][0] + ux * e, ov + rim[k][1] + uy * e)
        if ch > 1e-4:
            g.face([F[i], R[i], R[j], F[j]], [n, norm(n + s), norm(n + s), n], [(ou + front[i][0], ov + front[i][1]), uvr(i, ch), uvr(j, ch), (ou + front[j][0], ov + front[j][1])])
        g.face([R[i], B[i], B[j], R[j]], s, [uvr(i, ch), uvr(i, depth), uvr(j, depth), uvr(j, ch)])


def rounded_box(m, centre, half, r, mat, noise=0.0, scale=7.0, faces=(0, 1, 2, 3, 4, 5), yaw=0.0, density=1.0,
                tilt=(0.0, 0.0), div=2):
    """A stone or cast block: a box with rounded arrises (radius r), its surface pushed about by `noise` metres. Faces are
    0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z (before yaw); `div` cuts each flat side into that many pieces."""
    rng = m.rng
    c = np.asarray(centre, float)
    h = np.asarray(half, float)
    r = min(r, .95 * float(h.min()))
    cy, sy = math.cos(yaw), math.sin(yaw)
    R = np.array(((cy, 0, sy), (0, 1, 0), (-sy, 0, cy)), float)
    ct, st = math.cos(tilt[0]), math.sin(tilt[0])
    cr, sr = math.cos(tilt[1]), math.sin(tilt[1])
    R = R @ np.array(((1, 0, 0), (0, ct, -st), (0, st, ct))) @ np.array(((cr, -sr, 0), (sr, cr, 0), (0, 0, 1)))
    ph = [(rng.random() * 6, rng.random() * 6, rng.random() * 6) for _ in range(3)]

    def bump(p):
        if not noise:
            return 0.0
        v = 0.0
        for i, (a, b, cc) in enumerate(ph):
            f = scale * (1 + i * 1.3)
            v += math.sin(p[0] * f + a) * math.sin(p[1] * f * 1.1 + b) * math.sin(p[2] * f * .9 + cc) / (1 + i)
        return v * noise * 1.2

    def samples(half_):
        inner = half_ - r
        flat = list(np.linspace(-inner, inner, div + 1)) if inner > 1e-4 else [0.0]
        return [-half_, -half_ + r * .35] + flat + [half_ - r * .35, half_]

    for face in faces:
        ax = face // 2
        sgn = 1 if face % 2 == 0 else -1
        u_ax, v_ax = [(2, 1), (0, 2), (0, 1)][ax]
        us, vs = samples(h[u_ax]), samples(h[v_ax])
        ou, ov = rng.random() * 9, rng.random() * 9
        grid, nrm, uvs = [], [], []
        for vv in vs:
            for uu in us:
                p = np.zeros(3)
                p[ax] = sgn * h[ax]
                p[u_ax], p[v_ax] = uu, vv
                inner = np.clip(p, -(h - r), h - r)
                d = p - inner
                dn = d / max(np.linalg.norm(d), 1e-9)
                q = inner + dn * r
                q = q + dn * bump(q)
                grid.append(c + R @ q)
                nrm.append(R @ dn)
                uvs.append((ou + uu, ov + vv))
        cols = len(us)
        quads = []
        for j in range(len(vs) - 1):
            for i in range(cols - 1):
                quads.append((j * cols + i, j * cols + i + 1, (j + 1) * cols + i + 1, (j + 1) * cols + i))
        add(m, mat, grid, nrm, uvs, quads, density=density)


def corrugated(m, origin, along, down, width, length, pitch=.1, depth=.022, mat="tin", curl=0.0, droop=0.0, rows=4,
               per_wave=4, under=False, lap=0.0):
    """parts_hq.corrugated with the rows down the slope chosen by the caller. Returns `at(x, y)` for the fixings."""
    rng = m.rng
    origin, along, down = np.asarray(origin, float), norm(along), norm(down)
    up = np.cross(down, along)
    if up[1] < 0:
        up = -up
    waves = max(1, int(round(width / pitch)))
    width = waves * pitch

    def lift(X, Y):
        S, T = X / width, Y / length
        rib = depth * .5 * (1 - np.cos(S * waves * 2 * math.pi))
        sag = -droop * np.sin(T * math.pi) ** 2
        bend = curl * np.clip(T - .6, 0, 1) ** 2 / .16
        over = lap * np.clip(1.4 - X / pitch, 0, 1) ** 2 if lap else 0.0
        return rib + sag + bend + over

    nu = waves * per_wave + 1
    X, Y = np.meshgrid(np.linspace(0, width, nu), np.linspace(0, length, rows))
    grid = origin + X[..., None] * along + Y[..., None] * down + lift(X, Y)[..., None] * up
    du, dv = np.gradient(grid, axis=1), np.gradient(grid, axis=0)
    nrm = np.cross(du, dv)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=2, keepdims=True), 1e-9)
    if (nrm.reshape(-1, 3) @ up).mean() < 0:
        nrm = -nrm
    uv = np.stack((X + rng.random() * 9, Y + rng.random() * 9), -1)
    faces = [(j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i) for j in range(rows - 1) for i in range(nu - 1)]
    add(m, mat, grid.reshape(-1, 3), nrm.reshape(-1, 3), uv.reshape(-1, 2), faces)
    if under:
        below = grid - up * .0012
        add(m, mat, below.reshape(-1, 3), -nrm.reshape(-1, 3), uv.reshape(-1, 2), faces, density=.7)

    ys = np.linspace(0, length, rows)

    def at(x, y):
        # Between rows the sheet is flat: a fixing sits on the mesh, not on the curve it samples (3 cm off on a curled end).
        h = np.interp(y, ys, [float(lift(np.array(x), np.array(v))) for v in ys])
        return origin + along * x + down * y + up * float(h)
    at.crests = [(k + .5) * pitch for k in range(waves)]
    at.up = up
    return at


def lathe(m, profile, a, b, mat, sides=14, flat=False, density=1.0, wear=0.0):
    """Model.lathe (same arguments) with UVs that do not shear on flat parts. The kit unwraps every ring by its own radius, so
    a disc's texture swirls round its centre (measured stretch 20 to 40 on the fire finder's card); here a mostly radial
    segment of the profile is projected flat, and a mostly axial one is unwrapped at one radius for the whole segment."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b)
    L = float(np.linalg.norm(b - a))
    P = [(float(r), float(t)) for r, t in profile]
    Q = P + [(0.0, P[-1][1]), (0.0, P[0][1])]                  # as the kit: a profile traced inside out is turned round
    if sum(Q[i][0] * Q[(i + 1) % len(Q)][1] - Q[(i + 1) % len(Q)][0] * Q[i][1] for i in range(len(Q))) < -1e-12:
        P.reverse()
    nn = []
    for i in range(len(P)):
        p0, p1 = P[max(0, i - 1)], P[min(len(P) - 1, i + 1)]
        dr, dt = p1[0] - p0[0], (p1[1] - p0[1]) * L
        l = math.hypot(dr, dt) or 1
        nn.append((dt / l, -dr / l))
    g = Mesh()
    ou, ov = m.rng.random() * 9, m.rng.random() * 9
    ring = [x * math.cos(t) + y * math.sin(t) for t in np.linspace(0, 2 * math.pi, sides + 1)]
    run = 0.0
    for i in range(len(P) - 1):
        (r0, t0), (r1, t1) = P[i], P[i + 1]
        length = math.hypot(r1 - r0, (t1 - t0) * L)
        if length < 1e-6 or max(r0, r1) < 1e-6:
            run += length
            continue
        radial = abs(r1 - r0) > abs((t1 - t0) * L)
        mid = (r0 + r1) / 2
        for j in range(sides):
            corners, normals, uvs = [], [], []
            for k, (r, t, along) in enumerate(((r0, t0, run), (r1, t1, run + length))):
                order = (j, j + 1) if k == 0 else (j + 1, j)
                for jj in order:
                    d = ring[jj]
                    if r < 1e-6 and jj != j:
                        continue
                    corners.append(a + (b - a) * t + d * r)
                    nr, nz = nn[i + k]
                    normals.append(norm(d * nr + z * nz))
                    uvs.append((ou + float(d @ x) * r, ov + float(d @ y) * r) if radial else (ou + jj / sides * 2 * math.pi * mid, ov + along))
            if len(corners) >= 3:
                g.face(corners, normals, uvs)
        run += length
    g.emit(m, mat, density)


def lathe_shell(m, mat, a, b, profile, sides=20, density=1.0, start=0.0, sweep=2 * math.pi):
    """A turned shell along a->b, `profile` [(radius, t)], wound to face away from the axis (both sides seen by the game)."""
    m.lathe(profile, a, b, mat, sides, density=density)
