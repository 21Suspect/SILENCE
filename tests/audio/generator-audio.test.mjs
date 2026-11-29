import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/register-ts-hooks.mjs';
const { pullPlan, ratchetTimes, chuffGaps, CORD, CHUFF } = await import('../../game/audio/generator-audio.ts');
const { firingHz, ENGINES } = await import('../../game/audio/engines.ts');

/** A fixed stream of "random" numbers, so a plan is the same every run. */
const seeded = () => { let x = 12345; return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; };
const mid = () => .5;

test('the cord zips out, its ratchet clicking faster as it comes', () => {
  const ticks = ratchetTimes();
  assert.ok(ticks.length >= 8 && ticks.length <= 20, `a clatter of ${ticks.length} clicks`);
  assert.ok(ticks.every((t, i) => t > 0 && t <= CORD.length && (i === 0 || t > ticks[i - 1])));
  const gaps = ticks.slice(1).map((t, i) => t - ticks[i]);
  assert.ok(gaps.every((g, i) => i === 0 || g <= gaps[i - 1] + 1e-9), 'each click comes sooner than the last');
  assert.ok(gaps[0] > 1 / 40 && gaps.at(-1) < 1 / 40, 'from about 16 a second to about 60');
  assert.ok(CORD.to > CORD.from * 4, 'a rising zip');
});

test('a pull that does not catch: chuffs slow, weaken and drop in pitch until the engine dies', () => {
  for (const pull of [1, 3, 6]) {
    const plan = pullPlan(false, pull, seeded());
    assert.equal(plan.caught, false); assert.equal(plan.humAt, undefined, 'the running hum is never let in'); assert.equal(plan.brr, undefined);
    assert.ok(plan.chuffs.length >= 4 && plan.chuffs.length <= 6, `${plan.chuffs.length} chuffs`);
    const gaps = chuffGaps(plan);
    assert.ok(gaps.every((g, i) => i === 0 || g > gaps[i - 1] * 1.15), `gaps ${gaps.map(g => g.toFixed(2))} grow`);
    assert.ok(plan.chuffs.at(-1).gain < plan.chuffs[0].gain * .55, 'the last is weak');
    assert.ok(plan.chuffs.at(-1).pitch < plan.chuffs[0].pitch, 'and lower');
    assert.ok(plan.chuffs[0].at > plan.zip, 'the engine turns over after the cord is out');
    assert.ok(plan.end > plan.chuffs.at(-1).at, 'and rings out');
  }
  assert.ok(pullPlan(false, 6, mid).chuffs.length > pullPlan(false, 1, mid).chuffs.length, 'a stubborn engine turns over longer on a later pull');
});

test('a pull that catches: chuffs come faster and run together at the running engine\'s own rate, and the hum is let in under the last', () => {
  const plan = pullPlan(true, 1, seeded()), period = 1 / firingHz('generator');
  assert.equal(plan.caught, true); assert.equal(plan.chuffs.length, 8);
  const gaps = chuffGaps(plan);
  assert.ok(gaps.every((g, i) => i === 0 || g <= gaps[i - 1] + 1e-9), `gaps ${gaps.map(g => g.toFixed(3))} shrink`);
  assert.ok(Math.abs(gaps.at(-1) - period) < 1e-6, `the last gap is the running period ${period} s (${firingHz('generator')} Hz)`);
  assert.ok(gaps[0] > period * 2.5);
  assert.ok(plan.chuffs.at(-1).gain > plan.chuffs[0].gain, 'getting stronger');
  assert.ok(plan.humAt > plan.chuffs[4].at && plan.humAt <= plan.chuffs.at(-1).at, 'the hum comes in under the last chuffs');
  assert.ok(plan.brr.fromHz < plan.brr.toHz && plan.brr.toHz === firingHz('generator'), 'the brr comes up to the firing rate');
  assert.ok(plan.brr.from >= plan.chuffs[4].at && plan.brr.to > plan.chuffs.at(-1).at, 'over the last chuffs, and out past them');
  assert.ok(plan.end > plan.brr.from);
});

test('the pull is a few seconds at most, and no louder than the generator it belongs to', () => {
  for (const caught of [false, true]) for (const pull of [1, 6]) {
    const plan = pullPlan(caught, pull, seeded());
    assert.ok(plan.end > 1 && plan.end < 4.5, `${caught}/${pull}: ${plan.end.toFixed(2)} s`);
    assert.ok(plan.chuffs.every(c => c.gain > 0 && c.gain <= 1));
  }
  // The thump's own level sits under the running loop's peak (.9) times its reference level (.55) with the puff added.
  assert.ok(CHUFF.level <= ENGINES.generator.level, 'a chuff is not louder than the running engine at the same distance');
});
