import * as THREE from 'three';
import { Parts, TRUNK_SEGMENTS, card, onTube, random, ringTrunk, rootShoulders, smooth, stemLine, tube, v3, type SprayRect } from './tree-parts';

/**
 * The forest's conifers, grown from a seed: Scots pine and Norway spruce. Each seed gives a different tree (lean, crown base
 * and width, whorl spacing, branch count, length, angle and droop, missing and dead limbs, foliage density, tint), so a stand
 * reads as many trees, not one tree turned.
 *
 * Foliage is photographed needle sprays on cards, cut from the twig atlases of Poly Haven's pine_tree_01 and fir_tree_01
 * (CC0, Rico Cilliers and Rob Tuytel; public/world/trees/attribution.json), placed along modelled branches the way the
 * species carries them: a spruce in whorls from low on the trunk, its branches drooping and turning up at the tips, sprays
 * all along them; a pine on a tall clear bole, upswept limbs ending in tufts. Card normals lean out from the trunk and the
 * cards inside the crown are darkened (vertex colour), so the crown lights as a volume and holds its own shade.
 *
 * The trunk keeps the ring layout the rest of the forest relies on (TRUNK_RINGS x TRUNK_SEGMENTS first in the geometry: the
 * ground under each tree is sampled from the base ring, and the creature's bark contact walks the rings). Below the rings sit
 * buttress lobes and surface roots that dive into the soil, so a trunk grows out of the ground instead of standing on it.
 */
