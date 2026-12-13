import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

globalThis.location={search:'?seed=7741'};
const { SKIFF,MOORINGS }=await import('../../../game/sim/world/field-sites.ts');
const { surveyHeightAt }=await import('../../../game/sim/world/world.ts');
const { strandGeometry }=await import('../../../game/render/world/strand.ts');

test('each piece on the wrack line touches the sand, clears the launch and can vanish below the sand at distance',()=>{
  const geometry=strandGeometry(SKIFF,MOORINGS,surveyHeightAt);
  const v=geometry.attributes.position,t=geometry.index.array;
  assert.ok(t.length/3<20000);
  const links=new Map();
  for(let i=0;i<t.length;i+=3)for(let k=0;k<3;k++){
    const a=t[i+k],b=t[i+(k+1)%3];
    if(!links.has(a))links.set(a,[]);
    links.get(a).push(b);
  }
  let count=0;
  while(links.size){
    const stack=[links.keys().next().value];
    let low=Infinity,high=-Infinity;
    while(stack.length){
      const i=stack.pop(),near=links.get(i);
      if(!near)continue;
      links.delete(i);stack.push(...near);
      const x=v.getX(i),z=v.getZ(i),h=v.getY(i)-surveyHeightAt(x,z);
      low=Math.min(low,h);high=Math.max(high,h);
      assert.ok(Math.abs(x-SKIFF.x)>.6);
      for(const post of MOORINGS)assert.ok(Math.hypot(x-post.x,z-post.z)>.4);
    }
    assert.ok(low<0,'floating wrack');
    assert.ok(high<.17,'detail remains after fade');
    count++;
  }
  assert.ok(count>100);
  geometry.dispose();
});
