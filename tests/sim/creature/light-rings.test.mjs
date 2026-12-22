import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';
const { ringAt, outOfRings, skirt, RING_STANDOFF } = await import('../../../game/sim/creature/light-rings.ts');
const { createCreatureBrain, createRandom } = await import('../../../game/sim/creature/creature-brain.ts');
const { NOISE } = await import('../../../game/sim/noise/noise-scale.ts');
const { FLARE } = await import('../../../game/sim/player/flare.ts');

const ring = (x, z) => ({ x, z, r: FLARE.ring });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const percept = (o = {}) => ({ x: 500, y: 0, z: 500, vx: 0, vz: 0, sprinting: false, crouching: false, flashlightOn: false, inWater: false, onLadder: false, indoors: false, ...o });

/** A stand-in host: it walks straight to where the brain asks, at the speed it asks. `rings` is handed in each tick. */
function world({ seed = 1, at = { x: 0, z: 0, yaw: 0 } } = {}) {
  const brain = createCreatureBrain({ random: createRandom(seed), round: () => [] });
  const self = { ...at };
  const w = { brain, self, rings: undefined, player: percept() };
  w.step = (dt = .05) => {
    const d = dist(self, w.player);
    const out = brain.tick({ dt, hours: 23.5, day: 1, creature: { ...self }, player: w.player, beamOnIt: false, reach: Math.max(0, d - 1.1), rings: w.rings });
    const target = out.intent.target;
    if (target && out.intent.speed > 0) {
      const dx = target.x - self.x, dz = target.z - self.z, l = Math.hypot(dx, dz);
      if (l > (out.intent.arrive ?? 1.2)) { const s = Math.min(l, out.intent.speed * dt); self.x += dx / l * s; self.z += dz / l * s; self.yaw = Math.atan2(dx, dz); }
    }
    return out;
  };
  w.run = (seconds, each) => {
    const events = [];
    let out;
    for (let i = 0; i < Math.round(seconds * 20); i++) { each?.(i / 20); out = w.step(); events.push(...out.events); each?.after?.(out); }
    return { out, events };
  };
  w.noise = (x, z, loudness = NOISE.alarm, extra = {}) => brain.hear({ loudness, source: 'test', x, z, ...extra });
  return w;
}

