"""
The forest floor's own plants for SILENCE, modelled leaf by leaf and photographed into one atlas: bilberry, heather, bracken (green
and turned), sedge, bramble and reindeer lichen (docs/forest.md section 5). Nothing is downloaded; everything here is made by this file.

  blender --background --factory-startup --python tools/assets/plants/floor.py -- atlas     # sprigs -> work/plants/*.png -> public/plantassets/floor/
  blender --background --factory-startup --python tools/assets/plants/floor.py -- plants    # cards -> public/plantassets/floor/floor.glb
  blender --background --factory-startup --python tools/assets/plants/floor.py -- preview   # work/shots/floor-*.jpg, to judge them by

One atlas and one material for all of them, with every green drawn from one family (hue 62 to 95 degrees, saturation under .5), so
a drift of one plant ends in the next without a jump of colour. Each mesh of floor.glb is one plant, root at the origin, its lowest
points a little under the soil. The card normals lean up and out, as the clump as a whole is lit; vertex colour darkens the inside
and the foot.
"""
import json, math, os, subprocess, sys
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
OUT, WORK = os.path.join(ROOT, 'public/plantassets/floor'), os.path.join(ROOT, 'work/plants')
N = 2048

# name -> x, y (from the top left), width, height in the atlas; the plant part's foot is the middle of the rectangle's lower edge.
RECTS = {}
for i in range(3): RECTS[f'bilberry{i}'] = (i * 448, 0, 448, 640)
for i in range(3): RECTS[f'heather{i}'] = (1344 + i * 234, 0, 234, 640)
for i in range(3): RECTS[f'bramble{i}'] = (i * 512, 640, 512, 512)
for i in range(2): RECTS[f'lichen{i}'] = (1536 + i * 256, 640, 256, 512)
# Lying on their sides: the foot is the middle of the left edge.
for i in range(4): RECTS[f'bracken{i}'] = ((i % 2) * 1024, 1152 + (i // 2) * 300, 1024, 300)
for i in range(12): RECTS[f'blade{i}'] = ((i % 2) * 1024, 1752 + (i // 2) * 49, 1024, 49)
SIDE = ('bracken', 'blade')


def srgb(*c):
    c = np.array(c, float) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


class Mesh:
    def __init__(self): self.v, self.f, self.c, self.n = [], [], [], 0

    def grid(self, points, colours):
        """points: rows x cols x 3; one smooth sheet."""
        r, k = points.shape[:2]
        i = (np.arange(r - 1)[:, None] * k + np.arange(k - 1)[None]).ravel() + self.n
        self.f.append(np.stack((i, i + 1, i + k + 1, i + k), -1))
        self.v.append(points.reshape(-1, 3)); self.c.append(np.broadcast_to(colours, points.shape).reshape(-1, 3)); self.n += r * k

    def tube(self, path, r0, r1, colour, sides=6):
        path = np.asarray(path, float); n = len(path)
        d = np.gradient(path, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        side = np.stack((-d[:, 1], d[:, 0], 0 * d[:, 0]), -1); side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
        up = np.cross(d, side); a = np.linspace(0, 2 * math.pi, sides + 1)
        r = np.linspace(r0, r1, n)[:, None, None]
        self.grid(path[:, None] + r * (np.cos(a)[None, :, None] * side[:, None] + np.sin(a)[None, :, None] * up[:, None]), colour)

    def object(self, bpy, name, material):
        v, f, c = np.concatenate(self.v), np.concatenate(self.f), np.concatenate(self.c)
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(v)); me.vertices.foreach_set('co', v.astype(np.float32).ravel())
        me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
        me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, f.size, 4, dtype=np.int32))
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
        a = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
        a.data.foreach_set('color', np.concatenate((c, np.ones((len(c), 1))), 1).astype(np.float32).ravel())
        me.materials.append(material)
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        return o


def turn(v, a):
    c, s = math.cos(a), math.sin(a)
    return np.stack((v[..., 0] * c - v[..., 1] * s, v[..., 0] * s + v[..., 1] * c, v[..., 2]), -1)


def leaf(m, rng, at, angle, length, width, colour, edge=None, pitch=0., roll=0., fold=.25, curl=.25, veins=6, teeth=0, tooth=.0, tip=1.0, rows=22, cols=9, spots=.0):
    """A leaf from `at`, pointing along `angle` in the sheet's plane, tilted by pitch (nose up) and roll; veins drawn in colour and relief."""
    t, s = np.linspace(0, 1, rows)[:, None], np.linspace(-1, 1, cols)[None]
    w = np.sin(math.pi * np.clip(t, 0, 1) ** .78) ** .82 * (1 - .35 * t ** 3 * tip)
    if teeth:
        saw = 1 - (t * teeth) % 1
        w = w * (1 + tooth * (saw - .5) * 2 * np.clip(np.sin(math.pi * t) * 1.6, 0, 1))
    x, y = t * length, s * w * width * .5
    vein = np.clip(1 - np.abs(((t * veins * 1.25 - np.abs(s) * .9) % 1) - .5) * 5.5, 0, 1) * np.clip(np.abs(s) * 6, 0, 1) * np.clip((1 - np.abs(s)) * 4, 0, 1)
    rib = np.clip(1 - np.abs(s) * 9, 0, 1)
    z = fold * np.abs(y) - curl * length * t ** 2 + .012 * length * np.cos(((t * veins * 1.25 - np.abs(s) * .9) % 1) * 2 * math.pi) * np.clip(np.abs(s) * 3, 0, 1)
    p = np.stack(np.broadcast_arrays(x, y, z), -1)
    # roll about its length, then pitch, then into the sheet
    c, si = math.cos(roll), math.sin(roll)
    p = np.stack((p[..., 0], p[..., 1] * c - p[..., 2] * si, p[..., 1] * si + p[..., 2] * c), -1)
    c, si = math.cos(pitch), math.sin(pitch)
    p = np.stack((p[..., 0] * c - p[..., 2] * si, p[..., 1], p[..., 0] * si + p[..., 2] * c), -1)
    col = np.asarray(colour)[None, None] * (1 + .16 * vein + .38 * rib)[..., None] * (1 + .10 * np.sin(t * 9 + angle * 5) * np.cos(s * 4 + angle))[..., None]
    if edge is not None:
        k = np.clip((np.abs(s) ** 3 * .8 + t ** 4 * .9 + rng.uniform(-.3, .15)), 0, 1)[..., None]
        col = col * (1 - k) + np.asarray(edge) * k
    if spots:
        k = (np.sin(t * 41 + angle * 9) * np.sin(s * 11 + angle * 3) > 1 - spots)[..., None]
        col = np.where(k, srgb(92, 66, 42), col)
    m.grid(turn(p, angle) + np.asarray(at), col)


def curve(p0, angle, length, bend, n=14, wob=0., rng=None):
    a = angle + bend * np.linspace(0, 1, n)
    if wob: a = a + np.interp(np.linspace(0, 1, n), np.linspace(0, 1, 6), rng.uniform(-wob, wob, 6))
    d = np.stack((np.cos(a), np.sin(a), np.zeros(n)), -1) * length / (n - 1)
    return np.asarray(p0) + np.concatenate((np.zeros((1, 3)), np.cumsum(d[:-1], 0)))


GREEN = srgb(98, 111, 60)


def bilberry(m, rng, k):
    """15 cm: green winged stems forking low, small oval leaves in two ranks; a few turning."""
    stem = srgb(104, 112, 58)
    shoots = [(curve((0, 0, 0), math.pi / 2 + rng.uniform(-.15, .15), .135, rng.uniform(-.3, .3), wob=.18, rng=rng), .0014, 0)]
    main = shoots[0][0]
    for i in range(5 + k % 2):
        t = .12 + .15 * i + rng.uniform(-.03, .03); side = 1 if (i + k) % 2 else -1
        q = main[int(t * 13)]
        shoots.append((curve(q, math.pi / 2 - side * rng.uniform(.5, .95), rng.uniform(.06, .1) * (1.1 - t * .55), side * rng.uniform(.2, .7), wob=.2, rng=rng), .001, 1))
        if rng.random() < .7:
            b = shoots[-1][0][6]
            shoots.append((curve(b, math.pi / 2 - side * rng.uniform(-.3, .2), rng.uniform(.035, .055), side * .3, wob=.2, rng=rng), .0008, 1))
    for path, r, order in shoots:
        m.tube(path, r, r * .55, stem * rng.uniform(.8, 1.1))
        length = np.linalg.norm(np.diff(path, axis=0), axis=1).sum(); n = max(3, int(length / .0085))
        for j in range(n):
            t = (j + .8) / n
            if order == 0 and t < .34: continue
            i = min(len(path) - 2, int(t * (len(path) - 1))); d = path[i + 1] - path[i]; a = math.atan2(d[1], d[0])
            q = path[i] + d * (t * (len(path) - 1) - i); side = 1 if j % 2 else -1
            red = rng.random() < .05
            col = GREEN * rng.uniform(.74, 1.18) * np.array((rng.uniform(.93, 1.12), 1, rng.uniform(.8, 1.1)))
            leaf(m, rng, q + (0, 0, .001 + .004 * rng.random()), a + side * rng.uniform(.65, 1.15), rng.uniform(.0135, .021) * (1 - .25 * (t > .9)), rng.uniform(.0085, .0125),
                 srgb(110, 78, 56) if red else col, srgb(108, 90, 56) if rng.random() < .22 else None, pitch=rng.uniform(-.5, .6), roll=side * rng.uniform(-.7, .5), veins=5, teeth=16, tooth=.05, rows=16, cols=7)


def heather(m, rng, k):
    """22 cm: wiry brown stems, upright shoots shingled with 2 mm leaves, the year's flowers faded to brown mauve."""
    wood = srgb(86, 66, 50)
    main = curve((0, 0, 0), math.pi / 2, .17, rng.uniform(-.2, .2), wob=.16, rng=rng)
    m.tube(main, .0016, .0007, wood)
    shoots = []
    for i in range(17):
        t = .1 + .88 * (i + rng.uniform(-.3, .3)) / 17; side = 1 if i % 2 else -1; q = main[int(max(0, t) * 13)]
        shoots.append(curve(q, math.pi / 2 - side * rng.uniform(.2, .62), rng.uniform(.05, .095) * (1.12 - .42 * t), side * rng.uniform(.25, .55), wob=.14, rng=rng))
    shoots.append(main[6:])
    for path in shoots:
        m.tube(path, .0008, .0004, wood)
        length = np.linalg.norm(np.diff(path, axis=0), axis=1).sum(); bloom = rng.random() < .42
        for j in range(int(length / .00075)):
            t = j * .00075 / length
            if t < .12: continue
            i = min(len(path) - 2, int(t * (len(path) - 1))); d = path[i + 1] - path[i]; a = math.atan2(d[1], d[0])
            q = path[i] + d * (t * (len(path) - 1) - i); side = (-1, 1, .25, -.25)[j % 4]
            flower = bloom and .45 < t < .94 and j % 3 == 0
            if flower: leaf(m, rng, q + (0, 0, .001), a + side * 1.0, rng.uniform(.0032, .0045), .0026, srgb(122, 101, 97) * rng.uniform(.65, 1.15), srgb(104, 84, 70), pitch=rng.uniform(-.4, .8), veins=2, rows=6, cols=4)
            else: leaf(m, rng, q, a + side * rng.uniform(.35, .7), rng.uniform(.0022, .0034), .00125, srgb(98, 108, 62) * rng.uniform(.8, 1.35), pitch=rng.uniform(-.3, .6), veins=1, rows=5, cols=4)


def pinna(m, rng, turned):
    """A bracken's side branch, 32 cm, lying along +x: twenty pairs of lobed leaflets, shrinking to the tip."""
    L = .32; stem = srgb(150, 118, 70) if turned else srgb(134, 134, 78)
    main = curve((0, 0, 0), 0, L, rng.uniform(-.06, .06), n=40); m.tube(main, .0016, .0004, stem)
    pairs = 23
    for i in range(pairs):
        t = (i + .6) / pairs
        for side in (1, -1):
            q = main[min(38, int(t * 39))]; l = .047 * (1 - t) ** .8 * (.55 + .45 * min(1, t * 6)) * rng.uniform(.88, 1.08) + .004
            rows = 40; u = np.linspace(0, 1, rows)[:, None]; s = np.linspace(-1, 1, 7)[None]; lobes = max(3, round(l / .0045))
            w = l * .17 * (1 - u ** 2.2) * (.42 + .58 * np.abs(np.sin(math.pi * lobes * u)) ** .55) + .0004
            z = .18 * np.abs(s) * w - .18 * l * u ** 2 * rng.uniform(.3, 1.6)
            p = np.stack(np.broadcast_arrays(u * l, s * w, z), -1); roll = rng.uniform(-.5, .5)
            p = np.stack((p[..., 0], p[..., 1] * math.cos(roll), p[..., 2] + p[..., 1] * math.sin(roll)), -1)
            if turned:
                a, b = srgb(124, 94, 62), srgb(86, 66, 48); c = a * rng.uniform(.75, 1.15) * (1 - .45 * u[..., None]) + b * .45 * u[..., None]
                if rng.random() < .16: c = c * .5 + srgb(132, 124, 72) * .5
            else:
                c = srgb(112, 122, 62) * rng.uniform(.8, 1.15) * np.ones((rows, 1, 1)); k = np.clip(u[..., None] * 1.4 - .75 + rng.uniform(-.25, .3), 0, 1); c = c * (1 - k) + srgb(134, 120, 70) * k
            c = c * (1 + .3 * np.clip(1 - np.abs(s) * 6, 0, 1))[..., None]
            m.grid(turn(p, side * rng.uniform(1.12, 1.3)) + q, c * np.ones((rows, 7, 1)))


def blade(m, rng, i):
    """Strips along +x, .6 m by 7 mm: 0-5 sedge, green to dead; 6-7 bramble cane; 8-9 bracken stalk; 10-11 dry grass."""
    L, rows, cols = .6, 90, 9
    u, s = np.linspace(0, 1, rows)[:, None], np.linspace(-1, 1, cols)[None]
    if i in (6, 7, 8, 9):
        w = .0036 * (1 - .35 * u); z = .0036 * np.sqrt(np.clip(1 - s ** 2, 0, 1))
        c = (srgb(96, 64, 54) if i == 6 else srgb(104, 96, 60)) if i < 8 else (srgb(128, 120, 76) if i == 8 else srgb(112, 86, 60))
        c = c * (1 + .22 * np.sin(s * 7 + u * 3) + .12 * np.sin(u * 60 + s * 3))[..., None]
        m.grid(np.stack(np.broadcast_arrays(u * L, s * w, z), -1), c)
        if i < 8:
            for j in range(26):
                x = (j + rng.random()) / 26 * L; side = 1 if j % 2 else -1
                leaf(m, rng, (x, side * .0028, .001), side * 1.9 if side > 0 else -1.9, .0045, .0026, srgb(150, 104, 78), veins=1, rows=5, cols=4)
        return
    w = .0034 * np.clip(np.minimum(1, (1 - u) * 5) ** .7, .05, 1); z = np.abs(s) * .0016 + .0003 * np.cos(s * 22)
    fresh, dry = srgb(104, 113, 58), srgb(148, 131, 92)
    k = np.clip((u * 1.5 - 1.25 + i * .24) + .12 * np.sin(u * 23 + i), 0, 1)[..., None] if i < 6 else np.ones((rows, 1, 1))
    c = (fresh * (1 - k) + dry * k) * (1 + .15 * np.cos(s * 22) - .22 * np.clip(1 - np.abs(s) * 5, 0, 1) + .06 * np.sin(u * 70 + s * 9))[..., None]
    m.grid(np.stack(np.broadcast_arrays(u * L, s * w, z), -1), c)


def bramble(m, rng, k):
    """A bramble leaf, 11 cm: three or five toothed leaflets on a prickly stalk."""
    five = k == 1; stalk = curve((0, 0, 0), math.pi / 2, .042, 0, n=8); m.tube(stalk, .0011, .0009, srgb(118, 96, 60)); top = stalk[-1]
    for a in ((0, .62, -.62, 1.55, -1.55) if five else (0, 1.05, -1.05)):
        l = (.066 if a == 0 else .056 if abs(a) < 1.2 else .044) * rng.uniform(.93, 1.07); d = np.array((math.sin(-a), math.cos(a), 0)); foot = top + d * (.010 if a == 0 else .003)
        m.tube(np.linspace(top, foot, 4), .0008, .0007, srgb(118, 96, 60))
        c = (srgb(86, 98, 54) if k < 2 else srgb(98, 76, 56)) * rng.uniform(.86, 1.12)
        leaf(m, rng, foot, math.pi / 2 + a, l, l * .66, c, srgb(98, 74, 54) if k else srgb(110, 108, 58), pitch=rng.uniform(-.3, .25), roll=rng.uniform(-.35, .35), fold=.3, curl=.22, veins=9, teeth=17, tooth=.085, tip=1.5, rows=90, cols=15, spots=.0)


def lichen(m, rng, k):
    """Reindeer lichen, 7 cm: pale tufts that fork and fork again."""
    def grow(p, a, l, r, depth):
        path = curve(p, a, l, rng.uniform(-.5, .5), n=6); path[:, 2] += rng.uniform(-.2, .3) * np.linspace(0, l, 6)
        m.tube(path, r, r * .8, srgb(176, 180, 154) * rng.uniform(.62, 1.06) * (.62 + .1 * depth), sides=5)
        if depth < 5:
            for side in ((-1, 1) if rng.random() < .72 else (-1, 0, 1)): grow(path[-1], a + side * rng.uniform(.35, .85), l * rng.uniform(.62, .84), r * .74, depth + 1)
    for i in range(7): grow(np.array((rng.uniform(-.011, .011), 0, 0)), math.pi / 2 + (i - 3) * .24, .017, .0011, 0)


def atlas():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene; os.makedirs(WORK, exist_ok=True)
    mat = bpy.data.materials.new('albedo'); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear()
    out, em, col = nt.nodes.new('ShaderNodeOutputMaterial'), nt.nodes.new('ShaderNodeEmission'), nt.nodes.new('ShaderNodeVertexColor'); col.layer_name = 'Col'
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .035; ao.samples = 12
    ramp = nt.nodes.new('ShaderNodeMapRange'); ramp.inputs['To Min'].default_value = .42; mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'
    nt.links.new(ao.outputs['AO'], ramp.inputs['Value']); nt.links.new(col.outputs['Color'], mul.inputs[0]); nt.links.new(ramp.outputs['Result'], mul.inputs['Scale'])
    nt.links.new(mul.outputs[0], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs['Surface'])
    parts = {'bilberry': bilberry, 'heather': heather, 'bramble': bramble, 'lichen': lichen}
    fit = {}
    for name, (x, y, w, h) in RECTS.items():
        kind, k = name.rstrip('0123456789'), int(name[len(name.rstrip('0123456789')):]); m = Mesh(); rng = np.random.default_rng(100 + sum(map(ord, kind)) * 7 + k)
        if kind == 'bracken': pinna(m, rng, k >= 2)
        elif kind == 'blade': blade(m, rng, k)
        else: parts[kind](m, rng, k)
        v = np.concatenate(m.v); lo, hi = v.min(0), v.max(0); pad = 7 if kind != 'blade' else 5
        if kind in SIDE: scale = min((w - pad * 2) / hi[0], (h / 2 - pad) / max(-lo[1], hi[1])); foot = np.array((x + pad, y + h / 2))
        else: scale = min((h - pad * 2) / hi[1], (w / 2 - pad) / max(-lo[0], hi[0])); foot = np.array((x + w / 2, y + h - pad))
        if kind == 'blade': scale = (w - pad * 2) / hi[0]; m.v = [q * np.array((1, (h / 2 - pad) / max(-lo[1], hi[1]) / scale, 1)) for q in m.v]
        # The sheet is one unit to a thousand pixels, seen from above; the foot on the rectangle's edge.
        m.v = [(q - np.array((min(0, lo[0]) if kind in SIDE else 0, min(0, lo[1]) if kind not in SIDE else 0, 0))) * scale / 1000 + np.array((foot[0] / 1000, (N - foot[1]) / 1000, 0)) for q in m.v]
        fit[name] = dict(rect=[x, y, w, h], metres=[w / scale, h / scale] if kind != 'blade' else [.6 * w / (w - 2 * pad), .0068 * h / (h - 2 * pad)], pad=pad)
        m.object(bpy, name, mat)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = N / 1000; cam.location = (N / 2000, N / 2000, 5)
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 48; scene.cycles.use_denoising = False; scene.render.film_transparent = True; scene.cycles.device = 'CPU'
    scene.render.resolution_x = scene.render.resolution_y = N; scene.render.image_settings.file_format = 'PNG'; scene.render.image_settings.color_mode = 'RGBA'; scene.render.image_settings.color_depth = '16'
    scene.view_settings.view_transform = 'Standard'; scene.render.filepath = os.path.join(WORK, 'albedo.png'); bpy.ops.render.render(write_still=True)
    # Second photograph: the surface's direction, turned to the camera.
    geo, sep, sign, flip, enc = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeMath'), nt.nodes.new('ShaderNodeVectorMath'), nt.nodes.new('ShaderNodeVectorMath')
    sign.operation = 'SIGN'; flip.operation = 'SCALE'; enc.operation = 'MULTIPLY_ADD'; enc.inputs[1].default_value = enc.inputs[2].default_value = (.5, .5, .5)
    nt.links.new(geo.outputs['Normal'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], sign.inputs[0]); nt.links.new(geo.outputs['Normal'], flip.inputs[0]); nt.links.new(sign.outputs[0], flip.inputs['Scale'])
    nt.links.new(flip.outputs[0], enc.inputs[0]); nt.links.new(enc.outputs[0], em.inputs['Color'])
    scene.view_settings.view_transform = 'Raw'; scene.cycles.samples = 24; scene.render.filepath = os.path.join(WORK, 'normal.png'); bpy.ops.render.render(write_still=True)
    json.dump(fit, open(os.path.join(WORK, 'fit.json'), 'w'))
    subprocess.run([os.environ.get('SILENCE_PYTHON', 'python'), os.path.abspath(__file__), 'pack'], check=True)


def pack():
    """Colour and normal bled outward past the cut-out (the mips would pull in black), the cut-out on its own, everything opaque."""
    from PIL import Image
    os.makedirs(OUT, exist_ok=True)
    a = np.asarray(Image.open(os.path.join(WORK, 'albedo.png')).convert('RGBA'), float) / 255; n = np.asarray(Image.open(os.path.join(WORK, 'normal.png')).convert('RGBA'), float) / 255
    alpha = a[..., 3]
    def box(x, r, axis):
        c = np.cumsum(np.pad(x, [(r + 1, r) if k == axis else (0, 0) for k in range(2)], mode='edge'), axis); k = 2 * r + 1
        return (np.take(c, range(k, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - k), axis)) / k
    def bleed(rgb, weight):
        rgb, w = rgb * weight[..., None], weight.copy(); result, done = np.where(w[..., None] > .5, rgb / np.maximum(w, 1e-4)[..., None], 0), w > .5
        for r in (1, 2, 4, 8, 16, 32, 64):
            f = lambda x: box(box(x, r, 0), r, 1)
            wb = f(w); c = np.stack([f(rgb[..., i]) for i in range(3)], -1) / np.maximum(wb, 1e-5)[..., None]; take = ~done & (wb > 1e-3)
            result[take] = c[take]; done |= take
        result[~done] = rgb.sum((0, 1)) / w.sum(); return result
    save = lambda x, name, q: Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, name), quality=q, subsampling=0)
    save(bleed(a[..., :3], alpha), 'color.jpg', 92); save(bleed(n[..., :3], alpha), 'normal.jpg', 92)
    Image.fromarray((alpha * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, 'alpha.png'), optimize=True)
    lit = a[..., :3][alpha > .9]; lin = np.where(lit <= .04045, lit / 12.92, ((lit + .055) / 1.055) ** 2.4)
    print('ATLAS mean linear albedo', lin.mean(0).round(3), 'cover', (alpha > .43).mean().round(3))


