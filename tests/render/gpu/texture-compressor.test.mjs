import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Node has no ImageBitmap; GLB pictures are ones, and theirs are the bitmaps the compressor closes.
globalThis.ImageBitmap ??= class { constructor(width, height) { this.width = width; this.height = height; this.closed = false; } close() { this.closed = true; this.width = this.height = 0; } };
const { compressionKind, mipSizes, blockBytes, measured, passesQuality, createTextureCompressor } = await import('../../../game/render/gpu/texture-compressor.ts');
const { onContextLoss, rebuildBaked } = await import('../../../game/render/gpu/context-loss.ts');

const image = (w = 1024, h = w) => ({ width: w, height: h, complete: true });
function texture(options = {}) {
  const t = new THREE.Texture(options.image ?? image());
  t.name = options.name ?? 'bark_color';
  if (options.srgb ?? true) t.colorSpace = THREE.SRGBColorSpace;
  Object.assign(t, options.set ?? {});
  t.needsUpdate = true;
  return t;
}

test('image textures of 256 px and up are compressed, as colour, normal or data', () => {
  assert.equal(compressionKind(texture()), 'colour');
  assert.equal(compressionKind(texture({ srgb: false, name: 'rock_nor_gl_1k' })), 'normal');
  assert.equal(compressionKind(texture({ srgb: false, name: '/world/trees/pine/bark-normal.jpg' })), 'normal');
  assert.equal(compressionKind(texture({ srgb: false, name: 'rock_rough_1k' })), 'data');
  assert.equal(compressionKind(texture({ image: image(256, 64) })), 'colour');
});

test('what is made at run time, is small or is not plain 8-bit RGBA stays raw', () => {
  const no = (t, why) => assert.equal(compressionKind(t), undefined, why);
  no(texture({ image: image(128) }), 'under 256 px');
  no(texture({ image: image(1026, 1024) }), 'not a multiple of the block');
  no(texture({ image: { width: 1024, height: 1024, complete: false } }), 'still loading');
  no(new THREE.CanvasTexture(image()), 'canvas text and maps');
  no(new THREE.DataTexture(new Uint8Array(1024 * 1024 * 4), 1024, 1024), 'data textures and tables');
  no(new THREE.WebGLRenderTarget(1024, 1024).texture, 'render targets');
  no(texture({ set: { premultiplyAlpha: true } }), 'premultiplied');
  no(texture({ set: { type: THREE.HalfFloatType } }), 'not 8-bit');
  no(texture({ set: { format: THREE.RedFormat } }), 'not RGBA');
  const off = texture(); off.userData.compress = false; no(off, 'asked not to be');
});

test('a texture array is taken once its loader says every layer is in', () => {
  const array = new THREE.DataArrayTexture(null, 1024, 1024, 7);
  array.colorSpace = THREE.SRGBColorSpace;
  assert.equal(compressionKind(array), undefined);
  array.userData.layered = true;
  assert.equal(compressionKind(array), 'colour');
});

test('mip sizes and block bytes', () => {
  assert.deepEqual(mipSizes(1024, 256, true).slice(-4), [[8, 2], [4, 1], [2, 1], [1, 1]]);
  assert.equal(mipSizes(1024, 256, true).length, 11);
  assert.deepEqual(mipSizes(512, 512, false), [[512, 512]]);
  assert.equal(blockBytes(1024, 1024), 1024 * 1024);
  assert.equal(blockBytes(1, 1), 16);
});

test('the quality bar: 38 dB for colour and data, 2.8 degrees for normals', () => {
  const texels = 1000, degrees = Math.PI / 180;
  const of = (db, angle = 0) => { const sse = 255 * 255 / 10 ** (db / 10) * texels; return measured(sse * 3, sse, angle * degrees * texels, texels); };
  assert.ok(passesQuality('colour', of(38.5)) && !passesQuality('colour', of(37.5)));
  assert.ok(passesQuality('data', of(38.5)) && !passesQuality('data', of(37.5)));
  assert.ok(passesQuality('normal', of(45, 2.7)) && !passesQuality('normal', of(45, 2.9)));
  assert.ok(Math.abs(of(40).psnr - 40) < 1e-6);
});

/** A renderer and context that record nothing but answer everything: enough to drive the compressor's bookkeeping. */
function fakeRenderer() {
  let made = 0;
  const gl = new Proxy({ isContextLost: () => false }, { get: (own, key) => own[key] ?? (typeof key === 'string' && /^[A-Z0-9_]+$/.test(key) ? key.length : () => ({ id: ++made })) });
  const held = new WeakMap();
  const properties = { get: t => { let p = held.get(t); if (!p) held.set(t, p = {}); return p; } };
  const renderer = {
    domElement: new EventTarget(), getContext: () => gl, resetState() {}, properties,
    state: { bindTexture() {}, unbindTexture() {} },
    capabilities: { getMaxAnisotropy: () => 16 },
    extensions: { has: () => true, get: name => name === 'KHR_parallel_shader_compile' ? null : {} },
    initTexture(t) { const p = properties.get(t); p.__webglTexture = { id: ++made, compressed: !!t.isCompressedTexture }; p.__version = t.version; },
  };
  return renderer;
}
const compressNow = (compressor, t) => { let status; for (let i = 0; i < 50 && (status = compressor.step(t, true, true)) !== 'done'; i++); return status; };

