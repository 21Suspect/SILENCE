import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const { LOCOMOTION, createLocomotion, directionFactor, sprintsToward, slopeFactor, slopeAlong, targetSpeed, lowestCeiling, roomToStand } =
  await import('../../../game/sim/player/locomotion.ts');
const { createStamina, STAMINA } = await import('../../../game/sim/player/stamina.ts');
const { createCollisionWorld } = await import('../../../game/sim/world/collision.ts');

const DT = 1 / 60, E = Math.E;
const near = (actual, expected, within, what) => assert.ok(Math.abs(actual - expected) <= within, `${what ?? ''} expected ${expected} within ${within}, got ${actual}`);
/** Ease `v` toward (x, z) for `seconds`, in small steps. */
const ease = (legs, v, x, z, seconds, airborne = false, dt = .01) => { for (let i = 0; i < Math.round(seconds / dt); i++) legs.steer(v, x, z, dt, airborne); return v; };
const length = v => Math.hypot(v.x, v.z);
const world = (...solids) => { const w = createCollisionWorld(); w.replace('test', solids); return w; };
const box = (minY, maxY, extra = {}) => ({ kind: 'box', x: 0, z: 0, halfX: 2, halfZ: 2, yaw: 0, minY, maxY, ...extra });

test('the base speeds and the tuning are what the design asks for', () => {
  assert.equal(targetSpeed({ blend: 0, inputX: 0, inputZ: 1, cover: 1 }), 1.8);
  assert.equal(targetSpeed({ blend: 1, inputX: 0, inputZ: 1, cover: 1 }), 5.6);
  assert.equal(targetSpeed({ blend: 0, inputX: 0, inputZ: 1, cover: 1, crouching: true }), .95);
  assert.equal(targetSpeed({ blend: 0, inputX: 0, inputZ: 1, cover: 1, carrying: true }), 1.65);
  near(targetSpeed({ blend: 0, inputX: 0, inputZ: 1, cover: .1 }), 1.8 * .88, 1e-12, 'off the trail');
  near(targetSpeed({ blend: 1, inputX: 0, inputZ: -1, cover: .1, wade: .5, slope: .7, recovery: .6 }), 5.6 * .5 * .88 * .75 * .7 * .6, 1e-9, 'every share multiplies');
  const { walkStart, sprintStart, walkStop, sprintStop, sprintTurn, airControl, jumpSpeed, gravity, jumpBuffer, coyote, standHeight } = LOCOMOTION;
  assert.deepEqual([walkStart, sprintStart, walkStop, sprintStop, sprintTurn, airControl], [.13, .13, .09, .1, .15, .15]);
  assert.deepEqual([jumpSpeed, gravity, jumpBuffer, coyote, standHeight], [4.3, 12, .12, .1, 1.69]);
});

test('full speed ahead and on the forward diagonals, .9 sideways, .75 backwards, smoothly between', () => {
  const at = degrees => directionFactor(Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180));
  near(at(0), 1, 1e-12); near(at(45), 1, 1e-12); near(at(-45), 1, 1e-12); near(directionFactor(1, 1), 1, 1e-12);
  near(at(90), .9, 1e-9); near(at(-90), .9, 1e-9); near(at(180), .75, 1e-9);
  near(at(135), .825, 1e-9, 'halfway from the side to straight back');
  let last = at(0);
  for (let d = 1; d <= 180; d++) {
    const f = at(d);
    assert.ok(f <= last + 1e-12 && last - f < .004, `${d} degrees: ${last} to ${f}`);
    near(at(-d), f, 1e-12, 'left as right');
    last = f;
  }
  assert.equal(directionFactor(0, 0), 1);
});

test('a sprint needs more than half of the input pointing forwards', () => {
  assert.equal(sprintsToward(0, 1), true);
  assert.equal(sprintsToward(1, 1), true, 'forward diagonal');
  assert.equal(sprintsToward(-1, 1), true);
  assert.equal(sprintsToward(1, 0), false, 'sideways');
  assert.equal(sprintsToward(0, -1), false, 'backwards');
  assert.equal(sprintsToward(1, -1), false);
  assert.equal(sprintsToward(0, 0), false);
  assert.equal(sprintsToward(Math.sin(1.0), Math.cos(1.0)), true, '57 degrees');
  assert.equal(sprintsToward(Math.sin(1.1), Math.cos(1.1)), false, '63 degrees');
});

