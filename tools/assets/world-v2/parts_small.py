"""Parts for the machines and small props (tiled.py): grids and lathes with metric UVs, squared timbers with end grain,
batched nail and rivet heads, faceted stones, bark plates, cloth with a thickness and painted stencil lettering.

Like parts_hq, every part emits UVs in metres (metres_per_uv=1) with grain along v; an end-grain cap takes one disc whole.
"""
import math

import numpy as np

import parts_hq as hq
from kit import frame_along, norm


def arc_uv(grid):
    """Metric UVs of a (rows, cols, 3) grid: distance along each row (u) and column (v), centred so shear is halved."""
    rows, cols = grid.shape[:2]
    du = np.linalg.norm(np.diff(grid, axis=1), axis=2)
    u = np.concatenate((np.zeros((rows, 1)), np.cumsum(du, axis=1)), axis=1)
    u -= u[:, [cols // 2]]
    dv = np.linalg.norm(np.diff(grid, axis=0), axis=2)
    v = np.concatenate((np.zeros((1, cols)), np.cumsum(dv, axis=0)), axis=0)
    v -= v[[rows // 2], :]
    return np.stack((u, v), -1)


def grid_part(m, mat, grid, flip=False, normals=None, density=1.0, uv=None, wrap=False, offset=True):
    """A (rows, cols, 3) grid as one part. Its own face side is du x dv (cols then rows); `flip` turns it over.
    `wrap` marks a closed column seam, so its normals agree across it."""
    grid = np.asarray(grid, float)
    rows, cols = grid.shape[:2]
    if normals is None:
        normals = hq._grid_normals(grid, wrap_u=wrap)
        # A row closed to a point has no tangent of its own: it takes the average facing of the ring beside it.
        for row, near in ((0, 1), (rows - 1, rows - 2)):
            if np.linalg.norm(grid[row] - grid[row].mean(axis=0), axis=1).max() < 1e-6:
                normals[row] = norm(normals[near].sum(axis=0))
    if flip:
        normals = -normals
    if uv is None:
        uv = arc_uv(grid)
    if offset:
        uv = uv + (m.rng.random() * 9, m.rng.random() * 9)
    m.add(mat, grid.reshape(-1, 3), normals.reshape(-1, 3), uv.reshape(-1, 2), hq._grid_faces(rows, cols, flip=flip), metres_per_uv=1, density=density)


def lathe(m, mat, profile, a, b, sides=24, density=1.0, sharp=38, radial=None, grain_round=False):
    """A surface of revolution from a to b: profile [(radius, t)], t in 0..1 along the axis, traced so that going up the axis
    faces outwards. Corners sharper than `sharp` degrees split, so rims and steps stay crisp. `radial(theta, r, t)` can push
    the radius in or out (dents, ribs). `grain_round` turns the UVs so the grain runs round the part."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b)
    L = float(np.linalg.norm(b - a))
    P = [(float(r), float(t) * L) for r, t in profile]
    seg = []
    for i in range(len(P) - 1):
        d = np.array((P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]))
        n = np.array((d[1], -d[0]))
        seg.append(n / max(np.linalg.norm(n), 1e-9))
    arclen = [0.0]
    for i in range(1, len(P)):
        arclen.append(arclen[-1] + math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    # Runs of points joined smoothly; a sharp corner ends one run and starts the next on the same ring.
    runs, run = [], [(0, seg[0])]
    cos_sharp = math.cos(math.radians(sharp))
    for i in range(1, len(P) - 1):
        mean = norm(np.array((*(seg[i - 1] + seg[i]), 0)))[:2]
        if float(seg[i - 1] @ seg[i]) < cos_sharp:
            run.append((i, seg[i - 1]))
            runs.append(run)
            run = [(i, seg[i])]
        elif (abs(seg[i - 1][1]) > .75) != (abs(seg[i][1]) > .75):
            run.append((i, mean))       # from wall to flat end: the same smooth shading, a new way of unwrapping
            runs.append(run)
            run = [(i, mean)]
        else:
            run.append((i, mean))
    run.append((len(P) - 1, seg[-1]))
    runs.append(run)
    th = np.linspace(0, 2 * math.pi, sides + 1)
    off = (m.rng.random() * 9, m.rng.random() * 9)
    for run in runs:
        verts, normals, uvs = [], [], []
        # Unwrapping that does not shear: flat ends are projected straight on, walls are rolled out at one radius per band.
        flat = float(np.mean([abs(n2[1]) for _, n2 in run])) > .75
        rm = max(float(np.mean([P[i][0] for i, _ in run])), .004)
        for i, n2 in run:
            r, h = P[i]
            d = np.outer(np.cos(th), x) + np.outer(np.sin(th), y)
            rr = np.full(sides + 1, r) if radial is None else np.array([radial(t, r, h / L) for t in th])
            verts.append(a + z * h + d * rr[:, None])
            normals.append(d * n2[0] + z * n2[1])
            if flat:
                uvs.append(np.stack((np.cos(th) * r, np.sin(th) * r), -1) + off)
            else:
                u = (th - math.pi) * rm
                v = np.full(sides + 1, arclen[i])
                uvs.append(np.stack((v, u) if grain_round else (u, v), -1) + off)
        if radial is not None and len(verts) > 1:
            g = np.array(verts)
            gn = hq._grid_normals(g, wrap_u=True)
            if (gn.reshape(-1, 3) * np.array(normals).reshape(-1, 3)).sum() < 0:
                gn = -gn
            normals = gn
        verts, normals, uvs = np.array(verts).reshape(-1, 3), np.array(normals).reshape(-1, 3), np.array(uvs).reshape(-1, 2)
        s = sides + 1
        faces = [(i * s + j, i * s + j + 1, (i + 1) * s + j + 1, (i + 1) * s + j) for i in range(len(run) - 1) for j in range(sides)]
        m.add(mat, verts, normals, uvs, faces, metres_per_uv=1, density=density)


def disc(m, mat, centre, normal, r, sides=24, density=1.0, inner=0.0):
    """A flat round face (or ring from `inner` out) facing `normal`, with flat metric UVs."""
    c, n = np.asarray(centre, float), norm(normal)
    x, y, _ = frame_along(c, c + n)
    th = np.arange(sides) * 2 * math.pi / sides
    ring = lambda rr: [c + (x * math.cos(t) + y * math.sin(t)) * rr for t in th]
    off = np.array((m.rng.random() * 9, m.rng.random() * 9))
    local = lambda p: ((p - c) @ x, (p - c) @ y)
    if inner <= 0:
        verts = [c] + ring(r)
        faces = [(0, 1 + i, 1 + (i + 1) % sides) for i in range(sides)]
    else:
        verts = ring(inner) + ring(r)
        faces = [(i, sides + i, sides + (i + 1) % sides, (i + 1) % sides) for i in range(sides)]
    # Wind the faces to agree with the normal: a double-sided material flips the normal of a face seen from behind.
    f = faces[0]
    if np.cross(verts[f[1]] - verts[f[0]], verts[f[2]] - verts[f[0]]) @ n < 0:
        faces = [fc[::-1] for fc in faces]
    m.add(mat, verts, [n] * len(verts), [np.array(local(p)) + off for p in verts], faces, metres_per_uv=1, density=density)


def end_cap(m, cap, centre, normal, ring, reach=None, density=.8):
    """End grain across a sawn end: the polygon `ring` mapped into the middle of one disc of the end-grain sheet (its bark rim
    stays outside)."""
    c, n = np.asarray(centre, float), norm(normal)
    x, y, _ = frame_along(c, c + n)
    ring = [np.asarray(p, float) for p in ring]
    reach = reach or max(np.linalg.norm(p - c) for p in ring) / .8
    uv = [(.5, .5)] + [(.5 + .5 * ((p - c) @ x) / reach, .5 + .5 * ((p - c) @ y) / reach) for p in ring]
    verts = [c] + ring
    k = len(ring)
    faces = [(0, 1 + i, 1 + (i + 1) % k) for i in range(k)]
    if np.cross(verts[1] - c, verts[2] - c) @ n < 0:
        faces = [f[::-1] for f in faces]
    m.add(cap, verts, [n] * len(verts), uv, faces, metres_per_uv=2 * reach, density=density)


def timber(m, a, b, w, h, mat="wood", up=(0, 1, 0), chamfer=.007, ends="endgrain", warp=0.0, segs=1, cut=.04):
    """A squared timber from a to b, `w` wide and `h` along `up`, arrises broken, sawn ends a little off square with end grain."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    x, y, z = frame_along(a, b, up)
    wa, wb = m.rng.uniform(-1, 1) * warp, m.rng.uniform(-1, 1) * warp
    path = [a + (b - a) * t + (x * wa + y * wb) * math.sin(math.pi * t) for t in np.linspace(0, 1, segs + 1)]
    m.sweep(mat, path, w, h, up, chamfer, caps=False)
    if not ends:
        return
    c = min(chamfer, w * .225, h * .225)
    hw, hh = w / 2, h / 2
    ring = [(-hw + c, hh), (hw - c, hh), (hw, hh - c), (hw, -hh + c), (hw - c, -hh), (-hw + c, -hh), (-hw, -hh + c), (-hw, hh - c)]
    for end, sign in ((0, -1), (segs, 1)):
        p0, p1 = (path[0], path[1]) if end == 0 else (path[-2], path[-1])
        ex, ey, ez = frame_along(p0, p1, up)
        pts = [path[end] + ex * u + ey * v for u, v in ring]
        end_cap(m, ends, path[end], ez * sign, pts, density=.7)


def pole(m, a, b, r, mat="logwood", sides=12, taper=.08, sweep=.012, wobble=.03, seg=.5, caps=(True, True), cap="endgrain"):
    """A thin peeled pole (parts_hq.round_log) with a modest triangle count."""
    return hq.round_log(m, a, b, r, mat, cap=cap, sides=sides, seg=seg, taper=taper, sweep=sweep, wobble=wobble, caps=caps, bevel=min(.008, r * .2))


def heads(m, mat, points, normals, r=.004, height=.35, density=.3):
    """Nail or rivet heads, all in one part (their UVs share one small patch, so they cost the atlas next to nothing). Six
    triangles each: a low dome of radius r standing height*r proud."""
    verts, nrm, uv, faces = [], [], [], []
    a6 = np.arange(6) * math.pi / 3
    for p, n in zip(points, normals):
        p, n = np.asarray(p, float), norm(n)
        x, y, _ = frame_along(p, p + n)
        base = len(verts)
        verts.append(p + n * r * height)
        nrm.append(n)
        uv.append((0, 0))
        for t in a6:
            d = x * math.cos(t) + y * math.sin(t)
            verts.append(p + d * r + n * r * .06)
            nrm.append(norm(n + d * .9))
            uv.append((r * math.cos(t), r * math.sin(t)))
        faces += [(base, base + 1 + i, base + 1 + (i + 1) % 6) for i in range(6)]
    if verts:
        m.add(mat, verts, nrm, uv, faces, metres_per_uv=1, density=density)


def _lumps(rng, k=9):
    """Smooth noise over directions: a few random waves, 0 mean, about unit range."""
    waves = [(norm(np.array((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))) * rng.uniform(1.6, 5.5), rng.uniform(0, 6.3), rng.uniform(.4, 1)) for _ in range(k)]
    total = sum(w[2] for w in waves)
    return lambda d: sum(amp * math.sin(float(d @ f) + ph) for f, ph, amp in waves) / total * 2


def rock(m, centre, half, mat="rock", n=8, rough=.16, facets=7, yaw=None, density=1.0):
    """A stone: a squashed, lumpy ball broken along a few flat fracture faces, unwrapped face by face of a cube (no pole, no
    stretch). `half` is its half size along x, y, z."""
    rng = m.rng
    c = np.asarray(centre, float)
    half = np.asarray(half, float)
    lumps, fine = _lumps(rng), _lumps(rng, 14)
    planes = []
    for _ in range(facets):
        d = norm(np.array((rng.uniform(-1, 1), rng.uniform(-.7, 1), rng.uniform(-1, 1))))
        planes.append((d, rng.uniform(.72, .96)))
    a_ = rng.uniform(0, 6.3) if yaw is None else yaw
    ca, sa = math.cos(a_), math.sin(a_)
    R = np.array(((ca, 0, sa), (0, 1, 0), (-sa, 0, ca)))

    def at(d):
        d = norm(d)
        r = 1 + rough * lumps(d) + rough * .35 * fine(d * 2.7)
        for pn, k in planes:
            q = float(d @ pn)
            if q > 1e-6:
                r = min(r, k / q)
        return c + R @ (d * r * half)
    frames = [((1, 0, 0), (0, 0, -1), (0, 1, 0)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)), ((0, 0, 1), (1, 0, 0), (0, 1, 0)),
              ((0, 0, -1), (-1, 0, 0), (0, 1, 0)), ((0, 1, 0), (1, 0, 0), (0, 0, -1)), ((0, -1, 0), (1, 0, 0), (0, 0, 1))]
    ang = np.linspace(-math.pi / 4, math.pi / 4, n + 1)
    e = 1e-3
    size = float(np.mean(half))
    for face, (fn, fu, fv) in enumerate(frames):
        fn, fu, fv = np.array(fn, float), np.array(fu, float), np.array(fv, float)
        grid, nrm = np.zeros((n + 1, n + 1, 3)), np.zeros((n + 1, n + 1, 3))
        for j, b_ in enumerate(ang):
            for i, a2 in enumerate(ang):
                f = lambda p, q: at(fn + fu * math.tan(p) + fv * math.tan(q))
                grid[j, i] = f(a2, b_)
                nv = np.cross(f(a2 + e, b_) - f(a2 - e, b_), f(a2, b_ + e) - f(a2, b_ - e))
                nrm[j, i] = norm(nv)
        out = grid - c
        if (nrm * out).sum() < 0:
            nrm = -nrm
            flip = True
        else:
            flip = False
        U, V = np.meshgrid(ang * size * 1.25, ang * size * 1.25)
        grid_part(m, mat, grid, flip=False, normals=nrm, uv=np.stack((U + face * .7, V), -1), density=density) if not flip else \
            m.add(mat, grid.reshape(-1, 3), nrm.reshape(-1, 3), (np.stack((U + face * .7, V), -1) + (rng.random() * 9, rng.random() * 9)).reshape(-1, 2),
                  hq._grid_faces(n + 1, n + 1, flip=True), metres_per_uv=1, density=density)


def bark_plates(m, grid, count, mat="bark", thick=(.009, .018), length=(.18, .7), around=(.5, 1.9), step=.06):
    """Flakes of bark still clinging to a peeled log (grid from parts_hq.round_log): patches with ragged outlines standing
    proud of the wood, with their broken edges."""
    rng = m.rng
    rings, cols = grid.shape[:2]
    sides = cols - 1
    centres = grid[:, :-1].mean(axis=1)
    cum = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(centres, axis=0), axis=1))))
    total = cum[-1]
    radius = float(np.linalg.norm(grid[rings // 2, 0] - centres[rings // 2]))

    def point(s, th, lift):
        """On the log's surface s metres along and th radians round, pushed out by lift."""
        i = min(max(int(np.searchsorted(cum, s)) - 1, 0), rings - 2)
        f = min(max((s - cum[i]) / max(cum[i + 1] - cum[i], 1e-9), 0), 1)
        k = th / (2 * math.pi) * sides
        j = int(math.floor(k)) % sides
        g = k - math.floor(k)
        p = (grid[i, j] * (1 - g) + grid[i, j + 1] * g) * (1 - f) + (grid[i + 1, j] * (1 - g) + grid[i + 1, j + 1] * g) * f
        c = centres[i] * (1 - f) + centres[i + 1] * f
        d = norm(p - c)
        return p + d * lift, d
    for _ in range(count):
        L = min(rng.uniform(*length), total * .8)
        s0 = rng.uniform(.02, max(.03, total - L - .02))
        th0 = rng.uniform(0, 2 * math.pi)
        span = rng.uniform(*around)
        h = rng.uniform(*thick)
        nj = max(3, int(L / step))
        ni = max(2, int(span * radius / step))
        left, right = [], []
        a, b = th0, th0 + span
        for j in range(nj + 1):
            t = j / nj
            taper = min(1.0, .25 + 1.8 * min(t, 1 - t) * 2)
            mid = (a + b) / 2
            half = span / 2 * taper
            left.append(mid - half + rng.uniform(-.14, .14))
            right.append(mid + half + rng.uniform(-.14, .14))
            a += rng.uniform(-.07, .07)
            b += rng.uniform(-.07, .07)
        outer, inner = np.zeros((nj + 1, ni + 1, 3)), np.zeros((nj + 1, ni + 1, 3))
        for j in range(nj + 1):
            s = s0 + L * j / nj
            for i in range(ni + 1):
                th = left[j] + (right[j] - left[j]) * i / ni
                edge = min(i, ni - i, j, nj - j) == 0
                lift = h * (.75 if edge else 1.0) * (1 + .25 * math.sin(i * 2.3 + j * 1.7))
                outer[j, i] = point(s, th % (2 * math.pi), lift)[0]
                inner[j, i] = point(s, th % (2 * math.pi), .001)[0]
        nrm = hq._grid_normals(outer)
        probe = point(s0 + L / 2, ((left[nj // 2] + right[nj // 2]) / 2) % (2 * math.pi), 0)[1]
        flip = float(nrm[nj // 2, ni // 2] @ probe) < 0
        grid_part(m, mat, outer, flip=flip)
        # The broken edge all round: from the plate's face down to the wood.
        ring_o = [outer[0, i] for i in range(ni + 1)] + [outer[j, ni] for j in range(1, nj + 1)] + [outer[nj, i] for i in range(ni - 1, -1, -1)] + [outer[j, 0] for j in range(nj - 1, -1, -1)]
        ring_i = [inner[0, i] for i in range(ni + 1)] + [inner[j, ni] for j in range(1, nj + 1)] + [inner[nj, i] for i in range(ni - 1, -1, -1)] + [inner[j, 0] for j in range(nj - 1, -1, -1)]
        band = np.array((ring_i, ring_o))
        bn = hq._grid_normals(band)
        centre = outer.reshape(-1, 3).mean(axis=0)
        flip_b = float(((band[1] - centre) * bn[1]).sum()) < 0
        grid_part(m, mat, band, flip=flip_b, density=.4)


def cloth(m, mat, fn, nu, nv, thick=.004, flip=False, density=1.0, inner=None, inner_density=.5, edges=True):
    """A sheet of cloth with a thickness: fn(u, v) over 0..1, its face du x dv (turned by `flip`), an inside face `thick` behind
    and a folded hem round the edge. The inside bakes its own dimness (the macro map's sky openness)."""
    grid = np.array([[fn(i / nu, j / nv) for i in range(nu + 1)] for j in range(nv + 1)], float)
    nrm = hq._grid_normals(grid)
    if flip:
        nrm = -nrm
    uv = arc_uv(grid)
    grid_part(m, mat, grid, flip=flip, uv=uv)
    back = grid - nrm * thick
    grid_part(m, inner or mat, back, flip=not flip, uv=uv + (3.3, 1.7), density=inner_density)
    if not edges:
        return grid
    ring = lambda g: [g[0, i] for i in range(nu + 1)] + [g[j, nu] for j in range(1, nv + 1)] + [g[nv, i] for i in range(nu - 1, -1, -1)] + [g[j, 0] for j in range(nv - 1, -1, -1)]
    band = np.array((ring(grid), ring(back)))
    bn = hq._grid_normals(band)
    centre = grid.reshape(-1, 3).mean(axis=0)
    out = float(((band[0] - centre) * bn[0]).sum()) < 0
    grid_part(m, mat, band, flip=out, density=.3)
    return grid


def ribbon(m, mat, points, normals, width, density=.6):
    """A flat strip laid along `points` on a surface with the given normals (seams, straps, painted stripes)."""
    pts = [np.asarray(p, float) for p in points]
    rows = np.zeros((len(pts), 2, 3))
    nrm = np.zeros((len(pts), 2, 3))
    for i, (p, n) in enumerate(zip(pts, normals)):
        t = norm(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
        side = norm(np.cross(n, t))
        rows[i, 0], rows[i, 1] = p - side * width / 2, p + side * width / 2
        nrm[i, 0] = nrm[i, 1] = norm(n)
    du = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(rows[:, 0], axis=0), axis=1))))
    uv = np.stack((np.tile((0, width), (len(pts), 1)), np.tile(du[:, None], (1, 2))), -1) + (m.rng.random() * 9, m.rng.random() * 9)
    faces = hq._grid_faces(len(pts), 2)
    f = faces[0]
    v = rows.reshape(-1, 3)
    if np.cross(v[f[1]] - v[f[0]], v[f[2]] - v[f[0]]) @ nrm[0, 0] < 0:
        faces = [fc[::-1] for fc in faces]
    m.add(mat, v, nrm.reshape(-1, 3), uv.reshape(-1, 2), faces, metres_per_uv=1, density=density)


# A stencil alphabet on a 4 x 6 grid: polylines with the breaks a stencil needs to hold its counters.
_GLYPHS = {
    "A": [[(0, 0), (0, 4.6), (1.6, 6)], [(2.4, 6), (4, 4.6), (4, 0)], [(.5, 2.6), (3.5, 2.6)]],
    "B": [[(0, 0), (0, 6)], [(.8, 6), (3, 6), (4, 5.2), (4, 4), (3, 3.1), (.8, 3.1)], [(3, 3.1), (4, 2.3), (4, .8), (3, 0), (.8, 0)]],
    "C": [[(4, 5), (3.2, 6), (.8, 6), (0, 5), (0, 1), (.8, 0), (3.2, 0), (4, 1)]],
    "D": [[(0, 0), (0, 6)], [(.8, 6), (2.6, 6), (4, 4.6), (4, 1.4), (2.6, 0), (.8, 0)]],
    "E": [[(4, 6), (0, 6), (0, 0), (4, 0)], [(.8, 3.1), (3.2, 3.1)]],
    "F": [[(4, 6), (0, 6), (0, 0)], [(.8, 3.1), (3.2, 3.1)]],
    "G": [[(4, 5), (3.2, 6), (.8, 6), (0, 5), (0, 1), (.8, 0), (3.2, 0), (4, 1), (4, 2.8), (2.4, 2.8)]],
    "I": [[(2, 0), (2, 6)], [(.7, 6), (3.3, 6)], [(.7, 0), (3.3, 0)]],
    "K": [[(0, 0), (0, 6)], [(4, 6), (.8, 2.8)], [(1.8, 3.6), (4, 0)]],
    "L": [[(0, 6), (0, 0), (4, 0)]],
    "H": [[(0, 0), (0, 6)], [(4, 0), (4, 6)], [(.8, 3.1), (3.2, 3.1)]],
    "N": [[(0, 0), (0, 6)], [(.7, 5.2), (3.3, .8)], [(4, 0), (4, 6)]],
    "O": [[(1.4, 0), (0, 1.4), (0, 4.6), (1.4, 6)], [(2.6, 6), (4, 4.6), (4, 1.4), (2.6, 0)]],
    "R": [[(0, 0), (0, 6)], [(.8, 6), (3, 6), (4, 5.2), (4, 3.9), (3, 3), (.8, 3)], [(2.2, 3), (4, 0)]],
    "S": [[(4, 5.2), (3, 6), (1, 6), (0, 5), (0, 4), (1, 3.1), (3, 2.9), (4, 2), (4, 1), (3, 0), (1, 0), (0, .8)]],
    "U": [[(0, 6), (0, 1), (1, 0), (3, 0), (4, 1), (4, 6)]],
    "V": [[(0, 6), (2, 0), (4, 6)]],
    "0": [[(1.4, 0), (0, 1.4), (0, 4.6), (1.4, 6)], [(2.6, 6), (4, 4.6), (4, 1.4), (2.6, 0)]],
    "1": [[(.8, 4.6), (2.2, 6), (2.2, 0)], [(.8, 0), (3.6, 0)]],
    "2": [[(0, 5), (1, 6), (3, 6), (4, 5), (4, 3.8), (0, 0), (4, 0)]],
    "5": [[(4, 6), (0, 6), (0, 3.4), (3, 3.4), (4, 2.4), (4, 1), (3, 0), (0, 0)]],
    "6": [[(3.6, 6), (1.4, 6), (0, 4.4), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2.4), (3, 3.4), (.8, 3.4)]],
    "7": [[(0, 6), (4, 6), (1.4, 0)]],
    ".": [[(1.6, 0), (2.4, 0)]],
    "-": [[(.6, 3), (3.4, 3)]],
    " ": [],
}


def stencil(m, mat, text, at, height, weight=.14, spacing=1.45, density=.6, step=.012):
    """Painted lettering centred on the local origin. `at(x, y)` returns (position, normal) on the surface at x metres right
    and y up from the centre; `height` is the capitals' height, `weight` the stroke's share of it. All one part."""
    unit = height / 6.0
    advance = 4 * unit * spacing
    total = advance * (len(text) - 1) + 4 * unit
    w = height * weight
    verts, nrm, uv, faces = [], [], [], []
    for k, ch in enumerate(text):
        ox = -total / 2 + k * advance
        for line in _GLYPHS[ch]:
            for (x0, y0), (x1, y1) in zip(line, line[1:]):
                p0 = np.array((ox + x0 * unit, y0 * unit - height / 2))
                p1 = np.array((ox + x1 * unit, y1 * unit - height / 2))
                d = p1 - p0
                length = float(np.linalg.norm(d))
                d = d / max(length, 1e-9)
                side = np.array((-d[1], d[0])) * w / 2
                p0, p1 = p0 - d * w * .35, p1 + d * w * .35
                n = max(1, int(math.ceil((length + w * .7) / step)))
                base = len(verts)
                for i in range(n + 1):
                    q = p0 + (p1 - p0) * i / n
                    for s in (-1, 1):
                        xy = q + side * s
                        p, nn = at(xy[0], xy[1])
                        verts.append(p)
                        nrm.append(nn)
                        uv.append((xy[0], xy[1]))
                for i in range(n):
                    a = base + i * 2
                    faces.append((a, a + 2, a + 3, a + 1))
    if not verts:
        return
    v = np.array(verts, float)
    f = faces[0]
    if np.cross(v[f[1]] - v[f[0]], v[f[2]] - v[f[0]]) @ np.asarray(nrm[f[0]]) < 0:
        faces = [fc[::-1] for fc in faces]
    m.add(mat, v, nrm, uv, faces, metres_per_uv=1, density=density)


class Livery:
    """Paint colours per part, for a machine of many colours drawn from one material (tiled.py carries them as COLOR_0):
    `with livery(colour):` paints every part added inside it; the rest stay `base`."""

    def __init__(self, m, mat, base):
        self.m, self.mat, self.base, self.ranges = m, mat, base, []
        m.paint = self.colours

    def __call__(self, colour):
        livery = self

        class _Painting:
            def __enter__(self):
                self.start = livery.m.parts.get(livery.mat, {}).get("count", 0)

            def __exit__(self, *_):
                livery.ranges.append((self.start, livery.m.parts.get(livery.mat, {}).get("count", 0), colour))
        return _Painting()

    def colours(self):
        """One colour per vertex of the assembled mesh (parts in kit.assemble's order: by material name); other materials white."""
        out = []
        for name in sorted(self.m.parts):
            a = np.ones((self.m.parts[name]["count"], 3), np.float32)
            if name == self.mat:
                a[:] = self.base
                for start, stop, colour in self.ranges:
                    a[start:stop] = colour
            out.append(a)
        return np.concatenate(out)


class Tint:
    """A tone of its own for single pieces (COLOR_0, which multiplies the library colour): `with tint(colour):` covers every
    part added inside it, whatever its material. The export holds colours up to 1, so give the recipes under it headroom."""

    def __init__(self, m):
        self.m, self.ranges = m, []
        m.paint = self.colours

    def __call__(self, colour):
        tint = self

        class _Tinting:
            def __enter__(self):
                self.start = {name: part["count"] for name, part in tint.m.parts.items()}

            def __exit__(self, *_):
                for name, part in tint.m.parts.items():
                    a = self.start.get(name, 0)
                    if part["count"] > a:
                        tint.ranges.append((name, a, part["count"], colour))
        return _Tinting()

    def colours(self):
        out = {name: np.ones((part["count"], 3), np.float32) for name, part in self.m.parts.items()}
        for name, start, stop, colour in self.ranges:
            out[name][start:stop] = colour
        return np.concatenate([out[name] for name in sorted(out)])


def drum(m, centre, dents=(), sides=44, stencil_text=("DIESEL", "200 L"), facing=math.pi / 2, R=.29, H=.89):
    """A 200-litre steel drum standing on `centre`: rolled chimes top and bottom, two swaged rolling hoops, the welded side
    seam, a lid sunk inside the top chime with its two bungs, oxide-red enamel going to rust where water stands (the foot and
    the chimes), dents (theta, t, depth, width round, width up) and the lettering stencilled on, facing `facing`."""
    c = np.asarray(centre, float)
    rng = m.rng
    th = np.linspace(0, 2 * math.pi, sides + 1)

    def push(t_, y):
        t = y / H
        return sum(d * math.exp(-(math.atan2(math.sin(t_ - a), math.cos(t_ - a)) / wa) ** 2 - ((t - tc) / wt) ** 2) for a, tc, d, wa, wt in dents)
    phase = [rng.uniform(0, 6.3) for _ in range(3)]

    def ragged(base, amp):
        return lambda t_: base + amp * (.6 * math.sin(3 * t_ + phase[0]) + .4 * math.sin(7 * t_ + phase[1]) + .3 * math.sin(13 * t_ + phase[2]))
    low, high = ragged(.085, .028), ragged(.935, .01)
    const = lambda v: (lambda t_: v)
    bands = [
        ("drum_rust", [(R - .016, const(.0)), (R + .002, const(.004)), (R + .006, const(.014)), (R + .005, const(.028)), (R - .003, const(.036)), (R, const(.046)), (R, low)]),
        ("drum_red", [(R, low), (R, const(.2)), (R, const(.3)), (R + .004, const(.318)), (R + .012, const(.33)), (R + .012, const(.342)), (R + .004, const(.354)), (R, const(.372)),
                      (R, const(.5)), (R, const(.628)), (R + .004, const(.646)), (R + .012, const(.658)), (R + .012, const(.67)), (R + .004, const(.682)), (R, const(.7)), (R, const(.82)), (R, high)]),
        ("drum_rust", [(R, high), (R, const(.962)), (R - .003, const(.968)), (R + .005, const(.974)), (R + .006, const(.992)), (R + .001, const(1.0)), (R - .009, const(.999)), (R - .013, const(.985)), (R - .014, const(.972))]),
    ]
    off = rng.random() * 9
    for mat, rows in bands:
        grid = np.zeros((len(rows), sides + 1, 3))
        for i, (r, t) in enumerate(rows):
            for j, a in enumerate(th):
                y = t(a) * H
                rr = r - push(a, y)
                grid[i, j] = c + (math.cos(a) * rr, y, math.sin(a) * rr)
        normals = hq._grid_normals(grid, wrap_u=True)
        mid = len(rows) // 2
        probe = grid[mid, 0] - (c + (0, grid[mid, 0][1] - c[1], 0))
        if float(normals[mid, 0] @ probe) < 0:
            normals = -normals
        flip = float(np.cross(grid[mid, 1] - grid[mid, 0], grid[mid + 1, 0] - grid[mid, 0]) @ probe) < 0
        u = np.broadcast_to(th * R, (len(rows), sides + 1))
        v = grid[:, :, 1] - c[1]
        m.add(mat, grid.reshape(-1, 3), normals.reshape(-1, 3), np.stack((u + off, v), -1).reshape(-1, 2), hq._grid_faces(len(rows), sides + 1, flip=flip), metres_per_uv=1)
    # The lid, a little down inside the chime, with the pressed ring round it; the bottom likewise, out of sight.
    ly = H * .972
    lathe(m, "drum_red", [(R - .014, 0), (R - .04, -.004 / .02), (R - .055, .004 / .02), (R - .075, -.002 / .02), (0, -.002 / .02)], c + (0, ly, 0), c + (0, ly + .02, 0), sides, sharp=60)
    disc(m, "drum_rust", c + (0, .004, 0), (0, -1, 0), R - .013, 24, density=.3)
    for x, z, r in ((.15, .06, .034), (-.16, -.05, .022)):
        top = c + (x, ly - .002, z)
        lathe(m, "drum_rust", [(r * 1.35, 0), (r * 1.3, .5), (r * 1.05, .6)], top, top + (0, .012, 0), 16)
        lathe(m, "iron_old", [(r, 0), (r, .8), (r * .9, 1), (0, 1)], top + (0, .002, 0), top + (0, .016, 0), 6, sharp=30)
    # The side seam's weld, standing proud.
    a = facing + 2.4
    d = np.array((math.cos(a), 0, math.sin(a)))
    pts = [c + d * (R + .0015 - push(a, y)) + (0, y, 0) for y in np.linspace(.05, H * .96, 14)]
    ribbon(m, "drum_red", pts, [d] * len(pts), .012)
    if stencil_text:
        for line, (size, height) in zip(stencil_text, ((.085, H * .53), (.055, H * .43))):
            def at(x, y, height=height):
                t_ = facing - x / R
                yy = height + y
                rr = R + .0012 - push(t_, yy)
                n = np.array((math.cos(t_), 0, math.sin(t_)))
                return c + n * rr + (0, yy, 0), n
            stencil(m, "drum_stencil", line, at, size, weight=.13)


def tube(m, mat, points, r, sides=6):
    """A round wire or rope through points that are already smooth (kit.tube rounds every corner with five more points,
    which is what a bent pipe needs and a fine helix does not)."""
    pts = [np.asarray(p, float) for p in points]
    x = None
    rows, dist = [], [0.0]
    for k, p in enumerate(pts):
        t = norm(pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)])
        if x is None:
            x = norm(np.cross((0.0, 1.0, 0.0) if abs(t[1]) < .9 else (1.0, 0.0, 0.0), t))
        x = norm(x - t * x.dot(t))
        y = np.cross(t, x)
        rows.append([x * math.cos(a) + y * math.sin(a) for a in np.linspace(0, 2 * math.pi, sides + 1)])
        if k:
            dist.append(dist[-1] + float(np.linalg.norm(p - pts[k - 1])))
    nrm = np.array(rows)
    verts = np.array(pts)[:, None, :] + nrm * r
    uv = np.stack(np.broadcast_arrays(np.linspace(0, 2 * math.pi * r, sides + 1)[None, :], np.array(dist)[:, None]), -1) + (m.rng.random() * 9, m.rng.random() * 9)
    m.add(mat, verts.reshape(-1, 3), nrm.reshape(-1, 3), uv.reshape(-1, 2), hq._grid_faces(len(pts), sides + 1), metres_per_uv=1)


def roof_sheet(m, origin, along, down, width, length, mat="tin", droop=.012, curl=0.0, pitch=.076, depth=.018, per_wave=4, rows=8):
    """A corrugated roof sheet with its own underside (as parts_hq.corrugated, with fewer rows: it is seen from the ground)."""
    origin, along, down = np.asarray(origin, float), norm(along), norm(down)
    up = np.cross(down, along)
    if up[1] < 0:
        up = -up
    waves = max(1, int(round(width / pitch)))
    nu = waves * per_wave + 1
    X, Y = np.meshgrid(np.linspace(0, waves * pitch, nu), np.linspace(0, length, rows + 1))
    T = Y / length
    lift = depth * .5 * (1 - np.cos(X / pitch * 2 * math.pi)) - droop * np.sin(T * math.pi * 3) ** 2 + curl * np.clip(T - .6, 0, 1) ** 2 / .16 * (.4 + .6 * X / (waves * pitch))
    grid = origin + X[..., None] * along + Y[..., None] * down + lift[..., None] * up
    n = hq._grid_normals(grid)
    flip = (n.reshape(-1, 3) @ up).mean() < 0
    uv = np.stack((X, Y), -1) + (m.rng.random() * 9, m.rng.random() * 9)
    grid_part(m, mat, grid, flip=flip, normals=n, uv=uv, offset=False)
    grid_part(m, mat, grid - up * .0015, flip=not flip, normals=n, uv=uv, offset=False, density=.5)
