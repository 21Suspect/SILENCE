"""Natural rock for the shared library: outcrops and cliff faces sculpted as signed distance fields, broken into beds and jointed
blocks, meshed finely, thinned to the triangles their shape needs, and textured in the game from three axes with the island's own
crag scan (game/render/props/prop-rock.ts). What is theirs alone is the macro data, computed here from the field itself and kept
in the vertex colours: R ambient occlusion, G moss, B damp streaks and dirt, A lichen.

The mine and the tunnel (kit.Model(..., tiled=True)) take their fallen stones from here too (angular_rock), and read their macro
atlas back with `raster` to put stains and darkness where the generic bake cannot.
"""
import math
import os
import sys
from types import SimpleNamespace

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../creature-v2"))
import sdf  # noqa: E402

import bpy  # noqa: E402

import kit  # noqa: E402
import tiled  # noqa: E402
from kit import log  # noqa: E402

F = np.float32
smooth = sdf.smoothstep


# ----------------------------------------------------------------------------
# Sculpting
# ----------------------------------------------------------------------------
def _hash(i, j, k, salt):
    v = np.sin(i * 127.1 + j * 311.7 + k * 74.7 + salt * 17.17) * 43758.5453
    return (v - np.floor(v)).astype(F)


def facets(x, y, z, size, seed):
    """Cellular noise made of flat tilted facets: each cell of about `size` metres is a chip that stands a little proud or sits
    back, at its own slant. Returns about -.5..0.5."""
    qx, qy, qz = x / size, y / size, z / size
    ix, iy, iz = np.floor(qx), np.floor(qy), np.floor(qz)
    best = np.full(x.shape, 9.0, F)
    cx, cy, cz = np.zeros_like(best), np.zeros_like(best), np.zeros_like(best)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                a, b, c = ix + dx, iy + dy, iz + dz
                px = (a + _hash(a, b, c, seed) - qx).astype(F)
                py = (b + _hash(a, b, c, seed + 1) - qy).astype(F)
                pz = (c + _hash(a, b, c, seed + 2) - qz).astype(F)
                d = px * px + py * py + pz * pz
                near = d < best
                best = np.where(near, d, best)
                cx = np.where(near, a, cx)
                cy = np.where(near, b, cy)
                cz = np.where(near, c, cz)
    level = _hash(cx, cy, cz, seed + 3) - .5
    slant = sum((_hash(cx, cy, cz, seed + 4 + k) - .5) * (q - c - .5) for k, (q, c) in enumerate(((qx, cx), (qy, cy), (qz, cz))))
    return (level * .7 + slant.astype(F) * .6).astype(F)


