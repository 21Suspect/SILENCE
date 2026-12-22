import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { filterFor, isCard, setAnisotropy } = await import('../../../game/render/gpu/filter-policy.ts');

test('cards 2x, solid colour up to 8x, its normals and roughness 4x, and never over the setting', () => {
  const colour = new THREE.Texture(), data = new THREE.Texture(); colour.colorSpace = THREE.SRGBColorSpace;
  assert.deepEqual([filterFor(colour, false, 16), filterFor(data, false, 16), filterFor(colour, true, 16), filterFor(data, true, 16)], [8, 4, 2, 2]);
  assert.deepEqual([filterFor(colour, false, 4), filterFor(data, false, 1), filterFor(colour, true, 1)], [4, 1, 1]);
  assert.ok(isCard(new THREE.MeshStandardMaterial({ alphaTest: .3 }))); assert.ok(!isCard(new THREE.MeshStandardMaterial({ alphaHash: true })), 'the distance dissolve is no card');
});

test('set on the GPU without a new version, on the right kind of texture', () => {
  const calls = [], gl = { TEXTURE_2D: 1, TEXTURE_3D: 3, TEXTURE_2D_ARRAY: 2, isContextLost: () => false, texParameterf: (...a) => calls.push(a) }, handles = new Map();
  const renderer = { getContext: () => gl, properties: { get: t => ({ __webglTexture: handles.get(t) }) }, extensions: { get: () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 9 }) }, state: { bindTexture() {}, unbindTexture() {} } };
  const flat = new THREE.Texture(), array = new THREE.DataArrayTexture(), late = new THREE.Texture(); handles.set(flat, {}); handles.set(array, {});
  const version = flat.version; for (const t of [flat, array, late]) setAnisotropy(renderer, t, 4);
  assert.deepEqual(calls, [[1, 9, 4], [2, 9, 4]]); assert.equal(flat.version, version); assert.equal(late.anisotropy, 4, 'one not uploaded yet takes it along');
});
