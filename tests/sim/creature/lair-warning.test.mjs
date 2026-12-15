import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createLairWarning } = await import('../../../game/sim/creature/lair-warning.ts');
const { NOISE, GRADE } = await import('../../../game/sim/noise/noise-scale.ts');
const { openingGrace, graceSeconds } = await import('../../../game/sim/run/run.ts');

const noise = (loudness, sustained = false) => ({ loudness, sustained, x: 0, z: 0, source: 'test' });
const bell = noise(NOISE.bell), step = noise(NOISE.sprintStep);

// Midpoint draws give a 2.5 s answer delay and a 122.5 s cooldown from the call.
function den(draw = .5) {
  const warning = createLairWarning(() => draw);
  return (now, noises = [], { day = 1, quiet = false, running = false } = {}) =>
    warning.update(now, day, quiet, noises, running);
}

test('opening grace discards alarms and cancels pending calls instead of banking them for later', () => {
  const tick = den(), seed = 7741, end = graceSeconds(seed);
  const grace = t => ({ quiet: openingGrace(1, 14, t, seed) });
  assert.equal(tick(end - 1, [bell], grace(end - 1)), false);
  assert.equal(tick(end + 3, [], grace(end + 3)), false);
  assert.equal(tick(end + 4, [bell]), false);
  assert.equal(tick(end + 5, [], { quiet: true }), false);
  assert.equal(tick(end + 7), false);
  assert.equal(tick(end + 8, [bell]), false);
  assert.equal(tick(end + 10.5), true);
});

test('one bell or sustained sound gets a delayed answer, and later noises cannot postpone it', () => {
  for (const alarm of [bell, noise(NOISE.talk, true)]) {
    const tick = den();
    assert.equal(tick(0, [noise(NOISE.bell - .001)]), false);
    assert.equal(tick(3), false);
    assert.equal(tick(4, [alarm]), false);
    assert.equal(tick(5, [bell]), false);
    assert.equal(tick(6.499), false);
    assert.equal(tick(6.5), true);
    assert.equal(tick(6.51), false);
  }
  const earliest = den(0);
  earliest(0, [bell]);
  assert.equal(earliest(1.399), false);
  assert.equal(earliest(1.4), true);
});

test('a burst takes five distinct loud steps, ignoring faint sounds, duplicates and gaps', () => {
  const tick = den();
  for (let i = 0; i < 10; i++) tick(i / 4, [noise(GRADE.faintBelow - .001)]);
  assert.equal(tick(5), false);
  for (const t of [6, 6.25, 6.5, 6.75]) {
    tick(t, [step, step, step]);
    tick(t + .1, [step]);
  }
  assert.equal(tick(10, [step]), false);
  assert.equal(tick(13), false, 'a long pause broke the burst');
  for (const t of [14, 14.25, 14.5, 14.75, 15]) assert.equal(tick(t, [noise(GRADE.faintBelow)]), false);
  assert.equal(tick(17.5), true);
});

test('machinery triggers on startup only, even after the cooldown has expired', () => {
  const tick = den(), on = { running: true };
  assert.equal(tick(0, [], on), false);
  assert.equal(tick(2.5, [], on), true);
  assert.equal(tick(126, [], on), false);
  assert.equal(tick(130, [], on), false);
  tick(131);
  tick(132, [], on);
  assert.equal(tick(134.5, [], on), true);
});

test('cooldown starts at the answer, calls stop at two, and dawn resets pending and spent calls', () => {
  const tick = den();
  tick(0, [bell]);
  assert.equal(tick(2.5), true);
  assert.equal(tick(124.99, [bell]), false);
  assert.equal(tick(125, [bell]), false);
  assert.equal(tick(127.495), false, 'the bell just before cooldown ended was ignored');
  assert.equal(tick(127.5), true);
  tick(300, [bell]);
  assert.equal(tick(302.5), false);
  tick(303, [bell], { day: 2 });
  assert.equal(tick(305.5, [], { day: 2 }), true);
  tick(306, [bell], { day: 3 });
  assert.equal(tick(308.5, [], { day: 3 }), true, 'dawn cleared the previous cooldown');
  tick(440, [bell], { day: 3 });
  assert.equal(tick(443, [], { day: 4 }), false, 'yesterday’s pending call is discarded');
});

test('the first step after dawn or a quiet interval counts even within the previous step’s debounce window', () => {
  for (const reset of ['dawn', 'quiet']) {
    const tick = den(), day = reset === 'dawn' ? 2 : 1;
    tick(10, [step]);
    if (reset === 'quiet') tick(10.03, [], { quiet: true });
    for (let i = 0; i < 5; i++) assert.equal(tick(10.05 + i * .25, [step], { day }), false);
    assert.equal(tick(13.54, [], { day }), false, reset);
    assert.equal(tick(13.56, [], { day }), true, reset);
  }
});
