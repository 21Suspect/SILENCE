import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createStemSway, stemProfile, stemContact, stemFrequency, stemSpread, hikersAbout, SWAY } = await import('../../../game/sim/world/stem-sway.ts');

const sapling = { x: 0, y: 0, z: 0, height: 1.5, radius: .018, reach: .8 };
const tall = { x: 0, y: 0, z: 0, height: 7, radius: .06, reach: 1.6 };
const thinTree = { x: 0, y: 0, z: 0, height: 11, radius: .09, reach: .09, standing: true };
const world = stems => (x, z, r, into) => { for (const s of stems) if (Math.hypot(s.x - x, s.z - z) < r) into.push(s); };
const body = .24;

/** Walks from (x0, z) toward +x at `speed` for `seconds`, then stands; records the stem's bend every frame. */
function walk(stem, { x0 = -1.5, z = .08, speed = 1.8, seconds = 3, stop = Infinity, fps = 60, calm = false, id = 'me', after = 0 } = {}) {
  const sway = createStemSway(world([stem])), rows = [], brushes = [];
  for (let frame = 0; frame <= (seconds + after) * fps; frame++) {
    const t = frame / fps, x = Math.min(stop, x0 + speed * Math.min(t, seconds));
    // Past `seconds` the walker is gone to the far side, leaving the stem to itself.
    const at = t > seconds ? [] : [{ id, x, y: 0, z }];
    brushes.push(...sway.step(1 / fps, at, calm));
    const b = sway.bends(x, z, 16)[0];
    rows.push({ t, x, z, dx: b?.dx ?? 0, dz: b?.dz ?? 0, qx: b?.qx ?? 0, qz: b?.qz ?? 0, size: sway.size });
  }
  return { rows, brushes, sway };
}
const most = rows => Math.max(...rows.map(r => Math.hypot(r.dx, r.dz)));

test('the bend is nothing at the foot, the push at the hip and more above, without a kink or runaway top', () => {
  assert.equal(stemProfile(0, 1.1, 2), 0);
  assert.ok(Math.abs(stemProfile(1.1, 1.1, 2) - 1) < 1e-9);
  assert.ok(Math.abs(stemProfile(1.1001, 1.1, 2) - stemProfile(1.0999, 1.1, 2)) < .001, 'continuous');
  let last = 0;
  for (let h = 0; h < 12; h += .1) { const s = stemProfile(h, 1.1, 2); assert.ok(s >= last && s < 3.001, `${h}: ${s}`); last = s; }
  assert.ok(stemProfile(.3, 1.1, 2) < .15, 'stiff low down');
  assert.ok(stemContact(1.5) < 1.1 && stemContact(7) === 1.1);
  assert.ok(stemFrequency(1.5) > 1.6 && stemFrequency(7) < .7, `${stemFrequency(1.5)} ${stemFrequency(7)}`);
  assert.ok(stemSpread(thinTree) <= 1, 'a standing tree only nods');
});

test('a sapling met by the body leans out of its way, stays out while the body is there, and never crosses the chest', () => {
  // Walks up to it and stands against it.
  const { rows, brushes } = walk(sapling, { stop: -.1, seconds: 3, speed: 1.8 });
  for (const r of rows) {
    const d = Math.hypot(r.dx - r.x, r.dz - r.z);
    if (r.t > .1) assert.ok(d > body + sapling.radius - .03, `stem at ${d.toFixed(3)} m from the walker's middle at ${r.t.toFixed(2)} s`);
  }
  const end = rows.at(-1);
  assert.ok(Math.hypot(end.dx, end.dz) > .1, 'still held over after standing there for a second and a half');
  assert.ok(Math.hypot(end.qx - end.dx, end.qz - end.dz) < .01, 'the upper stem has caught up');
  assert.equal(brushes.length, 1, 'one sound for one meeting');
  assert.ok(brushes[0].strength > 0 && brushes[0].strength < 1 && Math.abs(brushes[0].y - stemContact(1.5)) < 1e-9);
});

