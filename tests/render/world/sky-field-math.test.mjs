import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { crownDensity, crownRadius, skySeen, CROWNS } = await import('../../../game/render/world/sky-field-math.ts');

const CELLS = 128, EXTENT = 128;   // the island's 2 m cells on a smaller square
/** Trees as far-forest-bake.ts lays them out: x, y, z, yaw, height factor, width, kind, seed. */
const wood = (spacing, species, inside = () => true) => {
  const out = [];
  for (let x = -100; x <= 100; x += spacing) for (let z = -100; z <= 100; z += spacing) if (inside(x, z)) out.push(x, 0, z, 0, 1, 1, species * 2, 0);
  return crownDensity(new Float32Array(out), 8, CELLS, EXTENT);
};
const seen = (d, x, z, h = .3) => skySeen(d, x, z, h, CELLS, EXTENT);

test('open ground sees the whole sky', () => {
  assert.equal(seen(wood(5, 1, () => false), 0, 0), 1);
});

test('a closed spruce wood lets little sky through, and more the higher the eye', () => {
  const d = wood(5, 1), ground = seen(d, 0, 0), mid = seen(d, 0, 0, 7), high = seen(d, 0, 0, 15);
  assert.ok(ground < .35, `ground ${ground}`);
  assert.ok(ground < mid && mid < high && high <= 1, `${ground} ${mid} ${high}`);
});

test('a glade is lighter than the wood round it, and its middle lighter than its edge', () => {
  const d = wood(5, 1, (x, z) => Math.hypot(x, z) > 22);
  assert.ok(seen(d, 0, 0) > seen(d, 18, 0) && seen(d, 18, 0) > seen(d, 50, 0));
});

test('crowns stay between their foot and their top', () => {
  for (let s = 0; s < CROWNS.length; s++) {
    assert.equal(crownRadius(s, 30, 30 * CROWNS[s].base - 1), 0);
    assert.equal(crownRadius(s, 30, 31), 0);
    assert.ok(crownRadius(s, 30, 30 * (CROWNS[s].base + (1 - CROWNS[s].base) * .3)) > 1);
  }
});
