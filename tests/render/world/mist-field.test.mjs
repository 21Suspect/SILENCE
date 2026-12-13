import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { mistField } = await import('../../../game/render/world/mist-field.ts');

test('mist follows the island grade in the same east and south order as canopy cover',()=>{
  const slopes={heights:Float32Array.from([-2, 0, 2, 0, 2, 4, 2, 4, 6]), n:3,step:2,x0:-2};
  assert.deepEqual([...mistField(Float32Array.from([0,.5,1,.25]),slopes,2,2)],[0,32,128,36,255,36,64,40]);
  assert.deepEqual([...mistField(Float32Array.of(1),undefined,1,1)],[255,32]);
});