class Plant:
    """Cards cut from the atlas, put together as one plant: y is up here (the game's axes), metres."""
    def __init__(self, fit): self.fit, self.p, self.n, self.uv, self.c, self.f = fit, [], [], [], [], []

    def card(self, name, path, across, width=None, shade=(.55, 1.), up=.55, taper=None, centre=(0, .12, 0), trim=(0., 1.)):
        """A strip along `path` (rows x 3), `across` its width's direction at each row (or one for all). The part's foot lies at path[0]."""
        path = np.asarray(path, float); rows = len(path); x, y, w, h = self.fit[name]['rect']; side = name.startswith(SIDE); mw, mh = self.fit[name]['metres']
        across = np.broadcast_to(np.asarray(across, float), (rows, 3)); across = across / (np.linalg.norm(across, axis=1, keepdims=True) + 1e-9)
        width = (mh if side else mw) if width is None else width; t = np.linspace(trim[0], trim[1], rows); start = sum(len(q) for q in self.p)
        half = np.full(rows, width / 2) if taper is None else width / 2 * np.asarray(taper)
        d = np.gradient(path, axis=0)
        for s in (-1, 1):
            self.p.append(path + across * (half * s)[:, None])
            u, v = (x + t * w, np.full(rows, y + h / 2 + s * h / 2 * .98)) if side else (np.full(rows, x + w / 2 + s * w / 2), y + h - t * h)
            self.uv.append(np.stack((u / N, 1 - v / N), -1))
            face = np.cross(across, d); face /= np.linalg.norm(face, axis=1, keepdims=True) + 1e-9; face *= np.where(face[:, 1:2] < 0, -1, 1)
            out = self.p[-1] - np.asarray(centre); out[:, 1] = np.abs(out[:, 1]) * .5; out /= np.linalg.norm(out, axis=1, keepdims=True) + 1e-9
            n = face * (1 - up) + (out * .55 + np.array((0, .75, 0))) * up; self.n.append(n / np.linalg.norm(n, axis=1, keepdims=True))
            self.c.append(np.repeat((shade[0] + (shade[1] - shade[0]) * np.linspace(0, 1, rows))[:, None], 3, 1))
        a = np.arange(rows - 1) + start; self.f.append(np.concatenate((np.stack((a, a + rows, a + 1), -1), np.stack((a + 1, a + rows, a + rows + 1), -1))))

    def object(self, bpy, name, material):
        p, n, uv, c, f = (np.concatenate(q) for q in (self.p, self.n, self.uv, self.c, self.f))
        z = lambda q: np.stack((q[:, 0], -q[:, 2], q[:, 1]), -1)      # Blender's z is up
        me = bpy.data.meshes.new(name); me.from_pydata(z(p).tolist(), [], f.tolist()); me.update()
        layer = me.uv_layers.new(name='UVMap'); loops = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', loops); layer.data.foreach_set('uv', uv[loops].astype(np.float32).ravel())
        a = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT'); a.data.foreach_set('color', np.concatenate((c, np.ones((len(c), 1))), 1).astype(np.float32).ravel())
        me.polygons.foreach_set('use_smooth', np.ones(len(f), bool)); me.normals_split_custom_set_from_vertices(z(n).tolist())
        me.materials.append(material); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o


