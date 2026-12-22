"""Parts for the places (models_poi2.py): chipped blocks, faceted fieldstones, checked timber, staves and hoops, weathered
slabs, chain, rope and ironwork. Like parts_hq, every part emits metric UVs (metres_per_uv=1; tiled.py divides them by the
library entry's repeat), starts somewhere else in its scan, and is one unwrapped island per natural face so the macro map and
the scans never overlap or smear."""
import math

import numpy as np

from kit import frame_along, norm
from parts_hq import _grid_faces, _grid_normals, norm_rows


def _off(m):
    return np.array((m.rng.random() * 9, m.rng.random() * 9))


def _orient(verts, normals, faces):
    """Wind each face to agree with its vertices' normals (double-sided materials flip a face seen from its back)."""
    out = []
    for f in faces:
        p = [verts[i] for i in f]
        n = np.cross(p[1] - p[0], p[2] - p[0])
        if len(f) > 3:
            n = n + np.cross(p[2] - p[0], p[3] - p[0])
        ref = sum(normals[i] for i in f)
        out.append(tuple(f) if n @ ref >= 0 else tuple(reversed(f)))
    return out


def axes(x, y=(0, 1, 0)):
    """An orthonormal frame from a length direction and a rough up."""
    x = norm(x)
    y = np.asarray(y, float)
    y = norm(y - x * (y @ x))
    return x, y, np.cross(x, y)


def add(m, mat, verts, normals, uvs, faces, density=1.0, uv_scale=1.0):
    verts = [np.asarray(v, float) for v in verts]
    normals = [np.asarray(n, float) for n in normals]
    faces = _orient(verts, normals, faces)
    m.add(mat, verts, normals, np.asarray(uvs, float) * uv_scale + _off(m), faces, metres_per_uv=1, density=density)


# -- blocks ---------------------------------------------------------------------------------------------------------------

