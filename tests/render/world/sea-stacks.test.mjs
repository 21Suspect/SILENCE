import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const { seaStackGeometry }=await import('../../../game/render/world/sea-stacks.ts');
const { coastDistance,SEA_LEVEL }=await import('../../../game/sim/world/coastal-geography.ts');

test('the offshore beds form solid closed meshes seated on the shelf, clear of the playable beach',()=>{
  const g=seaStackGeometry(),v=g.attributes.position,t=g.index.array;
  assert.ok(t.length/3<11000);
  const links=new Map(),edges=new Set();
  for(let i=0;i<t.length;i+=3)for(let k=0;k<3;k++){
    const a=t[i+k],b=t[i+(k+1)%3];
    assert.notEqual(a,b);
    if(!links.has(a))links.set(a,[]);
    links.get(a).push(b);
    const edge=a*v.count+b,reverse=b*v.count+a;
    assert.ok(!edges.has(edge),'overlapping directed edges');
    if(!edges.delete(reverse))edges.add(edge);
  }
  assert.equal(edges.size,0,'every edge meets another face');
  let components=0;
  while(links.size){
    const stack=[links.keys().next().value];
    let base=Infinity,top=-Infinity;
    while(stack.length){
      const i=stack.pop(),near=links.get(i);
      if(!near)continue;
      links.delete(i);stack.push(...near);
      base=Math.min(base,v.getY(i));top=Math.max(top,v.getY(i));
      assert.ok(coastDistance(v.getX(i),v.getZ(i))< -65);
      const n=g.attributes.normal;
      assert.ok(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))>.99);
    }
    assert.ok(base<SEA_LEVEL-46.12&&top>SEA_LEVEL);
    components++;
  }
  assert.equal(components,30);
  g.dispose();
});
