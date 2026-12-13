import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const { beachShadowBias }=await import('../../../game/render/world/coastal-material.ts');
const { FAR_SHADOW }=await import('../../../game/render/world/far-shadow.ts');
const { solarDirection }=await import('../../../game/render/world/sky.ts');

test('low sun keeps both shadow rows on a flat beach clear of self-shadow',()=>{
  const sun=solarDirection(6.93664);
  const texel=FAR_SHADOW.span/FAR_SHADOW.size;
  const up=sun.clone().cross(sun.clone().set(0,1,0).cross(sun).normalize()).normalize();
  const bias=beachShadowBias(sun.y);
  for(let i=0;i<64;i++){
    // The lower row samples a point nearer the sun along the sand plane.
    const delta=up.clone().multiplyScalar(-texel*(i+.5)/64);
    delta.addScaledVector(sun,-delta.y/sun.y);
    assert.ok(delta.dot(sun)<bias);
  }
  assert.ok(bias>1.2&&bias<3);
  assert.ok(beachShadowBias(solarDirection(12.5).y)<.8,'retains the standard midday bias');
  assert.ok(beachShadowBias(0)<5,'caps the grazing-angle correction');
});
