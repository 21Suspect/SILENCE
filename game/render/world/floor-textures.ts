import * as THREE from 'three';

/**
 * The floor's painted foliage (grass and sedge tufts, wood-sorrel leaves, flower heads), drawn at load on a canvas: no file and no
 * download. A grass tuft on one card shows two or three dozen tapered, bent blades, which as strips of triangles cost eight
 * each: a few such cards make a dense tuft for less than a sparse one of real strips. Colour and mask are two textures, the
 * colour carried out past the mask so that no mip averages a leaf with nothing. Colours are the leaves' own (sRGB, about .1
 * linear for a green blade), with no shade painted in (docs/lighting.md).
 */
const WIDE = 1536, HIGH = 1024;
/** A place on the sheet (u0, v0, u1, v1; v down, as glTF has it). */
export type Rect = readonly [number, number, number, number];
const cell = (x: number, y: number, w: number, h: number): Rect => [x / WIDE, y / HIGH, (x + w) / WIDE, (y + h) / HIGH];
/** A painted tuft's card: the part of its cell that has blades on it, and that part's share of the cell's width and height (the
 * card is cut down with it: a tuft covers a tenth to a fifth of its card, and every clear texel costs a fragment). */
export type Sheet = { rect: Rect; wide: number; tall: number };
const sheet = (x: number, y: number, side: number, top: number): Sheet => ({ rect: cell(x + 512 * side, y + 512 * top, 512 * (1 - 2 * side), 512 * (1 - top)), wide: 1 - 2 * side, tall: 1 - top });
export const FOLIAGE = {
  /** A tuft standing on the middle of its bottom edge: fresh green, green among last year's straw, short and fine. */
  tufts: [sheet(0, 0, 0, 0), sheet(512, 0, 0, 0), sheet(0, 512, .09, .3)],
  /** A sedge's long arching blades: green, and yellowing. */
  sedge: [sheet(1024, 0, 0, .2), sheet(1024, 512, 0, .2)],
  /** A wood sorrel leaf from above, three hearts joined in the middle; and one of its leaflets, base at the bottom. */
  sorrel: cell(512, 512, 256, 256),
  leaflet: cell(768 + 18, 512 + 8, 220, 244),
  /** A daisy's and a hawkweed's head, seen from above. */
  heads: [cell(512, 768, 256, 256), cell(768, 768, 256, 256)],
  /** A length of stalk (in the corner the leaflet leaves free). */
  stalk: cell(768 + 5, 512 + 160, 8, 84),
} as const;

type Surface = OffscreenCanvas | HTMLCanvasElement;
type Pen = OffscreenCanvasRenderingContext2D;
function surface(width: number, height: number): Surface | undefined {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  return canvas;
}

function random(seed: number) {
  let n = seed * 2654435761 >>> 0;
  return () => { n = Math.imul(n ^ (n >>> 15), 2246822519) >>> 0; n = Math.imul(n ^ (n >>> 13), 3266489917) >>> 0; return ((n ^= n >>> 16) >>> 0) / 4294967296; };
}

