import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {withDistantTrunks}=await import('../../../game/sim/creature/distant-trunks.ts');
const {sightlineClear}=await import('../../../game/sim/creature/creature-sighting.ts');

test('only a party hunting beyond the streamed bark needs to look up distant trees',()=>{
  let online=false,reads=0;
  const local=[],nearby=withDistantTrunks({nearby:()=>local},{
    origin:{x:0,z:0},trees:()=>{reads++;},radius:()=>.45,
  },()=>online).nearby;
  assert.equal(nearby(400,200,30),local);
  online=true;
  assert.equal(nearby(35,0,22),local);
  assert.equal(reads,0);
  assert.equal(nearby(400,200,30),local,'usable while the worker is still baking');
  assert.equal(reads,1);
});

test('a remote trunk blocks a guest beam, keeps the streamed radius and has a stable collision identity',()=>{
  let trees=new Float32Array([-192.1,7,65,0,1.25,1.5,2,.75, -191,5,90,0,1,1,1,1]),calls=0;
  const {nearby}=withDistantTrunks({nearby:()=>[]},{
    origin:{x:0,z:0},trees:()=>trees,radius:(...a)=>{calls++;assert.deepEqual(a,[2,1.25,1.5,.75]);return .54;},
  },()=>true);
  const local=nearby(-191,64,5);
  assert.equal(local.length,1);
  assert.equal(local[0].radius,.54);
  assert.equal(local[0],nearby(-195,65,5)[0]);
  assert.equal(calls,1);
  const from={x:-199,y:8,z:65},to={x:-186,y:8,z:65};
  assert.equal(sightlineClear(from,to,()=>7,local),false);
  trees=new Float32Array();
  assert.equal(sightlineClear(from,to,()=>7,nearby(-191,64,5)),true);
});

test('resident bark and props survive the stream boundary without duplicate trunks or editing the returned colliders',()=>{
  const bark={kind:'capsule',tag:'tree',ax:90.41,az:2.22,bx:90.41,bz:2.22,radius:.4,minY:1,maxY:32,crownBase:18};
  const local=[bark,{kind:'box',tag:'wall'}], origin={x:0,z:0};
  const trees=new Float32Array([90.41,1,2.22,0,1,1,1,1,95.3,1,4,0,1,1,2,1]);
  const {nearby}=withDistantTrunks({nearby:()=>local},{origin,trees:()=>trees,radius:()=>.45},()=>true);
  const a=nearby(92,2,9);
  assert.equal(a.length,3);
  assert.equal(a[0],bark);
  assert.equal(local.length,2);
  origin.x=80;
  assert.equal(nearby(92,2,9),local);
});
