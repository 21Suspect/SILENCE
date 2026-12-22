import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
const { hikerModel } = await import('../../../game/render/props/hiker-model.ts');
const { readHikerSkin, wearHikerSkin, hikerLevel } = await import('../../../game/render/props/hiker-skin.ts');

const meta = JSON.parse(readFileSync(new URL('../../../game/data/hiker.json', import.meta.url)));
const file = readFileSync(new URL('../../../public/world/hiker/hiker.bin', import.meta.url));
const skin = readHikerSkin(meta, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), {});
const dress = (index = 0) => {
  const rig = hikerModel(index), worn = wearHikerSkin(rig, 0xb87836, index, undefined, skin), meshes = [];
  rig.root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  return { rig, worn, meshes, part: name => meshes.find(m => m.name === 'Hiker ' + name), done() { worn.dispose(); rig.dispose(); } };
};
const at = (mesh, i, out = new THREE.Vector3()) => mesh.localToWorld(mesh.getVertexPosition(i, out));

test('the packed hiker is whole: indices in range, weights that add up, regions that cover every triangle once', () => {
  const { index, attributes: { skinIndex, skinWeight, position } } = skin, n = meta.vertices;
  assert.ok(index.every(i => i < n)); assert.equal(position.count, n);
  for (let i = 0; i < n; i++) {
    let sum = 0; for (let k = 0; k < 4; k++) { sum += skinWeight.array[i * 4 + k]; assert.ok(skinIndex.array[i * 4 + k] < 13); }
    assert.equal(sum, 255);
  }
  const spans = Object.values(meta.regions).sort((a, b) => a[0] - b[0]);
  let end = 0; for (const [start, count] of spans) { assert.equal(start, end); assert.equal(count % 3, 0); end += count; }
  assert.equal(end, index.length); assert.ok(index.length / 3 < 30000, index.length / 3 + ' triangles');
});

test('in the pose it was sewn in, the clothes lie exactly where they were modelled', () => {
  const s = dress(), a = meta.bindArm * Math.PI / 180;
  s.rig.torso.position.set(0, 0, 0); s.rig.head.position.set(0, .722, -.018);
  for (const side of s.rig.sides) side.arm.rotation.set(0, 0, side.s * a);
  s.rig.root.updateMatrixWorld(true); s.meshes[0].skeleton.update();
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (const mesh of s.meshes) for (let k = 0; k < mesh.geometry.index.count; k += 97) {
    const i = mesh.geometry.index.getX(k); assert.ok(at(mesh, i, p).distanceTo(q.fromBufferAttribute(skin.attributes.position, i)) < 2e-3, mesh.name);
  }
  s.done();
});

test('standing on its feet with the arms down it has a person\'s size, wherever it stands', () => {
  const s = dress(2); s.rig.root.position.set(120, 14, -60); s.rig.root.rotation.y = 1.1;
  s.rig.torso.position.y = .93; for (const { leg } of s.rig.sides) leg.position.y = .93;
  s.rig.root.updateMatrixWorld(true); s.meshes[0].skeleton.update();
  const box = new THREE.Box3(), p = new THREE.Vector3(), turn = new THREE.Matrix4().copy(s.rig.root.matrixWorld).invert();
  for (const mesh of s.meshes) for (let k = 0; k < mesh.geometry.index.count; k += 7) box.expandByPoint(at(mesh, mesh.geometry.index.getX(k), p).applyMatrix4(turn));
  assert.ok(Math.abs(box.min.y) < .03, 'soles at ' + box.min.y); assert.ok(box.max.y > 1.74 && box.max.y < 1.88, 'crown at ' + box.max.y);
  assert.ok(box.max.x - box.min.x < .78, 'width ' + (box.max.x - box.min.x));
  s.done();
});

test('it follows what the game hides: hood, sleeves and legs with their joints, the jacket by the torso\'s layers, the pack by itself', () => {
  const s = dress(), camera = new THREE.Layers(), seen = m => { let o = m; while (o) { if (!o.visible) return false; o = o.parent; } return m.layers.test(camera); };
  s.rig.head.visible = false; s.rig.sides[0].arm.visible = false; s.rig.torso.layers.disable(0); s.worn.pack(false);
  assert.deepEqual(['hood', 'arm0', 'arm1', 'coat', 'pack', 'leg0'].map(n => seen(s.part(n))), [false, false, true, false, false, true]);
  s.rig.head.visible = true; s.rig.torso.layers.enable(0); s.worn.pack(true);
  assert.deepEqual(['hood', 'coat', 'pack'].map(n => seen(s.part(n))), [true, true, true]);
  // The simple pieces stay for the fall and first aid to measure, unseen.
  assert.equal(s.rig.torso.material.visible, false); assert.ok(s.rig.torso.geometry.attributes.position.count > 100);
  s.done();
});

test('the four hikers wear different things over one set of vertex buffers, and leave them to the next', () => {
  const a = dress(0), b = dress(1), color = s => s.meshes[0].geometry.attributes.color.array;
  assert.equal(a.meshes[0].geometry.attributes.position, b.meshes[0].geometry.attributes.position);
  assert.ok(color(a).some((v, i) => v !== color(b)[i])); assert.equal(a.meshes.length, 7);
  a.done(); assert.equal(a.rig.root.children.filter(o => o.isSkinnedMesh).length, 0); assert.ok(b.part('coat').parent); b.done();
});

test('each coarser level is lighter than the one before, uses the same vertices, and the parts are drawn from one buffer', () => {
  const { errors, regions } = meta.levels, total = k => Object.values(regions).reduce((sum, l) => sum + l[k][1], 0);
  assert.ok(skin.coarse.every(i => i < meta.vertices));
  assert.ok(total(0) < skin.index.length * .75 && total(1) < total(0) * .8 && total(2) < total(1) * .6, errors.map((_, k) => total(k) / 3).join(', '));
  const s = dress();
  for (const m of s.meshes) {
    const name = m.name.slice(6), [start, count] = meta.regions[name], index = m.geometry.index;
    assert.equal(m.geometry.drawRange.count, count);
    assert.equal(index.count, count + regions[name].reduce((sum, l) => sum + l[1], 0));
    assert.equal(index.getX(5), skin.index[start + 5]);
    assert.equal(index.getX(count), skin.coarse[regions[name][0][0]]);
  }
  s.done();
});

test('a level is only used once its error is under half a pixel', () => {
  const errors = [.004, .01, .03], scale = 1 / Math.tan(34.5 * Math.PI / 180), level = d => hikerLevel(errors, d, scale, 1080);
  assert.deepEqual([1, 5, 8, 20, 60].map(level), [0, 0, 1, 2, 3]);
  // A bigger picture shows more, so it keeps the finer level for longer.
  assert.ok(hikerLevel(errors, 20, scale, 2160) < level(20));
});
