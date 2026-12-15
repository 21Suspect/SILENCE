import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirstCrossing, trackAhead } from '../../../game/sim/creature/first-crossing.ts';

const origin = { x: 0, z: 0 }, east = { x: 1, z: 0 };
const bend = [[-10, 0], [10, 0], [10, 0], [10, 60]];

// Binary fractions hit the timing boundaries without rounding a frame early.
function advance(crossing, seconds, speed = 3) {
  let attempts = 0;
  for (let i = 0; i < seconds * 16; i++) if (crossing.ready(1 / 16, speed)) attempts++;
  return attempts;
}

test('track direction follows a bend in either direction and ignores repeated vertices', () => {
  assert.deepEqual(trackAhead([bend], origin, east, 18), { x: 10, z: 8 });
  assert.deepEqual(trackAhead([bend], { x: 10, z: 8 }, { x: 0, z: -1 }, 18), origin);
  assert.deepEqual(trackAhead([[...bend].reverse()], origin, east, 18), { x: 10, z: 8 });
  assert.equal(trackAhead([bend], origin, east, 71), undefined);
});

test('a crossing rejects distant and perpendicular paths and prefers the hiker’s direction at a fork', () => {
  const across = [[0, -50], [0, 50]], far = [[-1, 5.01], [90, 5.01]];
  assert.equal(trackAhead([across, far], origin, east, 20), undefined);
  assert.deepEqual(trackAhead([across, far, bend], origin, east, 20), { x: 10, z: 10 });
  assert.equal(trackAhead([[], [[0, 0]]], origin, east, 1), undefined);
});

test('a pause or a long frame cannot skip the opening delay or the distance requirement', () => {
  const crossing = createFirstCrossing(() => 0);
  assert.equal(crossing.ready(100, 1000), false);
  assert.equal(crossing.ready(-1, 3), false);
  assert.equal(advance(crossing, 6, 0), 0);
  for (let i = 0; i < 100; i++) assert.equal(crossing.ready(0, 10), false);
  assert.equal(advance(crossing, 1.5, 6), 0, 'the long frame contributed at most 0.7 m');
  assert.equal(crossing.ready(1 / 16, 6), true);
  const still = createFirstCrossing(() => .5);
  assert.equal(advance(still, 19 - 1 / 16, 0), 0);
  assert.equal(still.ready(1 / 16, 0), true, 'even a stationary hiker gets a chance after ten extra seconds');
});

test('the approach favours the inside of a bend and falls back to a capped lead off trail', () => {
  const crossing = createFirstCrossing(() => 0);
  const turn = crossing.line(origin, east, 0, [bend]);
  assert.deepEqual(turn.mid, { x: 10, z: 8 });
  assert.deepEqual(turn.starts, [{ x: 13, z: 40 }, { x: 13, z: -40 }]);
  assert.deepEqual(crossing.line(origin, east, 2, []).mid, { x: 37, z: 0 });
  assert.deepEqual(crossing.line(origin, east, 100, []).mid, { x: 53, z: 0 });
  const slow = createFirstCrossing(() => .5);
  assert.deepEqual(slow.line(origin, east, 0, []), { starts: [{ x: 13, z: 43 }, { x: 13, z: -43 }], mid: { x: 20, z: 0 } });
});

test('a patrol keeps its approach for the seeded interval, independent of stance retries', () => {
  const crossing = createFirstCrossing(() => .5);
  assert.equal(crossing.patrolDue(), true);
  crossing.patrolling();
  assert.ok(advance(crossing, 42.5 - 1 / 16) > 0);
  assert.equal(crossing.patrolDue(), false);
  assert.equal(crossing.passes, 0);
  crossing.ready(1 / 16, 3);
  assert.equal(crossing.patrolDue(), true);
});

test('failed stances retry quickly, a missed pass retries once from the other side, and a sighting ends attempts', () => {
  const crossing = createFirstCrossing(() => 0);
  assert.equal(advance(crossing, 6 - 1 / 16), 0);
  assert.equal(crossing.ready(1 / 16, 3), true);
  assert.equal(advance(crossing, .5), 0);
  assert.equal(crossing.ready(1 / 16, 3), true);
  assert.equal(crossing.passes, 0);
  const first = crossing.line(origin, east, 2, []);
  crossing.started();
  assert.equal(crossing.passes, 1);
  assert.equal(advance(crossing, 42 - 1 / 16), 0);
  assert.equal(crossing.ready(1 / 16, 3), true);
  assert.deepEqual(crossing.line(origin, east, 2, []).starts, first.starts.slice().reverse());
  crossing.started();
  assert.equal(crossing.passes, 2);
  assert.equal(crossing.finished, true);
  assert.equal(advance(crossing, 60), 0);
  const seen = createFirstCrossing(() => 0);
  seen.finish();
  assert.equal(seen.finished, true);
  assert.equal(advance(seen, 60), 0);
  assert.equal(seen.passes, 0);
});
