import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const { boxesTouch, placeLabels } = await import('../../../game/sim/world/map-shapes.ts');

test('survey names favour open ground at the same size and distance', () => {
  const site = { id: 'cabin', cx: 100, cy: 100, r: 14, must: true, w: 60, h: 14 };
  const area = [0, 0, 200, 200], road = [110, 0, 192, 200];
  const ordinary = placeLabels([site], [], area).get(site.id);
  assert.ok(boxesTouch(ordinary.box, road));
  const open = placeLabels([site], [], area, 3, undefined, 42,
    box => boxesTouch(box, road) ? 1 : 0).get(site.id);
  assert.ok(open.clear && !open.leader && !boxesTouch(open.box, road));
  assert.equal(open.v, 0);
});

test('a route preference cannot trump an occupied site or force a distant leader', () => {
  const site = { id: 'cabin', cx: 100, cy: 100, r: 14, must: true, w: 60, h: 14 };
  const area = [0, 0, 200, 200], blocked = [0, 0, 110, 200];
  const open = placeLabels([site], [blocked], area, 3, undefined, 42,
    box => box[0] > 110 ? 10000 : 0).get(site.id);
  assert.ok(open.clear && !open.leader && !boxesTouch(open.box, blocked));
});
