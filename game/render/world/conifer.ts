import * as THREE from 'three';
import { Parts, burl, buttress, card, onTube, random, ringTrunk, rootIndexOf, rootPlan, smooth, splinter, stemLine, tube, v3, type RootArm, type SprayRect } from './tree-parts';

/**
 * The forest's conifers, grown from a seed: Scots pine and Norway spruce. Each seed gives a different tree (lean, crown base
 * and width, whorl spacing, branch count, length, angle and droop, missing and dead limbs, foliage density, tint), so a stand
 * reads as many trees, not one tree turned.
 *
 * Foliage is photographed needle sprays on cards, cut from the twig atlases of Poly Haven's pine_tree_01 and fir_tree_01
 * (CC0, Rico Cilliers and Rob Tuytel; public/world/trees/attribution.json), placed along modelled branches the way the
 * species carries them: a spruce in whorls from low on the trunk, its branches drooping and turning up at the tips, sprays
 * all along them; a pine on a tall clear bole, upswept limbs ending in tufts. Card normals lean out from the trunk and the
 * cards inside the crown see less of the sky (the occlusion term, never the colour), so the crown lights as a volume.
 *
 * The trunk keeps the ring layout the rest of the forest relies on (TRUNK_RINGS x TRUNK_SEGMENTS first in the geometry: the
 * ground under each tree is sampled from the base ring, and the creature's bark contact walks the rings). Stems are straight
 * and taper; what lean or bend a model has is toward +x, so the layout's `lean` can turn it where the light or the wind is
 * (tree-pose.ts). Three to six root arms leave the foot and run out before diving, and are exported for the ground to raise
 * soil along. A spruce carries its shed lower limbs from 1.5 m up to its live crown, hung with beard lichen; a pine a few
 * stubs; a giant (`giant`) heavy limbs, burls, and a forked (spruce) or dead spike (pine) top.
 */
export { TRUNK_RINGS, TRUNK_SEGMENTS } from './tree-parts';
export type ConiferSpecies = 'pine' | 'spruce';
/** Sprays in the 2048 px twig atlases: x, y, width, height, and whether the spray lies sideways (stem at the left). */
export const CONIFER_SPRAYS: Record<ConiferSpecies, readonly SprayRect[]> = {
  pine: [
    [72, 90, 378, 815, false, {stem:54, mid:50, bent:[50,41, 0,0, 0,0], flat:[34,26, 0,0]}],
    [1334, 701, 584, 360, true, {stem:25, mid:32, bent:[20,70, 0,0, 0,0], flat:[20,70, 0,0]}],
  ],
  spruce: [
    [626, 819, 694, 769, false, {stem:52, mid:40, bent:[48,43, 0,0, 0,0]}],
    [1299, 926, 662, 774, false, {stem:48, mid:34, bent:[40,47, 0,0, 0,0]}],
    [1336, 82, 585, 673, false, {stem:55, mid:48, bent:[51,39, 0,0, 0,0]}],
    [387, 95, 491, 543, false, {stem:49, mid:52, bent:[45,46, 0,0, 0,0]}],
    [1010, 532, 282, 287, false, {stem:35, mid:42, bent:[29,28, 0,0, 0,0]}],
    [792, 592, 149, 191, false, {stem:39, mid:32, bent:[0,28, 0,0, 55,0]}],
  ],
};

export type Conifer = {
  trunk: THREE.BufferGeometry; farTrunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry; farCrown: THREE.BufferGeometry;
  /** Height of the lowest live branch, in model units (the tree is 31 tall). */
  crownBase: number;
  /** Bark radius a metre and a half up, in model units: the collider. */
  boleRadius: number;
  /** The root arms, in model units (tree-parts.ts RootArm). */
  rootArms: RootArm[];
};

