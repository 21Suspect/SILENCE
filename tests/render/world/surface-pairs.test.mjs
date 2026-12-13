import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { loadSurfacePairs } = await import('../../../game/render/world/surface-pairs.ts');

function fixture(mode) {
  const events = [], loads = [];
  const manager = new THREE.LoadingManager();
  manager.onLoad = () => events.push('complete');
  const loader = {
    manager,
    load(url, accept) {
      loads.push(url);
      const original = new THREE.Texture({ src: url });
      if (accept) {
        manager.itemStart(url);
        queueMicrotask(() => { accept(original); manager.itemEnd(url); });
      }
      return original;
    },
  };
  const worker = {
    terminate() { events.push('terminated'); },
    postMessage(names) {
      assert.deepEqual(names, ['road','riverbed']);
      if (mode === 'blocked') throw Error('worker blocked');
    },
  };
  const maps = loadSurfacePairs(loader, mode !== 'disabled', () => {
    if (mode === 'missing') throw Error('worker unavailable');
    return worker;
  });
  return { events, loads, worker, maps };
}

const image = () => ({ width:1024, height:1024, closed:0, close() { this.closed++; } });

test('both packed scans gate loading, use the worker orientation and release their bitmaps once', () => {
  const { events, loads, worker, maps } = fixture();
  const first = image(), second = image();
  worker.onmessage({ data: { name: 'road', image: first } });
  assert.equal(maps.road.image, first);
  assert.equal(maps.road.flipY, false);
  assert.deepEqual(events, []);
  worker.onmessage({ data: { name: 'riverbed', image: second } });
  assert.equal(maps.riverbed.image, second);
  assert.deepEqual(events, ['terminated', 'complete']);
  assert.deepEqual(loads, []);
  maps.road.dispose(); maps.road.dispose(); maps.riverbed.dispose();
  assert.equal(first.closed, 1); assert.equal(second.closed, 1);
});

test('a failed JPEG pair falls back independently and keeps the veil up until the PNG is ready', async () => {
  const { events, loads, worker, maps } = fixture();
  const supplied = image(), invalid = { ...image(), width: 512 };
  worker.onmessage({ data: { name: 'riverbed', image: supplied } });
  worker.onmessage({ data: { name: 'road', image: invalid } });
  assert.deepEqual(events, ['terminated']);
  assert.equal(invalid.closed, 1);
  await Promise.resolve();
  assert.deepEqual(loads, ['/textures/road-normal-rough.png']);
  assert.equal(maps.road.image.src, loads[0]);
  assert.equal(maps.road.flipY, true);
  assert.equal(maps.riverbed.image, supplied);
  assert.deepEqual(events, ['terminated', 'complete']);
  maps.road.dispose(); maps.riverbed.dispose();
});

test('blocked, missing or disabled workers use the originals', async () => {
  for (const mode of ['blocked','missing','disabled','import','transfer']) {
    const { events, loads, worker, maps } = fixture(mode);
    if (mode === 'import') worker.onerror({ preventDefault() {} });
    if (mode === 'transfer') worker.onmessageerror();
    await Promise.resolve();
    assert.deepEqual(loads, ['/textures/road-normal-rough.png','/textures/riverbed-normal-rough.png']);
    for (const name of ['road','riverbed']) {
      assert.equal(maps[name].image.src, '/textures/'+name+'-normal-rough.png');
      maps[name].dispose();
    }
    if (mode !== 'missing' && mode !== 'disabled') assert.deepEqual(events, ['terminated', 'complete']);
  }
});

test('disposing while decoding closes late replies without more requests', () => {
  const { events, loads, worker, maps } = fixture();
  maps.road.dispose(); maps.riverbed.dispose();
  const late = image();
  worker.onmessage({ data: { name:'road', image:late } });
  worker.onmessageerror();
  assert.equal(late.closed, 1);
  assert.deepEqual(loads, []);
  assert.deepEqual(events, ['terminated', 'complete']);
});

test('the worker uses normal RGB and grayscale alpha, and isolates a failed request', async t => {
  let unavailable;
  const calls = [], replacements = {
    self: { postMessage({ name, image }) { calls.push({ name, image }); } },
    fetch: async url => ({ ok: url!==unavailable, blob: async () => url }),
    createImageBitmap: async (data, options) => {
      assert.equal(options.colorSpaceConversion, 'none'); assert.equal(options.premultiplyAlpha, 'none');
      if (typeof data === 'string') return { width:1024, height:1024, data, close() {} };
      assert.equal(options.imageOrientation, 'flipY');
      return [...data.data];
    },
    OffscreenCanvas: class {
      constructor(w,h) { this.width=w; this.height=h; }
      getContext() { return this; }
      drawImage(bitmap) { this.rough=bitmap.data.endsWith('-rough.jpg'); }
      getImageData() { return { data:new Uint8ClampedArray(this.rough ? [61,61,61,255,117,117,117,255] : [1,2,3,255,4,5,6,255]) }; }
    },
  };
  for (const [name, value] of Object.entries(replacements)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable:true });
    t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name]; });
  }
  await import('../../../game/render/world/surface-worker.ts');
  await self.onmessage({ data:['road','riverbed'] });
  assert.deepEqual(calls, ['road','riverbed'].map(name => ({ name, image:[1,2,3,61,4,5,6,117] })));
  unavailable='/textures/road-rough.jpg';
  calls.length=0;
  await self.onmessage({ data:['road','riverbed'] });
  assert.deepEqual(calls, [{ name:'road', image:undefined }, { name:'riverbed', image:[1,2,3,61,4,5,6,117] }]);
});
