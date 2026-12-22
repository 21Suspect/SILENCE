/**
 * Checks one island's finger posts against the walked lines themselves, on a graph built here (a metre apart, nothing shared with
 * the planner's). The seed is read from location.search while the layout loads, so each seed needs a test file (a process) of its own.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import './register-ts-hooks.mjs';

const degrees = r => r * 180 / Math.PI;
const between = (ax, az, bx, bz) => degrees(Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz)));

export async function checkSignposts(seed) {
  globalThis.location = { search: `?seed=${seed}` };
  const layout = await import('../../game/sim/world/world-layout');
  const { PLACES } = await import('../../game/sim/world/places');
  const { MAIN_PATH, SKIFF } = await import('../../game/sim/world/field-sites');
  const { riverX } = await import('../../game/sim/world/world-noise');
  const { islandSignposts, boardLabel } = await import('../../game/sim/world/signposts');
  const { GLYPHS } = await import('../../game/render/props/signpost-lettering');
  const posts = islandSignposts();

  const points = [], cells = new Map(), edges = [];
  const key = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  const near = (x, z, radius) => {
    const out = [];
    for (let i = Math.floor((x - radius) / 4); i <= Math.floor((x + radius) / 4); i++)
      for (let j = Math.floor((z - radius) / 4); j <= Math.floor((z + radius) / 4); j++)
        for (const n of cells.get(`${i},${j}`) ?? []) if (Math.hypot(points[n][0] - x, points[n][1] - z) <= radius) out.push(n);
    return out;
  };
  const add = (x, z) => {
    const n = points.push([x, z]) - 1, k = key(x, z);
    edges.push([]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(n);
    return n;
  };
  const lines = [...layout.TRAIL_LINES, MAIN_PATH, layout.roadLine(2.5), [[riverX(-35) - 12, -35], [riverX(-35) + 12, -35]], [MAIN_PATH[0], [SKIFF.x, SKIFF.z]]];
  for (const line of lines) {
    let last;
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i], parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let s = i === 1 ? 0 : 1; s <= parts; s++) {
        const node = add(ax + (bx - ax) * s / parts, az + (bz - az) * s / parts);
        if (last !== undefined) { edges[node].push(last); edges[last].push(node); }
        last = node;
      }
    }
  }
  points.forEach(([x, z], n) => { for (const m of near(x, z, 3)) if (m !== n && !edges[n].includes(m)) { edges[n].push(m); edges[m].push(n); } });
  const length = (a, b) => Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
  /** Metres from the start nodes to the first node `arrived` accepts, never entering a blocked one. */
  function walk(starts, arrived, blocked = () => false) {
    const best = new Map(starts.map(([n, d]) => [n, d])), heap = [...starts.map(([n, d]) => [d, n])].sort((a, b) => a[0] - b[0]);
    while (heap.length) {
      const [d, n] = heap.shift();
      if (d > best.get(n)) continue;
      if (arrived(n)) return d;
      for (const m of edges[n]) {
        const total = d + length(n, m);
        if (total >= (best.get(m) ?? Infinity) || blocked(m)) continue;
        best.set(m, total);
        let lo = 0, hi = heap.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (heap[mid][0] < total) lo = mid + 1; else hi = mid; }
        heap.splice(lo, 0, [total, m]);
      }
    }
    return Infinity;
  }
  const target = id => {
    const place = PLACES.find(p => p.id === id), poi = layout.POI_PLACEMENTS.find(p => p.id === id);
    if (poi?.entrance) { const [x, z] = layout.placeLocal(poi, ...poi.entrance); return { x, z, reach: 3, name: place.name }; }
    return { x: place.x, z: place.z, reach: id === 'boat' ? 4 : 8, name: place.name };
  };
  const centre = post => {
    const at = post.replaces.map(id => layout.JUNCTIONS[Number(id.slice(5))]);
    return [at.reduce((n, p) => n + p.x, 0) / at.length, at.reduce((n, p) => n + p.z, 0) / at.length];
  };

  test(`seed ${seed}: posts stand at junction waymarks with one to four clearly separate arms and no name twice`, () => {
    assert.ok(posts.length >= 20, `only ${posts.length} posts`);
    const marks = new Map(layout.SCATTER_PLACEMENTS.filter(p => p.asset === 'trailmarker').map(p => [p.id, p]));
    const replaced = posts.flatMap(p => p.replaces);
    assert.equal(new Set(replaced).size, replaced.length, 'a waymark is replaced once');
    for (const post of posts) {
      const mark = marks.get(post.id);
      assert.ok(mark && mark.x === post.x && mark.z === post.z, `${post.id} stands where its waymark did`);
      assert.ok(post.arms.length >= 1 && post.arms.length <= 4, post.id);
      assert.equal(new Set(post.arms.map(a => a.place)).size, post.arms.length, `${post.id} names a place twice`);
      for (const [i, a] of post.arms.entries()) {
        assert.ok(Math.abs(Math.hypot(a.dx, a.dz) - 1) < 1e-9);
        assert.equal(a.label, boardLabel(target(a.place).name));
        for (const char of a.label) assert.ok(char === ' ' || GLYPHS[char], `no glyph for ${char}`);
        assert.ok(a.metres >= 10 && a.metres % 10 === 0, `${a.metres}`);
        for (const b of post.arms.slice(i + 1)) assert.ok(between(a.dx, a.dz, b.dx, b.dz) > 29.9, `${post.id}: ${a.label} and ${b.label} overlap`);
      }
    }
    for (const [i, a] of posts.entries()) for (const b of posts.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2, `${a.id} and ${b.id}`);
  });

  test(`seed ${seed}: each arm leaves along a path, and that way reaches the named place in about the distance on the board`, () => {
    const wrong = [];
    for (const post of posts) {
      const [cx, cz] = centre(post), from = (x, z) => Math.hypot(x - cx, z - cz);
      for (const arm of post.arms) {
        const what = `${post.id} ${arm.label} ${arm.metres}`, goal = target(arm.place);
        const along = n => between(arm.dx, arm.dz, points[n][0] - cx, points[n][1] - cz);
        const goalNear = from(goal.x, goal.z);
        if (!near(cx, cz, 9).some(n => from(...points[n]) > 3 && along(n) < 25)) { wrong.push(`${what}: no path that way`); continue; }
        if (goalNear < 14) { if (between(arm.dx, arm.dz, goal.x - cx, goal.z - cz) > 75) wrong.push(`${what}: it is behind`); continue; }
        // Out through the ring round the junction on this side, then on without coming back through it.
        const ring = near(cx, cz, 10).filter(n => from(...points[n]) > 8 && along(n) < 40).map(n => [n, from(...points[n])]);
        const arrived = n => Math.hypot(points[n][0] - goal.x, points[n][1] - goal.z) <= goal.reach;
        const by = ring.length ? walk(ring, arrived, n => from(...points[n]) < 6) : Infinity;
        const shortest = walk(near(cx, cz, 3).map(n => [n, from(...points[n])]), arrived);
        if (!(Math.abs(by - arm.metres) <= Math.max(20, arm.metres * .12))) wrong.push(`${what}: that way it is ${Math.round(by)} m`);
        else if (arm.metres > shortest + Math.max(35, shortest * .25)) wrong.push(`${what}: the short way is ${Math.round(shortest)} m`);
      }
    }
    assert.deepEqual(wrong, []);
  });
}
