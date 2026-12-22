import * as THREE from 'three';
import { Parts, buttress, random, rootArm, rootIndexOf, rootPlan, smooth, splinter, tube, v3, type RootArm } from './tree-parts';

/**
 * Standing dead trees (`cell.snags`, docs/forest.md section 3): a tall barkless spike with broken limbs, a trunk snapped at
 * mid-height with its bark hanging off in plates, and a high broken stump; woodpecker holes in them all, splintered tops.
 * Built as wood with root arms like the living trees (the same ground deform and fade, forest.ts): bare wood carries
 * `flatWood` 1 and is drawn weathered by the bark's shader (bark-shading.ts BARE_WOOD), the plates with the spruce's bark.
 */
export type SnagModel = {
  geometry: THREE.BufferGeometry; far: THREE.BufferGeometry;
  /** The model's height and its stem's radius at 1.5 m, in model units (metres at scale 1). */
  height: number; radius: number; reach: number; rootArms: RootArm[];
};

const PLANS = [{ height: 14, radius: .28, stubs: 14, plates: 3, holes: 5 }, { height: 8.5, radius: .3, stubs: 9, plates: 5, holes: 3 }, { height: 4.2, radius: .33, stubs: 4, plates: 3, holes: 2 }] as const;
/** The model for a snag of `size` metres. */
export const snagModelOf = (size: number) => size > 10 ? 0 : size > 5.6 ? 1 : 2;

