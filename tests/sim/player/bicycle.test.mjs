import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createBicycle, BICYCLE, cabinBikeBay } = await import('../../../game/sim/player/bicycle.ts');
const { STAMINA } = await import('../../../game/sim/player/stamina.ts');
const { NOISE, hears } = await import('../../../game/sim/noise/noise-scale.ts');

const HOME = { x: 10, z: 20 };
const GO = { throttle: 1, brake: 0, steer: 0 };
const IDLE = { throttle: 0, brake: 0, steer: 0 };
const ridden = () => { const b = createBicycle(HOME); assert.ok(b.mount(HOME, 'dirt', 0)); return b; };
const run = (b, seconds, input, surface, dt = 1 / 60) => {
  let r; const noises = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) { r = b.update(dt, input, surface); if (r.noise) noises.push(r.noise); }
  return { r, noises };
};

test('four assigned cabin spaces leave a clear path to the steps and notice board',()=>{
  const bays=[0,1,2,3].map(cabinBikeBay);
  for(const [x,z] of bays){
    // Outer bounds of each model on its kickstand, including both mudguards.
    const halfWidth=.37,halfLength=.96;
    assert.ok(x+halfWidth<-.7-.65,'clear of the step centreline');
    assert.ok(x-halfWidth>-5.7+.58,'clear of the board centreline');
    assert.ok(z-halfLength>5.42+.45,'no mudguard touches the stairs');
    assert.ok(z-halfLength>4.7+1.1,'walk between the board and row');
    for (const [other] of bays) if (other!==x) assert.ok(Math.abs(other-x)>2*halfWidth);
    assert.ok(halfLength+.5<BICYCLE.reach,'can interact from in front');
  }
  assert.equal(new Set(bays.map(b=>b[0])).size,4);
});

test('top speeds: faster than a sprint everywhere it can be ridden, fastest on the road, and never as fast as the Listener', () => {
  const { roadSpeed: ROAD, pathSpeed: PATH, roughSpeed: ROUGH } = BICYCLE;
  assert.ok(ROAD > PATH && PATH > ROUGH && ROUGH > STAMINA.sprintSpeed, `${ROAD} ${PATH} ${ROUGH} against a sprint of ${STAMINA.sprintSpeed}`);
  assert.ok(ROAD < 2 * STAMINA.sprintSpeed, 'its charge still outruns a bicycle');
  for (const [surface, v] of [['road', ROAD], ['path', PATH], ['forest', ROUGH], ['dirt', ROUGH], ['beach', ROUGH]]) {
    const { r } = run(ridden(), 8, GO, surface);
    assert.ok(Math.abs(r.speed - v) < 1e-9, `${surface}: ${r.speed}`);
  }
});

test('a heavy part strapped on: x0.8, and one rack only', () => {
  const b = ridden();
  assert.equal(b.strap('motor'), true); assert.equal(b.strap('battery'), false);
  assert.ok(Math.abs(run(b, 8, GO, 'road').r.speed - BICYCLE.roadSpeed * .8) < 1e-9);
  assert.ok(Math.abs(run(b, 8, GO, 'forest').r.speed - BICYCLE.roughSpeed * .8) < 1e-9);
  assert.equal(b.unstrap(), 'motor'); assert.equal(b.unstrap(), null);
  assert.ok(Math.abs(run(b, 8, GO, 'road').r.speed - BICYCLE.roadSpeed) < 1e-9);
});

test('speed eases: not instant up, braking is quicker than coasting, and leaving the road sheds the extra', () => {
  const b = ridden();
  const first = run(b, 1 / 60, GO, 'road').r.speed; assert.ok(first > 0 && first < .1);
  run(b, 8, GO, 'road');
  const coast = ridden(); run(coast, 8, GO, 'road');
  const c = run(coast, 1, IDLE, 'road').r.speed, k = run(b, 1, { ...IDLE, brake: 1 }, 'road').r.speed;
  assert.ok(c > 3 && k === 0, `coasted to ${c}, braked to ${k}`);
  const fast = ridden(); run(fast, 8, GO, 'road');
  const off = run(fast, 1 / 60, GO, 'forest').r.speed; assert.ok(off > 5, 'not snapped');
  assert.ok(Math.abs(run(fast, 2, GO, 'forest').r.speed - BICYCLE.roughSpeed) < 1e-9);
});