/** A shape drawn twice: in its colour on the colour sheet, and white on the mask. */
type Both = { colour: Pen; mask: Pen };
function shape(to: Both, path: (pen: Pen) => void, style: string | ((pen: Pen) => CanvasGradient)) {
  for (const pen of [to.colour, to.mask]) {
    pen.beginPath(); path(pen);
    pen.fillStyle = pen === to.mask ? '#fff' : typeof style === 'string' ? style : style(pen);
    pen.fill();
  }
}
/** A blade or a stalk along the curve from (x0, y0) by (cx, cy) to (x1, y1), `width` px at its foot, pointed at its tip. */
function blade(to: Both, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, width: number, colours: readonly [string, string, string]) {
  const at = (t: number) => [(1 - t) * (1 - t) * x0 + 2 * t * (1 - t) * cx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * t * (1 - t) * cy + t * t * y1];
  const left: number[][] = [], right: number[][] = [], middle: number[][] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, [x, y] = at(t), [ax, ay] = at(Math.min(1, t + .02)), [bx, by] = at(Math.max(0, t - .02));
    const l = Math.hypot(ax - bx, ay - by) || 1, nx = -(ay - by) / l, ny = (ax - bx) / l, half = width / 2 * (1 - t ** 1.8) + .5;
    left.push([x + nx * half, y + ny * half]); right.push([x - nx * half, y - ny * half]); middle.push([x, y]);
  }
  // (Reversed once: the path is drawn twice, on both sheets.)
  right.reverse();
  shape(to, pen => { pen.moveTo(left[0][0], left[0][1]); for (const [x, y] of left) pen.lineTo(x, y); for (const [x, y] of right) pen.lineTo(x, y); pen.closePath(); },
    pen => { const g = pen.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, colours[0]); g.addColorStop(.35, colours[1]); g.addColorStop(.82, colours[1]); g.addColorStop(1, colours[2]); return g; });
  // The midrib catches the light a little paler.
  const pen = to.colour;
  pen.beginPath(); pen.moveTo(x0, y0); for (let i = 1; i < 10; i++) pen.lineTo(middle[i][0], middle[i][1]);
  pen.strokeStyle = 'rgba(190,200,120,.14)'; pen.lineWidth = Math.max(1, width * .16); pen.stroke();
}

/** Foot, blade and tip colours. */
const FRESH: readonly (readonly [string, string, string])[] = [['#646036', '#43541f', '#5e6a2e'], ['#5e5e32', '#4c5d25', '#6c7236'], ['#666036', '#3b4b1b', '#526026'], ['#605c34', '#555829', '#766c3c']];
const DRY: readonly (readonly [string, string, string])[] = [['#5e5432', '#665c34', '#786c40'], ['#584e30', '#6c6238', '#7e7248'], ['#4a3c26', '#52422a', '#665234']];

/** A tuft in the 512 px cell at (ox, oy). */
function tuft(to: Both, ox: number, oy: number, seed: number, kind: 'fresh' | 'mixed' | 'fine') {
  const r = random(seed), count = kind === 'fine' ? 44 : 30, foot = oy + 510;
  const inside = (x: number, y: number) => [Math.min(ox + 506, Math.max(ox + 6, x)), Math.max(oy + 6, y)];
  for (let i = 0; i < count; i++) {
    const side = r() * 2 - 1, lean = side * Math.abs(side) * 1.1 + (r() - .5) * .3;
    const length = (kind === 'fine' ? 150 + 190 * r() : 240 + 250 * r()) * (1 - .3 * Math.abs(lean));
    const x = ox + 256 + (r() - .5) * 90 + lean * 16, droop = r() < .34 ? .3 + .5 * r() : .16 * r();
    const [cx, cy] = inside(x + Math.sin(lean) * length * .42, foot - Math.cos(lean) * length * .66);
    const [tx, ty] = inside(x + Math.sin(lean) * length + Math.sign(lean || 1) * droop * length * .3, foot - Math.cos(lean) * length * (1 - droop * .55));
    const dry = kind === 'mixed' ? r() < .24 : r() < .05, list = dry ? DRY : FRESH;
    blade(to, x, foot, cx, cy, tx, ty, (kind === 'fine' ? 5 : 9) + (kind === 'fine' ? 3 : 6) * r(), list[Math.floor(r() * list.length)]);
  }
  // A few seed stalks above the blades of the mixed tuft.
  if (kind === 'mixed') for (let i = 0; i < 5; i++) {
    const x = ox + 256 + (r() - .5) * 60, lean = (r() - .5) * .7, length = 390 + 100 * r();
    const [tx, ty] = inside(x + Math.sin(lean) * length, foot - Math.cos(lean) * length);
    blade(to, x, foot, (x + tx) / 2 + (r() - .5) * 30, (foot + ty) / 2, tx, ty, 4, ['#665a38', '#766844', '#867652']);
    for (let k = 0; k < 16; k++) {
      const t = .8 + .2 * k / 16, sx = x + (tx - x) * t + (k & 1 ? 7 : -7) * (1 - r() * .5), sy = foot + (ty - foot) * t;
      shape(to, pen => pen.ellipse(sx, sy, 3, 8, (k & 1 ? .5 : -.5) + lean, 0, Math.PI * 2), k % 3 ? '#7e6c46' : '#6a583a');
    }
  }
}

