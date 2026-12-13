import { TERRAIN_CHUNK, TERRAIN_SEGMENTS, TERRAIN_STEP } from '../../sim/world/world';
import { ROAD, roadGap } from '../../sim/world/road-geometry';

/** Split a road tile's index buffer into the plain forest and the road corridor.
 * All triangles retain their exact vertices and winding. At 2 m per square a
 * sample is at most 1.42 m away, with the same extra margin as groundTileFeatures.
 * Only the index order changes. Single-material depth passes still draw both. */
export function separateRoad(indices: Uint16Array, tx: number, tz: number) {
  const size = 3, step = TERRAIN_STEP * size;
  if (TERRAIN_SEGMENTS % size || indices.length !== TERRAIN_SEGMENTS * TERRAIN_SEGMENTS * 6) return 0;
  const reach = ROAD.reach + step * Math.SQRT1_2 + 1.5;
  const ordered = new Uint16Array(indices.length);
  let plain = 0, road = indices.length;
  for (let j = 0; j < TERRAIN_SEGMENTS; j += size) {
    const z = tz * TERRAIN_CHUNK + j * TERRAIN_STEP + step / 2;
    for (let i = 0; i < TERRAIN_SEGMENTS; i += size) {
      const x = tx * TERRAIN_CHUNK + i * TERRAIN_STEP + step / 2;
      const near = roadGap(x, z, reach) < reach;
      for (let row = j; row < j + size; row++) {
        const first = 6 * (row * TERRAIN_SEGMENTS + i);
        if (near) road -= size * 6;
        ordered.set(indices.subarray(first, first + size * 6), near ? road : plain);
        if (!near) plain += size * 6;
      }
    }
  }
  if (plain > 0 && plain < indices.length) indices.set(ordered);
  return plain;
}
