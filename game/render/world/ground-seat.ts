/**
 * Soil that swells from the ground onto what stands in it (docs/forest.md section 3). The ground mesh has a vertex every 67 cm, so it
 * cannot rise to a root: a trunk met it in one hard line, and a boulder or a log sat on it like a prop. A seat is a small mesh of
 * that same ground, raised: from a little inside the bark (or stone) out to a metre or so, high at the foot, built up on the uphill
 * side and thin downhill, its rim dipping under the terrain. From a trunk the soil runs on along its roots (root-system.ts,
 * root-mesh.ts, tree-roots.ts).
 *
 * It has no material of its own. Each vertex carries what the terrain mesh interpolates at its spot (normal, floor, biome, the
 * trees' root ground) and it is drawn by the near ground's own program (terrain.ts, uSeat), in world space, so colour, relief and
 * light run over the rim with no border. Visual only: nothing in the simulation moves.
 */
import * as THREE from 'three';
import { TERRAIN_CHUNK, TERRAIN_SEGMENTS, TERRAIN_STEP } from '../../sim/world/world';
import { noise, smooth } from '../../sim/world/world-noise';
import { createSlice, runSlice, type Slice } from '../../core/time-slice';
import { perfOn } from '../../core/perf-flags';
import type { Around } from './root-mesh';
import { stemSkin, type StemSkin } from './stem-skin';
import { treeYaw } from './tree-pose';

/** Seats sink into the ground between these distances from the player (the vertex shader, terrain.ts), so none appears or goes. */
export const SEAT_FADE_NEAR = 31, SEAT_FADE_FAR = 38;
/** Cells are built out to here (nearest point of the cell) and dropped past SEAT_DROP: built before anything in them shows. */
const SEAT_BUILD = 46, SEAT_DROP = 58;
/** Where a ring of vertices stands: -1 inside the thing, 0 where the soil meets it, 1 the rim, under the terrain. */
export const SEAT_RINGS = [-1, 0, .12, .3, .56, 1];
/** The same for the roots and the soil over them (tree-roots.ts), which are smaller. */
export const ROOT_FADE_NEAR = 17, ROOT_FADE_FAR = 23;
/** How far the rim lies under the terrain. */
export const RIM_DIP = .035;

export type GroundSample = {
  y: number; nx: number; ny: number; nz: number; horizonY: number; treeGround: number;
  biome: [number, number, number, number]; floor: [number, number, number, number];
};
export const blankSample = (): GroundSample => ({ y: 0, nx: 0, ny: 1, nz: 0, horizonY: 0, treeGround: 0, biome: [0, 0, 0, 0], floor: [0, 0, 0, 0] });
/** The ground as the terrain mesh draws it at (x, z); false where no tile is built yet. */
export type GroundSampler = (x: number, z: number, out: GroundSample) => boolean;

/** Reads the built tiles' own vertex data, triangle for triangle (world.ts heightAt, PlaneGeometry's diagonal). */
export function tileSampler(geometryAt: (tx: number, tz: number) => THREE.BufferGeometry | undefined): GroundSampler {
  const row = TERRAIN_SEGMENTS + 1;
  let lastX = Infinity, lastZ = Infinity, last: THREE.BufferGeometry | undefined;
  let position: ArrayLike<number>, normal: ArrayLike<number>, horizon: ArrayLike<number>, tree: ArrayLike<number>, biome: ArrayLike<number>, floor: ArrayLike<number>;
  return (x, z, out) => {
    const tx = Math.floor(x / TERRAIN_CHUNK), tz = Math.floor(z / TERRAIN_CHUNK), geometry = tx === lastX && tz === lastZ && last ? last : geometryAt(tx, tz);
    if (!geometry) return false;
    if (geometry !== last) {
      const a = geometry.attributes;
      position = a.position.array; normal = a.normal.array; horizon = a.horizonY.array; tree = a.treeGround.array; biome = a.biome.array; floor = a.floorCover.array;
      last = geometry;
    }
    lastX = tx; lastZ = tz;
    const u = (x - tx * TERRAIN_CHUNK) / TERRAIN_STEP, v = (z - tz * TERRAIN_CHUNK) / TERRAIN_STEP;
    const ix = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(u))), iz = Math.max(0, Math.min(TERRAIN_SEGMENTS - 1, Math.floor(v))), fx = u - ix, fz = v - iz;
    const k = iz * row + ix, lower = fx + fz <= 1;
    const i0 = lower ? k : k + row + 1, i1 = k + 1, i2 = k + row;
    const w0 = lower ? 1 - fx - fz : fx + fz - 1, w1 = lower ? fx : 1 - fz, w2 = lower ? fz : 1 - fx;
    out.y = position[i0 * 3 + 1] * w0 + position[i1 * 3 + 1] * w1 + position[i2 * 3 + 1] * w2;
    const nx = normal[i0 * 3] * w0 + normal[i1 * 3] * w1 + normal[i2 * 3] * w2, ny = normal[i0 * 3 + 1] * w0 + normal[i1 * 3 + 1] * w1 + normal[i2 * 3 + 1] * w2;
    const nz = normal[i0 * 3 + 2] * w0 + normal[i1 * 3 + 2] * w1 + normal[i2 * 3 + 2] * w2, length = Math.hypot(nx, ny, nz) || 1;
    out.nx = nx / length; out.ny = ny / length; out.nz = nz / length;
    out.horizonY = horizon[i0] * w0 + horizon[i1] * w1 + horizon[i2] * w2;
    out.treeGround = tree[i0] * w0 + tree[i1] * w1 + tree[i2] * w2;
    for (let c = 0; c < 4; c++) {
      out.biome[c] = biome[i0 * 4 + c] * w0 + biome[i1 * 4 + c] * w1 + biome[i2 * 4 + c] * w2;
      out.floor[c] = floor[i0 * 4 + c] * w0 + floor[i1 * 4 + c] * w1 + floor[i2 * 4 + c] * w2;
    }
    return true;
  };
}

