import * as THREE from 'three';
import { Parts, burl, hollow, buttress, card, onTube, random, ringTrunk, rootIndexOf, rootPlan, smooth, splinter, stemLine, tube, v3, type RootArm, type SprayRect } from './tree-parts';

/**
 * The forest's broadleaf trees, grown from a seed: English oak and silver birch, as conifer.ts grows the pines and spruces.
 * Each seed is its own tree (lean, fork height, limb count, reach and wander, crown shape, density, tint).
 *
 * The wood is a real branching structure, limb to branch to twig, and the foliage sits where a tree carries it: leaf
 * sprays (tools/assets/trees/sprays.py composes them from scanned leaves) in clumps round the ends of the twigs. An oak forks
 * low into a few heavy, wandering limbs and holds its leaves out flat in dense clouds; a birch keeps one slender white
 * leader, its branches climb and then arch over, and its fine twigs hang in curtains.
 *
 * The trunk keeps the forest's ring layout (tree-parts.ts ringTrunk); above an oak's fork the rings follow its leading limb.
 * Stems are straight but for a slight lean toward +x (tree-pose.ts turns it to the layout's `lean`; the layout stands a birch
 * clump's stems together, splayed apart that way), and every foot has root arms, exported for the ground. A giant oak
 * (`giant`) is heavier, burled, with broken limbs and a dead top.
 */
export type BroadleafSpecies = 'birch' | 'oak';
export type Broadleaf = {
  trunk: THREE.BufferGeometry; farTrunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry; farCrown: THREE.BufferGeometry;
  /** Height of the lowest live branch, in model units (the tree is 31 tall). */
  crownBase: number;
  /** Bark radius a metre and a half up, in model units: the collider. */
  boleRadius: number;
  /** The root arms, in model units (tree-parts.ts RootArm). */
  rootArms: RootArm[];
};

/** The four sprays of each species' 2048 atlas, a 1024 cell each, stem at the bottom centre. */
export const BROADLEAF_CELLS: Record<BroadleafSpecies, readonly SprayRect[]> = {
  birch: [
    [0, 0, 1024, 1024, false, {mid:62, bent:[47,39, 3,7, 69,23], flat:[14,24, 26,0]}],
    [1024, 0, 1024, 1024, false, {mid:52, bent:[36,47, 30,0, 27,27], flat:[36,9, 25,3]}],
    [0, 1024, 1024, 1024, false, {mid:48, bent:[46,46, 7,14, 77,13], flat:[5,26, 37,7]}],
    [1024, 1024, 1024, 1024, false, {mid:60, bent:[46,46, 7,7, 56,32], flat:[37,30, 2,8]}],
  ],
  oak: [
    [0, 0, 1024, 1024, false, {flat:[19,15, 0,12]}],
    [1024, 0, 1024, 1024, false, {flat:[1,36, 19,0]}],
    [0, 1024, 1024, 1024, false, {flat:[1,18, 28,14]}],
    [1024, 1024, 1024, 1024, false, {flat:[29,35, 39,0]}],
  ],
};

/** A limb, branch or twig (depth 0, 1, 2); `ring` for the oak's leading limb, which the ring trunk already draws. */
type Limb = { path: (t: number) => THREE.Vector3; length: number; r0: number; r1: number; depth: number; live: boolean; ring?: boolean };