test('left alone it swings back past upright once or twice, smaller each time, and rests with no state at all', () => {
  const { rows } = walk(sapling, { stop: -.1, seconds: 1.5, after: 2.5 });
  const gone = rows.filter(r => r.t > 1.5);
  const from = rows.filter(r => r.t <= 1.5).at(-1), length = Math.hypot(from.dx, from.dz);
  const along = gone.map(r => (r.dx * from.dx + r.dz * from.dz) / length);
  const crossings = along.filter((v, i) => i && Math.abs(v) + Math.abs(along[i - 1]) > .006 && Math.sign(v) !== Math.sign(along[i - 1])).length;
  assert.ok(crossings >= 1 && crossings <= 4, `${crossings} crossings`);
  const back = Math.min(...along);
  assert.ok(back < -.01 && back > -length * .6, `overshoot ${back.toFixed(3)} of ${length.toFixed(3)}`);
  const first = gone.find((r, i) => along[i] <= 0);
  assert.ok(first.t - 1.5 < .4, `whips back in ${(first.t - 1.5).toFixed(2)} s`);
  const rest = gone.find(r => r.size === 0);
  assert.ok(rest && rest.t - 1.5 < 2, `at rest after ${rest && (rest.t - 1.5).toFixed(2)} s`);
  // The upper part trails behind the hip on the way back.
  const early = gone.find(r => r.t > 1.58);
  assert.ok(Math.hypot(early.qx, early.qz) > Math.hypot(early.dx, early.dz), 'crown lags');
});

test('a tall young tree sways more slowly and moves less at the hip than a sapling', () => {
  const small = walk(sapling, { z: .02, stop: -.05, seconds: 1.5, after: 4 }), big = walk(tall, { z: .02, stop: -.05, seconds: 1.5, after: 4 });
  const hip = r => Math.hypot(r.dx, r.dz);
  const held = rows => hip(rows.rows.filter(r => r.t <= 1.5).at(-1));
  assert.ok(held(big) < held(small) * 1.25, `${held(big)} ${held(small)}`);
  const crossed = rows => {
    const from = rows.rows.filter(r => r.t <= 1.5).at(-1);
    return rows.rows.find(r => r.t > 1.5 && r.dx * from.dx + r.dz * from.dz <= 0).t - 1.5;
  };
  assert.ok(crossed(big) > crossed(small) * 2, `${crossed(big)} ${crossed(small)}`);
});

test('the swing does not depend on the frame rate', () => {
  const at = fps => walk(sapling, { z: .15, fps, speed: 1.8, seconds: 1.5, after: 1 });
  const slow = at(30), fast = at(144);
  assert.ok(Math.abs(most(slow.rows) - most(fast.rows)) < .03, `${most(slow.rows)} ${most(fast.rows)}`);
  for (const t of [.6, .8, 1, 1.6, 1.9]) {
    const a = slow.rows.find(r => r.t >= t - 1e-9), b = fast.rows.find(r => r.t >= t - 1e-9);
    assert.ok(Math.hypot(a.dx - b.dx, a.dz - b.dz) < .06, `at ${t}: ${a.dx},${a.dz} vs ${b.dx},${b.dz}`);
  }
});

test('running straight at a stem, it slides off one side without a jump', () => {
  for (const z of [0, .02, -.02, .2]) for (const speed of [1.8, 5.6]) {
    const { rows } = walk(sapling, { z, speed, seconds: 3 / speed, x0: -1.5, fps: 60 });
    let last = rows[0];
    for (const r of rows) {
      assert.ok(Math.hypot(r.dx - last.dx, r.dz - last.dz) <= SWAY.speed / 60 + 1e-6, `jump at z ${z}, ${speed} m/s`);
      last = r;
    }
    // Pushed to the side it already stood on (the walker's line is z, the stem at 0).
    const beside = rows.find(r => r.x >= 0);
    if (z) assert.ok(Math.sign(beside.dz) === -Math.sign(z), `z ${z}: ${beside.dz}`);
    else assert.ok(Math.abs(beside.dz) > .12, 'dead centre still goes to a side');
  }
});

test('running is a harder push than walking', () => {
  const after = speed => walk(sapling, { z: .12, speed, x0: -1.5, seconds: 3 / speed, after: 1.5 });
  const walkRows = after(1.8), runRows = after(5.6);
  // How far past upright it swings back once the body has gone by.
  const back = ({ rows }) => {
    const peak = rows.reduce((a, r) => Math.hypot(r.dx, r.dz) > Math.hypot(a.dx, a.dz) ? r : a), length = Math.hypot(peak.dx, peak.dz);
    return -Math.min(...rows.filter(r => r.t > peak.t).map(r => (r.dx * peak.dx + r.dz * peak.dz) / length));
  };
  assert.ok(most(runRows.rows) > .12);
  assert.ok(back(runRows) > back(walkRows), `${back(runRows)} ${back(walkRows)}`);
  assert.ok(runRows.brushes[0].strength > walkRows.brushes[0].strength);
});