def fracture(field, seed, dip=.24, azimuth=.7, bed=(.5, 1.3), joint1=(.9, 2.4), joint2=(1.2, 3.0), step=.17, groove=.1,
             chips=.09, big=.55, terrace=.6, band=1.3, strength=None):
    """Break the body the way bedded, jointed rock breaks. Beds dip `dip` radians; each stands as steep as `terrace` of the
    way to upright (the hill's slope is taken up in steps, a ledge at every bed) and proud or back as a whole (ledges and
    undercuts). Two sets of steep joints cut each bed into blocks of its own spacing (so joints stagger like
    masonry), each block set in or out, tipped a little, some fallen out. Joints open into grooves along part of their length,
    and everything is chipped into small facets."""
    rng = np.random.RandomState(seed + 91)
    nb = np.array((math.sin(dip) * math.cos(azimuth), math.cos(dip), math.sin(dip) * math.sin(azimuth)))
    edges = [-40.0]
    while edges[-1] < 40:
        edges.append(edges[-1] + rng.uniform(*bed))
    edges = np.array(edges)
    count = len(edges)
    # Harder and softer beds: about one in three is soft and weathered back into an undercut, the ones over it left as ledges.
    soft = rng.uniform(0, 1, count) < .34
    recess = np.where(soft, rng.uniform(.8, 1.7, count), rng.uniform(-.8, .3, count)).astype(F) * step
    space1, phase1 = rng.uniform(*joint1, count), rng.uniform(0, 1, count)
    space2, phase2 = rng.uniform(*joint2, count), rng.uniform(0, 1, count)
    a1 = rng.uniform(0, math.pi)
    a2 = a1 + rng.uniform(1.2, 1.9)
    axes = []
    for a in (a1, a2):
        v = np.array((math.cos(a), rng.uniform(-.22, .22), math.sin(a)))
        axes.append(v / np.linalg.norm(v))
    j1, j2 = axes
    s = seed * 3.7
    envelope = field.d.copy()

    def fn(p):
        x, y, z = p
        warp = sdf.fbm(x * .2 + s, y * .24, z * .2 - s, 3)
        h = (x * nb[0] + y * nb[1] + z * nb[2]).astype(F) + warp * 1.1 + sdf.fbm(x * .9, y * .9 + 3.1, z * .9, 2) * .17
        k = np.clip(np.searchsorted(edges, h) - 1, 0, count - 2)
        db = np.minimum(h - edges[k], edges[k + 1] - h).astype(F)
        wob = sdf.fbm(x * .65 - s, y * .65, z * .65, 3)
        out = recess[k].copy()
        cracks = []
        for axis, space, phase, wave, salt in ((j1, space1, phase1, .7, 0), (j2, space2, phase2, -.55, 40)):
            u = ((x * axis[0] + y * axis[1] + z * axis[2] + wob * wave) / space[k] + phase[k]).astype(F)
            iu = np.floor(u)
            fu = u - iu - .5
            cracks.append(((.5 - np.abs(fu)) * space[k]).astype(F))
            if salt == 0:
                i1, f1 = iu, (fu * space[k]).astype(F)
            else:
                i2, f2 = iu, (fu * space[k]).astype(F)
        r, r2 = _hash(k, i1, i2, seed), _hash(k, i1, i2, seed + 5)
        block = (r - .5) * 1.7 * step
        block = np.where(r2 > .92, block + step * 1.35, block)        # a block that has fallen out
        block = np.where(r2 < .08, block - step * 1.1, block)         # one that stands proud
        out += block.astype(F)
        out += f1 * (_hash(k, i1, i2, seed + 9) - .5) * .2 + f2 * (_hash(k, i1, i2, seed + 13) - .5) * .2
        opened = smooth(-.14, .16, sdf.fbm(x * .55, y * .55, z * .55 + s, 2))
        out += groove * 1.15 * (1 - smooth(.0, .15, db)) * (.3 + .7 * opened)
        out += groove * (1 - smooth(.0, .13, cracks[0])) * smooth(-.06, .16, sdf.fbm(x * .5 + 9.3, y * .5, z * .5, 2))
        out += groove * .85 * (1 - smooth(.0, .12, cracks[1])) * smooth(-.02, .2, sdf.fbm(x * .5, y * .5 + 4.7, z * .5, 2))
        # Big broken faces, two metres and one across, so no wide cleavage plane stays one flat sheet.
        out += facets(x, y, z, 2.1, seed + 11) * big + facets(x, y, z, .95, seed + 23) * big * .45
        # Broken arrises and spalls: facets at two sizes, only here and there, so faces are not all equally rough.
        rough = .45 + .9 * smooth(-.15, .25, sdf.fbm(x * .4 - 5, y * .4, z * .4, 2))
        out += facets(x, y, z, .42, seed) * chips * rough
        out += (sdf.ridged(x * 1.6, y * 2.3, z * 1.6, 3) - .55).astype(F) * .045
        out += sdf.fbm(x * 4.3, y * 4.3, z * 4.3, 2) * .025
        if strength is not None:
            out *= strength(p)
        # Where the body is thin (a crest, a fin) it only gets a shallow cut, or the recesses bite right through into hooks and beaks.
        q = np.stack((x, y, z), 1).astype(float)
        inward = q - field.gradient(envelope, q, step=field.h * 3) * .9
        thick = smooth(-.15, -.65, field.sample(envelope, inward))
        out = np.where(out > 0, out * (.25 + .75 * thick), out).astype(F)
        # Terraces: within a bed the body is (nearly) the same all the way up, taken from the bed's middle height. The bed's
        # own faces stand steep and a ledge is left wherever the hill steps in from one bed to the next.
        mid = (edges[k] + edges[k + 1]) / 2
        snapped = q + nb[None, :] * ((mid - h) * terrace * (.4 + .6 * thick))[:, None]
        return out + (field.sample(envelope, snapped) - field.sample(envelope, q)).astype(F)

    field.displace(fn, band)


