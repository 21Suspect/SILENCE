import * as THREE from 'three';
import { Parts, card, random, smooth, tube, v3 } from './tree-parts';
import { CONIFER_SPRAYS } from './conifer';
import { BROADLEAF_CELLS } from './broadleaf';
import { foliageLite, leafCoverTest, leafLight, skyOcclusion } from './foliage-shading';

/**
 * The young growth of the forest (`cell.young`, docs/forest.md section 2): spruce from knee height to 7 m branched to the
 * ground in whorls, young pine, birch whips and small birches, oak and hazel bushes. It is what stands between the floor and
 * the crowns; without it a walk was bare poles on a lawn.
 *
 * Each variant is one geometry per level: its wood and its foliage together, drawn with the species' own needle or leaf
 * atlas (so their colour is the big trees'). Wood vertices carry `flatWood` 1 and take their vertex colour as it is, uncut by
 * the atlas's mask: a variant is then one draw per level instead of two, and the existing batcher's draws stay few.
 * Models are built at real size in metres and scaled a little by each tree's `tall`; the near one (under 1,500 triangles)
 * hands over to the far one (under 200) across the crowns' band (forest.ts, 22 to 30 m), and the far one dissolves into
 * its impostor across YOUNG_FADE to YOUNG_RANGE.
 */
export type YoungSpecies = 0 | 1 | 2 | 3;
/** What grows: the foliage atlas is pine, spruce, birch (birch and hazel) or oak. */
export type YoungForm = 'pine' | 'spruce' | 'whip' | 'birch' | 'oak' | 'hazel';
export type YoungPlan = { form: YoungForm; height: number; seed: number };
export const YOUNG_PLANS: readonly YoungPlan[] = [
  { form: 'pine', height: 1.5, seed: 1 }, { form: 'pine', height: 3.4, seed: 2 }, { form: 'pine', height: 6, seed: 3 },
  { form: 'spruce', height: 1.2, seed: 4 }, { form: 'spruce', height: 2.4, seed: 5 }, { form: 'spruce', height: 4.2, seed: 6 }, { form: 'spruce', height: 6.6, seed: 7 },
  { form: 'whip', height: 1.1, seed: 16 }, { form: 'whip', height: 2.4, seed: 8 }, { form: 'whip', height: 4.2, seed: 9 }, { form: 'birch', height: 5, seed: 10 }, { form: 'birch', height: 7, seed: 11 },
  { form: 'oak', height: 1.5, seed: 12 }, { form: 'oak', height: 3.2, seed: 13 }, { form: 'hazel', height: 1.1, seed: 17 }, { form: 'hazel', height: 2.4, seed: 14 }, { form: 'hazel', height: 4, seed: 15 },
];
export const YOUNG_SPECIES: Record<YoungForm, YoungSpecies> = { pine: 0, spruce: 1, whip: 2, birch: 2, hazel: 2, oak: 3 };
/** The far level dissolves into its impostor over these metres. */
export const YOUNG_FADE = 62, YOUNG_RANGE = 76;
/** Young trees within this distance cast sun shadows (from their far level: the sprays of a near one are too many to redraw). */
export const YOUNG_SHADOW = 34;

export type YoungModel = {
  near: THREE.BufferGeometry; far: THREE.BufferGeometry;
  /** The model's height in metres and its widest reach from the foot's axis. */
  height: number; reach: number; species: YoungSpecies; form: YoungForm;
  /** Stem radius a metre up (0 for a bush of many stems). */
  stem: number;
};

/**
 * Which variant a young tree of kind 0..7 takes (the trees' own kinds: 0,1 pine, 2,3 spruce, 4,5 birch, 6 oak, 7 hazel): the
 * nearest in height, now and then its neighbour, so a thicket of one age is not one model repeated.
 */
export function youngModelOf(kind: number, tall: number, seed: number) {
  const k = ((Math.floor(kind) % 8) + 8) % 8;
  const forms: readonly YoungForm[] = k < 2 ? ['pine'] : k < 4 ? ['spruce'] : k < 6 ? ['whip', 'birch'] : k === 6 ? ['oak'] : ['hazel'];
  let best = -1, second = -1, bestD = Infinity, secondD = Infinity;
  for (let i = 0; i < YOUNG_PLANS.length; i++) {
    const p = YOUNG_PLANS[i];
    if (!forms.includes(p.form)) continue;
    const d = Math.abs(Math.log(Math.max(.3, tall) / p.height));
    if (d < bestD) { second = best; secondD = bestD; best = i; bestD = d; }
    else if (d < secondD) { second = i; secondD = d; }
  }
  return second >= 0 && secondD - bestD < .25 && (seed & 3) === 0 ? second : best;
}

