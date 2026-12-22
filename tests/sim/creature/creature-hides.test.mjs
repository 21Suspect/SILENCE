import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';
const { world, dist } = await import('../../helpers/creature-world.mjs');
const { HIDE } = await import('../../../game/sim/player/hide.ts');
const { NOISE } = await import('../../../game/sim/noise/noise-scale.ts');

// One hide 30 m east, its way in facing south (+z); the hiker 'a' gets in from the stand in front of it.
const HIDE_A = { id: 'hide-a', x: 30, z: 0, stand: { x: 30, z: 3.1 } };
const FAR = { id: 'hide-far', x: 30, z: 30, stand: { x: 30, z: 33 } };
const ENTER = { x: 30, z: 1.5 };

/** A creature at `at` with the hides; `getIn` puts the hiker in one, making its noise, as the engine does. */
function night({ at = { x: 0, z: 0, yaw: 0 }, hides = [HIDE_A, FAR] } = {}) {
  const w = world({ at, hides });
  w.player = { x: ENTER.x, z: ENTER.z, hiker: 'a' };
  const log = [];
  const run = seconds => {
    const r = w.run(seconds);
    for (const e of r.events) log.push(e);
    return r;
  };
  const getIn = (loudness, id = 'hide-a') => {
    w.state.hidden = [{ hiker: 'a', hide: id }];
    w.player = { x: ENTER.x, z: ENTER.z, hiker: 'a', hidden: id };
    w.brain.hear({ loudness, source: 'hide', x: ENTER.x, z: ENTER.z, hiker: 'a' });
  };
  const getOut = () => { w.state.hidden = []; w.player = { x: ENTER.x, z: ENTER.z, hiker: 'a' }; };
  const creak = () => w.brain.hear({ loudness: NOISE.creak, source: 'creak', x: ENTER.x, z: ENTER.z, hiker: 'a' });
  const count = type => log.filter(e => e.type === type).length;
  return { w, run, getIn, getOut, creak, log, count, get brain() { return w.brain; } };
}

test('unheard, a hidden hiker is safe even while it searches right past them and listens at the hide', () => {
  const n = night();
  n.run(.5);
  n.getIn(NOISE.hideQuiet);
  n.run(1);
  // Somebody else's stone close by brings it over to search; the hide is the nearest to that sound.
  n.brain.hear({ loudness: NOISE.alarm, source: 'stone', x: 33, z: 2 });
  const r = n.run(40);
  assert.ok(r.behaviours.includes('search'), r.behaviours.join(' '));
  assert.ok(!r.behaviours.includes('pry') && !r.behaviours.includes('strike'));
  assert.equal(n.count('strike'), 0);
  assert.ok(n.log.some(e => e.type === 'clicks'));
});

test('a search goes to the hide near the sound, stops there and listens', () => {
  const n = night({ at: { x: 20, z: 10, yaw: 0 } });
  n.run(.5);
  n.brain.hear({ loudness: NOISE.alarm, source: 'stone', x: 36, z: 6 });
  let atHide = 0;
  for (let i = 0; i < 400; i++) {
    const out = n.w.step();
    if (out.behaviour === 'search' && out.intent.speed === 0 && dist(n.w.self, HIDE_A) < 4.5) atHide += .05;
  }
  assert.ok(atHide >= HIDE.listen - .1, `listened ${atHide.toFixed(1)} s at the hide`);
});

test('heard going in from close by: it comes, claws for the warning, then takes them', () => {
  const n = night({ at: { x: 20, z: 0, yaw: 0 } });
  n.run(.5);
  n.getIn(NOISE.hide);
  let clawedAt, takenAt, t = 0;
  for (let i = 0; i < 400 && takenAt === undefined; i++) {
    const out = n.w.step(); t += .05;
    if (i === 0) assert.equal(out.behaviour, 'pry');
    if (clawedAt === undefined && out.events.some(e => e.type === 'doorTell' && e.door === 'hide-a')) clawedAt = t;
    if (out.events.some(e => e.type === 'strike')) takenAt = t;
  }
  assert.ok(clawedAt !== undefined && takenAt !== undefined, 'taken');
  assert.ok(takenAt - clawedAt >= HIDE.warning - .1 && takenAt - clawedAt < HIDE.warning + .5, `warning ${(takenAt - clawedAt).toFixed(2)} s`);
  assert.equal(n.brain.cause, 'hide');
});

test('getting out during the warning leaves the claws nothing', () => {
  const n = night({ at: { x: 24, z: 2, yaw: 0 } });
  n.run(.5); n.getIn(NOISE.hide);
  let warned = false;
  for (let i = 0; i < 200 && !warned; i++) warned = n.w.step().events.some(e => e.type === 'warning');
  assert.ok(warned);
  n.getOut();
  // Away from it at once, so only the claws could have had them.
  n.w.player = { x: 60, z: 40, hiker: 'a' };
  const r = n.run(8);
  assert.ok(!r.behaviours.includes('strike'));
  assert.ok(r.behaviours.includes('search'));
});

