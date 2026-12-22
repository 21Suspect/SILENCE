import * as THREE from 'three';
import type { HerbKind, WispKind } from '../../sim/world/ecology';
import { FOLIAGE, type Sheet } from './floor-textures';

/**
 * The floor plants' cards (public/plantassets/floor, tools/assets/plants/floor.py) taken apart and put together again: the
 * levels of detail (fewer, broader cards further out; a simplified mesh would eat the small leaves), the grass, sedge and
 * low plants built of painted tufts (floor-textures.ts) and atlas leaves, and the variants of several plants laid out in one shared card layout so that they are a single draw.
 *
 * A card is a strip: `rows` pairs of vertices from its foot (row 0) to its tip, stored left side first, then right, as
 * floor.py builds them and as glTF keeps them.
 */
export type Card = {
  rows: number;
  /** rows * 2 vertices, the left side's rows and then the right's: position, normal and colour 3 each, uv 2. */
  p: Float32Array; n: Float32Array; c: Float32Array; uv: Float32Array;
};

function hash(a: number, b: number) {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** The connected strips of a plant's mesh, in the order they were made. */
export function cardsOf(geometry: THREE.BufferGeometry): Card[] {
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv'), color = geometry.getAttribute('color');
  const index = geometry.index!, parent = new Int32Array(position.count).map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let t = 0; t < index.count; t += 3) {
    const a = find(index.getX(t));
    parent[find(index.getX(t + 1))] = a; parent[find(index.getX(t + 2))] = a;
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < position.count; i++) { const root = find(i); let list = groups.get(root); if (!list) groups.set(root, list = []); list.push(i); }
  return [...groups.values()].sort((a, b) => a[0] - b[0]).map(list => {
    const card: Card = { rows: list.length >> 1, p: new Float32Array(list.length * 3), n: new Float32Array(list.length * 3), c: new Float32Array(list.length * 3), uv: new Float32Array(list.length * 2) };
    list.forEach((v, k) => {
      card.p.set([position.getX(v), position.getY(v), position.getZ(v)], k * 3);
      card.n.set([normal.getX(v), normal.getY(v), normal.getZ(v)], k * 3);
      card.c.set(color ? [color.getX(v), color.getY(v), color.getZ(v)] : [1, 1, 1], k * 3);
      card.uv.set([uv.getX(v), uv.getY(v)], k * 2);
    });
    return card;
  });
}

/** The same card drawn with `rows` rows, taken evenly along it (between rows interpolated). */
export function withRows(card: Card, rows: number): Card {
  if (rows >= card.rows) return card;
  const out: Card = { rows, p: new Float32Array(rows * 6), n: new Float32Array(rows * 6), c: new Float32Array(rows * 6), uv: new Float32Array(rows * 4) };
  for (let side = 0; side < 2; side++) for (let r = 0; r < rows; r++) {
    const at = r / (rows - 1) * (card.rows - 1), i = Math.min(card.rows - 2, Math.floor(at)), f = at - i;
    for (const [from, to, size] of [[card.p, out.p, 3], [card.n, out.n, 3], [card.c, out.c, 3], [card.uv, out.uv, 2]] as const) for (let k = 0; k < size; k++)
      to[(side * rows + r) * size + k] = from[(side * card.rows + i) * size + k] * (1 - f) + from[(side * card.rows + i + 1) * size + k] * f;
  }
  return out;
}

/** The card made `wide` times as broad about its midline and `long` times as long from its foot. */
export function enlarged(card: Card, wide: number, long = 1): Card {
  const out: Card = { ...card, p: card.p.slice() }, R = card.rows;
  const foot = [0, 1, 2].map(k => (card.p[k] + card.p[R * 3 + k]) / 2);
  for (let r = 0; r < R; r++) for (let k = 0; k < 3; k++) {
    const l = card.p[r * 3 + k], q = card.p[(R + r) * 3 + k];
    const mid = foot[k] + ((l + q) / 2 - foot[k]) * long, half = (q - l) / 2 * wide;
    out.p[r * 3 + k] = mid - half; out.p[(R + r) * 3 + k] = mid + half;
  }
  return out;
}

