"""Shapes nature or a mason makes, for tiled props: skins over any grid of points, limbs and roots that taper and wander, loose
stones, turf banks. All in the model's own metres (y up), with metric UVs, so the shared scans lie on them at their real size.
"""
import math

import numpy as np

from parts_hq import _grid_faces, _grid_normals, norm_rows


def fade(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Noise:
    """Smooth value noise in 1 to 3 dimensions, -1..1: the same everywhere for one seed, so two skins that share points agree."""
    def __init__(self, seed):
        self.table = np.random.default_rng(seed).random(4096) * 2 - 1

    def _at(self, i, j, k):
        return self.table[(i * 1619 + j * 31337 + k * 6971) % 4096]

    def __call__(self, x, y=0.0, z=0.0, octaves=3, gain=.5):
        x, y, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float), np.asarray(z, float))
        total, amp, scale, norm = 0.0, 1.0, 1.0, 0.0
        for o in range(octaves):
            p = [c * scale + o * 17.31 for c in (x, y, z)]
            i = [np.floor(c).astype(int) for c in p]
            f = [c - n for c, n in zip(p, i)]
            f = [t * t * (3 - 2 * t) for t in f]
            v = 0.0
            for a in (0, 1):
                for b in (0, 1):
                    for c in (0, 1):
                        w = (f[0] if a else 1 - f[0]) * (f[1] if b else 1 - f[1]) * (f[2] if c else 1 - f[2])
                        v = v + w * self._at(i[0] + a, i[1] + b, i[2] + c)
            total = total + amp * v
            norm += amp
            amp *= gain
            scale *= 2.03
        return total / norm


def skin(m, mat, grid, out=None, wrap=False, uv=None, off=None, turn=False, density=1.0, keep=None):
    """Any grid of points (rows, cols, 3) as a surface. UVs are arc lengths along the grid's middle lines, so nothing stretches where
    rows are of like length. `out`: a point inside (the normals turn away from it) or a function of the points giving a rough outward
    direction. `turn` runs the scan's grain along the columns. `keep(points of each face's centre) -> bool` drops faces."""
    grid = np.asarray(grid, float)
    rows, cols = grid.shape[:2]
    n = _grid_normals(grid, wrap_u=wrap)
    if out is not None:
        away = out(grid) if callable(out) else grid - np.asarray(out, float)
        flip = float((n * away).sum(-1).mean()) < 0
    else:
        flip = False
    if flip:
        n = -n
    if uv is None:
        du = np.linalg.norm(np.diff(grid, axis=1), axis=-1).mean(axis=0)
        dv = np.linalg.norm(np.diff(grid, axis=0), axis=-1).mean(axis=1)
        u = np.concatenate(([0], np.cumsum(du)))
        v = np.concatenate(([0], np.cumsum(dv)))
        U, V = np.meshgrid(u, v)
        uv = np.stack((V, U) if turn else (U, V), -1)
    off = (m.rng.random() * 9, m.rng.random() * 9) if off is None else off
    faces = _grid_faces(rows, cols, flip=flip)
    if keep is not None:
        P = grid.reshape(-1, 3)
        faces = [f for f in faces if keep(P[list(f)].mean(axis=0))]
    m.add(mat, grid.reshape(-1, 3), n.reshape(-1, 3), (uv + np.asarray(off)).reshape(-1, 2), faces, metres_per_uv=1, density=density)
    return grid