test('a compressed texture is sealed against re-upload, and comes back raw after a lost context', () => {
  const renderer = fakeRenderer(), compressor = createTextureCompressor(renderer, { enabled: true });
  const t = texture(), mipmaps = t.mipmaps;
  renderer.initTexture(t);
  assert.equal(compressNow(compressor, t), 'done');
  assert.ok(compressor.sealed(t) && t.isCompressedTexture && t.format === THREE.RGBA_BPTC_Format);
  assert.equal(renderer.properties.get(t).__webglTexture.compressed, true);
  assert.equal(t.source.dataReady, true);
  const version = t.version;
  t.anisotropy = 4; t.needsUpdate = true;
  assert.equal(t.version, version, 'a sampler change does not reach three.js');
  const copy = t.clone();
  assert.ok(!copy.isCompressedTexture && copy.format === THREE.RGBAFormat, 'a clone is the raw texture it was');

  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  assert.ok(!compressor.sealed(t) && !t.isCompressedTexture && t.format === THREE.RGBAFormat);
  assert.equal(t.mipmaps, mipmaps);
  assert.equal(t.generateMipmaps, true);
  assert.ok(t.version > version, 'it uploads again');
  assert.equal(t.source.dataReady, true);
  assert.deepEqual(compressor.lost(), [t], 'and is handed out to be compressed again');
  assert.deepEqual(compressor.lost(), []);
});

test('a replaced image or a dispose unseals', () => {
  const renderer = fakeRenderer(), compressor = createTextureCompressor(renderer, { enabled: true });
  const a = texture(), b = texture();
  for (const t of [a, b]) { renderer.initTexture(t); compressNow(compressor, t); }
  a.image = image(512); a.needsUpdate = true;
  assert.ok(!compressor.sealed(a) && !a.isCompressedTexture);
  b.dispose();
  assert.ok(!compressor.sealed(b) && !b.isCompressedTexture);
});

test('views of one image with one sampler share the blocks', () => {
  const renderer = fakeRenderer(), compressor = createTextureCompressor(renderer, { enabled: true });
  const a = texture(), b = a.clone();
  b.needsUpdate = true;
  renderer.initTexture(a); compressNow(compressor, a);
  assert.ok(compressor.claim(b) && compressor.sealed(b));
  const other = a.clone(); other.wrapS = THREE.RepeatWrapping;
  assert.equal(compressor.claim(other), false, 'another sampler is another GPU texture');
});

test('the context hub calls its hooks in order, and lets go of a disposed one', () => {
  const renderer = { domElement: new EventTarget() }, seen = [];
  onContextLoss(renderer, { lost: () => seen.push('lost'), restored: () => seen.push('restored'), rebuild: () => seen.push('rebuild') });
  const off = onContextLoss(renderer, { lost: () => seen.push('other') });
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  off();
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
  rebuildBaked(renderer);
  assert.deepEqual(seen, ['lost', 'other', 'lost', 'restored', 'rebuild']);
});

test('a GLB picture is kept as blocks and its bitmap closed (once) when every view of it is compressed', () => {
  const renderer = fakeRenderer(), compressor = createTextureCompressor(renderer, { enabled: true });
  const bitmap = new ImageBitmap(1024, 1024), t = texture({ image: bitmap }), other = t.clone();
  other.wrapS = THREE.RepeatWrapping; other.needsUpdate = true;
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ map: t })), new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ map: other })));
  renderer.initTexture(t); compressNow(compressor, t);
  compressor.pending(scene, true);
  assert.equal(bitmap.closed, false, 'the other view still needs the picture');
  renderer.initTexture(other); compressNow(compressor, other);
  compressor.pending(scene, true);
  compressor.pending(scene, true);
  assert.equal(bitmap.closed, true);
  assert.deepEqual([t.image.width, t.image.height, t.isCompressedTexture], [1024, 1024, true]);
  assert.equal(t.mipmaps.length, 11);
  assert.equal(t.mipmaps[0].data.length, 1024 * 1024, 'the blocks are the texture\'s own data');
  assert.equal(compressor.report().closed.pictures, 1);

  // three.js can upload it again by itself: a sampler change and a copy reach it, a lost context needs nothing.
  const version = t.version;
  t.needsUpdate = true;
  assert.ok(t.version > version);
  const copy = t.clone();
  assert.ok(copy.isCompressedTexture && copy.mipmaps[0].data === t.mipmaps[0].data);
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  assert.ok(t.isCompressedTexture && compressor.lost().length === 0);
  const late = new THREE.Texture(); late.source = t.source; late.colorSpace = THREE.SRGBColorSpace; late.needsUpdate = true;
  assert.ok(compressor.claim(late) && late.isCompressedTexture, 'a new view of the closed picture takes the blocks');
  t.dispose();
  assert.ok(t.isCompressedTexture, 'disposed, it can still come back');
  copy.image = image(512); copy.needsUpdate = true;
  assert.ok(!copy.isCompressedTexture && copy.format === THREE.RGBAFormat, 'a new picture is raw again');
});


test('without BC7 (or the switch off) there is no compressor, and textures stay as they are', () => {
  const renderer = fakeRenderer();
  assert.equal(createTextureCompressor(renderer, { enabled: false }), undefined);
  renderer.extensions.has = name => name !== 'EXT_texture_compression_bptc';
  assert.equal(createTextureCompressor(renderer, { enabled: true }), undefined);
});