test('steering turns slowly at speed and not at all standing still', () => {
  const still = ridden(); assert.equal(run(still, 2, { ...IDLE, steer: 1 }, 'road').r.heading, 0);
  const slow = ridden(); run(slow, .6, GO, 'road'); const h0 = slow.update(1e-6, GO, 'road').heading;
  const hSlow = run(slow, 1, { ...GO, steer: 1 }, 'road').r.heading - h0;
  const fast = ridden(); run(fast, 8, GO, 'road'); const f0 = fast.update(1e-6, GO, 'road').heading;
  const hFast = run(fast, 1, { ...GO, steer: 1 }, 'road').r.heading - f0;
  assert.ok(hSlow > hFast && hFast > .4 && hFast < .8, `slow ${hSlow}, fast ${hFast}`);
  const left = run(ridden(), 4, { throttle: 1, brake: 0, steer: -1 }, 'road').r.heading; assert.ok(left < 0);
});

test('no sprint, crouch or jump while riding; free on foot', () => {
  const b = createBicycle(HOME);
  for (const a of ['sprint', 'crouch', 'jump']) assert.equal(b.allows(a), true);
  b.mount(HOME, 'road', 0);
  for (const a of ['sprint', 'crouch', 'jump']) assert.equal(b.allows(a), false);
});

test('rolling noise: 7 m on tracks, 45 m off them at a ride\'s pace, once a second, none standing', () => {
  const { noises } = run(ridden(), 10, GO, 'path');
  assert.ok(noises.length >= 8 && noises.length <= 10, `${noises.length} pulses`);
  assert.equal(noises.at(-1), NOISE.bicyclePath, 'at speed it is the full figure');
  assert.ok(noises.every(x => x <= NOISE.bicyclePath && x >= NOISE.bicyclePath * BICYCLE.noiseFloor), 'and never louder than it');
  assert.ok(hears(NOISE.bicyclePath, 6) && !hears(NOISE.bicyclePath, 8));
  const rough = run(ridden(), 10, GO, 'forest');
  assert.ok(rough.noises.length >= 8 && rough.noises.at(-1) === NOISE.bicycleRough && rough.noises.every(x => x <= NOISE.bicycleRough));
  assert.ok(rough.noises[0] > noises[0] * 5);
  const standing = run(ridden(), 5, IDLE, 'road'); assert.equal(standing.noises.length, 0); assert.equal(standing.r.loudness, 0);
});

test('the rolling noise follows the speed: full from a sprint\'s pace, a quarter of it at a crawl, in a straight line between', () => {
  const full = { path: NOISE.bicyclePath, forest: NOISE.bicycleRough };
  for (const surface of ['path', 'forest']) {
    const b = ridden(); let last = 0, seen = 0, crawl = 0;
    for (let t = 0; t < 6; t += 1 / 60) {
      const r = b.update(1 / 60, GO, surface);
      if (r.speed < BICYCLE.movingSpeed) { assert.equal(r.loudness, 0, 'standing, or too slow to roll, is silent'); continue; }
      const want = full[surface] * Math.min(1, Math.max(BICYCLE.noiseFloor, r.speed / BICYCLE.noiseSpeed));
      assert.ok(Math.abs(r.loudness - want) < 1e-12, `${surface} at ${r.speed}: ${r.loudness} vs ${want}`);
      assert.ok(r.loudness >= last - 1e-12, 'speeding up never makes it quieter');
      last = r.loudness; seen++; if (!crawl) crawl = r.loudness / full[surface];
    }
    assert.ok(seen > 60 && Math.abs(last - full[surface]) < 1e-12, `${surface}: reaches the full figure`);
    assert.ok(crawl >= BICYCLE.noiseFloor && crawl < .35, `${surface}: starts at ${crawl}`);
  }
  assert.ok(BICYCLE.noiseSpeed <= BICYCLE.roughSpeed && BICYCLE.noiseSpeed <= BICYCLE.pathSpeed, 'every ground reaches its full figure at its own top speed');
  // A heavy rack scales the same way: the rattle is part of the figure, not on top of it.
  const loaded = ridden(); loaded.strap('motor'); const r = run(loaded, 1, GO, 'road').r;
  assert.ok(Math.abs(r.loudness - NOISE.loadedBicyclePath * Math.min(1, Math.max(BICYCLE.noiseFloor, r.speed / BICYCLE.noiseSpeed))) < 1e-12);
});

