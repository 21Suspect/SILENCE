import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

// The east bank runs alongside the first cascade above this ford. With the
// bank carried across the trail its grade reached 1.71 in a single step.
globalThis.location = { search: '?seed=6' };
const { TRAIL_LINES, LOOP_INDEX, FORDS } = await import('../../../game/sim/world/world-layout.ts');
const { heightAt } = await import('../../../game/sim/world/world.ts');
const { createCollisionWorld, moveCharacter } = await import('../../../game/sim/world/collision.ts');

test('the loop can be walked both ways between the northern ford and the cascade', () => {
  const ford = FORDS.find(f => f.id === 'ford-north'), loop = TRAIL_LINES[LOOP_INDEX];
  const crossing = loop.findIndex(([x, z]) => Math.hypot(x - ford.x, z - ford.z) < 1);
  assert.ok(crossing >= 0);
  const approach = loop.slice(crossing - 25, crossing + 26);
  assert.ok(approach.some(([, z]) => z > 364), 'the walk includes the bank above the falls');
  const empty = createCollisionWorld();
  for (const line of [approach, approach.slice().reverse()]) {
    const [x0, z0] = line[0];
    let p = { x: x0, z: z0, y: heightAt(x0, z0) };
    for (const [x, z] of line.slice(1)) {
      for (let frame = 0; frame < 200; frame++) {
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < .4) break;
        p = moveCharacter(p, .03 * (x - p.x) / d, .03 * (z - p.z) / d, 1.8, heightAt, empty);
      }
      assert.ok(Math.hypot(x - p.x, z - p.z) < .4, `stopped at ${p.x},${p.z}`);
    }
  }
});
