import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { impactMaterial,landingMaterial }=await import('../../game/audio/impact-surface.ts');
const { surfaceAt }=await import('../../game/sim/world/surface.ts');

test('choose the layer hit, ignoring overhead objects, the Listener and holes in a scanned rock',()=>{
  const slab=(tag,maxY,surfaceHeight)=>({kind:'box',tag,maxY,minY:maxY-.2,x:0,z:0,yaw:0,halfX:2,halfZ:2,surfaceHeight});
  const world={nearby:()=>[slab('creature leg',.23),slab('bridge timber',4),slab('river stone',1,(_x,z)=>z<0?.21:undefined)]};
  assert.equal(landingMaterial(world,false,{x:0,y:4,z:0}),'wood');
  assert.equal(landingMaterial(world,false,{x:0,y:.23,z:-1}),'rock');
  assert.equal(landingMaterial(world,false,{x:0,y:.23,z:1}),surfaceAt(0,1));
  assert.equal(landingMaterial(world,true,{x:0,y:.23,z:1}),'wood');
  assert.equal(landingMaterial(world,false,{x:0,y:.23,z:-5}),surfaceAt(0,-5));
  assert.equal(impactMaterial('stump'),'tree');
  assert.equal(impactMaterial('fallen log'),'tree');
  assert.equal(impactMaterial('stone floor'),'rock');
  assert.equal(impactMaterial('sheet metal'),'metal');
});