test('loaded: 25 m on tracks at a ride\'s pace; off them the wheels\' 45 m, a little less for the slower loaded top speed', () => {
  const b = ridden(); b.strap('motor');
  const road = run(b, 10, GO, 'road').noises;
  assert.ok(road.at(-1) === NOISE.loadedBicyclePath && road.every(x => x <= NOISE.loadedBicyclePath));
  const forest = run(b, 10, GO, 'forest').noises;
  const slowest = Math.min(1, BICYCLE.roughSpeed * BICYCLE.loadedFactor / BICYCLE.noiseSpeed);
  assert.ok(Math.abs(forest.at(-1) - NOISE.bicycleRough * slowest) < 1e-12 && forest.every(x => x <= NOISE.bicycleRough), `${forest}`);
  assert.ok(NOISE.loadedBicyclePath > NOISE.bicyclePath * 3);
});

test('direct mounting and pre-strapping a can give the same speed, rattle and return to hand', () => {
  for (const prestrap of [true,false]) {
    const b=createBicycle(HOME);
    if(prestrap)assert.equal(b.strap('jerry','call-fuel'),true);
    assert.ok(b.mount(HOME,'road',0));
    assert.equal(b.syncRack(HOME,'call-fuel','jerry'),prestrap?undefined:'rack');
    assert.equal(b.loadId,'call-fuel');
    const {r,noises}=run(b,8,GO,'road');
    assert.ok(Math.abs(r.speed-BICYCLE.roadSpeed*BICYCLE.loadedFactor)<.01);
    assert.ok(noises.length>0&&noises.at(-1)===NOISE.loadedBicyclePath&&noises.every(n=>n<=NOISE.loadedBicyclePath));
    assert.ok(b.dismount());
    assert.equal(b.loadId,undefined);assert.equal(b.loadKind,null);
    assert.equal(b.syncRack(HOME,'call-fuel','jerry'),undefined,'stepping off keeps the can in hand');
    assert.equal(b.loadKind,null);
  }
});

test('walking away, water and dawn free the rack without creating another can',()=>{
  const b=createBicycle(HOME);
  b.strap('jerry','call-fuel');
  assert.equal(b.syncRack({...HOME,x:HOME.x+BICYCLE.reach},'call-fuel','jerry'),undefined);
  assert.equal(b.syncRack({...HOME,x:HOME.x+BICYCLE.reach+.01},'call-fuel','jerry'),'hand');
  assert.equal(b.loadKind,null);assert.equal(b.loadId,undefined);
  assert.ok(b.mount(HOME,'road',0));
  b.syncRack(HOME,'call-fuel','jerry');b.update(1/60,GO,'water');
  assert.equal(b.mounted,false);assert.equal(b.loadKind,null);assert.equal(b.loadId,undefined);
  b.strap('jerry','call-fuel');b.home();
  assert.equal(b.loadKind,null);assert.equal(b.loadId,undefined);
});

test('a guest reconnecting on the same bicycle does not keep a load returned to the chest',()=>{
  const b=ridden();
  b.syncRack(HOME,'call-fuel','jerry');
  assert.equal(b.syncRack(HOME,undefined,undefined),undefined);
  assert.equal(b.loadId,undefined);assert.equal(b.loadKind,null);
  assert.equal(b.syncRack(HOME,'cord',undefined),undefined);
  assert.equal(b.loadId,undefined);
  assert.equal(b.syncRack(HOME,'pad-fuel','jerry'),'rack');
  assert.equal(b.loadId,'pad-fuel');
  assert.equal(b.syncRack(HOME,'call-fuel','jerry'),'rack');
  assert.equal(b.loadId,'call-fuel');
});

test('the pulse rate is the same at 30, 60 and 144 steps a second', () => {
  for (const hz of [30, 60, 144]) {
    const { noises } = run(ridden(), 20, GO, 'road', 1 / hz);
    assert.ok(noises.length >= 18 && noises.length <= 20, `${hz} Hz: ${noises.length}`);
  }
});

test('speed and turn at 30 and 144 steps a second agree', () => {
  const at = hz => { const b = ridden(); run(b, 3, GO, 'road', 1 / hz); return run(b, 2, { ...GO, steer: .5 }, 'road', 1 / hz).r; };
  const a = at(30), c = at(144);
  assert.ok(Math.abs(a.speed - c.speed) < .01 && Math.abs(a.heading - c.heading) < .03, `${a.heading} vs ${c.heading}`);
});