test('uphill costs up to 30 % by a gradient of .7, downhill gives up to 6 %, nothing under .08', () => {
  for (const g of [0, .05, .08, -.08]) assert.equal(slopeFactor(g), 1);
  near(slopeFactor(.7), .7, 1e-12); near(slopeFactor(2), .7, 1e-12);
  near(slopeFactor(-.7), 1.06, 1e-12); near(slopeFactor(-2), 1.06, 1e-12);
  near(slopeFactor(.39), .85, 1e-9, 'halfway');
  let last = slopeFactor(-1);
  for (let g = -1; g <= 1; g += .01) { const f = slopeFactor(g); assert.ok(f <= last + 1e-12 && last - f < .01, `gradient ${g.toFixed(2)}`); last = f; }
});

test('the slope is the ground\'s along the way walked, and there is none on a stair, deck or floor', () => {
  const hill = x => x * .5, open = world();
  near(slopeAlong(open, { x: 0, y: 0, z: 0 }, 1, 0, hill), slopeFactor(.5), 1e-9, 'straight up');
  near(slopeAlong(open, { x: 0, y: 0, z: 0 }, -3, 0, hill), slopeFactor(-.5), 1e-9, 'straight down, whatever the vector\'s length');
  near(slopeAlong(open, { x: 0, y: 0, z: 0 }, 0, 1, hill), 1, 1e-12, 'across');
  near(slopeAlong(open, { x: 0, y: 0, z: 0 }, 1, 1, hill), slopeFactor(.5 / Math.SQRT2), 1e-9, 'at an angle');
  assert.equal(slopeAlong(open, { x: 0, y: 0, z: 0 }, 0, 0, hill), 1);
  // A deck over the hill: standing on it the ground underneath is not walked on.
  const deck = world(box(.4, .6));
  assert.equal(slopeAlong(deck, { x: 0, y: .6, z: 0 }, 1, 0, hill), 1);
  assert.notEqual(slopeAlong(deck, { x: 0, y: -.3, z: 0 }, 1, 0, hill), 1, 'under the deck it is');
});

test('setting off: a walk and a sprint each ease in at their own pace', () => {
  for (const [speed, tau] of [[1.8, .13], [5.6, LOCOMOTION.sprintStart]]) {
    const legs = createLocomotion(), v = { x: 0, z: 0 };
    ease(legs, v, 0, -speed, tau);
    near(length(v), speed * (1 - 1 / E), 1e-9, `after ${tau} s`);
    ease(legs, v, 0, -speed, 3);
    near(length(v), speed, 1e-3);
  }
});

test('stopping: a walk and a sprint each at their own pace, and letting go of sprint eases down at the sprint\'s pace', () => {
  for (const [speed, tau] of [[1.8, .09], [5.6, LOCOMOTION.sprintStop]]) {
    const legs = createLocomotion(), v = { x: 0, z: -speed };
    ease(legs, v, 0, 0, tau);
    near(length(v), speed / E, 1e-9, `after ${tau} s`);
  }
  const legs = createLocomotion(), v = { x: 0, z: -5.6 };
  ease(legs, v, 0, -1.8, LOCOMOTION.sprintStop);
  near(length(v), 1.8 + 3.8 / E, 1e-9, 'sprint to walk');
});

test('changing direction has its own pace at a sprint and at a walk', () => {
  for (const [speed, tau] of [[5.6, LOCOMOTION.sprintTurn], [1.8, .13]]) {
    const legs = createLocomotion(), v = { x: speed, z: 0 };
    ease(legs, v, 0, speed, tau);
    near(Math.hypot(v.x, v.z - speed), Math.hypot(speed, speed) / E, speed * .01, `a quarter turn at ${speed} m/s`);
  }
});

test('in the air there is 15 % of the steering and the momentum is kept', () => {
  const ground = createLocomotion(), air = createLocomotion(), a = { x: 5.6, z: 0 }, b = { x: 5.6, z: 0 };
  ground.steer(a, 0, 5.6, .03);
  air.steer(b, 0, 5.6, .2, true);
  // The air's time constant is the ground's over .15.
  near(b.z, 5.6 * (1 - Math.exp(-.2 * .15 / LOCOMOTION.sprintTurn)), 1e-9);
  near(a.z, 5.6 * (1 - Math.exp(-.03 / LOCOMOTION.sprintTurn)), 1e-9);
  const legs = createLocomotion(), v = { x: 3, z: -4 };
  let travelled = 0;
  for (let i = 0; i < 50; i++) { const step = legs.steer(v, 0, 0, .01, true); travelled += length(step); }
  assert.deepEqual(v, { x: 3, z: -4 });
  near(travelled, 2.5, 1e-9);
});