const tipX = (card: Card) => (card.p[(card.rows - 1) * 3] + card.p[(card.rows * 2 - 1) * 3]) / 2;
const tipZ = (card: Card) => (card.p[(card.rows - 1) * 3 + 2] + card.p[(card.rows * 2 - 1) * 3 + 2]) / 2;

/** `count` of the cards, spread evenly round the plant: sorted by the direction of their tips, every n-th. */
export function spread(cards: Card[], count: number): Card[] {
  if (count >= cards.length) return cards;
  const order = cards.map((card, i) => ({ card, angle: Math.atan2(tipZ(card), tipX(card)) + i * 1e-6 })).sort((a, b) => a.angle - b.angle);
  return Array.from({ length: count }, (_, i) => order[Math.floor((i + .5) * order.length / count)].card);
}

export type PlantShape = 'sprigs' | 'pad' | 'frond' | 'bramble';

/**
 * The plant at a level of detail: 0 as modelled; 1 (from about 10 m) about a third of the triangles; 2 (from about 26 m) a
 * few broad cards. Cards are made broader and a little longer as they get fewer, so the plant keeps its outline and its cover.
 */
export function levelOfDetail(cards: Card[], shape: PlantShape, level: 0 | 1 | 2): Card[] {
  if (!level) return cards;
  const near = level === 1;
  switch (shape) {
    case 'sprigs': return spread(cards, near ? Math.ceil(cards.length * .55) : 6).map(c => enlarged(withRows(c, 2), near ? 1.4 : 2.3, near ? 1.06 : 1.14));
    case 'pad': return spread(cards, near ? Math.ceil(cards.length * .5) : 5).map(c => enlarged(c, near ? 1.45 : 2.5, near ? 1.05 : 1.15));
    case 'frond': {
      // The long stalks (the card with the most rows of each frond) stay; the pinnae on them keep their places, further out
      // every other pair, broadened along the frond.
      const most = Math.max(...cards.map(c => c.rows));
      const stalks = cards.filter(c => c.rows === most).map(c => near ? withRows(c, 4) : enlarged(withRows(c, 3), 1.8));
      const pinnae = cards.filter(c => c.rows < most);
      const kept = near ? pinnae : pinnae.filter((_, i) => i % 4 < 2);
      return [...stalks, ...kept.map(c => enlarged(withRows(c, near ? 3 : 2), near ? 1.12 : 2.1, near ? 1.02 : 1.1))];
    }
    case 'bramble': {
      const most = Math.max(...cards.map(c => c.rows));
      const canes = cards.filter(c => c.rows === most), leaves = cards.filter(c => c.rows < most);
      return near
        ? [...canes.map(c => withRows(c, 4)), ...leaves.filter((_, i) => i % 2 === 0).map(c => enlarged(withRows(c, 2), 1.4, 1.25))]
        : spread(leaves, 16).map(c => enlarged(withRows(c, 2), 2.1, 1.7));
    }
  }
}

/** A sprite on the floor atlas (u0, v0, u1, v1), from its place in 1024ths (tools/assets/plants/floor.py lays it out). */
type Sprite = readonly [number, number, number, number];
const sprite = (x0: number, y0: number, x1: number, y1: number): Sprite => [x0 / 1024, y0 / 1024, x1 / 1024, y1 / 1024];
/** Leafy shoots (bilberry), thin twigs (heather), three-lobed leaves, fern fronds and blades; fronds and blades lie along u. */
const SHOOT = [sprite(25, 25, 220, 318), sprite(255, 18, 445, 318), sprite(450, 30, 668, 318)];
const TWIG = [sprite(692, 5, 780, 318), sprite(792, 28, 885, 318), sprite(936, 5, 1013, 318)];
const LEAF = [sprite(23, 322, 245, 492), sprite(290, 322, 470, 505)];
const FROND = [sprite(3, 585, 500, 715), sprite(515, 585, 1012, 715)];
const GREEN = [sprite(3, 878, 500, 898), sprite(3, 902, 500, 922), sprite(3, 927, 500, 947)];

