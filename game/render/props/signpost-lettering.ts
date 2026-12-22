/**
 * The lettering on the finger posts: a router-cut alphabet (one round-ended bit, so every stroke is a groove of one width), painted
 * into one shared glyph atlas with the normal map of the V-shaped cut taken from the same strokes. Glyphs rather than whole boards:
 * every word on the island comes from one 1024 x 512 sheet at about 975 texels per metre, where a painted board per arm face would
 * need forty megapixels. Plain numbers only (no three.js, no canvas), so Node can test it.
 */
type Point = readonly [number, number];
/** Stroke centre lines on a grid with the capitals 6 units tall and the baseline at 0; `w` is the glyph's width in the same units. */
type Glyph = { w: number; strokes: Point[][] };

/** An elliptical arc from `a` to `b` degrees (anticlockwise, y up), a point every 15 degrees or so. */
function arc(cx: number, cy: number, rx: number, ry: number, a: number, b: number): Point[] {
  const n = Math.max(2, Math.ceil(Math.abs(b - a) / 15));
  return Array.from({ length: n + 1 }, (_, i) => { const t = (a + (b - a) * i / n) * Math.PI / 180; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] as const; });
}
const g = (w: number, ...strokes: Point[][]): Glyph => ({ w, strokes });
const bowl: Point[] = [[0, 0], [0, 6], [2.4, 6], ...arc(2.4, 4.35, 1.55, 1.65, 90, -90), [0, 2.7]];
export const GLYPHS: Readonly<Record<string, Glyph>> = {
  A: g(4.2, [[0, 0], [2.1, 6], [4.2, 0]], [[.75, 2.1], [3.45, 2.1]]),
  B: g(4, [[0, 0], [0, 6], [2.4, 6], ...arc(2.4, 4.55, 1.35, 1.45, 90, -90), [0, 3.1]], [[2.4, 3.1], ...arc(2.45, 1.55, 1.55, 1.55, 90, -90), [0, 0]]),
  C: g(4, arc(2.2, 3, 2.2, 3, 40, 320)),
  D: g(4.1, [[0, 0], [0, 6], [1.8, 6], ...arc(1.8, 3, 2.3, 3, 90, -90), [0, 0]]),
  E: g(3.6, [[3.6, 6], [0, 6], [0, 0], [3.6, 0]], [[0, 3.1], [3, 3.1]]),
  F: g(3.5, [[3.5, 6], [0, 6], [0, 0]], [[0, 3.1], [3, 3.1]]),
  G: g(4.3, [...arc(2.2, 3, 2.2, 3, 40, 340), [4.27, 2.7], [2.6, 2.7]]),
  H: g(4, [[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3.1], [4, 3.1]]),
  I: g(.4, [[.2, 0], [.2, 6]]),
  J: g(3, [[3, 6], [3, 1.6], ...arc(1.5, 1.6, 1.5, 1.6, 0, -180)]),
  K: g(3.9, [[0, 0], [0, 6]], [[3.7, 6], [0, 2.3]], [[1.35, 3.65], [3.9, 0]]),
  L: g(3.3, [[0, 6], [0, 0], [3.3, 0]]),
  M: g(4.8, [[0, 0], [0, 6], [2.4, 2.2], [4.8, 6], [4.8, 0]]),
  N: g(4, [[0, 0], [0, 6], [4, 0], [4, 6]]),
  O: g(4.6, arc(2.3, 3, 2.3, 3, 0, 360)),
  P: g(4, bowl),
  Q: g(4.6, arc(2.3, 3, 2.3, 3, 0, 360), [[2.7, 1.7], [4.6, -.1]]),
  R: g(4, bowl, [[2, 2.7], [4, 0]]),
  S: g(4, [...arc(2, 4.5, 1.85, 1.5, 25, 270), ...arc(2, 1.5, 2, 1.5, 90, -155)]),
  T: g(4.2, [[0, 6], [4.2, 6]], [[2.1, 6], [2.1, 0]]),
  U: g(4, [[0, 6], [0, 2], ...arc(2, 2, 2, 2, 180, 360), [4, 6]]),
  V: g(4.2, [[0, 6], [2.1, 0], [4.2, 6]]),
  W: g(5.8, [[0, 6], [1.35, 0], [2.9, 4.4], [4.45, 0], [5.8, 6]]),
  X: g(4, [[0, 0], [4, 6]], [[0, 6], [4, 0]]),
  Y: g(4.2, [[0, 6], [2.1, 3], [4.2, 6]], [[2.1, 3], [2.1, 0]]),
  Z: g(3.9, [[0, 6], [3.9, 6], [0, 0], [3.9, 0]]),
  0: g(3.8, arc(1.9, 3, 1.9, 3, 0, 360)),
  1: g(2.6, [[.3, 4.7], [1.9, 6], [1.9, 0]]),
  2: g(3.8, [...arc(1.9, 4.15, 1.8, 1.85, 165, -25), [0, 0], [3.8, 0]]),
  3: g(3.8, [[.2, 6], [3.5, 6], [1.55, 3.75], ...arc(1.8, 1.9, 1.95, 1.9, 98, -150)]),
  4: g(4, [[2.9, 0], [2.9, 6], [0, 1.8], [4, 1.8]]),
  5: g(3.8, [[3.5, 6], [.45, 6], [.25, 3.35], ...arc(1.9, 1.95, 1.9, 1.95, 130, -145)]),
  6: g(3.9, [...arc(2, 3.9, 1.95, 2.1, 45, 180), [.05, 1.9]], arc(1.95, 1.9, 1.9, 1.9, 0, 360)),
  7: g(3.8, [[0, 6], [3.8, 6], [1.3, 0]]),
  8: g(3.8, arc(1.9, 4.55, 1.55, 1.45, 0, 360), arc(1.9, 1.55, 1.9, 1.55, 0, 360)),
  9: g(3.9, [...arc(1.9, 2.1, 1.95, 2.1, 225, 360), [3.85, 4.1]], arc(1.95, 4.1, 1.9, 1.9, 0, 360)),
  // The distances' units, in lower case.
  m: g(4.8, [[0, 0], [0, 4]], [[0, 2.8], ...arc(1.2, 2.8, 1.2, 1.2, 180, 0), [2.4, 0]], [[2.4, 2.8], ...arc(3.6, 2.8, 1.2, 1.2, 180, 0), [4.8, 0]]),
  k: g(3, [[0, 0], [0, 6]], [[2.8, 4], [0, 1.6]], [[1.1, 2.55], [3, 0]]),
  '.': g(.2, [[.1, 0], [.1, .05]]),
  "'": g(.2, [[.1, 6], [.1, 4.6]]),
};
export const CAP_UNITS = 6;
/** Between two letters' centre lines, and the further room a space takes. */
const TRACK = 1.65, SPACE = 2;

