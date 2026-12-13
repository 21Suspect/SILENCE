import { gridHeights } from './terrain-horizon';
import { MIST_CELLS, MIST_EXTENT } from '../../sim/world/mist-cover';

export type IslandHeights = { heights: Float32Array; n: number; step: number; x0: number };

/** Red holds canopy cover. Green holds lowland elevation at half-metre precision.
 * Sample the existing horizon grid at cell centres so fog can pool against the real
 * ground without making another terrain pass or sampling height blocks on the CPU. */
export function mistField(cover: Float32Array, grid?: IslandHeights, n = MIST_CELLS, extent = MIST_EXTENT) {
  const values = new Uint8Array(cover.length * 2);
  const height = grid && gridHeights(grid.heights, grid.n, grid.step, grid.x0, grid.x0);
  const step = extent * 2 / n;
  for (let i = 0; i < cover.length; i++) {
    const x = (i % n + .5) * step - extent, z = (Math.floor(i / n) + .5) * step - extent;
    const h = height ? height(x, z) : 0;
    values[2 * i] = Math.round(cover[i] * 255);
    values[2 * i + 1] = Math.max(0, Math.min(255, Math.round((h + 16) * 2)));
  }
  return values;
}