/** A sedge in the 512 px cell at (ox, oy): narrow blades that rise from a tight foot and arch over, their tips browning. */
function sedge(to: Both, ox: number, oy: number, seed: number, yellow: number) {
  const r = random(seed), foot = oy + 510;
  const inside = (x: number, y: number) => [Math.min(ox + 506, Math.max(ox + 6, x)), Math.min(oy + 508, Math.max(oy + 6, y))];
  for (let i = 0; i < 40; i++) {
    const side = r() * 2 - 1, lean = side * Math.abs(side) * .8 + (r() - .5) * .25, length = 300 + 200 * r(), droop = .25 + .75 * r() * r();
    const x = ox + 256 + (r() - .5) * 60, sign = Math.sign(lean) || 1;
    const [cx, cy] = inside(x + Math.sin(lean) * length * .5, foot - Math.cos(lean) * length * .92);
    const [tx, ty] = inside(x + Math.sin(lean) * length + sign * droop * length * .42, foot - Math.cos(lean) * length * (1 - droop * .78));
    const colours = r() < yellow ? ([['#565030', '#645e2e', '#7a6c38'], ['#524c2e', '#5c5a2c', '#6e6432']] as const)[Math.floor(r() * 2)] : ([['#5a5630', '#3a4c22', '#655a30'], ['#565232', '#334620', '#56602a'], ['#5e5a34', '#46561f', '#6e5c30']] as const)[Math.floor(r() * 3)];
    blade(to, x, foot, cx, cy, tx, ty, 6 + 5 * r(), colours);
  }
}

/** A wood sorrel leaflet: a heart `length` px from its base at (x, y) to its lobes, pointing along `turn`, folded along its
 * middle. */
function leaflet(to: Both, x: number, y: number, turn: number, length: number, colour: string) {
  const c = Math.cos(turn) * length, s = Math.sin(turn) * length;
  const p = (u: number, v: number) => [x + u * c - v * s, y + u * s + v * c] as const;
  shape(to, pen => {
    pen.moveTo(...p(0, 0));
    pen.bezierCurveTo(...p(.12, -.12), ...p(.46, -.45), ...p(.75, -.44));
    pen.bezierCurveTo(...p(.98, -.43), ...p(1.02, -.14), ...p(.85, 0));
    pen.bezierCurveTo(...p(1.02, .14), ...p(.98, .43), ...p(.75, .44));
    pen.bezierCurveTo(...p(.46, .45), ...p(.12, .12), ...p(0, 0));
    pen.closePath();
  }, pen => { const g = pen.createRadialGradient(x, y, 2, x, y, length); g.addColorStop(0, '#5c6630'); g.addColorStop(.4, colour); g.addColorStop(1, '#374a1d'); return g; });
  // The fold along the middle and a few veins off it.
  const pen = to.colour;
  pen.strokeStyle = 'rgba(150,166,100,.4)'; pen.lineWidth = length / 50;
  pen.beginPath(); pen.moveTo(...p(.04, 0)); pen.lineTo(...p(.78, 0)); pen.stroke();
  pen.lineWidth = length / 110; pen.strokeStyle = 'rgba(150,166,100,.26)';
  for (const [u, v] of [[.28, .22], [.45, .32], [.6, .32]]) for (const side of [-1, 1]) { pen.beginPath(); pen.moveTo(...p(u - .13, 0)); pen.quadraticCurveTo(...p(u, v * side * .45), ...p(u + .1, v * side)); pen.stroke(); }
}

