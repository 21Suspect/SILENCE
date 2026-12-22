"""Outcrops and the hillsides the mine and the road tunnel are cut into, sculpted as signed distance fields (rockkit.py).

The massing (a few tilted blocks of the hill, sheared by fracture planes) sets each rock's footprint, which the colliders
follow; rockkit.fracture then breaks it into beds and jointed blocks. The game lays the island's own crag scan on them from
three axes (prop-rock.ts), so a rock and the mountain behind it are one stone.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../creature-v2"))
import sdf  # noqa: E402

import rockkit  # noqa: E402


def _rotated_box(c, half, yaw, tilt, radius):
    cy, sy, ct, st = math.cos(yaw), math.sin(yaw), math.cos(tilt), math.sin(tilt)

    def fn(p):
        x, y, z = p[0] - c[0], p[1] - c[1], p[2] - c[2]
        u = x * cy - z * sy
        w = x * sy + z * cy
        v = y * ct - u * st
        u2 = y * st + u * ct
        qx, qy, qz = np.abs(u2) - (half[0] - radius), np.abs(v) - (half[1] - radius), np.abs(w) - (half[2] - radius)
        outside = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
        return outside + np.minimum(np.maximum(np.maximum(qx, qy), qz), 0) - radius
    r = max(half) * 1.7
    return fn, (np.subtract(c, r), np.add(c, r))


def cleave(field, seed, centre, radius, count=26, depth=(.72, 1.02)):
    """Fracture planes shear the body into hard facets, the way rock actually breaks."""
    rng = np.random.RandomState(seed + 500)
    x, y, z = field.coords(tuple(slice(0, n) for n in field.n))
    cx, cy, cz = centre
    for _ in range(count):
        n = rng.normal(size=3)
        n[1] = abs(n[1]) * .7 - .08    # mostly side and upper faces; slight undercuts allowed
        n /= np.linalg.norm(n)
        off = rng.uniform(*depth) * radius * np.array((1.0, .72, 1.0)).dot(np.abs(n))
        n = [float(v) for v in n]
        plane = (x - cx) * n[0] + (y - cy) * n[1] + (z - cz) * n[2] - float(off)
        # Each fracture only reaches so far, so the body is not one convex gem.
        keep = rng.normal(size=3)
        keep = [float(v) for v in keep / np.linalg.norm(keep)]
        patch_ = sdf.smoothstep(radius * .55, radius * .95, np.abs((x - cx) * keep[0] + (y - cy) * keep[1] + (z - cz) * keep[2]) * float(rng.uniform(.6, 1.3)))
        np.maximum(field.d, plane + patch_ * radius * 1.4, out=field.d, casting="unsafe")


def surface_toward(field, origin, direction, height, start, stop=0.0):
    """How far out from `origin` the body's face stands at `height`, looking back from `start` metres along `direction`."""
    r = np.arange(start, stop, -.08)
    p = np.array(origin, float) + np.outer(r, direction)
    p[:, 1] = height
    hit = np.nonzero(field.sample(field.d, p) < 0)[0]
    return r[hit[0]] if len(hit) else None


def fallen(field, rng, at, size, chips=3):
    """A fallen block half sunk at `at` (x, z), with smaller breakage round it."""
    x, z = at
    rockkit.angular_block(field, (x, size * .2, z), (size * rng.uniform(.75, 1.25), size * rng.uniform(.42, .72), size * rng.uniform(.65, 1.1)), rng)
    for _ in range(chips):
        a, r, s = rng.uniform(0, 6.28), size * rng.uniform(1.0, 1.9), size * rng.uniform(.18, .42)
        rockkit.angular_block(field, (x + math.cos(a) * r, s * .22, z + math.sin(a) * r), (s, s * rng.uniform(.5, .8), s * rng.uniform(.7, 1.2)), rng)


