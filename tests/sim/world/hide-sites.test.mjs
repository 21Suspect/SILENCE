import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import '../../helpers/register-ts-hooks.mjs';
const { HIDE_KINDS } = await import('../../../game/sim/player/hide.ts');
const assets = (await import('../../../game/data/world-assets.json')).default;

// The world seed is read once on import, so each island is laid out in a process of its own.
const hooks = new URL('../../helpers/register-ts-hooks.mjs', import.meta.url);
const layout = new URL('../../../game/sim/world/world-layout.ts', import.meta.url);
const island = async seed => JSON.parse((await promisify(execFile)(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', `
  import '${hooks}';
  globalThis.location = { search: '?world-v2&seed=${seed}' };
  const L = await import('${layout}');
  console.log(JSON.stringify({ sites: L.HIDE_SITES, placements: L.HIDE_PLACEMENTS, scatter: L.SCATTER_PLACEMENTS.map(p => p.asset),
    pois: L.POI_PLACEMENTS, trails: L.TRAIL_LINES, packet: L.layoutPacket().hides.length }));
`], { maxBuffer: 1 << 26 })).stdout);
const SEEDS = [7741, 1842, 3903];
const islands = await Promise.all(SEEDS.map(island));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toWorld = (p, [lx, lz]) => ({ x: p.x + lx * Math.cos(p.yaw) + lz * Math.sin(p.yaw), z: p.z - lx * Math.sin(p.yaw) + lz * Math.cos(p.yaw) });

test('every island has 10 to 14 hides of all five kinds, apart from one another, one way in each', () => {
  for (const [i, m] of islands.entries()) {
    const seed = SEEDS[i];
    assert.ok(m.sites.length >= 10 && m.sites.length <= 14, `${seed}: ${m.sites.length} hides`);
    assert.equal(new Set(m.sites.map(s => s.id)).size, m.sites.length, `${seed}: unique ids`);
    assert.equal(new Set(m.sites.map(s => s.kind)).size, Object.keys(HIDE_KINDS).length, `${seed}: kinds`);
    assert.equal(m.packet, m.sites.length, `${seed}: workers receive them`);
    for (const a of m.sites) for (const b of m.sites) if (a !== b) assert.ok(dist(a, b) >= 12, `${seed}: ${a.id} beside ${b.id}`);
    for (const s of m.sites) assert.ok(dist(s.stand, s) > dist(s.enter, s), `${seed}: ${s.id} stands beyond the way in`);
  }
});

test('the places the run sends you to have a hide in reach', () => {
  for (const [i, m] of islands.entries()) {
    const near = id => Math.min(...m.sites.map(s => dist(s, m.pois.find(p => p.id === id))));
    for (const id of ['cabin', 'relay-hut', 'pumphouse', 'chapel', 'logging-camp']) assert.ok(near(id) < 30, `${SEEDS[i]}: ${id} ${near(id).toFixed(0)} m`);
    for (const id of ['mine', 'ruin', 'well', 'watertower', 'shrine', 'graves', 'trailhead-board', 'landing-pad']) {
      assert.ok(near(id) < (id === 'trailhead-board' ? 80 : 70),   // the board is read in passing: no errand keeps anyone there
         `${SEEDS[i]}: ${id} ${near(id).toFixed(0)} m`);
    }
  }
});

test('the ways in are clear of walls and paths, and the lockers face their buildings', () => {
  for (const [i, m] of islands.entries()) {
    for (const s of m.sites) {
      for (const p of m.pois) {
        if (!p.footprint || dist(p, s) > 40) continue;
        const c = Math.cos(p.yaw), sn = Math.sin(p.yaw), dx = s.enter.x - p.x, dz = s.enter.z - p.z;
        const lx = dx * c - dz * sn - p.footprint.cx, lz = dx * sn + dz * c - p.footprint.cz;
        assert.ok(Math.abs(lx) > p.footprint.hx || Math.abs(lz) > p.footprint.hz, `${SEEDS[i]}: ${s.id} inside ${p.id}`);
      }
      let gap = Infinity;
      for (const line of m.trails) for (const [x, z] of line) gap = Math.min(gap, Math.hypot(x - s.x, z - s.z));
      assert.ok(gap > HIDE_KINDS[s.kind].halfZ + .5, `${SEEDS[i]}: ${s.id} on a path`);
    }
    for (const [id, building] of [['hide-locker-relay', 'relay-hut'], ['hide-locker-pump', 'pumphouse'], ['hide-locker-camp', 'logging-camp']]) {
      const s = m.sites.find(q => q.id === id), p = m.pois.find(q => q.id === building), door = p.entrance ? toWorld(p, p.entrance) : p;
      assert.ok(s, `${SEEDS[i]}: ${id}`);
      assert.ok((s.enter.x - s.x) * (door.x - s.x) + (s.enter.z - s.z) * (door.z - s.z) > 0, `${SEEDS[i]}: ${id} faces away`);
    }
  }
});

test('a hide goes into the scatter only once its model is listed', () => {
  for (const m of islands) {
    for (const spec of Object.values(HIDE_KINDS)) {
      const built = Object.hasOwn(assets, spec.asset), placed = m.placements.filter(p => p.asset === spec.asset).length;
      assert.equal(m.scatter.filter(a => a === spec.asset).length, built ? placed : 0, spec.asset);
    }
  }
});