test('the bell: 70 m, one ring per press, 1.5 s apart, on foot or riding', () => {
  const b = ridden();
  assert.equal(b.ring(), NOISE.bell); assert.equal(b.ring(), 0);
  run(b, 1.4, IDLE, 'road'); assert.equal(b.ring(), 0);
  run(b, .2, IDLE, 'road'); assert.equal(b.ring(), NOISE.bell);
  b.dismount(); run(b, 1.6, IDLE, 'road'); assert.equal(b.ring(), NOISE.bell);
});

test('water: cannot mount, and riding into it forces a dismount', () => {
  const b = createBicycle(HOME);
  assert.equal(b.mount(HOME, 'water', 0), false);
  assert.equal(b.mount(HOME, 'road', 0), true);
  run(b, 3, GO, 'road');
  const r = b.update(1 / 60, GO, 'water');
  assert.equal(r.mounted, false); assert.equal(r.speed, 0); assert.deepEqual(r.events, ['dismounted-water']);
  assert.equal(b.mounted, false);
  assert.equal(run(b, 2, GO, 'road').r.speed, 0, 'a parked bicycle does not ride off');
});

test('mount rules: within reach, not on a ladder, not twice', () => {
  const b = createBicycle(HOME);
  assert.equal(b.canMount({ x: 10, z: 21.9 }, 'dirt'), true);
  assert.equal(b.canMount({ x: 10, z: 22.5 }, 'dirt'), false);
  assert.equal(b.canMount(HOME, 'dirt', true), false);
  assert.equal(b.canDismount(), false);
  assert.equal(b.mount(HOME, 'dirt', 1.2), true);
  assert.equal(b.canMount(HOME, 'dirt'), false); assert.equal(b.canDismount(), true);
  assert.equal(b.dismount(), true); assert.equal(b.dismount(), false);
});

test('waking by the bed puts the bicycle back at the cabin, unmounted and unloaded', () => {
  const b = ridden(); b.strap('fuel'); run(b, 5, GO, 'road'); b.place(300, -50);
  assert.deepEqual({ ...b.home() }, HOME);
  assert.deepEqual({ ...b.position }, HOME); assert.equal(b.mounted, false); assert.equal(b.loadKind, null);
  b.setHome(1, 2); b.home(); assert.deepEqual({ ...b.position }, { x: 1, z: 2 });
});

test('a zero step changes nothing', () => {
  const b = ridden(); run(b, 2, GO, 'road'); const s = b.update(1e-6, GO, 'road').speed;
  assert.equal(b.update(0, GO, 'road').speed, s);
});

test('limitSpeed: a blocked bicycle cannot keep its speed, and an open one is not slowed', () => {
  const b = ridden();
  run(b, 4, GO, 'road');
  assert.ok(Math.abs(b.speed - BICYCLE.roadSpeed) < 1e-9);
  b.limitSpeed(9); assert.ok(Math.abs(b.speed - BICYCLE.roadSpeed) < 1e-9);
  b.limitSpeed(1.5); assert.equal(b.speed, 1.5);
  b.limitSpeed(-3); assert.equal(b.speed, 0);
  assert.equal(b.heading, 0);
});

const BACK = { throttle: 0, brake: 1, steer: 0 };

test('backing up: the brake held at a standstill rolls the bicycle back slowly, after a beat, never faster than a walk', () => {
  const b = ridden();
  assert.equal(b.reversing, false);
  // The beat: a brake tapped for less than reverseDelay does not move the bicycle.
  let r = run(b, BICYCLE.reverseDelay * .5, BACK, 'road').r;
  assert.equal(r.reversing, false); assert.equal(r.speed, 0);
  r = run(b, 3, BACK, 'road').r;
  assert.equal(r.reversing, true); assert.equal(b.reversing, true);
  assert.ok(Math.abs(r.speed - BICYCLE.reverseSpeed) < 1e-9, `${r.speed}`);
  assert.ok(BICYCLE.reverseSpeed < STAMINA.walkSpeed && BICYCLE.reverseSpeed < BICYCLE.roughSpeed / 3, 'slower than walking');
});

test('backing up: braking out of a ride stops it first and does not creep backward at the end of the stop', () => {
  const b = ridden(); run(b, 8, GO, 'road');
  // From 8.4 m/s the brake takes about a second; tapping it for that long ends at a standstill, still facing forward.
  const r = run(b, 1.05, { ...IDLE, brake: 1 }, 'road').r;
  assert.equal(r.speed, 0); assert.equal(r.reversing, false);
  // Letting go straight away leaves it standing.
  assert.equal(run(b, 2, IDLE, 'road').r.speed, 0); assert.equal(b.reversing, false);
  // Keep holding it and it backs up.
  assert.equal(run(b, 2, BACK, 'road').r.reversing, true);
});

