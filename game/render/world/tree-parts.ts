import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/**
 * What the grown trees (conifer.ts, broadleaf.ts) are built from: a seeded random stream, the ring trunk the forest relies on,
 * tapered tubes for limbs and roots, and spray cards cut from a twig atlas.
 *
 * Bark is mapped with square texels everywhere: a tube's texture runs a whole number of times round it and its length
 * coordinate advances by distance over local circumference, so bark is never stretched along a thin limb or squashed
 * round a tapering trunk (with a fixed vertical scale a spruce's bark was squeezed about 4:1 across at 20 m). The fissures
 * get finer as the wood gets thinner, as they do on a real tree.
 */
export const TRUNK_RINGS = [0, .16, .34, .58, .9, 1.5, 2.4, 4, 6, 8.5, 11, 14, 17, 20, 23, 26, 29, 31];
export const TRUNK_SEGMENTS = 16;

export function random(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const twigTint = [1, .99, .95] as const;

/** Place a fork on the actual drawn centreline. The underlying growth curve
 * can wander by several centimetres between two of the upper trunk rings,
 * enough to leave the end of a thin branch hanging in the air. */
export function stemLine(at: (y: number) => THREE.Vector3) {
  const points = TRUNK_RINGS.map(at), last = points.length - 1;
  return (y: number) => {
    const h = y + .08;
    if (h >= TRUNK_RINGS[last]) return points[last].clone().setY(y);
    let i = 1;
    while (TRUNK_RINGS[i] < h) i++;
    const t = (h - TRUNK_RINGS[i - 1]) / (TRUNK_RINGS[i] - TRUNK_RINGS[i - 1]);
    return points[i - 1].clone().lerp(points[i], t).setY(y);
  };
}

export function onTube(path: (t: number) => THREE.Vector3, segments: number, t: number) {
  const k = Math.min(segments - 1, Math.floor(segments * t));
  return path(k / segments).lerp(path((k + 1) / segments), segments * t - k);
}

/**
 * A root arm, in model units (the tree is 31 tall): the way it runs (atan2(z, x) in the model's own frame), how far from the
 * axis it dives under the soil, the height on the stem it leaves from, and its width across where it leaves. Exported with
 * every model: the ground raises soil along them (ground-seat.ts), and they are drawn by rootArm.
 */
export type RootArm = { angle: number; reach: number; height: number; width: number };
type Span = readonly [number, number];
/** `count` arms round the foot, unevenly: a pair of big ones and smaller ones between, as a real root plate has. */
export function rootPlan(seed: number, count: number, reach: Span, height: Span, width: Span): RootArm[] {
  const rnd = random(6391 * seed + 17), turn = rnd() * Math.PI * 2;
  const big = Math.floor(rnd() * count);
  return Array.from({ length: count }, (_, i) => {
    const angle = turn + (i + (rnd() - .5) * .62) * 2 * Math.PI / count;
    const k = i === big ? 1 : i === (big + Math.ceil(count / 2)) % count ? .82 : .25 + .6 * rnd();
    const at = (s: Span, j: number) => s[0] + (s[1] - s[0]) * Math.min(1, k * (.75 + j));
    return { angle: Math.atan2(Math.sin(angle), Math.cos(angle)), reach: at(reach, rnd() * .5), height: at(height, rnd() * .4), width: at(width, rnd() * .4) };
  });
}
/** How far the stem swells out at height y and angle a where an arm leaves it: a buttress, gone a little above the arm. */
export function buttress(arms: readonly RootArm[], y: number, a: number) {
  let sum = 0;
  for (const arm of arms) {
    const top = arm.height * 1.45;
    if (y >= top) continue;
    const d = Math.atan2(Math.sin(a - arm.angle), Math.cos(a - arm.angle)) / .62;
    if (d <= -1 || d >= 1) continue;
    sum += (1 - d * d) ** 2 * (1 - y / top) ** 1.7 * arm.width * 1.35;
  }
  return sum;
}

/**
 * Where a wood vertex samples the ground (forest.ts): its root index is the direction (of 16), its fraction how far out it is,
 * between the ring at the foot and ROOT_OUTER. Encoded in the one `rootIndex` attribute as index + reach / 2.
 */
export const ROOT_INNER = .7, ROOT_OUTER = 2.2;
export const rootReach = (distance: number) => Math.min(1, Math.max(0, (distance - ROOT_INNER) / (ROOT_OUTER - ROOT_INNER)));
export const rootIndexOf = (angle: number) => ((Math.round(angle / (Math.PI * 2) * 16) % 16) + 16) % 16;

/**
 * An arm of the root plate as wood: it leaves the stem as a tall ridge, runs out low and sinuous, forks once and dives under
 * the soil. Its section is taller than wide where it leaves the stem and round further out. Near only: by 35 m it is in the
 * floor's plants.
 */
/** `unit`: the model units one u of the stem's bark covers round it (ringTrunk's), so the root wears it at the same size. */
/** The line a root arm takes from the stem down into the soil, its half width and half height along it, and the random
 *  stream past what that used (the fork reads on from it). */
export function rootLine(arm: RootArm, stem: number, seed: number, flat = 1, hold = 1.4) {
  const rnd = random(seed * 977 + Math.round((arm.angle + 7) * 1000));
  const dir = v3(Math.cos(arm.angle), 0, Math.sin(arm.angle)), across = v3(-dir.z, 0, dir.x);
  const wander = (rnd() - .5) * .34 * arm.reach, wave = rnd() * 6.28;
  const from = stem * .5, width = (t: number) => arm.width * .5 * (1 - .72 * t) + .012;
  const rise = (t: number) => width(t) * (1.75 - .85 * t) * flat;
  const centre = (t: number) => v3().addScaledVector(dir, from + (arm.reach - from) * t)
    .addScaledVector(across, wander * t * t + Math.sin(t * 7 + wave) * .045 * t)
    .setY((arm.height - rise(0)) * Math.pow(1 - t, hold) + .02 * Math.sin(t * 8 + wave) - .03 - .06 * t - rise(t) * .3 * smooth(t, .05, .4)
    // Over the last half it goes down into the soil, so the seat of ground round the foot can rise to it (and no root ends
    // in a claw on top of it).
    - (rise(.55) + .24) * Math.pow(Math.max(0, t - .5) / .5, 1.1));
  return { rnd, from, wave, width, rise, centre };
}
export function rootArm(out: Parts, arm: RootArm, stem: number, seed: number, colour: (y: number, a: number) => readonly number[], unit: number, sides = 10, segments = 9, flat = 1, hold = 1.4) {
  const { rnd, from, wave, width, rise, centre } = rootLine(arm, stem, seed, flat, hold), index = rootIndexOf(arm.angle);
  const limb = (path: (t: number) => THREE.Vector3, w: (t: number) => number, h: (t: number) => number, sides: number, segments: number, shade: number) => {
    const start = out.p.length / 3, tangent = v3(), side = v3(), up = v3(0, 1, 0), top = v3();
    let v = 0, last = path(0);
    // As many of the stem's bark units as go round the root's base; the seam lies on its underside, in the soil.
    const turns = Math.PI * (w(0) + h(0)) / unit, u0 = arm.angle / (Math.PI * 2) * unit - turns / 2;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments, c = path(t);
      v += c.distanceTo(last) / (unit * out.barkAspect); last = c;
      tangent.subVectors(path(Math.min(1, t + .02)), path(Math.max(0, t - .02))).normalize();
      side.crossVectors(tangent, up).normalize(); top.crossVectors(side, tangent).normalize();
      out.seams.push(out.p.length / 3, out.p.length / 3 + sides);
      for (let i = 0; i <= sides; i++) {
        // Knobbed and uneven, not a smooth pipe (the joint at the stem stays as it was).
        const a = i / sides * Math.PI * 2 - Math.PI / 2;
        const knob = 1 + Math.min(1, t * 4) * (.17 * Math.sin(t * 13 + wave + Math.cos(a) * 2) + .1 * Math.sin(t * 29 + wave * 2 + Math.sin(a) * 3));
        const ca = Math.cos(a) * w(t) * knob, sa = Math.sin(a) * h(t) * knob;
        const x = c.x + side.x * ca + top.x * sa, y = c.y + side.y * ca + top.y * sa, z = c.z + side.z * ca + top.z * sa;
        out.p.push(x, y, z); out.uv.push(u0 + turns * (1 - i / sides), v);
        const [r, g, b, open = 1] = colour(Math.max(0, y), Math.atan2(z, x));
        out.c.push(r, g, b); out.sky(open * shade);
        // Where the root leaves the stem its shading turns into the stem's: outward, tipped up by the flare.
        const out2 = Math.hypot(x, z), near = 1 - smooth(out2 - stem - buttress([arm], y, Math.atan2(z, x)), 0, .12 + arm.width * .5);
        if (near > 0) out.weld.push([out.p.length / 3 - 1, x / out2 * .93, .36, z / out2 * .93, near]);
        out.root.push(index + rootReach(Math.hypot(x, z)) * .5); out.detail.push(1);
        if (s < segments && i < sides) { const a0 = start + s * (sides + 1) + i, b0 = a0 + sides + 1; out.idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
      }
    }
  };
  limb(centre, width, rise, sides, segments, 1);
  // The fork: a smaller root leaving it near the stem at a wide angle (two thin ends side by side read as toes), under sooner.
  const at = .16 + rnd() * .18, base = centre(at), turn = arm.angle + (rnd() < .5 ? -1 : 1) * (.85 + rnd() * .5), length = (arm.reach - from) * (.3 + rnd() * .2);
  const fork = v3(Math.cos(turn), 0, Math.sin(turn)), thin = width(at) * .62;
  limb(t => base.clone().addScaledVector(fork, length * t).setY(base.y - (Math.max(0, base.y) + .36) * t), t => thin * (1 - .75 * t) + .008, t => thin * (1.1 - .7 * t) + .008, 7, 5, .94);
}

/** A buffer of one kind of part: wood (bark uv, colour, root index, stream detail) or foliage (atlas uv, colour, lod). */
export class Parts {
  p: number[] = []; n: number[] = []; uv: number[] = []; c: number[] = []; root: number[] = []; detail: number[] = []; idx: number[] = [];
  seams: number[] = [];
  /** Sparse: the share of the sky a vertex cannot see, written as the `skyHidden` attribute. Occlusion is never painted
   *  into the colour: it dims sky light only, never the sun or the torch (foliage-shading.ts skyOcclusion). */
  h: number[] = [];
  /** The vertex just pushed sees `open` of the sky (1: all of it). */
  sky(open: number) { if (open < 1) this.h[this.p.length / 3 - 1] = 1 - Math.max(0, open); }
  /** Normals to blend toward once they are computed (a root's into the stem's, so the joint has no crease). */
  weld: [number, number, number, number, number][] = [];
  /** How tall the bark's scan is for its width (the broadleaf barks are 2048 x 4096): a v unit covers this many u units. */
  barkAspect = 1;
  /** Near and far wood share the complete, sampled stem. Branches diverge from here. */
  copyStem() {
    const out = new Parts();
    out.p = this.p.slice(); out.c = this.c.slice(); out.uv = this.uv.slice(); out.idx = this.idx.slice();
    out.root = this.root.slice(); out.detail = this.detail.slice(); out.seams = this.seams.slice(); out.barkAspect = this.barkAspect;
    out.h = this.h.slice();
    return out;
  }
  geometry(foliage: boolean, lod = 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (this.n.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const hidden = new Float32Array(this.p.length / 3);
    this.h.forEach((value, i) => { hidden[i] = value; });
    g.setAttribute('skyHidden', new THREE.BufferAttribute(hidden, 1));
    if (foliage) g.setAttribute('crownLod', new THREE.Float32BufferAttribute(new Float32Array(this.p.length / 3).fill(lod), 1));
    else { g.setAttribute('rootIndex', new THREE.Float32BufferAttribute(this.root, 1)); g.setAttribute('streamDetail', new THREE.Float32BufferAttribute(this.detail, 1)); }
    g.setIndex(this.idx);
    if (!this.n.length) {
      g.computeVertexNormals();
      // The texture needs a seam on the back of a tube. The shading does not.
      // Shared normals avoid a vertical crease that caught the torch all the way up a trunk.
      const n = g.getAttribute('normal'), v = v3();
      for (let k = 0; k < this.seams.length; k += 2) {
        const i = this.seams[k], j = this.seams[k + 1];
        v.set(n.getX(i) + n.getX(j), n.getY(i) + n.getY(j), n.getZ(i) + n.getZ(j)).normalize();
        n.setXYZ(i, v.x, v.y, v.z); n.setXYZ(j, v.x, v.y, v.z);
      }
      for (const [i, x, y, z, w] of this.weld) {
        v.set(n.getX(i) * (1 - w) + x * w, n.getY(i) * (1 - w) + y * w, n.getZ(i) * (1 - w) + z * w).normalize();
        n.setXYZ(i, v.x, v.y, v.z);
      }
    }
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}

/**
 * The trunk in the forest's ring layout: TRUNK_RINGS x (TRUNK_SEGMENTS + 1) vertices first in the geometry (the ground under
 * a tree is sampled from ring 0, the creature's bark contact walks the rings, the root deform moves ring vertices by their
 * rootIndex). `centre(y)` is the axis, `radius(y, a)` the bark surface, `colour` its vertex colour; `around` how many times
 * the bark texture runs round the base, and the length coordinate keeps the texels square up the taper.
 */
export function ringTrunk(out: Parts, centre: (y: number) => THREE.Vector3, radius: (y: number, a: number) => number, around: number, colour: (y: number, a: number) => readonly number[]) {
  let v = 0, lastY = 0;
  const mean = (y: number) => { let s = 0; for (let i = 0; i < 8; i++) s += radius(y, i / 8 * Math.PI * 2); return s / 8; };
  let lastCentre = centre(0), lastR = mean(0);
  for (let r = 0; r < TRUNK_RINGS.length; r++) {
    const y = TRUNK_RINGS[r], c = centre(y);
    // dv = distance along the axis x around / circumference, integrated in eight steps between rings (the radius changes
    // fast at a flare or a fork, and an oak's leader leans away above its fork).
    if (r > 0) for (let k = 0; k < 8; k++) {
      const y1 = lastY + (y - lastY) * (k + 1) / 8, point = centre(y1), nextR = mean(y1);
      v += point.distanceTo(lastCentre) * around / (Math.PI * (lastR + nextR) * out.barkAspect);
      lastCentre = point; lastR = nextR;
    }
    lastY = y;
    out.seams.push(out.p.length / 3, out.p.length / 3 + TRUNK_SEGMENTS);
    for (let i = 0; i <= TRUNK_SEGMENTS; i++) {
      const a = i / TRUNK_SEGMENTS * Math.PI * 2, rad = radius(y, a);
      out.p.push(c.x + Math.cos(a) * rad, y - .08, c.z + Math.sin(a) * rad);
      out.uv.push(i / TRUNK_SEGMENTS * around, v);
      const [cr, cg, cb, open = 1] = colour(y, a); out.c.push(cr, cg, cb); out.sky(open);
      out.root.push(i % TRUNK_SEGMENTS); out.detail.push(0);
      if (r < TRUNK_RINGS.length - 1 && i < TRUNK_SEGMENTS) { const a0 = r * (TRUNK_SEGMENTS + 1) + i, b0 = a0 + TRUNK_SEGMENTS + 1; out.idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
    }
  }
}

/**
 * A burl: the knotted swelling old trees carry on their trunks, a lumpy cap standing out of the bark at `at` along `out`.
 * About 90 triangles; flat-footed, its rim sunk into the stem.
 */
/**
 * A hollow in an old bole: a swollen lip of healed-over bark standing well out from the stem, walls of crumbling rotten
 * wood falling back inside it, and a closed floor. `centre` is the stem's axis and `surface` its radius (at height y, angle
 * a) as ringTrunk drew it; `a` faces the mouth, `y0` its middle height.
 */
export function hollow(parts: Parts, centre: (y: number) => THREE.Vector3, surface: (y: number, a: number) => number, a: number, y0: number, halfWidth: number, halfHeight: number, rnd: () => number, colour: readonly number[], unit: number) {
  // The mesh is straight between its rings and its sixteen corners, and stands proud of the curve it was sampled from.
  const meshed = (y: number, at: number) => {
    let r = 1;
    while (r < TRUNK_RINGS.length - 1 && TRUNK_RINGS[r] < y) r++;
    const t = Math.min(1, Math.max(0, (y - TRUNK_RINGS[r - 1]) / (TRUNK_RINGS[r] - TRUNK_RINGS[r - 1])));
    const step = Math.PI * 2 / TRUNK_SEGMENTS, k = Math.floor(at / step), u = at / step - k;
    const ring = (ry: number) => surface(ry, k * step) * (1 - u) + surface(ry, (k + 1) * step) * u;
    return Math.max(surface(y, at), ring(TRUNK_RINGS[r - 1]) * (1 - t) + ring(TRUNK_RINGS[r]) * t);
  };
  // From the bark it grows out of, over the lip, down the walls to the floor: size across the ellipse, height off the bole,
  // the colour (rot is a dull brown) and the share of the sky each step in still sees.
  const profile: readonly (readonly [number, number, number, number, number, number])[] = [
    [1.55, -.02, 1, 1, 1, 1], [1.26, .12, 1.08, 1.08, 1.08, 1], [1.04, .19, .95, .9, .85, .95], [.92, .15, 1.12, .94, .76, .7],
    [.76, .08, .94, .77, .61, .42], [.54, .045, .63, .52, .42, .26], [.28, .035, .42, .36, .3, .18]];
  const around = 22, start = parts.p.length / 3, index = rootIndexOf(a);
  const ragged = Array.from({ length: around }, () => .86 + rnd() * .3);
  const put = (dx: number, y: number, proud: number, c: readonly number[], open: number) => {
    const at = a - dx / surface(y, a), rad = meshed(y, at) + proud, axis = centre(y);
    parts.p.push(axis.x + Math.cos(at) * rad, y - .08, axis.z + Math.sin(at) * rad);
    parts.uv.push(dx / unit + .5, y / (unit * parts.barkAspect));
    parts.c.push(colour[0] * c[0], colour[1] * c[1], colour[2] * c[2]); parts.sky(open); parts.root.push(index); parts.detail.push(0);
  };
  for (let r = 0; r < profile.length; r++) for (let i = 0; i <= around; i++) {
    const t = i / around * Math.PI * 2, [size, proud, cr, cg, cb, open] = profile[r], wild = ragged[i % around];
    // Pointed at the top, as a tear heals; the rot inside lumpy.
    const up = Math.sin(t), y = y0 + up * halfHeight * size * wild * (1 + .25 * Math.max(0, up) ** 3);
    const dx = Math.cos(t) * halfWidth * size * wild * (1 - .3 * Math.abs(up) ** 3), lump = r > 2 ? .8 + .4 * rnd() : 1;
    put(dx, y, proud * wild * lump, [cr * lump, cg * lump, cb * lump], open);
    if (r < profile.length - 1 && i < around) { const a0 = start + r * (around + 1) + i, b0 = a0 + around + 1; parts.idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0); }
  }
  // The floor, closed by a fan to one vertex.
  const floor = parts.p.length / 3, last = start + (profile.length - 1) * (around + 1);
  put(0, y0, .045, [.36, .3, .25], .14);
  for (let i = 0; i < around; i++) parts.idx.push(last + i, last + i + 1, floor);
  parts.seams.push(...Array.from({ length: profile.length }, (_, r) => [start + r * (around + 1), start + r * (around + 1) + around]).flat());
}

export function burl(parts: Parts, at: THREE.Vector3, normal: THREE.Vector3, radius: number, stretch: number, rnd: () => number, colour: readonly number[], unit: number) {
  const n = normal.clone().normalize(), u = v3().crossVectors(n, v3(0, 1, 0)).normalize(), w = v3().crossVectors(u, n).normalize();
  const rings = 5, around = 10, start = parts.p.length / 3, index = rootIndexOf(Math.atan2(n.z, n.x));
  const lumps = Array.from({ length: (rings + 1) * around }, () => .78 + rnd() * .44);
  for (let r = 0; r <= rings; r++) for (let i = 0; i <= around; i++) {
    const s = r / rings, a = i / around * Math.PI * 2, lump = r === rings ? 1 : lumps[r * around + i % around];
    const across = radius * Math.cos(s * Math.PI / 2) * lump, out = radius * .62 * Math.sin(s * Math.PI / 2) * lump - radius * .12;
    const x = at.x + u.x * Math.cos(a) * across + w.x * Math.sin(a) * across * stretch + n.x * out;
    const y = at.y + u.y * Math.cos(a) * across + w.y * Math.sin(a) * across * stretch + n.y * out;
    const z = at.z + u.z * Math.cos(a) * across + w.z * Math.sin(a) * across * stretch + n.z * out;
    parts.p.push(x, y, z); parts.uv.push(Math.cos(a) * across / unit, (Math.sin(a) * across * stretch + out) / (unit * parts.barkAspect) + at.y / unit);
    parts.c.push(colour[0], colour[1], colour[2]); parts.sky((colour[3] ?? 1) * (.82 + .2 * s * lump)); parts.root.push(index); parts.detail.push(0);
    if (r < rings && i < around) { const a0 = start + r * (around + 1) + i, b0 = a0 + around + 1; parts.idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
  }
  parts.seams.push(...Array.from({ length: rings + 1 }, (_, r) => [start + r * (around + 1), start + r * (around + 1) + around]).flat());
}

/**
 * A tapered tube along a curve, for limbs and roots: `at(t)` the centre, `radius(t)`, rootIndex for the ground deform,
 * nearOnly (1 = fades out with the trunk's detail band), `shade(t)` its vertex colour. The bark runs `around` times round
 * it at its base and its length coordinate advances by distance over local circumference (square texels).
 */
export function tube(out: Parts, at: (t: number) => THREE.Vector3, radius: (t: number) => number, sides: number, segments: number, rootIndex: number, nearOnly: number, shade: (t: number) => number, around = 1, v0 = 0, tint: readonly number[] = twigTint, open = 1) {
  const start = out.p.length / 3, tangent = v3(), side = v3(), up = v3(0, 1, 0), normal = v3();
  let v = v0, last = at(0), lastR = radius(0);
  for (let s = 0; s <= segments; s++) {
    const t = s / segments, centre = at(t), r = radius(t), k = shade(t);
    v += centre.distanceTo(last) * around / (Math.PI * Math.max(.004, r + lastR) * out.barkAspect); last = centre; lastR = r;
    tangent.subVectors(at(Math.min(1, t + .02)), at(Math.max(0, t - .02))).normalize();
    // Transport the last section's axis around the bend. Snapping to a new up axis
    // near the vertical twists a fork and makes a sharp pinched spot in its bark.
    if (s) side.addScaledVector(tangent, -side.dot(tangent));
    if (side.lengthSq() < 1e-6) side.crossVectors(tangent, Math.abs(tangent.y) > .95 ? v3(1, 0, 0) : up);
    side.normalize();
    normal.crossVectors(side, tangent).normalize();
    out.seams.push(out.p.length / 3, out.p.length / 3 + sides);
    for (let i = 0; i <= sides; i++) {
      const a = i / sides * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const nx = side.x * ca + normal.x * sa, ny = side.y * ca + normal.y * sa, nz = side.z * ca + normal.z * sa;
      out.p.push(centre.x + nx * r, centre.y + ny * r, centre.z + nz * r);
      out.uv.push(i / sides * around, v);
      out.c.push(k * tint[0], k * tint[1], k * tint[2]); out.sky(open); out.root.push(rootIndex); out.detail.push(nearOnly);
      if (s < segments && i < sides) { const a0 = start + s * (sides + 1) + i, b0 = a0 + sides + 1; out.idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
    }
  }
  return v;
}

/**
 * A dead branch's break, closing the tube just built (`sides` round): each fibre of the rim stands a different length past
 * the break and the splinters fold back to a hollow middle, in the paler grey-brown of weathered wood. About 3 * sides
 * triangles; without it a shed branch ended in a smooth dark spike.
 */
export function splinter(out: Parts, sides: number, along: THREE.Vector3, rnd: () => number, nearOnly: number, length = 1, tint: readonly number[] = [1.5, 1.4, 1.22]) {
  const ring = out.p.length / 3 - sides - 1, centre = v3();
  for (let i = 0; i < sides; i++) centre.add(v3(out.p[(ring + i) * 3], out.p[(ring + i) * 3 + 1], out.p[(ring + i) * 3 + 2]));
  centre.divideScalar(sides);
  const radius = Math.hypot(out.p[ring * 3] - centre.x, out.p[ring * 3 + 1] - centre.y, out.p[ring * 3 + 2] - centre.z);
  const start = out.p.length / 3, rootIndex = out.root[ring], lengths: number[] = [];
  for (let i = 0; i <= sides; i++) {
    const k = i % sides, reach = lengths[k] ??= radius * length * (rnd() < .3 ? 2.2 + rnd() * 2.4 : .2 + rnd() * 1.1), j = ring + i;
    const x = out.p[j * 3], y = out.p[j * 3 + 1], z = out.p[j * 3 + 2];
    out.p.push(x + (centre.x - x) * .42 + along.x * reach, y + (centre.y - y) * .42 + along.y * reach, z + (centre.z - z) * .42 + along.z * reach);
    out.uv.push(out.uv[j * 2], out.uv[j * 2 + 1] + reach * .4);
    out.c.push(tint[0], tint[1], tint[2]); out.root.push(rootIndex); out.detail.push(nearOnly);
  }
  for (let i = 0; i < sides; i++) { const a = ring + i, b = start + i; out.idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const middle = out.p.length / 3;
  out.p.push(centre.x - along.x * radius * .5, centre.y - along.y * radius * .5, centre.z - along.z * radius * .5);
  out.uv.push(out.uv[ring * 2] + .5, out.uv[ring * 2 + 1]); out.c.push(tint[0] * .5, tint[1] * .48, tint[2] * .46); out.root.push(rootIndex); out.detail.push(nearOnly);
  for (let i = 0; i < sides; i++) out.idx.push(middle, start + i + 1, start + i);
}

/** The stem's position across the spray, the bend's position up it and a left/right inset at each row, all in percent.
 * The insets enclose the connected spray in the source alpha map plus a margin for the mip filter. A rectangle also
 * picked up the neighbouring atlas cells in two pine sprays, and most of each birch rectangle shaded empty pixels. */
type Outline = {
  stem?: number; mid?: number;
  bent?: readonly [number, number, number, number, number, number];
  flat?: readonly [number, number, number, number];
};
/** A spray in a twig atlas, in pixels: x, y, width, height, and whether it lies sideways (stem at the left). */
export type SprayRect = readonly [number, number, number, number, boolean, Outline?];
const trimSprays = perfOn('sprayTrim');

/** One spray card: `along` from stem to tip, `across` its width; bent along its length; `rows` 1 (far) or 2 (near). */
export function card(out: Parts, base: THREE.Vector3, along: THREE.Vector3, across: THREE.Vector3, length: number, rect: SprayRect, bend: number, rows: number, light: (p: THREE.Vector3) => [number, THREE.Vector3], atlas = 2048) {
  const [x, y, w, h, sideways] = rect, aspect = sideways ? h / w : w / h, width = length * aspect;
  const u0 = x / atlas, u1 = (x + w) / atlas, vb = 1 - (y + h) / atlas, vt = 1 - y / atlas;
  const shape = trimSprays ? rect[5] : undefined, edge = rows === 2 ? shape?.bent : shape?.flat;
  const stem = (shape?.stem ?? 50) * .01;
  const lift = v3().crossVectors(across, along).normalize(), start = out.p.length / 3, p = v3();
  for (let r = 0; r <= rows; r++) {
    const t = rows === 2 && r === 1 ? (shape?.mid ?? 50) * .01 : r / rows;
    for (let side = 0; side < 2; side++) {
      const inset = edge ? edge[r * 2 + side] * .01 : 0, u = side ? 1 - inset : inset;
      p.copy(base).addScaledVector(along, length * t).addScaledVector(across, width * (u - stem)).addScaledVector(lift, bend * length * t * t);
      out.p.push(p.x, p.y, p.z);
      // Under 1 the light is what the crown shuts out of the sky; over 1 the sprays are the lighter for it.
      const [lit, n] = light(p), bright = Math.max(1, lit);
      out.n.push(n.x, n.y, n.z); out.c.push(bright, bright, bright); out.sky(lit);
      // Stem at the card's base: the bottom of an upright spray, the left of a sideways one.
      if (sideways) out.uv.push(u0 + (u1 - u0) * t, vb + (vt - vb) * u);
      else out.uv.push(u0 + (u1 - u0) * u, vb + (vt - vb) * t);
    }
    if (r < rows) { const a = start + r * 2; out.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
}
