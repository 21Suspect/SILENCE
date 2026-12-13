import test from 'node:test';
import assert from 'node:assert/strict';
import { createPebble } from '../../../game/sim/player/pebble.ts';

function throwTo(solid, dt) {
  const p = createPebble(solid);
  assert.ok(p.toss({ x: 0, y: 1.7, z: 0 }, { x: 1, y: 0, z: 0 }));
  let hit;
  while (p.flying) hit = p.update(dt);
  assert.ok(hit); assert.equal(p.update(.1), undefined);
  assert.ok(p.cooling > 0); p.update(6); assert.equal(p.cooling, 0);
  return hit.x;
}
test('a pebble lands once and the throw is stable across frame rates', () => {
  const x = throwTo(p => p.y < 0, .04);
  assert.ok(x > 13 && x < 16);
  assert.ok(Math.abs(throwTo(p => p.y < 0, 1 / 144) - x) < .07);
});
test('a thin closed door stops the arc', () => {
  const x = throwTo(p => p.x > 3 && p.x < 3.08, .04);
  assert.ok(x > 2.93 && x <= 3);
});
