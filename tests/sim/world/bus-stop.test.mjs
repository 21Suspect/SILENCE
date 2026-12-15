import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

// Here the lake path used to take a shortcut through the shelter's back wall.
globalThis.location = { search: '?seed=1' };
const { POI_PLACEMENTS, TRAIL_LINES, placeLocal } = await import('../../../game/sim/world/world-layout.ts');
const { roadNearest } = await import('../../../game/sim/world/road-geometry.ts');
const { roadGradeAt } = await import('../../../game/sim/world/road-grade.ts');
const { heightAt } = await import('../../../game/sim/world/world.ts');
const { solidContact } = await import('../../../game/sim/world/collision.ts');
const { seatPlacement, worldColliders } = await import('../../../game/render/props/pois.ts');
const { busstop: asset } = (await import('../../../game/data/world-assets.json')).default;

test('the bus stop faces the graded road and nearby paths clear the shelter', () => {
  const stop = POI_PLACEMENTS.find(p => p.id === 'busstop');
  const foot = roadNearest(stop.x, stop.z);
  const [ex, ez] = placeLocal(stop, ...stop.entrance);
  assert.ok(Math.hypot(ex - foot.x, ez - foot.z) < Math.abs(foot.across));
  assert.ok(Math.abs(heightAt(stop.x, stop.z) - roadGradeAt(foot.u)) < .05);
  assert.ok(TRAIL_LINES.some(line => Math.hypot(line.at(-1)[0] - ex, line.at(-1)[1] - ez) < .01));

  const seat = seatPlacement(asset, stop, heightAt);
  const solids = worldColliders(asset, seat.placement, seat.ground, seat.quaternion);
  assert.ok(solids.some(c => c.tag === 'shelter wall'));
  for (const [i, line] of TRAIL_LINES.entries()) {
    for (let k = 1; k < line.length; k++) {
      const [x, z] = line[k - 1], [u, v] = line[k];
      const length = Math.hypot(u - x, v - z);
      if (Math.hypot(x - stop.x, z - stop.z) > length + 4) continue;
      const steps = Math.max(1, Math.ceil(length / .1));
      for (let j = 0; j <= steps; j++) for (const c of solids) {
        const contact = solidContact(c, x + (u - x) * j / steps, z + (v - z) * j / steps, .5);
        assert.ok(contact.depth <= 0, `trail ${i} crosses the ${c.tag}`);
      }
    }
  }
});
