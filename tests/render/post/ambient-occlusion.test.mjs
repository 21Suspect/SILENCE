import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ClampToEdgeWrapping, NearestFilter, PerspectiveCamera } from 'three';

const { createAmbientOcclusion } = await import('../../../game/render/post/ambient-occlusion.ts');

test('AO history rejection leaves no implicit gradients in the neighbourhood clamp', t => {
  let temporal;
  const renderer = {
    getRenderTarget: () => null, setRenderTarget() {},
    render(scene) {
      const { material } = scene.children[0];
      if (material.uniforms.tHistory) temporal = material;
    },
  };
  const ao = createAmbientOcclusion(renderer, new PerspectiveCamera(), { sunShadow: { value: null }, tAO: { value: null } });
  t.after(() => ao.dispose());
  ao.resize(1440, 900, 2);
  ao.render();
  ao.render();
  assert.equal(temporal.uniforms.fresh.value, 0);
  for (const { value: texture } of [temporal.uniforms.tHistory, temporal.uniforms.tCurrent]) {
    assert.equal(texture.generateMipmaps, false);
    assert.equal(texture.minFilter, NearestFilter);
    assert.equal(texture.wrapS, ClampToEdgeWrapping);
    assert.equal(texture.wrapT, ClampToEdgeWrapping);
  }
  assert.doesNotMatch(temporal.fragmentShader, /\b(?:texture2D|texture)\s*\(/);
  assert.match(temporal.fragmentShader, /textureLod\(tHistory,prevUv,0\.\)/);
  assert.match(temporal.fragmentShader, /textureLod\(tCurrent,vUv\+.*texel,0\.\)/);
});
