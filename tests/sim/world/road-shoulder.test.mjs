import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

// The relay stands above the west road on this island. Its pad reaches the verge.
globalThis.location = { search: '?seed=2' };
const { heightAt, roadZ, rawHeight } = await import('../../../game/sim/world/world.ts');
const { roadFoot } = await import('../../../game/sim/world/world-noise.ts');
const { createCollisionWorld, moveCharacter } = await import('../../../game/sim/world/collision.ts');
const { LEG_FROM } = await import('../../../game/sim/world/road-plan.ts');
const { TRAIL_LINES, LOOP_INDEX } = await import('../../../game/sim/world/world-layout.ts');
const grade = (x, z) => Math.hypot(heightAt(x + .35, z) - heightAt(x - .35, z), heightAt(x, z + .35) - heightAt(x, z - .35)) / .7;

test('skipping the edge noise of distant pads preserves the exact terrain vertices', () => {
  // A transect across the relay site and the shoulder, then either side of the pad rejection radius.
  for (const [x, z, y] of [[-154, -128, 13.825910568237305], [-173, -130, 13.634958267211914], [-144, -112, 11.679121017456055],
    [-159, -111, 11.327971458435059], [-205, -128, 8.929631233215332], [-206, -128, 8.577696800231934]]) {
    assert.equal(Math.fround(rawHeight(x, z)), y);
  }
});

test('a hiker can leave the road directly for the relay without snagging on its raised yard', () => {
  const empty = createCollisionWorld();
  // These were the three blocked approaches in an escape run. The empty collider set isolates the actual ground.
  for (const [x, z] of [[-144.27, -111.54], [-132.76, -109.57], [-129.31, -108.81]]) {
    const foot = roadFoot(x, z, {}), d = Math.hypot(x - foot.x, z - foot.z);
    const nx = (x - foot.x) / d, nz = (z - foot.z) / d;
    let hiker = { x: foot.x, z: foot.z, y: heightAt(foot.x, foot.z) }, peak = 0;
    for (let step = 0; step < 120; step++) {
      peak = Math.max(peak, grade(hiker.x, hiker.z));
      hiker = moveCharacter(hiker, nx * .1, nz * .1, 1.8, heightAt, empty);
    }
    assert.ok(peak < .8, `grade ${peak} crossing the verge at ${x},${z}`);
    assert.ok(Math.hypot(hiker.x - foot.x - 12 * nx, hiker.z - foot.z - 12 * nz) < .01);
  }
});

test('the first few metres of road past the valley join have no step in either direction', () => {
  for (const side of [-1, 1]) for (let i = 0; i <= 10; i += .25) {
    const x = side * (LEG_FROM + i);
    assert.ok(grade(x, roadZ(x)) < .12, `steep join at x=${x}`);
  }
});

test('where a cutting becomes an embankment the soft shoulder stays continuous', () => {
  for (const [x, z] of [[133.776, -56.729], [-19.794, -89.85], [-2.868, -75.418]]) {
    assert.ok(grade(x, z) < .4, `ledge on the verge at ${x},${z}`);
  }
});

test('the entire hiking loop is walkable back uphill as well as downhill', () => {
  const empty = createCollisionWorld();
  // The inlet now covers the old bank. Follow the generated circuit in both
  // directions so shifting a bend or a crossing cannot retire this check.
  const loop = TRAIL_LINES[LOOP_INDEX];
  assert.ok(loop.length > 500);
  for (const line of [loop, [...loop].reverse()]) {
    const [x0, z0] = line[0];
    let p = { x: x0, z: z0, y: heightAt(x0, z0) };
    for (const [x, z] of line.slice(1)) {
      for (let frame = 0; frame < 200; frame++) {
        const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
        if (d < .4) break;
        p = moveCharacter(p, .03 * dx / d, .03 * dz / d, 1.8, heightAt, empty);
      }
      assert.ok(Math.hypot(x - p.x, z - p.z) < .4, `stopped on the loop at ${p.x},${p.z}`);
    }
  }
});
