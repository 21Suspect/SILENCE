import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createTread, treadFade, TREAD } = await import('../../../game/sim/world/tread.ts');

const at = (x, id = 'me', z = 0) => ({ id, x, y: 0, z });
/** How pressed a plant at (x, z) is: the plants' own falloff (undergrowth.ts). */
const ease = t => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
const press = (points, x, z = 0) => points.reduce((v, p) => 1 - (1 - v) * (1 - p.strength * (1 - ease((Math.hypot(x - p.x, z - p.z) - .2) / .55))), 0);

test('a trodden spot stays down a moment and rises over a few seconds', () => {
  assert.equal(treadFade(0), 1);
  assert.equal(treadFade(TREAD.hold), 1);
  assert.equal(treadFade(TREAD.life), 0);
  assert.ok(treadFade(1.6) > .2 && treadFade(1.6) < .9);
  const tread = createTread();
  let x = 0;
  for (let i = 0; i < 60; i++) tread.step(1 / 60, [at(x += 1.8 / 60)], x, 0);
  for (let i = 0; i < 30; i++) tread.step(1 / 60, [at(x += 1.8 / 60)], x, 0);
  assert.ok(press(tread.points(16), x - .9) > .8, 'half a second after passing it is still down');
  for (let i = 0; i < 180; i++) tread.step(1 / 60, [at(x += 1.8 / 60)], x, 0);
  assert.ok(press(tread.points(16), 1.8) < .01, 'three seconds later it stands again');
});

test('the ground under a still hiker stays down, and the trail rises after they leave', () => {
  const tread = createTread();
  for (let i = 0; i < 600; i++) tread.step(1 / 60, [at(3)], 3, 0);
  assert.equal(press(tread.points(16), 3), 1);
  assert.ok(tread.points(16).length <= 2);
  // A step away: the spot stays down for a moment rather than snapping up.
  let x = 3;
  for (let i = 0; i < 42; i++) tread.step(1 / 60, [at(x += 1.8 / 60)], x, 0);
  assert.ok(press(tread.points(16), 3) > .7, `${press(tread.points(16), 3)}`);
  for (let i = 0; i < 240; i++) tread.step(1 / 60, [], x, 0);
  assert.equal(tread.points(16).length, 0, 'nobody left and everything risen: nothing to hand the plants');
});

test('a run keeps to the point budget and changes no plant by a jump', () => {
  const tread = createTread(), watch = [1, 3.3, 6, 8.1];
  let x = 0, last = watch.map(() => 0);
  for (let i = 0; i < 360; i++) {
    tread.step(1 / 60, [at(x += 5.6 / 60)], x, 0);
    const points = tread.points(16);
    assert.ok(points.length <= 16);
    const now = watch.map(w => press(points, w));
    // Coming down under a runner is quick (.75 m of reach at 9 cm a frame); rising is slow.
    now.forEach((v, k) => assert.ok(v - last[k] < .4 && last[k] - v < .09, `plant at ${watch[k]}: ${last[k]} to ${v} at frame ${i}`));
    last = now;
  }
});

test('two hikers share the points, and one far from the eye leaves no trail', () => {
  const tread = createTread();
  for (let i = 0; i < 200; i++) tread.step(1 / 60, [at(i * .05, 'a'), at(i * .05, 'b', 5), at(i * .05, 'c', 200)], 0, 0);
  const points = tread.points(16);
  assert.ok(points.length <= 16);
  assert.ok(points.some(p => p.z === 0) && points.some(p => p.z === 5) && !points.some(p => p.z === 200));
});
