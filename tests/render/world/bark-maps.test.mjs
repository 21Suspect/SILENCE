import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { barkMap } = await import('../../../game/render/world/bark-maps.ts');

test('timber and waymarker share a bark upload but each owns its UVs and disposal', () => {
  const scene = new THREE.Scene(), requests = [];
  const loader = {
    load(path, loaded) {
      const t = new THREE.Texture();
      requests.push({ path, finish(image) { t.image = image; t.needsUpdate = true; loaded(t); } });
      return t;
    },
  };
  const timber = barkMap(scene, loader, 'diff');
  const marker = barkMap(scene, loader, 'diff');
  const normal = barkMap(scene, loader, 'normal');
  assert.deepEqual(requests.map(r => r.path), ['/textures/bark-diff.jpg', '/textures/bark-normal.jpg']);
  assert.notEqual(timber, marker);
  assert.equal(timber.source, marker.source);
  assert.notEqual(timber.source, normal.source);
  assert.equal(timber.colorSpace, THREE.SRGBColorSpace);
  assert.equal(normal.colorSpace, THREE.NoColorSpace);
  assert.equal(marker.wrapT, THREE.RepeatWrapping);
  marker.repeat.set(.7, 2.2);
  assert.deepEqual(timber.repeat.toArray(), [1,1]);
  assert.equal(marker.version, 0, 'pending images are not submitted for upload');
  timber.dispose();
  const image = { width: 2048, height: 2048 };
  requests[0].finish(image);
  assert.equal(timber.version, 0, 'removed consumers receive no late updates');
  assert.ok(marker.version > 0);
  assert.equal(marker.image, image);
  const logs = barkMap(scene, loader, 'diff');
  assert.equal(logs.source, marker.source);
  assert.ok(logs.version > 0, 'a late consumer gets an already decoded image');
  marker.dispose(); marker.dispose();
  assert.equal(logs.image, image);
  logs.dispose(); normal.dispose();
  const fresh = barkMap(scene, loader, 'diff');
  assert.equal(requests.length, 3, 'disposing the final user releases the scene cache');
  assert.notEqual(fresh.source, marker.source);
  fresh.dispose();
});
