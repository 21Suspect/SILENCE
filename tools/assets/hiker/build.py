"""
The hikers of SILENCE as clothed people. Nothing is downloaded: a body form is built from the game's own joints, the garments are cut from
its surface with cloth to spare and left to hang on it (Blender's cloth solver), and the folds that come of that are baked down.

  blender --background --factory-startup --python tools/assets/hiker/build.py -- sew       # forms + simulation -> work/hiker/sewn.blend (about a minute)
  blender --background --factory-startup --python tools/assets/hiker/build.py -- look      # work/shots/hiker-*.jpg of the sewn clothes
  blender --background --factory-startup --python tools/assets/hiker/build.py -- bake      # low mesh, skin, atlas -> work/hiker/low.npz
  python tools/assets/hiker/maps.py                                                                         # -> public/world/hiker/ and game/data/hiker.json

Written in the game's axes (y up, -z ahead, metres, the pelvis at the origin; game/render/props/hiker-model.ts) and turned to Blender's on the
way in. The bind pose holds the arms ARM degrees out from the sides, so that the armpits are cut like a real jacket's.
"""
import math, os, sys
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
WORK, OUT, SHOTS = (os.path.join(ROOT, p) for p in ('work/hiker', 'public/world/hiker', 'work/shots'))
ARM, UPPER, FORE, THIGH, CALF = math.radians(38), .316, .254, .412, .411
SHOULDER, HIP, HEAD = np.array((.219, .52, 0)), np.array((.1, 0, 0)), np.array((0, .722, -.018))
rng = np.random.default_rng(11)

to_blender = lambda p: np.stack((np.asarray(p)[..., 0], -np.asarray(p)[..., 2], np.asarray(p)[..., 1]), -1)
to_game = lambda p: np.stack((np.asarray(p)[..., 0], np.asarray(p)[..., 2], -np.asarray(p)[..., 1]), -1)
fade = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


def arm_points(s):
    d = np.array((s * math.sin(ARM), -math.cos(ARM), 0)); a = SHOULDER * (s, 1, 1); return a, a + d * UPPER, a + d * (UPPER + FORE)


def leg_points(s):
    a = HIP * (s, 1, 1); return a, a - (0, THIGH, 0), a - (0, THIGH + CALF, 0)


def obj(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata(to_blender(verts).tolist(), [], [list(map(int, f)) for f in faces]); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o


def activate(o):
    for x in bpy.context.selected_objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o


def apply(o):
    activate(o)
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)


def coords(o):
    v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); return to_game(v.reshape(-1, 3))


def put(o, v): o.data.vertices.foreach_set('co', to_blender(v).astype(np.float32).ravel()); o.data.update()


def balls(chain, step=.014):
    """chain: rows of (x, y, z, rx, ry, rz); ellipsoids strung closely from row to row."""
    out = []
    for a, b in zip(chain[:-1], chain[1:]):
        a, b = np.array(a, float), np.array(b, float); n = max(1, int(np.linalg.norm(b[:3] - a[:3]) / step)); out += [a + (b - a) * i / n for i in range(n)]
    return out + [np.array(chain[-1], float)]


def form(name, chains, voxel=.012, smooth=8):
    """A closed body from strings of ellipsoids, welded by a voxel remesh and smoothed."""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1); unit = np.array([v.co[:] for v in bm.verts]); tri = np.array([[v.index for v in f.verts] for f in bm.faces]); bm.free()
    e = [q for c in chains for q in balls(c)]; v = np.concatenate([unit * q[3:] + q[:3] for q in e]); f = np.concatenate([tri + i * len(unit) for i in range(len(e))])
    o = obj(name, v, f[:, ::-1]); m = o.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel; m = o.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = smooth; apply(o)
    return o


def limb(points, radii, squash=1.): return [(*p, r, r, r * squash) for p, r in zip(points, radii)]


def along(p, a, b):
    """How far along a to b (0..1 and beyond), and the distance from that line."""
    d = b - a; t = ((p - a) @ d) / (d @ d); return t, np.linalg.norm(p - a - np.clip(t, 0, 1)[:, None] * d, axis=1)


def cut(o, keep, name):
    """The part of a form's skin where keep(vertices) holds, as a piece of cloth of its own."""
    v = coords(o); k = keep(v); c = o.copy(); c.data = o.data.copy(); c.name = name; bpy.context.scene.collection.objects.link(c)
    bm = bmesh.new(); bm.from_mesh(c.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.nonzero(~k)[0]], context='VERTS')
    # Only the largest piece, and its rim drawn smooth.
    bmesh.ops.delete(bm, geom=[x for x in bm.verts if not x.link_faces], context='VERTS')
    for _ in range(6):
        rim = [x for x in bm.verts if x.is_boundary]; new = {x: (x.co + sum((e.other_vert(x).co for e in x.link_edges if e.is_boundary), Vector())) / 3 for x in rim}
        for x, p in new.items(): x.co = p
    bm.to_mesh(c.data); bm.free(); return c


def hang(o, body, pins, surplus, frames=46, bend=2.2, stiff=14, gap=.004, pressure=0., self_hit=True, out=.004):
    """Lets a garment settle on the body: `surplus` more cloth than the form has, held where pins(vertices) says (1 fast .. 0 free)."""
    n = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('normal', n); put(o, coords(o) + to_game(n.reshape(-1, 3)) * (gap + out))
    g = o.vertex_groups.new(name='pin'); w = pins(coords(o))
    for i in np.nonzero(w > .01)[0]: g.add([int(i)], float(w[i]), 'REPLACE')
    if body and not body.modifiers.get('hit'): c = body.modifiers.new('hit', 'COLLISION'); body.collision.thickness_outer = gap; body.collision.cloth_friction = 14; body.collision.damping = .6
    m = o.modifiers.new('cloth', 'CLOTH'); s = m.settings; s.quality = 7; s.mass = .22; s.air_damping = 2.; s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff * .5; s.bending_model = 'ANGULAR'; s.bending_stiffness = bend; s.bending_damping = .6
    s.vertex_group_mass = 'pin'; s.pin_stiffness = 1.; s.shrink_min = -surplus
    if pressure: s.use_pressure = True; s.uniform_pressure_force = pressure
    k = m.collision_settings; k.distance_min = gap; k.collision_quality = 3; k.use_self_collision = self_hit; k.self_distance_min = .0035; k.self_friction = 6
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1): bpy.context.scene.frame_set(f)
    d = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(d)); o.modifiers.clear(); old = o.data; o.data = me; bpy.data.meshes.remove(old); bpy.context.scene.frame_set(1)
    v = coords(o); print('HUNG', o.name, len(v), 'vertices; low', v.min(0).round(2), 'high', v.max(0).round(2)); return o


def finish(o, levels=1, thick=.0022, hem=0):
    m = o.modifiers.new('sub', 'SUBSURF'); m.levels = levels; m = o.modifiers.new('thick', 'SOLIDIFY'); m.thickness = thick; m.offset = -1; m.use_rim = True; apply(o)
    o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); return o


def grid(rows, closed=True):
    """Quads of a rows x columns sheet."""
    r, k = rows; c = k if closed else k - 1
    return [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(r - 1) for j in range(c)]


def spline(t, p, u):
    """A smooth curve through p (rows) at t, read at u; its slopes are limited so that it never overshoots."""
    t, p, u = np.asarray(t, float), np.asarray(p, float), np.asarray(u, float); h = np.diff(t)[:, None]; d = np.diff(p, axis=0) / h; m = np.concatenate((d[:1], (d[:-1] + d[1:]) / 2, d[-1:]))
    flat = np.zeros_like(m, bool); flat[1:-1] = d[:-1] * d[1:] <= 0; m[flat] = 0; lim = 3 * np.minimum(np.abs(np.concatenate((d[:1], d))), np.abs(np.concatenate((d, d[-1:])))); m = np.clip(m, -lim, lim)
    i = np.clip(np.searchsorted(t, u, side='right') - 1, 0, len(t) - 2); x = ((u - t[i]) / h[i, 0])[:, None]; H = h[i]
    return (1 + 2 * x) * (1 - x) ** 2 * p[i] + x * (1 - x) ** 2 * H * m[i] + x * x * (3 - 2 * x) * p[i + 1] + x * x * (x - 1) * H * m[i + 1]


