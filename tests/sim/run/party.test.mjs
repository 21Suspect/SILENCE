import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { reconcileParty, guestAction, readPose, aimsAtOwnBike, blocksDismount } = await import('../../../game/sim/run/party.ts');
const { applyAction, initialState } = await import('../../../game/sim/objectives/objectives.ts');

const p = { x: 1, y: 1, z: 1, yaw: .1, pitch: 0 };
const near = () => p;
const a = 'p1234567890123456', b = 'p2234567890123456';

test('holding an unlit torch does not send an active beam',()=>{
  const pose=readPose({...p,torchOwned:true,torch:false});
  assert.equal(pose.torchOwned,true);assert.equal(pose.torch,false);
  assert.equal(readPose({...p,torchOwned:'false'}).torchOwned,undefined);
  assert.equal(readPose({...p,torch:true}).torch,true,'legacy lit poses still work');
});

test('a parked bike stays put and can neither lure a mount nor block an unrelated floor',()=>{
  const parked={x:1,y:0,z:0,yaw:0,slope:0,loaded:true};
  const guest=readPose({...p,x:50,z:-8,parked});
  assert.deepEqual(guest.parked,parked);
  assert.equal(readPose({...p,bike:true,parked}).parked,undefined);
  assert.equal(readPose({...p,parked:{...parked,x:NaN}}).parked,undefined);
  assert.equal(blocksDismount(guest,1,0,-.8),true);
  assert.equal(blocksDismount(guest,0,0,-.8),false);
  assert.equal(blocksDismount(guest,1,3,-.8),false);
  const eye={x:.5,y:1.65,z:1.65},target={x:0,y:.95,z:0};
  const look=x=>{const d=Math.hypot(x,.7,1.65);return{x:x/d,y:-.7/d,z:-1.65/d};};
  assert.equal(aimsAtOwnBike(eye,look(.5),target,[guest]),false);
  assert.equal(aimsAtOwnBike(eye,look(-.5),target,[guest]),true);
});

test('host stamps player, time and generator roll and checks reach', () => {
  const request = action => guestAction({ player: 'local', ...action }, a, p, near, () => .94);
  assert.equal(request({ type: 'time', hours: 97 }), undefined);
  assert.deepEqual(request({ type: 'transmit', hours: 120 }), { type: 'transmit', player: a });
  assert.equal(request({ type: 'pull-start', roll: 0 }).roll, .94);
  assert.equal(request({ type: 'pickup', item: 'backpack-cabin' }), undefined);
  assert.deepEqual(request({ type: 'search', site: 'well' }), { type: 'search', player: a, site: 'well' });
  assert.equal(request({ type: 'search', site: 'imaginary' }), undefined);
  assert.equal(guestAction({ type: 'search', site: 'well' }, a, p, () => ({ x: 1, z: 18 })), undefined);
  const quiet = { type: 'pickup', item: 'cord', quiet: true };
  assert.equal(request(quiet).quiet, undefined);
  assert.equal(guestAction(quiet, a, { ...p, breath: true }, near).quiet, true);
  assert.equal(request({ type: 'drop', at: { x: 50, z: 50 } }), undefined);
  assert.equal(request({ type: 'drop', at: { x: 1, z: 1, y: -500 } }), undefined);
  assert.equal(request({ type: 'drop', at: { x: 1, z: 1, y: '1' } }), undefined);
  assert.equal(request({ type: 'fit', part: 'unknown' }), undefined);
  assert.equal(request({ type: 'insert-fuse', slot: 3 }), undefined);
  assert.equal(request({ type: 'move', from: 'hand' }), undefined);
  assert.equal(request({ type: 'deposit', bank:'unknown' }), undefined);
  assert.equal(guestAction({ type: 'pickup', item:'wheel' }, a, p, () => ({ ...p, y: 8 })), undefined);
  assert.equal(guestAction({ type: 'leave-mine' }, a, p, () => ({ x: 100, z: 10 })), undefined);
  assert.equal(guestAction({ type: 'board' }, a, p, () => undefined), undefined);
  assert.equal(readPose({ ...p, yaw: Infinity }), undefined);
  assert.equal(readPose({ ...p, z: NaN }), undefined);
  const riding = { heading: 1.4, slope: -.18, lean: .4, wheel: 20 * Math.PI, crank: 190 };
  assert.equal(readPose({ ...p, bike: true, riding: { ...riding, lean: Infinity } }), undefined);
  assert.equal(readPose({ ...p, bike: true, riding: { ...riding, steer: 3 } }), undefined);
  assert.equal(readPose({ ...p, bike: true, riding: { ...riding, steer: -.38 } }).riding.steer, -.38);
  assert.equal(readPose({ ...p, bike: true, riding }).riding.wheel, 0);
  assert.equal(readPose({ ...p, bike: false, riding }).riding, undefined);
  assert.deepEqual(readPose({ ...p, torch: true, extra: true }), { ...p, torch: true, bike: false, crouch: false, breath: false });
});

test('one shared pickup, independent packs, and no lost items when a player leaves', () => {
  let s = reconcileParty(initialState(), ['local', a, b]);
  const pickup = (player, item) => applyAction(s, guestAction({ type: 'pickup', item }, player, p, near));
  s = pickup(a, 'fuse-mine').state;
  assert.equal(pickup(b, 'fuse-mine').events[0].reason, 'unavailable');
  s = pickup(a, 'fuse-lookout').state;
  s = pickup(b, 'fuse-logstack').state;
  const after = reconcileParty(s, ['local', b]);
  assert.equal(s.items['fuse-mine'].holder, a);
  assert.equal(after.packs[a], undefined);
  assert.equal(after.carrying[a], undefined);
  assert.equal(after.carrying[b], 'fuse-logstack');
  for (const id of ['fuse-mine', 'fuse-lookout']) {
    assert.equal(after.items[id].bank, 'chest');
    assert.equal(after.items[id].holder, undefined);
  }
  assert.equal(applyAction(after, { type: 'withdraw', item: 'fuse-mine', bank: 'chest', player: 'local' }).state.carrying.local, 'fuse-mine');
});

test('a hiker who held gear before getting a pack can still leave without losing it',()=>{
  const {state}=applyAction(initialState(),{type:'pickup',player:a,item:'fuse-mine'});
  assert.equal(state.packs[a],undefined);
  const after=reconcileParty(state,['local']);
  assert.equal(after.items['fuse-mine'].bank,'chest');
  assert.equal(after.carrying[a],undefined);
});
