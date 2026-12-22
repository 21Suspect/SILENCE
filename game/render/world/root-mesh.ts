/**
 * What there is to see of a tree's roots (root-system.ts): the wood where a root's back breaks the surface, and the soil it lifts.
 *
 * The soil is a strip of the ground along each root, drawn by the ground's own program like the collar round the trunk (ground-seat.ts):
 * its rows follow the root, so the bank meets the wood along the root's own line however it turns, and its edges dip under what lies
 * beside them. The wood is an open half pipe, only where the back comes within a finger's width of the surface, so a piece slides out of
 * the soil and back into it and has no end to see. Every vertex of it carries how far it stands over the soil: the ground's cover climbs
 * onto it by that (ground-blend.ts), so the two never meet in a line.
 */
import * as THREE from 'three';
import { noise, smooth } from '../../sim/world/world-noise';
import type { Root, RootNode, RootSystem } from './root-system';
import { askStem, blankOnStem, type StandingStem } from './stem-skin';
import { bankWidth } from './root-system';
import { RIM_DIP, ROOT_FADE_FAR, ROOT_FADE_NEAR, type createCollarMesh, type GroundSample, type GroundSampler } from './ground-seat';

/** The soil round the tree without its roots: how far it is lifted at a spot, and the extra moss and litter there. */
export type Around = { lift(x: number, z: number): number; cover(x: number, z: number): readonly [number, number] };
/** A root's bark is finer than the stem's by this; and how far along a root the stem is still asked about (m). */
const FINER = .8, JOINT = 1.1;
/** Points round the half pipe, from a little under the widest point on one side to the same on the other. */
const UNDER = .42;

// (Written out: ground-seat.ts imports this module and is not run yet when it is.)
const scratch: GroundSample = { y: 0, nx: 0, ny: 1, nz: 0, horizonY: 0, treeGround: 0, biome: [0, 0, 0, 0], floor: [0, 0, 0, 0] };

const underStem: GroundSample = { ...scratch, biome: [0, 0, 0, 0], floor: [0, 0, 0, 0] };

/** Root wood gathered into one mesh. */
export function createRootWood() {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], colour: number[] = [], above: number[] = [], hidden: number[] = [], index: number[] = [], tree: number[] = [], local: number[] = [], stem: number[] = [], rings: [number, number][] = [];
  return {
    get vertices() { return above.length; },
    position, normal, uv, colour, above, hidden, index,
    /** For the bark (bark-shading.ts): the tree's place, the point in its frame, and the stem's own uv there with how much it is stem. */
    tree, local, stem,
    /** Where each ring of points starts, and how many steps it goes round. */
    rings,
    geometry() {
      const g = new THREE.BufferGeometry(), put = (name: string, data: number[], size: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
      put('position', position, 3); put('normal', normal, 3); put('uv', uv, 2); put('color', colour, 3); put('soilAbove', above, 1); put('skyHidden', hidden, 1);
      put('barkTree', tree, 2); put('barkLocal', local, 3); put('stemJoin', stem, 3);
      g.setIndex(index); g.computeBoundingSphere();
      return g;
    },
  };
}
export type RootWood = ReturnType<typeof createRootWood>;

/** Adds what is to be seen of `system` to the soil mesh and the wood. `tint` is the species' root bark over the scan. False if any of the
 *  ground under it is not built yet. */