export function buildConifer(species: ConiferSpecies, seed: number, giant = false): Conifer {
  const rnd = random(seed * 7919 + (species === 'pine' ? 11 : 23) + (giant ? 5077 : 0)), pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const H = 31, phase = rnd() * Math.PI * 2;
  const pine = species === 'pine';
  // Sample a different age band per model. The first four unstratified pines all
  // carried their first live limb at 19 to 20 m, leaving a straight line in a stand.
  const grade = (seed - 1) & 3;
  const age = giant ? .82 + rnd() * .16 : (grade + rnd()) / 4;
  // A closed-grown spruce loses its lower limbs: the older, the higher its live crown (a young one reaches nearly to the ground).
  const crownBase = pine ? H * (.46 + age * .22) : giant ? 7 + rnd() * 2 : 2.6 + age * 6.4;
  const crownWidth = (pine ? 3.4 + rnd() * 1.6 : 3.2 + rnd() * 1.4) + (giant ? 1.4 : 0);
  const density = .8 + rnd() * .4, droop = pine ? 0 : .55 + rnd() * .6;
  // Dense young trees reach for light long before their stems thicken. Keep
  // the measured radius at shoulder height for collision and the distant host.
  const girth = giant ? 1.28 : (pine ? [.68, .84, .93, 1] : [.62, .76, .9, 1])[grade];
  // Straight stems: a lean of a degree or so, and in one pine a slight bend where a stem that grew leaning with the wind
  // righted itself, both toward +x, both starting above a player's height.
  const leanTop = (pine ? [.4, .2, .5, .3] : [.3, .12, .45, .2])[grade] * (giant ? .5 : 1), sweep = pine && grade === 2 ? .16 : 0;
  const axis = (y: number) => {
    const k = Math.max(0, y / H);
    return v3(leanTop * Math.pow(k, 1.7) + sweep * smooth(y, 1.6, 9.5) + Math.sin(y * .21 + phase) * .05 * smooth(y, 3, 12),
      y, Math.sin(y * .17 + phase * 2) * .06 * smooth(y, 3, 12));
  };
  // A giant pine's top is a dead spike above its crown.
  const spike = giant && pine;
  const radiusAt = (y: number) => spike && y > 26 ? girth * Math.max(0, .09 * (31 - y) / 5) : girth * (.44 * Math.pow(Math.max(0, 1 - y / 33), .72) + (pine ? .2 : .3) * Math.exp(-y * 2.2));
  const wood = new Parts(), crown = new Parts(), farCrown = new Parts();

  const arms = giant ? rootPlan(seed + 31, pine ? 5 : 6, [2, 2.9], [.62, .95], [.34, .56])
    // A spruce's roots run shallow and far: thinner than a pine's, flat on the ground.
    : rootPlan(seed + (pine ? 3 : 7), pine ? 3 + (grade & 1) + (rnd() < .4 ? 1 : 0) : 4 + Math.floor(rnd() * 3),
      pine ? [1.2, 2.2] : [1.6, 2.8], pine ? [.34, .68] : [.42, .66], pine ? [.2 * girth, .34 * girth] : [.22 * girth, .32 * girth]);
  const barkColor = (y: number, a: number): [number, number, number, number] => {
    // Broken patches of moss below the drip line. A dry side stays silver or russet.
    const wet = .46 + .32 * Math.cos(a - phase) + .22 * Math.sin(a * 3 + y * 1.4 + phase);
    const moss = (1 - smooth(y, .1, 1.2 + age * 1.6 + Math.sin(a * 2 + phase))) * wet;
    // The crevices at the foot see less of the sky (the occlusion term, not the colour); and a slow patchiness that the
    // distant trunks and impostors keep.
    const open = Math.min(1, .72 + .3 * smooth(y, 0, .94) + buttress(arms, y, a) * .12);
    const patch = 1.02 + .09 * Math.sin(a * 2 + y * .98 + phase) + .05 * Math.cos(a * 5 + y * 1.1);
    // No ochre or rust up a pine's stem: it is grey-brown from foot to top, one family with the spruces round it.
    // (Its moss is the floor's own scan near by; this is a breath of it for the far levels.)
    return [patch * (1 - moss * .06), patch * (1 + moss * .02), patch * (1 - moss * .08), open];
  };
  const around = girth < .8 ? 1 : 2, unit = Math.PI * 2 * radiusAt(1) / around;
  ringTrunk(wood, axis, (y, a) => radiusAt(y)
    * (1 + (.045 + .06 * Math.exp(-y * 1.8)) * Math.sin(a * 3 + phase) + .03 * Math.sin(y * 1.7 + a * 6)) + buttress(arms, y, a),
    around, barkColor);
  const farWood = wood.copyStem();
  // The roots beyond the stem's swellings are no part of the model: they grow in the ground of each tree's own spot (root-system.ts).
  // An old stem's burls, low on it where the eye is.
  if (giant) for (let i = 0; i < 3; i++) {
    const a = rnd() * Math.PI * 2, y = .9 + i * 1.3 + rnd() * .7, r = radiusAt(y), c = axis(y);
    burl(wood, c.add(v3(Math.cos(a) * r * .9, 0, Math.sin(a) * r * .9)), v3(Math.cos(a), 0, Math.sin(a)), .28 + rnd() * .2, .9 + rnd() * .8, rnd, barkColor(y, a), unit);
  }

  // ---- Crown. The light at a point in it: outer and upper cards open to the sky, inner and lower ones less; normals lean outward.
  const top = H + .5, mid = (crownBase + top) * .5;
  const reachAt = (y: number) => pine ? crownWidth * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (y - crownBase) / (top - crownBase)))), .7) + .4
    : crownWidth * Math.pow(Math.max(0, (top - y) / (top - crownBase)), .92) + .3;
  const normal = v3();
  const light = (p: THREE.Vector3): [number, THREE.Vector3] => {
    const c = axis(p.y), dx = p.x - c.x, dz = p.z - c.z, r = Math.hypot(dx, dz), outer = Math.min(1, r / Math.max(.5, reachAt(p.y)));
    const height = smooth(p.y, crownBase - 1, top);
    normal.set(dx / Math.max(r, .01) * .8, .45 + .35 * height + (p.y - mid) / (top - crownBase) * .3, dz / Math.max(r, .01) * .8).normalize();
    return [(.51 + .67 * Math.pow(outer, .8)) * (.86 + .14 * height), normal];
  };
  const sprays = CONIFER_SPRAYS[species];
  const anchor = stemLine(axis);
  const sections = (length: number) => length > 2.6 ? 4 : length > 1.5 ? 3 : 2;
  const branchList: { start: THREE.Vector3; path: (t: number) => THREE.Vector3; length: number; dir: THREE.Vector3; live: boolean; thick?: number; leader?: boolean }[] = [];
  const twigs = new THREE.Vector3(), hang = v3(), flat = v3();
  /** A tuft of beard lichen hanging from dead wood: a small spray card, pale grey-green, seen only near. */
  function beard(p: THREE.Vector3, length: number) {
    hang.set((rnd() - .5) * .45, -1, (rnd() - .5) * .45).normalize(); flat.set(rnd() - .5, 0, rnd() - .5).normalize();
    const from = crown.c.length;
    card(crown, p, hang, flat, length, CONIFER_SPRAYS.spruce[rnd() < .5 ? 4 : 5], .08, 1, light);
    for (let i = from; i < crown.c.length; i += 3) { crown.c[i] *= 3.3; crown.c[i + 1] *= 2.6; crown.c[i + 2] *= 3.9; }
  }
  /** A shed spruce limb: bare and grey, drooping and hooked up at its tip, a few fine twigs, often lichen. */
  function deadLimb(y: number, a: number, length: number) {
    const dir = v3(Math.cos(a), 0, Math.sin(a)), side = v3(-dir.z, 0, dir.x), s = anchor(y).addScaledVector(dir, radiusAt(y) * .72);
    const pitch = -.08 - rnd() * .46, kink = (rnd() - .5) * .34, hook = .06 + rnd() * .24;
    const path = (t: number) => s.clone().addScaledVector(dir, length * t).addScaledVector(side, length * kink * t * t)
      .setY(y + length * (pitch * t + hook * t * t * t));
    const near = length <= 1.15 ? 1 : 0, index = rootIndexOf(a), r0 = .011 + length * .011;
    const grey = .9 + rnd() * .5, tint: [number, number, number] = [grey * 1.08, grey * 1.04, grey * .98];
    tube(wood, path, t => r0 * (1 - .74 * t), length > .8 ? 4 : 3, length > .6 ? 3 : 2, index, near, () => 1, 1, rnd(), tint);
    if (length > 1.15) tube(farWood, path, t => r0 * (1 - .6 * t), 3, 2, index, 0, () => 1, 1, 0, tint);
    const count = 1 + Math.floor(length * 2.3 * rnd() + .4);
    for (let i = 0; i < count; i++) {
      const t = .25 + .72 * rnd(), base = path(t), turn = a + (rnd() < .5 ? -1 : 1) * (.5 + rnd() * .8), long = .1 + rnd() * .3 * Math.min(1, length);
      const fall = .15 + rnd() * .75, out = twigs.set(Math.cos(turn), 0, Math.sin(turn)).clone();
      tube(wood, u => base.clone().addScaledVector(out, long * u).setY(base.y - long * fall * u + long * .18 * u * u), u => .0075 * (1 - .65 * u) + .0012, 3, 1, index, 1, () => 1, 1, rnd(), tint);
    }
    if (rnd() < .62) beard(path(.3 + .65 * rnd()), .12 + rnd() * rnd() * .34);
    if (length > .9 && rnd() < .4) beard(path(.55 + .4 * rnd()), .1 + rnd() * .2);
  }
  /** A shed branch's stub: straight, a little drooped, snapped off where it rotted (a curled one read as a horn). */
  function stub(y: number, a: number, l: number, thick = 1) {
    const dir = v3(Math.cos(a), 0, Math.sin(a)), s = anchor(y).addScaledVector(dir, radiusAt(y) * .63);
    const pitch = (pine ? .02 : -.13) + .16 * Math.sin(y + phase * 3);
    const path = (t: number) => s.clone().addScaledVector(dir, l * t).setY(y + l * (pitch * t - .06 * t * t));
    branchList.push({ start: s, path, length: l, dir, live: false, thick });
  }
  if (pine) {
    // Irregular whorls of upswept limbs on the upper bole, each forking into a few shoots that end in tufts.
    const count = Math.round((26 + rnd() * 10) * density);
    for (let j = 0; j < count; j++) {
      const k = (j + rnd() * .6) / count, y = crownBase + k * ((spike ? 25.5 : top - 1.2) - crownBase), a = j * 2.399963 + phase + (rnd() - .5) * .9;
      // An old pine's crown goes broad and flat.
      const length = Math.max(.6, (giant ? crownWidth * (.62 + .38 * Math.sin(Math.PI * Math.min(1, k * 1.15))) : reachAt(y)) * (.75 + rnd() * .4)), rise = .35 + k * .35 + rnd() * .3;
      const dir = v3(Math.cos(a), 0, Math.sin(a)), s = anchor(y).addScaledVector(dir, radiusAt(y) * .64);
      const path = (t: number) => s.clone().addScaledVector(dir, length * t).setY(s.y + length * (rise * t - .18 * t * t));
      branchList.push({ start: s, path, length, dir, live: true, thick: giant && j % 4 === 0 ? 1.7 : 1 });
      for (let f = 0; f < 2 + Math.floor(rnd() * 2); f++) {
        const from = .45 + rnd() * .4, o = onTube(path, sections(length), from), fa = a + (rnd() - .5) * 1.6, fdir = v3(Math.cos(fa), 0, Math.sin(fa)), fl = length * (.35 + rnd() * .3);
        branchList.push({ start: o, path: t => o.clone().addScaledVector(fdir, fl * t).setY(o.y + fl * (.5 * t - .1 * t * t)), length: fl, dir: fdir, live: true });
      }
    }
    // Dead stubs down the bole: a Scots pine self-prunes, but the stubs stay for years.
    for (let j = 0; j < 9; j++) {
      stub(2.6 + rnd() * (crownBase - 4), rnd() * Math.PI * 2, .14 + rnd() * rnd() * .85);
    }
    if (giant) {
      // A few great limbs, long since broken, low under the crown.
      for (let j = 0; j < 4; j++) stub(6 + rnd() * (crownBase - 8), rnd() * Math.PI * 2, .6 + rnd() * .8, 2.2);
    }
  } else {
    // Whorls every 0.45 to 0.8 m from the crown base to the leader; 4 to 6 limbs each, drooping in the middle of the crown
    // and turning up at the tips; a few missing, a few short and dead low down.
    for (let y = crownBase; y < top - .6; y += .45 + rnd() * .35) {
      const n = 4 + Math.floor(rnd() * 3), twist = rnd() * Math.PI * 2;
      for (let j = 0; j < n; j++) {
        if (rnd() > .86 * density + .06) continue;
        const a = twist + j / n * Math.PI * 2 + (rnd() - .5) * .5, k = (y - crownBase) / (top - crownBase);
        const sheltered = .91 + .14 * Math.cos(a - phase + y * .26);
        const length = Math.max(.35, reachAt(y) * (.66 + rnd() * .54) * sheltered), sag = droop * (1 - k) * (.5 + rnd() * .8);
        const dir = v3(Math.cos(a), 0, Math.sin(a)), s = anchor(y).addScaledVector(dir, radiusAt(y) * .61);
        const leanUp = .15 * Math.sin(a * 2.5 + phase + y);
        const side = v3(-dir.z, 0, dir.x).multiplyScalar(Math.sin(a * 2 + phase) * length * .22);
        const path = (t: number) => s.clone().addScaledVector(dir, length * t).addScaledVector(side, t * t)
          .setY(s.y + length * ((.05 + leanUp) * t - sag * t * t + sag * .9 * Math.pow(t, 4) + .12 * k * t));
        branchList.push({ start: s, path, length, dir, live: true, thick: giant && k < .35 && j === 0 ? 1.8 : 1 });
      }
    }
    // The shed limbs: a grey ladder of dead branches from 1.5 m up into the live crown, longer toward it, their fine twigs
    // still on them and beard lichen hanging from them. A spruce is never a clean pole.
    for (let y = 1.5 + rnd() * .2; y < crownBase + .6; y += .34 + rnd() * .26) {
      const n = 2 + Math.floor(rnd() * 2.6), twist = rnd() * Math.PI * 2, k = Math.min(1, (y - 1.5) / Math.max(1, crownBase - 1.5));
      for (let j = 0; j < n; j++) deadLimb(y + (rnd() - .5) * .18, twist + j / n * Math.PI * 2 + (rnd() - .5) * .9, .24 + Math.pow(rnd(), 1.4) * (.55 + 1.5 * k));
    }
    if (giant) {
      for (let j = 0; j < 5; j++) stub(2.4 + j * 1.1 + rnd(), rnd() * Math.PI * 2, .7 + rnd(), 2.4);
      // Forked at two thirds: a second leader climbs beside the first with its own boughs.
      const forkY = 19.5, fa = phase + 1.3, fdir = v3(Math.cos(fa), 0, Math.sin(fa)), from = anchor(forkY);
      const leader = (t: number) => from.clone().addScaledVector(fdir, 2.3 * Math.sin(Math.min(1, t * 1.6) * Math.PI / 2)).setY(forkY + (top - 1.6 - forkY) * t);
      branchList.push({ start: from, path: leader, length: top - forkY, dir: fdir, live: true, leader: true });
      for (let t = .12; t < .96; t += .055) {
        const at = leader(t), a = t * 41 + phase, length = .5 + 2.6 * (1 - t), dir = v3(Math.cos(a), 0, Math.sin(a));
        branchList.push({ start: at, path: u => at.clone().addScaledVector(dir, length * u).setY(at.y - length * (.34 * u - .24 * u * u * u)), length, dir, live: true });
      }
    }
  }
  // ---- Wood for the limbs, then the sprays along them.
  const across = v3(), along = v3(), up = v3(0, 1, 0), tangent = v3();
  for (const b of branchList) {
    // Limbs taper from a few centimetres at the trunk: a 4 m spruce limb is about 12 cm thick at its base.
    // Dead limbs are stubs: a swollen collar where they leave the bole, knotty, weathered grey, snapped off blunt.
    const r0 = b.leader ? radiusAt(20) * .72 : (b.live ? .016 + b.length * (pine ? .015 : .012) : .022 + b.length * .022) * (b.thick ?? 1);
    const radius = b.live ? (t: number) => r0 * (1 - t * .8)
      : (t: number) => r0 * (1 + .7 * Math.exp(-t * 11)) * (1 - .3 * t) * (1 + .13 * Math.sin(t * 17 + b.start.y * 3));
    const sides = b.leader ? 7 : b.length > 2.3 || !b.live ? 5 : 4, nearOnly = b.length <= 1.8 ? 1 : 0;
    const index = rootIndexOf(Math.atan2(b.dir.z, b.dir.x));
    tube(wood, b.path, radius, sides, b.leader ? 6 : b.live ? sections(b.length) : Math.max(3, sections(b.length)), index, nearOnly, t => b.live ? 1 : 1.3 - .2 * t, 1, 0, undefined, b.live ? .85 : 1);
    if (!b.live) splinter(wood, sides, tangent.subVectors(b.path(1), b.path(.9)).normalize(), rnd, nearOnly);
    if (b.length > 1.8) tube(farWood, b.path, t => r0 * (1 - t * .7), 3, 2, index, 0, () => 1, 1, 0, undefined, .8);
    if (!b.live || b.leader) continue;
    const spacing = pine ? .16 : .215 / density;
    const from = pine ? .55 : .1;
    for (let t = from; t <= 1.001; t += spacing / b.length) {
      const p = b.path(Math.min(1, t));
      tangent.subVectors(b.path(Math.min(1, t + .02)), b.path(Math.max(0, t - .02))).normalize();
      // A card stands for a branchlet with its sprays, 0.5 to 0.95 m: photographed sprays are about 70% air, so smaller
      // cards left the crowns reading as bare limbs even at 5,000 cards a tree.
      const sprayRect = pick(sprays), size = (pine ? .62 + rnd() * .33 : .52 + rnd() * .3) * (1 - (t - from) * .22);
      const shoots = pine ? 3 + Math.floor(rnd() * 3) : 2 + (rnd() < .45 ? 1 : 0);
      for (let s = 0; s < shoots; s++) {
        if (pine) {
          // A tuft: shoots fan out round the limb's direction and up.
          const yaw = (rnd() - .5) * 2.2, pitch = .2 + rnd() * .9;
          along.copy(tangent).applyAxisAngle(up, yaw).lerp(up, pitch * .5).normalize();
        } else {
          // Branchlets off both sides of the limb, roughly flat, drooping a little; a third lies along the top of it.
          const sideways = s === 2 ? (rnd() - .5) * .4 : (s === 0 ? 1 : -1) * (.5 + rnd() * .55);
          along.copy(tangent).applyAxisAngle(up, sideways).setY(along.y - .1 - rnd() * .15).normalize();
        }
        across.crossVectors(up, along).normalize().applyAxisAngle(along, (rnd() - .5) * (pine ? 2.4 : .7));
        // The small upper sprays bend less than two centimetres at their middle.
        // Keep their outline with a single span. Lower branches still curl around the eye.
        const rows = b.start.y > 14 && size < (pine ? .70 : .68) ? 1 : 2;
        card(crown, p, along, across, size, sprayRect, pine ? -.08 : .14, rows, light);
        // The light crown's sprays, a spruce's the larger: a narrow spruce at 40 m read as a bare mast.
        if (rnd() < (pine ? .32 : .36)) card(farCrown, p, along, across, size * (pine ? 1.55 : 1.95), sprayRect, pine ? -.06 : .1, 1, light);
      }
    }
    // The tip of every spruce limb carries a leading spray straight out along it.
    if (!pine) { const p = b.path(1); tangent.subVectors(b.path(1), b.path(.95)).normalize(); across.crossVectors(up, tangent).normalize(); card(crown, p, tangent, across, .3, pick(sprays), .1, 2, light); }
  }
  // The leader: a spruce's spire, a pine's last tuft (a giant pine's is dead: only the spike stands).
  if (!spike) {
    const p = axis(top - .8);
    for (let s = 0; s < 4; s++) { along.set(Math.cos(s * 1.57 + phase) * .25, 1, Math.sin(s * 1.57 + phase) * .25).normalize(); across.crossVectors(up, along).normalize(); if (across.lengthSq() < .01) across.set(1, 0, 0); card(crown, p, along, across, .7, sprays[0], .05, 2, light); card(farCrown, p, along, across, .9, sprays[0], .05, 1, light); }
  }
  // Each tree its own green: spruce bluer and darker, pine lighter and warmer.
  // A Scots pine's needles are a greyish blue-green; the scanned sprays lean brown, so they are cooled.
  const tint = pine ? [.86 + rnd() * .12, 1.08, .9 + rnd() * .12] : [.93 + rnd() * .16, 1.03 + rnd() * .07, .94 + rnd() * .12];
  for (const parts of [crown, farCrown]) for (let i = 0; i < parts.c.length; i += 3) { parts.c[i] *= tint[0]; parts.c[i + 1] *= tint[1]; parts.c[i + 2] *= tint[2]; }
  const trunk = wood.geometry(false), farTrunk = farWood.geometry(false);
  return { trunk, farTrunk, crown: crown.geometry(true, 0), farCrown: farCrown.geometry(true, 1), crownBase, boleRadius: radiusAt(1.5), rootArms: arms };
}

/** Several trees per species: the forest picks one by each tree's seed. */
export function buildConiferVariants(species: ConiferSpecies, count: number) {
  return Array.from({ length: count }, (_, i) => buildConifer(species, i + 1));
}
