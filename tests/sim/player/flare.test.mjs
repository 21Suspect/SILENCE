import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';
const { FLARE, throwFlare, flarePosition, flareStrength } = await import('../../../game/sim/player/flare.ts');
const { createFlarePocket } = await import('../../../game/sim/player/flare-pocket.ts');
const { NOISE } = await import('../../../game/sim/noise/noise-scale.ts');

const eye = { x: 0, y: 1.7, z: 0 }, ground = p => p.y <= .035;
const level = { x: 0, y: 0, z: 1 };

test('the design\'s numbers: two carried, five on an island, 28 s, a 7 m ring, heard 25 m', () => {
  assert.deepEqual([FLARE.carry, FLARE.island, FLARE.burn, FLARE.ring], [2, 5, 28, 7]);
  assert.equal(NOISE.flare * 100, 25);
});

test('thrown level from the eye it lands about 4 m off; up goes further, down shorter', () => {
  const far = throwFlare(eye, level, ground);
  assert.ok(far.z > 3.5 && far.z < 4.6 && Math.abs(far.x) < 1e-9, `${far.z.toFixed(2)} m`);
  assert.ok(far.y >= 0 && far.y < .12, `rests at ${far.y.toFixed(3)}`);
  assert.ok(far.flight > .5 && far.flight < 1.1);
  const down = throwFlare(eye, { x: 0, y: -.8, z: .6 }, ground);
  assert.ok(down.z < 1.6);
  assert.ok(throwFlare(eye, { x: 0, y: .34, z: .94 }, ground).z > far.z);
});

test('a wall stops it on this side, and it drops to the floor there', () => {
  const at = throwFlare(eye, level, p => p.y <= .035 || (p.z > 1.5 && p.z < 1.8));
  assert.ok(at.z > 1.2 && at.z <= 1.5, `${at.z.toFixed(2)} m`);
  assert.ok(at.y < .12, 'on the floor, not stuck to the wall');
  const boxed = throwFlare(eye, level, () => true);
  assert.deepEqual([boxed.x, boxed.y, boxed.z], [eye.x, eye.y, eye.z]);
});

test('the arc every screen draws runs from the hand to where it lies', () => {
  const to = throwFlare(eye, level, ground), f = { from: eye, ...to }, p = { x: 0, y: 0, z: 0 };
  assert.deepEqual({ ...flarePosition(f, 0, p) }, eye);
  assert.ok(flarePosition(f, to.flight / 2, p).y > (eye.y + to.y) / 2, 'arced');
  flarePosition(f, 99, p);
  assert.ok(Math.hypot(p.x - to.x, p.y - to.y, p.z - to.z) < 1e-9);
});

test('it catches, roars, gutters and dies', () => {
  assert.ok(flareStrength(0) > 0 && flareStrength(0) < .3);
  assert.equal(flareStrength(5), 1);
  assert.ok(flareStrength(FLARE.burn - .2) < .4 && flareStrength(FLARE.burn - .2) > 0);
  assert.equal(flareStrength(FLARE.burn), 0);
  assert.equal(flareStrength(-1), 0);
});

test('the pocket: two at most, one strike each, a beat between, out after 28 s', () => {
  const p = createFlarePocket(), to = { x: 0, y: 0, z: 4, flight: .8 };
  assert.ok(p.take('a', 'f0') && p.take('a', 'f1'));
  assert.equal(p.take('a', 'f2'), false, 'full');
  assert.equal(p.take('b', 'f0'), false, 'gone');
  assert.equal(p.strike('b', 'f0', eye, to, 0), false, 'not theirs');
  assert.ok(p.strike('a', 'f0', eye, to, 1000));
  assert.equal(p.strike('a', 'f1', eye, to, 1500), false, 'still pulling the cap');
  assert.equal(p.strike('a', 'f0', eye, to, 3000), false, 'spent');
  assert.ok(p.strike('a', 'f1', eye, to, 1000 + FLARE.cooldown * 1000));
  assert.deepEqual(p.rings(), [{ x: 0, z: 4, r: 7 }, { x: 0, z: 4, r: 7 }]);
  assert.equal(p.rings(), p.rings(), 'the same list until something changes');
  const version = p.version;
  p.update(FLARE.burn - .5);
  assert.equal(p.burning.length, 2);
  p.update(.6);
  assert.equal(p.burning.length, 0);
  assert.equal(p.rings().length, 0);
  assert.equal(p.version, version, 'burning out is not news to send');
  assert.ok(p.taken('f0') && p.taken('f1'), 'a burnt flare does not come back');
});

test('leaving returns what was not struck; what burns burns on; dawn puts it out', () => {
  const p = createFlarePocket();
  p.take('a', 'f0'); p.take('a', 'f1'); p.strike('a', 'f0', eye, { x: 1, y: 0, z: 1, flight: .5 }, 0);
  p.leave('a');
  assert.ok(p.taken('f0') && !p.taken('f1'));
  assert.equal(p.burning.length, 1);
  p.take('a', 'f1');
  p.douse();
  assert.equal(p.burning.length, 0);
  assert.deepEqual(p.held('a'), ['f1'], 'pockets keep theirs');
});

test('a snapshot carries pockets and how far gone each flare is; stale and broken ones are refused', () => {
  const host = createFlarePocket(), guest = createFlarePocket();
  host.take('a', 'f0'); host.take('a', 'f1'); host.strike('a', 'f0', eye, { x: 2, y: 0, z: 2, flight: .5 }, 0);
  host.update(9);
  guest.restore(structuredClone(host.snapshot()));
  assert.deepEqual(guest.held('a'), ['f1']);
  assert.ok(guest.taken('f0'));
  assert.equal(guest.burning[0].age, 9, 'a late joiner sees it as it is');
  assert.deepEqual(guest.rings(), host.rings());
  // The same version again brings the host's clock.
  guest.update(1); host.update(3); guest.restore(structuredClone(host.snapshot()));
  assert.equal(guest.burning[0].age, 12);
  const before = guest.snapshot();
  guest.restore({ version: 0, taken: [], held: [], burning: [] });
  guest.restore({ ...before, held: [['a', ['x', 'y', 'z']]] });
  guest.restore({ ...before, burning: [{ id: 'z', x: NaN, y: 0, z: 0, from: eye, flight: 1, age: 0 }] });
  assert.deepEqual(guest.snapshot(), before);
});
