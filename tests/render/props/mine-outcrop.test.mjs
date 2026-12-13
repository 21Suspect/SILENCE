import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, Raycaster, Scene, Vector3 } from 'three';
import '../../helpers/register-ts-hooks.mjs';
globalThis.location = { search: '?seed=7741' };
const { createPois } = await import('../../../game/render/props/pois.ts');
const { lineOfSight } = await import('../../../game/render/props/interaction.ts');
const { createMeshSurface } = await import('../../../game/render/world/surface-support.ts');
const { createCollisionWorld, moveCharacter } = await import('../../../game/sim/world/collision.ts');
const { FITTINGS, MINE_GATE_DEPTH } = await import('../../../game/sim/world/field-sites.ts');
const { galleryFrame, portalLamp } = await import('../../../game/render/props/salvage-machinery.ts');
const { POI_PLACEMENTS, placeLocal } = await import('../../../game/sim/world/world-layout.ts');
const { groundMasks, surveyHeightAt } = await import('../../../game/sim/world/world.ts');
const mine = POI_PLACEMENTS.find(p => p.id === 'mine');
const height = (x, z) => surveyHeightAt(...placeLocal(mine, x, z));
const read = path => readFileSync(new URL('../../../' + path, import.meta.url));
const lod = JSON.parse(read('game/data/prop-lod.json'));

// These are single-material GLBs. Read the actual shipping geometry without decoding textures in Node.
function stone(asset) {
  const b = read('public/world/' + asset + '.glb'), end = b.readUInt32LE(12) + 20;
  const gltf = JSON.parse(b.subarray(20, end));
  const attr = (id, stride) => {
    const a = gltf.accessors[id], v = gltf.bufferViews[a.bufferView];
    const ArrayType = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
    return new BufferAttribute(new ArrayType(b.buffer, b.byteOffset + end + 8 + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), a.count * stride), stride);
  };
  const p = gltf.meshes[0].primitives[0], g = new BufferGeometry();
  return g.setAttribute('position', attr(p.attributes.POSITION, 3)).setIndex(attr(p.indices, 1));
}

test('the graded bank has no sharp vertical steps in the side slopes and leaves the tracks level', () => {
  for (let z = -8; z <= 8; z += .25) for (const x of [-.78, 0, .78]) {
    assert.ok(Math.abs(height(x, z) - height(0, 0)) < .1, `track ${x},${z}`);
    if (z >= -5.3 && z <= 7.5) assert.ok(groundMasks(...placeLocal(mine, x, z))[1] > .8, 'gravel under the sleepers');
  }
  for (let x = -13; x <= 13; x += .5) if (Math.abs(x) >= 6) {
    for (let z = -4; z <= 5; z += .5) {
      assert.ok(Math.abs(height(x, z) - height(x, z + 2 / 3)) < 1.3, `bank ${x},${z}`);
    }
  }
});

test('the actual arch clears the timbers at every shipped mesh level', () => {
  const model = 'minerock', g = stone(model), mesh = new Mesh(g);
  mesh.material.side = DoubleSide;
  const levels = lod[model], bin = read('public' + levels.url);
  assert.equal(g.attributes.position.count, levels.prims[0].vertices);
  assert.equal(g.index.count, levels.prims[0].indices);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1), 0, 13);
  for (const l of [null, ...levels.levels]) {
    if (l) {
      const { wide, offset, count } = l.prims[0], A = wide ? Uint32Array : Uint16Array;
      g.setIndex(new BufferAttribute(new A(bin.buffer, bin.byteOffset + offset, count), 1));
    }
    for (const x of [-1.22, 0, 1.22]) for (const y of [.12, 1.64, 2.45]) {
      ray.ray.origin.set(x, y, 8);
      assert.equal(ray.intersectObject(mesh).length, 0, `arch at ${x},${y}, ${l?.error ?? 0} m level`);
    }
  }
  g.dispose(); mesh.material.dispose();
});