def angular_block(field, centre, half, rng, yaw=None, tilt=None, cuts=9):
    """A fallen piece of the crag: a box sheared by a few fracture planes, sharp-edged."""
    yaw = rng.uniform(0, math.pi) if yaw is None else yaw
    tilt = rng.uniform(-.45, .45) if tilt is None else tilt
    cy, sy, ct, st = math.cos(yaw), math.sin(yaw), math.cos(tilt), math.sin(tilt)
    planes = []
    for _ in range(cuts):
        n = rng.normal(size=3)
        n /= np.linalg.norm(n)
        planes.append(([float(v) for v in n], float(rng.uniform(.56, .88) * (np.abs(n) @ np.array(half)))))
    c = [float(v) for v in centre]
    half = [float(v) for v in half]
    seed, grain, depth = int(rng.randint(1000)), max(half) * .75, min(half)

    def fn(p):
        x, y, z = p[0] - c[0], p[1] - c[1], p[2] - c[2]
        u = x * cy - z * sy
        w = x * sy + z * cy
        v = y * ct - u * st
        u2 = y * st + u * ct
        d = np.maximum(np.maximum(np.abs(u2) - half[0], np.abs(v) - half[1]), np.abs(w) - half[2])
        for n, off in planes:
            d = np.maximum(d, u2 * n[0] + v * n[1] + w * n[2] - off)
        return d + facets(*np.broadcast_arrays(*p), grain, seed) * depth * .45
    r = float(max(half)) * 1.75
    field.union(fn, (np.subtract(c, r), np.add(c, r)), k=0)


def soften(field, rounds=1, band=.25, thin=7, keep=.035):
    """Take off what is thinner than the grid can hold (one-voxel fins and pinholes), then what only a stalk holds on: where a
    well blurred copy of the field says there is nothing, there is nothing (arrises lose a centimetre or two, a fin goes)."""
    d = field.d
    near = np.argwhere(np.abs(d[1:-1, 1:-1, 1:-1]) < band) + 1
    i, j, k = near[:, 0], near[:, 1], near[:, 2]

    def blur(times):
        for _ in range(times):
            total = d[i, j, k] * 2
            for a, b, c in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
                total = total + d[i + a, j + b, k + c]
            d[i, j, k] = total / 8
    blur(rounds)
    sharp = d[i, j, k].copy()
    blur(thin)
    d[i, j, k] = np.maximum(sharp, d[i, j, k] - keep)


# ----------------------------------------------------------------------------
# Meshing
# ----------------------------------------------------------------------------
def close(field):
    d = field.d
    d[0, :, :] = d[-1, :, :] = d[:, 0, :] = d[:, -1, :] = d[:, :, 0] = d[:, :, -1] = .3


def _components(verts, quads):
    label = np.arange(len(verts))
    while True:
        low = label[quads].min(axis=1)
        new = label.copy()
        for c in range(4):
            np.minimum.at(new, quads[:, c], low)
        while True:
            jumped = new[new]
            if np.array_equal(jumped, new):
                break
            new = jumped
        if np.array_equal(new, label):
            return label
        label = new


def keep_grounded(name, verts, quads, min_quads=60):
    """The main body and every piece that stands on the ground; loose crumbs, and anything left in the air, go."""
    label = _components(verts, quads)
    of_quad = label[quads[:, 0]]
    values, counts = np.unique(of_quad, return_counts=True)
    main = values[counts.argmax()]
    keep, dropped = [main], 0
    for value, count in zip(values, counts):
        if value == main:
            continue
        if count >= min_quads and verts[label == value][:, 1].min() < .03:
            keep.append(value)
        else:
            dropped += 1
    quads = quads[np.isin(of_quad, keep)]
    used, inverse = np.unique(quads, return_inverse=True)
    log(name, "SUPPORT", len(keep), "parts:", len(keep), "grounded, 0 FLOATING", f"({dropped} crumbs or loose pieces removed)")
    return verts[used], inverse.reshape(quads.shape)