def hewn_box(m, centre, size, mat, ex=(1, 0, 0), ey=(0, 1, 0), bevel=.007, chip=.0, chip_size=(.02, .045), jitter=.0015,
             density=1.0, uv_scale=1.0, ends=(True, True), bottom=True):
    """A rectangular block along `ex` with every edge bevelled, `chip` of its corners broken off further, its corners a
    millimetre or two out of true. One island wraps the four long faces, one each end."""
    rng = m.rng
    c = np.asarray(centre, float)
    ex, ey, ez = axes(ex, ey)
    hx, hy, hz = (s / 2 for s in size)
    lim = .45 * min(hx, hy, hz)
    bev = {}
    off = {}
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                b = bevel * rng.uniform(.8, 1.3)
                if chip and rng.random() < chip:
                    b = rng.uniform(*chip_size)
                bev[sx, sy, sz] = min(b, lim)
                off[sx, sy, sz] = np.array((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * jitter

    def pt(face, s):
        sx, sy, sz = s
        b = bev[s]
        v = np.array((sx * hx, sy * hy, sz * hz), float)
        for a in range(3):
            if a != face:
                v[a] -= s[a] * b
        v += off[s]
        return c + ex * v[0] + ey * v[1] + ez * v[2]

    dirs = (ex, ey, ez)

    def nrm(face, s):
        return dirs[face] * s[face]

    # The four long faces and their edges, unwrapped round the long axis.
    ring = [(1, 1, -1), (1, 1, 1), (2, 1, 1), (2, -1, 1), (1, -1, 1), (1, -1, -1), (2, -1, -1), (2, 1, -1)]
    ring.append(ring[0])
    verts, normals = [], []
    for face, sy, sz in ring:
        for sx in (-1, 1):
            s = (sx, sy, sz)
            verts.append(pt(face, s))
            normals.append(nrm(face, s))
    u = [0.0]
    for k in range(1, len(ring)):
        u.append(u[-1] + .5 * (np.linalg.norm(verts[2 * k] - verts[2 * k - 2]) + np.linalg.norm(verts[2 * k + 1] - verts[2 * k - 1])))
    uv = []
    for k in range(len(ring)):
        uv.append((u[k], -hx + bev[-1, ring[k][1], ring[k][2]]))
        uv.append((u[k], hx - bev[1, ring[k][1], ring[k][2]]))
    faces = []
    for k in range(len(ring) - 1):
        if not bottom and k in (3, 4, 5):
            continue
        faces.append((2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2))
    add(m, mat, verts, normals, uv, faces, density=density, uv_scale=uv_scale)
    # The ends.
    for e, sx in enumerate((-1, 1)):
        if not ends[e]:
            continue
        quad = [(sx, -1, -1), (sx, 1, -1), (sx, 1, 1), (sx, -1, 1)]
        verts = [pt(0, s) for s in quad] + [pt(1, s) for s in quad] + [pt(2, s) for s in quad]
        normals = [nrm(0, s) for s in quad] + [nrm(1, s) for s in quad] + [nrm(2, s) for s in quad]
        uv = []
        for face in range(3):
            for s in quad:
                v = verts[len(uv)] - c
                a, b = float(v @ ez), float(v @ ey)
                if face == 1:
                    b += s[1] * bev[s] * .6
                if face == 2:
                    a += s[2] * bev[s] * .6
                uv.append((a, b))
        faces = [(0, 1, 2, 3)]
        # Edges between the end and the long faces: (end corners, the long face's axis).
        for i, j, f in ((1, 2, 1), (3, 0, 1), (2, 3, 2), (0, 1, 2)):
            faces.append((i, j, 4 * f + j, 4 * f + i))
        faces += [(i, 4 + i, 8 + i) for i in range(4)]
        add(m, mat, verts, normals, uv, faces, density=density * .9, uv_scale=uv_scale)


def block_course(m, a, b, y, height, thick, mat, length=.39, joint=.012, offset=0.0, cuts=(), chip=.12, ends=(True, True),
                 sink=0.0, uv_scale=1.0):
    """One course of blocks from a to b (x, z), bottom at `y`. `offset` shifts the joints (half a block for a running bond);
    `cuts` are (s0, s1) stretches along the run left open (doorways). Blocks next to a cut or an end are cut to fit."""
    rng = m.rng
    a, b = np.array((a[0], 0, a[1]), float), np.array((b[0], 0, b[1]), float)
    L = float(np.linalg.norm(b - a))
    d = (b - a) / L
    marks = [0.0]
    s = offset % length
    while s < L - .06:
        if s > .06:
            marks.append(s)
        s += length
    marks.append(L)
    for s0, s1 in zip(marks, marks[1:]):
        spans = [(s0, s1)]
        for c0, c1 in cuts:
            nxt = []
            for p, q in spans:
                if c1 <= p or c0 >= q:
                    nxt.append((p, q))
                    continue
                if c0 > p + .03:
                    nxt.append((p, c0))
                if c1 < q - .03:
                    nxt.append((c1, q))
            spans = nxt
        for p, q in spans:
            if q - p < .05:
                continue
            lo = p if p == 0 or any(abs(p - c1) < 1e-6 for _, c1 in cuts) else p + joint / 2
            hi = q if abs(q - L) < 1e-6 or any(abs(q - c0) < 1e-6 for c0, _ in cuts) else q - joint / 2
            centre = a + d * (lo + hi) / 2 + np.array((0, y + height / 2 - sink, 0))
            centre += np.cross(d, (0, 1, 0)) * rng.uniform(-.003, .003)
            hewn_box(m, centre, (hi - lo, height - joint, thick * rng.uniform(.992, 1.0)), mat, ex=d, bevel=.006, chip=chip,
                     chip_size=(.015, .038), jitter=.002, uv_scale=uv_scale, ends=ends)


# -- stones ---------------------------------------------------------------------------------------------------------------

def stone(m, centre, half, mat="fieldrock", ex=(1, 0, 0), ey=(0, 1, 0), res=(3, 2, 2), cuts=5, rough=.07, k=3.6,
          flat_bottom=.82, flat_top=None, density=1.0, uv_scale=1.0, deform=None):
    """One glacial or quarried stone: a rounded block, lumpy, with fracture faces knocked off it. `half` are its half sizes
    along ex, ey (up) and across; `res` the grid per face along those; `deform(q)` may bend the unit shape (wedges)."""
    rng = m.rng
    c = np.asarray(centre, float)
    ex, ey, ez = axes(ex, ey)
    half = np.asarray(half, float)
    planes = []
    for _ in range(cuts):
        n = np.array((rng.uniform(-1, 1), rng.uniform(-.7, 1), rng.uniform(-1, 1)))
        n = n / np.linalg.norm(n)
        planes.append((n, rng.uniform(.82, 1.02)))
    if flat_bottom:
        planes.append((np.array((0, -1.0, 0)), flat_bottom))
    if flat_top:
        planes.append((np.array((0, 1.0, 0)), flat_top))
    waves = []
    for _ in range(4):
        f = np.array((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
        f = f / np.linalg.norm(f) * rng.uniform(2.2, 5.5)
        waves.append((f, rng.uniform(0, 6.3), rng.uniform(.4, 1.0) * rough * .55))

    def shape(p):
        r = np.sum(np.abs(p) ** k) ** (1 / k)
        q = p / r
        q = q * (1 + sum(amp * math.sin(float(f @ q) + ph) for f, ph, amp in waves))
        for n, d in planes:
            e = float(n @ q) - d
            if e > 0:
                q = q - n * e
        if deform is not None:
            q = deform(q)
        w = q * half
        return c + ex * w[0] + ey * w[1] + ez * w[2]

    frames = []
    for axis in range(3):
        for sign in (-1, 1):
            a, b = [i for i in range(3) if i != axis]
            frames.append((axis, sign, a, b))
    grids = []
    for axis, sign, a, b in frames:
        na, nb = res[a], res[b]
        g = np.zeros((nb + 1, na + 1, 3))
        for j in range(nb + 1):
            for i in range(na + 1):
                p = np.zeros(3)
                p[axis] = sign
                # Denser towards the edges, where the rounding is.
                ti, tj = i / na * 2 - 1, j / nb * 2 - 1
                p[a] = math.copysign(abs(ti) ** .75, ti)
                p[b] = math.copysign(abs(tj) ** .75, tj)
                g[j, i] = shape(p)
        grids.append(g)
    # Normals on the welded surface, keeping creases sharper than about 50 degrees.
    face_list = []
    for gi, g in enumerate(grids):
        nb1, na1 = g.shape[:2]
        for j in range(nb1 - 1):
            for i in range(na1 - 1):
                quad = [(j, i), (j, i + 1), (j + 1, i + 1), (j + 1, i)]
                p = [g[q] for q in quad]
                n = np.cross(p[2] - p[0], p[3] - p[1])
                ln = np.linalg.norm(n)
                if ln < 1e-12:
                    continue
                n = n / ln
                if n @ (sum(p) / 4 - c) < 0:
                    n = -n
                face_list.append((gi, quad, n))
    at = {}
    for gi, quad, n in face_list:
        for q in quad:
            key = tuple(np.round(grids[gi][q] / 1e-5).astype(np.int64))
            at.setdefault(key, []).append(n)
    # Each quad is mapped from the axis its own normal is nearest, so a tapered or cut stone is not smeared: one island per
    # face grid and projection.
    buckets = {}
    frame = (ex, ey, ez)
    for gi, quad, n in face_list:
        local = [float(n @ e) for e in frame]
        dom = int(np.argmax(np.abs(local)))
        # Sideways faces keep v upright, so grain and bedding agree from face to face.
        a, b = {0: (2, 1), 1: (0, 2), 2: (0, 1)}[dom]
        bk = buckets.setdefault((gi, dom, local[dom] > 0), dict(v=[], n=[], uv=[], f=[], index={}))
        face = []
        for q in quad:
            p = grids[gi][q]
            key = tuple(np.round(p / 1e-5).astype(np.int64))
            near = [o for o in at[key] if o @ n > .62]
            nn = sum(near)
            nn = nn / np.linalg.norm(nn)
            vk = (q, tuple(np.round(nn * 20).astype(int)))
            idx = bk["index"].get(vk)
            if idx is None:
                idx = bk["index"][vk] = len(bk["v"])
                bk["v"].append(p)
                bk["n"].append(nn)
                bk["uv"].append((float((p - c) @ frame[a]), float((p - c) @ frame[b])))
            face.append(idx)
        bk["f"].append(tuple(face))
    for (gi, dom, positive), bk in sorted(buckets.items()):
        hidden = dom == 1 and not positive
        add(m, mat, bk["v"], bk["n"], bk["uv"], bk["f"], density=density * (.6 if hidden else 1), uv_scale=uv_scale)


# -- timber ---------------------------------------------------------------------------------------------------------------

def post(m, a, b, r, mat="logwood", cap="endgrain", sides=16, checks=3, seg=.3, taper=.08, sweep=.01, depth=.022,
         caps=(True, True), bevel=.014, wobble=.025, cut_tilt=.04):
    """A round timber with drying checks: grooves along the grain, deepest near their middle, and sawn ends with end grain.
    The butt is at `a`."""
    rng = m.rng
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b)
    length = float(np.linalg.norm(b - a))
    rings = max(3, int(math.ceil(length / seg)) + 1)
    t = np.linspace(0, 1, rings)
    angles = list(np.arange(sides) * 2 * math.pi / sides)
    cracks = []
    for _ in range(checks):
        th = rng.uniform(0, 2 * math.pi)
        half_w = .022 / r
        t0 = rng.uniform(-.2, .7)
        t1 = t0 + rng.uniform(.3, .9)
        cracks.append((th, t0, t1, rng.uniform(.6, 1.0) * depth, half_w))
        angles = [q for q in angles if abs((q - th + math.pi) % (2 * math.pi) - math.pi) > half_w * 1.4]
        angles += [(th - half_w) % (2 * math.pi), th, (th + half_w) % (2 * math.pi)]
    angles = sorted(angles)
    angles.append(angles[0] + 2 * math.pi)
    n = len(angles)
    harm = [(k, rng.uniform(.4, 1) * wobble / k ** .6, rng.uniform(0, 6.3), rng.uniform(-.8, .8)) for k in (2, 3, 4)]
    bow = np.array((rng.uniform(-1, 1), rng.uniform(-1, 1))) * sweep
    grid = np.zeros((rings, n, 3))
    for i, ti in enumerate(t):
        mid = a + (b - a) * ti + (x * bow[0] + y * bow[1]) * math.sin(math.pi * ti)
        rr = r * (1 + taper * (.5 - ti))
        for j, th in enumerate(angles):
            shape = 1 + sum(amp * math.cos(k * th + ph + drift * ti * length) for k, amp, ph, drift in harm)
            cut = 0.0
            for cth, t0, t1, d, hw in cracks:
                if abs((th - cth + math.pi) % (2 * math.pi) - math.pi) < 1e-6 and t0 < ti < t1:
                    cut = max(cut, d * math.sin(math.pi * (ti - t0) / (t1 - t0)) ** .6)
            grid[i, j] = mid + (x * math.cos(th) + y * math.sin(th)) * (rr * shape - cut)
    tilt = [np.array((rng.uniform(-1, 1), rng.uniform(-1, 1))) * cut_tilt for _ in range(2)]
    for end, i in ((0, 0), (1, rings - 1)):
        d = grid[i] - (a if end == 0 else b)
        grid[i] += np.outer(d @ x * tilt[end][0] + d @ y * tilt[end][1], z)
    circumference = 2 * math.pi * r
    off = _off(m)
    uu = np.broadcast_to(np.array(angles) / (2 * math.pi) * circumference, (rings, n)) + off[0]
    vv = np.broadcast_to((t * length)[:, None], (rings, n)) + off[1]
    normals = _grid_normals(grid, wrap_u=True)
    faces = _orient(list(grid.reshape(-1, 3)), list(normals.reshape(-1, 3)), _grid_faces(rings, n))
    m.add(mat, grid.reshape(-1, 3), normals.reshape(-1, 3), np.stack((uu, vv), -1).reshape(-1, 2), faces, metres_per_uv=1)
    for end, i in ((0, 0), (1, rings - 1)):
        if not caps[end]:
            continue
        sign = -1 if end == 0 else 1
        ring = grid[i, :-1]
        centre = ring.mean(axis=0)
        inner = centre + (ring - centre) * (1 - bevel / r) + z * sign * bevel * .6
        band = np.stack((np.vstack((ring, ring[:1])), np.vstack((inner, inner[:1]))))
        radial = norm_rows(band[0] - centre)
        bn = np.vstack((norm_rows(radial + z * sign * .45), norm_rows(radial * .55 + z * sign)))
        bu = np.broadcast_to(np.array(angles) / (2 * math.pi) * circumference, (2, n)) + off[0]
        bv = np.array([[0.0], [bevel]]) * np.ones((2, n)) + off[1] + (0 if end == 0 else length)
        faces = _orient(list(band.reshape(-1, 3)), list(bn), _grid_faces(2, n))
        m.add(mat, band.reshape(-1, 3), bn, np.stack((bu, bv), -1).reshape(-1, 2), faces, metres_per_uv=1, density=.6)
        reach = np.linalg.norm(inner - centre, axis=1).max()
        local = np.stack(((inner - centre) @ x, (inner - centre) @ y), -1) / (2 * reach) + .5
        verts = np.vstack((centre + z * sign * bevel * .6, inner))
        uv = np.vstack(((.5, .5), local))
        nrm = np.tile(z * sign, (len(verts), 1))
        k = len(ring)
        faces = [(0, 1 + j, 1 + (j + 1) % k) if sign > 0 else (0, 1 + (j + 1) % k, 1 + j) for j in range(k)]
        m.add(cap, verts, nrm, uv, faces, metres_per_uv=2 * reach, density=.8)
    return grid


def stave(m, y0, y1, r, a0, a1, mat="stave", thick=.05, vbevel=.012, segs=4, lean=0.0):
    """One stave of a tank between angles a0 and a1 about the y axis: a gently curved outer face with a V joint each side,
    sawn top and bottom, the inside face never seen."""
    da = vbevel / r
    prof = [(r - vbevel, a0), (r, a0 + da), (r + .002, (a0 + a1) / 2), (r, a1 - da), (r - vbevel, a1)]
    ys = np.linspace(y0, y1, segs + 1)
    verts, normals, uvs = [], [], []
    circ = [0.0]
    for (r0, t0), (r1, t1) in zip(prof, prof[1:]):
        circ.append(circ[-1] + math.hypot(r1 * math.cos(t1) - r0 * math.cos(t0), r1 * math.sin(t1) - r0 * math.sin(t0)))
    for j, y in enumerate(ys):
        k = 1 + lean * (j / segs - .5)
        for i, (rr, th) in enumerate(prof):
            verts.append(np.array((math.cos(th) * rr * k, y, math.sin(th) * rr * k)))
            tn = th + (-.5 * math.pi * .45 if i == 0 else .5 * math.pi * .45 if i == len(prof) - 1 else 0)
            normals.append(np.array((math.cos(tn), 0, math.sin(tn))))
            uvs.append((circ[i], y))
    w = len(prof)
    add(m, mat, verts, normals, uvs, _grid_faces(segs + 1, w))
    for y, sign in ((y0, -1), (y1, 1)):
        k = 1 + lean * (.5 * sign)
        outer = [np.array((math.cos(t) * rr * k, y, math.sin(t) * rr * k)) for rr, t in prof]
        inner = [np.array((math.cos(t) * (r - thick) * k, y - sign * .004, math.sin(t) * (r - thick) * k)) for _, t in prof]
        v = outer + inner
        nn = [np.array((0, sign, 0.0))] * len(v)
        uv = [(circ[i], 0) for i in range(w)] + [(circ[i], thick) for i in range(w)]
        add(m, mat, v, nn, uv, [(i, i + 1, w + i + 1, w + i) for i in range(w - 1)], density=.6)


def turn(m, profile, a, b, mat, sides=14, density=1.0, wear=0.0):
    """kit's lathe with honest UVs. It runs `u` round each ring by that ring's own radius, so a band between two radii is
    sheared (stretch 20 on a tank hoop, a hat crown, a candle's top). Here every band of the profile is its own strip: round
    by its mean radius, or laid flat like a lid where it is more disc than wall. profile: (radius, t), t in 0..1 a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, _ = frame_along(a, b)
    L = float(np.linalg.norm(b - a))
    z = (b - a) / L
    P = [(float(r), float(t)) for r, t in profile]
    Q = P + [(0.0, P[-1][1]), (0.0, P[0][1])]
    if sum(Q[i][0] * Q[(i + 1) % len(Q)][1] - Q[(i + 1) % len(Q)][0] * Q[i][1] for i in range(len(Q))) < -1e-12:
        P.reverse()
    soft = []
    for i in range(len(P)):
        p0, p1 = P[max(0, i - 1)], P[min(len(P) - 1, i + 1)]
        dr, dt = p1[0] - p0[0], (p1[1] - p0[1]) * L
        l = math.hypot(dr, dt) or 1
        soft.append((dt / l, -dr / l))
    off = _off(m)
    arc = 0.0
    angles = [2 * math.pi * (j % sides) / sides for j in range(sides + 1)]
    for i in range(len(P) - 1):
        (r0, t0), (r1, t1) = P[i], P[i + 1]
        dr, dh = r1 - r0, (t1 - t0) * L
        slant = math.hypot(dr, dh)
        if slant < 1e-7:
            continue
        flat = abs(dr) > abs(dh) * 1.3
        rm = max((r0 + r1) / 2, .004)
        verts, normals, uvs = [], [], []
        for k, (r, t) in enumerate(((r0, t0), (r1, t1))):
            nr, nz = soft[i + k]
            for j in range(sides + 1):
                th = angles[j]
                d = x * math.cos(th) + y * math.sin(th)
                verts.append(a + (b - a) * t + d * r)
                normals.append(d * nr + z * nz)
                if flat:
                    uvs.append((r * math.cos(th) + off[0], r * math.sin(th) + off[1]))
                else:
                    uvs.append((j / sides * 2 * math.pi * rm + off[0], arc + k * slant + off[1]))
        arc += slant
        s = sides + 1
        faces = [(j, j + 1, s + j + 1, s + j) for j in range(sides)]
        m.add(mat, verts, normals, uvs, faces, metres_per_uv=1, density=density, wear=wear)


def lash(m, p, axis, r, turns=4, width=.016, mat="rope_hemp"):
    """kit's lashing (rope wound round a joint) with turn()'s UVs: its own are sheared tenfold."""
    p, axis = np.asarray(p, float), norm(axis)
    for i in range(turns):
        c = p + axis * (i - (turns - 1) / 2) * width * 1.05
        turn(m, [(r, 0), (r + width * .45, .5), (r, 1)], c - axis * width * .55, c + axis * width * .55, mat, 10, density=.45)


def hoop(m, y, r, width=.07, t=.007, sides=96, mat="hoop_iron"):
    """A flat iron band round a tank."""
    h = width / 2
    turn(m, [(r - .004, 0), (r + t - .0015, .06), (r + t, .2), (r + t, .8), (r + t - .0015, .94), (r - .004, 1)], (0, y - h, 0),
            (0, y + h, 0), mat, sides=sides)


def turnbuckle(m, y, r, angle, mat="hoop_iron"):
    """The hoop's two ends drawn together: two lugs, a threaded rod through them with a nut at each end."""
    t = np.array((-math.sin(angle), 0, math.cos(angle)))
    d = np.array((math.cos(angle), 0, math.sin(angle)))
    p = d * (r + .03) + np.array((0, y, 0))
    for s in (-1, 1):
        hewn_box(m, p + t * s * .085, (.05, .085, .06), mat, ex=t, bevel=.006)
    m.tube([p - t * .14 + d * .008, p + t * .14 + d * .008], .011, "pipe_rust", 8)
    for s in (-1, 1):
        turn(m, [(0, 0), (.022, 0), (.022, 1), (0, 1)], p + t * s * .11 + d * .008, p + t * s * .135 + d * .008, mat, 6)


def washer_bolt(m, p, normal, r=.016, mat="hoop_iron"):
    """A coach bolt: a square washer plate and a hex head proud of it."""
    p, n = np.asarray(p, float), norm(normal)
    x, y, _ = frame_along(p, p + n)
    hewn_box(m, p + n * .004, (r * 4, r * 4, .008), mat, ex=x, ey=y, bevel=.002, jitter=0)
    turn(m, [(0, 0), (r, 0), (r * .96, .8), (r * .6, 1), (0, 1)], p + n * .008, p + n * (.008 + r * .9), mat, 6)


# -- flat shapes ------------------------------------------------------------------------------------------------------------

def slab(m, outline, along, up, out, origin, thickness, mat="granite", bevel=.012, chip=.008, density=1.0, uv_scale=1.0):
    """An upright slab of any convex or gently concave outline [(s, t)] (s along `along`, t along `up`), `thickness` deep
    towards -out, its front and back edges bevelled and its rim weathered."""
    rng = m.rng
    along, up, out = norm(along), norm(up), norm(out)
    o = np.asarray(origin, float)
    pts = [np.array((s + rng.uniform(-chip, chip), t + (rng.uniform(-chip, chip) if t > .01 else 0))) for s, t in outline]
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    if area < 0:
        pts.reverse()
    normals2 = []
    for i in range(n):
        e0 = pts[i] - pts[i - 1]
        e1 = pts[(i + 1) % n] - pts[i]
        n0 = np.array((e0[1], -e0[0])) / (np.linalg.norm(e0) or 1)
        n1 = np.array((e1[1], -e1[0])) / (np.linalg.norm(e1) or 1)
        normals2.append((n0, n1))
    inset = []
    for i in range(n):
        v = normals2[i][0] + normals2[i][1]
        v = v / (np.linalg.norm(v) or 1)
        cos = max(.4, float(v @ normals2[i][0]))
        inset.append(pts[i] - v * min(bevel * rng.uniform(.7, 1.5) / cos, .05))

    def world(p2, depth):
        return o + along * p2[0] + up * p2[1] - out * depth

    def dir2(v):
        return norm(along * v[0] + up * v[1])
    # Faces: front and back, fanned from the middle.
    centre = sum(inset) / n
    for depth, sign in ((0.0, 1), (thickness, -1)):
        verts = [world(centre, depth)] + [world(p, depth) for p in inset]
        uv = [tuple(centre)] + [tuple(p) for p in inset]
        add(m, mat, verts, [out * sign] * len(verts), uv, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], density=density, uv_scale=uv_scale)
    # Bevels and the rim, one strip round.
    per = [0.0]
    for i in range(n):
        per.append(per[-1] + float(np.linalg.norm(pts[(i + 1) % n] - pts[i])))
    rows = [(inset, 0.0, 1.0), (pts, bevel, .0), (pts, thickness - bevel, 0.0), (inset, thickness, -1.0)]
    vs = (-bevel, bevel, thickness - bevel, thickness + bevel)
    for i in range(n):
        j = (i + 1) % n
        e = pts[j] - pts[i]
        en = np.array((e[1], -e[0])) / (np.linalg.norm(e) or 1)
        verts, nn, uv = [], [], []
        for k, (ring, depth, cap) in enumerate(rows):
            for q, idx in ((i, 0), (j, 1)):
                smooth = normals2[q][0] + normals2[q][1]
                smooth = smooth / (np.linalg.norm(smooth) or 1)
                side = smooth if smooth @ en > .8 else en
                d = dir2(side)
                verts.append(world(ring[q], depth))
                nn.append(out * cap if cap else d)
                uv.append((per[i] + idx * float(np.linalg.norm(e)), vs[k]))
        add(m, mat, verts, nn, uv, [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(3)], density=density * .8, uv_scale=uv_scale)


# -- cloth, rope, chain, ironwork ----------------------------------------------------------------------------------------

def rope(m, pts, r, mat="rope_hemp", lay=6.0, sides=12, step=None, laid=False):
    """Three-strand rope through the points: a lobed section turning along its length. `lay` is its length of lay in radii.
    `laid` turns the mesh's columns with the strands, so its rings can stand further apart: on the shrine's cords, rings 2.0
    radii apart stay within .34 mm of the true surface (fixed columns at 1.3 radii: .27 mm) on 35 % fewer triangles."""
    pts = [np.asarray(p, float) for p in pts]
    step = step or r * (2.0 if laid else 1.3)
    path = [pts[0]]
    for p, q in zip(pts, pts[1:]):
        k = max(1, int(math.ceil(np.linalg.norm(q - p) / step)))
        path += [p + (q - p) * (i / k) for i in range(1, k + 1)]
    tangent = norm(path[1] - path[0])
    x = norm(np.cross((0.0, 1.0, 0.0) if abs(tangent[1]) < .9 else (1.0, 0.0, 0.0), tangent))
    verts, normals, uvs = [], [], []
    dist = 0.0
    phase = m.rng.random() * 6
    for k, p in enumerate(path):
        t = norm(path[min(len(path) - 1, k + 1)] - path[max(0, k - 1)])
        x = norm(x - t * x.dot(t))
        y = np.cross(t, x)
        if k:
            dist += float(np.linalg.norm(p - path[k - 1]))
        twist = dist / (r * lay) * 2 * math.pi / 3 + phase
        for j in range(sides + 1):
            turn_ = twist if laid else 0.0
            th = 2 * math.pi * (j % sides) / sides + turn_
            lobe = math.cos(3 * (th - twist))
            d = x * math.cos(th) + y * math.sin(th)
            verts.append(p + d * r * (.86 + .16 * abs(math.cos(1.5 * (th - twist)))))
            normals.append(norm(d + (-x * math.sin(th) + y * math.cos(th)) * .35 * math.sin(3 * (th - twist))))
            # The texture stays where it lay on the surface: u is the angle round the rope, not the column.
            uvs.append(((j / sides * 2 * math.pi + turn_) * r, dist))
    faces = _grid_faces(len(path), sides + 1)
    if laid:
        # Cut each quad with the lay, not across it (across, the chord runs .9 mm inside the rope).
        faces = [t for a, b, c, d in faces for t in ((a, b, d), (b, c, d))]
    add(m, mat, verts, normals, uvs, faces)


def strand(m, pts, r, mat, sides=5):
    """A thin round strand through closely spaced points. kit's tube softens every corner into five more rings, which made
    a lashing 2,500 triangles; these paths are smooth already."""
    pts = [np.asarray(p, float) for p in pts]
    verts, normals, uvs, faces = [], [], [], []
    tangent = norm(pts[1] - pts[0])
    x = norm(np.cross((0.0, 1.0, 0.0) if abs(tangent[1]) < .9 else (1.0, 0.0, 0.0), tangent))
    dist = 0.0
    off = _off(m)
    for k, p in enumerate(pts):
        t = norm(pts[min(len(pts) - 1, k + 1)] - pts[max(0, k - 1)])
        x = norm(x - t * x.dot(t))
        y = np.cross(t, x)
        if k:
            dist += float(np.linalg.norm(p - pts[k - 1]))
        for j in range(sides + 1):
            th = 2 * math.pi * (j % sides) / sides
            d = x * math.cos(th) + y * math.sin(th)
            verts.append(p + d * r)
            normals.append(d)
            uvs.append((j / sides * 2 * math.pi * r + off[0], dist + off[1]))
    s = sides + 1
    for k in range(len(pts) - 1):
        for j in range(sides):
            faces.append((k * s + j, k * s + j + 1, (k + 1) * s + j + 1, (k + 1) * s + j))
    faces = _orient(verts, normals, faces)
    m.add(mat, verts, normals, uvs, faces, metres_per_uv=1)


def coil(m, a, b, radius, r, turns, mat="rope_hemp", sides=5, start=0.0):
    """Rope wound on a drum between a and b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b)
    n = max(8, int(turns * 11))
    pts = []
    for i in range(n + 1):
        t = i / n
        th = start + t * turns * 2 * math.pi
        rr = radius * (1 + .03 * math.sin(th * 3.1))
        pts.append(a + (b - a) * t + (x * math.cos(th) + y * math.sin(th)) * rr)
    strand(m, pts, r, mat, sides)


def chain(m, pts, length=.052, wire=.0065, mat="hoop_iron", sides=5):
    """Oval links along a polyline, each turned a quarter from the last."""
    pts = [np.asarray(p, float) for p in pts]
    seg = [float(np.linalg.norm(q - p)) for p, q in zip(pts, pts[1:])]
    total = sum(seg)
    pitch = length * .66
    count = max(1, int(total / pitch))

    def along(s):
        for p, q, L in zip(pts, pts[1:], seg):
            if s <= L:
                return p + (q - p) * (s / L), norm(q - p)
            s -= L
        return pts[-1], norm(pts[-1] - pts[-2])
    for i in range(count):
        c, t = along((i + .5) * total / count)
        u = norm(np.cross(t, (0, 1, 0) if abs(t[1]) < .9 else (1, 0, 0)))
        v = np.cross(t, u)
        side = u if i % 2 == 0 else v
        a_, b_ = length / 2, length * .29
        ring = []
        for k in range(11):
            th = 2 * math.pi * k / 10
            ring.append(c + t * math.cos(th) * a_ + side * math.sin(th) * b_)
        strand(m, ring, wire, mat, sides)


def draped(m, mat, centre, ex, ez, w, d, lift, sag, folds=2, nu=8, nv=8, hang=.0):
    """A rag or cloth lying over something: a sheet with folds, its edges ragged."""
    rng = m.rng
    c = np.asarray(centre, float)
    ex, ez = norm(ex), norm(ez)
    ph = rng.random() * 6
    verts, uvs = [], []
    edge = [rng.uniform(-.12, .08) for _ in range(nu + nv + 4)]
    for j in range(nv + 1):
        for i in range(nu + 1):
            u, v = i / nu - .5, j / nv - .5
            sx = u * w * (1 + (edge[j] if i in (0, nu) else 0))
            sz = v * d * (1 + (edge[nv + i] if j in (0, nv) else 0))
            h = lift + math.sin(u * folds * 6 + ph) * sag * .5 + math.sin((u + v) * 9 + ph * 2) * sag * .25 - (u * u + v * v) * hang
            verts.append(c + ex * sx + ez * sz + np.array((0, h, 0)))
            uvs.append((sx, sz))
    grid = np.array(verts).reshape(nv + 1, nu + 1, 3)
    normals = _grid_normals(grid).reshape(-1, 3)
    if normals[:, 1].mean() < 0:
        normals = -normals
    add(m, mat, verts, list(normals), uvs, _grid_faces(nv + 1, nu + 1), density=.8)


def pipe(m, pts, r, mat="pipe_rust", sides=14):
    """A tube with its end caps closed."""
    m.tube(pts, r, mat, sides)


def flange(m, p, axis, r, bolts=6, mat="pipe_rust", t=.022):
    """A bolted pipe flange."""
    p, axis = np.asarray(p, float), norm(axis)
    x, y, _ = frame_along(p, p + axis)
    a, b = p - axis * t, p + axis * t
    turn(m, [(r * .7, 0), (r * 1.55, .02), (r * 1.6, .18), (r * 1.6, .82), (r * 1.55, .98), (r * .7, 1)], a, b, mat, 18)
    for i in range(bolts):
        th = 2 * math.pi * (i + .5) / bolts
        q = p + (x * math.cos(th) + y * math.sin(th)) * r * 1.33
        for s in (-1, 1):
            turn(m, [(0, 0), (.011, 0), (.011, 1), (.006, 1.0), (0, 1)], q + axis * s * t, q + axis * s * (t + .012), mat, 6)


def padlock(m, p, right, up=(0, 1, 0), s=1.0):
    """A brass padlock hanging with its shackle up at p (the shackle's top)."""
    p, right, up = np.asarray(p, float), norm(right), norm(up)
    n = np.cross(right, up)
    body = p - up * .06 * s
    hewn_box(m, body, (.065 * s, .055 * s, .026 * s), "brass_old", ex=right, ey=up, bevel=.008 * s, jitter=0)
    m.tube([body + right * -.02 * s + up * .024 * s, p + right * -.02 * s - up * .012 * s, p, p + right * .02 * s - up * .012 * s,
            body + right * .02 * s + up * .024 * s], .0052 * s, "hoop_iron", 8)
    hewn_box(m, body + n * .014 * s, (.012 * s, .02 * s, .003 * s), "void", ex=right, ey=up, bevel=.001, jitter=0)


def charred(m, a, b, r, square=False, cols=26, ring=.042, groove=.009, mat="char_wood", ragged=(False, True)):
    """A timber the fire took: its skin checked into the small blocks charcoal breaks into, squared or round, its free ends
    burned to points."""
    rng = m.rng
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b)
    length = float(np.linalg.norm(b - a))
    rows = max(4, int(length / ring)) + 1
    ts = np.linspace(0, 1, rows)
    ths = np.linspace(0, 2 * math.pi, cols + 1)
    cracks_l = {rng.randrange(cols) for _ in range(cols // 3)}
    next_cross = [rng.randrange(1, 4) for _ in range(cols)]
    crossed = np.zeros((rows, cols), bool)
    for c in range(cols):
        k = next_cross[c]
        while k < rows:
            crossed[k, c] = True
            k += rng.randrange(2, 4)
    grid = np.zeros((rows, cols + 1, 3))
    phase = rng.random() * 6
    for i, t in enumerate(ts):
        mid = a + (b - a) * t + x * math.sin(t * 2.3 + phase) * .004
        for j, th in enumerate(ths):
            jj = j % cols
            if square:
                c, s_ = math.cos(th), math.sin(th)
                rr = r / max(abs(c) ** 6 + abs(s_) ** 6, 1e-9) ** (1 / 6)
            else:
                rr = r
            eat = 1 - .12 * max(0.0, math.sin(t * 5 + jj * .5 + phase)) * (t if ragged[1] else 1 - t)
            cut = groove if (jj in cracks_l or crossed[i, jj]) else 0.0
            rr = rr * eat - cut + rng.uniform(-.002, .002) * (j < cols)
            end = 0.0
            if ragged[1] and i == rows - 1:
                end = rng.uniform(-.03, .05)
            if ragged[0] and i == 0:
                end = -rng.uniform(-.03, .05)
            grid[i, j] = mid + (x * math.cos(th) + y * math.sin(th)) * rr + z * end * (j < cols)
        grid[i, cols] = grid[i, 0]
    normals = _grid_normals(grid, wrap_u=True)
    off = _off(m)
    circ = 2 * math.pi * r
    uu = np.broadcast_to(ths / (2 * math.pi) * circ, (rows, cols + 1)) + off[0]
    vv = np.broadcast_to((ts * length)[:, None], (rows, cols + 1)) + off[1]
    faces = _orient(list(grid.reshape(-1, 3)), list(normals.reshape(-1, 3)), _grid_faces(rows, cols + 1))
    m.add(mat, grid.reshape(-1, 3), normals.reshape(-1, 3), np.stack((uu, vv), -1).reshape(-1, 2), faces, metres_per_uv=1)
    for i, sign, rag in ((0, -1, ragged[0]), (rows - 1, 1, ragged[1])):
        ring_ = grid[i, :-1]
        centre = ring_.mean(axis=0) + z * sign * (rng.uniform(.02, .07) if rag else 0)
        verts = np.vstack((centre, ring_))
        uv = [(0.0, 0.0)] + [(float((p - centre) @ x), float((p - centre) @ y)) for p in ring_]
        nrm = [z * sign] * len(verts)
        k = len(ring_)
        faces = [(0, 1 + j, 1 + (j + 1) % k) for j in range(k)]
        add(m, mat, verts, nrm, uv, faces, density=.6)