test('a paused frame moves nothing', () => {
  const legs = createLocomotion(), v = { x: 1, z: 1 };
  assert.deepEqual(legs.steer(v, 5, 0, 0), { x: 0, z: 0 });
  assert.deepEqual(v, { x: 1, z: 1 });
  legs.pressJump();
  assert.equal(legs.jump(0, true, true), false);
  assert.equal(legs.jump(DT, true, true), true);
});

/** A walk with everything in it, at `hz` frames a second: the distance covered and where it ends. */
function outing(hz) {
  const dt = 1 / hz, legs = createLocomotion(), stamina = createStamina(), v = { x: 0, z: 0 };
  let x = 0, z = 0, covered = 0, lastSpeed = 0, landedAt = false;
  // [until, inputX, inputZ, sprint, heading of the view, airborne]
  const script = [[1, 0, 1, false, 0], [4, 0, 1, true, 0], [5, 0, 1, true, Math.PI / 2], [6, 0, 0, false, 0], [7.5, 0, -1, true, 0],
    [8.5, 1, 0, false, 0], [10, 0, 1, true, 0], [10.5, 0, 1, true, 0, true], [12, 0, 1, false, 1], [13, 0, 0, false, 0]];
  for (let i = 0; i < Math.round(13 * hz); i++) {
    const t = i * dt + 1e-9, [, inputX, inputZ, sprint, yaw, airborne] = script.find(s => t < s[0]);
    const run = stamina.update(dt, sprint && sprintsToward(inputX, inputZ), lastSpeed);
    if (!landedAt && t >= 10.5) landedAt = legs.land(v, 7);
    const speed = inputX || inputZ ? targetSpeed({ blend: run.blend, inputX, inputZ, cover: 1, recovery: legs.recovery(dt) }) : (legs.recovery(dt), 0);
    const wantX = speed * (inputX * Math.cos(yaw) - inputZ * Math.sin(yaw)), wantZ = speed * (-inputX * Math.sin(yaw) - inputZ * Math.cos(yaw));
    const step = legs.steer(v, wantX, wantZ, dt, !!airborne);
    x += step.x; z += step.z; covered += length(step); lastSpeed = length(step) / dt;
  }
  return { x, z, covered };
}

test('the same outing covers the same ground at 30, 60 and 144 frames a second, within 1 %', () => {
  const runs = [30, 60, 144].map(outing);
  assert.ok(runs[1].covered > 30, `covered ${runs[1].covered}`);
  for (const [i, a] of runs.entries()) for (const b of runs.slice(i + 1)) {
    near(a.covered, b.covered, b.covered * .01, 'distance');
    near(Math.hypot(a.x - b.x, a.z - b.z), 0, b.covered * .01, 'where it ends');
  }
});

test('setting off and stopping cover exactly the same ground at any frame rate', () => {
  const distances = [30, 60, 144].map(hz => {
    const legs = createLocomotion(), v = { x: 0, z: 0 };
    let d = 0;
    for (let i = 0; i < 2 * hz; i++) d += length(legs.steer(v, 0, i < hz ? -5.6 : 0, 1 / hz));
    return d;
  });
  // The last hundredth of a metre a second of the stop is left at the walk's pace, one frame sooner or later: a few hundredths of a millimetre.
  for (const d of distances) near(d, distances[0], 1e-4);
});

/** Frames of 1/60 s; `grounded(t)` says whether there is ground under the feet. Returns when jumps started, t being the time of the frame. */
function jumps(presses, grounded, seconds = 1, allowed = () => true) {
  const legs = createLocomotion(), out = [];
  const waiting = [...presses];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const t = i * DT;
    while (waiting.length && waiting[0] <= t + 1e-9) { waiting.shift(); legs.pressJump(); }
    if (legs.jump(DT, grounded(t), allowed(t))) out.push(+t.toFixed(3));
  }
  return out;
}

test('a jump pressed just before landing still happens, one pressed too early does not', () => {
  const lands = t => t >= .5;
  assert.deepEqual(jumps([.4], lands), [.5], 'a tenth early');
  assert.deepEqual(jumps([.38], lands), [.5], '.117 early');
  assert.deepEqual(jumps([.36], lands), [], '.14 early');
  assert.deepEqual(jumps([.6], lands), [.6], 'on the ground, at once');
  assert.deepEqual(jumps([.1], () => true), [.1], 'one press, one jump');
});