test('passing through the crown only stirs it, about a fifth as much as meeting the stem; standing in it does nothing', () => {
  const hit = walk(tall, { z: .05 }), stir = walk(tall, { z: .9 });
  assert.ok(most(stir.rows) > .003, `${most(stir.rows)}`);
  assert.ok(most(stir.rows) < most(hit.rows) * .28, `${most(stir.rows)} of ${most(hit.rows)}`);
  const outer = walk(tall, { z: 1.5 });
  assert.ok(most(outer.rows) < .008, `outer twigs ${most(outer.rows)}`);
  const sway = createStemSway(world([tall]));
  for (let i = 0; i < 120; i++) sway.step(1 / 60, [{ id: 'me', x: .9, y: 0, z: 0 }]);
  assert.equal(sway.size, 0);
  assert.equal(sway.bends(0, 0, 16).length, 0);
  assert.equal(sway.moving, false);
});

test('a standing thin tree gives way enough to clear the walker, its top only nods', () => {
  const { rows } = walk(thinTree, { z: .03, x0: -1.2, speed: 1.8, seconds: 1.6 });
  const beside = rows.find(r => r.x >= 0), push = Math.hypot(beside.dx, beside.dz);
  assert.ok(push > .2 && push < .4, `${push}`);
  // At the eye (1.69 m) the bark is well clear of the walker's middle; the top goes twice the hip, no further.
  assert.ok(Math.abs(beside.dz) * stemProfile(1.69, 1.1, 1) - .09 > .15);
  assert.ok(most(rows) * stemProfile(11, 1.1, 1) < .85);
});

test('a bush is one drawing, so it only shifts', () => {
  const bush = { x: 0, y: 0, z: 0, height: 1.1, radius: .08, reach: 1, bush: true };
  for (const speed of [1.8, 5.6]) {
    const { rows } = walk(bush, { z: .02, speed, x0: -1.5, seconds: 3 / speed });
    assert.ok(most(rows) > .1 && most(rows) < .27, `${most(rows)}`);
    // At its own height it tips by under 20 degrees.
    assert.ok(Math.atan(most(rows) * stemProfile(1.1, stemContact(1.1), stemSpread(bush)) / 1.1) < .35);
  }
});

test('nothing moves for a hiker above or far from the stem, and reduced motion neither bounces nor trails', () => {
  const sway = createStemSway(world([sapling]));
  for (let i = 0; i < 60; i++) sway.step(1 / 60, [{ id: 'me', x: -.6 + i * .02, y: 4, z: 0 }]);
  assert.equal(sway.size, 0, 'on a bridge over it');
  for (let i = 0; i < 60; i++) sway.step(1 / 60, [{ id: 'me', x: 9 + i * .03, y: 0, z: 0 }]);
  assert.equal(sway.size, 0);
  const calm = walk(sapling, { stop: -.1, seconds: 1.5, after: 2, calm: true });
  const from = calm.rows.filter(r => r.t <= 1.5).at(-1);
  for (const r of calm.rows.filter(q => q.t > 1.5)) {
    assert.ok(r.dx * from.dx + r.dz * from.dz > -.002, 'no overshoot');
    if (r.size) assert.ok(Math.hypot(r.qx - r.dx, r.qz - r.dz) < 1e-9, 'no lag');
  }
});

test('the bends drawn are the largest and nearest, and every hiker of the crew counts but the hidden', () => {
  const stems = Array.from({ length: 40 }, (_, i) => ({ ...sapling, x: (i % 8) * 3, z: Math.floor(i / 8) * 3 }));
  const sway = createStemSway(world(stems));
  const walkers = stems.map((s, i) => ({ id: `p${i}`, x: s.x - .15, y: 0, z: s.z }));
  for (let i = 0; i < 20; i++) sway.step(1 / 60, walkers);
  assert.equal(sway.size, 40);
  const drawn = sway.bends(0, 0, 16);
  assert.equal(drawn.length, 16);
  assert.ok(drawn.some(b => b.x === 0 && b.z === 0));
  const others = new Map([['b', { x: 1, y: 0, z: 2, crouch: true }], ['c', { x: 3, y: 0, z: 4, bike: true }], ['me', { x: 9, y: 0, z: 9 }]]);
  const crew = hikersAbout('me', { x: 0, y: 0, z: 0, crouch: false }, others, [{ hiker: 'b' }]);
  assert.deepEqual(crew.map(w => [w.id, w.remote, w.body]), [['me', false, .24], ['c', true, .3]]);
  assert.deepEqual(hikersAbout('me', undefined), []);
});