export function addRoots(system: RootSystem, round: Around, sample: GroundSampler, soil: ReturnType<typeof createCollarMesh>, wood: RootWood, tint: readonly [number, number, number], stem?: StandingStem): boolean {
  const ask = stem && askStem(stem, sample, underStem), spot = blankOnStem();
  const lifted = (x: number, z: number) => Math.cbrt(system.lift(x, z) ** 3 + round.lift(x, z) ** 3);
  for (const root of system.roots) {
    const { nodes } = root, n = nodes.length;
    const show = nodes.map(node => node.top - lifted(node.x, node.z));
    // ---- The soil, wherever it is lifted.
    for (let from = 0; from < n; from++) {
      if (nodes[from].bank < .012) continue;
      let to = from;
      while (to + 1 < n && nodes[to + 1].bank >= .012) to++;
      const a = Math.max(0, from - 1), b = Math.min(n - 1, to + 1);
      if (b > a && !addSoil(nodes, a, b)) return false;
      from = to;
    }
    // ---- The wood, wherever its back is out or nearly.
    for (let from = 0; from < n; from++) {
      if (show[from] < -.004) continue;
      let to = from;
      while (to + 1 < n && show[to + 1] >= -.004) to++;
      const a = Math.max(0, from - 1), b = Math.min(n - 1, to + 1);
      if (b > a && !addWood(nodes, a, b, root)) return false;
      from = to;
    }
  }
  return true;

  function addSoil(nodes: readonly RootNode[], a: number, b: number): boolean {
    // A row a hand's length: the bank is smooth, the wood in it takes every node.
    const pick = [a];
    for (let i = a + 1; i <= b; i++) if (i === b || nodes[i].s - nodes[pick.at(-1)!].s >= .15) pick.push(i);
    const rows = pick.length, across = 7;
    return soil.addSheet(rows, across, (i, j, out) => {
      const node = nodes[pick[i]], wide = bankWidth(node.r, Math.max(node.bank, .012)), side = j < 3 ? -1 : 1, step = Math.abs(j - 3);
      // Its middle, the root's flank, half way down the bank, the rim.
      const d = side * [0, Math.max(node.r * .97, wide * .3), wide * .62, wide * 1.06][step];
      out.x = node.x - node.dz * d; out.z = node.z + node.dx * d;
      const lift = lifted(out.x, out.z), rim = step === 3 || i === 0 || i === rows - 1;
      // Under what lies beside it at its edges, and where the bank is next to nothing.
      out.lift = lift - (rim ? RIM_DIP * .6 : .012 * (1 - smooth(node.bank, .004, .02)));
      // Crumbs and lumps, more in the bank than on its crest; none where the wood is, or it would show through in specks.
      if (!rim && step > 0) out.lift += ((noise(out.x * 9.1, out.z * 9.1 + 5) - .5) * .02 + (noise(out.x * 21, out.z * 21) - .5) * .009) * smooth(node.bank, .01, .05) * (step === 1 ? .35 : 1);
      const [moss, litter] = round.cover(out.x, out.z), damp = smooth(node.dx * side, -.3, .8), fray = rim ? 0 : 1;
      // Moss holds on the damp flank of the ridge; what falls gathers along its foot.
      const patch = noise(out.x * 3.1 + 7, out.z * 3.1);
      out.moss = Math.max(moss, fray * damp * smooth(patch, .35, .75) * .8);
      out.litter = Math.max(litter, fray * (1 - damp * .7) * (step >= 2 ? .75 : .35) * smooth(noise(out.x * 4.3, out.z * 4.3 + 11), .25, .7));
      out.edge = rim ? 1 : 0;
    }, lifted, sample);
  }

  function addWood(nodes: readonly RootNode[], a: number, b: number, root: Root): boolean {
    const joined = nodes[a].near > .02, SIDES = joined ? 12 : nodes[a].r > .045 || nodes[b].r > .045 ? 8 : 5, row = SIDES + 1, rows = b - a + 1;
    const start = wood.above.length, points = new Float64Array(rows * row * 3), inside = new Uint8Array(rows * row), lane = root.seed % 811, heading = Math.atan2(nodes[0].dz, nodes[0].dx);
    for (let i = 0; i < rows; i++) {
      const node = nodes[a + i], { near } = node;
      if (!sample(node.x, node.z, scratch)) return false;
      wood.rings.push([wood.above.length, SIDES]);
      const { nx, ny, nz } = scratch, plain = scratch.y, axis = plain + node.top - node.h;
      for (let j = 0; j < row; j++) {
        const angle = -UNDER + (Math.PI + 2 * UNDER) * j / SIDES;
        // Knotted along, and never quite round.
        const knot = 1 + (noise(node.s * 5.2 + lane, j / SIDES * 7.2) - .5) * .34 + (noise(node.s * 14 + lane, j / SIDES * 13.6 + 40) - .5) * .2;
        // At the stem its flanks run out into the bark on both sides, or it stood on the stem like a driven wedge.
        const d = Math.cos(angle) * node.r * (1 + 1.25 * near * (1 - Math.sin(angle))) * knot, up = Math.sin(angle) * node.h * (Math.sin(angle) > .8 ? 1 : knot);
        let x = node.x - node.dz * d, z = node.z + node.dx * d, join = 0;
        const y = axis + up, k = (i * row + j) * 3;
        if (ask && node.s < JOINT) {
          // Laid onto the stem: what would lie inside it goes to just under its bark, and what comes out does so in a hollow curve, so the
          // one surface runs into the other.
          ask(x, y, z, heading, spot);
          const bark = spot.bark - .012, soft = .05 + node.r * .4, t = Math.max(0, soft - Math.abs(spot.from - bark)) / soft, out = Math.max(spot.from, bark) + t * t * soft * .25, grow = out / Math.max(spot.from, 1e-3);
          inside[i * row + j] = spot.from < bark - soft ? 1 : 0;
          x = stem!.x + (x - stem!.x) * grow; z = stem!.z + (z - stem!.z) * grow;
          join = 1 - smooth(out - spot.bark, .015, .05 + node.r * 1.3);
        }
        points[k] = x; points[k + 1] = y; points[k + 2] = z;
        const over = y - (plain - ((x - node.x) * nx + (z - node.z) * nz) / ny + lifted(x, z));
        wood.above.push(over);
        // Sky the banks and the root itself shut out (never into its colour: docs/lighting.md); at the stem, the stem's.
        const shut = .45 * (1 - smooth(over, -.01, Math.min(.07, node.r * .9 + .01)));
        wood.hidden.push(shut + (spot.look[3] - shut) * join);
        for (let c = 0; c < 3; c++) wood.colour.push(tint[c] + (spot.look[c] - tint[c]) * join);
        if (stem) { wood.tree.push(stem.x, stem.z); wood.local.push(spot.local[0], spot.local[1], spot.local[2]); wood.stem.push(spot.u, spot.v, join); }
        else { wood.tree.push(node.x, node.z); wood.local.push(x, over, z); wood.stem.push(0, 0, 0); }
        if (stem && !(node.s < JOINT)) {
          // Further out only the place in the tree's frame is asked for, for the slow tones and the moss.
          const dx = x - stem.x, dz = z - stem.z, c = Math.cos(stem.yaw), s = Math.sin(stem.yaw), l = wood.local.length;
          wood.local[l - 3] = dx * c - dz * s; wood.local[l - 2] = Math.max(0, over); wood.local[l - 1] = dx * s + dz * c;
        }
      }
    }
    // The bark is laid on by real size, from the root's back outward and along it (v falls outward: up the root is up the stem), so it is
    // neither drawn out where the root climbs nor squeezed where it thins.
    const [wide, long] = stem ? [stem.skin.tile[0] * stem.girth * FINER, stem.skin.tile[1] * stem.height * FINER] : [1, 1], arc = new Float64Array(row), back = SIDES >> 1;
    const apart = (p: number, q: number) => Math.hypot(points[p] - points[q], points[p + 1] - points[q + 1], points[p + 2] - points[q + 2]);
    let along = root.v + nodes[a].s;
    for (let i = 0; i < rows; i++) {
      if (i) { let sum = 0; for (let j = 0; j < row; j++) sum += apart((i * row + j) * 3, ((i - 1) * row + j) * 3); along += sum / row; }
      arc[back] = 0;
      for (let j = back - 1; j >= 0; j--) arc[j] = arc[j + 1] + apart((i * row + j) * 3, (i * row + j + 1) * 3);
      for (let j = back + 1; j < row; j++) arc[j] = arc[j - 1] - apart((i * row + j) * 3, (i * row + j - 1) * 3);
      for (let j = 0; j < row; j++) wood.uv.push(root.u + arc[j] / wide, -along / long);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < row; j++) {
      const k = (i * row + j) * 3, along0 = (Math.max(0, i - 1) * row + j) * 3, along1 = (Math.min(rows - 1, i + 1) * row + j) * 3, round0 = (i * row + Math.max(0, j - 1)) * 3, round1 = (i * row + Math.min(SIDES, j + 1)) * 3;
      const ax = points[along1] - points[along0], ay = points[along1 + 1] - points[along0 + 1], az = points[along1 + 2] - points[along0 + 2];
      const bx = points[round1] - points[round0], by = points[round1 + 1] - points[round0 + 1], bz = points[round1 + 2] - points[round0 + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
      wood.position.push(points[k], points[k + 1], points[k + 2]); wood.normal.push(x / l, y / l, z / l);
      const m = i * row + j;
      // (What lies under the stem's bark altogether is not drawn.)
      if (i < rows - 1 && j < SIDES && !(inside[m] && inside[m + 1] && inside[m + row] && inside[m + row + 1])) { const p = start + m, q = p + row; wood.index.push(p, q, p + 1, p + 1, q, q + 1); }
    }
    return true;
  }
}

/** A root's wood: the species' bark, sunk into the ground with its soil far off (terrain.ts, the seats). `ground-blend.ts` lays the
 *  floor's cover on it by `soilAbove`, and `bark-shading.ts` its bark (varyBark with `root`), the same as the stem's. */
export function rootMaterial(bark: THREE.MeshStandardMaterial, name: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughnessMap: bark.roughnessMap, roughness: bark.roughness, normalScale: bark.normalScale.clone(), vertexColors: true });
  material.name = `Roots: ${name}`;
  material.onBeforeCompile = shader => {
    // (`soilAbove` and `stemJoin` are declared by the ground's cover, ground-blend.ts; without it, here.)
    shader.vertexShader = `#ifndef BLEND_ROOTS\nattribute float soilAbove;attribute vec3 stemJoin;\n#endif\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y-=(soilAbove+.12)*smoothstep(${ROOT_FADE_NEAR}.,${ROOT_FADE_FAR}.,distance(position.xz,cameraPosition.xz));`);
    // Rough bark in the litter is no mirror at a low angle (terrain.ts LOOSE_SHEEN): it went grey. At the stem it is the stem's.
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
      {float sheen=mix(.35,1.,smoothstep(.2,.9,vStem.z));material.specularColor*=sheen;material.specularF90*=sheen;}`);
  };
  return material;
}