test('slipping in quietly beyond five metres is not heard', () => {
  const n = night({ at: { x: 22, z: 0, yaw: 0 } });
  n.run(.5);
  n.getIn(NOISE.hideQuiet);
  const r = n.run(10);
  assert.ok(!r.behaviours.includes('pry'), r.behaviours.join(' '));
});

test('a quiet entry is still known if it heard their steps a moment before', () => {
  const n = night({ at: { x: 22, z: 0, yaw: 0 } });
  n.run(.5);
  n.brain.hear({ loudness: NOISE.walkStep, source: 'footstep', x: ENTER.x, z: ENTER.z, hiker: 'a' });
  n.run(.5);
  n.getIn(NOISE.hideQuiet);
  n.w.step({ move: false });
  assert.equal(n.brain.behaviour, 'pry');
});

test('a creak from close by brings its claws; it listens and forgives six still seconds', () => {
  const n = night({ at: { x: 25, z: 2, yaw: 0 } });
  n.run(.5);
  n.getIn(NOISE.hideQuiet);
  n.run(2);
  assert.ok(!n.log.some(e => e.type === 'behaviour' && e.to === 'pry'), 'not yet');
  n.creak();
  let out = n.w.step();
  assert.equal(out.behaviour, 'pry');
  let scratches = 0, forgivenAt, t = 0;
  for (let i = 0; i < 240 && forgivenAt === undefined; i++) {
    out = n.w.step(); t += .05;
    scratches += out.events.filter(e => e.type === 'doorTell').length;
    assert.ok(!out.events.some(e => e.type === 'strike' || e.type === 'warning'));
    if (out.behaviour !== 'pry') forgivenAt = t;
  }
  assert.ok(scratches >= 1);
  assert.ok(Math.abs(forgivenAt - HIDE.forgive) < .3, `forgiven at ${forgivenAt}`);
  assert.equal(out.behaviour, 'search');
});

test('a second creak before it gives up takes them', () => {
  const n = night({ at: { x: 25, z: 2, yaw: 0 } });
  n.run(.5); n.getIn(NOISE.hideQuiet); n.run(2);
  n.creak(); n.run(3);
  n.creak();
  const r = n.run(6);
  assert.ok(r.behaviours.includes('strike'), r.behaviours.join(' '));
  assert.equal(n.brain.cause, 'creak');
});

test('a creak from beyond six metres is not heard', () => {
  const n = night({ at: { x: 30, z: 9, yaw: 0 } });
  n.run(.2); n.getIn(NOISE.hideQuiet, 'hide-a'); n.w.self.z = 9;
  n.creak();
  const out = n.w.step({ move: false });
  assert.notEqual(out.behaviour, 'pry');
});

test('a louder noise elsewhere draws its claws off the hide', () => {
  const n = night({ at: { x: 24, z: 2, yaw: 0 } });
  n.run(.5); n.getIn(NOISE.hide); n.run(1);
  assert.equal(n.brain.behaviour, 'pry');
  n.brain.hear({ loudness: NOISE.bell, source: 'bell', x: 0, z: 30 });
  const r = n.run(8);
  assert.ok(!r.behaviours.includes('strike'), r.behaviours.join(' '));
  assert.equal(n.brain.quarry, undefined);
});

test('a hide used twice while it hunted is checked first, even past a nearer one', () => {
  const near = { id: 'near', x: 0, z: 40, stand: { x: 0, z: 43 } };
  const n = night({ at: { x: 0, z: 0, yaw: 0 }, hides: [HIDE_A, near] });
  n.run(.2);
  n.brain.hear({ loudness: NOISE.alarm, source: 'stone', x: 40, z: -40 });
  n.run(1);
  for (let i = 0; i < 2; i++) { n.w.state.hidden = [{ hiker: 'a', hide: 'hide-a' }]; n.w.step(); n.w.state.hidden = []; n.w.step(); }
  // The sound is by the other hide, but within reach of the learned one.
  n.brain.hear({ loudness: NOISE.alarm, source: 'stone', x: 6, z: 30 });
  for (let i = 0; i < 1200 && n.brain.behaviour !== 'search'; i++) n.w.step();
  assert.equal(n.brain.inspect().checking, 'hide-a');
});

test('without hides nothing changes: a hidden flag is ignored and it takes them as before', () => {
  const run = hidden => {
    const w = world({ at: { x: 0, z: 0, yaw: 0 } });
    w.player = { x: 6, z: 0, hiker: 'a', ...(hidden ? { hidden: 'hide-a' } : {}) };
    if (hidden) w.state.hidden = [{ hiker: 'a', hide: 'hide-a' }];
    const trail = [];
    for (let i = 0; i < 300; i++) {
      if (i % 10 === 0 && i < 100) w.brain.hear({ loudness: NOISE.walkStep, source: 'footstep', x: 6, z: 0, hiker: 'a' });
      const out = w.step();
      trail.push([out.behaviour, out.intent.speed, w.self.x.toFixed(3), w.self.z.toFixed(3)].join());
    }
    return trail;
  };
  const plain = run(false);
  assert.deepEqual(run(true), plain);
  assert.ok(plain.some(s => s.startsWith('strike')));
});
