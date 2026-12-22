import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';
const { HIDE, HIDE_KINDS, hideKindOf, createHideState, createHideLook, createHideRooms, createHideWatch } =
  await import('../../../game/sim/player/hide.ts');

const deg = a => a * 180 / Math.PI, rad = a => a * Math.PI / 180;

test('the five kinds stand, look and turn as the spec says', () => {
  const table = {
    hide_log: [[2.6, 0, 0], [.9, .55, 0], [3, .6, 0], 35, 15],
    hide_boat: [[0, 0, 1.5], [0, .36, .1], [0, .36, 3], 55, 12],
    hide_locker: [[0, 0, .95], [0, 1.56, 0], [0, 1.5, 3], 28, 14],
    hide_cellar: [[0, 0, 2.3], [0, 1.25, .6], [0, 1.2, 4], 26, 14],
    hide_culvert: [[0, 0, 2.2], [0, .55, .5], [0, .5, 4], 32, 14],
  };
  assert.equal(Object.keys(HIDE_KINDS).length, 5);
  for (const [asset, [enter, eye, look, yaw, pitch]] of Object.entries(table)) {
    const spec = HIDE_KINDS[hideKindOf(asset)];
    assert.deepEqual([spec.enter, spec.eye, spec.look], [enter, eye, look], asset);
    assert.ok(Math.abs(deg(spec.yaw) - yaw) < 1e-9 && Math.abs(deg(spec.pitch) - pitch) < 1e-9, asset);
  }
  assert.deepEqual([HIDE.seconds, HIDE.quietSeconds, HIDE.loudness, HIDE.quietLoudness, HIDE.creakLoudness, HIDE.warning, HIDE.forgive],
    [.5, 1.4, .18, .05, .06, 2.5, 6]);
});

test('getting in, in and getting out; hidden until the hold to leave completes', () => {
  const s = createHideState();
  assert.equal(s.leave(false), false, 'not in one yet');
  assert.ok(s.enter('a', false));
  assert.equal(s.enter('b', false), false, 'one at a time');
  assert.ok(s.hidden && s.busy && s.id === 'a');
  for (let i = 0; i < 10; i++) s.update(.05);
  assert.equal(s.blend, 1);
  assert.ok(s.leave(true));
  assert.ok(!s.hidden && s.busy, 'out of hiding at once, the camera still coming back');
  for (let i = 0; i < 10; i++) s.update(.05);
  assert.ok(s.busy, 'a quiet exit glides slower');
  for (let i = 0; i < 10; i++) s.update(.05);
  assert.ok(!s.busy && s.id === undefined && s.blend === 0);
  s.enter('c', false); s.drop();
  assert.ok(!s.busy && !s.hidden);
});

test('the head is held to the limits, and only a fast turn creaks, at most once per 1.2 s', () => {
  const look = createHideLook('locker', 1, 0);
  const dt = 1 / 60;
  // Settling in: the first moment never creaks.
  assert.equal(look.apply(1 + rad(20), 0, dt).creak, false);
  let yaw = 1;
  for (let i = 0; i < 120; i++) assert.equal(look.apply(yaw, 0, dt).creak, false, 'still');
  // 60 degrees a second is slow enough; a sweep well past the limit is held at it.
  for (let i = 0; i < 25; i++) { yaw += rad(60) * dt; const r = look.apply(yaw, 0, dt); assert.equal(r.creak, false, 'slow'); }
  const pushed = look.apply(1 + rad(90), rad(-60), 1);
  assert.ok(Math.abs(pushed.yaw - (1 + HIDE_KINDS.locker.yaw)) < 1e-9);
  assert.ok(Math.abs(pushed.pitch + HIDE_KINDS.locker.pitch) < 1e-9);
  // Pushing against the limit is not turning.
  for (let i = 0; i < 90; i++) assert.equal(look.apply(1 + rad(90) + i * .01, -1.2, dt).creak, false);
  // A fast turn creaks once, then not again for 1.2 s however much they thrash.
  let creaks = 0;
  for (let i = 0; i < 60; i++) { if (look.apply(1 + (i % 8 < 4 ? -1 : 1) * rad(27), 0, dt).creak) creaks++; }
  assert.equal(creaks, 1);
  for (let i = 0; i < 30; i++) if (look.apply(1 + (i % 8 < 4 ? -1 : 1) * rad(27), 0, dt).creak) creaks++;
  assert.equal(creaks, 2);
  // A mouse's jitter is not a turn.
  const calm = createHideLook('log', 0, 0);
  for (let i = 0; i < 200; i++) assert.equal(calm.apply((i % 2) * rad(1.5), 0, dt).creak, false);
});

test('one hiker to a hide, and the guest copy follows the host', () => {
  const host = createHideRooms(), guest = createHideRooms();
  assert.ok(host.enter('local', 'a'));
  assert.equal(host.enter('p1', 'a'), false);
  assert.ok(host.enter('p1', 'b'));
  assert.ok(host.enter('p1', 'c'), 'moving on leaves the last one');
  assert.equal(host.who('b'), undefined);
  assert.deepEqual(host.list(), [{ hiker: 'local', hide: 'a' }, { hiker: 'p1', hide: 'c' }]);
  guest.restore(host.snapshot());
  assert.equal(guest.who('c'), 'p1');
  assert.ok(host.leave('p1'));
  assert.equal(host.leave('p1'), false);
  const old = host.snapshot();
  host.clear();
  guest.restore(host.snapshot());
  assert.equal(guest.who('a'), undefined);
  guest.restore(old);
  assert.equal(guest.who('a'), undefined, 'an older snapshot does not fill it again');
});

test('the Listener knows a heard entry at once and a creak only on the second, and forgets one creak after 6 s', () => {
  const w = createHideWatch();
  assert.deepEqual(w.occupy([{ hiker: 'a', hide: 'h' }], true), [{ hiker: 'a', hide: 'h' }]);
  assert.deepEqual(w.occupy([{ hiker: 'a', hide: 'h' }], true), []);
  w.creak('h', 'a', 10);
  assert.equal(w.taking(), false);
  for (let i = 0; i < 100; i++) assert.equal(w.claw(.05), false, 'one creak: it listens');
  assert.equal(w.forgive(15), false);
  assert.equal(w.forgive(16.01), true);
  assert.equal(w.quarry, undefined);
  w.creak('h', 'a', 20); w.claw(3);
  w.creak('h', 'a', 22);
  assert.equal(w.quarry.claws, 0, 'a fresh warning');
  assert.equal(w.claw(2.4), false);
  assert.equal(w.claw(.2), true);
  assert.equal(w.forgive(40), false, 'two creaks are not forgiven');
  w.drop();
  w.entry('h', 'a', 50);
  assert.equal(w.forgive(90), false, 'a heard entry is not forgiven');
  w.occupy([], true);
  assert.equal(w.quarry, undefined, 'gone: nothing to claw');
});

test('a hide used twice while it was hunting is learned, until the night ends', () => {
  const w = createHideWatch();
  const use = hunting => { w.occupy([{ hiker: 'a', hide: 'h' }], hunting); w.occupy([], hunting); };
  use(false); use(false); use(true);
  assert.equal(w.learned('h'), false);
  use(true);
  assert.equal(w.learned('h'), true);
  w.night();
  assert.equal(w.learned('h'), false);
});
