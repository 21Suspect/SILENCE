import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import '../../helpers/register-ts-hooks.mjs';
const { fitMouth, jawPose } = await import('../../../game/render/creature/jaw.ts');
const { createSpiderRig, SPIDER_MODEL_URL, SPIDER_SCALE } = await import('../../../game/render/creature/spider-rig.ts');

test('the jaw eases into a swing, clamps at both stops and leaves foreign geometry alone', () => {
  const pose = jawPose(-1);
  assert.deepEqual(pose, jawPose(0));
  assert.equal(jawPose(2, pose), pose);
  assert.deepEqual(pose, jawPose(1));
  assert.ok(jawPose(.5).angle < pose.angle / 2);
  const box = new THREE.BoxGeometry(), before = box.index.array.slice();
  assert.equal(fitMouth(box, 0, 1), false);
  assert.deepEqual(box.index.array, before);
});

test('both rows stay rigid and coincide with their bite points under the posed head', async t => {
  // Parse the shipped GLB with the real three.js loader. Only image decoding
  // is omitted. This catches changes in the face layout or exported axes.
  const bytes = readFileSync(new URL(`../../../public${SPIDER_MODEL_URL}`, import.meta.url));
  const loader = new GLTFLoader().register(parser => {
    parser.loadTextureImage = async () => new THREE.Texture();
    return { name: 'noImages' };
  });
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const face = gltf.scene.getObjectsByProperty('isSkinnedMesh', true).find(o => o.material.name === 'Skin v2 face');
  const g = face.geometry, originalCount = g.index.count;
  let attach;
  t.mock.method(GLTFLoader.prototype, 'load', (_url, loaded) => { attach = loaded; });
  const actor = new THREE.Group(), rig = createSpiderRig(actor);
  t.after(() => rig.dispose());
  assert.equal(rig.ready, false);
  attach(gltf);
  assert.equal(rig.ready, true);
  assert.equal(rig.model.parent, actor);
  assert.equal(face.geometry, g);
  assert.ok(g.index.count <= originalCount, 'mouth fits the existing triangle budget');

  // Rigid crowns may not bridge the arches, even at the sides of the grin.
  const { mouthTone, skinWeight, skinIndex, normal } = g.attributes;
  const rows = [new Set(), new Set()], n = new THREE.Vector3();
  let tissue = 0;
  for (let i = 0; i < g.index.count; i += 3) {
    const a = g.index.getX(i), alpha = mouthTone.getW(a);
    if (!alpha) continue;
    for (let k = i; k < i + 3; k++) {
      const v = g.index.getX(k);
      assert.ok(mouthTone.getW(v) > 0);
      assert.equal(mouthTone.getW(v) > .75, alpha > .75);
      assert.ok(Math.abs(n.fromBufferAttribute(normal, v).length() - 1) < 1e-5);
      assert.ok(Math.abs(skinWeight.getX(v) + skinWeight.getY(v) - 1) < 1e-6);
      if (alpha < .75) { tissue++; continue; }
      const row = skinWeight.getY(v);
      assert.ok(row === 0 || row === 1);
      assert.equal(row, skinWeight.getY(a));
      const bone = row ? skinIndex.getY(v) : skinIndex.getX(v);
      assert.equal(face.skeleton.bones[bone].name, row ? 'jaw' : 'head');
      rows[row].add(v);
    }
  }
  assert.ok(tissue > 0 && rows.every(r => r.size > 0));

  actor.position.set(3.2, 1.4, -2.1);
  actor.rotation.set(.16, 1.21, -.27);
  actor.scale.setScalar(SPIDER_SCALE);
  rig.joint('head', -.17, .24, .33);
  for (const [open, gap] of [[0, .01], [.6, .076], [1, .173], [.6, .076], [0, .01]]) {
    rig.joint('jaw', open, 0, 0);
    actor.updateMatrixWorld(true);
    face.skeleton.update();
    const points = rows.map((row, i) => {
      const anchor = rig.bitePoint(new THREE.Vector3(), i);
      let nearest = Infinity;
      for (const v of row) {
        face.getVertexPosition(v, n).applyMatrix4(face.matrixWorld);
        nearest = Math.min(nearest, n.distanceTo(anchor));
      }
      assert.ok(nearest < .005, `row ${i} displaced by ${nearest} m at ${open}`);
      return anchor;
    });
    const [upper, lower] = points;
    assert.ok(Math.abs(upper.distanceTo(lower) - gap) < .003);
    // Measure the profile in the skull's axes even when the head is tipped
    // back. The lower teeth must travel down and behind the upper incisors.
    const setback = upper.clone().sub(lower).dot(rig.headForward(n));
    assert.ok(setback > .009 && setback < .55 * gap + .01);
    if (open === 1) {
      assert.ok(setback > .06);
      // The old reflective plate used to cut through the throat during the
      // wind-up, flashing a shiny rectangle into the hiker's view.
      const direction = rig.headForward(new THREE.Vector3());
      const origin = rig.bitePoint(new THREE.Vector3(), .32).addScaledVector(direction, .25);
      const ray = new THREE.Raycaster(origin, direction.negate());
      const [hit] = ray.intersectObject(face, false);
      assert.ok(hit && mouthTone.getW(hit.face.a) > .55 && mouthTone.getW(hit.face.a) < .75);
    }
    assert.ok(upper.lerp(lower, .5).distanceTo(rig.bitePoint(n)) < 1e-6);
  }
});
