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

test('a card\'s soft edge is centred on its cut-off: as much is covered as a hard cut keeps', async () => {
  const { centreCoverage } = await import('../../../game/render/world/foliage-shading.ts'), three = await import('three');
  const before = three.ShaderChunk.alphatest_fragment;
  try {
    centreCoverage();
    assert.match(three.ShaderChunk.alphatest_fragment, /\( diffuseColor\.a - alphaTest \) \/ max\( fwidth\( diffuseColor\.a \), 1e-4 \) \+ \.5/);
    assert.ok(three.ShaderChunk.alphatest_fragment.includes('if ( diffuseColor.a < alphaTest ) discard;'), 'shadows keep the hard cut');
    assert.throws(centreCoverage, /not centred/);
  } finally { three.ShaderChunk.alphatest_fragment = before; }
  // A twig 1.2 pixels wide over a pixel grid at every offset: mean cover with the old edge and the new one against its true width.
  const alpha = x => Math.max(0, 1 - Math.abs(x) / 1.2), cut = .5;
  const cover = edge => { let sum = 0; for (let o = 0; o < 1; o += .01) for (let i = -4; i < 5; i++) { const a = alpha(i + o), w = Math.abs(alpha(i + o + .5) - alpha(i + o - .5)); sum += edge(a, Math.max(w, 1e-4)) * .01; } return sum; };
  const old = cover((a, w) => { const t = Math.min(1, Math.max(0, (a - cut) / w)); return t * t * (3 - 2 * t); }), now = cover((a, w) => Math.min(1, Math.max(0, (a - cut) / w + .5)));
  assert.ok(Math.abs(now - 1.2) < .12, `centred ${now}`); assert.ok(old < 1.05, `three's ${old}`);
});