def mesh_field(field, name, triangles, sharp=36, relax=2):
    """Surface nets over the field, thinned by quadric collapse to about `triangles`, with arrises over `sharp` degrees kept hard."""
    soften(field, 1)
    close(field)
    verts, quads = sdf.surface_nets(field.d, field.lo, field.h)
    verts, quads = keep_grounded(name, verts, quads)
    verts = sdf.relax(verts, quads, relax, .5)
    obj = kit._sdf_object(name, verts, quads)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new("thin", "DECIMATE")
    modifier.ratio = min(1.0, triangles / (2 * len(quads)))
    modifier.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    if obj.data.validate(verbose=True):
        log(name, "mesh cleaned of degenerate faces")
    obj.data.set_sharp_from_angle(angle=math.radians(sharp))
    log(name, "surface", 2 * len(quads), "triangles thinned to", sum(len(p.vertices) - 2 for p in obj.data.polygons))
    return obj


# ----------------------------------------------------------------------------
# The atlas read back, and the macro map made from the field
# ----------------------------------------------------------------------------
def raster(obj, size, layer="atlas"):
    """Every covered texel of the atlas: (mask, position, normal, material index), positions and normals in game coordinates.
    Rows run bottom-up, as Blender's images do."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    loops, verts, mats = np.empty(n * 3, int), np.empty(n * 3, int), np.empty(n, int)
    mesh.loop_triangles.foreach_get("loops", loops)
    mesh.loop_triangles.foreach_get("vertices", verts)
    mesh.loop_triangles.foreach_get("material_index", mats)
    co = np.empty(len(mesh.vertices) * 3, F)
    mesh.vertices.foreach_get("co", co)
    normals = np.empty(len(mesh.loops) * 3, F)
    mesh.corner_normals.foreach_get("vector", normals)
    uv = np.empty(len(mesh.loops) * 2, F)
    mesh.uv_layers[layer].uv.foreach_get("vector", uv)

    def game(a):
        return np.stack((a[..., 0], a[..., 2], -a[..., 1]), -1)
    P = game(co.reshape(-1, 3)[verts].reshape(n, 3, 3))
    N = game(normals.reshape(-1, 3)[loops].reshape(n, 3, 3))
    T = uv.reshape(-1, 2)[loops].reshape(n, 3, 2) * size
    mask = np.zeros((size, size), bool)
    position = np.zeros((size, size, 3), F)
    normal = np.zeros((size, size, 3), F)
    material = np.zeros((size, size), np.int16)
    lo = np.clip(np.floor(T.min(axis=1) - .5).astype(int), 0, size - 1)
    hi = np.clip(np.ceil(T.max(axis=1) + .5).astype(int), 0, size - 1)
    for i in range(n):
        (x0, y0), (x1, y1), (x2, y2) = T[i]
        det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(det) < 1e-9:
            continue
        xs = np.arange(lo[i, 0], hi[i, 0] + 1) + .5 - x0
        ys = np.arange(lo[i, 1], hi[i, 1] + 1) + .5 - y0
        X, Y = np.meshgrid(xs, ys)
        b = (X * (y2 - y0) - Y * (x2 - x0)) / det
        c = (Y * (x1 - x0) - X * (y1 - y0)) / det
        inside = (b >= -.02) & (c >= -.02) & (b + c <= 1.02)
        if not inside.any():
            continue
        jj, ii = np.nonzero(inside)
        rows, cols = jj + lo[i, 1], ii + lo[i, 0]
        w = np.stack((1 - b[jj, ii] - c[jj, ii], b[jj, ii], c[jj, ii]), 1)
        mask[rows, cols] = True
        position[rows, cols] = w @ P[i]
        normal[rows, cols] = w @ N[i]
        material[rows, cols] = mats[i]
    normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-6)
    return mask, position, normal, material


def dilate(image, mask, rounds=8):
    """Spread the covered texels into the gaps between charts, so no mip picks up black."""
    image, mask = image.copy(), mask.copy()
    for _ in range(rounds):
        total = np.zeros_like(image)
        count = np.zeros(mask.shape, F)
        for shift in ((0, 1), (1, 1), (0, -1), (1, -1)):
            m = np.roll(mask, shift[1], shift[0])
            total += np.roll(image, shift[1], shift[0]) * m[..., None]
            count += m
        new = ~mask & (count > 0)
        image[new] = total[new] / count[new][:, None]
        mask |= new
    image[~mask] = image[mask].mean(axis=0)
    return image


def sculpted_slots(model):
    """The model's material slots that wear a triplanar stone, where the macro map's A is lichen rather than tone."""
    return [i for i, name in enumerate(sorted(model.parts)) if tiled.TILED.get(name, {}).get("extras", {}).get("tri")]


def macro_of(field, position, normal, seed=0, chunk=120000):
    """The macro data of a sculpted rock, per point of its surface, from the field itself (Cycles cannot see where water runs): R ambient
    occlusion (crevices times the share of sky, the ground counted), G moss (tops, ledges, crevices; the game adds the north
    side), B damp streaks under overhangs and dirt in the cracks, A lichen."""
    lo, hi = field.lo, field.lo + field.h * (field.n - 1)
    rng = np.random.RandomState(5)
    dirs = rng.normal(size=(20, 3))
    dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)

    def solid(q, ground=True):
        d = field.sample(field.d, q)
        inside = np.all((q >= lo) & (q <= hi), axis=1)
        d = np.where(inside, d, 4.0)
        return np.minimum(d, q[:, 1].astype(F)) if ground else d

    out = np.zeros((len(position), 4), F)
    for start in range(0, len(position), chunk):
        p = position[start:start + chunk].astype(float)
        n = normal[start:start + chunk].astype(float)
        # Onto the field's own surface: the thinned mesh leaves it by a few centimetres.
        for _ in range(2):
            d = field.sample(field.d, p)
            p = p - field.gradient(field.d, p) * np.clip(d, -.12, .12)[:, None]
        occ = np.zeros(len(p), F)
        for radius, weight in ((.07, .3), (.15, .3), (.3, .25), (.55, .15)):
            occ += weight * np.clip((radius - solid(p + n * radius)) / radius, 0, 1)
        vis = np.zeros(len(p), F)
        for u in dirs:
            d = n + u * .97
            d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6)
            open_ = np.ones(len(p), F)
            for t in (.25, .55, 1.1, 2.1, 3.8):
                open_ = np.minimum(open_, np.clip(solid(p + n * .05 + d * t) / (t * .16), 0, 1))
            vis += open_
        vis /= len(dirs)
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        ny = n[:, 1]
        ao = np.clip(.1 + vis * 1.3, 0, 1) * (1 - .6 * np.clip(occ * 1.5, 0, 1))
        crev = np.clip(occ * 2.0, 0, 1)
        broad = sdf.fbm(x * 1.15 + seed, y * 1.15, z * 1.15, 3)
        fine = sdf.fbm(x * 6.5, y * 6.5, z * 6.5 + seed, 2)
        field_ = smooth(.45, .92, ny) * .72 + crev * .42 + smooth(.7, .05, y) * .26 + broad * 1.25 + fine * .45
        moss = smooth(.5, .92, field_) * smooth(.06, .4, vis)
        flat = n.copy()
        flat[:, 1] = 0
        flat /= np.maximum(np.linalg.norm(flat, axis=1, keepdims=True), 1e-6)
        over = np.zeros(len(p), F)
        for k in (.18, .4, .65, .95, 1.35, 1.9):
            q = p + flat * .09 + np.array((0, k, 0))
            over = np.maximum(over, (solid(q, False) < .01) * F(1 - k / 2.6))
        upright = smooth(.85, .3, np.abs(ny))
        lines = sdf.fbm(x * 3.6 + seed, y * .28, z * 3.6, 3) + .55 * sdf.fbm(x * 11, y * .7, z * 11 - seed, 2)
        streak = smooth(.0, .2, lines) * upright * (.22 + .78 * smooth(.0, .5, over))
        # Only what water and the ground leave behind: the dark of a crevice or a hollow is the occlusion channel's alone,
        # which the game applies to the sky's light and never to the stone's colour.
        dirt = np.clip(streak * .9 + smooth(.55, .05, y) * .5, 0, 1)
        lichen = .5 + sdf.fbm(x * .75 - seed, y * .9, z * .75, 3) * 1.25 + sdf.fbm(x * 3.3, y * 3.3, z * 3.3, 2) * .4 + (ny - .25) * .12 - np.clip(.45 - vis, 0, 1) * .5
        out[start:start + chunk] = np.stack((ao, moss, dirt, np.clip(lichen, 0, 1)), 1)
    return out


# ----------------------------------------------------------------------------
# A sculpted rock as a prop of its own
# ----------------------------------------------------------------------------
def build(name, field, triangles, recipe="crag", seed=0, darken=None, sharp=36):
    """Field -> thinned mesh -> the macro values at its vertices, from the field itself -> GLB with one library material.
    `darken(position)` scales the occlusion (a mine's inside, which the field alone does not close).

    A sculpted rock carries them as vertex colours, not as a map: its surface unwraps into over a thousand charts, whose
    seams stopped the levels of detail at a third of the mesh (with none, prop-lod.mjs welds the hard edges too and reaches
    a few per cent), and the stone costs no texture of its own. The scan's own grain breaks up their 13 cm spacing."""
    kit.clear_scene()
    obj = mesh_field(field, name, triangles, sharp=sharp)
    mat = tiled.export_material(SimpleNamespace(name=name), recipe)
    mat["vmacro"] = 1
    mesh = obj.data
    co, nv = np.empty(len(mesh.vertices) * 3, F), np.empty(len(mesh.vertices) * 3, F)
    mesh.vertices.foreach_get("co", co)
    mesh.vertex_normals.foreach_get("vector", nv)

    def game(a):
        a = a.reshape(-1, 3)
        return np.stack((a[:, 0], a[:, 2], -a[:, 1]), 1)
    position, normal = game(co), game(nv)
    values = macro_of(field, position, normal, seed)
    if darken is not None:
        values[:, 0] *= darken(position)
    log(name, "macro computed at %d vertices: ao p50 %.2f, moss %.0f%%, damp %.0f%%"
        % (len(values), np.median(values[:, 0]), 100 * (values[:, 1] > .5).mean(), 100 * (values[:, 2] > .5).mean()))
    colour = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    colour.data.foreach_set("color", np.clip(values, 0, 1).astype(F).ravel())
    mesh.color_attributes.active_color = colour
    mesh.materials.clear()
    mesh.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = os.path.join(kit.OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_animations=False,
                              export_yup=True, export_normals=True, export_texcoords=False, export_materials="EXPORT",
                              export_extras=True, export_vertex_color="ACTIVE")
    log(name, "surface %.0f m2, exported %.2f MB" % (sum(p.area for p in mesh.polygons), os.path.getsize(path) / 1e6))
    return path


# ----------------------------------------------------------------------------
# Loose stones for the parts-built props
# ----------------------------------------------------------------------------
def _icosphere(level):
    t = (1 + 5 ** .5) / 2
    v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    v = [np.array(p, float) / np.linalg.norm(p) for p in v]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
         (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(level):
        mid, out = {}, []

        def half(a, b):
            key = (min(a, b), max(a, b))
            if key not in mid:
                p = v[a] + v[b]
                v.append(p / np.linalg.norm(p))
                mid[key] = len(v) - 1
            return mid[key]
        for a, b, c in f:
            ab, bc, ca = half(a, b), half(b, c), half(c, a)
            out += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        f = out
    return np.array(v), f


def smooth_groups(points, faces, angle=35.0):
    """Vertices shared between the triangles that meet at less than `angle` degrees, split where the edge is harder: broken
    stone keeps its arrises and flat faces, and its levels of detail have something to collapse (with a vertex per corner
    prop-lod.mjs could drop nothing at all). Returns (the point behind each new vertex, its normal, the faces re-indexed)."""
    faces = np.asarray(faces, int)
    p = np.asarray(points, float)[faces]
    cross = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    unit = cross / np.maximum(np.linalg.norm(cross, axis=1, keepdims=True), 1e-12)
    limit = math.cos(math.radians(angle))
    around = {}
    for f, face in enumerate(faces):
        for c, v in enumerate(face):
            around.setdefault(int(v), []).append((f, c))
    source, normals, out = [], [], np.zeros_like(faces)
    for v, corners in around.items():
        groups = []
        for f, c in sorted(corners, key=lambda fc: -np.linalg.norm(cross[fc[0]])):     # the widest faces lead
            for g in groups:
                if unit[f] @ g[0] > limit:
                    break
            else:
                groups.append(g := [unit[f], np.zeros(3), []])
            g[1] += cross[f]
            g[2].append((f, c))
        for _lead, total, members in groups:
            for f, c in members:
                out[f, c] = len(source)
            source.append(v)
            normals.append(total / max(np.linalg.norm(total), 1e-12))
    return np.array(source), np.array(normals), out


def angular_rock(m, centre, half, mat="crag", cuts=9, level=2, yaw=None, tilt=.35, rough=.07, chip=0.0):
    """A broken stone for a parts model: an ellipsoid sheared by fracture planes into flat faces and sharp arrises, its own
    flat shading, `half` its half extents. Six islands (by the way each face looks), so none folds over on the macro atlas."""
    rng = m.rng
    centre, half = np.asarray(centre, float), np.asarray(half, float)
    v, faces = _icosphere(level)
    v = v * 1.18
    for _ in range(cuts):
        n = np.array((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1)))
        n /= np.linalg.norm(n)
        off = rng.uniform(.6, .86)
        v = v - np.outer(np.maximum(v @ n - off, 0), n)
    phase = [rng.random() * 9 for _ in range(3)]
    bump = 1 + rough * (np.sin(v[:, 0] * 4.1 + phase[0]) * np.sin(v[:, 1] * 3.7 + phase[1]) + np.sin(v[:, 2] * 5.3 + phase[2]) * .6)
    v = v * bump[:, None] * half
    if chip:
        # Broken faces on the broken faces: chips a third of the block across, standing proud or sitting back.
        out = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
        v = v + out * (facets(v[:, 0], v[:, 1], v[:, 2], float(half.max()) * .5, rng.randrange(1000)) * chip)[:, None]
    yaw = rng.uniform(0, 6.28) if yaw is None else yaw
    a, b = rng.uniform(-tilt, tilt), rng.uniform(-tilt, tilt)
    ry = kit.rot_y(yaw)
    rx = np.array(((1, 0, 0), (0, math.cos(a), -math.sin(a)), (0, math.sin(a), math.cos(a))))
    rz = np.array(((math.cos(b), -math.sin(b), 0), (math.sin(b), math.cos(b), 0), (0, 0, 1)))
    v = v @ (ry @ rx @ rz).T + centre
    faces = [f for f in faces if np.linalg.norm(np.cross(v[f[1]] - v[f[0]], v[f[2]] - v[f[0]])) > 1e-7]
    source, normals, indexed = smooth_groups(v, faces)
    groups = {}
    for i, f in enumerate(faces):
        n = np.cross(v[f[1]] - v[f[0]], v[f[2]] - v[f[0]])
        axis = int(np.argmax(np.abs(n)))
        groups.setdefault((axis, n[axis] > 0), []).append(indexed[i])
    for (axis, _), tris in groups.items():
        keep = [i for i in range(3) if i != axis]
        used = sorted({int(k) for tri in tris for k in tri})
        local = {k: i for i, k in enumerate(used)}
        verts = v[source[used]]
        m.add(mat, verts, normals[used], verts[:, keep], [tuple(local[int(k)] for k in tri) for tri in tris], metres_per_uv=1)
    return v
