import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { isDownedPose, HIKER_JOINTS, ROTATION_SCALE } = await import('../../../game/sim/player/downed-pose.ts');

const spot={x:-.25,y:1.75,z:21};

test('a set-down needs only a world location with an optional heading',()=>{
  assert.equal(isDownedPose(spot),true);
  assert.equal(isDownedPose({...spot,yaw:3.74}),true);
  for(const unsafe of [null,undefined,{},[],{...spot,y:NaN},{...spot,x:'2'},{...spot,yaw:Infinity},
    {...spot,z:1e28},{...spot,y:1001},{...spot,x:-1501}])
    assert.equal(isDownedPose(unsafe),false);
});

test('recorded landings have exactly fourteen unit rotations in signed integer form',()=>{
  const joint=[0,0,Math.round(ROTATION_SCALE/Math.sqrt(2)),Math.round(-ROTATION_SCALE/Math.sqrt(2))];
  const joints=Array.from({length:HIKER_JOINTS},()=>joint).flat();
  assert.equal(joints.length,56);
  assert.ok(isDownedPose({...spot,joints}));
  for(const bad of [false,null,{},new Array(56),joints.slice(1),[...joints,0],Array(56).fill(0),
    [NaN,...joints.slice(1)],[.01,...joints.slice(1)],[ROTATION_SCALE+1,...joints.slice(1)]])
    assert.equal(isDownedPose({...spot,joints:bad}),false);
});