/** The instance's scales: its height over the model's, the width a little by how bushy it is. */
export function youngScale(model: { height: number }, tall: number, dense: number) {
  const s = tall / model.height;
  return { height: s, width: s * (.86 + .28 * Math.min(1, Math.max(0, dense))) };
}

type Light = (p: THREE.Vector3) => [number, THREE.Vector3];
type Build = {
  /** Foliage and wood of the near and the far level. */
  leaves: Parts; wood: Parts; farLeaves: Parts; farWood: Parts;
  rnd: () => number; range: (a: number, b: number) => number; H: number; phase: number;
};

const up = v3(0, 1, 0);
/** Flat bark colours (linear): the young stems are too thin to show a scan. */
/** Needle litter at the foot (linear). */
const LITTER = [.07, .05, .03] as const;
const WOOD = {
  spruce: [.052, .04, .03], pine: [.062, .05, .039], twig: [.07, .05, .037], whip: [.095, .072, .054], white: [.3, .285, .255], black: [.04, .035, .03],
  oak: [.062, .05, .037], hazel: [.1, .08, .058],
} as const;
/** A tube in a flat bark colour (tube() gives a shade; the tint carries the colour). */
function stick(out: Parts, at: (t: number) => THREE.Vector3, r0: number, r1: number, sides: number, segments: number, colour: readonly number[], shade: (t: number) => number = () => 1) {
  tube(out, at, t => r0 + (r1 - r0) * t, sides, segments, 0, 0, shade, 1, 0, colour);
}
/** The foot: the stem flares into the needle litter, so nothing meets the ground in a line (the smallest have no seat of soil). */
function foot(b: Build, r: number, colour: readonly number[]) {
  const out = b.wood, from = out.c.length, rise = .05 + r * 2.2;
  stick(out, t => v3(0, -.045 + (rise + .045) * t, 0), r, r, 9, 3, colour);
  for (let i = from, v = 0; i < out.c.length; i += 3, v++) {
    const k = Math.floor(v / 10) / 3, lobe = 1 + .55 * Math.max(0, Math.sin((v % 10) / 9 * Math.PI * 6 + b.phase)), flare = 1.08 + (1.1 + .008 / r) * lobe * (1 - k) ** 2.4;
    out.p[i] *= flare; out.p[i + 2] *= flare;
    const bark = smooth(k, .1, .8);
    for (let c = 0; c < 3; c++) out.c[i + c] = LITTER[c] + (colour[c] - LITTER[c]) * bark;
  }
}
/** Brightens the far end of the card just laid: this year's growth, fresh and yellow-green. */
function freshen(out: Parts) {
  for (let i = out.c.length - 6; i < out.c.length; i += 3) { out.c[i] *= 1.24; out.c[i + 1] *= 1.27; out.c[i + 2] *= .9; }
}
/** Lit as a small crown: outer and upper sprays open to the sky, the inner and lower ones less (card() writes it as
 *  occlusion; over 1 is a lighter spray); normals lean outward. */
function crownLight(axis: (y: number) => THREE.Vector3, reachAt: (y: number) => number, H: number, inner = .55, depth = .8): Light {
  const n = v3();
  return p => {
    const c = axis(p.y), dx = p.x - c.x, dz = p.z - c.z, r = Math.hypot(dx, dz), outer = Math.min(1, r / Math.max(.15, reachAt(p.y)));
    const height = Math.min(1, Math.max(0, p.y / H));
    n.set(dx / Math.max(r, .01) * .75, .5 + .45 * height, dz / Math.max(r, .01) * .75).normalize();
    return [(inner + (1.12 - inner) * Math.pow(outer, depth)) * (.82 + .18 * height), n];
  };
}

/**
 * A young spruce: whorls from the ground, the lower boughs long and drooping at their tips, the upper ones short and rising;
 * small flat sprays along each, tipped at angles so it has body seen level with them, dark within and fresh at the tips.
 */