export { TRUNK_RINGS, TRUNK_SEGMENTS } from './tree-parts';
export type ConiferSpecies = 'pine' | 'spruce';
/** Sprays in the 2048 px twig atlases: x, y, width, height, and whether the spray lies sideways (stem at the left). */
const SPRAYS: Record<ConiferSpecies, readonly SprayRect[]> = {
  pine: [
    [72, 90, 378, 815, false, {stem:54, mid:50, bent:[50,41, 0,0, 0,0]}],
    [1334, 701, 584, 360, true, {stem:25, mid:32, bent:[20,70, 0,0, 0,0]}],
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
};

export function buildConifer(species: ConiferSpecies, seed: number): Conifer {
  const rnd = random(seed * 7919 + (species === 'pine' ? 11 : 23)), pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
  const H = 31, phase = rnd() * Math.PI * 2;
  // The tree's own character.
  const lean = (rnd() - .5) * .9, curve = .3 + rnd() * .6, lobes = 4 + Math.floor(rnd() * 3);
  const pine = species === 'pine';
  // Sample a different age band per model. The first four unstratified pines all
  // carried their first live limb at 19 to 20 m, leaving a straight line in a stand.
  const age = (((seed - 1) & 3) + rnd()) / 4;
  const crownBase = pine ? H * (.46 + age * .22) : 2.55 + age * 4.3;
  const crownWidth = pine ? 3.4 + rnd() * 1.6 : 3.2 + rnd() * 1.4;
  const density = .8 + rnd() * .4, droop = pine ? 0 : .55 + rnd() * .6;
  const sweep = .33 + age * 1.84, cx = Math.cos(phase), cz = Math.sin(phase);
  const grade = (seed - 1) & 3;
  const leanLow = (pine ? [.53, 1.23, .21, .94] : [1.01, .28, .59, 1.26])[grade];
  // Dense young trees reach for light long before their stems thicken. Keep
  // the measured radius at shoulder height for collision and the distant host.
  const girth = (pine ? [.68, .84, .93, 1] : [.62, .76, .9, 1])[grade];
  const axis = (y: number) => {
    // The stem is straight up through the player's height. A storm bend then
    // pulls the stem sideways before the leader climbs back towards the light.
    const k = y / H, bend = sweep * (.08 * smooth(y, .7, 9) + .92 * smooth(y, 10, 29));
    const bow = leanLow * smooth(y, 1.28, 8.6) * (1 - .92 * smooth(y, 10, 25))
      + Math.sin(y * .28 + phase) * (.13 + .48 * k) * smooth(y, 1, 21);
    return v3(Math.sin(y * .045 + phase) * curve * k + lean * k * k + cx * bend - cz * bow,
      y, Math.sin(y * .06 + phase) * curve * .6 * k + cz * bend + cx * bow);
  };
  const radiusAt = (y: number) => girth * (.44 * Math.pow(Math.max(0, 1 - y / 33), .72) + .5 * Math.exp(-y * 2.6));
  const wood = new Parts(), crown = new Parts(), farCrown = new Parts();

  const root = rootShoulders(seed, phase, lobes), foot = (.39 - age * .14) * girth;
  const barkColor = (y: number, a: number): [number, number, number] => {
    // Broken patches of moss below the drip line. A dry side stays silver or russet.
    const wet = .46 + .32 * Math.cos(a - phase) + .22 * Math.sin(a * 3 + y * 1.4 + phase);
    const moss = (1 - smooth(y, .1, 1.2 + age * 1.6 + Math.sin(a * 2 + phase))) * wet;
    const ao = (.76 + .41 * smooth(y, 0, .94) + root.profile(y, a) * .19)
      * (1.13 + .19 * Math.sin(a * 2 + y * .98 + phase) + .08 * Math.cos(a * 5 + y * 1.1));
    const copper = pine ? .12 + smooth(y, 3 + cz * 2, 15 + cx * 4) : 0;
    return [ao * (1.12 + copper * .5 - moss * .34), ao * (1.025 + moss * .14), ao * (.93 - copper * .2 - moss * .38)];
  };
  ringTrunk(wood, axis, (y, a) => (radiusAt(y) - foot * Math.exp(-y * 3.15))
    * (1 + .075 * Math.sin(a * 3 + phase) + .034 * Math.sin(y * 1.7 + a * 6)) + .43 * girth * root.profile(y, a),
    girth < .8 ? 1 : 2, barkColor);
  const farWood = wood.copyStem();
  // Most roots are buried. Only the strongest shoulders break the surface as
  // low ridges before forking back under the soil, in the same bark as the foot.
  for (let k = 0; k < lobes + 2; k++) {
    const a = (root.arms[k]?.angle ?? rnd() * Math.PI * 2) + (rnd() - .5) * .2;
    const reach = (.68 + rnd() * 1.08) * girth, thick = .13 * girth * (.72 + rnd() * .52), wander = (rnd() - .5) * .82;
    const arm = root.arms[k];
    if (!arm || arm.scale < .76 - .28 * age) continue;
    const dir = v3(Math.cos(a), 0, Math.sin(a)), sideDir = v3(-dir.z, 0, dir.x);
    const index = ((Math.round(a / (Math.PI * 2) * TRUNK_SEGMENTS) % TRUNK_SEGMENTS) + TRUNK_SEGMENTS) % TRUNK_SEGMENTS;
    tube(wood, t => v3().addScaledVector(dir, .23 * girth + reach * t).addScaledVector(sideDir, wander * t * t)
      .setY(.29 * arm.scale * Math.pow(1 - t, 1.8) + .036 * Math.sin(t * Math.PI) - .49 * t * t - .05),
      t => thick * Math.pow(1 - t, 1.1) + .018, 6, 5, index, 1, t => 1.07 - .29 * t, 1, 0, barkColor(.29, a));
  }

  // ---- Crown. The light at a point in it: outer and upper cards bright, inner and lower ones shaded; normals lean outward.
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
  const sprays = SPRAYS[species];
  const anchor = stemLine(axis);
  const sections = (length: number) => length > 2.6 ? 4 : length > 1.5 ? 3 : 2;
  const branchList: { start: THREE.Vector3; path: (t: number) => THREE.Vector3; length: number; dir: THREE.Vector3; live: boolean }[] = [];
  function stub(y: number, a: number, l: number) {
    const dir = v3(Math.cos(a), 0, Math.sin(a)), s = anchor(y).addScaledVector(dir, radiusAt(y) * .63);
    const side = v3(-dir.z, 0, dir.x), twist = Math.sin(a * 4 + y), pitch = (pine ? .12 : -.13) + .32 * Math.sin(y + phase * 3);
    const path = (t: number) => s.clone().addScaledVector(dir, l * t).addScaledVector(side, l * twist * t * t * .24)
      .setY(y + l * (pitch * t - .27 * t * t));
    branchList.push({ start: s, path, length: l, dir, live: false });
    if (twist > .34 && l > .62) {
      const joint = onTube(path, sections(l), .58);
      branchList.push({ start: joint, path: t => joint.clone().addScaledVector(dir, l * t * .28)
        .addScaledVector(side, -.22 * t).setY(joint.y + t * .13), length: .3, dir, live: false });
    }
  }
  if (pine) {
    // Irregular whorls of upswept limbs on the upper bole, each forking into a few shoots that end in tufts.
    const count = Math.round((26 + rnd() * 10) * density);
    for (let j = 0; j < count; j++) {
      const k = (j + rnd() * .6) / count, y = crownBase + k * (top - 1.2 - crownBase), a = j * 2.399963 + phase + (rnd() - .5) * .9;
      const length = Math.max(.6, reachAt(y) * (.75 + rnd() * .4)), rise = .35 + k * .35 + rnd() * .3;
      const dir = v3(Math.cos(a), 0, Math.sin(a)), s = anchor(y).addScaledVector(dir, radiusAt(y) * .64);
      const path = (t: number) => s.clone().addScaledVector(dir, length * t).setY(s.y + length * (rise * t - .18 * t * t));
      branchList.push({ start: s, path, length, dir, live: true });
      for (let f = 0; f < 2 + Math.floor(rnd() * 2); f++) {
        const from = .45 + rnd() * .4, o = onTube(path, sections(length), from), fa = a + (rnd() - .5) * 1.6, fdir = v3(Math.cos(fa), 0, Math.sin(fa)), fl = length * (.35 + rnd() * .3);
        branchList.push({ start: o, path: t => o.clone().addScaledVector(fdir, fl * t).setY(o.y + fl * (.5 * t - .1 * t * t)), length: fl, dir: fdir, live: true });
      }
    }
    // Dead stubs down the bole: a Scots pine self-prunes, but the stubs stay for years.
    for (let j = 0; j < 9; j++) {
      stub(2.6 + rnd() * (crownBase - 4), rnd() * Math.PI * 2, .22 + rnd() * .93);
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
        branchList.push({ start: s, path, length, dir, live: true });
      }
    }
    for (let j = 0; j < 12; j++) {
      const y = 2.28 + rnd() * Math.max(.5, crownBase - 2.28), a = rnd() * Math.PI * 2, length = .26 + rnd() * .78;
      if (j < 3 + age * 10) stub(y, a, length);
    }
  }
  // ---- Wood for the limbs, then the sprays along them.
  const across = v3(), along = v3(), up = v3(0, 1, 0), tangent = v3();
  for (const b of branchList) {
    // Limbs taper from a few centimetres at the trunk: a 4 m spruce limb is about 12 cm thick at its base.
    // Dead limbs are thinner, bark long gone: they read as grey sticks, not spears.
    const r0 = b.live ? .016 + b.length * (pine ? .015 : .012) : .013 + b.length * .024;
    tube(wood, b.path, t => r0 * (1 - t * (b.live ? .8 : .9)), b.length > 2.3 ? 5 : 4, sections(b.length), 0, b.length <= 1.8 ? 1 : 0, () => b.live ? .92 : .85);
    if (b.length > 1.8) tube(farWood, b.path, t => r0 * (1 - t * .7), 3, 2, 0, 0, () => .8);
    if (!b.live) continue;
    const spacing = pine ? .16 : .2 / density;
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
        if (rnd() < (pine ? .32 : .3)) card(farCrown, p, along, across, size * 1.55, sprayRect, pine ? -.06 : .1, 1, light);
      }
    }
    // The tip of every spruce limb carries a leading spray straight out along it.
    if (!pine) { const p = b.path(1); tangent.subVectors(b.path(1), b.path(.95)).normalize(); across.crossVectors(up, tangent).normalize(); card(crown, p, tangent, across, .3, pick(sprays), .1, 2, light); }
  }
  // The leader: a spruce's spire, a pine's last tuft.
  {
    const p = axis(top - .8);
    for (let s = 0; s < 4; s++) { along.set(Math.cos(s * 1.57 + phase) * .25, 1, Math.sin(s * 1.57 + phase) * .25).normalize(); across.crossVectors(up, along).normalize(); if (across.lengthSq() < .01) across.set(1, 0, 0); card(crown, p, along, across, .7, sprays[0], .05, 2, light); card(farCrown, p, along, across, .9, sprays[0], .05, 1, light); }
  }
  // Each tree its own green: spruce bluer and darker, pine lighter and warmer.
  const tint = pine ? [1.13 + rnd() * .14, 1.06, .82 + rnd() * .14] : [.93 + rnd() * .16, 1.03 + rnd() * .07, .94 + rnd() * .12];
  for (const parts of [crown, farCrown]) for (let i = 0; i < parts.c.length; i += 3) { parts.c[i] *= tint[0]; parts.c[i + 1] *= tint[1]; parts.c[i + 2] *= tint[2]; }
  const trunk = wood.geometry(false), farTrunk = farWood.geometry(false);
  return { trunk, farTrunk, crown: crown.geometry(true, 0), farCrown: farCrown.geometry(true, 1), crownBase, boleRadius: radiusAt(1.5) };
}

/** Several trees per species: the forest picks one by each tree's seed. */
export function buildConiferVariants(species: ConiferSpecies, count: number) {
  return Array.from({ length: count }, (_, i) => buildConifer(species, i + 1));
}
