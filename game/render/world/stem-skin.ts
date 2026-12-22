/**
 * The bark a trunk wears at any spot of its foot, for the roots that leave it there (root-mesh.ts). A root is a mesh of its own, and
 * two meshes that only cross show it: a line where the picture of the bark jumps. So near the stem a root's points are laid onto the
 * stem's own surface, and carry what the stem has at that very spot: its texture coordinates, its colour, the sky it sees.
 */
import type * as THREE from 'three';
import { smooth } from '../../sim/world/world-noise';
import { TRUNK_RINGS, TRUNK_SEGMENTS } from './tree-parts';
import type { GroundSample, GroundSampler, TrunkFoot } from './ground-seat';

const TAU = Math.PI * 2, ROW = TRUNK_SEGMENTS + 1;
/** Read off a trunk model: its first vertices are the stem's rings (tree-parts.ts ringTrunk). */
export type StemSkin = {
  /** Turns of the texture round the stem, and its v at a model height. */
  around: number; v(h: number): number;
  /** The model units one turn of the texture covers at breast height, round the stem and up it. */
  tile: readonly [number, number];
  /** The vertex colour (r, g, b) and the sky shut out there, into `out`. */
  look(theta: number, h: number, out: number[]): void;
};
export function stemSkin(wood: THREE.BufferGeometry): StemSkin {
  const p = wood.getAttribute('position'), uv = wood.getAttribute('uv'), colour = wood.getAttribute('color'), hidden = wood.getAttribute('skyHidden');
  const rings = TRUNK_RINGS.length, ys = Array.from({ length: rings }, (_, r) => p.getY(r * ROW)), vs = ys.map((_, r) => uv.getY(r * ROW)), around = uv.getX(TRUNK_SEGMENTS);
  const at = (h: number) => { let r = 0; while (r < rings - 2 && ys[r + 1] <= h) r++; return r; };
  // Between the rings at .9 and 1.5, clear of the flare.
  let girth = 0;
  for (let i = 0; i < TRUNK_SEGMENTS; i++) girth += Math.hypot(p.getX(4 * ROW + i + 1) - p.getX(4 * ROW + i), p.getZ(4 * ROW + i + 1) - p.getZ(4 * ROW + i));
  return {
    around, tile: [girth / around, (ys[5] - ys[4]) / (vs[5] - vs[4])],
    v(h) { const r = at(h); return vs[r] + (vs[r + 1] - vs[r]) * (h - ys[r]) / (ys[r + 1] - ys[r]); },
    look(theta, h, out) {
      const r = at(h), t = Math.max(0, Math.min(1, (h - ys[r]) / (ys[r + 1] - ys[r]))), c = ((theta / TAU) % 1 + 1) % 1 * TRUNK_SEGMENTS, i = Math.min(TRUNK_SEGMENTS - 1, Math.floor(c)), f = c - i;
      const mix = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, k: number) => {
        const read = (ring: number) => a.getComponent(ring * ROW + i, k) * (1 - f) + a.getComponent(ring * ROW + i + 1, k) * f;
        return read(r) * (1 - t) + read(r + 1) * t;
      };
      out[0] = mix(colour, 0); out[1] = mix(colour, 1); out[2] = mix(colour, 2); out[3] = hidden ? mix(hidden, 0) : 0;
    },
  };
}

/** A tree as it stands. */
export type StandingStem = { x: number; y: number; z: number; yaw: number; girth: number; height: number; foot: TrunkFoot; skin: StemSkin };
/** What the stem is at a spot. */
export type OnStem = {
  /** How far from its middle the bark stands at that way out and height, and how far the spot is (m). */
  bark: number; from: number;
  u: number; v: number;
  /** The spot in the model's own frame, in metres (bark-shading.ts vBarkAt). */
  local: [number, number, number];
  look: number[];
};
export const blankOnStem = (): OnStem => ({ bark: 0, from: 0, u: 0, v: 0, local: [0, 0, 0], look: [0, 0, 0, 0] });

/** Asks for spots (world) round `stem`; `heading` is the way the root runs, so u stays whole across the texture's seam. */
export function askStem(stem: StandingStem, ground: GroundSampler, scratch: GroundSample) {
  const { foot, skin, girth, height } = stem;
  return (x: number, y: number, z: number, heading: number, out: OnStem) => {
    const dx = x - stem.x, dz = z - stem.z, from = Math.hypot(dx, dz), way = Math.atan2(dz, dx), turn = way - heading, theta = heading + Math.atan2(Math.sin(turn), Math.cos(turn)) + stem.yaw;
    // The foot of a stem is let down onto the slope (forest.ts ROOT_SHADER_DEFORM): undone here, to know which bark hangs at this height.
    const reach = foot.radius(theta, 0) * girth, sunk = ground(stem.x + Math.cos(way) * reach, stem.z + Math.sin(way) * reach, scratch) ? (scratch.y - stem.y) / height : 0;
    const up = (y - stem.y) / height;
    let h = up - sunk;
    for (let i = 0; i < 4; i++) h = up - sunk * (1 - smooth(Math.max(0, h), 0, 2));
    out.from = from; out.bark = foot.radius(theta, h) * girth;
    out.u = theta / TAU * skin.around; out.v = skin.v(h);
    out.local[0] = Math.cos(theta) * from; out.local[1] = h * height; out.local[2] = Math.sin(theta) * from;
    skin.look(theta, h, out.look);
  };
}