def limb(m, points, r0, r1, mat="bark", sides=10, rough=.08, cap="wood", noise=None, tip=True, step=.12, flat=1.0):
    """A branch or a root: a round section carried along a wandering line, thinning from r0 to r1 with knuckles and flats, its broken
    end closed with splintered wood (`cap`) unless it tapers to a point."""
    noise = noise or Noise(m.rng.randrange(1 << 30))
    P = [np.asarray(p, float) for p in points]
    # A Catmull-Rom line through the points, sampled every `step` metres.
    line = []
    Q = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    for k in range(1, len(Q) - 2):
        a, b, c, d = Q[k - 1:k + 3]
        for t in np.linspace(0, 1, max(2, int(np.linalg.norm(c - b) / step)), endpoint=False):
            line.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    line.append(P[-1])
    line = np.array(line)
    tangent = norm_rows(np.gradient(line, axis=0))
    side = np.cross(tangent[0], (0, 1, 0) if abs(tangent[0][1]) < .9 else (1, 0, 0))
    side /= np.linalg.norm(side)
    s = np.concatenate(([0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))))
    th = np.linspace(0, 2 * math.pi, sides + 1)
    grid, seed = np.zeros((len(line), sides + 1, 3)), m.rng.random() * 50
    for i, (c, t) in enumerate(zip(line, tangent)):
        side = side - t * (side @ t)
        side /= np.linalg.norm(side)
        other = np.cross(t, side)
        r = r0 + (r1 - r0) * (s[i] / s[-1]) ** .85
        shape = 1 + rough * noise(np.cos(th) * 1.2 + seed, np.sin(th) * 1.2, s[i] * 2.2 / max(r0 * 4, .2))
        shape[-1] = shape[0]
        grid[i] = c + (np.outer(np.cos(th), side) * flat + np.outer(np.sin(th), other)) * (r * shape)[:, None]
    n = _grid_normals(grid, wrap_u=True)
    U = np.broadcast_to(th * (r0 + r1) / 2, grid.shape[:2])
    V = np.broadcast_to(s[:, None], grid.shape[:2])
    centre = np.repeat(line[:, None], sides + 1, 1)
    flip = float((n * (grid - centre)).sum(-1).mean()) < 0
    uv = np.stack((U, V), -1) + (m.rng.random() * 9, m.rng.random() * 9)
    m.add(mat, grid.reshape(-1, 3), (-n if flip else n).reshape(-1, 3), uv.reshape(-1, 2), _grid_faces(len(line), sides + 1, flip=flip), metres_per_uv=1)
    if tip:
        # A torn end: the ring pulled out into a few splinters.
        ring, c, t = grid[-1, :-1], line[-1], tangent[-1]
        pull = np.array([m.rng.uniform(.1, 1.3) for _ in range(sides)]) * r1
        inner = c + (ring - c) * .45 + t * pull[:, None]
        band = np.stack((np.vstack((ring, ring[:1])), np.vstack((inner, inner[:1])), np.repeat((c + t * r1 * .25)[None], sides + 1, 0)))
        skin(m, cap, band, out=lambda g, t=t: np.broadcast_to(t, g.shape), turn=True, density=.7)
    return grid


def root_mat(m, base, axis, radius, depth, noise, seed, roots=34, mat="bark"):
    """The torn-up plate of a fallen tree. `axis` points up its trunk. A ragged shield of earth, thick in the middle, wrapped round the butt on
    the trunk's side; and the roots themselves, a few arm-thick ones that fork, and many thin ones trailing from the broken rim."""
    base, axis = np.asarray(base, float), np.asarray(axis, float)
    axis = axis / np.linalg.norm(axis)
    side = np.cross(axis, (0, 1, 0))
    side /= np.linalg.norm(side)
    up = np.cross(side, axis)
    th = np.linspace(0, 2 * math.pi, 61)
    c, s = np.cos(th), np.sin(th)
    rim = 1 + .2 * noise(c * 1.7, s * 1.7, seed) + .13 * noise(c * 5, s * 5, seed + 3)
    rim[-1] = rim[0]
    v = np.linspace(0, 1, 15)[:, None]
    for sign, mat_ in ((-1, "turf"), (1, "leaves")):
        # Clods: the soil side is lumpy and undercut, the trunk side slopes down to the bark.
        lump = noise(c * 3.2 * v + 9, s * 3.2 * v, seed + sign) * .16 + noise(c * 8 * v, s * 8 * v, seed + 7 + sign) * .06
        lift = depth * (1 - v ** 2.4) * (1.0 if sign < 0 else .55) + lump * (1 - v ** 6) * (.9 if sign < 0 else .5)
        g = base + (radius * rim * v)[..., None] * (c[None, :, None] * side + s[None, :, None] * up) + (sign * lift)[..., None] * axis
        g[:, -1] = g[:, 0]
        g[..., 1] = np.maximum(g[..., 1], -.07)
        skin(m, mat_, g, out=lambda q, sign=sign: np.broadcast_to(axis * sign, q.shape), uv=np.stack((radius * rim * v * c, radius * rim * v * s), -1))
    rng = m.rng
    for i in range(roots):
        a = i / roots * 2 * math.pi + rng.uniform(-.12, .12)
        big = i % 5 == 0
        d = side * math.cos(a) + up * math.sin(a)
        R_ = radius * float(np.interp(a % (2 * math.pi), th, rim))
        # The plate thins towards its rim: a root starts inside what earth there is at that share of the way out, not beside it.
        share, deep = (.35, .35) if big else (rng.uniform(.6, .88) * .8, rng.uniform(-.3, .55))
        start = base + d * R_ * share - axis * depth * deep * (1 if big else 1 - share ** 2.4)
        out = R_ * (1.05 if big else 1.0) + (rng.uniform(.25, .75) if big else rng.uniform(.08, .5))
        if base[1] + d[1] * out < .06:
            continue
        r0 = rng.uniform(.045, .085) if big else rng.uniform(.009, .026)
        sag = np.array((0, -rng.uniform(.02, .22) * (.6 if big else 1.4), 0))
        wander = lambda k: side * rng.uniform(-k, k) + up * rng.uniform(-k, k) - axis * rng.uniform(-k * .5, k * 1.6)
        p1 = base + d * R_ * .97 - axis * depth * .15 + wander(.05)
        p2 = base + d * (R_ + (out - R_) * .55) + wander(.12) + sag * .4
        p3 = base + d * out + wander(.2) + sag
        for p in (p1, p2, p3):
            p[1] = max(p[1], .02)
        limb(m, [start, p1, p2, p3], r0, r0 * .16, mat, sides=8 if big else 5, rough=.16, tip=False, step=.1 if big else .14)
        if big:
            for _ in range(2):
                rng.uniform(0, .4)
                q = p2   # a point the bent root passes through: one on the straight line on to p3 left forks hanging beside it
                e = q + d * rng.uniform(.12, .35) + wander(.28) + sag
                e[1] = max(e[1], .02)
                limb(m, [q, (q + e) / 2 + wander(.05), e], r0 * .42, r0 * .08, mat, sides=6, rough=.15, tip=False, step=.12)