def strap(name, path, width, thick, onto=None, lift=.003, up=None, rows=60, crown=.25):
    """Webbing along a path, laid onto the surface of `onto` where given, with a rounded face."""
    path = np.asarray(path, float); t = np.concatenate(((0,), np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1)))); u = np.linspace(0, t[-1], rows)
    p = spline(t, path, u); nrm = np.zeros_like(p)
    if onto:
        tree = onto
        for i, q in enumerate(to_blender(p)):
            hit = tree.find_nearest(Vector(q)); nrm[i] = to_game(np.array(hit[1])); d = to_game(np.array(hit[0])) - p[i]
            nrm[i] *= 1 if nrm[i] @ (p[i] - (0, p[i][1], 0.02)) >= 0 else -1; p[i] = p[i] + d + nrm[i] * lift
        for _ in range(4): p[1:-1] = p[1:-1] * .5 + (p[:-2] + p[2:]) * .25; nrm[1:-1] = nrm[1:-1] * .5 + (nrm[:-2] + nrm[2:]) * .25
    else: nrm[:] = np.asarray(up, float)
    d = np.gradient(p, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); side = np.cross(d, nrm); side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9; nrm = np.cross(side, d)
    w = np.broadcast_to(np.interp(np.linspace(0, 1, rows), np.linspace(0, 1, np.size(width)), np.atleast_1d(width)), rows)[:, None] / 2
    ring = [(-1, 0), (-.92, 1), (-.4, 1 + crown), (.4, 1 + crown), (.92, 1), (1, 0)]
    v = np.stack([p + side * w * a + nrm * thick * b for a, b in ring], 1).reshape(-1, 3); o = obj(name, v, grid((rows, len(ring)))); return shade(o)


def band(name, centre, axis, onto, width, thick=.003, k=44, lift=.0015):
    """A sewn hem or an elastic: a band round `axis`, lying on the cloth it finds outwards from `centre`."""
    c, d = np.asarray(centre, float), np.asarray(axis, float) / np.linalg.norm(axis); e = np.cross(d, (0, 0, 1.)); e /= np.linalg.norm(e); f = np.cross(d, e); a = np.linspace(0, 2 * math.pi, k, endpoint=False); out = np.cos(a)[:, None] * e + np.sin(a)[:, None] * f; R = np.zeros((3, k))
    for i, h in enumerate((-.4, 0, .4)):
        for j in range(k):
            hit = onto.ray_cast(Vector(to_blender(c + d * h * width)), Vector(to_blender(out[j]))); R[i, j] = np.linalg.norm(to_game(np.array(hit[0])) - c - d * h * width) if hit[0] and hit[3] < .26 else np.nan
    r = np.nanmax(np.where(np.isnan(R), -1, R), 0); r = np.where(r <= 0, np.median(r[r > 0]), r)
    for _ in range(3): r = np.maximum(r * .8, (np.roll(r, 1) + r * 2 + np.roll(r, -1)) / 4)
    rows = [(-.5, -.004), (-.5, thick * .7), (-.42, thick), (.42, thick), (.5, thick * .7), (.5, -.004)]; v = np.concatenate([c + d * h * width + out * (r + lift + o)[:, None] for h, o in rows]); return shade(obj(name, v, grid((len(rows), k))))


def shade(o): o.data.polygons.foreach_set('use_smooth', np.ones(len(o.data.polygons), bool)); return o


def bvh(o):
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new(); bm.from_mesh(o.data); t = BVHTree.FromBMesh(bm); bm.free(); return t


def rounded(name, size, at, bevel=.006, turn=(0, 0, 0), segments=3):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.name = name; o.data.transform(Matrix.Diagonal((size[0], size[2], size[1], 1)))
    m = o.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = segments; apply(o); o.data.transform(Matrix.Rotation(turn[1], 4, 'Z') @ Matrix.Rotation(turn[0], 4, 'X') @ Matrix.Rotation(turn[2], 4, 'Y')); o.data.transform(Matrix.Translation(Vector(to_blender(np.array(at)))))
    return shade(o)


# ---------------------------------------------------------------- the pieces
TORSO = [(0, -.10, .004, .150, .06, .112), (0, .02, .004, .158, .06, .118), (0, .13, -.002, .142, .06, .105), (0, .22, -.006, .140, .06, .102), (0, .34, -.004, .160, .06, .116), (0, .44, .002, .168, .055, .118), (0, .500, .008, .150, .045, .098), (0, .545, .014, .098, .04, .080), (0, .585, .012, .070, .035, .070), (0, .63, .006, .058, .04, .060)]


def body(pad, sleeve, trouser, hood=0.):
    """The wearer, `pad` thicker round the trunk, `sleeve` round the arms, `trouser` round the legs, with a hood's room over the head."""
    chains = [[(x, y, z, a + pad, b + pad * .5, c + pad) for x, y, z, a, b, c in TORSO]]
    for s in (-1, 1):
        a, e, w = arm_points(s); mid = a + (e - a) * .45
        chains.append([(s * .045, .590, .014, .040 + pad * .5, .030 + pad * .4, .050 + pad * .6), (s * .12, .543, .010, .052 + pad * .6, .034 + pad * .5, .062 + pad * .7), (s * .185, .516, .004, .050 + pad * .7, .046 + pad * .5, .062 + pad * .7), *limb((a, mid, e, e + (w - e) * .3, w, w + (w - e) * .12), np.array((.054, .051, .043, .045, .032, .031)) + sleeve)])
        h, k, n = leg_points(s); chains.append([(*(h + (0, .02, .004)), .092 + trouser * .6, .06, .104 + trouser * .6), *limb((h - (0, .10, 0), h - (0, .24, .004), k, k - (0, .12, -.018), k - (0, .26, -.008), n), np.array((.084, .073, .058, .060, .048, .040)) + trouser)])
    if hood: chains += [[(0, .60, .012, .056 + hood, .04, .060 + hood), (0, .655, .006, .060 + hood, .045, .074 + hood), (0, .715, .002, .082 + hood, .05, .104 + hood), (0, .770, .002, .088 + hood, .05 + hood * .5, .114 + hood), (0, .812, .012, .076 + hood, .045 + hood * .6, .102 + hood)]]
    else: chains.append([(0, .66, -.004, .058, .04, .064), (0, .715, -.022, .066, .05, .080), (0, .775, -.012, .078, .07, .098)])
    return chains


def sew():
    bpy.ops.wm.read_factory_settings(use_empty=True); os.makedirs(WORK, exist_ok=True); bpy.context.scene.frame_end = 80
    ends = {s: arm_points(s) for s in (-1, 1)}
    # Trousers: hang from the belt over the thighs, stack a little on the gaiters.
    legs = form('legs', body(.004, 0, .014), .0125)
    slacks = hang(cut(legs, lambda v: (v[:, 1] < .06) & (v[:, 1] > -.80) & (np.abs(v[:, 0]) < .23), 'trousers'), legs, lambda v: np.maximum(fade(v[:, 1], -.02, .05), 1 - fade(v[:, 1], -.79, -.70)), .085, bend=1.4)
    # Gaiters: stiff cloth, strapped under the knee and over the boot.
    calves = form('calves', body(.0, 0, .019), .0115)
    gaiters = hang(cut(calves, lambda v: (v[:, 1] < -.50) & (v[:, 1] > -.85), 'gaiters'), calves, lambda v: np.maximum(fade(v[:, 1], -.525, -.505), 1 - fade(v[:, 1], -.845, -.82)), .05, bend=4., frames=34)
    # The shell jacket with its hood up, over a fleece: one piece, the face left open.
    bulk = form('bulk', body(.020, .017, .0, hood=.026), .0115)
    def wearable(v):
        k = (v[:, 1] > -.115) & ~((np.abs(v[:, 0]) < .24) & (v[:, 1] < -.115))
        for s, (a, e, w) in ends.items(): t, d = along(v, e, w); k &= ~((t > .955) & (d < .12) & (v[:, 0] * s > .2))
        face = (np.abs(v[:, 0]) / .080) ** 2.4 + (np.abs(v[:, 1] - .756) / .094) ** 2.4 < 1
        return k & ~(face & (v[:, 2] < -.02))
    def held(v):
        w = 1 - fade(v[:, 1], -.108, -.07)
        for s, (a, e, r) in ends.items(): t, d = along(v, e, r); w = np.maximum(w, fade(t, .86, .93) * (v[:, 0] * s > .2) * (d < .12))
        rim = (np.abs(v[:, 0]) / .088) ** 2.4 + (np.abs(v[:, 1] - .756) / .103) ** 2.4; w = np.maximum(w, (1 - fade(rim, 1.0, 1.35)) * (v[:, 2] < -.01))
        # The drawcord at the waist and the pack's straps gather the cloth without fixing it.
        return np.maximum(w, .16 * np.exp(-((v[:, 1] - .155) / .018) ** 2) * (np.abs(v[:, 0]) < .2))
    jacket = hang(cut(bulk, wearable, 'jacket'), bulk, held, .115, frames=52, bend=1.9)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'sewn.blend')); sew_pack()


