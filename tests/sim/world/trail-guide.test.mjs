import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrailGuide } from '../../../game/sim/world/trail-guide.ts';

function guide(lines) {
  const g = buildTrailGuide(lines, { over: () => true });
  let r = g.next(), yields = 0;
  while (!r.done) { r = g.next(); yields++; }
  assert.ok(yields >= lines.length);
  return r.value;
}

test('the route crosses at a real link, includes both approaches and never draws through the gap', () => {
  const g = guide([[[0, 0], [100, 0]], [[0, 60], [100, 60]], [[65, 0], [65, 60]], [[95, 0], [95, 60]]]);
  const result = g.route({ x: -5, z: 0 }, { x: -5, z: 60 });
  assert.ok(result.points.length > 10);
  assert.ok(result.metres > 180 && result.metres < 216);
  for (const p of result.points.filter(p => p.z > 3 && p.z < 57)) assert.ok(Math.abs(65 - p.x) < 5);
  assert.doesNotThrow(() => JSON.stringify(result));
});

test('nearby, off-sheet and disconnected goals use the bearing alone', () => {
  const g = guide([[[0, 0], [100, 0]], [[0, 120], [100, 120]]]);
  for (const [x, z] of [[0, 120], [25, 0], [700, 0]]) assert.equal(g.route({ x: 0, z: 0 }, { x, z }), undefined);
});


test('a short connecting spur can share the last sample with two otherwise disconnected trails', () => {
  const g = guide([[[0, 0], [100, 0]], [[0, 7], [0, 110]], [[0, 7], [0, 3.5]]]);
  const via = g.route({ x: 90, z: 0 }, { x: 0, z: 95 });
  assert.ok(via.metres < 195 && via.metres > 170);
});