test('a jump still counts for .1 s after stepping off an edge, and never twice', () => {
  const edge = t => t < .5;
  assert.deepEqual(jumps([.55], edge), [.55]);
  assert.deepEqual(jumps([.56], edge), [.567], '.083 after the last frame on the ground');
  assert.deepEqual(jumps([.58], edge), [], '.1 after');
  assert.deepEqual(jumps([.55, .57], edge), [.55], 'the grace is spent');
});

test('no jump where it is not allowed, and a press does not wait for long', () => {
  assert.deepEqual(jumps([.2], () => true, 1, () => false), []);
  assert.deepEqual(jumps([.2], () => true, 1, t => t > .25), [.267], 'allowed within the press\'s .12 s');
  assert.deepEqual(jumps([.2], () => true, 1, t => t > .4), []);
  const legs = createLocomotion();
  legs.jump(DT, true, true); legs.pressJump(); legs.clearJump();
  assert.equal(legs.jump(DT, true, true), false);
});

test('a fall faster than 6 m/s leaves 60 % of the speed and gives it back over .45 s; softer ones change nothing', () => {
  for (const soft of [4.3, 6, 0]) {
    const legs = createLocomotion(), v = { x: 0, z: -5 };
    assert.equal(legs.land(v, soft), false);
    assert.equal(v.z, -5); assert.equal(legs.recovery(DT), 1);
  }
  const legs = createLocomotion(), v = { x: 2, z: -5 };
  assert.equal(legs.land(v, 6.1), true);
  near(v.x, 1.2, 1e-12); near(v.z, -3, 1e-12);
  let t = 0, last = .6;
  near(legs.recovery(1e-6), .6, 1e-6, 'at the moment of landing');
  while (t < .44) { const share = legs.recovery(DT); t += DT; assert.ok(share >= last && share <= 1, `${t}: ${share}`); last = share; }
  assert.ok(last > .98);
  legs.recovery(.02);
  assert.equal(legs.recovery(DT), 1);
});

test('released under a low ceiling the player stays crouched until there is room', () => {
  const beam = world(box(1.4, 1.6)), at = { x: 0, y: 0, z: 0 }, out = { x: 10, y: 0, z: 0 };
  const legs = createLocomotion();
  assert.equal(legs.stance(beam, at, true, true), true);
  assert.equal(legs.stance(beam, at, false, true), true, 'no room to stand');
  assert.equal(legs.stance(beam, at, false, true), true);
  assert.equal(legs.stance(beam, out, false, true), false, 'out from under it');
  assert.equal(legs.stance(beam, at, false, true), false, 'standing already, it is not forced down');
  legs.stance(beam, at, true, true);
  assert.equal(legs.stance(beam, at, false, false), false, 'on a ladder or a bicycle there is no crouch');
  legs.stance(beam, at, true, true); legs.reset();
  assert.equal(legs.stance(beam, at, false, true), false);
});

test('room to stand is the jump\'s ceiling query: undersides over the crouched head, under the standing one', () => {
  const at = { x: 0, y: 2, z: 0 };
  assert.equal(roomToStand(world(), at), true);
  assert.equal(roomToStand(world(box(3.5, 4)), at), false, '1.5 m over the feet');
  assert.equal(roomToStand(world(box(3.7, 4)), at), true, 'over the standing head');
  assert.equal(roomToStand(world(box(1, 5)), at), true, 'a wall from the floor is not a ceiling');
  assert.equal(roomToStand(world(box(3.5, 4, { x: 3 })), at), true, 'beside, not over');
  assert.equal(lowestCeiling(world(box(3.6, 4), box(3.4, 4)), 0, 0, 3, 4), 3.4, 'the lowest of them');
  // A slanted limb: its envelope begins low, but here its centre line passes over the head.
  const limb = { kind: 'capsule', ax: -3, az: 0, bx: 3, bz: 0, radius: .1, minY: .5, maxY: 3, heightAt: () => 1.5 };
  near(lowestCeiling(world(limb), 0, 0, 1, 1.69), 1.4, 1e-12);
});

test('the stamina model\'s walk and sprint are the speeds steered between', () => {
  near(targetSpeed({ blend: .5, inputX: 0, inputZ: 1, cover: 1 }), (STAMINA.walkSpeed + STAMINA.sprintSpeed) / 2, 1e-12);
});