def sew_pack():
    """The pack: a sewn bag blown full, its mouth rolled down. On its own step (`pack`), as the garments take most of the time."""
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, 'sewn.blend')); old = bpy.data.objects.get('pack')
    if old: bpy.data.objects.remove(old)
    for x, y, z, w, h, d in ((0, .335, .285, .285, .49, .185),):
        bpy.ops.mesh.primitive_cube_add(size=1); p = bpy.context.object; p.name = 'pack'; p.data.transform(Matrix.Diagonal((w, d, h, 1))); m = p.modifiers.new('b', 'BEVEL'); m.width = .035; m.segments = 3; m = p.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = .0105; apply(p); p.data.transform(Matrix.Translation(Vector(to_blender(np.array((x, y, z))))))
    q = coords(p); taper = 1 - .17 * fade(q[:, 1], .36, .58) - .06 * (1 - fade(q[:, 1], .09, .2)); q[:, 0] *= taper; q[:, 2] = .1925 + (q[:, 2] - .1925) * (1 - .20 * fade(q[:, 1], .36, .58)); put(p, q)
    def lashed(v):
        bands = .22 * np.maximum(np.exp(-((v[:, 1] - .22) / .012) ** 2), np.exp(-((v[:, 1] - .45) / .012) ** 2))
        return np.maximum.reduce([fade(-v[:, 2], -.202, -.196), bands, .8 * fade(v[:, 1], .545, .56)])
    hang(p, None, lashed, .09, frames=30, bend=3.2, pressure=2.6, out=0, self_hit=False)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'sewn.blend'))


def look(names=None):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, 'sewn.blend')); scene = bpy.context.scene
    tone = dict(jacket=(.30, .12, .05), trousers=(.055, .06, .05), gaiters=(.03, .033, .032), pack=(.07, .08, .06))
    for o in list(scene.objects):
        if o.name not in tone: o.hide_render = o.name not in (names or ()); continue
        m = bpy.data.materials.new(o.name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*tone[o.name], 1); b.inputs['Roughness'].default_value = .62; o.data.materials.clear(); o.data.materials.append(m); shade(o)
        s = o.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = 1
    stage(scene); shoot(scene, 'sewn', [('front', (.9, .55, -2.5), (0, -.05, 0), .75), ('back', (-1.1, .6, 2.4), (0, -.05, 0), .75), ('chest', (.45, .62, -1.05), (0, .42, 0), .75)])


def stage(scene):
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, -.93)); m = bpy.data.materials.new('floor'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.09, .085, .07, 1); bpy.context.object.data.materials.append(m)
    l = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); l.data.energy = 3.2; l.data.angle = .05; l.rotation_euler = (.85, .15, 2.5); scene.collection.objects.link(l)
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.5, .58, .66, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .75


def shoot(scene, tag, views, size=(620, 880)):
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam; os.makedirs(SHOTS, exist_ok=True)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 32; scene.cycles.use_denoising = True; scene.render.resolution_x, scene.render.resolution_y = size; scene.view_settings.view_transform = 'AgX'; scene.render.image_settings.file_format = 'JPEG'
    for name, eye, at, fov in views:
        e, a = Vector(to_blender(np.array(eye, float))), Vector(to_blender(np.array(at, float))); cam.location = e; cam.rotation_euler = (a - e).to_track_quat('-Z', 'Y').to_euler(); cam.data.angle = fov
        scene.render.filepath = os.path.join(SHOTS, f'hiker-{tag}-{name}.jpg'); bpy.ops.render.render(write_still=True)


# ---------------------------------------------------------------- trim, boots, head: laid on the sewn clothes
def loft(name, rings, k=40, power=None):
    """A closed tube through rings of (y, half width, half depth, z, x, squareness); rounded where squareness is under 1."""
    a = np.linspace(0, 2 * math.pi, k, endpoint=False); v = []
    for r in rings:
        y, w, d, z, x, q = (*r, *(0, 0, 1.)[len(r) - 3:]); c = lambda t: np.sign(t) * np.abs(t) ** q; v.append(np.stack((x + w * c(np.sin(a)), np.full(k, y), z - d * c(np.cos(a))), -1))
    v = np.concatenate(v); f = grid((len(rings), k)); f = [q[::-1] for q in f]; n = len(v); v = np.concatenate((v, [v[:k].mean(0), v[-k:].mean(0)]))
    # The ends face out too: wound the other way, unseen() took them for hidden and the pack's lid was an open pipe.
    f += [(n, j, (j + 1) % k) for j in range(k)] + [(n + 1, n - k + (j + 1) % k, n - k + j) for j in range(k)]; return shade(obj(name, v, f))


def curve_rings(rings, m=5):
    r = np.array([(*q, *(0, 0, 1.)[len(q) - 3:]) for q in rings], float); t = np.arange(len(r)); u = np.linspace(0, len(r) - 1, (len(r) - 1) * m + 1); return [tuple(q) for q in spline(t, r, u)]


def boot(s):
    """A leather walking boot, size 43, its ankle at the calf's end: sole with lugs, rubber rand, laces over hooks, padded collar."""
    base = np.array(leg_points(s)[2]); parts = []
    shape = curve_rings([(-.088, .043, .137, -.046, 0, .74), (-.074, .047, .141, -.047, 0, .75), (-.054, .0475, .138, -.045, 0, .77), (-.034, .0455, .126, -.038, 0, .80), (-.014, .042, .104, -.022, 0, .86), (.006, .041, .082, -.007, 0, .92), (.034, .043, .067, .004, 0, .97), (.066, .046, .064, .008), (.092, .048, .063, .009)], 6)
    up = loft('boot', shape, 56); v = coords(up); toe = fade(-v[:, 2], .06, .16); v[:, 0] += -s * .010 * toe; v[:, 1] += .012 * fade(-v[:, 2], .13, .185) * (v[:, 1] < -.05); v[:, 1] += .004 * np.sin(v[:, 2] * 170) * np.exp(-((v[:, 2] + .085) / .022) ** 2) * (v[:, 1] > -.05); put(up, v); parts.append(up)
    outline = lambda y, g, cut=0.: (y, .047 + g, .143 + g, -.046, 0, .72)
    sole = loft('sole', [outline(-.106, -.005), outline(-.104, -.001), outline(-.095, .001), outline(-.086, .0005), outline(-.080, -.003)], 72); v = coords(sole); lug = (np.sin(v[:, 2] * 2 * math.pi / .021) > .1) & (v[:, 1] < -.095); v[:, 1] += np.where(lug, .0045, 0); v[:, 0] -= s * .010 * fade(-v[:, 2], .06, .16); v[:, 1] += .012 * fade(-v[:, 2], .13, .185); v[:, 1] += np.where(np.abs(v[:, 2] - .012) < .016, .009 * (v[:, 1] < -.095), 0); put(sole, v); parts.append(shade(sole))
    t = bvh(up)
    for j in range(7):
        y, z = -.026 + j * .0165, -.105 + j * .0125 if j < 4 else -.066 + (j - 4) * .002
        parts.append(strap('lace', [(-.026, y, z + .012), (0, y + .004, z - .006), (.026, y, z + .012)], .0042, .0022, t, .0022, rows=14, crown=.7))
        for q in (-1, 1): parts.append(rounded('hook', (.007, .008, .005), (q * .028, y, z + .012), .002, segments=2))
    for o in parts: o.data.transform(Matrix.Translation(Vector(to_blender(base)))); o.name += 'LR'[s > 0]
    return parts


