/**
 * How much of the sky each spot of the island sees through its trees, worked out once from where the trees stand: the numbers, without
 * three.js, so they can be tested. sky-field.ts does the seeing on the GPU; what is here is the crowns' stuff it looks through.
 *
 * Under a closed spruce stand a quarter of the sky is left, at a grove's edge half, in a glade nearly all of it. Every light in the
 * game had the same sky light everywhere instead, so a wood was as evenly lit as a beach: the floor read flat and no gap in the
 * canopy drew the eye.
 */
/** Half the side of the square it covers (metres, the island is 600 m in radius) and its cells: 2 m each. */
export const SKY_FIELD = { extent: 640, cells: 640 } as const;
/** The four layers of height above the ground (metres) the crowns are sorted into. */
export const CROWN_LAYERS = [[1, 6], [6, 12], [12, 20], [20, 31]] as const;
/** The largest optical thickness a metre of crown can hold in the texture (bytes). */
export const DENSEST = .8;
/**
 * A crown by species (pine, spruce, birch, oak): where it starts and how wide it is as shares of the tree's height, how it narrows
 * (1 a cone, 0 a rounded head), and how much of the light a metre of it takes (optical thickness; half its leaf area per metre).
 */
export const CROWNS = [
  { base: .56, wide: .115, cone: 0, dense: .26 },
  { base: .14, wide: .125, cone: 1, dense: .34 },
  { base: .34, wide: .12, cone: 0, dense: .22 },
  { base: .24, wide: .27, cone: 0, dense: .3 },
] as const;
const TREE_HEIGHT = 31;

/** The crown's radius (metres) at height `y` above the foot of a tree `tall` metres high. */
export function crownRadius(species: number, tall: number, y: number) {
  const c = CROWNS[species] ?? CROWNS[1], t = (y / tall - c.base) / (1 - c.base);
  if (t < 0 || t > 1) return 0;
  // A cone keeps a skirt at its foot; a rounded head is widest a little under its middle.
  const cone = Math.min(1, t * 9) * (1 - t) ** .85, round = Math.sqrt(Math.max(0, 1 - ((t - .42) / .6) ** 2));
  return c.wide * tall * (c.cone * cone + (1 - c.cone) * round);
}

/** The crowns' optical thickness per metre in each cell and layer, as RGBA bytes. `trees` as far-forest-bake.ts lays them out. */
export function crownDensity(trees: Float32Array, stride = 8, cells: number = SKY_FIELD.cells, extent: number = SKY_FIELD.extent): Uint8Array {
  const sum = new Float32Array(cells * cells * 4), size = extent * 2 / cells;
  for (let o = 0; o + stride <= trees.length; o += stride) {
    const x = trees[o], z = trees[o + 2], tall = trees[o + 4] * TREE_HEIGHT, species = trees[o + 6] >> 1, dense = (CROWNS[species] ?? CROWNS[1]).dense;
    for (let l = 0; l < 4; l++) {
      const [lo, hi] = CROWN_LAYERS[l];
      // The layer in four slices: its mean over a cone's height, not the value at its middle.
      for (let s = 0; s < 4; s++) {
        const r = crownRadius(species, tall, lo + (hi - lo) * (s + .5) / 4);
        if (r <= 0) continue;
        const u = (x + extent) / size - .5, v = (z + extent) / size - .5, reach = r / size + 1;
        const i0 = Math.max(0, Math.ceil(u - reach)), i1 = Math.min(cells - 1, Math.floor(u + reach)), j0 = Math.max(0, Math.ceil(v - reach)), j1 = Math.min(cells - 1, Math.floor(v + reach));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          // The share of the cell the crown covers, softly (a cell is as wide as many a crown).
          const d = Math.hypot(i - u, j - v) * size, cover = Math.min(1, Math.max(0, (r - d) / size + .5));
          sum[(j * cells + i) * 4 + l] += dense * cover * .25;
        }
      }
    }
  }
  const out = new Uint8Array(sum.length);
  for (let i = 0; i < sum.length; i++) out[i] = Math.min(255, Math.round(sum[i] / DENSEST * 255));
  return out;
}

/** The share of the sky seen from `h` metres over the ground at (x, z), 0 to 1, weighted as light on a level surface is. The CPU twin of the shader in sky-field.ts. */
export function skySeen(density: Uint8Array, x: number, z: number, h: number, cells: number = SKY_FIELD.cells, extent: number = SKY_FIELD.extent) {
  const size = extent * 2 / cells;
  const at = (px: number, pz: number, l: number) => {
    const u = (px + extent) / size - .5, v = (pz + extent) / size - .5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
    const t = (a: number, b: number) => a < 0 || b < 0 || a >= cells || b >= cells ? 0 : density[(b * cells + a) * 4 + l] / 255 * DENSEST;
    return (t(i, j) * (1 - f) + t(i + 1, j) * f) * (1 - g) + (t(i, j + 1) * (1 - f) + t(i + 1, j + 1) * f) * g;
  };
  let sum = 0;
  for (let a = 0; a < 8; a++) for (let e = 0; e < 3; e++) {
    const phi = (a + (e + .5) / 3) / 8 * Math.PI * 2, rise = Math.sqrt((e + .5) / 3), cot = Math.sqrt(1 - rise * rise) / rise;
    let tau = 0;
    for (let l = 0; l < 4; l++) {
      const lo = Math.max(CROWN_LAYERS[l][0], h), hi = CROWN_LAYERS[l][1];
      if (hi <= lo) continue;
      for (let s = 0; s < 2; s++) { const d = (lo + (hi - lo) * (s + .5) / 2 - h) * cot; tau += at(x + Math.cos(phi) * d, z + Math.sin(phi) * d, l) * (hi - lo) / 2 / rise; }
    }
    sum += Math.exp(-tau);
  }
  return sum / 24;
}
