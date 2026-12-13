import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
const { foliageLite } = await import('../../../game/render/world/foliage-shading.ts');

test('foliage gets the 2x2 shadow filter behind a uniform, with the rest of three\'s chunk intact', () => {
  const shader = { uniforms: {}, fragmentShader: '#include <shadowmap_pars_fragment>\nvoid main(){}' };
  foliageLite(shader);
  assert.ok(shader.uniforms.uFoliageLite, 'the switch is bound');
  assert.match(shader.fragmentShader, /if \( uFoliageLite > \.5 \)/);
  assert.match(shader.fragmentShader, /SHADOWMAP_TYPE_VSM/, 'the other filters are still there');
  const code = shader.fragmentShader.replace(/\/\/.*$/gm, '');
  assert.equal((code.match(/\{/g) ?? []).length, (code.match(/\}/g) ?? []).length, 'braces balance');
});

test('foliage takes LOD derivatives before the mask and samples the colour after both discards', () => {
  const shader = { uniforms: {}, fragmentShader: ShaderLib.standard.fragmentShader };
  foliageLite(shader);
  const text = shader.fragmentShader;
  const order = ['dFdx(vMapUv)', '#include <alphamap_fragment>', '#include <alphatest_fragment>',
    '#include <alphahash_fragment>', 'textureGrad(map,vMapUv,leafDx,leafDy)', '#include <roughnessmap_fragment>'];
  let at = -1;
  for (const name of order) {
    assert.ok(text.indexOf(name) > at, name);
    at = text.indexOf(name);
  }
  assert.ok(!text.includes('#include <map_fragment>'));
});