def head():
    """What the hood leaves open: a knitted hat, a fleece tube pulled over the nose, a strip of face, dark glacier glasses, a headlamp."""
    c = np.array((0, .748, -.006)); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=6, radius=1); u = to_game(np.array([v.co[:] for v in bm.verts])); f = [[v.index for v in q.verts] for q in bm.faces]; bm.free()
    x, y, z = u.T; g = lambda px, py, sx, sy: np.exp(-((x - px) / sx) ** 2 - ((y - py) / sy) ** 2) * (z < 0)
    r = np.stack((.0745 * x, .112 * y, .096 * z), -1); r[:, 0] *= 1 - .17 * fade(-y, .1, .95); r[:, 2] *= 1 - .10 * fade(-y, .35, 1)
    d = .024 * np.exp(-(x / .16) ** 2 - ((y + .10) / .17) ** 2) + .010 * np.exp(-(x / .11) ** 2 - ((y - .16) / .2) ** 2) + .007 * g(0, .33, .7, .10) - .011 * (g(.42, .12, .2, .12) + g(-.42, .12, .2, .12)) + .006 * (g(.5, -.16, .22, .16) + g(-.5, -.16, .22, .16)) + .007 * g(0, -.62, .3, .14); r[:, 2] -= d * (z < .1)
    face = shade(obj('face', r + c, f))
    parts = [face]; t = bvh(face)
    # Fleece tube: from the nose bridge down into the collar, slumped in folds.
    k, m = 72, 34; a = np.linspace(0, 2 * math.pi, k, endpoint=False); v = []
    for i in range(m):
        q = i / (m - 1); h = -.002 - .125 * q
        for w in a:
            dirn = np.array((math.sin(w), 0, -math.cos(w))); front = max(0, -dirn[2]); y0 = c[1] + h + (-.052 + .050 * front ** 3) * (1 - q)
            hit = t.ray_cast(Vector(to_blender(np.array((0, max(y0, c[1] - .088), c[2])) + dirn * .3)), Vector(to_blender(-dirn))); rad = np.linalg.norm(to_game(np.array(hit[0])) - np.array((0, max(y0, c[1] - .088), c[2]))) if hit[0] else .06
            rad = max(rad, .062) + .0075 + .0035 * math.sin(h * 210 + 1.5 * math.sin(w * 2 + 1) + .8 * math.sin(w * 3)) * fade(q, .05, .4) + .002 * math.sin(w * 7 + h * 60); v.append(np.array((0, y0, c[2])) + dirn * rad)
    parts.append(shade(obj('tube', np.array(v), [q[::-1] for q in grid((m, k))])))
    # Hat: ribbed cuff low on the brow.
    v = []; m = 40
    for i in range(m):
        q = i / (m - 1); e = math.pi * .5 * q; cuff = q < .22
        for w in a: rib = .0011 * math.sin(w * 36); R = (.0815 + (.0055 if cuff else 0)) * math.cos(e) ** .62 + rib; v.append((R * math.sin(w), c[1] + .036 + .088 * math.sin(e) + .002 * math.sin(w * 2), c[2] - R * 1.24 * math.cos(w)))
    parts.append(shade(obj('hat', np.array(v), [q[::-1] for q in grid((m, k))])))
    # Glasses: two dark wraparound lenses in a thin frame, side pieces under the hat.
    for s in (-1, 1):
        n, m = 14, 8; v = []
        for i in range(m):
            for j in range(n):
                p, q = j / (n - 1) * 2 - 1, i / (m - 1) * 2 - 1; bow = math.sqrt(max(0, 1 - abs(p) ** 3.2)); X = .0355 + p * .0305; Y = q * .0205 * bow - .003 * p; v.append((s * X, c[1] + .017 + Y, c[2] - .121 + .62 * abs(X) ** 1.75 * 3.2 + .10 * abs(Y) - .003 * bow))
        lens = obj('lens', np.array(v), grid((m, n), False) if s > 0 else [q[::-1] for q in grid((m, n), False)]); mod = lens.modifiers.new('t', 'SOLIDIFY'); mod.thickness = .0022; apply(lens); parts.append(shade(lens))
        parts.append(strap('frame', [(s * .064, c[1] + .020, c[2] - .098), (s * .078, c[1] + .022, c[2] - .06), (s * .082, c[1] + .020, c[2] - .01), (s * .080, c[1] + .008, c[2] + .02)], (.013, .006, .005, .005), .003, None, up=(s, 0, 0), rows=20))
    parts.append(strap('frame', [(-.012, c[1] + .022, c[2] - .1225), (0, c[1] + .027, c[2] - .126), (.012, c[1] + .022, c[2] - .1225)], .004, .003, None, up=(0, .3, -1), rows=8))
    # Headlamp on the hat's cuff.
    lamp = c + (0, .058, -.108); b = [(.0875 * math.sin(w), c[1] + .054 + .006 * math.cos(w), c[2] - .1095 * math.cos(w)) for w in np.linspace(.0, 2 * math.pi, 40)]
    parts.append(ringband('band', b, .021)); parts += [rounded('lamp', (.052, .033, .026), lamp + (0, 0, -.006), .009, (.12, 0, 0), 5), rounded('lampface', (.040, .022, .006), lamp + (0, -.001, -.0195), .003, (.12, 0, 0), 3)]
    return parts


def ringband(name, loop, width):
    p = np.array(loop[:-1]); c = p.mean(0); out = p - c; out[:, 1] = 0; out /= np.linalg.norm(out, axis=1, keepdims=True); v = np.stack([p + out * o + (0, h, 0) for h, o in ((-width / 2, 0), (-width / 2, .0018), (0, .0026), (width / 2, .0018), (width / 2, 0))], 0).reshape(-1, 3); return shade(obj(name, v, [q[::-1] for q in grid((5, len(p)))]))


# ---------------------------------------------------------------- dressing, colours, skin, bake
def slope(o):
    """Cut with the arms out, a sleeve heaps up over the joint when the arm hangs. Real jackets are cut lower there: the cap is taken in and down."""
    p = coords(o)
    for s in (-1, 1):
        q = np.array((s * .235, .565, 0)); w = np.exp(-((p - q) ** 2 / (.080 ** 2, .085 ** 2, .13 ** 2)).sum(1))[:, None]; p = p + w * (-s * .026, -.027, 0); p[:, 2] *= 1 - .10 * w[:, 0]
    put(o, p)


def ease_armpits(o):
    """The cloth heaps up under the arm in the settling, and an arm that hangs presses the heap into hard creases: it is ironed out there."""
    p = coords(o); w = np.zeros(len(p))
    for s in (-1, 1): w = np.maximum(w, np.exp(-((p - (s * .172, .425, .004)) ** 2 / (.075 ** 2, .095 ** 2, .11 ** 2)).sum(1)))
    g = o.vertex_groups.new(name='armpit')
    for i in np.nonzero(w > .02)[0]: g.add([int(i)], float(min(1, w[i] * 1.3)), 'REPLACE')
    m = o.modifiers.new('iron', 'SMOOTH'); m.factor = .5; m.iterations = 60; m.vertex_group = 'armpit'; apply(o)


def lift_front(pieces):
    """The hem curves up in front, clear of the crotch, and hangs lower behind, as a shell jacket is cut."""
    for o in pieces: p = coords(o); p[:, 1] += .027 * fade(-p[:, 1], -.02, .11) * fade(-p[:, 2], -.15, .15); put(o, p)


def ease_hem(jacket, trousers):
    """A thigh that swings forward must not come through the hem: the skirt of the jacket stands off, and the trousers under it are taken in."""
    for o, amount in ((jacket, lambda y: .021 * (1 - fade(y, -.10, .04))), (trousers, lambda y: -.019 * fade(y, -.21, -.09))):
        n = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('normal', n); p = coords(o); n = to_game(n.reshape(-1, 3)); n[:, 1] = 0
        put(o, p + n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-6) * amount(p[:, 1])[:, None] * (np.abs(p[:, 0]) < .26)[:, None])


