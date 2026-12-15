import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createPebblePocket } = await import('../../../game/sim/player/pebble-pocket.ts');

test('stones are scarce across hikers and the cap belongs to each pocket', () => {
  const p = createPebblePocket(), replica = createPebblePocket();
  assert.equal(p.held('a').length, 0);
  for (const id of ['p1', 'p2', 'p3']) assert.ok(p.take('a', id));
  assert.equal(p.take('a', 'p4'), false);
  assert.equal(p.take('b', 'p1'), false);
  assert.ok(p.take('b', 'p4'));
  const early = p.snapshot();
  replica.restore(JSON.parse(JSON.stringify(early)));
  assert.deepEqual(replica.held('a'), ['p1', 'p2', 'p3']);
  assert.ok(p.toss('a', 'p2', { x: 0, z: 0 }, 5));
  p.leave('a');
  replica.restore(p.snapshot());
  replica.restore(early);
  assert.deepEqual(replica.held('a'), []);
  assert.deepEqual(replica.held('b'), ['p4']);
  assert.equal(replica.taken('p1'), false);
  assert.equal(replica.taken('p2'), true, 'a thrown stone does not return on disconnect');
});

test('one paid throw authorizes one nearby contact for the throwing hiker before it expires', () => {
  const p = createPebblePocket(), at = { x: 10, z: 3 };
  assert.equal(p.toss('a', 'p1', at, 0), false);
  p.take('a', 'p1'); p.take('a', 'p2');
  assert.ok(p.toss('a', 'p1', at, 0));
  assert.equal(p.toss('a', 'p1', at, 1), false);
  assert.equal(p.impact('a', 'p2', at, 100), false);
  assert.equal(p.impact('b', 'p1', at, 100), false);
  assert.equal(p.impact('a', 'p1', { x: 70, z: 3 }, 200), false);
  assert.ok(p.impact('a', 'p1', { x: 20, z: 3 }, 900));
  assert.equal(p.impact('a', 'p1', at, 1000), false);
  assert.equal(p.toss('a', 'p2', at, 1100), false, 'the cooldown begins when the stone lands');
  assert.ok(p.toss('a', 'p2', at, 1600));
  assert.equal(p.impact('a', 'p2', at, 6700), false);
});