export function buildBroadleaf(species: BroadleafSpecies, seed: number, giant = false): Broadleaf {
  const rnd = random(seed * 6151 + (species === 'oak' ? 37 : 53) + (giant ? 7001 : 0)), range = (a: number, b: number) => a + rnd() * (b - a);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const oak = species === 'oak', H = 31, phase = rnd() * Math.PI * 2;
  const wood = new Parts(), crown = new Parts(), farCrown = new Parts();
  // The oak's and birch's barks are scanned as tall as twice their width (1 x 2 m).
  wood.barkAspect = 2;
  // A lean toward +x and a little wander: straight stems, bent only for a reason. A birch's starts above a player's height
  // and grows toward its top (a clump's stems splay that way).
  const lean = (oak ? range(.25, .9) : range(.45, 1.5)) * (giant ? .5 : 1);
  const wobble = range(.04, .12) * (oak ? 1.4 : 1);

  // ---- The stem: an oak's bole to its fork and then its leading limb; a birch's leader all the way up.
  const fork = oak ? (giant ? range(5, 6.5) : range(5.5, 9.5)) : H;
  const boleR = oak ? (giant ? range(1.05, 1.2) : range(.72, .9)) : range(.24, .3);
  const axis = (y: number) => {
    const k = Math.max(0, y / H), above = Math.max(0, y - fork) / (H - fork + 1e-6);
    return v3((oak ? lean * k ** 1.8 + lean * above * .8 : lean * (.45 * smooth(y, 1.6, 11) + 1.15 * k * k)) + Math.sin(y * .21 + phase) * wobble * smooth(y, 2, 9), y,
      Math.sin(y * .17 + phase * 1.7) * wobble * smooth(y, 2, 9));
  };
  const radiusAt = (y: number) => {
    if (!oak) return boleR * Math.pow(Math.max(0, 1 - y / 32.5), .85) + .03 + .13 * Math.exp(-y * 3);
    // Past the fork the leader carries about half the bole; the limbs that leave there hide the step.
    const bole = boleR * (1 - .2 * y / fork), leader = boleR * .52 * Math.pow(Math.max(0, 1 - (y - fork) / (H + .5 - fork)), .9) + .035;
    // An old oak's top has died back: the leader breaks off as a stout dead spike (no rings' worth of it above).
    if (giant && y > 21) return .0001;
    return bole + (leader - bole) * smooth(y, fork - 1, fork + 1.5) + .3 * Math.exp(-y * 2.2);
  };
  const arms = oak ? rootPlan(seed + 47, giant ? 7 : 5 + Math.floor(rnd() * 2), giant ? [2.2, 3.2] : [1.6, 2.8], giant ? [.7, 1] : [.45, .78], giant ? [.55, .85] : [.34, .56])
    : rootPlan(seed + 53, 3 + Math.floor(rnd() * 2), [.9, 1.7], [.28, .52], [.15, .25]);
  // A birch's bark goes black and fissured round its foot, up to a metre or two and higher on one side.
  const blackFoot = (y: number, a: number) => oak ? 0 : 1 - smooth(y, .6 + 1.2 * (.5 + .5 * Math.sin(a + phase)), 2 + 1.5 * (.5 + .5 * Math.sin(a * 2 + phase)));
  const barkColor = (y: number, a: number): [number, number, number, number] => {
    const moss = (1 - smooth(y, .1, 2.1 + 1.2 * Math.sin(a * 2 + phase))) * (.55 + .45 * Math.cos(a - phase)) * (oak ? 1 : .6);
    // What the foot's crevices shut out of the sky: the occlusion term, never the colour.
    const open = Math.min(1, .72 + .3 * smooth(y, 0, 1.15) + buttress(arms, y, a) * (oak ? .2 : .35));
    // The birch's black foot is drawn close to by bark-shading.ts; this dims it for the far levels.
    const dark = (1 - .3 * blackFoot(y, a)) * (1 + .08 * Math.sin(a * 2 + y * 1.2 + phase));
    // (A breath of it for the far levels only: near by the moss is the floor's own scan, and more than this read as mint paint.)
    return [dark * (1 - moss * .05), dark * (1 + moss * .02), dark * (1 - moss * .08), open];
  };
  const around = giant ? 6 : oak ? 4 : 1, unit = Math.PI * 2 * radiusAt(1) / around;
  ringTrunk(wood, axis,
    (y, a) => radiusAt(y) * (1 + (oak ? .055 : .03) * Math.sin(a * 5 + phase) + (oak ? .022 : .03) * Math.sin(y * 1.3 + a * 7)) + buttress(arms, y, a),
    // Bark tiles of about a metre, as scanned: an old oak's bole is six of them round.
    around, barkColor);
  const farWood = wood.copyStem();
  // The roots beyond the stem's swellings are no part of the model: they grow in the ground of each tree's own spot (root-system.ts).
  if (giant) {
    // Burls come in knots: a big one with its brood.
    // None on the hollow's side: knots over a mouth made a face.
    const mouth = phase + 2;
    const knot = (a: number, y: number, size: number) => burl(wood, axis(y).add(v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radiusAt(y) * .93)), v3(Math.cos(a), 0, Math.sin(a)), size, .9 + rnd() * .7, rnd, barkColor(y, a), unit);
    for (let i = 0; i < 3; i++) {
      const a = mouth + Math.PI + (rnd() - .5) * 2.4, y = 1.2 + i * 1.3 + rnd() * .7;
      knot(a, y, .3 + rnd() * .14);
      for (let k = 0; k < 3; k++) knot(a + (rnd() - .5) * .7, y + (rnd() - .5) * .9, .09 + rnd() * .1);
    }
    // And its foot has rotted open on one side.
    const surface = (y: number, a: number) => radiusAt(y) * (1 + .055 * Math.sin(a * 5 + phase) + .022 * Math.sin(y * 1.3 + a * 7)) + buttress(arms, y, a);
    hollow(wood, axis, surface, mouth, 1.05, .24, .62, rnd, barkColor(1.2, mouth), unit);
  }

  // ---- Limbs. `grow` makes a curved limb from a start point, heading, elevation and length; the curve wanders sideways and
  // bends under its own weight (`sag`, positive droops the tip).
  const limbs: Limb[] = [];
  const anchor = stemLine(axis);
  const sections = (l: Limb) => l.depth === 2 ? 1 : Math.max(2, Math.min(10, Math.round(l.length * (l.depth === 0 ? 1.1 : .9))));
  const attach = (l: Limb, t: number) => l.ring ? l.path(t) : onTube(l.path, sections(l), t);
  const grow = (start: THREE.Vector3, heading: number, elevation: number, length: number, r0: number, depth: number, sag: number, wander: number) => {
    const dir = v3(Math.cos(heading) * Math.cos(elevation), Math.sin(elevation), Math.sin(heading) * Math.cos(elevation));
    const side = v3(-Math.sin(heading), 0, Math.cos(heading)), w = rnd() * 6.28;
    // An oak's great limbs are crooked: they have grown round what shaded them, elbow after elbow.
    const kink = oak && depth === 0 ? (giant ? .034 : .02) * length : 0, bend = (t: number) => kink * Math.min(1, t * 3);
    const path = (t: number) => start.clone().addScaledVector(dir, length * t).addScaledVector(side, Math.sin(t * 3.2 + w) * wander * length * t + Math.sin(t * 9 + w * 2) * bend(t))
      .setY(start.y + dir.y * length * t - sag * length * t * t + Math.sin(t * 2.6 + w) * wander * .5 * length * t + Math.sin(t * 7.3 + w * 3) * bend(t) * .7);
    // A limb thins to a sixth of its base by its tip, where its own branches have taken over (a third looked sawn off).
    const limb: Limb = { path, length, r0, r1: Math.max(.006, r0 * (depth === 0 ? .16 : .2)), depth, live: true };
    limbs.push(limb);
    return limb;
  };
  const tangentAt = (l: Limb, t: number) => l.path(Math.min(1, t + .02)).sub(l.path(Math.max(0, t - .02))).normalize();
  const headingOf = (d: THREE.Vector3) => Math.atan2(d.z, d.x);
  let crownBase: number;
  const crownCentre = v3(), crownRadii = v3();
  if (oak) {
    // Three to five heavy limbs leave the fork, spreading wide; open-grown oaks often keep one or two long low limbs.
    const n = giant ? 6 : 3 + Math.floor(rnd() * 3), spread = giant ? range(10.8, 13) : range(8.4, 11.6);
    for (let j = 0; j < n; j++) {
      const heading = phase + j / n * Math.PI * 2 + (rnd() - .5) * .8, y = fork - .6 + rnd() * 1.6, s = anchor(y);
      const elevation = range(.55, 1.0), length = spread * range(.85, 1.15) / Math.cos(elevation * .8);
      grow(s.addScaledVector(v3(Math.cos(heading), 0, Math.sin(heading)), radiusAt(y) * .5), heading, elevation, length, boleR * range(.38, .48), 0, range(.12, .3), range(.05, .12));
    }
    for (let j = 0; j < (rnd() < .6 ? 2 : 1); j++) {
      const heading = rnd() * Math.PI * 2, y = fork * range(.55, .85), s = anchor(y);
      grow(s.addScaledVector(v3(Math.cos(heading), 0, Math.sin(heading)), radiusAt(y) * .6), heading, range(.12, .35), spread * range(.8, 1.05), boleR * range(.26, .34), 0, range(-.05, .08), range(.06, .12));
    }
    // The leading limb is the ring trunk itself above the fork: it gets branches like the others.
    const top = axis(H), base = axis(fork);
    limbs.push({ path: t => anchor(fork + ((giant ? 22 : H) - fork) * t), length: base.distanceTo(top) * (giant ? .7 : 1), r0: radiusAt(fork + .5), r1: .04, depth: 0, live: true, ring: true });
    crownBase = fork + 1;
    crownCentre.set(lean * .6, (fork + H) * .55, 0); crownRadii.set(spread + 2, (H - fork) * .62, spread + 2);
  } else {
    // A birch climbs: branches all the way up from the crown base, rising steeply and arching over at the tips.
    crownBase = range(8, 13);
    const count = Math.round(range(40, 56));
    for (let j = 0; j < count; j++) {
      const k = (j + rnd() * .7) / count, y = crownBase + k * (H - 1.5 - crownBase), s = anchor(y);
      const heading = j * 2.399963 + phase + (rnd() - .5) * .7;
      const length = (6.2 - 4.4 * k) * range(.75, 1.2), elevation = range(.8, 1.2) - .2 * (1 - k);
      grow(s.addScaledVector(v3(Math.cos(heading), 0, Math.sin(heading)), radiusAt(y) * .8), heading, elevation, length, .03 + length * .014, 0, range(.25, .55), range(.04, .1));
    }
    crownCentre.set(lean * .9, (crownBase + H) * .55, 0); crownRadii.set(5.5, (H - crownBase) * .58, 5.5);
  }
  // Second and third orders: branches off each limb turning outward, twigs off those.
  const primary = limbs.slice();
  for (const l of primary) {
    const count = oak ? Math.round(l.length * range(1, 1.3)) : Math.round(l.length * range(1.8, 2.4));
    for (let i = 0; i < count; i++) {
      const t = oak ? range(.22, 1) : range(.15, .98), s = attach(l, t), d = tangentAt(l, t);
      const out = v3(s.x - crownCentre.x, 0, s.z - crownCentre.z).normalize();
      const heading = headingOf(d.clone().lerp(out, oak ? .5 : .3)) + (rnd() - .5) * 1.8;
      if (oak) grow(s, heading, range(.15, .7), Math.min(6.5, l.length * range(.3, .45)) * (1.15 - t * .4), Math.max(.02, (l.r0 + (l.r1 - l.r0) * t) * .5), 1, range(.05, .2), .12);
      // A birch's side shoots hang: long fine twigs that leave the branch and fall away under their own weight.
      else grow(s, heading, range(-.3, .3), range(1.4, 3) * (1.1 - t * .3), .012, 1, range(.5, .9), .08);
    }
  }
  if (oak) for (const l of limbs.filter(l => l.depth === 1)) {
    const count = Math.round(l.length * range(1.4, 1.8));
    for (let i = 0; i < count; i++) {
      const t = range(.3, 1), s = attach(l, t), d = tangentAt(l, t);
      grow(s, headingOf(d) + (rnd() - .5) * 2.2, range(-.1, .7), range(.9, 2) * (1.1 - t * .3), .012, 2, .1, .15);
    }
  }
  // Dead stubs below the crown: shed lower branches, broken off short.
  for (let j = 0; j < (oak ? 4 : 7); j++) {
    const y = (oak ? 2 : 2.5) + rnd() * Math.max(1, crownBase - 3), heading = rnd() * Math.PI * 2, s = anchor(y);
    const l = grow(s.addScaledVector(v3(Math.cos(heading), 0, Math.sin(heading)), radiusAt(y) * .85), heading, range(-.3, .3), range(oak ? .25 : .14, oak ? .8 : .45), giant ? .17 : oak ? .11 : .035, 2, .1, .05);
    l.r1 = l.r0 * .65; l.live = false;
  }

  // The broken leader's shards.
  if (giant && oak) for (let j = 0; j < 3; j++) {
    const heading = phase + j * 2.1, s = anchor(20.4).addScaledVector(v3(Math.cos(heading), 0, Math.sin(heading)), radiusAt(20.4) * .55);
    const l = grow(s, heading, range(1.25, 1.5), range(.7, 1.8), .09, 2, 0, .04);
    l.r1 = .03; l.live = false;
  }

  // An old tree has lost limbs: thick broken ones, weathered, low in the crown.
  if (giant) for (let j = 0; j < (oak ? 4 : 2); j++) {
    const y = (oak ? fork * .6 : 5) + rnd() * (oak ? 6 : 5), heading = rnd() * Math.PI * 2, s = anchor(y);
    const l = grow(s.addScaledVector(v3(Math.cos(heading), 0, Math.sin(heading)), radiusAt(y) * .8), heading, range(-.1, .5), range(1.2, oak ? 3.2 : 1.6), oak ? .26 : .11, 0, range(.02, .2), .08);
    l.r1 = l.r0 * .6; l.live = false;
  }

  // ---- Wood. Limbs and branches in both distances; twigs near only (they fade out with the trunk's detail band).
  // The bark's own colour (a birch's twigs are dark, not shaded); an oak limb inside its crown sees less sky.
  const barkShade = (l: Limb) => (t: number) => oak ? (l.live ? 1 : .75) : (l.depth === 0 ? .95 - .45 * t : l.live ? .42 : .55);
  const limbSky = (l: Limb) => oak && l.live ? .86 - .14 * l.depth : 1;
  for (const l of limbs) {
    if (l.ring) continue;
    const r = (t: number) => l.r0 + (l.r1 - l.r0) * Math.pow(t, .8);
    const sides = l.depth === 0 ? (oak ? 9 : 4) : l.depth === 1 ? (oak ? 4 : 3) : !l.live ? 5 : 3;
    // Twigs are straight enough for one segment; they are the most numerous part of the wood (several hundred a tree).
    const segments = sections(l), nearOnly = l.depth >= (oak ? 2 : 1) ? 1 : 0;
    // A dead stub: a collar where it leaves the bole, knotty, snapped off blunt.
    const d = tangentAt(l, .3), index = rootIndexOf(Math.atan2(d.z, d.x));
    tube(wood, l.path, l.live ? r : t => r(t) * (1 + .7 * Math.exp(-t * 9)) * (1 + .12 * Math.sin(t * 19)), sides, l.live ? segments : l.length > 1 ? 5 : 3, index, nearOnly, barkShade(l), l.depth === 0 && oak ? 2 : 1, 0, undefined, limbSky(l));
    // An oak's dead limbs rot off blunt and grey-brown; a birch's snap into pale points.
    if (!l.live) splinter(wood, sides, tangentAt(l, .95), rnd, nearOnly, oak ? .35 : 1, oak ? [.8, .72, .6] : undefined);
    if (l.depth === 0 || (oak && l.depth === 1 && l.length > 3)) tube(farWood, l.path, r, l.depth === 0 ? (oak ? 5 : 3) : 3, Math.max(2, Math.round(segments * .5)), index, 0, barkShade(l), 1, 0, undefined, limbSky(l));
  }

  // ---- Foliage. Light inside the crown: outer and upper cards open to the sky, inner and lower ones less; normals point out
  // of the crown's ellipsoid, so it lights as one volume.
  const normal = v3();
  const light = (p: THREE.Vector3): [number, THREE.Vector3] => {
    const dx = (p.x - crownCentre.x) / crownRadii.x, dy = (p.y - crownCentre.y) / crownRadii.y, dz = (p.z - crownCentre.z) / crownRadii.z;
    const outer = Math.min(1, Math.hypot(dx, dy, dz)), height = smooth(dy, -1, 1);
    normal.set(dx * .9, dy * .9 + .35, dz * .9).normalize();
    return [(.38 + .62 * Math.pow(outer, .9)) * (.8 + .2 * height), normal];
  };
  const density = range(.85, 1.15), up = v3(0, 1, 0), along = v3(), across = v3();
  const tips = limbs.filter(l => l.live && (oak ? l.depth === 2 : l.depth === 1));
  for (const l of tips) {
    // An oak clumps its leaves round the end of each twig; a birch hangs them all along its fine twigs.
    const cards = Math.round((oak ? giant ? range(6, 8) : range(5, 8) : l.length * range(3.4, 4.4)) * density);
    for (let i = 0; i < cards; i++) {
      const t = oak ? range(.45, 1) : range(.15, 1), p = l.path(t), d = tangentAt(l, t);
      if (oak) {
        // Held out flat towards the light: the spray points along the twig, tipped up, its face turned to the sky.
        along.copy(d).applyAxisAngle(up, (rnd() - .5) * 2.4).setY(d.y * .3 + range(.05, .5)).normalize();
        across.crossVectors(up, along).normalize().applyAxisAngle(along, (rnd() - .5) * .9);
      } else {
        // Hanging with the twig, turned a little either way.
        along.copy(d).setY(Math.min(d.y, -.3) - range(.2, .6)).normalize().applyAxisAngle(up, (rnd() - .5) * .8);
        across.crossVectors(up, along).normalize().applyAxisAngle(along, (rnd() - .5) * 1.2);
      }
      if (across.lengthSq() < .01) across.set(1, 0, 0);
      const size = (oak ? range(1.2, 1.6) : range(.95, 1.3)) * (1 - .15 * (1 - t));
      const rect = pick(BROADLEAF_CELLS[species]);
      card(crown, p, along, across, size, rect, oak ? .12 : -.1, oak || p.y > 16 ? 1 : 2, light);
      if (rnd() < (oak ? giant ? .17 : .2 : .28)) card(farCrown, p, along, across, size * (oak ? 1.75 : 1.71), rect, oak ? .1 : -.08, 1, light);
    }
  }
  // Each tree its own green: oaks deeper and warmer, birches lighter and fresher.
  const tint = oak ? [.86 + rnd() * .24, .96 + rnd() * .09, .78 + rnd() * .28] : [.88 + rnd() * .24, .96 + rnd() * .08, .8 + rnd() * .32];
  for (const parts of [crown, farCrown]) for (let i = 0; i < parts.c.length; i += 3) { parts.c[i] *= tint[0]; parts.c[i + 1] *= tint[1]; parts.c[i + 2] *= tint[2]; }
  return { trunk: wood.geometry(false), farTrunk: farWood.geometry(false), crown: crown.geometry(true, 0), farCrown: farCrown.geometry(true, 1), crownBase, boleRadius: radiusAt(1.5), rootArms: arms };
}

/** Several trees per species: the forest picks one by each tree's seed. */
export function buildBroadleafVariants(species: BroadleafSpecies, count: number) {
  return Array.from({ length: count }, (_, i) => buildBroadleaf(species, i + 1));
}
