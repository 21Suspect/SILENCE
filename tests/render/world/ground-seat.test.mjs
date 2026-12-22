import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const THREE = await import('three');
const S = await import('../../../game/render/world/ground-seat.ts');
const { buildConiferVariants } = await import('../../../game/render/world/conifer.ts');
const { buildBroadleafVariants } = await import('../../../game/render/world/broadleaf.ts');

/** A ground plane rising gx a metre along x and gz along z, with the floor attributes a tile carries. */
function plane(gx = 0, gz = 0) {
  const n = 1 / Math.hypot(gx, 1, gz);
  return (x, z, out) => {
    out.y = x * gx + z * gz; out.nx = -gx * n; out.ny = n; out.nz = -gz * n; out.horizonY = out.y; out.treeGround = .5;
    out.biome = [0, .4, 0, 0]; out.floor = [.8, .1, .3, 0];
    return true;
  };
}
const spruce = buildConiferVariants('spruce', 2)[0], oak = buildBroadleafVariants('oak', 2)[0];
const treeAt = (model, extra = {}) => ({ x: 0, z: 0, yaw: .7, seed: 4242, girth: 1, height: 1, foot: S.trunkFoot(model.trunk), ...extra });
const collar = (shape, ground) => {
  const mesh = S.createCollarMesh();
  assert.ok(mesh.add(shape, ground));
  return { geometry: mesh.geometry(), columns: shape.columns.length };
};
const ringOf = (geometry, columns, j) => {
  const p = geometry.getAttribute('position'), rings = S.SEAT_RINGS.length;
  return Array.from({ length: columns }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i * rings + j));
};

test('the foot of a grown trunk: its bark narrows upward and it swells where its roots leave', () => {
  for (const model of [spruce, oak]) {
    const foot = S.trunkFoot(model.trunk, model.rootArms);
    for (let k = 0; k < 8; k++) assert.ok(foot.radius(k, 0) >= foot.radius(k, 1.4) - .02, 'the bark flares at the ground');
    assert.ok(foot.arms.length >= 2 && foot.arms.length <= 6, `${foot.arms.length} root arms`);
    // The stem swells where a root leaves it.
    for (const arm of foot.arms) assert.ok(foot.radius(arm.angle, .05) > foot.radius(arm.angle, .7) && arm.height > 0 && arm.width > 0);
  }
  // Arms the tree builder exports are taken as they are.
  const arms = [{ angle: 1, reach: 2, height: .4, width: .2 }];
  assert.deepEqual(S.trunkFoot(spruce.trunk, arms).arms, arms);
});

test('the foot is read off the triangles: a root running out, in any vertex order', () => {
  // A stem of .5 m with one root 1.2 m out along +x, 20 cm high.
  const stem = new THREE.CylinderGeometry(.5, .5, 2, 40, 4, true).translate(0, .9, 0).toNonIndexed(), root = new THREE.BoxGeometry(1.2, .2, .12).translate(.6, .05, 0).toNonIndexed();
  const wood = new THREE.BufferGeometry();
  wood.setAttribute('position', new THREE.Float32BufferAttribute([...root.getAttribute('position').array, ...stem.getAttribute('position').array], 3));
  const foot = S.trunkFoot(wood);
  assert.ok(Math.abs(foot.radius(0, .08) - 1.2) < .02, `along the root ${foot.radius(0, .08)}`);
  assert.ok(Math.abs(foot.radius(Math.PI, .08) - .5) < .02, `away from it ${foot.radius(Math.PI, .08)}`);
  assert.ok(Math.abs(foot.radius(0, .45) - .5) < .02, `over it ${foot.radius(0, .45)}`);
});

test('a seat swells onto the bark, dips under the ground at its rim and takes the ground\'s own normal there', () => {
  for (const [model, label] of [[spruce, 'spruce'], [oak, 'oak']]) {
    const ground = plane(.12, -.05), tree = treeAt(model), shape = S.treeCollar(tree, .12, -.05), { geometry, columns } = collar(shape, ground);
    const rings = S.SEAT_RINGS.length, p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), sample = S.blankSample();
    assert.equal(p.count, columns * rings);
    for (const v of p.array) assert.ok(Number.isFinite(v), label);
    for (let i = 0; i < columns; i++) {
      const rim = i * rings + rings - 1;
      ground(p.getX(rim), p.getZ(rim), sample);
      assert.ok(Math.abs(p.getY(rim) - sample.y + S.RIM_DIP) < 1e-5, 'the rim lies just under the ground');
      assert.ok(Math.hypot(n.getX(rim) - sample.nx, n.getY(rim) - sample.ny, n.getZ(rim) - sample.nz) < 1e-5, 'no lighting border at the rim');
      const inner = i * rings, r = Math.hypot(p.getX(inner), p.getZ(inner)), a = Math.atan2(p.getZ(inner), p.getX(inner));
      ground(p.getX(inner), p.getZ(inner), sample);
      assert.ok(r < tree.foot.radius(a + tree.yaw, p.getY(inner) - sample.y), 'the first ring is inside the bark');
      const out = i * rings + rings - 1;
      assert.ok(Math.hypot(p.getX(out), p.getZ(out)) <= 3, 'a seat stays within three metres of its stem');
    }
    for (let i = 0; i < columns; i++) {
      const contact = i * rings + 1;
      ground(p.getX(contact), p.getZ(contact), sample);
      const lift = p.getY(contact) - sample.y;
      assert.ok(lift > -.02 && lift < .75, `${label}: the soil stands ${lift.toFixed(2)} m at the bark`);
    }
    // Triangles face up, but for the steep few inside the bark.
    const index = geometry.getIndex();
    let down = 0;
    for (let t = 0; t < index.count; t += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(p, index.getX(t)), b = new THREE.Vector3().fromBufferAttribute(p, index.getX(t + 1)), c = new THREE.Vector3().fromBufferAttribute(p, index.getX(t + 2));
      const face = b.sub(a).cross(c.sub(a));
      if (face.y < 0) down++;
    }
    assert.ok(down < index.count / 3 * .02, `${down} triangles face down`);
    geometry.dispose();
  }
});