def dress():
    """Everything sewn or strapped onto the settled clothes. Returns name -> list of objects; the cloth pieces come first."""
    D = bpy.data.objects; slope(D['jacket']); ease_armpits(D['jacket']); ease_hem(D['jacket'], D['trousers']); on, sack = bvh(D['jacket']), bvh(D['pack']); mirror = lambda path: [(-x, y, z) for x, y, z in path]; parts = dict(jacket=[], trousers=[], gaiters=[], pack=[], boot=[], head=[])
    j = parts['jacket']; front = [(0, .652, -.115), (0, .60, -.10), (0, .50, -.12), (0, .38, -.15), (0, .24, -.14), (0, .10, -.14), (0, -.02, -.14), (0, -.105, -.14)]
    j.append(strap('flap', front, .026, .0022, on, .0018, rows=40)); j.append(strap('zip', front, .0065, .0036, on, .0024, rows=40, crown=.5)); j.append(rounded('puller', (.006, .024, .004), to_game(np.array(on.ray_cast(Vector((0, .5, .575)), Vector((0, -1, 0)))[0])) + (.004, -.014, -.008), .0016, segments=2))
    bm = bmesh.new(); bm.from_mesh(D['jacket'].data); rim = to_game(np.array([x.co[:] for x in bm.verts if x.is_boundary])); bm.free(); rim = rim[(rim[:, 1] > .62) & (rim[:, 2] < 0)]; a = np.arctan2(rim[:, 0], rim[:, 1] - .756); order = np.argsort(a); rim = rim[order][::3]
    j.append(strap('flap', np.concatenate((rim, rim[:1])), .015, .0026, on, .0012, rows=72, crown=.6))
    for q in (lambda x: x, mirror):
        j.append(strap('pocketzip', q([(.062, .425, -.14), (.085, .36, -.14), (.102, .30, -.13)]), .009, .003, on, .0018, rows=14)); j.append(strap('pocketzip', q([(.105, .10, -.12), (.128, .03, -.11), (.142, -.04, -.10)]), .010, .003, on, .0018, rows=14))
        # Shoulder straps: padded over the shoulder, webbing below; they belong to the pack and come off with it.
        parts['pack'] += [strap('padding', q([(.066, .585, .140), (.082, .612, .060), (.098, .585, -.05), (.112, .50, -.125), (.124, .40, -.15), (.142, .31, -.135)]), (.05, .062, .060, .055, .042), .013, on, .003, rows=34, crown=.18), strap('webbing', q([(.142, .315, -.135), (.160, .24, -.10), (.172, .18, -.01), (.158, .135, .09), (.12, .115, .185)]), .022, .0024, on, .004, rows=26)]
        parts['pack'] += [strap('reflect', q([(.117, .455, -.145), (.1205, .425, -.15)]), .034, .0146, on, .0036, rows=6, crown=.18), rounded('ladder', (.034, .022, .008), to_game(np.array(on.find_nearest(Vector(to_blender(np.array(q([(.148, .292, -.14)])[0]))))[0])) + (0, 0, -.007), .003, (.2, 0, 0), 2)]
        parts['pack'] += [strap('belt', q([(.10, .07, .19), (.165, .065, .10), (.185, .055, 0), (.14, .045, -.10), (.075, .04, -.14)]), (.055, .075, .07, .045), .011, on, .003, rows=30, crown=.2), strap('webbing', q([(.080, .04, -.14), (.022, .038, -.15)]), .026, .0026, on, .006, rows=8)]
        parts['pack'] += [strap('compress', q([(.128, y, .195), (.140, y + .01, .24), (.137, y + .015, .33), (.118, y + .02, .372)]), .018, .0024, sack, .003, rows=20) for y in (.20, .43)]
    parts['pack'] += [strap('webbing', [(-.110, .432, -.15), (0, .436, -.165), (.110, .432, -.15)], .018, .0024, on, .012, rows=20), rounded('buckle', (.034, .024, .011), to_game(np.array(on.ray_cast(Vector((0, .5, .436)), Vector((0, -1, 0)))[0])) + (0, 0, -.019), .004, segments=3), rounded('buckle', (.052, .036, .013), to_game(np.array(on.ray_cast(Vector((0, .5, .038)), Vector((0, -1, 0)))[0])) + (0, 0, -.013), .005, segments=3)]
    j.append(band('flap', (0, -.096, .003), (0, 1, 0), on, .034, k=72))
    for s in (-1, 1): a, e, w = arm_points(s); j.append(band('flap', a + (w - a) * .955, w - a, on, .034, k=36))
    for s in (-1, 1): q = leg_points(s)[1]; parts['gaiters'] += [band('webbing', (q[0], -.522, .004), (0, 1, 0), bvh(D['gaiters']), .026, .0026, k=40), band('webbing', (q[0], -.832, .0), (0, 1, 0), bvh(D['gaiters']), .016, .0022, k=40)]
    # The bag's lid, lashed down, a stash pocket, a bottle and the sleeping mat.
    lid = loft('lid', curve_rings([(.555, .118, .076, .272, 0, .74), (.572, .134, .092, .276, 0, .72), (.606, .136, .094, .278, 0, .72), (.634, .122, .080, .272, 0, .74), (.644, .096, .058, .268, 0, .78)], 5), 64); v = coords(lid); v += .0035 * np.stack((np.sin(v[:, 1] * 160 + 3 * np.sin(v[:, 0] * 30)), .6 * np.sin(v[:, 0] * 60 + v[:, 2] * 40), np.sin(v[:, 1] * 140 + v[:, 0] * 45)), -1); put(lid, v); parts['pack'].append(lid)
    parts['pack'] += [strap('compress', [(x, .60, .372), (x * 1.02, .54, .384), (x, .44, .386), (x, .36, .386)], .018, .0024, None, up=(0, 0, 1), rows=18) for x in (-.07, .07)] + [rounded('ladder', (.03, .022, .008), (x, .475, .391), .003, segments=2) for x in (-.07, .07)]
    pocket = loft('pocket', curve_rings([(.125, .080, .020, .372, 0, .7), (.145, .096, .030, .374, 0, .66), (.24, .098, .034, .376, 0, .66), (.318, .092, .024, .372, 0, .7), (.328, .086, .016, .370, 0, .74)], 5), 56); v = coords(pocket); v[:, 2] += .004 * np.sin(v[:, 1] * 95 + 2 * np.sin(v[:, 0] * 42)) * np.sin(v[:, 0] * 33 + 1); put(pocket, v); parts['pack'] += [pocket, strap('reflect', [(-.055, .288, .407), (0, .288, .410), (.055, .288, .407)], .016, .002, None, up=(0, 0, 1), rows=10)]
    bottle = loft('bottle', curve_rings([(.10, .030, .030, .235, .172), (.106, .036, .036, .235, .172), (.262, .036, .036, .235, .172), (.285, .024, .024, .235, .172), (.288, .021, .021, .235, .172)], 4), 32); cap = loft('cap', [(.287, .022, .022, .235, .172), (.289, .0235, .0235, .235, .172), (.316, .0235, .0235, .235, .172), (.319, .021, .021, .235, .172)], 32); sleeve = loft('pocket', curve_rings([(.092, .034, .036, .235, .168), (.10, .041, .042, .235, .168), (.17, .042, .044, .235, .168), (.192, .040, .041, .235, .168)], 4), 40); parts['pack'] += [bottle, cap, sleeve]
    mat = loft('mat', curve_rings([(-.205, .046, .046), (-.200, .056, .056), (.200, .056, .056), (.205, .046, .046)], 4), 48); v = coords(mat); a = np.arctan2(v[:, 0], v[:, 2]); r = np.hypot(v[:, 0], v[:, 2]) * (1 + .018 * np.sin(a * 2 + 1)) + .0035 * (np.abs(((a / math.pi) + .3) % 2 - 1) < .06); put(mat, np.stack((v[:, 1], .060 + r * np.sin(a), .278 + r * np.cos(a)), -1)); parts['pack'].append(mat)
    for x in (-.115, .115): b = [(x, .060 + .0585 * math.sin(w), .278 + .0585 * math.cos(w)) for w in np.linspace(0, 2 * math.pi, 28)]; parts['pack'].append(strap('compress', b, .018, .0022, None, up=(1, 0, 0), rows=30) if False else loop_strap('compress', x, .060, .278, .0575))
    for q in (lambda x: x, mirror): parts['gaiters'].append(rounded('buckle', (.006, .02, .026), q([(.158, -.525, .006)])[0], .002, segments=2))
    lift_front([D['jacket']] + parts['jacket']); parts['boot'] = boot(-1) + boot(1); parts['head'] = head(); return parts