test('backing up: letting go stops it, pedalling stops it and rides on, and the bicycle is a forward bicycle again', () => {
  const b = ridden(); run(b, 2, BACK, 'road');
  assert.equal(b.reversing, true);
  const stop = run(b, 1, IDLE, 'road').r;
  assert.equal(stop.speed, 0); assert.equal(stop.reversing, false);
  run(b, 2, BACK, 'road'); assert.equal(b.reversing, true);
  const r = run(b, 4, GO, 'road').r;
  assert.equal(r.reversing, false); assert.ok(Math.abs(r.speed - BICYCLE.roadSpeed) < 1e-9, `${r.speed}`);
});

test('backing up: a loaded rack backs up slower, and the noise is the forward noise at that speed', () => {
  const light = ridden(); const plain = run(light, 3, BACK, 'path').r.speed;
  const heavy = ridden(); heavy.strap('motor');
  const loaded = run(heavy, 3, BACK, 'path').r.speed;
  assert.ok(Math.abs(loaded - plain * BICYCLE.loadedFactor) < 1e-9, `${loaded} vs ${plain}`);
  const share = Math.min(1, Math.max(BICYCLE.noiseFloor, BICYCLE.reverseSpeed / BICYCLE.noiseSpeed));
  const { noises } = run(ridden(), 6, BACK, 'path');
  assert.ok(noises.length >= 3 && noises.every(x => Math.abs(x - NOISE.bicyclePath * share) < 1e-12), `${noises}`);
  const rough = run(ridden(), 6, BACK, 'forest').noises;
  assert.ok(rough.length >= 3 && rough.every(x => Math.abs(x - NOISE.bicycleRough * share) < 1e-12));
  assert.ok(rough[0] < NOISE.bicycleRough / 3, 'backing out of the trees is nowhere near a full-speed ride');
});

test('backing up steers like a car in reverse: the nose swings away from the bars, and not while the bicycle stands', () => {
  const still = ridden(); assert.equal(run(still, .1, { ...BACK, steer: 1 }, 'road').r.heading, 0, 'no turn before it rolls');
  const left = ridden(); run(left, 1.5, BACK, 'road');
  const h0 = left.heading;
  const turned = run(left, 1, { ...BACK, steer: 1 }, 'road').r.heading - h0;
  assert.ok(turned < -.2, `bars left while backing should swing the nose right: ${turned}`);
  const fwd = ridden(); run(fwd, 1, GO, 'road');
  assert.ok(run(fwd, 1, { ...GO, steer: 1 }, 'road').r.heading > 0, 'forward is unchanged');
  const arcade = createBicycle(HOME, { ...BICYCLE, reverseSteer: 1 }); arcade.mount(HOME, 'dirt', 0); run(arcade, 1.5, BACK, 'road');
  const a0 = arcade.heading; assert.ok(run(arcade, 1, { ...BACK, steer: 1 }, 'road').r.heading - a0 > .2, 'reverseSteer: 1 turns as forward');
});

test('backing up: a blocked bicycle stays stopped, dismounting or the water end it, and waking resets it', () => {
  const b = ridden(); run(b, 2, BACK, 'road');
  b.limitSpeed(0); assert.equal(b.speed, 0);
  assert.equal(b.reversing, true, 'still held against the obstacle');
  assert.ok(b.dismount()); assert.equal(b.reversing, false); assert.equal(b.speed, 0);
  assert.ok(b.mount(HOME, 'dirt', 0)); assert.equal(b.reversing, false);
  run(b, 2, BACK, 'road'); const r = b.update(1 / 60, BACK, 'water');
  assert.equal(r.mounted, false); assert.equal(b.reversing, false);
  b.mount(HOME, 'dirt', 0); run(b, 2, BACK, 'road'); b.home(); assert.equal(b.reversing, false); assert.equal(b.speed, 0);
});

test('backing up at 30 and 144 steps a second agrees', () => {
  const at = hz => { const b = ridden(); run(b, 2, BACK, 'road', 1 / hz); return run(b, 1, { ...BACK, steer: .5 }, 'road', 1 / hz).r; };
  const a = at(30), c = at(144);
  assert.ok(Math.abs(a.speed - c.speed) < .01 && Math.abs(a.heading - c.heading) < .03, `${a.heading} vs ${c.heading}`);
  assert.equal(a.reversing, true); assert.equal(c.reversing, true);
});