test('the rim of a trunk\'s flare lies at least 5 cm under the seat', () => {
  // The first ring of the trunk layout is 8 cm under the ground (forest.ts gives each of its vertices the ground's height there).
  for (const model of [spruce, oak]) {
    const ground = plane(), tree = treeAt(model), { geometry } = collar(S.treeCollar(tree, 0, 0), ground);
    const seat = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
    const p = model.trunk.getAttribute('position'), c = Math.cos(tree.yaw), s = Math.sin(tree.yaw);
    for (let i = 0; i < 16; i++) {
      const x = p.getX(i), z = p.getZ(i), wx = c * x + s * z, wz = -s * x + c * z;
      ray.set(new THREE.Vector3(wx, 5, wz), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(seat)[0];
      // (Where a flare's rim runs out past the seat, the terrain itself (here flat, at 0) lies over it.)
      assert.ok(Math.max(hit?.point.y ?? -Infinity, 0) >= p.getY(i) + .05, `rim ${p.getY(i).toFixed(2)} at ${Math.hypot(x, z).toFixed(2)} m, seat ${hit?.point.y.toFixed(2)}`);
    }
    geometry.dispose();
  }
});

test('the soil banks up on the uphill side and falls away downhill', () => {
  const slope = .5, tree = treeAt(spruce), shape = S.treeCollar(tree, slope, 0);
  const mean = list => list.reduce((s, c) => s + c.lift, 0) / list.length;
  const up = shape.columns.filter(c => c.dx > .7), down = shape.columns.filter(c => c.dx < -.7);
  assert.ok(up.length && down.length);
  assert.ok(mean(up) > mean(down) * 1.8, `uphill ${mean(up).toFixed(2)} downhill ${mean(down).toFixed(2)}`);
});

test('the outline of a boulder or a log: a hull, its ways out pointing away from the middle', () => {
  const points = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 3; j++) points.push({ x: 4 + i * .3, z: -2 + j * .1 });
  const hull = S.hullOf(points);
  assert.equal(hull.length, 4);
  const shape = S.outlineCollar(hull, { lift: .1, reach: .4, inner: .1, seed: 5 });
  assert.ok(shape.columns.length >= 12);
  const cx = 5.5, cz = -1.85;
  for (const c of shape.columns) assert.ok((c.x - cx) * c.dx + (c.z - cz) * c.dz > 0, 'outward');
  const { geometry, columns } = collar(shape, plane());
  const contact = ringOf(geometry, columns, 1), rim = ringOf(geometry, columns, S.SEAT_RINGS.length - 1);
  const hidden = ringOf(geometry, columns, 0);
  for (let i = 0; i < columns; i++) {
    assert.ok(rim[i].y < 0);
    assert.ok(contact[i].y > 0 && contact[i].y < .3);
    assert.ok(hidden[i].y < contact[i].y && hidden[i].y < .13,'no lip stands over the thing: behind the outline the soil runs on, lower');
  }
  geometry.dispose();
});

test('a collar over ground that is not built yet adds nothing', () => {
  const mesh = S.createCollarMesh();
  assert.equal(mesh.add(S.treeCollar(treeAt(spruce), 0, 0), () => false), false);
  assert.equal(mesh.vertices, 0);
});

test('a mesh\'s footprint is what of it stands near the ground', () => {
  const box = new THREE.BoxGeometry(2, 1, 1, 8, 4, 4), matrix = new THREE.Matrix4().makeTranslation(3, .2, 1);
  const hull = S.footprint(box, matrix, plane());
  assert.ok(hull.length >= 4);
  assert.ok(Math.min(...hull.map(p => p.x)) >= 1.99 && Math.max(...hull.map(p => p.x)) <= 4.01);
  assert.deepEqual(S.footprint(box, new THREE.Matrix4().makeTranslation(0, 6, 0), plane()), [], 'a thing in the air has none');
  box.dispose();
});

test('the source counts each new placement or new mesh once', () => {
  const source = S.createSeatSource([spruce], () => 0, () => 1.5), item = {}, a = new THREE.BoxGeometry(), b = new THREE.BoxGeometry();
  source.note(item, a, new THREE.Matrix4()); source.note(item, a, new THREE.Matrix4());
  assert.equal(source.version, 1);
  source.note(item, b, new THREE.Matrix4());
  assert.equal(source.version, 2);
  assert.equal(source.scatter(item).geometry, b);
  assert.equal(source.tree({ height: .9 }).girth, 1.5);
  a.dispose(); b.dispose();
});