/** A woodpecker's hole: a dark cavity rimmed with paler fresh wood, standing just proud of the surface. */
function hole(out: Parts, centre: THREE.Vector3, normal: THREE.Vector3, r: number, tall: number) {
  const u = v3().crossVectors(v3(0, 1, 0), normal).normalize(), start = out.p.length / 3, around = 9;
  const ring = (k: number, lift: number, colour: readonly number[], open = 1) => {
    for (let i = 0; i <= around; i++) {
      const a = i / around * Math.PI * 2, x = Math.cos(a) * r * k, y = Math.sin(a) * r * k * tall;
      out.p.push(centre.x + u.x * x + normal.x * lift, centre.y + y, centre.z + u.z * x + normal.z * lift);
      out.uv.push(i / around * .1, y); out.c.push(colour[0], colour[1], colour[2]); out.sky(open); out.root.push(0); out.detail.push(1);
    }
  };
  // Paler fresh wood round the rim, wet rot inside: the depth is occlusion.
  ring(1.55, .004, [.2, .17, .13]); ring(1, .014, [.13, .1, .07], .8); ring(.82, .012, [.045, .034, .024], .15); ring(.02, -.02, [.04, .03, .02], .08);
  for (let k = 0; k < 3; k++) for (let i = 0; i < around; i++) {
    const a = start + k * (around + 1) + i, b = a + around + 1;
    out.idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
}

export function buildSnag(index: number): SnagModel {
  const plan = PLANS[index], rnd = random(7411 + index * 131), range = (a: number, b: number) => a + rnd() * (b - a);
  const H = plan.height, R = plan.radius, phase = rnd() * Math.PI * 2;
  const wood = new Parts(), bark = new Parts(), far = new Parts();
  const arms = rootPlan(index + 91, 4, [1.1, 2], [.3, .55], [.16, .3]);
  const silver = [.15, .136, .115] as const, dark = [.07, .054, .039] as const;
  const lean = range(-.02, .025) * H;
  const axis = (y: number) => v3(lean * Math.max(0, y / H) ** 1.6, y, Math.sin(y * .6 + phase) * .02);
  const lumps = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  const radiusAt = (y: number) => R * (1 - .42 * Math.max(0, y) / H) * (1 + .03 * Math.sin(y * 3.1 + lumps[0])) + .11 * Math.exp(-Math.max(0, y) * 3.4);
  const at = (y: number, a: number) => {
    const c = axis(y), r = radiusAt(y) * (1 + .07 * Math.sin(a * 3 + lumps[1] + y * .4) + .04 * Math.sin(a * 7 + lumps[2])) + buttress(arms, y, a);
    return v3(c.x + Math.cos(a) * r, y - .08, c.z + Math.sin(a) * r);
  };
  const tone = (y: number, a: number) => {
    // Silvered where the rain reaches, browner and darker toward the foot and on the damp side.
    const k = smooth(y, .2, 2.4) * (.75 + .25 * Math.sin(a * 2 + phase + y * .7));
    return [dark[0] + (silver[0] - dark[0]) * k, dark[1] + (silver[1] - dark[1]) * k, dark[2] + (silver[2] - dark[2]) * k];
  };
  // ---- The stem: rings of sixteen (the ground is sampled round its foot as round a tree's), the top broken into long
  // fibres round a rotten hollow.
  const sides = 16, ys = [0, .16, .34, .6, .95, 1.5];
  for (let y = 2.2; y < H - 1.1; y += Math.max(.6, H / 14)) ys.push(y);
  ys.push(H - .9, H - .45, H);
  const tongues = Array.from({ length: sides }, () => rnd() < .28 ? range(.25, .9) : range(-.45, .15));
  const lathe = (out: Parts, ys: readonly number[], sides: number, hollow: boolean) => {
    const start = out.p.length / 3;
    let v = 0;
    for (let r = 0; r < ys.length; r++) {
      if (r) v += (ys[r] - ys[r - 1]) / (Math.PI * (radiusAt(ys[r]) + radiusAt(ys[r - 1])));
      out.seams.push(out.p.length / 3, out.p.length / 3 + sides);
      for (let i = 0; i <= sides; i++) {
        const a = i / sides * Math.PI * 2, jag = r >= ys.length - 2 ? tongues[i % sides % tongues.length] : 0;
        const y = ys[r] + (r === ys.length - 1 ? jag * Math.min(1.1, H * .12) : r === ys.length - 2 ? jag * .1 : 0);
        const p = at(y, a); out.p.push(p.x, p.y, p.z); out.uv.push(i / sides, v);
        const c = tone(y, a), top = r === ys.length - 1 ? 1.15 : 1;
        out.c.push(c[0] * top, c[1] * top * .98, c[2] * top * .94); out.root.push(rootIndexOf(a)); out.detail.push(0);
        if (r < ys.length - 1 && i < sides) { const a0 = start + r * (sides + 1) + i, b0 = a0 + sides + 1; out.idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
      }
    }
    if (!hollow) return;
    // Down into the rot: the rim folds in to a dark floor.
    const rim = start + (ys.length - 1) * (sides + 1), floorAt = out.p.length / 3;
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * Math.PI * 2, r = radiusAt(H) * .55, c = axis(H);
      out.p.push(c.x + Math.cos(a) * r, H - .75, c.z + Math.sin(a) * r); out.uv.push(i / sides, v + .4);
      out.c.push(.045, .034, .024); out.sky(.2); out.root.push(rootIndexOf(a)); out.detail.push(0);
      if (i < sides) out.idx.push(rim + i, floorAt + i, rim + i + 1, rim + i + 1, floorAt + i, floorAt + i + 1);
    }
    const middle = out.p.length / 3, c = axis(H);
    out.p.push(c.x, H - .9, c.z); out.uv.push(.5, v + .6); out.c.push(.04, .03, .02); out.sky(.12); out.root.push(0); out.detail.push(0);
    for (let i = 0; i < sides; i++) out.idx.push(floorAt + i, middle, floorAt + i + 1);
  };
  lathe(wood, ys, sides, true);
  lathe(far, [0, .34, 1.5, H * .5, H - .45, H], 7, false);
  for (const [i, arm] of arms.entries()) rootArm(wood, arm, radiusAt(arm.height * .5), 331 + index * 7 + i, tone, Math.PI * 2 * radiusAt(1), 8, 7);
  // ---- Branch stubs: short, thick at the collar, straight and snapped off (a long bent bough read as a pipe).
  for (let i = 0; i < plan.stubs; i++) {
    const y = range(Math.min(2.2, H * .3), H * .93), a = rnd() * Math.PI * 2, long = range(.09, .34);
    const dir = v3(Math.cos(a), 0, Math.sin(a)), s = axis(y).addScaledVector(dir, radiusAt(y) * .8);
    const pitch = range(-.3, .55), r0 = range(.038, .08) * (1 - .4 * y / H);
    const path = (t: number) => s.clone().addScaledVector(dir, long * t).setY(y - .08 + long * pitch * t);
    const c = tone(y, a).map(v => v * .7);
    tube(wood, path, t => r0 * (1 + .7 * Math.exp(-t * 6)) * (1 - .3 * t), 6, 2, rootIndexOf(a), 0, () => 1, 1, rnd(), c);
    const broken = wood.c.length;
    splinter(wood, 6, dir.clone().setY(pitch).normalize(), rnd, 0);
    // splinter() paints a bark material's tint; here the vertex colour is the wood itself: paler where it broke.
    for (let v = broken; v < wood.c.length; v++) wood.c[v] = c[(v - broken) % 3] * 1.35;
    if (r0 > .05) tube(far, path, t => r0 * (1 - .4 * t), 3, 1, rootIndexOf(a), 0, () => 1, 1, 0, c);
  }
  // ---- Woodpecker holes, a column of them up one side and a few strays.
  const pecked = rnd() * Math.PI * 2;
  for (let i = 0; i < plan.holes; i++) {
    const y = range(H * .3, H * .82), a = pecked + range(-.5, .5);
    const n = v3(Math.cos(a), 0, Math.sin(a)), p = at(y, a);
    hole(wood, p, n, range(.035, .065), range(1.1, 1.7));
  }
  // ---- Plates of bark still hanging on, their loose edge standing off the wood.
  for (let k = 0; k < plan.plates; k++) {
    const a0 = rnd() * Math.PI * 2, span = range(.6, 1.7), y0 = k < 2 ? range(.1, .5) : range(.4, H * .75), tall = range(.45, 1.5) * (H < 6 ? .7 : 1);
    const cols = 5, rows = 4, start = bark.p.length / 3, peel = range(.025, .085), side = rnd() < .5;
    const ragged = Array.from({ length: (cols + 1) * 2 }, () => range(-.16, .16));
    for (let layer = 0; layer < 2; layer++) for (let r = 0; r <= rows; r++) for (let i = 0; i <= cols; i++) {
      const u = i / cols, w = r / rows, y = Math.min(H - .5, y0 + tall * w + (r === 0 ? ragged[i] : r === rows ? ragged[cols + 1 + i] * 1.6 : 0));
      const a = a0 + span * u * (1 - .25 * w * (side ? u : 1 - u));
      const lift = .012 + peel * Math.pow(side ? u : 1 - u, 2.2) + peel * .7 * w ** 3 - (layer ? .011 : 0);
      const c = axis(y), p = at(y, a), out = v3(p.x - c.x, 0, p.z - c.z).normalize();
      bark.p.push(p.x + out.x * lift, p.y, p.z + out.z * lift);
      bark.uv.push(a / (Math.PI * 2), y / (Math.PI * 2 * R));
      // The inside of a plate is pale and tan; the outside the spruce's own bark.
      if (layer) bark.c.push(2.1, 1.55, 1.0); else bark.c.push(1, .97, .94);
      bark.root.push(rootIndexOf(a)); bark.detail.push(0);
      if (r < rows && i < cols) {
        const n = start + layer * (rows + 1) * (cols + 1) + r * (cols + 1) + i, m = n + cols + 1;
        if (layer) bark.idx.push(n, n + 1, m, n + 1, m + 1, m);
        else bark.idx.push(n, m, n + 1, n + 1, m, m + 1);
      }
    }
  }
  const whole = (parts: Parts, plates: Parts) => {
    // One geometry: the bare wood (flatWood 1) and the plates.
    const a = parts.geometry(false), b = plates.p.length ? plates.geometry(false) : undefined;
    const na = a.getAttribute('position').count, nb = b?.getAttribute('position').count ?? 0, g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv', 'color', 'skyHidden', 'rootIndex', 'streamDetail'] as const) {
      const size = a.getAttribute(name).itemSize, array = new Float32Array((na + nb) * size);
      array.set(a.getAttribute(name).array as Float32Array);
      if (b) array.set(b.getAttribute(name).array as Float32Array, na * size);
      g.setAttribute(name, new THREE.BufferAttribute(array, size));
    }
    // flatWood: 1 at the foot to .6 at the top of the bare wood (the bark shader keeps its bark low down), 0 on the plates.
    const flat = new Float32Array(na + nb), position = a.getAttribute('position');
    for (let i = 0; i < na; i++) flat[i] = 1 - .4 * Math.min(1, Math.max(0, position.getY(i) / H));
    g.setAttribute('flatWood', new THREE.BufferAttribute(flat, 1));
    const ni = a.index!.count + (b?.index!.count ?? 0), index = new (na + nb > 65535 ? Uint32Array : Uint16Array)(ni);
    index.set(a.index!.array);
    if (b) for (let i = 0; i < b.index!.count; i++) index[a.index!.count + i] = b.index!.getX(i) + na;
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  };
  const geometry = whole(wood, bark), farGeometry = whole(far, new Parts());
  const box = geometry.boundingBox!;
  return { geometry, far: farGeometry, height: H, radius: radiusAt(1.5), reach: Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), rootArms: arms };
}

export function buildSnags() { return PLANS.map((_, i) => buildSnag(i)); }