def loop_strap(name, x, y, z, r, width=.018):
    a = np.linspace(0, 2 * math.pi, 36, endpoint=False); v = np.stack([np.stack((np.full(36, x + dx), y + (r + o) * np.sin(a), z + (r + o) * np.cos(a)), -1) for dx, o in ((-width / 2, 0), (-width / 2, .0022), (width / 2, .0022), (width / 2, 0))]).reshape(-1, 3); return shade(obj(name, v, grid((4, 36))))


def value_noise(p, scale, seed=0):
    q = p * scale + seed * 17.3; i = np.floor(q).astype(np.int64); f = q - i; f = f * f * (3 - 2 * f); out = 0
    for c in range(8):
        o = np.array((c & 1, c >> 1 & 1, c >> 2)); h = i + o; n = (h[:, 0] * 374761393 ^ h[:, 1] * 668265263 ^ h[:, 2] * 1274126177) & 0xffffffff; n = ((n ^ n >> 13) * 1274126177) & 0xffffffff; out = out + ((n ^ n >> 16) & 0xffff) / 65535 * np.prod(np.where(o, f, 1 - f), 1)
    return out


# Linear albedo and roughness. The coat's own pieces are painted in greys: the game multiplies them by the owner's colour.
TONES = dict(jacket=(.62, .70), flap=(.62, .68), pocketzip=(.05, .5), zip=(.045, .42), puller=(.5, .35), trousers=((.050, .052, .043), .84), gaiters=((.026, .028, .027), .66), pack=((.066, .074, .050), .74), lid=((.060, .067, .046), .74), pocket=((.052, .058, .043), .78), padding=((.030, .032, .029), .82),
    belt=((.030, .032, .029), .82), webbing=((.036, .037, .033), .7), compress=((.036, .037, .033), .7), reflect=((.36, .36, .34), .36), ladder=((.018, .018, .018), .42), buckle=((.018, .018, .018), .42), bottle=((.30, .32, .33), .30), cap=((.02, .02, .02), .45), mat=((.12, .135, .135), .88), boot=((.082, .052, .032), .62), sole=((.018, .018, .017), .86),
    lace=((.16, .12, .07), .8), hook=((.30, .28, .24), .35), face=((.40, .235, .165), .5), tube=((.085, .092, .10), .95), hat=((.070, .040, .032), .97), lens=((.012, .015, .018), .07), frame=((.022, .021, .020), .38), band=((.045, .046, .046), .8), lamp=((.055, .056, .055), .42), lampface=((.62, .60, .52), .15))
COAT = ('jacket', 'flap', 'pocketzip', 'zip', 'puller')


def paint(o):
    kind = o.name.split('.')[0].rstrip('LR'); tone, rough = TONES[kind]; p = coords(o); n = len(p); c = np.repeat(np.atleast_2d(np.broadcast_to(np.asarray(tone, float), 3)), n, 0).copy(); r = np.full(n, float(rough)); mud = np.array((.085, .064, .041)); y = p[:, 1]
    cloud = value_noise(p, 9, 1) * .6 + value_noise(p, 31, 2) * .4; fine = value_noise(p, 120, 3)
    if kind in ('jacket', 'flap'):
        # A darker yoke over shoulders and hood, dark cuffs and elbows, faded where the straps rub.
        yoke = fade(y - .40 - .20 * np.abs(p[:, 0]) + .5 * np.maximum(0, p[:, 2]) * 0, -.0015, .0015) * (1 - fade(y, .645, .648)); dark = yoke * .9
        for s in (-1, 1): a, e, w = arm_points(s); t, d = along(p, a, w); u = t * (UPPER + FORE); arm = (p[:, 0] * s > .16) & (d < .12); dark = np.where(arm, np.maximum(fade(u, UPPER + FORE - .045, UPPER + FORE - .043), dark * (1 - fade(u, .135, .137))), dark)
        c *= (1 - .56 * dark)[:, None]; dirt = .55 * (1 - fade(y, -.12, .10)) * fade(cloud, .4, .75); c = c * (1 - .16 * fade(cloud, .45, .8)[:, None]) * (1 - dirt[:, None] * .45); r += .16 * cloud - .05
    elif kind == 'trousers': knee = np.exp(-((y + .41) / .085) ** 2) * (p[:, 2] < .01); c *= (1 - .28 * knee)[:, None]; k = np.clip(.75 * fade(-y, .34, .78) * fade(cloud, .35, .7) + .5 * knee * fade(cloud, .45, .7), 0, .8)[:, None]; c = c * (1 - k) + mud * k; c *= (1 + .16 * (fine - .5))[:, None]
    elif kind in ('gaiters', 'boot', 'sole', 'lace', 'hook'): k = np.clip(fade(-y, .60, .93) * (.10 + .75 * fade(cloud, .42, .72)) + .5 * (y < -.905), 0, .78)[:, None]; c = c * (1 - k) + mud * (.8 + .4 * fine[:, None]) * k; r = r * (1 - k[:, 0]) + .93 * k[:, 0]
    elif kind == 'face': c *= (1 - .22 * np.exp(-((y - .765) / .014) ** 2) * (np.abs(p[:, 0]) > .012) * (np.abs(p[:, 0]) < .06))[:, None]; c[:, 0] *= 1 + .12 * np.exp(-((y - .742) / .02) ** 2)
    else: k = (.32 * fade(cloud, .5, .8) * (kind not in ('lens', 'lampface', 'reflect')))[:, None]; c = c * (1 - k) + mud * k * .8
    if kind == 'boot': c = np.where((y[:, None] < -.823 - .058) , c * .32, c); c = np.where((y[:, None] > -.823 + .062), c * .45, c)
    for name, data in (('Col', c), ('Rough', np.repeat(r[:, None], 3, 1))):
        a = o.data.color_attributes.get(name) or o.data.color_attributes.new(name=name, type='FLOAT_COLOR', domain='POINT'); a.data.foreach_set('color', np.concatenate((np.clip(data, 0, 1), np.ones((n, 1))), 1).astype(np.float32).ravel())


BONES = ('root', 'torso', 'head', 'arm0', 'elbow0', 'leg0', 'calf0', 'foot0', 'arm1', 'elbow1', 'leg1', 'calf1', 'foot1')


def follow_legs(p):
    """How far the thigh carries cloth at the height of the hips, for the trousers and the jacket's skirt alike."""
    return fade(-p[:, 1], -.01, .13)


def weights(part, kind, p):
    """n x 13 weights. Pieces that lie on the jacket bend with it."""
    w = np.zeros((len(p), 13)); y = p[:, 1]
    if part == 'head':
        w[:, 2] = 1 if kind != 'tube' else fade(y, .625, .70)
    elif part == 'boot': w[np.arange(len(p)), np.where(p[:, 0] < 0, 7, 12)] = 1
    elif part == 'pack' and kind not in ('padding', 'webbing', 'belt', 'reflect', 'ladder', 'buckle'): pass
    elif part in ('jacket', 'pack'):
        for i, s in ((0, -1), (1, 1)):
            a, e, r = arm_points(s); d = (e - a) / UPPER; u = (p - a) @ d; off = np.linalg.norm(p - a - u[:, None] * d, axis=1); k = fade(u + .35 * (p[:, 0] * s - .2), -.045, .075) * (1 - fade(off, .105, .15)) * (p[:, 0] * s > .08); b = fade(u, UPPER - .05, UPPER + .05); w[:, 3 + i * 5] = k * (1 - b); w[:, 4 + i * 5] = k * b
        w[:, 2] = fade(y, .63, .705) * (1 - w[:, 3:].sum(1)) * (part == 'jacket'); side = fade(p[:, 0], -.05, .05)
        # The skirt goes with the thigh under it, all of it in front and half behind, where a lifted thigh leaves it. Stiff, a stride cut through it.
        skirt = follow_legs(p) * (.5 + .5 * fade(-p[:, 2], -.06, .06)) * (1 - w[:, 2:].sum(1)); w[:, 5], w[:, 10] = skirt * (1 - side), skirt * side
        w[:, 0] = .55 * (1 - fade(y, -.10, .03)) * (1 - w[:, 2:].sum(1))
    else:
        side = fade(p[:, 0], -.022, .022)
        for i, k in ((0, 1 - side), (1, side)): hip = follow_legs(p) * k; knee = fade(-y, THIGH - .055, THIGH + .055); ankle = .7 * fade(-y, .795, .85); w[:, 5 + i * 5] = hip * (1 - knee); w[:, 6 + i * 5] = hip * knee * (1 - ankle); w[:, 7 + i * 5] = hip * knee * ankle
        w[:, 0] = .5 * (1 - w[:, 3:].sum(1))
    w[:, 1] += 1 - w.sum(1); return w


