import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';
const { createCabinDressing } = await import('../../../game/render/props/cabin-dressing.ts');
const { createWarmQueue } = await import('../../../game/render/gpu/gpu-warmup.ts');

const here = { x: 0, z: 0 };

test('slow atlas painting yields between tiles and stops cleanly if the world closes', t => {
  const previous = globalThis.document;
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  let time = 0, canvases = 0, depth = 0;
  t.mock.method(performance, 'now', () => time);
  const context = {
    save() { depth++; }, restore() { depth--; time += 5; },
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
    createRadialGradient: () => ({ addColorStop() {} }),
    rect() {}, translate() {}, rotate() {}, fillRect() {}, fillText() {}, beginPath() {}, clip() {},
    lineTo() {}, stroke() {}, ellipse() {}, drawImage() {}, closePath() {}, moveTo() {}, fill() {},
    putImageData() {}, createPattern() {},
  };
  globalThis.document = { createElement: () => { canvases++; return { getContext: () => context }; } };
  const cabin = new THREE.Group(), scene = new THREE.Scene(), cancelled = createCabinDressing(scene);
  cancelled.update(cabin, 1, 0, here);
  assert.equal(depth, 0);
  assert.equal(cabin.children.length, 0);
  const stopped = time;
  cancelled.dispose();
  cancelled.update(cabin, 2, 0, here);
  assert.equal(time, stopped);
  const active = createCabinDressing(scene);
  active.update(undefined, 1, 0, here);
  assert.ok(time > stopped, 'the first tile was painted while the cabin was still loading');
  for (let i = 0; i < 20; i++) {
    active.update(cabin, i + 2, 0, here);
    assert.equal(depth, 0);
  }
  assert.equal(cabin.children.length, 1);
  assert.equal(canvases, 3, 'one cancelled atlas and a complete atlas with its grain tile');
  assert.ok(cabin.children[0].children[0].material.map.isCanvasTexture);
  active.dispose();
});

test('the room comes with its placed cabin, reuses three draws on reload and frees only its own resources', () => {
  const cabin = new THREE.Group(), existing = new THREE.Group(), other = new THREE.Group();
  cabin.add(existing);
  const dressing = createCabinDressing(new THREE.Scene());
  dressing.update(undefined, 0, 0, here);
  dressing.update(cabin, 1, 0, here);
  const room = cabin.children[1];
  assert.ok(room.visible);
  const [props, coals, glow] = room.children;
  assert.equal(room.children.length, 3);
  assert.ok(props.isMesh && coals.isMesh && glow.isSprite);
  assert.ok((props.geometry.index.count + coals.geometry.index.count) / 3 < 10000);
  for (const mesh of [props, coals]) {
    const { position, uv, normal } = mesh.geometry.attributes;
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(uv.array.every(v => v >= 0 && v <= 1));
    assert.ok(normal.array.every(Number.isFinite));
    assert.ok(mesh.geometry.index.array.every(i => i < position.count));
  }
  const day = coals.material.color.r;
  dressing.update(cabin, 1, 1, here);
  assert.ok(coals.material.color.r > 0 && coals.material.color.r < day);
  assert.equal(cabin.children.length, 2);
  dressing.update(cabin, 2, 0, { x: 200, z: 0 });
  assert.equal(room.visible, false);
  dressing.update(undefined, 3, 0, here);
  assert.equal(room.parent, null);
  dressing.update(other, 4, 0, here);
  assert.equal(other.children[0], room);
  assert.ok(room.visible);

  const resources = [props.geometry, coals.geometry, props.material, coals.material, glow.material,
    props.material.map, props.material.normalMap, props.material.roughnessMap, glow.material.map];
  const released = [];
  for (const r of resources) r.addEventListener('dispose', () => released.push(r));
  dressing.dispose(); dressing.dispose();
  assert.equal(released.length, resources.length);
  assert.equal(new Set(released).size, resources.length);
  dressing.update(cabin, 5, 0, here);
  assert.deepEqual(cabin.children, [existing]);
  assert.equal(other.children.length, 0);
});

test('the warning and coat face into the room, the table is set and the mat clears the door', () => {
  const cabin = new THREE.Group(), dressing = createCabinDressing(new THREE.Scene());
  dressing.update(cabin, 1, 0, here);
  const props = cabin.children[0].children[0];
  const hit = (x, y, z, dx, dy, dz) => new THREE.Raycaster(
    new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz)
  ).intersectObject(props)[0];
  for (const x of [-1.84, 2.37, 2.88]) {
    const wall = hit(x, 2, 1, 0, 0, 1);
    assert.ok(wall.point.z > 2 && wall.point.z < 2.33);
  }
  assert.equal(hit(-.68, 1.5, 1, 0, 0, 1), undefined);
  assert.equal(hit(1.3, 1.8, 1, 0, 0, 1), undefined);
  const mat = hit(-.68, 1, 1.78, 0, -1, 0), book = hit(.49, 1.6, -.57, 0, -1, 0);
  assert.ok(mat.point.y > .42 && mat.point.y < .44);
  assert.ok(book.point.y > 1.204 && book.point.y < 1.231);
  assert.ok(hit(-2, .54, -.55, -1, 0, 0).point.x < -2.95);
  dressing.dispose();
});

test('the placed clone has one warm-up job and a cancelled job cannot reattach it', () => {
  for (const cancel of [true, false]) {
    const scene = new THREE.Scene(), queue = createWarmQueue({ minGap: 0 }), cabin = new THREE.Group();
    scene.userData.gpuWarmup = queue;
    const dressing = createCabinDressing(scene);
    dressing.update(cabin, 1, 0, here);
    dressing.update(cabin, 2, 0, here);
    const room = cabin.children[0];
    assert.equal(queue.pending, 1);
    assert.equal(room.visible, false);
    if (cancel) dressing.dispose();
    const steps = [];
    for (let item; (item = queue.next(Infinity));) {
      steps.push(item.step.kind);
      if (item.step.kind === 'compile') assert.equal(item.step.object, room);
      else assert.ok(item.step.texture.image?.width > 0);
      item.finished(0, 0);
    }
    assert.deepEqual(steps, cancel ? [] : ['texture', 'texture', 'texture', 'texture', 'compile']);
    dressing.update(cabin, 3, 0, here);
    assert.equal(room.visible, !cancel);
    assert.equal(cabin.children.length, cancel ? 0 : 1);
    dressing.dispose();
  }
});