function spruce(b: Build) {
  const { rnd, range, H } = b;
  const lean = range(-.02, .02) * H, wob = range(.005, .015) * H;
  const axis = (y: number) => v3(lean * (y / H) ** 2 + Math.sin(y * 1.7 + b.phase) * wob * (y / H), y, Math.cos(y * 1.3 + b.phase) * wob * .6 * (y / H));
  const base = H * .2 + .19, reachAt = (y: number) => base * Math.pow(Math.max(0, 1 - y / (H * 1.03)), .82) + .07;
  const light = crownLight(axis, reachAt, H, .34, 1.25), r0 = .008 + H * .0095;
  foot(b, r0, WOOD.spruce);
  stick(b.wood, t => axis(t * H * .97).setY(t * H * .97 - .04), r0, .005, 5, 7, WOOD.spruce);
  stick(b.farWood, t => axis(t * H * .9).setY(t * H * .9 - .04), r0, .01, 3, 2, WOOD.spruce);
  const sprays = CONIFER_SPRAYS.spruce;
  const spacing = .115 + H * .039;
  const dir = v3(), along = v3(), across = v3(), tan = v3();
  let y = .02 * H + range(.02, .08), whorl = 0;
  while (y < H * .9) {
    const n = 5 + (rnd() < .4 ? 1 : 0), turn = rnd() * Math.PI * 2, k = y / H, base_ = axis(y);
    for (let j = 0; j < n; j++) {
      const a = turn + j / n * Math.PI * 2 + range(-.35, .35);
      const L = Math.max(.12, reachAt(y) * range(.78, 1.2));
      dir.set(Math.cos(a), 0, Math.sin(a));
      const rise = -.16 + .62 * k + range(-.1, .1), sag = .34 * (1 - k) + .08;
      const s = base_.clone(), d = dir.clone();
      const path = (t: number) => s.clone().addScaledVector(d, L * t).setY(Math.max(.02, s.y + L * (rise * t - sag * t * t + sag * .3 * t ** 4)));
      // Only the longest boughs show their wood; the rest is under its own sprays.
      if (L > 1.45) stick(b.wood, path, .006 + L * .006, .003, 3, 1, WOOD.twig);
      const size = Math.min(.5, .15 + L * .25);
      const count = Math.max(1, Math.round(L / (size * (H > 5 ? .46 : .38))));
      for (let i = 0; i < count; i++) {
        const t = (i + .15) / (count + .35);
        const p = path(t);
        tan.subVectors(path(Math.min(1, t + .05)), path(Math.max(0, t - .05))).normalize();
        // Alternate sides of the bough, tipped every way so it has body seen level with it; hanging ones give the lower
        // boughs their curtain.
        const side = (i + whorl + j) % 2 ? 1 : -1, hang = k < .6 && rnd() < .25;
        along.copy(tan).applyAxisAngle(up, side * range(.3, .95)).setY(tan.y - (hang ? range(.45, .95) : range(.02, .25)) - .18 * t).normalize();
        const length = size * range(.85, 1.15);
        across.crossVectors(up, along).normalize().applyAxisAngle(along, range(-1.1, 1.1));
        card(b.leaves, p, along, across, length, sprays[Math.floor(rnd() * 3)], .1, 1, light);
      }
      // The leading spray straight out along the bough, its tip bowed, the newest needles on it.
      const tip = path(.72);
      tan.subVectors(path(1), path(.82)).normalize(); tan.y -= .12; tan.normalize();
      const length = Math.max(.11, size * .84);
      across.crossVectors(up, tan).normalize().applyAxisAngle(tan, range(-.6, .6));
      card(b.leaves, tip, tan, across, length, sprays[Math.floor(rnd() * 4)], -.1, 1, light);
      freshen(b.leaves);
    }
    // Closer toward the top, where the boughs are short and the years' growth shows.
    y += spacing * (1.16 - .44 * k) * range(.84, 1.18); whorl++;
  }
  // The leader: upright sprays round the spire.
  const top = axis(H * .87);
  for (let s = 0; s < 3; s++) {
    along.set(Math.cos(s * 2.1 + b.phase) * .22, 1, Math.sin(s * 2.1 + b.phase) * .22).normalize();
    across.crossVectors(up, along).normalize();
    card(b.leaves, top, along, across, H * .11 + .08, sprays[0], .04, 1, light);
    card(b.farLeaves, top, along, across, H * .15 + .09, sprays[0], .04, 1, light);
  }
  // Far: tiers of a few broad boughs.
  const tiers = Math.round(Math.min(8, 3 + H));
  for (let i = 0; i < tiers; i++) {
    const yy = H * (.14 + .72 * i / tiers), turn = rnd() * Math.PI * 2, c = axis(yy);
    for (let j = 0; j < 6; j++) {
      const a = turn + j / 6 * Math.PI * 2 + range(-.3, .3), L = reachAt(yy) * range(.95, 1.25), length = Math.max(.32, L * 1.3);
      along.set(Math.cos(a), range(-.36, 0) + .5 * i / tiers, Math.sin(a)).normalize();
      across.crossVectors(up, along).normalize().applyAxisAngle(along, (j % 2 ? 1 : -1) * range(.5, 1.05));
      card(b.farLeaves, c, along, across, length, sprays[Math.floor(rnd() * 3)], .1, 1, light);
    }
  }
}

