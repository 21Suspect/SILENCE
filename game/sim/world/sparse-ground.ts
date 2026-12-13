/**
 * Surveying an isolated power pole or tent shouldn't build all 2,401 samples of its terrain
 * tile. Evaluate the same triangle the dense lattice would, including its Float32 rounding.
 * Keep tiles separate at seams because the multiply/add order must match the terrain builder.
 */
export function createSparseGround(size: number, segments: number, raw: (x: number, z: number) => number,
  resident: (key: string) => Float32Array | undefined) {
  const tiles = new Map<string, Float32Array>(), stride = segments + 1, step = size / segments;
  let samples = 0;
  function height(x: number, z: number) {
    const bx = Math.floor(x / size), bz = Math.floor(z / size), key = bx + ',' + bz;
    const u = (x - bx * size) / step, v = (z - bz * size) / step;
    const ix = Math.min(segments - 1, Math.floor(u)), iz = Math.min(segments - 1, Math.floor(v));
    const fx = u - ix, fz = v - iz, index = iz * stride + ix;
    let data = resident(key) ?? tiles.get(key);
    if (!data) {
      data = new Float32Array(stride * stride).fill(NaN);
      if (tiles.size >= 96) tiles.delete(tiles.keys().next().value!);
      tiles.set(key, data);
    }
    const point = (i: number, dx: number, dz: number) => {
      if (Number.isNaN(data[i])) {
        data[i] = raw(bx * size + (ix + dx) * step, bz * size + (iz + dz) * step);
        samples++;
      }
      return data[i];
    };
    const b = point(index + 1, 1, 0), c = point(index + stride, 0, 1);
    if (fx + fz <= 1) {
      const a = point(index, 0, 0);
      return a + (b - a) * fx + (c - a) * fz;
    }
    const d = point(index + stride + 1, 1, 1);
    return d + (b - d) * (1 - fz) + (c - d) * (1 - fx);
  }
  return { height, get samples() { return samples; } };
}