test('the portal, signal housing and cart dressing fit the original mine openings and collision', () => {
  const frame = galleryFrame(MINE_GATE_DEPTH), g = frame.geometry;
  const [lx, ly, lz] = portalLamp(MINE_GATE_DEPTH);
  const { mine: source } = JSON.parse(read('game/data/world-assets.json'));
  const cart = source.colliders.find(c => c.tag === 'mine cart');
  const pos = g.attributes.position;
  assert.equal(g.groups.length, 0, 'hardware and cart share the same draw');
  assert.ok(lx === 0 && ly > 2.91 && ly < 3.2 && lz - MINE_GATE_DEPTH > 1.4);
  let load = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i) - MINE_GATE_DEPTH;
    if (z > 2.1) {
      assert.ok(Math.abs(x - cart.x) < cart.halfX && Math.abs(z - cart.z) < cart.halfZ);
      assert.ok(y > .5 && y < 1.42, 'between the tub floor and the original ore heap crest');
      load++;
    } else if (z > -4.7) {
      assert.ok(Math.abs(x) > 1.17 || y > 1.9, 'the braces leave headroom on either side of the rails');
    }
  }
  assert.ok(load > 0);
  g.dispose(); frame.material.dispose();
});

test('the shoulders are grounded and solid, leaving access to the gallery around both sides of the cart', () => {
  const world = createCollisionWorld();
  const pois = createPois(new Scene(), surveyHeightAt, world, { placements: POI_PLACEMENTS.filter(p => p.id === 'mine' || p.id === 'mine-rock') });
  const walls = pois.seats().filter(s => s.id === 'mine-rock' || s.id.startsWith('mine-bedrock-')).map(({ placement: p, ground }) => {
    const transform = new Matrix4().makeRotationY(p.yaw).scale(new Vector3().setScalar(p.scale ?? 1)).setPosition(p.x, ground, p.z);
    const g = stone(p.asset);
    return { g, p, transform, surface: createMeshSurface(g, transform) };
  });
  assert.ok(walls.length > 1);
  const vertex = new Vector3();
  for (const wall of walls.slice(1)) {
    const pos = wall.g.attributes.position;
    let tested = 0;
    for (let i = 0; i < pos.count; i += 5) if (pos.getY(i) < -1.02) {
      const { x, y, z } = vertex.fromBufferAttribute(pos, i).applyMatrix4(wall.transform);
      const support = Math.max(surveyHeightAt(x, z), ...walls.filter(s => s !== wall).map(s => s.surface(x, z) ?? -Infinity));
      assert.ok(y <= support + .04, `${wall.p.id} underside ${y - support} m above its support`);
      tested++;
    }
    assert.ok(tested > 0);
  }
  const floor = height(0, 0), gate = FITTINGS.gate.target;
  const pt = (x, z) => { const [wx, wz] = placeLocal(mine, x, z); return { x: wx, y: floor, z: wz }; };
  // Walk straight into each projecting spur. The original square collar
  // let the eye enter the right wall by over a metre at this angle.
  const arch = walls.find(w => w.p.id === 'mine-rock');
  const face = new Mesh(arch.g), inverse = arch.transform.clone().invert();
  face.material.side = DoubleSide;
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  for (const sign of [-1, 1]) for (let x = 3.2; x < 5.65; x += .24) {
    const start = pt(sign * x, 5.1), end = pt(sign * x, -1.7);
    const pos = moveCharacter(start, end.x - start.x, end.z - start.z, 1.8, surveyHeightAt, world);
    const eye = new Vector3(pos.x, pos.y + 1.66, pos.z).applyMatrix4(inverse);
    ray.ray.origin.set(eye.x, eye.y, 6);
    const hit = ray.intersectObject(face)[0];
    assert.ok(!hit || eye.z > hit.point.z, `inside the mine face at ${eye.x}`);
  }
  face.material.dispose();
  for (const side of [-1, 1]) {
    let pos = pt(1.2 * side, 9.5);
    for (const end of [pt(1.2 * side, 4.5), pt(.94 * side, 1.93), pt(0, .28), pt(0, -3.4)]) {
      pos = moveCharacter(pos, end.x - pos.x, end.z - pos.z, 1.8, surveyHeightAt, world);
      assert.ok(Math.hypot(pos.x - end.x, pos.z - end.z) < .02, `blocked on side ${side}`);
    }
    const eye = new Vector3(pos.x, pos.y + 1.64, pos.z), target = new Vector3(gate.x, floor + 1.11, gate.z);
    assert.ok(eye.distanceTo(target) < 2.8 && lineOfSight(world, eye, target));
    assert.ok(lineOfSight(world, eye, pois.hook('mine', 'fuse')));
  }
  walls.forEach(s => s.g.dispose()); pois.dispose();
});