def outcrop(name, seed):
    rng = np.random.RandomState(seed)
    size = rng.uniform(3.6, 5.6)
    h = .055
    f = sdf.Field((-size * 1.7 - 2, -1.3, -size * 1.7 - 2), (size * 1.7 + 2, size * 1.15 + 1.6, size * 1.7 + 2), h)
    n = 2 + seed % 3
    for i in range(n):
        a = i / n * 6.28 + rng.uniform(-.8, .8)
        r = rng.uniform(.05, .75) * size
        c = (math.cos(a) * r, rng.uniform(-.25, .15) * size, math.sin(a) * r)
        half = (rng.uniform(.7, 1.2) * size, rng.uniform(.4, .8) * size, rng.uniform(.45, .9) * size)
        fn, bounds = _rotated_box(c, half, rng.uniform(0, 3.14), rng.uniform(-.3, .3), .25)
        f.union(fn, bounds, k=.5)
    cleave(f, seed, (0, size * .1, 0), size * 1.15)
    rockkit.fracture(f, seed, dip=rng.uniform(.14, .34), azimuth=rng.uniform(0, 6), bed=(.5, 1.25), joint1=(.8, 2.1), step=.22)
    # Fallen blocks against the foot, where the face stands.
    spill = np.random.RandomState(seed + 7)
    for i in range(9):
        a = i / 9 * 6.28 + spill.uniform(-.3, .3)
        d = (math.cos(a), 0, math.sin(a))
        face = surface_toward(f, (0, 0, 0), d, .25, size * 1.75)
        if face is None:
            continue
        s = spill.uniform(.2, .62) * (1.5 if i % 4 == 0 else 1)
        r = face + s * spill.uniform(.2, 1.1)
        fallen(f, spill, (d[0] * r, d[2] * r), s, chips=spill.randint(1, 4))
    # The buried skirt stays inside the footprint the game seats it by (pois.ts): on a steep bank nothing of it shows its underside.
    low = f.region((-size * 3, -1.4, -size * 3), (size * 3, -.55, size * 3))
    x, _, z = f.coords(low)
    f.d[low] = np.maximum(f.d[low], np.sqrt(x * x + z * z) - float(size * .95 * .97))
    rockkit.build(name, f, int(min(30000, max(21000, size * 5800))), "crag", seed)
    col = [dict(kind="capsule", ax=0, az=0, bx=0, bz=0, radius=size * .95, minY=-1, maxY=size * .9, tag="rock")]
    return dict(url=f"/world/{name}.glb", radius=size * 1.8, colliders=col, hooks={})