/** A flower's head in the 256 px cell at (ox, oy): two rings of narrow petals round a yellow eye. */
function head(to: Both, ox: number, oy: number, seed: number, petals: number, width: number, colours: readonly string[], eye: readonly [string, string], eyeRadius: number) {
  const r = random(seed), x = ox + 128, y = oy + 128;
  for (const [reach, offset] of [[118, 0], [92, .5]] as const) for (let i = 0; i < petals; i++) {
    const turn = (i + offset + (r() - .5) * .3) / petals * Math.PI * 2, length = reach * (.85 + .18 * r());
    shape(to, pen => pen.ellipse(x + Math.cos(turn) * length / 2, y + Math.sin(turn) * length / 2, length / 2, width, turn, 0, Math.PI * 2), colours[Math.floor(r() * colours.length)]);
  }
  shape(to, pen => pen.arc(x, y, eyeRadius, 0, Math.PI * 2), eye[0]);
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * eyeRadius * .8;
    to.colour.beginPath(); to.colour.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 3.4, 0, Math.PI * 2); to.colour.fillStyle = eye[1]; to.colour.fill();
  }
}

export type Foliage = { map: THREE.Texture; alpha: THREE.Texture };

/** The two textures. Without a canvas (tests) both are one clear texel: the cards are built and draw nothing. */
export async function paintFoliage(): Promise<Foliage> {
  const blank = () => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); t.needsUpdate = true; return t; };
  const colourSheet = surface(WIDE, HIGH), maskSheet = surface(WIDE, HIGH);
  const colour = colourSheet?.getContext('2d') as Pen | null | undefined, mask = maskSheet?.getContext('2d') as Pen | null | undefined;
  if (!colourSheet || !maskSheet || !colour || !mask || typeof createImageBitmap !== 'function') return { map: blank(), alpha: blank() };
  // Behind each cell's leaves, their own colour.
  const backs: [number, number, number, number, string][] = [[0, 0, 512, 512, '#495824'], [512, 0, 512, 512, '#58572e'], [0, 512, 512, 512, '#495822'],
    [1024, 0, 512, 512, '#3f4f22'], [1024, 512, 512, 512, '#545030'], [512, 512, 512, 256, '#425622'], [512, 768, 256, 256, '#c4c1b4'], [768, 768, 256, 256, '#bc9b28']];
  for (const [x, y, w, h, style] of backs) { colour.fillStyle = style; colour.fillRect(x, y, w, h); }
  mask.fillStyle = '#000'; mask.fillRect(0, 0, WIDE, HIGH);
  const to = { colour, mask }, later = () => new Promise<void>(resolve => setTimeout(resolve));
  const cells = [
    () => tuft(to, 0, 0, 11, 'fresh'), () => tuft(to, 512, 0, 23, 'mixed'), () => tuft(to, 0, 512, 37, 'fine'),
    () => sedge(to, 1024, 0, 83, .04), () => sedge(to, 1024, 512, 97, .22),
    () => {
      // The whole leaf, and one leaflet by itself beside the stalks' stuff.
      for (let i = 0; i < 3; i++) leaflet(to, 640, 640, -Math.PI / 2 + i * Math.PI * 2 / 3 + .06 * (i - 1), 118 - 6 * i, i ? '#41571f' : '#465d22');
      leaflet(to, 896, 762, -Math.PI / 2, 240, '#435a21');
      blade(to, 777, 760, 777, 716, 777, 670, 9, ['#665a3c', '#56632e', '#56632e']);
    },
    // Off-white (.55 linear) and hawkweed's yellow.
    () => { head(to, 512, 768, 61, 19, 9, ['#c6c3b6', '#bdbbae', '#ccc9bc'], ['#b89226', '#d0ac3a'], 26); head(to, 768, 768, 71, 26, 6, ['#c09e22', '#b08c1c', '#caa82a'], ['#a8801a', '#c49a22'], 24); },
  ];
  for (const draw of cells) { draw(); await later(); }
  const texture = async (sheet: Surface) => {
    const t = new THREE.Texture(await createImageBitmap(sheet));
    t.flipY = false; t.needsUpdate = true;
    return t;
  };
  const map = await texture(colourSheet), alpha = await texture(maskSheet);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, alpha };
}
