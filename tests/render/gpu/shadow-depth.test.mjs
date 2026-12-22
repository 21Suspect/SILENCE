import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { installShadowDepth, drawShadowDepth, shadowDrawn, packedShadow } = await import('../../../game/render/gpu/shadow-depth.ts');

test('four reads carry the sixteen weights of three.js\'s soft filter', () => {
  // Along one axis: texels -1, 0, 1, 2 hold a step each; a read between two of them blends them in proportion.
  const texel = [.3, .9, .1, .7], blend = at => { const i = Math.floor(at), t = at - i; return texel[i + 1] * (1 - t) + texel[i + 2] * t; };
  for (let f = 0; f < 1; f += .07) {
    const sixteen = (texel[0] * (1 - f) + texel[1] + texel[2] + texel[3] * f) / 3, wa = 2 - f, wb = 1 + f;
    assert.ok(Math.abs((wa * blend(1 / wa - 1) + wb * blend(1 + f / wb - 1e-12)) / 3 - sixteen) < 1e-9, String(f));
  }
});

test('the lighting chunk compares in the sampler and leaves point lights alone', () => {
  assert.equal(installShadowDepth(), true); assert.equal(installShadowDepth(), true);
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  assert.equal(chunk.split('uniform sampler2DShadow').length, 3); assert.ok(chunk.includes('uniform sampler2D pointShadowMap['));
  const soft = chunk.slice(chunk.indexOf('SHADOWMAP_TYPE_PCF_SOFT'), chunk.indexOf('SHADOWMAP_TYPE_VSM'));
  assert.equal(soft.split('texture( shadowMap').length, 5); assert.ok(!soft.includes('texture2DCompare'));
});

test('foliage takes the chunk as it is by then, and its 2x2 is one read', async () => {
  const { foliageLite } = await import('../../../game/render/world/foliage-shading.ts');
  const shader = { uniforms: {}, fragmentShader: '#include <shadowmap_pars_fragment>' }; foliageLite(shader);
  assert.ok(shader.fragmentShader.includes('uniform sampler2DShadow spotShadowMap[')); assert.ok(shader.fragmentShader.includes('shadow = texture( shadowMap, shadowCoord.xyz );'));
  assert.equal(shader.fragmentShader.split('{').length, shader.fragmentShader.split('}').length);
});

test('the lights see the depth, the fog the packed colour, and a map never drawn says so', () => {
  let drawn = 0, target = null; const noop = () => {};
  const maps = { enabled: true, autoUpdate: false, needsUpdate: false, render(lights) { if (this.needsUpdate) for (const { shadow } of lights) { assert.equal(shadow.map.texture, shadow.map.textures[0], 'three.js draws into the colour'); drawn++; } this.needsUpdate = false; } };
  const renderer = { capabilities: { maxTextureSize: 8192 }, shadowMap: maps, domElement: undefined, getRenderTarget: () => target, setRenderTarget: t => { target = t; }, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    getContext: () => ({ clear: noop, COLOR_BUFFER_BIT: 1, DEPTH_BUFFER_BIT: 2 }), state: { setScissorTest: noop, buffers: { color: { setMask: noop, setClear: noop }, depth: { setMask: noop } } } };
  drawShadowDepth(renderer);
  const light = new THREE.SpotLight(); light.shadow.autoUpdate = false; light.shadow.mapSize.set(64, 32);
  maps.render([light], {}, {});
  assert.equal(shadowDrawn(light.shadow), false); assert.equal(light.shadow.map.texture, light.shadow.map.depthTexture); assert.equal(light.shadow.map.width, 64); assert.equal(target, null);
  assert.equal(packedShadow(light.shadow), light.shadow.map.textures[0]); assert.notEqual(packedShadow(light.shadow), light.shadow.map.depthTexture);
  maps.needsUpdate = light.shadow.needsUpdate = true; maps.render([light], {}, {});
  assert.equal(drawn, 1); assert.equal(shadowDrawn(light.shadow), true); assert.equal(light.shadow.map.texture, light.shadow.map.depthTexture);
});