def _inside_dark(half_width, top, front, deep):
    """Occlusion multiplier for a heading cut into the hill: daylight dies in the first metres behind the face."""
    def fn(p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        inside = sdf.smoothstep(half_width + .4, half_width - .2, np.abs(x)) * sdf.smoothstep(top + .4, top - .2, y)
        return 1 - .93 * inside * sdf.smoothstep(front, deep, z)
    return fn


def minerock():
    """Bedrock where the adit was driven; the hillside itself is terrain and buries everything behind."""
    h = .06
    f = sdf.Field((-12, -1.6, -14), (12, 10.1, 4), h)

    def face(p):
        """A blasted face across dipping beds. The rock at either side of the
        timbers is cut back further than the spurs on its flanks."""
        x, y, z = p
        strike = x + .24 * y - .12 * z + .24 * np.sin(.8 * y + x * .26)
        bed = y - x * .18 + .17 * np.sin(.91 * x + .22 * z)
        spur = .66 * np.cos(1.34 * strike) + .38 * np.sin(.73 * strike + 1.8)
        ledges = .42 * sdf.smoothstep(3.43, 3.81, bed) + .51 * sdf.smoothstep(4.98, 5.36, bed)
        # A joint cut back into the crown on one side of the adit, pinch-outs
        # between the bedding planes and a rising profile into the hillside.
        joint = 1 - sdf.smoothstep(.04, .57, np.abs(strike - 4.85))
        bank = sdf.smoothstep(2.1, 5.3, np.abs(x))
        rough = np.maximum(bank, sdf.smoothstep(3.12, 4.5, y))
        front = 1.02 + bank * .97 + rough * (spur - .56 * joint + .21 * np.sin(2.74 * bed))
        front -= ledges * rough + .27 * np.maximum(y - 3.63, 0)
        top = 4.55 + .72 * np.sin(.99 * strike - .78) + .31 * np.cos(2.31 * strike)
        top += 3.85 * sdf.smoothstep(1.6, 9.95, -z) + .11 * x - .63 * joint
        top = np.maximum(4.1 + .21 * np.sin(.93 * x), top) - 4.5 * sdf.smoothstep(5.2, 10.4, np.abs(x))
        top = np.minimum(top, 8.86 + .24 * np.cos(strike * 1.53))
        ridge = sdf.fbm(x * .5 + 3.1, y * .55, z * .5 - 1.7, 2) * .55
        return np.maximum(np.maximum(z - front + ridge, y - top + ridge * .7), -(z + 13.0)) * .72
    f.d[:] = np.minimum(f.d, np.asarray(face(f.coords(tuple(slice(0, n) for n in f.n))), f.d.dtype))
    # Interlocking beds carry the crown uphill. Their ends run deep into the
    # face so each level of detail retains a single solid, sealed surface.
    for centre, half, yaw, dip in (
        ((-5.83, 1.35, -.57), (2.34, 2.14, 2.72), -.21, .29),
        ((-4.9, 3.12, -1.53), (2.19, 1.42, 2.44), .26, .21),
        ((-3.34, 4.48, -2.13), (2.32, 1.14, 2.4), -.09, .27),
        ((-4.31, 4.92, -4.61), (3.33, 1.85, 2.27), .38, .22),
        ((.57, 4.51, -3.29), (2.43, 1.86, 2.19), -.43, .22),
        ((1.85, 5.85, -5.38), (3.01, 1.63, 2.58), -.08, .33),
        ((4.7, 4.19, -2.5), (1.63, 1.81, 2.86), .24, .26),
        ((5.94, 2.17, -.66), (1.91, 1.81, 2.76), -.16, .21),
    ):
        fn, bounds = _rotated_box(centre, half, yaw, dip, .14)
        f.union(fn, bounds, k=.55)
    cleave(f, 9, (0, 2.2, -5), 12.0, count=46, depth=(.8, 1.05))
    # Taper the projecting outer lip down into the talus.
    x, y, z = f.coords(tuple(slice(0, n) for n in f.n))
    f.d[:] = np.maximum(f.d, -x + .52 * y + .81 * z - 7.72)

    def calm(p):
        # Where a player walks up to the face beside the timbers the colliders keep them: less relief there.
        x, y, z = p
        return (1 - .45 * sdf.smoothstep(2.9, 2.0, y) * sdf.smoothstep(-1.2, .2, z) * sdf.smoothstep(6.4, 5.6, np.abs(x))).astype(np.float32)
    rockkit.fracture(f, 9, dip=.2, azimuth=2.73, bed=(.55, 1.25), joint1=(.9, 2.2), joint2=(1.2, 3.0), step=.16, groove=.11, big=.3,
                     terrace=.5, strength=calm)
    # Fallen blocks at the foot of the spurs, clear of the tracks and the way past the cart.
    spill = np.random.RandomState(31)
    for x0, s in ((-8.6, .62), (-7.4, .34), (-6.1, .46), (-4.9, .27), (5.0, .3), (6.3, .55), (7.6, .38), (8.9, .66), (-9.9, .4)):
        face_z = surface_toward(f, (x0, 0, 0), (0, 0, 1), .2, 3.9, -4)
        if face_z is not None:
            fallen(f, spill, (x0 + spill.uniform(-.2, .2), face_z + s * spill.uniform(.1, .5)), s, chips=2)

    # A squared heading with ragged rock around it; the timber set carries the opening.
    def bore(p):
        x, y, z = p
        ragged = sdf.fbm(x * 1.4, y * 1.4, z * 1.4, 3) * .16 * sdf.smoothstep(-2.5, 1.5, z) + rockkit.facets(*np.broadcast_arrays(x, y, z), .45, 3) * .07
        qx, qy, qz = np.abs(x) - 1.62, np.abs(y - 1.2) - 1.97, np.abs(z + 3.4) - 6.6
        return np.maximum(np.maximum(qx, qy), qz) + np.maximum(ragged, -.02)
    f.subtract(bore, ((-2.6, -1.6, -10.5), (2.6, 3.8, 3.8)), k=.03)
    f.d[:, :int(1.3 / h), :] = np.minimum(f.d[:, :int(1.3 / h), :], .4)
    rockkit.build("minerock", f, 56000, "crag", 9, darken=_inside_dark(1.75, 3.3, .9, -6.0))
    col = [
        dict(kind="box", x=-4.2, z=-5.4, halfX=2.6, halfZ=6.4, yaw=0, minY=-1, maxY=9, tag="rock"),
        dict(kind="box", x=4.2, z=-5.4, halfX=2.6, halfZ=6.4, yaw=0, minY=-1, maxY=9, tag="rock"),
        dict(kind="box", x=0, z=-10.8, halfX=3, halfZ=.8, yaw=0, minY=-1, maxY=9, tag="rock"),
        dict(kind="box", x=0, z=-4.5, halfX=3, halfZ=5.8, yaw=0, minY=3.15, maxY=9, tag="rock"),
        # Two projecting spurs turn back into the side walls. Keep the centre,
        # signpost and both sides of the cart free even before the mesh streams.
        dict(kind="capsule", ax=-3.2, az=.09, bx=-5.15, bz=1.04, radius=1.14, minY=-1, maxY=4.7, tag="rock"),
        dict(kind="capsule", ax=3.18, az=.1, bx=5.16, bz=1.21, radius=1.24, minY=-1, maxY=4.7, tag="rock"),
    ]
    return dict(url="/world/minerock.glb", radius=13, colliders=col, hooks={})


def tunnelrock():
    """The rock the road tunnel is driven into: a face behind and above the portal, its flanks dying into the hillside."""
    h = .07
    f = sdf.Field((-14.5, -1.6, -14), (14.5, 12.0, 5.5), h)

    def face(p):
        x, y, z = p
        ax = np.abs(x)
        front = -1.25 + .012 * x ** 2 + .09 * np.maximum(ax - 6.6, 0) ** 2
        taper = sdf.smoothstep(8.5, 13.6, ax)
        top = 10.4 * (1 - taper) + .35 + .12 * np.maximum(front - z, 0) * np.exp(-(x / 5.0) ** 2)
        ridge = sdf.fbm(x * .5 + 7.3, y * .5, z * .5 - 2.9, 3) * .8
        return np.maximum(np.maximum(z - front + ridge, y - top + ridge * .55), -(z + 13.0)) * .72
    f.d[:] = np.minimum(f.d, np.asarray(face(f.coords(tuple(slice(0, n) for n in f.n))), f.d.dtype))
    cleave(f, 17, (0, 4.5, -5), 14.0, count=56, depth=(.8, 1.05))
    rockkit.fracture(f, 17, dip=.3, azimuth=.9, bed=(.55, 1.4), joint1=(.9, 2.4), joint2=(1.3, 3.2), step=.22, groove=.13, chips=.1, band=1.1)
    # Blocks that have come down off the flanks.
    spill = np.random.RandomState(43)
    for x0, s in ((-11.6, .7), (-10.6, .4), (11.2, .62), (12.1, .36), (-12.6, .5), (10.2, .3)):
        face_z = surface_toward(f, (x0, 0, 0), (0, 0, 1), .2, 5.4, -8)
        if face_z is not None:
            fallen(f, spill, (x0, face_z + s * .4), s, chips=2)

    # The bore. The concrete lining stands inside it, so it only has to be bigger than the lining and smaller than the headwall.
    def bore(p):
        x, y, z = p
        return np.maximum(np.maximum(np.abs(x) - 3.45, np.abs(y - 2.3) - 4.05), np.abs(z + 4.4) - 5.7)
    f.subtract(bore, ((-4.2, -1.6, -10.6), (4.2, 6.9, 1.8)), k=.1)
    f.d[:, :int(1.3 / h), :] = np.minimum(f.d[:, :int(1.3 / h), :], .4)

    def knob(p):
        x, y, z = p
        return np.sqrt((x + 7.25) ** 2 + (y - 11.85) ** 2 + (z + 2.4) ** 2) - 1.05
    f.subtract(knob, ((-8.6, 10.5, -3.8), (-5.9, 12.0, -1.0)), k=.15)     # a block left balanced on the skyline
    rockkit.build("tunnelrock", f, 52000, "crag", 17, darken=_inside_dark(3.5, 6.3, -.4, -3.0))
    col = [
        dict(kind="box", x=-8.4, z=-6.8, halfX=4.9, halfZ=6.0, yaw=0, minY=-1, maxY=11, tag="rock"),
        dict(kind="box", x=8.4, z=-6.8, halfX=4.9, halfZ=6.0, yaw=0, minY=-1, maxY=11, tag="rock"),
        dict(kind="box", x=0, z=-11.6, halfX=3.5, halfZ=1.4, yaw=0, minY=-1, maxY=11, tag="rock"),
        dict(kind="box", x=0, z=-5.6, halfX=3.5, halfZ=4.6, yaw=0, minY=6.4, maxY=11, tag="rock"),
    ]
    return dict(url="/world/tunnelrock.glb", radius=18, colliders=col, hooks={})


def rock_builder(i, c):
    return lambda: outcrop(f"rock_{c}", 11 + i * 7)


ASSETS = {"minerock": (minerock, None), "tunnelrock": (tunnelrock, None)}
for i, c in enumerate("abcd"):
    ASSETS[f"rock_{c}"] = (rock_builder(i, c), None)
