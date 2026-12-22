import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createBellAudio, bellHearing, BELL_PARTIALS } = await import('../../game/audio/chapel-bell.ts');
const { createSirenAudio, sirenRpm, SIREN } = await import('../../game/audio/hand-siren.ts');
const { JOBS } = await import('../../game/sim/run/place-jobs.ts');

/** A graph that records every node, so a test can say each was let go of. */
function graph() {
  const nodes = [], sources = [];
  const param = value => ({ value, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.value = v; } });
  const node = (extra = {}) => { const n = { connect(to) { return to; }, disconnect() { this.closed = true; }, ...extra }; nodes.push(n); return n; };
  const source = extra => { const s = node({ start(t) { this.startAt = t ?? 0; }, stop(t) { this.stopAt = t ?? 0; this.stopped = true; }, ...extra }); sources.push(s); return s; };
  const context = {
    sampleRate: 8000, currentTime: 0, state: 'running',
    createBuffer: (c, n) => { const a = new Float32Array(n); return { getChannelData: () => a }; },
    createGain: () => node({ gain: param(1) }), createBiquadFilter: () => node({ frequency: param(0), Q: param(0), gain: param(0) }),
    createPanner: () => node({ positionX: param(0), positionY: param(0), positionZ: param(0) }),
    createOscillator: () => source({ frequency: param(0) }), createBufferSource: () => source({ playbackRate: param(1) }),
  };
  const end = () => { for (const s of sources) if (s.stopped && s.onended) s.onended(); };
  return { nodes, sources, context, out: { context, bus: node() }, end, open: () => nodes.filter((n, i) => !n.closed && i).length };
}
const at = { x: 0, y: 7, z: 0 }, here = { x: 0, y: 2, z: 20 };

test('a far bell is quieter, duller and late, and its partials are a bell\'s, not harmonics', () => {
  const near = bellHearing(5), far = bellHearing(900);
  assert.ok(far.gain < near.gain / 8 && far.gain > 0);
  assert.ok(far.lowpass < near.lowpass / 3);
  assert.ok(Math.abs(far.delay - 900 / 343) < 1e-9);
  assert.deepEqual(BELL_PARTIALS.slice(0, 5).map(p => p.ratio), [.5, 1, 1.189, 1.498, 2]);
  assert.ok(Math.max(...BELL_PARTIALS.map(p => p.decay)) === BELL_PARTIALS[0].decay, 'the hum rings longest');
});

test('the bell sounds five tolls 2.4 s apart and lets go of every node when they die', () => {
  const g = graph(), bell = createBellAudio();
  bell.ring(g.out, at, here, 0, JOBS.bell.tolls, JOBS.bell.gap);
  const perToll = BELL_PARTIALS.length * 2 + 1;
  assert.equal(g.sources.length, perToll * 5);
  const starts = [...new Set(g.sources.filter(s => s.frequency).map(s => s.startAt.toFixed(2)))].map(Number);
  assert.equal(starts.length, 5);
  starts.slice(1).forEach((t, i) => assert.ok(Math.abs(t - starts[i] - JOBS.bell.gap) < .02));
  assert.ok(bell.ringing);
  g.end();
  assert.ok(!bell.ringing);
  assert.equal(g.open(), 0);
});

test('a late joiner hears only the tolls still to come; a stopped bell leaves nothing connected', () => {
  const late = graph(), bell = createBellAudio();
  bell.ring(late.out, at, here, 5, 5, 2.4);
  assert.equal(late.sources.filter(s => !s.frequency).length, 3, 'tolls three, four and five');
  bell.stop();
  assert.ok(late.sources.every(s => s.stopped && s.closed));
  assert.equal(late.open(), 0);
  const gone = graph();
  bell.ring(gone.out, at, here, 60, 5, 2.4);
  assert.equal(gone.nodes.length, 1, 'only the bus');
});

test('the siren winds up, holds and runs down', () => {
  assert.equal(sirenRpm(-3), 0);
  assert.ok(sirenRpm(.5) > 0 && sirenRpm(.5) < sirenRpm(2) && sirenRpm(2) < sirenRpm(4.4));
  assert.ok(Math.abs(sirenRpm(20) - 1) < .02);
  assert.ok(sirenRpm(SIREN.hold + 2) < .5 && sirenRpm(SIREN.hold + 2) > .2);
  assert.equal(sirenRpm(SIREN.hold + 12), 0);
  assert.equal(SIREN.hold, JOBS.siren.wail);
});

test('the siren builds its voice only when it lets go, and drops it when it has run down', () => {
  const g = graph(), siren = createSirenAudio();
  siren.update(g.out, at, here, -12, .1);
  assert.equal(g.sources.length, 0, 'armed, it is silent');
  for (let t = -.5; t < SIREN.hold; t += .1) siren.update(g.out, at, here, t, .1);
  assert.ok(siren.playing);
  const built = g.sources.length;
  assert.equal(built, 4);
  for (let t = 0; t < 14; t += .1) siren.update(g.out, at, here, undefined, .1);
  assert.ok(!siren.playing);
  assert.ok(g.sources.every(s => s.stopped));
  g.end();
  assert.equal(g.open(), 0);
  assert.equal(g.sources.length, built, 'never rebuilt');
});

test('a wail cut off early stops at once; disposing mid-wail and mid-ratchet leaves nothing connected', () => {
  const g = graph(), siren = createSirenAudio();
  for (let t = 0; t < 6; t += .1) siren.update(g.out, at, here, t, .1);
  siren.update(g.out, at, here, undefined, .1);
  assert.ok(!siren.playing);
  g.end();
  assert.equal(g.open(), 0);
  const h = graph();
  for (let t = 0; t < 6; t += .1) siren.update(h.out, at, here, t, .1);
  siren.ratchet(h.out, at, here, 4);
  siren.dispose();
  assert.ok(h.sources.every(s => s.stopped && s.closed));
  assert.equal(h.open(), 0);
});

test('each burst of the ratchet frees itself', () => {
  const g = graph(), siren = createSirenAudio();
  siren.ratchet(g.out, at, here, 4);
  assert.equal(g.sources.length, 8, 'a tick and a knock for each click');
  g.end();
  assert.equal(g.open(), 0);
});
