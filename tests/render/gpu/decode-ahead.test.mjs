import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

// The browser's parts it needs: an <img> class, createImageBitmap that finishes when told, and a Chrome user agent.
class Img { constructor() { this.complete = true; this.naturalWidth = 4; } }
const pending = [];
globalThis.HTMLImageElement = Img;
Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Mozilla/5.0 Chrome/140.0' }, configurable: true });
globalThis.createImageBitmap = (image, options) => new Promise(resolve => pending.push({ image, options, resolve: () => resolve({ image, closed: false, close() { this.closed = true; } }) }));
const { createDecodeAhead } = await import('../../../game/render/gpu/decode-ahead.ts');
const settle = () => new Promise(r => setImmediate(r));
const texture = () => new THREE.Texture(new Img());

test('a few pictures are decoded ahead, with the settings the upload would have used, and only the upload sees them', async () => {
  const decode = createDecodeAhead(2), all = [texture(), texture(), texture()];
  decode.want(all);
  assert.equal(pending.length, 2, 'no more than the limit are held');
  assert.deepEqual(pending[0].options, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  assert.equal(decode.ready(all[0]), false);
  pending.shift().resolve(); await settle();
  assert.equal(decode.ready(all[0]), true);
  const image = all[0].image, version = all[0].source.version;
  let seen;
  decode.upload(all[0], () => { seen = all[0].image; });
  assert.ok(seen.close, 'the upload got the bitmap');
  assert.equal(seen.closed, true, 'let go afterwards');
  assert.equal(all[0].image, image, 'the texture keeps its <img>');
  assert.equal(all[0].source.version, version, 'and is not marked for another upload');
  assert.equal(pending.length, 2, 'the next picture starts');
  decode.clear();
  pending.length = 0;
});

test('anything that is not an <img> is ready at once and uploaded as it is', () => {
  const decode = createDecodeAhead(), canvas = new THREE.Texture({ width: 2, height: 2 });
  assert.equal(decode.ready(canvas), true);
  let seen; decode.upload(canvas, () => { seen = canvas.image; });
  assert.equal(seen, canvas.image);
});