test('the way round: untouched when clear, never through the light, and out of it from inside', () => {
  const rings = [ring(0, 0)], keep = FLARE.ring + RING_STANDOFF;
  const to = { x: 30, z: 20 };
  assert.equal(skirt(rings, { x: -30, z: 20 }, to), to, 'a clear walk is the very same target');
  assert.equal(skirt([], { x: -30, z: 0 }, to), to);
  for (const [from, goal] of [[{ x: -25, z: 0 }, { x: 25, z: 0 }], [{ x: -25, z: 1 }, { x: 25, z: -3 }], [{ x: 0, z: -12 }, { x: 0, z: 30 }]]) {
    const p = { ...from };
    for (let i = 0; i < 2000 && dist(p, goal) > .3; i++) {
      const via = skirt(rings, p, goal), dx = via.x - p.x, dz = via.z - p.z, l = Math.hypot(dx, dz), s = Math.min(.2, l);
      p.x += dx / l * s; p.z += dz / l * s;
      assert.ok(Math.hypot(p.x, p.z) >= FLARE.ring, `inside the ring at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    }
    assert.ok(dist(p, goal) <= .3, `did not arrive round the ring (${dist(p, goal).toFixed(1)} m short)`);
  }
  const inside = skirt(rings, { x: -20, z: 0 }, { x: 1, z: 0 });
  assert.ok(Math.hypot(inside.x, inside.z) >= keep - 1e-6, 'a goal in the light is pushed to its edge');
  assert.ok(Math.hypot(outOfRings(rings, { x: 0, z: 0 }, 1).x, 0) >= FLARE.ring + 1);
  const two = [ring(0, 0), ring(10, 0)];
  assert.equal(ringAt(two, outOfRings(two, { x: 5, z: .5 }, 1), .99), undefined, 'out of both where they overlap');
});

test('after someone in the light it comes to the edge, stops, then circles at a prowl, and never enters', () => {
  const w = world({ at: { x: -40, z: 0, yaw: 0 } });
  w.rings = [ring(0, 0)];
  w.player = percept({ x: 0, z: 0 });
  let nearest = Infinity, stoppedAt, bearings = [], speeds = new Set();
  for (let t = 0; t < 27; t += .05) {
    if (Math.round(t * 20) % 30 === 0) w.noise(0, 0);
    const out = w.step();
    const d = Math.hypot(w.self.x, w.self.z);
    nearest = Math.min(nearest, d);
    assert.notEqual(out.behaviour, 'strike');
    if (stoppedAt === undefined && out.intent.speed === 0) stoppedAt = t;
    if (stoppedAt !== undefined && t > stoppedAt + 2) { speeds.add(out.intent.speed); bearings.push(Math.atan2(w.self.x, w.self.z)); }
  }
  assert.ok(nearest >= FLARE.ring + 1, `it came within ${nearest.toFixed(2)} m of the flame`);
  assert.ok(stoppedAt !== undefined, 'it stops at the edge');
  assert.deepEqual([...speeds], [2.6], 'and circles at a prowl');
  let swept = 0;
  for (let i = 1; i < bearings.length; i++) swept += Math.abs(Math.atan2(Math.sin(bearings[i] - bearings[i - 1]), Math.cos(bearings[i] - bearings[i - 1])));
  assert.ok(swept > 1.5, `circled ${swept.toFixed(2)} rad`);
  assert.ok(Math.hypot(w.self.x, w.self.z) < FLARE.ring + RING_STANDOFF + 2.5, 'and stays at it');
});

test('it cannot take anyone inside a ring, and takes them the moment the flare is out', () => {
  const caught = rings => {
    const w = world({ at: { x: 0, z: 0, yaw: 0 } });
    w.rings = rings;
    // Standing just inside the far side of the light, within its arms' reach of the body.
    w.self.x = 9; w.player = percept({ x: 6.4, z: 0 });
    w.noise(6.4, 0);
    return w.run(1).events.some(e => e.type === 'strike');
  };
  assert.equal(caught([ring(0, 0)]), false);
  assert.equal(caught(undefined), true, 'the same stand without the flare is a catch');
  const w = world();
  w.rings = [ring(0, 0)]; w.step();
  assert.equal(w.brain.inReach({ x: 1, z: 0 }, { x: 1.5, z: 0 }, 0), false, 'the host\'s own catch test agrees');
  assert.equal(w.brain.inReach({ x: 7.5, z: 0 }, { x: 8, z: 0 }, 0), true);
});

test('lit on top of it, it backs out first, facing the flame', () => {
  const w = world({ at: { x: 2, z: 1, yaw: 0 } });
  w.step();
  w.rings = [ring(0, 0)];
  let last = Math.hypot(w.self.x, w.self.z), out = w.step();
  assert.ok(out.retreat && dist(out.retreat, { x: 0, z: 0 }) < 1e-9);
  for (let i = 0; i < 100 && out.retreat; i++) {
    out = w.step();
    const d = Math.hypot(w.self.x, w.self.z);
    assert.ok(d >= last - 1e-9, 'it only moves outward');
    last = d;
  }
  assert.equal(out.retreat, undefined);
  assert.ok(last >= FLARE.ring + 1, `out to ${last.toFixed(1)} m`);
});

test('when the flare burns out it goes on with what it was doing', () => {
  const w = world({ at: { x: -30, z: 0, yaw: 0 } });
  w.rings = [ring(0, 0)];
  w.noise(0, 0);
  w.run(2);
  const hunting = w.brain.behaviour, lead = w.brain.inspect().target;
  assert.ok(['trot', 'run', 'prowl'].includes(hunting), hunting);
  // Longer than any search lasts: held at the light, the clocks wait.
  w.run(60);
  assert.ok(Math.hypot(w.self.x, w.self.z) >= FLARE.ring + 1);
  assert.equal(w.brain.behaviour, hunting, 'still after it');
  assert.deepEqual(w.brain.inspect().target, lead);
  w.rings = [];
  let nearest = Infinity;
  for (let i = 0; i < 200; i++) { w.step(); nearest = Math.min(nearest, dist(w.self, lead)); }
  assert.ok(nearest < 3, `it goes where it meant to (${nearest.toFixed(1)} m)`);
});

test('with no flare, or one out of its way, it behaves exactly as before', () => {
  const trace = rings => {
    const w = world({ seed: 7, at: { x: -20, z: 5, yaw: 0 } });
    w.rings = rings;
    const rows = [];
    for (let i = 0; i < 900; i++) {
      if (i === 10) w.noise(12, 4, NOISE.walkStep);
      if (i === 300) w.noise(-5, 20);
      const out = w.step();
      rows.push([out.behaviour, out.intent.target?.x, out.intent.target?.z, out.intent.speed, w.self.x, w.self.z, out.retreat, out.events.map(e => e.type).join()]);
    }
    return rows;
  };
  const plain = trace(undefined);
  assert.deepEqual(trace([]), plain);
  assert.deepEqual(trace([ring(400, -400)]), plain);
});

test('going round a flare it is not taken for stuck', () => {
  const w = world({ at: { x: -30, z: 0, yaw: 0 } });
  w.rings = [ring(0, 0)];
  const events = [];
  for (let i = 0; i < 400; i++) {
    if (i % 40 === 0) w.noise(20, 0);
    const out = w.brain.tick({ dt: .05, hours: 23.5, creature: { ...w.self, speed: 0 }, player: w.player, beamOnIt: false, reach: 99, rings: w.rings });
    events.push(...out.events);
  }
  assert.notEqual(w.brain.behaviour, 'search', 'a body held at the edge is waiting, not blocked');
});
