import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

// The road, chapel and river leave very few clearings here. The first
// spacing pass found none and used to put the fold beyond the mountains.
globalThis.location = { search: '?seed=1842' };
const { POI_PLACEMENTS, TRAIL_LINES, LOOP_INDEX } = await import('../../../game/sim/world/world-layout.ts');
const { heightAt } = await import('../../../game/sim/world/world.ts');
const { sideChannelOffset } = await import('../../../game/sim/world/world-noise.ts');

test('the fold and hide stay together in the southeast when sites are crowded', () => {
  const fold = POI_PLACEMENTS.find(p => p.id === 'fold'), hide = POI_PLACEMENTS.find(p => p.id === 'hide');
  assert.ok(fold.x > 0 && fold.z < 0 && hide.x > fold.x && hide.z < 0);
  assert.ok(Math.hypot(fold.x - hide.x, fold.z - hide.z) < 200);
});

test('the upper loop stays walkable where it skirts the head of the tributary', () => {
  let checked = 0;
  for (const [x, z] of TRAIL_LINES[LOOP_INDEX]) {
    if (z < 345 || sideChannelOffset(x, z) > 25) continue;
    const gx = heightAt(x + .35, z) - heightAt(x - .35, z);
    const gz = heightAt(x, z + .35) - heightAt(x, z - .35);
    assert.ok(Math.hypot(gx, gz) / .7 < .95, `steep bank at ${x},${z}`);
    checked++;
  }
  assert.ok(checked > 0);
});