def arc(p0, yaw, rise, length, droop, rows):
    """A path that leaves p0 climbing at `rise` radians towards `yaw` and bends down by `droop` radians over its length."""
    a = rise - droop * np.linspace(0, 1, rows) ** 1.3; step = length / (rows - 1)
    d = np.stack((np.cos(a) * math.cos(yaw), np.sin(a), np.cos(a) * math.sin(yaw)), -1) * step
    return np.asarray(p0, float) + np.concatenate((np.zeros((1, 3)), np.cumsum(d[:-1], 0)))


def side_of(yaw, roll=0.): return np.array((-math.sin(yaw) * math.cos(roll), math.sin(roll), math.cos(yaw) * math.cos(roll)))


def clump(fit, rng, kind):
    q = Plant(fit); golden = 2.399963
    if kind == 'bilberry':          # a low springy dome 45 cm across, 20 to 30 cm high: the sprigs stand, and lean out at the rim
        for i in range(22):
            r = .20 * math.sqrt((i + .4) / 22); yaw = i * golden + rng.uniform(-.4, .4); tall = rng.uniform(.17, .25) * (1.12 - 1.6 * r)
            foot = (math.cos(yaw) * r, -.02, math.sin(yaw) * r); path = arc(foot, yaw + rng.uniform(-.5, .5), 1.45 - 2.6 * r + rng.uniform(-.2, .15), tall, rng.uniform(.1, .5), 3)
            q.card(f'bilberry{i % 3}', path, side_of(yaw + rng.uniform(-1.2, 1.2), rng.uniform(-.25, .25)), width=tall * .7, shade=(.42, 1.06))
    elif kind == 'heather':         # wiry, 30 to 40 cm, a stool that has opened in the middle
        for i in range(26):
            r = .05 + .15 * math.sqrt((i + .4) / 26); yaw = i * golden + rng.uniform(-.4, .4); tall = rng.uniform(.24, .36)
            path = arc((math.cos(yaw) * r, -.02, math.sin(yaw) * r), yaw + rng.uniform(-.3, .3), 1.35 - 2.2 * r + rng.uniform(-.2, .15), tall, rng.uniform(-.35, .3), 3)
            q.card(f'heather{i % 3}', path, side_of(yaw + rng.uniform(-1.3, 1.3), rng.uniform(-.2, .2)), width=tall * .366, shade=(.4, 1.05))
    elif kind in ('bracken', 'rust'):   # one or two fronds from one root: a bare stalk to the knee, then a wide blade that arches level
        base = 0 if kind == 'bracken' else 2
        for j in range(2 if rng.random() < .6 else 1):
            yaw = rng.uniform(0, 6.28); tall = rng.uniform(.85, 1.25) * (1 if kind == 'bracken' else .85); stem = arc((rng.uniform(-.04, .04), -.03, rng.uniform(-.04, .04)), yaw, 1.5, tall, rng.uniform(.95, 1.35) * (1 if kind == 'bracken' else 1.25), 9)
            q.card('blade8' if kind == 'bracken' else 'blade9', stem, side_of(yaw), width=.011, shade=(.5, .95), taper=np.linspace(1, .35, 9)); pairs = 8
            for i in range(pairs):
                t = .34 + .63 * i / (pairs - 1); k = t * 8; a = int(min(7, k)); foot = stem[a] + (stem[a + 1] - stem[a]) * (k - a); d = stem[a + 1] - stem[a]; pitch = math.asin(np.clip(d[1] / np.linalg.norm(d), -1, 1))
                l = .40 * tall * (1 - t) ** .62 * (.72 + .28 * min(1, i / 1.5)) + .03
                for s in (-1, 1):
                    out = yaw + s * rng.uniform(1.0, 1.25); path = arc(foot, out, pitch * .35 + rng.uniform(-.05, .25), l * rng.uniform(.9, 1.08), rng.uniform(.35, .8) * (1 if kind == 'bracken' else 1.7), 4)
                    along = np.array((math.cos(yaw) * math.cos(pitch), math.sin(pitch), math.sin(yaw) * math.cos(pitch))); q.card(f'bracken{base + (i + j) % 2}', path, along + (0, rng.uniform(-.25, .25), 0), width=l * .30, shade=(.72, 1.05), up=.45)
            for s in (0,): q.card(f'bracken{base}', arc(stem[-2], yaw, -.2, .10 * tall, .5, 3), side_of(yaw), width=.035, shade=(.9, 1.05))
    elif kind == 'sedge':           # a tussock: old leaves lying dead round a green heart, 50 to 70 cm blades
        for i in range(44):
            f = i / 44; r = .02 + .07 * math.sqrt(f); yaw = i * golden + rng.uniform(-.3, .3); l = rng.uniform(.42, .72) * (.8 + .2 * (1 - f)); old = f > .72
            path = arc((math.cos(yaw) * r, -.01, math.sin(yaw) * r), yaw + rng.uniform(-.25, .25), rng.uniform(1.15, 1.5) if not old else rng.uniform(.7, 1.1), l, rng.uniform(1.3, 2.2) if not old else rng.uniform(1.6, 2.1), 5)
            path[:, 1] = np.maximum(path[:, 1], .006 + .01 * rng.random()); q.card(f'blade{(rng.integers(0, 4) if not old else rng.integers(4, 6)) if not (old and rng.random() < .5) else 10 + i % 2}', path, side_of(yaw, rng.uniform(-.4, .4)), width=.0105, shade=(.42, 1.05), taper=(1, 1, .95, .7, .25))
    elif kind == 'bramble':         # canes that arch out and root again, leaves held flat to the light along them
        for j in range(6):
            yaw = j * 1.05 + rng.uniform(-.4, .4); l = rng.uniform(.65, 1.25); cane = arc((0, -.02, 0), yaw, rng.uniform(1.0, 1.3), l, rng.uniform(1.9, 2.4), 8); cane[:, 1] = np.maximum(cane[:, 1], .01)
            cane += side_of(yaw) * (np.linspace(0, 1, 8) ** 2 * rng.uniform(-.25, .25))[:, None]; q.card(f'blade{6 + j % 2}', cane, side_of(yaw), width=.013, shade=(.5, 1.), taper=np.linspace(1, .5, 8))
            for i in range(13):
                t = .08 + .9 * i / 12; k = t * 7; a = int(min(6, k)); foot = cane[a] + (cane[a + 1] - cane[a]) * (k - a); s = 1 if i % 2 else -1; out = yaw + s * rng.uniform(.6, 1.5); size = rng.uniform(.13, .19) * (1.1 - .4 * t)
                q.card(f'bramble{0 if rng.random() < .62 else 1 if rng.random() < .7 else 2}', arc(foot, out, rng.uniform(.25, .75), size, rng.uniform(.5, 1.1), 3), side_of(out, rng.uniform(-.35, .35)), width=size, shade=(.72, 1.05), up=.4)
    elif kind == 'lichen':          # a pad of reindeer lichen, 25 cm across and 6 high
        for i in range(26):
            r = .12 * math.sqrt((i + .3) / 26); yaw = i * golden; tall = rng.uniform(.055, .08) * (1.1 - 3 * r); a = rng.uniform(0, 3.14)
            q.card(f'lichen{i % 2}', arc((math.cos(yaw) * r, -.012, math.sin(yaw) * r), yaw, 1.55 - 2 * r, tall, .1, 2), side_of(a), width=tall * 1.35, shade=(.55, 1.05), up=.7, trim=(0, .37))
    return q