/**
 * A young Scots pine: a whorl for every year's growth, each branch leaving at 45 to 60 degrees and turning up into an upright
 * candle; the needles stand in brushes round the ends of the shoots, bare wood behind them.
 */
function pine(b: Build) {
  const { rnd, range, H } = b;
  const lean = range(-.03, .03) * H, wob = range(.006, .016) * H;
  const axis = (y: number) => v3(lean * (y / H) ** 1.6 + Math.sin(y * 1.1 + b.phase) * wob * (y / H), y, Math.cos(y * .9 + b.phase) * wob * (y / H));
  const base = H * .15 + .2, reachAt = (y: number) => base * Math.pow(Math.max(.02, 1 - y / (H * 1.06)), .5) + .06;
  const light = crownLight(axis, reachAt, H, .55), r0 = .011 + H * .0105;
  foot(b, r0, WOOD.pine);
  stick(b.wood, t => axis(t * H * .93).setY(t * H * .93 - .04), r0, .008, 6, 8, WOOD.pine);
  stick(b.farWood, t => axis(t * H * .85).setY(t * H * .85 - .04), r0, .014, 3, 2, WOOD.pine);
  const brush = CONIFER_SPRAYS.pine[0], other = CONIFER_SPRAYS.pine[1];
  const dir = v3(), along = v3(), across = v3(), tan = v3();
  const size = Math.min(.5, .31 + H * .033);
  /** A brush of needles round a shoot's end: cards crossed about its axis. */
  const tuft = (at: THREE.Vector3, axisOf: THREE.Vector3, length: number, cards: number) => {
    const turn = rnd() * Math.PI;
    for (let c = 0; c < cards; c++) {
      along.copy(axisOf).add(v3(range(-.22, .22), range(-.05, .2), range(-.22, .22))).normalize();
      across.crossVectors(Math.abs(along.y) > .94 ? v3(1, 0, 0) : up, along).normalize().applyAxisAngle(along, turn + c * Math.PI / cards + range(-.3, .3));
      card(b.leaves, at.clone().addScaledVector(along, -length * .42), along, across, length * range(.86, 1.14), brush, .02, 1, light);
    }
  };
  const annual = .11 + H * .056;
  let y = H * (H > 4 ? range(.22, .28) : range(.13, .17));
  while (y < H * .86) {
    const n = 3 + Math.floor(rnd() * (H > 5 ? 1.6 : 2.6)), turn = rnd() * Math.PI * 2, k = y / H, c = axis(y);
    for (let j = 0; j < n; j++) {
      const a = turn + j / n * Math.PI * 2 + range(-.35, .35), out = reachAt(y) * range(.8, 1.15);
      dir.set(Math.cos(a), 0, Math.sin(a));
      // Steeper toward the top; the old lower ones have been pressed down by their own weight.
      const elevation = .62 + .38 * k + range(-.1, .12), L = Math.min(out / Math.max(.5, Math.cos(elevation)), Math.max(.14, H * .93 - y));
      const s = c.clone(), d = dir.clone(), flat = Math.cos(elevation) * .93, climb = Math.sin(elevation) * .72;
      const path = (t: number) => s.clone().addScaledVector(d, L * flat * t).setY(s.y + L * (climb * t + .3 * t * t * t));
      stick(b.wood, path, .005 + L * .009, .005, 3, 2, WOOD.pine);
      const end = path(1);
      tan.subVectors(end, path(.82)).normalize().lerp(up, .35).normalize();
      tuft(end, tan.clone(), size * 1.12, 3);
      // Side shoots, each ending in a brush of its own.
      for (let q = 0, shoots = L > .45 ? 2 : 1; q < shoots; q++) {
        const from = path(q ? .74 : .52), side = (q + j) % 2 ? 1 : -1;
        const away = d.clone().applyAxisAngle(up, side * range(.55, 1.05));
        const to = from.clone().addScaledVector(away, L * range(.18, .3)).add(v3(0, L * range(.1, .24), 0));
        stick(b.wood, t => from.clone().lerp(to, t), .004 + L * .004, .004, 3, 1, WOOD.pine);
        tuft(to, to.clone().sub(from).normalize().lerp(up, .45).normalize(), size * .9, 2);
      }
      tan.subVectors(path(1), path(.7)).normalize().lerp(up, .3).normalize(); across.crossVectors(up, tan).normalize().applyAxisAngle(tan, range(-.8, .8));
      card(b.farLeaves, path(.66), tan, across, Math.max(.26, size * 1.5), brush, -.03, 1, light);
      card(b.farLeaves, path(.4), tan, across.applyAxisAngle(tan, 1.5), Math.max(.22, size * 1.25), other, -.03, 1, light);
    }
    y += annual * range(.82, 1.2);
  }
  // The leading candle and the buds round it.
  const top = axis(H * .9);
  tuft(top, v3(0, 1, 0), size * 1.25, 3);
  for (let q = 0; q < 4; q++) {
    const a = q * 1.6 + b.phase;
    tuft(axis(H * .83).add(v3(Math.cos(a) * size * .42, 0, Math.sin(a) * size * .42)), v3(Math.cos(a) * .45, 1, Math.sin(a) * .45).normalize(), size, 1);
  }
  for (let s = 0; s < 3; s++) {
    along.set(Math.cos(s * 2.4 + b.phase) * .4, 1, Math.sin(s * 2.4 + b.phase) * .4).normalize();
    across.crossVectors(up, along).normalize();
    card(b.farLeaves, axis(H * .82), along, across, H * .09 + .24, brush, -.03, 1, light);
  }
}