def soften(p, edges, w, rounds=8):
    """The jacket's weights spread along its cloth: a sleeve's pull that ends within a hand's width pinches the armpit and heaps the shoulder."""
    near = p.round(4); _, back = np.unique(near, axis=0, return_inverse=True); back = back.reshape(-1); n = back.max() + 1; e = back[edges]; e = np.concatenate((e, e[:, ::-1])); count = np.bincount(back, minlength=n)[:, None]
    f = np.zeros((n, w.shape[1])); np.add.at(f, back, w); f /= count; deg = np.maximum(np.bincount(e[:, 0], minlength=n), 1)[:, None]
    for _ in range(rounds): g = np.zeros_like(f); np.add.at(g, e[:, 0], f[e[:, 1]]); f = .5 * f + .5 * g / deg
    return f[back]


def like_cloth(p, cloth, w):
    """What is sewn or strapped onto the jacket takes the weights of the cloth under it."""
    out = np.empty((len(p), w.shape[1]))
    for i in range(0, len(p), 512): d = ((p[i:i + 512, None] - cloth[None]) ** 2).sum(-1); k = np.argsort(d, 1)[:, :6]; q = 1 / (np.take_along_axis(d, k, 1) + 1e-5); out[i:i + 512] = (w[k] * q[..., None]).sum(1) / q.sum(1, keepdims=True)
    return out


def strongest(w):
    keep = np.argsort(-w, 1)[:, :4]; v = np.take_along_axis(w, keep, 1); return keep, v / v.sum(1, keepdims=True)


def unseen(pairs):
    """Takes away the low faces that nobody can ever see: strap undersides, the head under the hat, trousers under the jacket. Not the jacket's own: an arm lifts."""
    from mathutils.bvhtree import BVHTree
    V, F, n = [], [], 0
    for _, _, hi, _ in pairs: v = to_blender(coords(hi)); V.append(v); F += [[i + n for i in q.vertices] for q in hi.data.polygons]; n += len(v)
    tree = BVHTree.FromPolygons(np.concatenate(V).tolist(), F); g = np.arange(60) + .5; z = 1 - 2 * g / 60; a = g * 2.39996; rays = np.stack((np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z), -1); gone = 0
    for part, kind, hi, low in pairs:
        if kind in ('jacket', 'tube', 'lens', 'frame', 'band', 'flap'): continue
        bm = bmesh.new(); bm.from_mesh(low.data); dead = []
        for f in bm.faces:
            c, m = f.calc_center_median(), f.normal; p = c + m * .004; up = rays[rays @ np.array(m) > .12]
            if not any(tree.ray_cast(p, Vector(d), .1)[0] is None for d in up): dead.append(f)
        lost = set(dead); dead = [f for f in dead if all(g in lost for v in f.verts for g in v.link_faces)]
        if len(dead) < len(bm.faces): bmesh.ops.delete(bm, geom=dead, context='FACES'); gone += len(dead)
        bm.to_mesh(low.data); bm.free()
    print('UNSEEN', gone, 'faces taken away')


def pattern(o, kind):
    """Marks seams the way a garment is cut: panels by the side they face (of the arm, for a sleeve), read off the piece without its folds; crumbs join their neighbour."""
    me = o.data; p = coords(o); nf = len(me.polygons); fv = [list(q.vertices) for q in me.polygons]; ev = np.empty(len(me.edges) * 2, int); me.edges.foreach_get('vertices', ev); ev = ev.reshape(-1, 2)
    n = np.zeros_like(p); fn = np.empty(nf * 3, np.float32); me.polygons.foreach_get('normal', fn); fn = to_game(fn.reshape(-1, 3)); area = np.empty(nf); me.polygons.foreach_get('area', area)
    for i, q in enumerate(fv): n[q] += fn[i] * area[i]
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    for _ in range(14 if kind in ('jacket', 'trousers', 'gaiters', 'pack') else 2):
        m = n.copy(); np.add.at(m, ev[:, 0], n[ev[:, 1]]); np.add.at(m, ev[:, 1], n[ev[:, 0]]); n = m / (np.linalg.norm(m, axis=1, keepdims=True) + 1e-9)
    N = np.array([n[q].mean(0) for q in fv]); C = np.array([p[q].mean(0) for q in fv]); axes = np.repeat(np.concatenate((np.eye(3), -np.eye(3)))[None], nf, 0); zone = np.zeros(nf, int)
    if kind == 'jacket':
        for s in (-1, 1):
            a, e, w = arm_points(s); d = (w - a) / np.linalg.norm(w - a); u = (C - a) @ d; arm = (u > -.01) & (C[:, 0] * s > .17); zone[arm] = 1 + (s > 0); f = np.cross(d, (0, 0, 1.)); axes[arm] = np.array((f, (0, 0, 1.), d * .2, -f, (0, 0, -1.), -d * .2))
        zone[C[:, 1] > .60] = 3
    elif kind in ('trousers', 'gaiters'): zone = (C[:, 0] > 0).astype(int); axes[:, (1, 4)] *= .2
    label = zone * 6 + np.einsum('ij,ikj->ik', N, axes).argmax(1); by = {}
    for i, q in enumerate(fv):
        for a, b in zip(q, q[1:] + q[:1]): by.setdefault((min(a, b), max(a, b)), []).append(i)
    near = [[] for _ in range(nf)]; L = lambda k: np.linalg.norm(p[k[0]] - p[k[1]])
    for k, q in by.items():
        for x in q:
            for y in q:
                if x != y: near[x].append((y, L(k)))
    def parts():
        comp = np.full(nf, -1); c = 0
        for i in range(nf):
            if comp[i] >= 0: continue
            comp[i] = c; todo = [i]
            while todo:
                x = todo.pop()
                for y, _ in near[x]:
                    if comp[y] < 0 and label[y] == label[i]: comp[y] = c; todo.append(y)
            c += 1
        return comp
    for _ in range(12):
        comp = parts(); size = np.bincount(comp, area); small = np.nonzero(size < .035 * area.sum())[0]; moved = False
        for c in small[np.argsort(size[small])]:
            faces = np.nonzero(comp == c)[0]; border = {}
            for x in faces:
                for y, l in near[x]:
                    if comp[y] != c: border[label[y]] = border.get(label[y], 0) + l
            if border: label[faces] = max(border, key=border.get); moved = True
        if not moved: break
    comp = parts(); seam = np.array([len({comp[f] for f in by.get((min(a, b), max(a, b)), [])}) > 1 for a, b in ev]); me.edges.foreach_set('use_seam', seam); return comp.max() + 1


BUDGET = dict(jacket=6600, trousers=2600, gaiters=2000, pack=1200, lid=300, pocket=260, bottle=200, cap=90, mat=300, boot=700, sole=420, face=900, tube=1500, hat=560, lens=420, lamp=200, lampface=60, padding=330, lace=90, hook=44, buckle=80, ladder=70, puller=60)
SIZE = 2048
GROUP = dict(trousers=5, boot=4, flap=1, pocketzip=1, padding=1, belt=1, lid=1, pocket=1, sole=1, tube=1, mat=1, lens=1, zip=2, puller=3, webbing=2, compress=2, lace=2, hat=2, bottle=2, cap=3, hook=3, frame=3, band=3, reflect=3, ladder=3, buckle=4, lamp=4, lampface=5)