const indicesOf = (rows: number[]) => {
  const index: number[] = [];
  let base = 0;
  for (const R of rows) {
    for (let r = 0; r < R - 1; r++) { const a = base + r; index.push(a, a + R, a + 1, a + 1, a + R, a + R + 1); }
    base += R * 2;
  }
  return index;
};

/** A plant as an ordinary mesh (for the impostor atlas and measurements). */
export function cardsGeometry(cards: Card[]) {
  const vertices = cards.reduce((n, c) => n + c.rows * 2, 0);
  const p = new Float32Array(vertices * 3), n = new Float32Array(vertices * 3), c = new Float32Array(vertices * 3), uv = new Float32Array(vertices * 2);
  let at = 0;
  for (const card of cards) { p.set(card.p, at * 3); n.set(card.n, at * 3); c.set(card.c, at * 3); uv.set(card.uv, at * 2); at += card.rows * 2; }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(p, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(indicesOf(cards.map(card => card.rows)));
  return geometry;
}

/**
 * Several plants in one layout of cards, so they are one draw: slot by slot the longest strip any of them has there (each
 * plant's cards taken longest first). Three texels a vertex: position and u; normal and v; colour. A plant short of a row
 * repeats its last one, short of a card folds it to a point: degenerate triangles that are never rasterised.
 */
export function variantLayout(variants: Card[][], width = 1024) {
  const sorted = variants.map(cards => [...cards].sort((a, b) => b.rows - a.rows));
  const slots = Math.max(...sorted.map(c => c.length));
  const rows = Array.from({ length: slots }, (_, i) => Math.max(...sorted.map(c => c[i]?.rows ?? 0)));
  const count = rows.reduce((n, r) => n + r * 2, 0);
  const height = Math.max(1, Math.ceil(variants.length * count * 3 / width)), data = new Float32Array(width * height * 4);
  sorted.forEach((cards, v) => {
    let at = v * count * 3;
    rows.forEach((R, i) => {
      const card = cards[i];
      for (let side = 0; side < 2; side++) for (let r = 0; r < R; r++) {
        if (card) {
          const k = side * card.rows + Math.min(r, card.rows - 1);
          data.set([card.p[k * 3], card.p[k * 3 + 1], card.p[k * 3 + 2], card.uv[k * 2], card.n[k * 3], card.n[k * 3 + 1], card.n[k * 3 + 2], card.uv[k * 2 + 1], card.c[k * 3], card.c[k * 3 + 1], card.c[k * 3 + 2], 0], at * 4);
        }
        at += 3;
      }
    });
  });
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (const cards of variants) for (const card of cards) for (let i = 0; i < card.p.length; i += 3) box.expandByPoint(point.fromArray(card.p, i));
  return { data, width, height, count, triangles: rows.reduce((n, r) => n + (r - 1) * 2, 0), index: indicesOf(rows), box };
}
export type VariantLayout = ReturnType<typeof variantLayout>;

/** A corner of a card: where, its normal, its own occlusion (1 open) and place on the atlas. */
type Corner = readonly [number, number, number, number, number, number, number, number, number];
/** A strip of `rows` rows, `at(side, t)` its corners (side 0 left, 1 right; t from its foot to its tip). */
function strip(rows: number, at: (side: 0 | 1, t: number) => Corner): Card {
  const out: Card = { rows, p: new Float32Array(rows * 6), n: new Float32Array(rows * 6), c: new Float32Array(rows * 6), uv: new Float32Array(rows * 4) };
  for (const side of [0, 1] as const) for (let r = 0; r < rows; r++) {
    const [x, y, z, nx, ny, nz, open, u, v] = at(side, r / (rows - 1)), k = side * rows + r, l = Math.hypot(nx, ny, nz) || 1;
    out.p.set([x, y, z], k * 3); out.n.set([nx / l, ny / l, nz / l], k * 3); out.c.set([open, open, open], k * 3); out.uv.set([u, v], k * 2);
  }
  return out;
}
/** A shoot or a leaf standing on its foot at (x, z), leaning `lean` rad from upright towards `yaw`: the sprite's bottom at
 * the foot. Its normals are lifted to the sky as every leaf's here are; its foot keeps the sky out. */
function shoot(s: Sprite, x: number, z: number, yaw: number, lean: number, length: number, width: number, stalk = 0): Card {
  const dx = Math.cos(yaw), dz = Math.sin(yaw), up = Math.cos(lean), out = Math.sin(lean), [u0, v0, u1, v1] = s;
  return strip(2, (side, t) => {
    const a = (side - .5) * width, d = t * length;
    return [x + dx * out * d - dz * a, stalk + up * d - .008, z + dz * out * d + dx * a, dx * .4, 1, dz * .4, t ? 1 : .62, u0 + side * (u1 - u0), t ? v0 : v1];
  });
}
/** A wood sorrel leaf (painted: floor-textures.ts) `stem` m above (x, z), raised `tilt` rad towards `yaw`, its leaflets
 * `length` m, each hanging a little from the join so that the light falls on each differently (one flat card read as a
 * sticker): a strip from one leaflet's tip through the join to the next's, and a card for the third. */
function sorrelLeaf(x: number, z: number, yaw: number, stem: number, tilt: number, length: number): [Card, Card] {
  const [u0, v0, u1, v1] = FOLIAGE.leaflet, middle = (u0 + u1) / 2, wide = (u1 - u0) / 2;
  // Half widths of a card at the join and at the lobes, as shares of the leaflet's length: the heart fits between them.
  const at = .22, far = .55;
  const leaflet = (i: number) => {
    const turn = yaw + i * Math.PI * 2 / 3, dx = Math.cos(turn), dz = Math.sin(turn), droop = .42 - tilt * Math.cos(turn - yaw), out = Math.cos(droop), down = Math.sin(droop);
    /** The corner `across` (-1 or 1) of its tip. */
    return (across: number): Corner => {
      const a = across * far * length, d = length * out;
      return [x + dx * d - dz * a, stem - length * down, z + dz * d + dx * a, dx * down - dz * across * .25, out, dz * down + dx * across * .25, 1, middle + across * wide * far / .46, v0];
    };
  };
  /** The join's two corners lie along `turn`. */
  const join = (turn: number, across: number): Corner => [x + Math.cos(turn) * across * at * length, stem, z + Math.sin(turn) * across * at * length, 0, 1, 0, .6, middle + across * wide * at / .46, v1];
  const first = leaflet(1), second = leaflet(2), third = leaflet(0);
  const pair = strip(3, (side, t) => t === 0 ? first(side ? -1 : 1) : t === 1 ? second(side ? 1 : -1) : join(yaw, side ? 1 : -1));
  return [pair, strip(2, (side, t) => t ? third(side ? 1 : -1) : join(yaw + Math.PI / 2, side ? 1 : -1))];
}
/** The same leaf as one card, for further off. */
function sorrelFar(x: number, z: number, yaw: number, stem: number, tilt: number, length: number): Card {
  const dx = Math.cos(yaw), dz = Math.sin(yaw), [u0, v0, u1, v1] = FOLIAGE.sorrel, half = length * 1.05;
  return strip(2, (side, t) => {
    const a = (side - .5) * half * 2, d = (t - .5) * half * 2;
    return [x + dx * d * Math.cos(tilt) - dz * a, stem + d * Math.sin(tilt), z + dz * d * Math.cos(tilt) + dx * a, -dx * Math.sin(tilt), 1, -dz * Math.sin(tilt), 1, u0 + side * (u1 - u0), t ? v0 : v1];
  });
}
/** A painted tuft (floor-textures.ts) on a card standing on (x, z), facing and leaning towards `yaw`, `width` by `height` m,
 * its top bent over by `lean` (width and height as of the whole cell). Its normals round it off and lift to the sky. */
function fan(s: Sheet, rows: number, x: number, z: number, yaw: number, fullWidth: number, fullHeight: number, lean: number): Card {
  const dx = Math.cos(yaw), dz = Math.sin(yaw), [u0, v0, u1, v1] = s.rect, width = fullWidth * s.wide, height = fullHeight * s.tall;
  return strip(rows, (side, t) => {
    const a = (side - .5) * width, out = height * lean * t * t, up = height * t * (1 - .22 * lean * t);
    return [x + dx * out - dz * a, up - .012, z + dz * out + dx * a, dx * .45 - dz * (side - .5) * .7, 1, dz * .45 + dx * (side - .5) * .7,
      .62 + .38 * Math.min(1, t * 2), u0 + side * (u1 - u0), v1 + (v0 - v1) * t];
  });
}

/** The grass of glades and margins: a sward of four painted tufts about 40 cm high, or a short tuft of three; 3 cards from
 * 9 m and 2 from 18 m, a little larger. */
export function grassTuft(seed: number, level: 0 | 1 | 2, tall: boolean): Card[] {
  const r = (i: number, k: number) => hash(seed * 131 + k, i), count = level === 0 ? (tall ? 4 : 3) : level === 1 ? 3 : 2, grown = [1.08, 1.2, 1.45][level];
  return Array.from({ length: count }, (_, i) => {
    const yaw = (i + .6 * r(i, 1)) / count * Math.PI * 2, at = (tall ? .07 : .045) * r(i, 2);
    const sheet = FOLIAGE.tufts[tall ? (seed + i) % 2 : i % 2 ? 2 : (seed >> 1) % 2];
    return fan(sheet, level ? 2 : 3, Math.cos(yaw) * at, Math.sin(yaw) * at, yaw, (tall ? .3 : .2) * grown * (.85 + .3 * r(i, 3)),
      (tall ? .36 : .17) * grown * (.75 + .5 * r(i, 4)), .12 + .55 * r(i, 5));
  });
}
/** A blade or a fern's frond from (x, z) towards `yaw`: it rises, then arches over (`bend` 0 to 1). The sprite lies along u. */
function arch(s: Sprite, rows: number, x: number, z: number, yaw: number, length: number, width: number, bend: number, foot = 0): Card {
  const dx = Math.cos(yaw), dz = Math.sin(yaw), [u0, v0, u1, v1] = s;
  return strip(rows, (side, t) => {
    const a = (side - .5) * width, out = length * t * (.16 + .62 * bend * t), up = length * t * (.98 - .66 * bend * t) + foot * (1 - t);
    return [x + dx * out - dz * a, up - .006, z + dz * out + dx * a, dx * .35, 1, dz * .35, .58 + .42 * Math.min(1, t * 1.6), u0 + t * (u1 - u0), side ? v1 : v0];
  });
}
/** A sedge: five cards of long arching blades, half a metre high, 4 from 10 m and 3 from 20 m. */
export function sedgeTuft(seed: number, level: 0 | 1 | 2): Card[] {
  const r = (i: number, k: number) => hash(seed * 197 + k, i), count = [5, 4, 3][level], grown = [1.05, 1.15, 1.3][level];
  return Array.from({ length: count }, (_, i) => {
    const yaw = (i + .5 * r(i, 1)) / count * Math.PI * 2, at = .09 * r(i, 2);
    return fan(FOLIAGE.sedge[(seed + (i % 3 === 0 ? 1 : 0)) % 2], level ? 2 : 3, Math.cos(yaw) * at, Math.sin(yaw) * at, yaw,
      .46 * grown * (.85 + .3 * r(i, 3)), .46 * grown * (.75 + .45 * r(i, 4)), .2 + .5 * r(i, 5));
  });
}

/**
 * The low layer: small plants, each standing by itself. One instance is a handful of them of one kind, placed anywhere in a
 * square about half a metre across, so that neighbouring instances run together and no outline is left to see (ecology.ts
 * grows the drifts). Levels: 0 as made (to 8 m), 1 (to 16 m) half as many and larger, 2 (to 26 m) two of them.
 */
export function herb(kind: HerbKind, level: 0 | 1 | 2): Card[] {
  const salt = kind.length * 31 + kind.charCodeAt(0) * 7 + kind.charCodeAt(kind.length - 1);
  const r = (i: number, k: number) => hash(salt + k * 101, i);
  const grown = [1, 1.35, 1.85][level];
  const many = (n: number) => level === 0 ? n : level === 1 ? Math.ceil(n / 2) : 2;
  /** `n` of them: `each` gets a place, a heading and two numbers of its own. */
  const stand = (n: number, reach: number, each: (x: number, z: number, yaw: number, a: number, b: number, i: number) => Card | Card[]) =>
    Array.from({ length: many(n) }, (_, i) => each((r(i, 1) - .5) * 2 * reach, (r(i, 2) - .5) * 2 * reach, r(i, 3) * Math.PI * 2, r(i, 4), r(i, 5), i)).flat();
  switch (kind) {
    case 'sprig': case 'sprigb':
      return stand(8, .26, (x, z, yaw, a, b, i) => shoot(SHOOT[i % 3], x, z, yaw, .15 + .6 * a, (.11 + .12 * b) * grown, (.08 + .08 * b) * grown));
    case 'lingon':
      return stand(8, .25, (x, z, yaw, a, b, i) => shoot(SHOOT[i % 3], x, z, yaw, .35 + .7 * a, (.085 + .07 * b) * grown, (.07 + .06 * b) * grown));
    case 'heath':
      // Heather's twigs with a little leaf among them: by themselves they read as dry sticks.
      return stand(8, .25, (x, z, yaw, a, b, i) => i % 3 === 2
        ? shoot(SHOOT[i % 3], x, z, yaw, .4 + .5 * a, (.08 + .06 * b) * grown, (.065 + .05 * b) * grown)
        : shoot(TWIG[i % 3], x, z, yaw, .1 + .55 * a, (.12 + .11 * b) * grown, (.075 + .055 * b) * grown));
    case 'crowberry':
      return stand(8, .25, (x, z, yaw, a, b, i) => shoot(TWIG[i % 3], x, z, yaw, .7 + .55 * a, (.11 + .09 * b) * grown, (.06 + .045 * b) * grown));
    case 'seedling':
      // A stalk and three leaves at its head.
      return stand(2, .2, (x, z, yaw, a, b, i) => {
        const height = (.09 + .09 * b) * grown;
        if (level === 2) return shoot(LEAF[i % 2], x, z, yaw, .5, height, height * .7);
        return [shoot(GREEN[1], x, z, yaw, .06, height, .006 * grown), ...[0, 1, 2].slice(0, level ? 1 : 3).map(k => {
          const leaf = shoot(LEAF[(i + k) % 2], 0, 0, yaw + k * 2.1 + a, 1.15, (.045 + .02 * a) * grown, (.05 + .02 * a) * grown);
          for (let v = 0; v < leaf.p.length; v += 3) { leaf.p[v] += x; leaf.p[v + 1] += height; leaf.p[v + 2] += z; }
          return leaf;
        })];
      });
    case 'frond': {
      const n = level === 0 ? 5 : level === 1 ? 4 : 2, long = [1, 1.08, 1.15][level];
      return Array.from({ length: n }, (_, i) => {
        // Two small ferns, their fronds round a middle.
        const at = i < 3 ? 0 : 1, x = (r(at, 1) - .5) * .44, z = (r(at, 2) - .5) * .44, length = (.15 + .12 * r(i, 3)) * long;
        return arch(FROND[i % 2], level ? 2 : 3, x, z, i * 2.2 + r(i, 4), length, length * .27 * (level ? 1.4 : 1), .55 + .4 * r(i, 5));
      });
    }
  }
}

/** The low layer's painted plants: little tufts of grass, wood sorrel leaves and flowers. */
export function wisp(kind: WispKind, level: 0 | 1 | 2): Card[] {
  const salt = kind.length * 17 + kind.charCodeAt(kind.length - 1) * 13;
  const r = (i: number, k: number) => hash(salt + k * 101, i);
  const grown = [1, 1.2, 1.5][level];
  switch (kind) {
    case 'blades': case 'bladesb': {
      // Small tufts standing apart, a card each (crossed pairs doubled what the glades cost to shade).
      return Array.from({ length: level === 0 ? 3 : 2 }, (_, i) => {
        const x = (r(i, 1) - .5) * .48, z = (r(i, 2) - .5) * .48, yaw = r(i, 3) * Math.PI * 2;
        const height = (.12 + .14 * r(i, 4)) * grown, sheet = FOLIAGE.tufts[kind === 'blades' ? (i === 1 ? 0 : 2) : i === 1 ? 2 : 1];
        return fan(sheet, level ? 2 : 3, x, z, yaw, height * (1.05 + .3 * r(i, 5)), height, .08 + .4 * r(i, 6));
      });
    }
    case 'sorrel': {
      // Leaves 2 to 6 cm up, tilted 15 to 50 degrees, one twice the size of another, in twos and threes.
      const leaves = (level === 0 ? [0, 0, 0, 1] : level === 1 ? [0, 0, 1] : [0, 1]).map((c, i) => {
        const x = (r(c, 1) - .5) * .46 + (r(i, 2) - .5) * .06, z = (r(c, 6) - .5) * .46 + (r(i, 7) - .5) * .06;
        const yaw = i * 2.3 + r(i, 3) * 1.5, stem = .02 + .04 * r(i, 4), tilt = .26 + .61 * r(i, 5), length = (.022 + .022 * r(i, 8)) * grown;
        return { x, z, yaw, stem, tilt, length };
      });
      if (level) return leaves.map(l => sorrelFar(l.x, l.z, l.yaw, l.stem, l.tilt, l.length));
      const cards = leaves.map(l => sorrelLeaf(l.x, l.z, l.yaw, l.stem, l.tilt, l.length));
      // (The strips first: they share the tufts' slots, which have three rows.)
      return [...cards.map(c => c[0]), ...cards.map(c => c[1])];
    }
    case 'daisy': case 'hawkweed': {
      // One flower to an instance (ecology.ts gathers them into groups): its stalk, a leaf at its foot and a head 2.6 cm across.
      const q = kind === 'daisy' ? 0 : 1, height = .14 + .09 * r(0, 4), reach = .013 * grown;
      const [u0, v0, u1, v1] = FOLIAGE.heads[q];
      const headCard = strip(2, (side, t) => [(t * 2 - 1) * reach + .012, height + side * .004, (side * 2 - 1) * reach + .006, .1, 1, .05, 1, u0 + t * (u1 - u0), side ? v1 : v0]);
      const stalk = shoot(FOLIAGE.stalk, 0, 0, Math.atan2(.006, .012), Math.atan2(.0134, height), height, .004 * grown);
      return level === 2 ? [headCard] : [stalk, headCard, ...(level ? [] : [sorrelFar(0, 0, 2.4 + q, .015, .3, .026)])];
    }
  }
}