/** A birch whip or a small birch: one slender stem with a kink or two, thin boughs rising and arching, small hanging sprays. */
function birch(b: Build, small: boolean) {
  const { rnd, range, H } = b;
  const bow = range(.012, .034) * H, lean = range(-.02, .03) * H, cz = Math.cos(b.phase), sz = Math.sin(b.phase);
  const axis = (y: number) => {
    const k = y / H, bend = bow * Math.sin(Math.min(1, k) * Math.PI) + lean * k * k;
    return v3(cz * bend + Math.sin(y * 2.3 + b.phase) * .012 * H * k, y, sz * bend + Math.cos(y * 1.9 + b.phase) * .012 * H * k);
  };
  const reachAt = (y: number) => (H * .13 + .16) * (1 - .55 * Math.max(0, y / H - .5)) + .08;
  const light = crownLight(axis, reachAt, H, .62), r0 = .007 + H * (small ? .0085 : .0068);
  // A small birch turns white low down, black where boughs broke off; a whip is still brown.
  const white = small && H > 4;
  foot(b, r0, white ? WOOD.white.map((v, i) => (v + WOOD.black[i]) * .4) : WOOD.whip);
  const stemPath = (t: number) => axis(t * H * .96).setY(t * H * .96 - .04);
  const before = b.wood.c.length;
  stick(b.wood, stemPath, r0, .004, 5, 10, white ? WOOD.white : WOOD.whip);
  stick(b.farWood, stemPath, r0 * 1.1, .006, 3, 3, white ? WOOD.white : WOOD.whip);
  if (white) for (let i = before; i < b.wood.c.length; i += 3) {
    const y = b.wood.p[i + 1], a = Math.atan2(b.wood.p[i + 2], b.wood.p[i]);
    const mark = smooth(Math.sin(y * 11 + a * 2 + b.phase) * .6 + Math.sin(y * 27 - a * 3) * .4, .35, .75), low = 1 - smooth(y, .2, 1.1), twig = smooth(y, H * .6, H * .85);
    for (let c = 0; c < 3; c++) {
      let v = WOOD.white[c] as number;
      v = v + (WOOD.black[c] - v) * Math.max(mark * .8, low * .7);
      b.wood.c[i + c] = v + (WOOD.whip[c] - v) * twig;
    }
  }
  const dir = v3(), along = v3(), across = v3(), tan = v3();
  const cells = BROADLEAF_CELLS.birch;
  // The far level's few broad sprays, smaller on the smallest whips so they do not grow them.
  const broad = Math.min(1, .35 + H * .2);
  const first = small ? .3 : .24, count = Math.round(small ? 16 + H * 2.6 : 9 + H * 2.4);
  for (let j = 0; j < count; j++) {
    const k = first + (1 - first) * (j + rnd() * .6) / count * .93, y = H * k, a = j * 2.399963 + b.phase + range(-.4, .4);
    const L = Math.max(.18, (H * (small ? .24 : .17) + .12) * (1.08 - .72 * k) * range(.75, 1.2));
    dir.set(Math.cos(a), 0, Math.sin(a));
    const s = axis(y), d = dir.clone(), rise = range(.75, 1.35), sag = range(.3, .65);
    const path = (t: number) => s.clone().addScaledVector(d, L * t * .8).setY(s.y + L * (rise * t * .8 - sag * t * t));
    stick(b.wood, path, .003 + L * .006, .0022, 3, 2, L > .9 && white ? WOOD.whip : WOOD.twig);
    const size = small ? range(.3, .42) : range(.22, .32);
    const sprays = Math.max(4, Math.round(L * (small ? 11.5 : 14)));
    for (let i = 0; i < sprays; i++) {
      const t = .25 + .75 * (i + rnd() * .6) / sprays, p = path(Math.min(1, t));
      tan.subVectors(path(Math.min(1, t + .05)), path(Math.max(0, t - .05))).normalize();
      along.copy(tan).setY(Math.min(tan.y, -.15) - range(.25, .9)).normalize().applyAxisAngle(up, range(-1.2, 1.2));
      across.crossVectors(up, along).normalize().applyAxisAngle(along, range(-1.4, 1.4));
      if (across.lengthSq() < .01) across.set(1, 0, 0);
      card(b.leaves, p, along, across, size * range(.8, 1.15), cells[Math.floor(rnd() * 4)], -.08, 1, light);
    }
    if (j % 2 === 0 || H < 3) {
      const p = path(.7);
      along.set(d.x * .5, -.75, d.z * .5).normalize(); across.crossVectors(up, along).normalize().applyAxisAngle(along, range(-1, 1));
      card(b.farLeaves, p.setY(p.y + size * .8 * broad), along, across, size * 2.7 * broad, cells[Math.floor(rnd() * 4)], -.06, 1, light);
    }
  }
  const top = axis(H * .95);
  for (let i = 0; i < 5; i++) {
    along.set(Math.cos(i * 1.26) * .7, range(-.5, .3), Math.sin(i * 1.26) * .7).normalize(); across.crossVectors(up, along).normalize().applyAxisAngle(along, range(-1, 1));
    card(b.leaves, top, along, across, small ? .32 : .23, cells[i % 4], -.05, 1, light);
  }
  along.set(.2, -.6, .1).normalize(); across.crossVectors(up, along).normalize();
  card(b.farLeaves, top.setY(top.y + .25 * broad), along, across, (small ? .75 : .55) * broad, cells[0], -.05, 1, light);
}