/** Where each letter of `text` starts, in units, and how wide the whole line is. */
export function setText(text: string): { glyphs: { char: string; x: number }[]; width: number } {
  const glyphs: { char: string; x: number }[] = [];
  let x = 0, end = 0;
  for (const char of text) {
    if (char === ' ') { x += SPACE; continue; }
    const glyph = GLYPHS[char];
    if (!glyph) continue;
    glyphs.push({ char, x }); end = x + glyph.w; x = end + TRACK;
  }
  return { glyphs, width: end };
}

export const distanceText = (metres: number) => metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1)} km`;

/** A groove's half width in units: about a sixth of the capital height across. */
export const STROKE = .52;
/** Capital height in atlas pixels: 80 px over an 82 mm capital is 975 texels per metre. */
export const CAP_PX = 80;
const UNIT = CAP_PX / CAP_UNITS;
/** Clear pixels round each glyph's strokes, enough that four mip levels never bleed one letter into the next. */
export const PAD = Math.ceil(STROKE * UNIT) + 10;
/** The same margin in glyph units: the quad a glyph is drawn on is this much larger than it all round. */
export const PAD_UNITS = PAD / UNIT;

export type AtlasCell = { x: number; y: number; w: number; h: number };
export function atlasLayout(width = 1024) {
  const cells = new Map<string, AtlasCell>(), h = Math.ceil(CAP_UNITS * UNIT) + PAD * 2;
  let x = 0, y = 0;
  for (const [char, glyph] of Object.entries(GLYPHS)) {
    const w = Math.ceil(glyph.w * UNIT) + PAD * 2;
    if (x + w > width) { x = 0; y += h; }
    cells.set(char, { x, y, w, h }); x += w;
  }
  let height = 1; while (height < y + h) height *= 2;
  return { width, height, cells };
}

/** The paint in the groove, and the shaded wood of the cut's edge (sRGB). */
const PAINT = [228, 222, 204], EDGE = [54, 40, 27];
const grain = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
/** Smooth value noise, for where the paint has weathered thin. */
function wear(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  return (grain(i, j) * (1 - s) + grain(i + 1, j) * s) * (1 - t) + (grain(i, j + 1) * (1 - s) + grain(i + 1, j + 1) * s) * t;
}

/**
 * The colour (RGBA, the alpha is the paint's coverage) and tangent-space normal of the atlas. Rows run down the glyphs and v runs the
 * same way (no flip), so a normal's y is along +v. Unpainted pixels keep the paint's colour, or the mips would darken at a distance
 * (a canvas would have premultiplied it away).
 */
export function paintAtlas(layout = atlasLayout()) {
  const { width, height, cells } = layout, size = width * height, radius = STROKE * UNIT;
  const near = new Float32Array(size).fill(1e9), fromX = new Float32Array(size), fromY = new Float32Array(size);
  for (const [char, cell] of cells) {
    for (const stroke of GLYPHS[char].strokes) for (let s = 1; s < stroke.length; s++) {
      const ax = cell.x + PAD + stroke[s - 1][0] * UNIT, ay = cell.y + PAD + (CAP_UNITS - stroke[s - 1][1]) * UNIT;
      const bx = cell.x + PAD + stroke[s][0] * UNIT, by = cell.y + PAD + (CAP_UNITS - stroke[s][1]) * UNIT;
      const ux = bx - ax, uy = by - ay, l = ux * ux + uy * uy, reach = radius + 2;
      for (let y = Math.max(cell.y, Math.floor(Math.min(ay, by) - reach)); y <= Math.min(cell.y + cell.h - 1, Math.ceil(Math.max(ay, by) + reach)); y++)
        for (let x = Math.max(cell.x, Math.floor(Math.min(ax, bx) - reach)); x <= Math.min(cell.x + cell.w - 1, Math.ceil(Math.max(ax, bx) + reach)); x++) {
          const px = x + .5, py = y + .5, t = l > 0 ? Math.max(0, Math.min(1, ((px - ax) * ux + (py - ay) * uy) / l)) : 0;
          // Not Math.hypot: it is ten times slower, and this runs a million times while the world loads.
          const qx = ax + ux * t, qy = ay + uy * t, d = Math.sqrt((px - qx) ** 2 + (py - qy) ** 2), i = y * width + x;
          if (d < near[i]) { near[i] = d; fromX[i] = qx; fromY[i] = qy; }
        }
    }
  }
  const color = new Uint8Array(size * 4), normal = new Uint8Array(size * 4), clamp = (v: number) => Math.max(0, Math.min(1, v));
  // Everywhere first: bare paint colour, clear, and flat. Only the grooves (one pixel in eight) are worked out one by one.
  new Uint32Array(color.buffer).fill(new Uint32Array(new Uint8Array([...PAINT, 0]).buffer)[0]);
  new Uint32Array(normal.buffer).fill(new Uint32Array(new Uint8Array([128, 128, 255, 255]).buffer)[0]);
  for (let i = 0; i < size; i++) {
    const d = near[i];
    if (d >= radius + 1) continue;
    const x = i % width, y = (i - x) / width, o = i * 4, paint = clamp(radius - 1.6 - d + .5);
    const thin = clamp((wear(x / 9, y / 4) * .65 + wear(x / 2.5, y / 2) * .35 - .45) * 2.6);
    for (let c = 0; c < 3; c++) color[o + c] = Math.round(EDGE[c] + (PAINT[c] * (1 - thin * .16) - EDGE[c]) * paint);
    color[o + 3] = Math.round(clamp((radius + .75 - d) / 1.5) * (1 - paint * thin * .45) * 255);
    if (d >= radius || d <= 0) continue;
    // A V bit's walls slope evenly; the very bottom of the cut is rounded over a pixel and a half.
    const slope = .85 * d / Math.sqrt(d * d + 2.25), nx = -slope * (x + .5 - fromX[i]) / d, ny = -slope * (y + .5 - fromY[i]) / d;
    const length = Math.sqrt(nx * nx + ny * ny + 1);
    normal[o] = Math.round((nx / length * .5 + .5) * 255); normal[o + 1] = Math.round((ny / length * .5 + .5) * 255);
    normal[o + 2] = Math.round((1 / length * .5 + .5) * 255);
  }
  return { width, height, color, normal, cells };
}