export type Column = {
  /** Where the soil meets the thing, and the way out from it. */
  x: number; z: number; dx: number; dz: number;
  /** How far behind that the first ring hides, into the thing, and how far out the rim is (m). */
  inner: number; reach: number;
  /** The soil's height where it meets the thing (m), and that of the hidden first ring behind it (m, may be below ground). */
  lift: number;
  tuck: number;
};
export type CollarShape = {
  columns: Column[];
  /** The soil's height at a spot outside, in place of each column's plain profile (what grows out of it can then ask the same). */
  height?: (x: number, z: number) => number;
  /** Ridges and lumps on top of the plain profile; u is 0 at the thing and 1 at the rim. */
  relief?: (x: number, z: number, u: number) => number;
  /** Extra moss and extra litter (each 0..1) over what lies there anyway. */
  cover: (x: number, z: number, u: number, column: Column) => [number, number];
};

export type SheetPoint = { x: number; z: number; lift: number; moss: number; litter: number; edge: number };
const scratch = blankSample();

/** Collars gathered into one mesh. */
export function createCollarMesh() {
  const position: number[] = [], normal: number[] = [], horizonY: number[] = [], treeGround: number[] = [], biome: number[] = [], floor: number[] = [],
    seatData: number[] = [], seatGround: number[] = [], index: number[] = [];
  const rings = SEAT_RINGS.length;
  return {
    get vertices() { return position.length / 3; },
    /** Adds one collar; false if any of its ground is not built yet (nothing is added then). */
    add(shape: CollarShape, sample: GroundSampler): boolean {
      const n = shape.columns.length, base = position.length / 3;
      if (n < 3) return true;
      const points = new Float64Array(n * rings * 3), grounds = new Float32Array(n * rings * 3);
      const extra: number[] = [];
      for (let i = 0; i < n; i++) {
        const column = shape.columns[i];
        for (let j = 0; j < rings; j++) {
          const u = SEAT_RINGS[j], d = u < 0 ? u * column.inner : u * column.reach;
          let x = column.x + column.dx * d, z = column.z + column.dz * d;
          // The outer rings are pushed about, so no ring reads as a circle.
          if (u > 0 && u < 1) {
            const push = Math.sin(Math.PI * u) * Math.min(.2, column.reach * .14);
            x += (noise(x * 2.3 + 11, z * 2.3 - 7) - .5) * 2 * push; z += (noise(x * 2.3 - 29, z * 2.3 + 17) - .5) * 2 * push;
          }
          if (!sample(x, z, scratch)) return false;
          const profile = u < 0 ? column.tuck : shape.height ? shape.height(x, z) : column.lift * (1 - u) ** 2.2;
          const relief = u < 0 || !shape.relief ? 0 : shape.relief(x, z, u) * (1 - smooth(u, .62, 1));
          const lift = profile + relief - RIM_DIP * smooth(u, .6, 1);
          const k = (i * rings + j) * 3;
          points[k] = x; points[k + 1] = scratch.y + lift; points[k + 2] = z;
          grounds[k] = scratch.nx; grounds[k + 1] = scratch.ny; grounds[k + 2] = scratch.nz;
          const [moss, litter] = shape.cover(x, z, u, column);
          extra.push(scratch.horizonY + lift, scratch.treeGround, ...scratch.biome, ...scratch.floor, lift, moss, litter);
        }
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < rings; j++) {
        const k = (i * rings + j) * 3, before = (((i + n - 1) % n) * rings + j) * 3, after = (((i + 1) % n) * rings + j) * 3;
        const out = (i * rings + Math.min(rings - 1, j + 1)) * 3, back = (i * rings + Math.max(0, j - 1)) * 3;
        const ax = points[after] - points[before], ay = points[after + 1] - points[before + 1], az = points[after + 2] - points[before + 2];
        const bx = points[out] - points[back], by = points[out + 1] - points[back + 1], bz = points[out + 2] - points[back + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        let length = Math.hypot(nx, ny, nz) || 1;
        // Towards the rim the light goes over to the terrain's own normal: nothing marks where one surface ends.
        const u = SEAT_RINGS[j], w = smooth(u, .3, .9);
        nx = nx / length * (1 - w) + grounds[k] * w; ny = ny / length * (1 - w) + grounds[k + 1] * w; nz = nz / length * (1 - w) + grounds[k + 2] * w;
        length = Math.hypot(nx, ny, nz) || 1;
        position.push(points[k], points[k + 1], points[k + 2]); normal.push(nx / length, ny / length, nz / length);
        seatGround.push(grounds[k], grounds[k + 1], grounds[k + 2]);
        const e = (i * rings + j) * 13;
        horizonY.push(extra[e]); treeGround.push(extra[e + 1]);
        biome.push(extra[e + 2], extra[e + 3], extra[e + 4], extra[e + 5]); floor.push(extra[e + 6], extra[e + 7], extra[e + 8], extra[e + 9]);
        seatData.push(extra[e + 10], extra[e + 11], extra[e + 12]);
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < rings - 1; j++) {
        const a = base + i * rings + j, b = a + 1, c = base + ((i + 1) % n) * rings + j, d = c + 1;
        index.push(a, c, b, c, d, b);
      }
      return true;
    },
    /**
     * Adds a sheet of raised ground, `rows` by `across` points (left to right seen along the rows). `at` gives a point's place, its
     * height over the plain ground, its extra moss and litter, and whether it lies at the sheet's edge: there it is lit by `lift`, the
     * soil as a whole, and not by the sheet, so nothing marks where the sheet ends. False if any of its ground is not built yet.
     */
    addSheet(rows: number, across: number, at: (i: number, j: number, out: SheetPoint) => void, lift: (x: number, z: number) => number, sample: GroundSampler): boolean {
      const base = position.length / 3, points = new Float64Array(rows * across * 3), all: number[] = [], out: SheetPoint = { x: 0, z: 0, lift: 0, moss: 0, litter: 0, edge: 0 };
      for (let i = 0; i < rows; i++) for (let j = 0; j < across; j++) {
        at(i, j, out);
        if (!sample(out.x, out.z, scratch)) return false;
        const k = (i * across + j) * 3;
        points[k] = out.x; points[k + 1] = scratch.y + out.lift; points[k + 2] = out.z;
        all.push(scratch.horizonY + out.lift, scratch.treeGround, ...scratch.biome, ...scratch.floor, out.lift, out.moss, out.litter, scratch.nx, scratch.ny, scratch.nz, out.edge);
      }
      for (let i = 0; i < rows; i++) for (let j = 0; j < across; j++) {
        const k = i * across + j, e = k * 17, x = points[k * 3], z = points[k * 3 + 2], gx = all[e + 13], gy = all[e + 14], gz = all[e + 15];
        let nx: number, ny: number, nz: number;
        if (all[e + 16]) {
          const d = .04;
          nx = gx / gy - (lift(x + d, z) - lift(x - d, z)) / (2 * d); ny = 1; nz = gz / gy - (lift(x, z + d) - lift(x, z - d)) / (2 * d);
        } else {
          const l = (k - (j > 0 ? 1 : 0)) * 3, r = (k + (j < across - 1 ? 1 : 0)) * 3, p = (k - (i > 0 ? across : 0)) * 3, q = (k + (i < rows - 1 ? across : 0)) * 3;
          const ax = points[r] - points[l], ay = points[r + 1] - points[l + 1], az = points[r + 2] - points[l + 2], bx = points[q] - points[p], by = points[q + 1] - points[p + 1], bz = points[q + 2] - points[p + 2];
          nx = ay * bz - az * by; ny = az * bx - ax * bz; nz = ax * by - ay * bx;
          // In a tight turn the inside of the sheet folds over: the ground's own way up is never wrong.
          if (ny <= 1e-9) { nx = gx; ny = gy; nz = gz; }
        }
        const length = Math.hypot(nx, ny, nz) || 1;
        position.push(x, points[k * 3 + 1], z); normal.push(nx / length, ny / length, nz / length); seatGround.push(gx, gy, gz);
        horizonY.push(all[e]); treeGround.push(all[e + 1]); biome.push(all[e + 2], all[e + 3], all[e + 4], all[e + 5]); floor.push(all[e + 6], all[e + 7], all[e + 8], all[e + 9]);
        seatData.push(all[e + 10], all[e + 11], all[e + 12]);
        if (i < rows - 1 && j < across - 1) { const a = base + k, c = a + across; index.push(a, a + 1, c, a + 1, c + 1, c); }
      }
      return true;
    },
    geometry() {
      const geometry = new THREE.BufferGeometry();
      const put = (name: string, data: number[], size: number) => geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
      put('position', position, 3); put('normal', normal, 3); put('horizonY', horizonY, 1); put('treeGround', treeGround, 1);
      put('biome', biome, 4); put('floorCover', floor, 4); put('seatData', seatData, 3); put('seatGround', seatGround, 3);
      geometry.setIndex(index);
      geometry.computeBoundingSphere();
      return geometry;
    },
  };
}

// ---- Trunks ------------------------------------------------------------------------------------------------------------------

/** A root arm in the model's own units: its direction, how far it runs out, how high it stands where it leaves the trunk, its half
 *  width. The tree builder exports these. */
export type RootArm = { angle: number; reach: number; height: number; width: number };
/** The foot of a trunk model: the bark's radius at model angle `theta` and model height `h`, and its root arms. */
export type TrunkFoot = { radius: (theta: number, h: number) => number; arms: RootArm[] };

const TAU = Math.PI * 2;
export const angleBetween = (a: number, b: number) => { const d = (a - b) % TAU; return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d; };

/** The heights the foot is measured at (model m), the ways out round it, and how far out wood still counts as the foot. */
const FOOT_LEVELS = [-.02, .05, .11, .17, .24, .32, .45, .7, 1, 1.4], FOOT_BINS = 64, FOOT_MOST = 2;

/** The outermost wood at each of those heights and ways out, read off the triangles themselves: a flare, buttresses and surface
 *  roots are wherever the mesh has them, on no circle and in no particular vertex order. */
export function trunkFoot(wood: THREE.BufferGeometry, arms: readonly RootArm[] = []): TrunkFoot {
  const p = wood.getAttribute('position'), index = wood.getIndex(), corners = index ? index.count : p.count;
  const out = new Float32Array(FOOT_LEVELS.length * FOOT_BINS), corner = [0, 0, 0], cut = [0, 0, 0, 0];
  for (let t = 0; t + 2 < corners; t += 3) {
    let low = Infinity, high = -Infinity;
    for (let k = 0; k < 3; k++) {
      corner[k] = index ? index.getX(t + k) : t + k;
      const y = p.getY(corner[k]);
      low = Math.min(low, y); high = Math.max(high, y);
    }
    for (let level = 0; level < FOOT_LEVELS.length; level++) {
      const h = FOOT_LEVELS[level];
      if (h < low || h >= high) continue;
      // The stretch of this triangle that lies at that height: where two of its sides cross it.
      let n = 0;
      for (let k = 0; k < 3 && n < 4; k++) {
        const a = corner[k], b = corner[(k + 1) % 3], ya = p.getY(a), yb = p.getY(b);
        if ((ya <= h) === (yb <= h)) continue;
        const s = (h - ya) / (yb - ya);
        cut[n++] = p.getX(a) + (p.getX(b) - p.getX(a)) * s; cut[n++] = p.getZ(a) + (p.getZ(b) - p.getZ(a)) * s;
      }
      if (n < 4) continue;
      const [x1, z1, x2, z2] = cut, from = Math.atan2(z1, x1), sweep = angleBetween(Math.atan2(z2, x2), from);
      const first = Math.ceil(Math.min(from, from + sweep) / TAU * FOOT_BINS), last = Math.floor(Math.max(from, from + sweep) / TAU * FOOT_BINS);
      for (let bin = first; bin <= last; bin++) {
        const a = bin / FOOT_BINS * TAU, c = Math.cos(a), s = Math.sin(a), across = c * (z2 - z1) - s * (x2 - x1);
        if (Math.abs(across) < 1e-9) continue;
        const r = (x1 * (z2 - z1) - z1 * (x2 - x1)) / across, k = level * FOOT_BINS + ((bin % FOOT_BINS) + FOOT_BINS) % FOOT_BINS;
        if (r > out[k] && r <= FOOT_MOST) out[k] = r;
      }
    }
  }
  // A way out with nothing at a height (a seam, a gap between roots) takes its neighbours', or what stands below it.
  for (let level = 0; level < FOOT_LEVELS.length; level++) for (let bin = 0; bin < FOOT_BINS; bin++) {
    const k = level * FOOT_BINS + bin;
    if (out[k]) continue;
    const near = Math.max(out[level * FOOT_BINS + (bin + 1) % FOOT_BINS], out[level * FOOT_BINS + (bin + FOOT_BINS - 1) % FOOT_BINS]);
    out[k] = near || (level ? out[k - FOOT_BINS] : 0);
  }
  const at = (level: number, theta: number) => {
    const c = (theta / TAU % 1 + 1) % 1 * FOOT_BINS, i = Math.floor(c) % FOOT_BINS, t = c - Math.floor(c);
    return out[level * FOOT_BINS + i] * (1 - t) + out[level * FOOT_BINS + (i + 1) % FOOT_BINS] * t;
  };
  return {
    arms: [...arms],
    radius(theta, h) {
      let level = 0;
      while (level < FOOT_LEVELS.length - 2 && FOOT_LEVELS[level + 1] <= h) level++;
      const t = Math.max(0, Math.min(1, (h - FOOT_LEVELS[level]) / (FOOT_LEVELS[level + 1] - FOOT_LEVELS[level])));
      return at(level, theta) * (1 - t) + at(level + 1, theta) * t;
    },
  };
}

export type TreeSeat = {
  x: number; z: number; yaw: number; seed: number;
  /** The model's scale: across (forest.ts girth) and up. */
  girth: number; height: number;
  foot: TrunkFoot;
  giant?: boolean;
};

/** World +Z is north (the sea, and the sun, are to the south): moss lies thicker on that side of whatever stands. */
const northness = (dz: number) => smooth(dz, -.25, .85);

/** How the soil line waves up and down round the trunk at (x, z), by the way out from it (radians). ground-blend.ts computes the
 *  same in its vertex shader: bark and seat have to agree where the soil stands, or a hard line shows between them. */
export function contactWave(angle: number, x: number, z: number) {
  const v = x * .137 + z * .291, s = (v - Math.floor(v)) * TAU;
  return 1 + .2 * Math.sin(3 * angle + s) + .12 * Math.sin(7 * angle - 2 * s);
}

/** The stem's own thickness at the soil: the middle one of the ways round, so a root's swelling does not fatten it (m). */
export function stemRadius({ foot, girth, height }: Pick<TreeSeat, 'foot' | 'girth' | 'height'>) {
  const round = Array.from({ length: 16 }, (_, k) => foot.radius(k / 16 * TAU, .18 / height) * girth).sort((a, b) => a - b);
  return (round[7] + round[8]) / 2;
}

/** The soil round one trunk; (gx, gz) is how the ground rises there (rise over run), uphill. */
export function treeCollar(tree: TreeSeat, gx: number, gz: number): CollarShape & { round: Around } {
  const { x: cx, z: cz, yaw, girth, height, foot } = tree, size = tree.giant ? 1.22 : 1;
  const armsWorld = foot.arms.map(a => ({ angle: a.angle - yaw, width: a.width * girth })), mean = stemRadius(tree);
  // (Kept near the stem: the soil's own pixels are dear, and seats that run on lie over one another in a close stand.)
  const rise = Math.max(.07, Math.min(.2, .04 + .17 * mean)) * size, out = Math.max(.55, Math.min(1.15, .3 + .8 * mean)) * size;
  const slope = Math.min(.7, Math.hypot(gx, gz)), ux = slope > 1e-4 ? gx / Math.hypot(gx, gz) : 0, uz = slope > 1e-4 ? gz / Math.hypot(gx, gz) : 0;
  const s = (tree.seed % 997) * .193;
  const count = Math.max(16, Math.min(32, Math.round(TAU * (mean + .4) / .3)));
  const angles: number[] = [];
  for (const a of armsWorld) { const side = Math.min(.45, a.width * 1.15 / (mean + .2)); angles.push(a.angle, a.angle - side, a.angle + side); }
  for (let i = 0; i < count; i++) {
    const a = s + i / count * TAU;
    if (!angles.some(b => Math.abs(angleBetween(a, b)) < .11)) angles.push(a);
  }
  const sorted = angles.map(a => (a % TAU + TAU) % TAU).sort((a, b) => a - b).filter((a, i, all) => i === 0 || a - all[i - 1] > .045);
  const columns = sorted.map(a => {
    const dx = Math.cos(a), dz = Math.sin(a), facing = dx * ux + dz * uz;
    // Uphill the slope's creep banks against the stem; downhill it falls away and bares the roots.
    const side = facing > 0 ? 1 + 1.3 * slope * facing : Math.max(.22, 1 + 1.35 * slope * facing);
    // (Capped, here and in the blend: on a steep flank the creep stood two thirds of a metre up the bark.)
    const lift = Math.min(.32, rise * side) * contactWave(a, cx, cz);
    let reach = out * (1 + .35 * slope * facing) * (.66 + .68 * noise(dx * 2.4 - s, dz * 2.4 + s));
    // The soil meets the wood where the mesh is at its height, out on a flare or a root as much as on the stem; its hidden first
    // ring reaches back inside the stem proper.
    const bark = foot.radius(a + yaw, lift / height) * girth, at = Math.max(.02, bark - .012), stem = foot.radius(a + yaw, .7 / height) * girth;
    reach = Math.min(reach, 1.9 * size - at);
    return { x: cx + dx * at, z: cz + dz * at, dx, dz, inner: Math.max(.01, at - .58 * Math.min(stem, bark)), reach: Math.max(.35, reach), lift, tuck: lift * 1.28 };
  });
  /** The soil line and its reach, on any way out: between the two columns beside it. */
  const n = columns.length, ways = columns.map(c => (Math.atan2(c.dz, c.dx) % TAU + TAU) % TAU), at = columns.map(c => Math.hypot(c.x - cx, c.z - cz)), edge = { at: 0, reach: 1, lift: 0, u: 0 };
  const edgeAt = (x: number, z: number) => {
    const a = (Math.atan2(z - cz, x - cx) % TAU + TAU) % TAU;
    let k = 0;
    while (k < n && ways[k] <= a) k++;
    const p = (k + n - 1) % n, q = k % n, from = ways[p], span = ((ways[q] - from) % TAU + TAU) % TAU || TAU, t = ((a - from) % TAU + TAU) % TAU / span;
    edge.at = at[p] + (at[q] - at[p]) * t; edge.reach = columns[p].reach + (columns[q].reach - columns[p].reach) * t; edge.lift = columns[p].lift + (columns[q].lift - columns[p].lift) * t;
    edge.u = (Math.hypot(x - cx, z - cz) - edge.at) / edge.reach;
    return edge;
  };
  const lift = (x: number, z: number) => {
    const { u, lift: high } = edgeAt(x, z);
    if (u >= 1) return 0;
    if (u <= 0) return high;
    const rough = Math.min(1, u * 6) * (1 - smooth(u, .62, 1));
    return high * (1 - u) ** 2.2 + ((noise(x * 5.3 + 3, z * 5.3) - .5) * .065 + (noise(x * 14, z * 14 + 9) - .5) * .028) * rough;
  };
  const cover = (x: number, z: number, u: number): [number, number] => {
    const r = Math.hypot(x - cx, z - cz) || 1, damp = northness((z - cz) / r);
    // At the contact on the damp side the moss runs right onto the bark (as the trunk's own moss does above it); what falls from
    // the crown lies banked against the dry side.
    if (u < 0) return [damp, 1 - .85 * damp];
    if (u >= 1) return [0, 0];
    const near = 1 - smooth(u, .02, .62), patch = noise(x * 3.3 - 5, z * 3.3 + 1);
    const banked = (1 - smooth(u, .03, .2)) * (1 - .85 * damp), moss = damp * Math.max(1 - smooth(u, .08, .45), near * smooth(patch, .22, .72));
    return [moss, Math.max(banked, (1 - smooth(u, 0, .5)) * (.45 + .55 * noise(x * 4.7, z * 4.7)))];
  };
  return { columns, height: lift, cover, round: { lift, cover: (x, z) => cover(x, z, Math.max(0, edgeAt(x, z).u)) } };
}

// ---- Boulders, logs, stumps -----------------------------------------------------------------------------------------------

type Point = { x: number; z: number };
/** The convex hull of the points, in the order of rising angle atan2(z, x) round it. */
export function hullOf(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
  if (sorted.length < 3) return sorted;
  const turn = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

const vertex = new THREE.Vector3();
/** The outline a placed mesh makes where it meets the ground, or an empty list if it does not reach it (or no ground yet). */
export function footprint(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, sample: GroundSampler): Point[] {
  const p = geometry.getAttribute('position'), stride = Math.max(1, Math.floor(p.count / 1400)), points: Point[] = [];
  for (let i = 0; i < p.count; i += stride) {
    vertex.fromBufferAttribute(p, i).applyMatrix4(matrix);
    if (!sample(vertex.x, vertex.z, scratch)) return [];
    const above = vertex.y - scratch.y;
    if (above < .13 && above > -.5) points.push({ x: vertex.x, z: vertex.z });
  }
  return hullOf(points);
}

export type OutlineSeat = { lift: number; reach: number; inner: number; seed: number };
/** The collar round an outline (a boulder's, a log's, a stump's): the same soil, lower, with moss on the north side. */
export function outlineCollar(hull: readonly Point[], seat: OutlineSeat): CollarShape {
  const lengths = hull.map((p, i) => Math.hypot(hull[(i + 1) % hull.length].x - p.x, hull[(i + 1) % hull.length].z - p.z));
  const around = lengths.reduce((a, b) => a + b, 0);
  if (hull.length < 3 || around < .2) return { columns: [], cover: () => [0, 0] };
  const count = Math.max(12, Math.min(48, Math.round(around / .16)));
  const spots: Point[] = [];
  for (let i = 0, edge = 0, start = 0; i < count; i++) {
    const at = (i + .5) / count * around;
    while (edge < hull.length - 1 && start + lengths[edge] < at) start += lengths[edge++];
    const t = lengths[edge] > 1e-6 ? (at - start) / lengths[edge] : 0, a = hull[edge], b = hull[(edge + 1) % hull.length];
    spots.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  const s = seat.seed % 71 * .77;
  const columns = spots.map((spot, i) => {
    // The way out: across the line through the neighbours two along, so corners turn gently.
    const a = spots[(i + count - 2) % count], b = spots[(i + 2) % count];
    let dx = b.z - a.z, dz = a.x - b.x;
    const length = Math.hypot(dx, dz) || 1; dx /= length; dz /= length;
    // The soil runs on inward, a little lower: an outline is a hull, wider in places than the thing itself (between a stump's roots),
    // and there it fills the crotch. Lifts are a few centimetres, so nothing stands over a log as a shelf.
    const lift = seat.lift * (.45 + 1.1 * noise(spot.x * 2.9 - s, spot.z * 2.9 + s)) * (1 + .3 * dz);
    return {
      x: spot.x, z: spot.z, dx, dz, inner: seat.inner, reach: seat.reach * (.55 + .9 * noise(spot.x * 2.1 + s, spot.z * 2.1 - s)), lift,
      tuck: lift * .6,
    };
  });
  return {
    columns,
    relief: (x, z, u) => ((noise(x * 7.1, z * 7.1 + 3) - .5) * .05 + (noise(x * 17 + 2, z * 17) - .5) * .022) * Math.min(1, u * 6),
    cover: (x, z, u, column) => {
      if (u < 0) return [northness(column.dz), .25];
      const near = 1 - smooth(u, .02, .65), patch = noise(x * 3.7 + 2, z * 3.7 - 3);
      return [near * (.3 + .7 * northness(column.dz)) * smooth(patch, .25, .68), (1 - smooth(u, 0, .5)) * noise(x * 4.1, z * 4.1) * .35];
    },
  };
}

// ---- Which seats, and building them a slice at a time ----------------------------------------------------------------------

type Scatter = { x: number; z: number; size: number; variant: number };
type SeatCell = { trees: readonly { x: number; y: number; z: number; yaw: number; seed: number; kind: number; height: number; width: number; old?: boolean }[]; rubble: readonly Scatter[]; deadfall: readonly Scatter[]; stumps: readonly Scatter[] };
type Placed = { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 };
/** What the forest knows and the seats need: each tree's model and scale, and where it put each boulder, log and stump. */
export type SeatSource = {
  /** Rises whenever something new has been placed, or placed with another mesh. */
  readonly version: number;
  tree(tree: SeatCell['trees'][number]): { foot: TrunkFoot; skin: StemSkin; girth: number; height: number };
  /** The wood a species' roots are drawn with, and its tint over the scan. */
  roots(tree: SeatCell['trees'][number]): { species: number; material: THREE.Material; tint: readonly [number, number, number] };
  scatter(item: Scatter): Placed | undefined;
  note(item: object, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void;
};
export function createSeatSource(models: readonly { trunk: THREE.BufferGeometry; rootArms?: readonly RootArm[] }[],
  modelOf: (tree: SeatCell['trees'][number]) => number, girth: (tree: SeatCell['trees'][number]) => number, roots: SeatSource['roots']): SeatSource {
  const feet: TrunkFoot[] = [], skins: StemSkin[] = [], placed = new WeakMap<object, Placed>();
  let version = 0;
  return {
    get version() { return version; },
    tree(tree) {
      const m = modelOf(tree);
      return { foot: feet[m] ??= trunkFoot(models[m].trunk, models[m].rootArms), skin: skins[m] ??= stemSkin(models[m].trunk), girth: girth(tree), height: tree.height };
    },
    roots,
    scatter: item => placed.get(item),
    note(item, geometry, matrix) {
      if (placed.get(item)?.geometry === geometry) return;
      placed.set(item, { geometry, matrix: matrix.clone() });
      version++;
    },
  };
}

export type GroundSeatOptions = {
  scene: THREE.Scene;
  cell: (cx: number, cz: number) => SeatCell;
  /** The built terrain tile's mesh data and the ground material its seats are drawn with. */
  tile: (tx: number, tz: number) => { geometry: THREE.BufferGeometry; material: THREE.Material } | undefined;
  source: () => SeatSource | undefined;
};
type Cell = { x: number; z: number; mesh?: THREE.Mesh; version: number; used: (THREE.BufferGeometry | undefined)[] };

export function createGroundSeats({ scene, cell, tile, source }: GroundSeatOptions) {
  const group = new THREE.Group(); group.name = 'Ground seats'; group.matrixAutoUpdate = false; scene.add(group);
  const cells = new Map<string, Cell>();
  const sample = tileSampler((tx, tz) => tile(tx, tz)?.geometry);
  const calm = createSlice(1.1), urgent = createSlice(6);
  let job: Generator<void, void, void> | undefined, jobSlice = calm, pending = 0, vertices = 0, built = 0;
  const gapTo = (x: number, z: number, px: number, pz: number) => Math.hypot(Math.max(0, x * TERRAIN_CHUNK - px, px - (x + 1) * TERRAIN_CHUNK), Math.max(0, z * TERRAIN_CHUNK - pz, pz - (z + 1) * TERRAIN_CHUNK));
  const drop = (key: string) => {
    const c = cells.get(key);
    if (c?.mesh) { group.remove(c.mesh); vertices -= c.mesh.geometry.attributes.position.count; c.mesh.geometry.dispose(); }
    cells.delete(key);
  };
  function* build(x: number, z: number, src: SeatSource, slice: Slice): Generator<void, void, void> {
    const version = src.version, data = cell(x, z), mesh = createCollarMesh(), used: (THREE.BufferGeometry | undefined)[] = [];
    let ready = true;
    for (const tree of data.trees) {
      if (!sample(tree.x, tree.z, scratch)) { ready = false; break; }
      const gx = -scratch.nx / scratch.ny, gz = -scratch.nz / scratch.ny, model = src.tree(tree);
      ready = mesh.add(treeCollar({ x: tree.x, z: tree.z, yaw: treeYaw(tree), seed: tree.seed, girth: model.girth, height: model.height, foot: model.foot, giant: tree.old }, gx, gz), sample) && ready;
      if (!ready) break;
      if (slice.over()) yield;
    }
    const scatter = [...data.rubble, ...data.deadfall, ...data.stumps];
    for (let i = 0; ready && i < scatter.length; i++) {
      const item = scatter[i], placed = src.scatter(item);
      used.push(placed?.geometry);
      if (!placed) continue;
      const rock = i < data.rubble.length, log = !rock && i < data.rubble.length + data.deadfall.length;
      const hull = footprint(placed.geometry, placed.matrix, sample);
      if (hull.length >= 3) mesh.add(outlineCollar(hull, rock
        ? { lift: Math.min(.09, .025 + item.size * .06), reach: Math.min(.6, .18 + item.size * .34), inner: Math.min(.24, item.size * .3), seed: i * 31 + 7 }
        : { lift: log ? .045 : .06, reach: log ? .3 : .36, inner: log ? .12 : .26, seed: i * 17 + 3 }), sample);
      if (slice.over()) yield;
    }
    // A tile round the edge not built yet: try the cell again later rather than leave half of it unseated.
    if (!ready) return;
    const key = `${x},${z}`, here = tile(x, z);
    if (!here) return;
    drop(key);
    const entry: Cell = { x, z, version, used };
    if (mesh.vertices) {
      const object = new THREE.Mesh(mesh.geometry(), here.material);
      object.name = 'Ground seats of a cell'; object.receiveShadow = true; object.matrixAutoUpdate = false;
      // After the trees, before the terrain under it (terrain.ts orders its tiles from .5): the ground below is depth-rejected.
      object.renderOrder = .45;
      group.add(object); entry.mesh = object; vertices += mesh.vertices; built++;
    }
    cells.set(key, entry);
  }
  return {
    /** Cells still to build round the player (dev: the settled test waits for them). */
    get pending() { return pending; },
    get stats() { return { cells: cells.size, vertices, built, pending }; },
    update(player: { x: number; z: number }) {
      const on = perfOn('groundSeats');
      group.visible = on;
      const src = source();
      if (!on || !src) { pending = 0; return; }
      for (const [key, c] of cells) {
        const here = tile(c.x, c.z);
        if (!here || gapTo(c.x, c.z, player.x, player.z) > SEAT_DROP) drop(key);
        else if (c.mesh) c.mesh.material = here.material;
      }
      let next: [number, number] | undefined, best = Infinity;
      pending = job ? 1 : 0;
      const x0 = Math.floor((player.x - SEAT_BUILD) / TERRAIN_CHUNK), x1 = Math.floor((player.x + SEAT_BUILD) / TERRAIN_CHUNK);
      const z0 = Math.floor((player.z - SEAT_BUILD) / TERRAIN_CHUNK), z1 = Math.floor((player.z + SEAT_BUILD) / TERRAIN_CHUNK);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const gap = gapTo(x, z, player.x, player.z);
        if (gap > SEAT_BUILD || !tile(x, z)) continue;
        const c = cells.get(`${x},${z}`);
        // Stale: something in the cell has been placed, or placed anew (the scans arriving), since it was built.
        if (c && c.version !== src.version) {
          const data = cell(x, z), scatter = [...data.rubble, ...data.deadfall, ...data.stumps];
          if (scatter.every((item, i) => src.scatter(item)?.geometry === c.used[i])) c.version = src.version;
        }
        if (c && c.version === src.version) continue;
        pending++;
        // A missing cell comes before a stale one.
        const rank = gap + (c ? 100 : 0);
        if (rank < best) { best = rank; next = [x, z]; }
      }
      if (!job && next) { jobSlice = best < 24 ? urgent : calm; job = build(next[0], next[1], src, jobSlice); }
      if (job && runSlice(job, jobSlice)) job = undefined;
    },
    dispose() {
      job = undefined;
      for (const key of [...cells.keys()]) drop(key);
      scene.remove(group);
    },
  };
}