/** An oak or hazel bush: several stems from one foot fanning out, the leaves in clumps along their upper halves. */
function bush(b: Build, hazel: boolean) {
  const { rnd, range, H } = b;
  const stems = hazel ? 7 + Math.floor(rnd() * 4) : 3 + Math.floor(rnd() * 3);
  const spread = H * (hazel ? .36 : .42) + .12;
  const centre = v3(0, H * .62, 0);
  const n = v3();
  const light: Light = p => {
    const dx = (p.x - centre.x) / spread, dy = (p.y - centre.y) / (H * .45), dz = (p.z - centre.z) / spread;
    const outer = Math.min(1, Math.hypot(dx, dy, dz));
    n.set(dx * .9, dy * .7 + .5, dz * .9).normalize();
    return [(.5 + .62 * Math.pow(outer, .9)) * (.82 + .18 * Math.min(1, p.y / H)), n];
  };
  const cells = hazel ? BROADLEAF_CELLS.birch : BROADLEAF_CELLS.oak;
  const colour = hazel ? WOOD.hazel : WOOD.oak;
  const dir = v3(), along = v3(), across = v3(), tan = v3();
  const leaf = (p: THREE.Vector3, t: THREE.Vector3, size: number, out: Parts) => {
    along.copy(t).applyAxisAngle(up, range(-1.4, 1.4)).setY(t.y * .2 + range(-.25, .35)).normalize();
    across.crossVectors(up, along).normalize().applyAxisAngle(along, range(-1.1, 1.1));
    if (across.lengthSq() < .01) across.set(1, 0, 0);
    card(out, p, along, across, size, cells[Math.floor(rnd() * 4)], hazel ? -.05 : .1, 1, light);
  };
  foot(b, .012 + H * .007, colour);
  for (let j = 0; j < stems; j++) {
    const a = j / stems * Math.PI * 2 + b.phase + range(-.5, .5);
    dir.set(Math.cos(a), 0, Math.sin(a));
    const tall = H * range(.62, 1) * (j === 0 ? 1.05 : 1), out = spread * range(.35, 1) * (j === 0 ? .3 : 1), d = dir.clone();
    const side = v3(-d.z, 0, d.x), kink = range(-.12, .12) * H;
    // Stems leave the foot steeply and arch over at the top.
    const path = (t: number) => v3().addScaledVector(d, .03 + out * (.35 * t + .65 * t * t)).addScaledVector(side, kink * Math.sin(t * Math.PI))
      .setY(tall * (hazel ? 1.12 * t - .16 * t * t * t : t * (1.02 - .06 * t)) - .04);
    const r0 = .006 + tall * (hazel ? .0055 : .0095);
    stick(b.wood, path, r0, .004, 4, 5, colour);
    if (j % (hazel ? 2 : 1) === 0) stick(b.farWood, path, r0, .008, 3, 2, colour);
    const count = Math.round((hazel ? 12 + tall * 5.6 : 30 + tall * 17));
    for (let i = 0; i < count; i++) {
      const t = (hazel ? .32 : .28) + (hazel ? .68 : .72) * (i + rnd()) / count, at = path(Math.min(1, t));
      tan.subVectors(path(Math.min(1, t + .05)), path(Math.max(0, t - .05))).normalize();
      // A short twig off the stem carries the spray out into the bush.
      const reach = range(.05, .3) * (H * .3 + .35) * (1.3 - t), turn = rnd() * Math.PI * 2;
      const p = at.clone().add(v3(Math.cos(turn) * reach, range(-.3, .5) * reach, Math.sin(turn) * reach));
      if (i % (hazel ? 4 : 7) === 0) stick(b.wood, u => at.clone().lerp(p, u), .0042, .002, 3, 1, colour);
      leaf(p, tan, (hazel ? range(.33, .49) : range(.23, .36)) * (H < 2 ? .75 : 1), b.leaves);
    }
    const far = Math.max(3, Math.round(count / 7.5));
    for (let i = 0; i < far; i++) {
      const t = .4 + .6 * (i + rnd() * .5) / far, at = path(Math.min(1, t));
      tan.subVectors(path(Math.min(1, t + .05)), path(Math.max(0, t - .05))).normalize();
      leaf(at, tan, (hazel ? range(.66, .9) : range(.6, .84)) * (H < 2 ? .72 : 1), b.farLeaves);
    }
  }
}

