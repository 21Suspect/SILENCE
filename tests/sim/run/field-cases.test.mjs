import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { salvage } = await import('../../../game/sim/run/salvage.ts');
const { caseSite, caseCrew, createFieldNotes, foundInCases, inClosedCase } = await import('../../../game/sim/run/field-cases.ts');
const { applyAction, initialState } = await import('../../../game/sim/objectives/objectives.ts');
const { routeClue, routeOf } = await import('../../../game/sim/objectives/guide.ts');

const ids = ['trailhead-board', 'watertower', 'ruin', 'pumphouse', 'logging-camp', 'well', 'graves', 'shrine'];
const places = ids.map((id,i)=>({id,asset:id,x:100+i,z:20*i,yaw:i*.33}));

test('eight cases, four finds, two parts in the early search area, and a different hunt across runs',()=>{
  const counts = new Set(), early = new Set(ids.slice(0,4));
  for (let seed=1;seed<=100;seed++) {
    const items = salvage(places,seed), cases=Object.values(items).map(i=>i.inCase);
    assert.deepEqual(items,salvage(places,seed));
    assert.equal(new Set(cases).size,4);
    assert.ok(early.has(items.cord.inCase) && early.has(items.patch.inCase));
    assert.ok(items.cord.bell);
    for(const i of Object.values(items)){
      const {x,z}=caseSite(places.find(p=>p.id===i.inCase));
      assert.deepEqual(i.at,{x,z});
      assert.ok(inClosedCase(i,[]));
    }
    counts.add([items.cord.inCase,items.patch.inCase].join('/'));
  }
  assert.ok(counts.size>=6);
});

test('the first search is shared, the map only remembers actual finds, and a clue names no site',()=>{
  const state=initialState(salvage(places,7741));
  const site=state.items.patch.inCase;
  const empty=ids.find(k=>!Object.values(state.items).some(i=>i.inCase===k));
  const search=(s,site,player='a')=>applyAction(s,{type:'search',site,player});
  const take=s=>applyAction(s,{type:'pickup',item:'patch',player:'b'});
  assert.deepEqual(foundInCases(state.items,state.searched),{});
  assert.equal(take(state).events[0].reason,'unavailable');
  const first=search(state,empty), clue=first.state.slips[empty];
  assert.ok(clue && !ids.some(id=>clue.text.includes(id)));
  assert.equal(first.events[0].note,clue.text);
  assert.equal(search(first.state,empty,'b').state,first.state);
  assert.equal(search(first.state,'unknown').events[0].reason,'unavailable');
  const opened=search(first.state,site,'b').state;
  assert.equal(opened.slips[empty],clue);
  assert.deepEqual(Object.keys(foundInCases(opened.items,opened.searched)),['patch']);
  const held=take(opened).state;
  assert.equal(held.carrying.b,'patch');
  assert.deepEqual(foundInCases(held.items,held.searched),{});
  const dropped=applyAction(held,{type:'drop',player:'b',at:{x:6,z:0,y:.25}}).state;
  assert.equal(dropped.items.patch.inCase,undefined);
  assert.deepEqual(foundInCases(dropped.items,dropped.searched),{});
  assert.deepEqual(dropped.searched,[empty,site]);
  assert.ok(!state.searched);
});

test('a pencil mark for loose equipment needs a sustained inspection and goes away when it is disturbed',()=>{
  const a=createFieldNotes(),b=createFieldNotes();
  const hidden={kind:'belt',part:'belt',status:'world',inCase:'well'};
  const fuse={kind:'fuse',part:'call-fuse-1',status:'world',poiId:'lookout'};
  const items={hidden,fuse,can:{kind:'jerry',part:'call-fuel',status:'world',at:{x:1,z:0}}};
  a.look('pickup:fuse',.2);
  a.look('door:cabin',.4);
  a.look('pickup:fuse',.19);
  assert.deepEqual(a.remembered(items),{},'a glance or two reveals nothing');
  a.look('pickup:fuse',.2);
  a.look('pickup:hidden',.4);
  assert.deepEqual(a.remembered(items),{fuse});
  assert.deepEqual(b.remembered(items),{},'crew members know their own finds');
  a.look('pickup:can',.4);
  assert.deepEqual(a.remembered(items,['well']),items);
  assert.deepEqual(b.remembered(items,['well']),{hidden},'opened lids are still shared');
  assert.deepEqual(a.remembered({...items,fuse:{...fuse,status:'held'},can:{...items.can,at:{x:2,y:0,z:0}}}),{});
  assert.deepEqual(a.remembered(items),{},'replenished supplies must be found again');
});

test('slips give different leads and stay on the relevant page only until the crew locates the part',()=>{
  let state=initialState(salvage(places,1842));
  const search=site=>{state=applyAction(state,{type:'search',site,player:'b'}).state;};
  for(const id of ids)if(!Object.values(state.items).some(i=>i.inCase===id))search(id);
  const slips=Object.values(state.slips);
  assert.equal(new Set(slips.map(s=>s.item)).size,4);
  assert.equal(routeClue(state,'helicopter'),undefined);
  for(const slip of slips.reverse()) {
    const piece=state.items[slip.item], route=routeOf(piece.kind);
    const crew=caseCrew(piece.inCase);
    assert.ok(slip.text.includes(crew));
    assert.ok(ids.filter(id=>caseCrew(id)===crew).length>=2,'a work order is a lead, not a single destination');
    assert.equal(routeClue(state,route),slip.text);
    search(piece.inCase);
    assert.notEqual(routeClue(state,route),slip.text);
  }
  assert.equal(routeClue(state,'boat'),undefined);
  assert.equal(routeClue(state,'mine'),undefined);
});
