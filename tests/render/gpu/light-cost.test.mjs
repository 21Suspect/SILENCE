import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { guardUnlitLights, loopPlainLights } = await import('../../../game/render/gpu/light-guards.ts');
const { evenSky, installEvenSky, EVEN_FROM, EVEN_FULL, EVEN_GLOSS } = await import('../../../game/render/gpu/even-sky.ts');
const { installSunBlend } = await import('../../../game/render/world/shadows.ts');

test('only lights with a shadow keep a copy of the lighting, in the order the game installs its changes', () => {
  guardUnlitLights(); assert.equal(loopPlainLights(), true); assert.equal(installSunBlend(), true);
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  assert.ok(chunk.includes('i < NUM_POINT_LIGHT_SHADOWS;') && chunk.includes('i < NUM_SPOT_LIGHT_SHADOWS;'));
  for (const kind of ['point', 'spot']) assert.ok(chunk.includes(`if ( ${kind}Sum > 0.0 ) for ( int plainLight`), kind);
  // Each unrolled loop still opens and closes where three.js looks for it.
  const loops = chunk.match(/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\w+)\s*;\s*i\s*<\s*(\w+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g);
  assert.equal(loops.length, chunk.split('#pragma unroll_loop_start').length - 1);
  assert.equal(chunk.split('{').length, chunk.split('}').length);
  assert.equal(loopPlainLights(), true, 'a second call changes nothing'); assert.equal(chunk, THREE.ShaderChunk.lights_fragment_begin);
});

test('the even sky is bright and blue above, dark below, never negative', () => {
  for (let y = -1; y <= 1.0001; y += .05) for (const v of [...evenSky(y), ...evenSky(y, EVEN_GLOSS)]) assert.ok(v > 0 && v < 1, `${y} ${v}`);
  const up = evenSky(1), down = evenSky(-1); assert.ok(up[2] > up[0] * 2 && up[1] > down[1] * 5);
});

test('rough surfaces take the polynomial and smooth ones the image, handed over in between', () => {
  assert.equal(installEvenSky(), true);
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment;
  assert.ok(EVEN_FROM < EVEN_FULL); assert.ok(chunk.includes('vec4( evenSky( worldNormal.y ), 1.0 )')); assert.ok(chunk.includes(`if ( roughness < ${EVEN_FULL} )`));
  assert.equal(chunk.split('textureCubeUV( envMap, envMapRotation * reflectVec, roughness )').length, 2);
});