/** Wood and foliage as one geometry, `flatWood` 1 on the wood; `lod` for the crowns' dither between the levels. */
function merge(wood: Parts, leaves: Parts, lod: number, tint: readonly number[]) {
  const w = wood.geometry(false), l = leaves.geometry(true, lod);
  const wn = w.getAttribute('position').count, ln = l.getAttribute('position').count, out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color', 'skyHidden'] as const) {
    const size = w.getAttribute(name).itemSize, array = new Float32Array((wn + ln) * size);
    array.set(w.getAttribute(name).array as Float32Array, 0); array.set(l.getAttribute(name).array as Float32Array, wn * size);
    out.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  // The lowest sprays lie along the floor rather than passing into it (a card through the ground is cut off in a line).
  const position = out.getAttribute('position').array as Float32Array;
  for (let i = wn; i < wn + ln; i++) if (position[i * 3 + 1] < 0) position[i * 3 + 1] *= .2;
  const color = out.getAttribute('color').array as Float32Array;
  for (let i = wn; i < wn + ln; i++) for (let c = 0; c < 3; c++) color[i * 3 + c] *= tint[c];
  const flat = new Float32Array(wn + ln); flat.fill(1, 0, wn);
  out.setAttribute('flatWood', new THREE.BufferAttribute(flat, 1));
  out.setAttribute('crownLod', new THREE.BufferAttribute(new Float32Array(wn + ln).fill(lod), 1));
  const index = new (wn + ln > 65535 ? Uint32Array : Uint16Array)(w.index!.count + l.index!.count);
  index.set(w.index!.array, 0);
  for (let i = 0; i < l.index!.count; i++) index[w.index!.count + i] = l.index!.getX(i) + wn;
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

export function buildYoungTree(plan: YoungPlan): YoungModel {
  const rnd = random(plan.seed * 9173 + 61), range = (a: number, c: number) => a + rnd() * (c - a);
  const b: Build = { leaves: new Parts(), wood: new Parts(), farLeaves: new Parts(), farWood: new Parts(), rnd, range, H: plan.height, phase: rnd() * Math.PI * 2 };
  if (plan.form === 'spruce') spruce(b);
  else if (plan.form === 'pine') pine(b);
  else if (plan.form === 'whip' || plan.form === 'birch') birch(b, plan.form === 'birch');
  else bush(b, plan.form === 'hazel');
  const species = YOUNG_SPECIES[plan.form];
  // The greens of the grown trees of the same atlas (conifer.ts and broadleaf.ts tints).
  const tint = species === 0 ? [.82, 1.14, .84] : species === 1 ? [.9, 1.12, .9] : plan.form === 'hazel' ? [.98, 1.02, .9] : species === 2 ? [1, 1, .95] : [.82, .94, .95];
  const near = merge(b.wood, b.leaves, 0, tint), far = merge(b.farWood, b.farLeaves, 1, tint);
  const p = near.getAttribute('position');
  let reach = 0, height = 0;
  for (let i = 0; i < p.count; i++) { reach = Math.max(reach, Math.hypot(p.getX(i), p.getZ(i))); height = Math.max(height, p.getY(i)); }
  // The height as grown (the leader and its needles stand a little over the plan's): a tree is scaled to its `tall` by it.
  return { near, far, height, reach, species, form: plan.form, stem: plan.form === 'oak' || plan.form === 'hazel' ? 0 : .006 + plan.height * .008 };
}

export function buildYoungTrees() { return YOUNG_PLANS.map(buildYoungTree); }

const fragmentAlpha = `
  #ifdef USE_ALPHAMAP
    if(vFlatWood<.5)diffuseColor.a*=texture2D(alphaMap,vAlphaMapUv).g;
  #endif`;
const vertexWood = (shader: THREE.WebGLProgramParametersWithUniforms) => {
  shader.vertexShader = `attribute float flatWood;varying float vFlatWood;\n${shader.vertexShader}`
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n vFlatWood=flatWood;');
};

/**
 * The material of young growth of one atlas: the grown trees' maps (no texture of its own), the wood flat in its vertex
 * colour, a wind that sways a whole young stem and stirs its leaves, and light through the leaf as the crowns have it.
 */
export function youngMaterial(source: THREE.MeshStandardMaterial, time: { value: number }, name: string, through = 1) {
  const m = new THREE.MeshStandardMaterial({
    map: source.map, alphaMap: source.alphaMap, normalMap: source.normalMap, roughnessMap: source.roughnessMap,
    normalScale: source.normalScale.clone(), color: source.color.clone(), roughness: source.roughness, alphaTest: .3,
    alphaToCoverage: true, side: THREE.DoubleSide, vertexColors: true,
  });
  m.name = name;
  m.onBeforeCompile = shader => {
    shader.uniforms.uYoungTime = time;
    vertexWood(shader);
    shader.vertexShader = 'uniform float uYoungTime;\n' + shader.vertexShader.replace('vFlatWood=flatWood;', `vFlatWood=flatWood;
      #ifdef USE_INSTANCING
      {
        vec3 o=instanceMatrix[3].xyz;
        float tip=clamp(transformed.y/5.,0.,1.4);
        float w=uYoungTime*1.25+o.x*.31+o.z*.27;
        float gust=sin(w)+.45*sin(w*2.3+1.7)+.2*sin(uYoungTime*.37+o.x*.05);
        transformed.x+=gust*.018*tip*tip;
        transformed.z+=sin(w*.8+2.1)*.012*tip*tip;
        if(flatWood<.5)transformed+=vec3(sin(w*4.1+transformed.z*7.),sin(w*3.3+transformed.x*9.)*.6,sin(w*3.7+transformed.y*8.))*.006;
      }
      #endif`);
    // The light through the leaf, the wood none; and the inner sprays see less sky (foliage-shading.ts).
    leafLight(shader, through, '1.-vFlatWood');
    skyOcclusion(shader);
    foliageLite(shader);
    leafCoverTest(shader);
    shader.fragmentShader = `varying float vFlatWood;\n${shader.fragmentShader}`
      .replace('#include <alphamap_fragment>', fragmentAlpha)
      .replace('#include <roughnessmap_fragment>', `
        #ifdef USE_COLOR
        if(vFlatWood>.5)diffuseColor.rgb=vColor.rgb;
        #endif
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.92,vFlatWood);`)
      // A leaf is lit as the little crown it is part of from either side: the back of a card keeps the outward normal (turned
      // to the eye it would face the ground and go black from below).
      .replace('#include <normal_fragment_maps>', 'vec3 flatNormal=normal;\n#include <normal_fragment_maps>\nif(vFlatWood>.5)normal=flatNormal;else normal*=faceDirection;');
  };
  m.customProgramCacheKey = () => 'silence-young-v3';
  return m;
}

/** The shadow pass of young growth: the atlas's mask on the leaves, the wood solid. */
export function youngDepthMaterial(source: THREE.MeshStandardMaterial) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: source.alphaMap, alphaTest: .3, side: THREE.DoubleSide });
  m.onBeforeCompile = shader => {
    vertexWood(shader);
    shader.fragmentShader = `varying float vFlatWood;\n${shader.fragmentShader}`.replace('#include <alphamap_fragment>', fragmentAlpha);
  };
  m.customProgramCacheKey = () => 'silence-young-depth-v1';
  return m;
}
