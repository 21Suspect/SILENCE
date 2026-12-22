import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const root = new URL('../../../', import.meta.url);
/** The seed is read once on import, so each one is laid out in its own module graph. */
const layout = async seed => JSON.parse((await promisify(execFile)(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', `
  import '${new URL('tests/helpers/register-ts-hooks.mjs', root)}';
  globalThis.location = { search: '?seed=${seed}' };
  const { flareSites } = await import('${new URL('game/sim/world/flare-sites.ts', root)}');
  const { structureClearance, terrainHeightStats, surveyHeightAt } = await import('${new URL('game/sim/world/world.ts', root)}');
  const { coastDistance, lakeDistance } = await import('${new URL('game/sim/world/coastal-geography.ts', root)}');
  const { POI_PLACEMENTS } = await import('${new URL('game/sim/world/world-layout.ts', root)}');
  const sites = flareSites(), tiles = terrainHeightStats().computed;
  console.log(JSON.stringify({ tiles, same: flareSites() === sites, sites: sites.map(s => {
    const home = POI_PLACEMENTS.find(p => p.id === s.place);
    return { ...s, away: Math.hypot(s.x - home.x, s.z - home.z), clear: structureClearance(s.x, s.z), dry: Math.min(coastDistance(s.x, s.z), lakeDistance(s.x, s.z)),
      y: surveyHeightAt(s.x, s.z) };
  }) }));
`], { encoding: 'utf8' })).stdout);

test('five flares on every island, each by its own place, on open dry ground, the same for everyone', async () => {
  const places = new Set(), seeds = [7741, 1842, 3903];
  // Side by side, and the first seed twice over.
  const [again, ...layouts] = await Promise.all([seeds[0], ...seeds].map(layout));
  assert.deepEqual(again.sites, layouts[0].sites, 'the same on the next visit');
  for (const [i, seed] of seeds.entries()) {
    const { sites, tiles, same } = layouts[i];
    assert.equal(sites.length, 5, `seed ${seed}`);
    assert.deepEqual(sites.map(s => s.id), ['f0', 'f1', 'f2', 'f3', 'f4']);
    assert.deepEqual(sites.map(s => s.place), ['relay-hut', 'busstop', 'pumphouse', 'hunter-camp', 'lookout'], `seed ${seed}`);
    for (const s of sites) {
      assert.ok(s.away < 9, `seed ${seed}: ${s.place} flare ${s.away.toFixed(1)} m from it`);
      assert.ok(s.clear >= .2, `seed ${seed}: ${s.place} flare inside a building (${s.clear.toFixed(2)})`);
      assert.ok(s.dry >= 4 && Number.isFinite(s.y), `seed ${seed}: ${s.place} flare in the water`);
      places.add(`${s.x.toFixed(1)},${s.z.toFixed(1)}`);
    }
    assert.equal(tiles, 0, 'no terrain was built to lay them out');
    assert.ok(same);
  }
  assert.ok(places.size > 7, 'the seeds move places, and the flares with them');
});
