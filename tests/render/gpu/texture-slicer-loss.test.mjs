import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// The slicer takes only decoded images; in node there is no ImageBitmap, so the test brings one.
globalThis.ImageBitmap ??= class { constructor(width, height) { this.width = width; this.height = height; } };
const { createTextureSlicer } = await import('../../../game/render/gpu/texture-slicer.ts');

test('a lost context drops the slicer\'s cached GPU objects and hands half-uploaded textures back to three.js', () => {
  let made = 0;
  const calls = [];
  const gl = new Proxy({}, { get: (_, key) => /^[A-Z0-9_]+$/.test(String(key)) ? String(key).length : (...args) => { calls.push(String(key)); return { id: ++made, args: args.length }; } });
  const held = new WeakMap();
  const properties = { get: t => { let p = held.get(t); if (!p) held.set(t, p = {}); return p; } };
  const renderer = { domElement: new EventTarget(), getContext: () => gl, state: { bindTexture() {}, unbindTexture() {} }, properties,
    initTexture(t) { properties.get(t).__webglTexture = { id: ++made }; } };
  const slicer = createTextureSlicer(renderer, { budgetMs: -1, urgentBudgetMs: -1 });
  const t = new THREE.Texture(new ImageBitmap(2048, 2048));
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  assert.equal(slicer.upload(t), 'more');
  assert.equal(slicer.upload(t), 'more');
  assert.equal(t.source.dataReady, false);
  const staging = calls.filter(c => c === 'createTexture').length;
  assert.ok(staging >= 1 && slicer.busy(t));
  const version = t.version;
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(slicer.busy(t), false);
  assert.equal(t.source.dataReady, true, 'three.js may upload it itself again');
  assert.ok(t.version > version);
  slicer.upload(t); slicer.upload(t);
  assert.ok(calls.filter(c => c === 'createTexture').length > staging, 'the staging texture of the old context is not used again');
});