VARIANTS = dict(bilberry=4, heather=4, bracken=4, rust=3, sedge=3, bramble=3, lichen=2)


def plants():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fit = json.load(open(os.path.join(WORK, 'fit.json'))); mat = bpy.data.materials.new('floor'); mat.use_nodes = True; nt = mat.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .82
    image = lambda n, data=False: (lambda t: (setattr(t, 'image', bpy.data.images.load(os.path.join(OUT, n))), data and setattr(t.image.colorspace_settings, 'name', 'Non-Color'), t)[-1])(nt.nodes.new('ShaderNodeTexImage'))
    nt.links.new(image('color.jpg').outputs['Color'], b.inputs['Base Color']); nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(image('normal.jpg', True).outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs[0], b.inputs['Normal'])
    mat.use_backface_culling = False; report = {}
    for kind, count in VARIANTS.items():
        for v in range(count):
            q = clump(fit, np.random.default_rng(900 + v * 17 + len(kind)), kind); o = q.object(bpy, f'{kind}_{"abcdef"[v]}', mat); report[o.name] = len(o.data.polygons)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'floor.blend'))
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'floor.glb'), export_format='GLB', export_yup=True, export_image_format='AUTO', export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    print('PLANTS', report, round(os.path.getsize(os.path.join(OUT, 'floor.glb')) / 1e6, 2), 'MB')


