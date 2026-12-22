// The far plants' growing (far-plants.ts) off the main thread: the undergrowth's own ecology (sim/world/ecology.ts) over the whole
// island, nearest cells first, each plant made as undergrowth.ts makes it, posted back in batches as they come.
import { createNaturalLayout } from '../../sim/world/placement';
import { createEcology, FAR, FLORA, shapeOf, stretchOf, tintOf } from '../../sim/world/ecology';
import { WORLD_RADIUS, biomeAt, riverPresence, riverX, roadZ, vegetationExclusion } from '../../sim/world/world';
import { gridHeights } from './terrain-horizon';

// Per plant, as far-plants.ts reads them: x, y, z, yaw, size, stretch, flora (index in FLORA), shape, tint r, g, b.
type Request = { heights: Float32Array; n: number; step: number; x0: number; cx: number; cz: number };

export function handle(event: MessageEvent<Request>) {
  const { heights, n, step, x0, cx, cz } = event.data;
  const at = gridHeights(heights, n, step, x0, x0);
  const layout = createNaturalLayout({ heightAt: at, exclusion: vegetationExclusion, biomeAt, riverX, riverPresence, roadZ, radius: WORLD_RADIUS });
  const CELL = 6.4, ecology = createEcology({ heightAt: at, exclusion: vegetationExclusion, layoutCell: (a, b) => layout.cell(a, b), radius: WORLD_RADIUS }, CELL);
  const reach = Math.ceil(WORLD_RADIUS / CELL), cells: [number, number, number][] = [];
  for (let i = -reach; i < reach; i++) for (let j = -reach; j < reach; j++) {
    const x = (i + .5) * CELL, z = (j + .5) * CELL;
    if (Math.hypot(x, z) > WORLD_RADIUS - 55 + CELL) continue;
    cells.push([i, j, (x - cx) ** 2 + (z - cz) ** 2]);
  }
  cells.sort((a, b) => a[2] - b[2]);
  let out: number[] = [];
  const flush = (done: boolean) => {
    const data = new Float32Array(out); out = [];
    (self as unknown as Worker).postMessage({ data, done }, [data.buffer]);
  };
  for (let c = 0; c < cells.length; c++) {
    const [i, j] = cells[c];
    for (const p of ecology.grow(i, j, true)) {
      const far = FAR[p.flora];
      // One in `every`, told apart by the spot.
      if (!far || (Math.floor((p.x + 1000) * 97.31) + Math.floor((p.z + 1000) * 131.7)) % far.every) continue;
      const sx = (at(p.x + .18, p.z) - at(p.x - .18, p.z)) / .36, sz = (at(p.x, p.z + .18) - at(p.x, p.z - .18)) / .36;
      if (Math.hypot(sx, sz) > .75) continue;
      const tint = tintOf(p);
      out.push(p.x, at(p.x, p.z) - .02, p.z, p.yaw, p.size, stretchOf(p), FLORA.indexOf(p.flora), shapeOf(p), tint[0], tint[1], tint[2]);
    }
    if (c % 400 === 399) flush(false);
  }
  flush(true);
}
