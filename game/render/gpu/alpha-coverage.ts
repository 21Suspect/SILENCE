/**
 * Mip levels that keep an alpha-tested map's coverage. A plain mip chain averages a leaf's mask with the gaps round it, so
 * fewer texels pass the cutoff the further the tree is and crowns thin out and shimmer. Each level's mask is scaled so that
 * the same share of it passes as of the full map. (Pure maths: texture-compressor.ts applies the scales as it encodes.)
 */

/** Share of `values` (0..255) that pass `cutoff` (0..1). */
export function coverage(values: Uint8Array, cutoff: number): number {
  let n = 0;
  for (let i = 0; i < values.length; i++) if (values[i] >= cutoff * 255) n++;
  return values.length ? n / values.length : 0;
}

/** Half-size box filter, as generateMipmap averages a power-of-two level. An odd row or column left over is dropped. */
export function halve(values: Uint8Array, width: number, height: number) {
  const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const a = Math.min(height - 1, y * 2) * width, b = Math.min(height - 1, y * 2 + 1) * width;
    for (let x = 0; x < w; x++) {
      const l = Math.min(width - 1, x * 2), r = Math.min(width - 1, x * 2 + 1);
      out[y * w + x] = (values[a + l] + values[a + r] + values[b + l] + values[b + r] + 2) >> 2;
    }
  }
  return { values: out, width: w, height: h };
}

/** The factor that makes `share` of this level pass `cutoff`: the cutoff over the value only that share reaches. */
export function coverageScale(values: Uint8Array, cutoff: number, share: number): number {
  if (!(share > 0) || !values.length) return 1;
  const counts = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) counts[values[i]]++;
  const want = share * values.length;
  let above = 0, t = 255;
  for (; t > 1; t--) { above += counts[t]; if (above >= want) break; }
  // Of the two thresholds round the wanted share, the one that lands nearer it.
  if (above - want > want - (above - counts[t]) && t < 255) t++;
  return Math.min(4, Math.max(.5, cutoff * 255 / t));
}

/** One scale a level, level 0 first (always 1). `level1` is the map already halved once; `share` the full map's coverage. */
export function coverageScales(level1: { values: Uint8Array; width: number; height: number }, share: number, cutoff: number, levels: number): number[] {
  const scales = [1];
  let mip = level1;
  for (let level = 1; level < levels; level++) {
    if (level > 1) mip = halve(mip.values, mip.width, mip.height);
    scales.push(coverageScale(mip.values, cutoff, share));
  }
  return scales;
}