def bake():
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, 'sewn.blend')); scene = bpy.context.scene; os.makedirs(OUT, exist_ok=True); D = bpy.data.objects; trim = dress()
    for o in list(D):
        if o.name in ('legs', 'calves', 'bulk'): bpy.data.objects.remove(o)
    pairs = []
    for part, extra in trim.items():
        cloth = [D[part]] if part in ('jacket', 'trousers', 'gaiters', 'pack') else []
        for o in cloth + extra:
            kind = o.name.split('.')[0].rstrip('LR'); low = o.copy(); low.data = o.data.copy(); low.name = 'low_' + o.name; scene.collection.objects.link(low); tris = sum(len(q.vertices) - 2 for q in low.data.polygons); want = BUDGET.get(kind, 170)
            if o in cloth: finish(o, 1, .003)
            # The folds belong to the normal map: a low mesh that still has them turns to slivers when it is thinned out, and the bake's rays catch in them.
            if o in cloth: m = low.modifiers.new('s', 'SMOOTH'); m.factor = .5; m.iterations = 4; apply(low)
            if tris > want: m = low.modifiers.new('d', 'DECIMATE'); m.ratio = want / tris; m.use_symmetry = False; apply(low)
            shade(low); paint(o); pairs.append((part, kind, o, low))
    lows = [q[3] for q in pairs]; print('TRIANGLES', sum(sum(len(f.vertices) - 2 for f in o.data.polygons) for o in lows), 'of them pack', sum(sum(len(f.vertices) - 2 for f in q[3].data.polygons) for q in pairs if q[0] == 'pack'))
    unseen(pairs); print('CHARTS', sum(pattern(o, k) for _, k, _, o in pairs)); lows = [o for o in lows if len(o.data.polygons)]; pairs = [q for q in pairs if len(q[3].data.polygons)]
    for x in bpy.context.selected_objects: x.select_set(False)
    for o in lows: (o.data.uv_layers.new(name='UVMap') if not o.data.uv_layers else None); o.select_set(True)
    bpy.context.view_layer.objects.active = lows[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=.0); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, margin=.0022, margin_method='ADD', shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
    mat = bpy.data.materials.new('paint'); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear(); out, em, col = (nt.nodes.new(k) for k in ('ShaderNodeOutputMaterial', 'ShaderNodeEmission', 'ShaderNodeVertexColor')); nt.links.new(col.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0])
    hold = bpy.data.materials.new('hold'); hold.use_nodes = True; shot = hold.node_tree.nodes.new('ShaderNodeTexImage'); hold.node_tree.nodes.active = shot; groups = {}
    for part, kind, hi, low in pairs:
        c = low.copy(); c.data = low.data.copy(); scene.collection.objects.link(c); low.hide_render = True; hi.data.materials.clear(); hi.data.materials.append(mat); c.data.materials.clear(); c.data.materials.append(hold); groups.setdefault(GROUP.get(kind, 0), []).append((hi, c))
    joined = {}
    for g, both in sorted(groups.items()):
        for side in (0, 1):
            for x in bpy.context.selected_objects: x.select_set(False)
            for q in both: q[side].select_set(True)
            bpy.context.view_layer.objects.active = both[0][side]; bpy.ops.object.join() if len(both) > 1 else None; joined.setdefault(g, []).append(bpy.context.view_layer.objects.active)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.render.bake.margin = 10; scene.render.bake.use_selected_to_active = True; scene.render.bake.cage_extrusion = .011; scene.render.bake.max_ray_distance = .026; images = {}
    for name, how, layer, samples in (('color', 'EMIT', 'Col', 4), ('rough', 'EMIT', 'Rough', 2), ('normal', 'NORMAL', None, 4), ('ao', 'AO', None, 20)):
        img = bpy.data.images.new(name, SIZE, SIZE, float_buffer=True, is_data=name != 'color'); images[name] = img; shot.image = img; scene.cycles.samples = samples; first = True
        if layer: col.layer_name = layer
        for g, (hi, low) in joined.items():
            for x in bpy.context.selected_objects: x.select_set(False)
            for q in joined.values(): q[1].hide_render = q[1] is not low
            hi.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low; bpy.ops.object.bake(type=how, use_clear=first); first = False
        print('BAKED', name, flush=True)
    for q in joined.values():
        for o in q: bpy.data.objects.remove(o)
    export(pairs, images)


REGIONS = ('coat', 'hood', 'arm0', 'arm1', 'leg0', 'leg1', 'pack')
KINDS = tuple(TONES)


def export(pairs, images):
    """work/hiker/low.npz: the low mesh with its skin, sorted by the regions the game hides separately, and the baked maps; maps.py packs them."""
    P, N, U, K, J, W, F, R, base = [], [], [], [], [], [], [], [], 0
    for part, kind, hi, low in pairs:
        me = low.data; me.calc_loop_triangles(); n = len(me.loops); lv = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', lv); cn = np.empty(n * 3, np.float32); me.corner_normals.foreach_get('vector', cn); uv = np.empty(n * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv)
        tri = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('loops', tri); p = coords(low); nrm = to_game(cn.reshape(-1, 3)); uv = uv.reshape(-1, 2)
        key = np.concatenate((lv[:, None], np.round(nrm * 200), np.round(uv * 8192)), 1); _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True); back = back.reshape(-1)
        w = weights(part, kind, p)
        if kind == 'jacket': ed = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ed); w = soften(p, ed.reshape(-1, 2), w); cloth = p, w
        elif part == 'jacket' or (part == 'pack' and kind in ('padding', 'webbing', 'reflect', 'ladder')): w = like_cloth(p, *cloth)
        joints, weight = strongest(w); v = lv[first]; f = back[tri].reshape(-1, 3)
        P.append(p[v]); N.append(nrm[first]); U.append(uv[first]); K.append(np.full(len(v), KINDS.index(kind))); J.append(joints[v]); W.append(weight[v])
        c = p[v][f].mean(1); full = np.zeros((len(v), 13)); np.put_along_axis(full, joints[v], weight[v], 1); t = full[f].mean(1)
        if part == 'pack': r = np.full(len(f), 6)
        elif part == 'head': r = np.full(len(f), 1)
        elif part == 'jacket': r = np.where(t[:, 2] > .5, 1, np.where(t[:, 3] + t[:, 4] > .5, 2, np.where(t[:, 8] + t[:, 9] > .5, 3, 0)))
        else: r = np.where(c[:, 0] < 0, 4, 5)
        F.append(f + base); R.append(r); base += len(v)
    F, R = np.concatenate(F), np.concatenate(R); order = np.argsort(R, kind='stable'); maps = {}
    for name, img in images.items(): a = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(a); maps['map_' + name] = a.reshape(SIZE, SIZE, 4)[::-1, :, :3].astype(np.float16)
    np.savez(os.path.join(WORK, 'low.npz'), position=np.concatenate(P), normal=np.concatenate(N), uv=np.concatenate(U), kind=np.concatenate(K), joint=np.concatenate(J), weight=np.concatenate(W), index=F[order], counts=np.bincount(R, minlength=len(REGIONS)), regions=REGIONS, kinds=KINDS, **maps)
    print('EXPORT', base, 'vertices', len(F), 'triangles', dict(zip(REGIONS, np.bincount(R, minlength=len(REGIONS)).tolist())))
    scene = bpy.context.scene
    def cloth(name, tint):
        m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; t = {k: nt.nodes.new('ShaderNodeTexImage') for k in ('color', 'rough', 'normal', 'ao')}
        for k, n in t.items(): n.image = images[k]
        mix, shade_, nm = nt.nodes.new('ShaderNodeVectorMath'), nt.nodes.new('ShaderNodeVectorMath'), nt.nodes.new('ShaderNodeNormalMap'); mix.operation = shade_.operation = 'MULTIPLY'; mix.inputs[1].default_value = tint
        nt.links.new(t['color'].outputs[0], mix.inputs[0]); nt.links.new(mix.outputs[0], shade_.inputs[0]); nt.links.new(t['ao'].outputs[0], shade_.inputs[1]); nt.links.new(shade_.outputs[0], b.inputs['Base Color']); nt.links.new(t['rough'].outputs[0], b.inputs['Roughness']); nt.links.new(t['normal'].outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], b.inputs['Normal']); return m
    coat, kit = cloth('coat', (.66, .26, .05)), cloth('kit', (1, 1, 1))
    for part, kind, hi, low in pairs: low.hide_render = False; low.data.materials.clear(); low.data.materials.append(coat if kind in ('jacket', 'flap') else kit)
    stage(scene); shoot(scene, 'worn', [('front', (.9, .55, -2.5), (0, -.05, 0), .75), ('back', (-1.1, .6, 2.4), (0, -.05, 0), .75), ('face', (.35, .82, -.75), (0, .66, 0), .62), ('boots', (.7, -.35, -1.0), (0, -.72, 0), .6)])
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'baked.blend'))


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if 'sew' in args: sew()
    if 'pack' in args: sew_pack()
    if 'look' in args: look()
    if 'bake' in args: bake()