def stone(m, centre, size, mat="rock", yaw=0.0, tilt=(0.0, 0.0), square=.55, rough=.1, n=9, noise=None, flat_bottom=False):
    """A loose stone: a cube's six grids pushed towards a rounded block (`square` 0 a ball, 1 a brick) and roughened. Each side
    carries its own flat metric UVs, their seams where a real stone's edges are."""
    noise = noise or Noise(m.rng.randrange(1 << 30))
    half = np.asarray(size, float) / 2
    seed = m.rng.random() * 40
    ca, sa = math.cos(yaw), math.sin(yaw)
    R = np.array(((ca, 0, sa), (0, 1, 0), (-sa, 0, ca)))
    tx, tz = tilt
    R = R @ np.array(((1, 0, 0), (0, math.cos(tx), -math.sin(tx)), (0, math.sin(tx), math.cos(tx)))) @ np.array(((math.cos(tz), -math.sin(tz), 0), (math.sin(tz), math.cos(tz), 0), (0, 0, 1)))
    centre = np.asarray(centre, float)
    a = np.sin(np.linspace(-1, 1, n) * math.pi / 2 * .92) / math.sin(math.pi / 2 * .92)
    A, B = np.meshgrid(a, a)
    one = np.ones_like(A)
    for axis in range(3):
        for sign in (-1, 1):
            if flat_bottom and axis == 1 and sign < 0:
                continue
            cube = np.stack([one * sign if k == axis else (A if k == (axis + 1) % 3 else B) for k in range(3)], -1)
            ball = cube / np.linalg.norm(cube, axis=-1, keepdims=True)
            p = ball * (1 - square) * 1.12 + cube * square
            bump = 1 + rough * noise(p[..., 0] * 1.4 + seed, p[..., 1] * 1.4, p[..., 2] * 1.4, octaves=4) + rough * .35 * noise(p[..., 0] * 5 + seed, p[..., 1] * 5, p[..., 2] * 5, octaves=2)
            q = p * half * bump[..., None]
            w = centre + q @ R.T
            uv = np.stack([q[..., k] for k in range(3) if k != axis], -1)
            skin(m, mat, w, out=centre, uv=uv, density=.8)


def tuck(grid, depth, axis=1):
    """Push a grid's outer rows and columns down into the ground, so a bank has no lifted hem."""
    g = grid.copy()
    for s in (np.s_[0], np.s_[-1], np.s_[:, 0], np.s_[:, -1]):
        g[s][..., axis] -= depth
    return g