def preview():
    """Each plant as it grows, in a drift on brown needles under a noon sun through trees."""
    import bpy
    bpy.ops.wm.open_mainfile(filepath=os.path.join(WORK, 'floor.blend')); scene = bpy.context.scene; mat = bpy.data.materials['floor']; nt = mat.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(OUT, 'alpha.png')); t.image.colorspace_settings.name = 'Non-Color'; cut = nt.nodes.new('ShaderNodeMath'); cut.operation = 'GREATER_THAN'; cut.inputs[1].default_value = .43
    nt.links.new(t.outputs['Color'], cut.inputs[0]); nt.links.new(cut.outputs[0], b.inputs['Alpha'])
    col, mul = nt.nodes.new('ShaderNodeVertexColor'), nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'MULTIPLY'; src = b.inputs['Base Color'].links[0].from_socket; nt.links.new(src, mul.inputs[0]); nt.links.new(col.outputs[0], mul.inputs[1]); nt.links.new(mul.outputs[0], b.inputs['Base Color'])
    models = {k: [o for o in scene.objects if o.name.startswith(k + '_')] for k in VARIANTS}
    for o in list(scene.objects): o.hide_render = True
    rng = np.random.default_rng(4); drift = []
    def put(kind, x, y, s):
        o = models[kind][rng.integers(len(models[kind]))]; c = bpy.data.objects.new('i', o.data); c.location = (x, y, 0); c.rotation_euler = (0, 0, rng.uniform(0, 6.28)); c.scale = (s,) * 3; scene.collection.objects.link(c); drift.append(c)
    ground = bpy.data.materials.new('soil'); ground.use_nodes = True; gb = ground.node_tree.nodes['Principled BSDF']; gb.inputs['Roughness'].default_value = .95; g = ground.node_tree
    tex = g.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(os.path.join(ROOT, 'public/textures/ground/floor-color.webp')); co = g.nodes.new('ShaderNodeTexCoord'); mp = g.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.4, .4, .4); g.links.new(co.outputs['Object'], mp.inputs[0]); g.links.new(mp.outputs[0], tex.inputs[0]); g.links.new(tex.outputs[0], gb.inputs['Base Color'])
    bpy.ops.mesh.primitive_plane_add(size=60); bpy.context.object.data.materials.append(ground)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.4; sun.data.angle = .02; sun.rotation_euler = (.75, .2, .9); scene.collection.objects.link(sun)
    world = bpy.data.worlds.new('w'); scene.world = world; world.use_nodes = True; world.node_tree.nodes['Background'].inputs[0].default_value = (.55, .68, .85, 1); world.node_tree.nodes['Background'].inputs[1].default_value = .7
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); scene.collection.objects.link(cam); scene.camera = cam; cam.data.angle = 1.15; cam.location = (0, -2.6, 1.6); cam.rotation_euler = (1.17, 0, 0)
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40; scene.cycles.use_denoising = True; scene.render.resolution_x, scene.render.resolution_y = 960, 600; scene.view_settings.view_transform = 'AgX'; scene.render.image_settings.file_format = 'JPEG'
    shows = dict(bilberry=(['bilberry'], .30), heather=(['heather'], .30), bracken=(['bracken', 'bracken', 'rust'], .62), sedge=(['sedge'], .55), bramble=(['bramble'], .75), pineheath=(['heather', 'bilberry', 'lichen', 'lichen'], .27))
    for name, (kinds, gap) in shows.items():
        for c in drift: bpy.data.objects.remove(c)
        drift.clear()
        for x in np.arange(-3.2, 3.2, gap):
            for y in np.arange(-1.6, 4.4, gap):
                px, py = x + rng.uniform(-.45, .45) * gap, y + rng.uniform(-.45, .45) * gap; field = math.sin(px * 1.1 + 1) + math.sin(py * 1.3 + px * .6) + rng.uniform(-.5, .5)
                if field < -.35: continue
                put(kinds[0] if len(kinds) == 1 else kinds[int((math.sin(px * 1.7) * .5 + .5 + rng.uniform(-.2, .2)) * len(kinds)) % len(kinds)], px, py, rng.uniform(.75, 1.15) * (.72 + .28 * min(1, field + .6)))
        scene.render.filepath = os.path.join(ROOT, f'work/shots/floor-{name}.jpg'); bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    if 'pack' in args: pack()
    if 'atlas' in args: atlas()
    if 'plants' in args: plants()
    if 'preview' in args: preview()
