import * as THREE from 'three';
import { leafCoverTest } from './foliage-shading';
import { Parts, random, tube, v3 } from './tree-parts';

/**
 * What a forest floor keeps round its trunks, within DEBRIS_RANGE of the eye (forest.ts places and fades it): cushions of
 * moss against the roots, fallen cones, dead needle sprigs under the conifers, broken twigs, and under the birches and oaks
 * their own leaves. Without it every trunk stood on a mown lawn. Each tree's pieces are laid once from its seed and kept, so a
 * rebuild only copies matrices; the whole set is some 25,000 triangles.
 */
export const DEBRIS_RANGE = 17, DEBRIS_FADE = 12;
export const DEBRIS_KINDS = ['moss', 'pineCone', 'spruceCone', 'pineSprig', 'spruceSprig', 'twig', 'leaf'] as const;
export type DebrisKind = typeof DEBRIS_KINDS[number];
export type DebrisTree = { x: number; z: number; yaw: number; kind: number; seed: number };
/** One tree's pieces: per kind, the instance matrices end to end (16 numbers each). */
export type Debris = Partial<Record<DebrisKind, Float32Array>>;

/** A cone as a spindle with its scales as raised diamonds, the gaps between them darker: unit length 1 along x. */
export function coneGeometry(fat: number) {
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
  const rings = 8, around = 8;
  for (let r = 0; r <= rings; r++) for (let i = 0; i <= around; i++) {
    const t = r / rings, a = (i + r * .5) / around * Math.PI * 2;
    const scale = ((i + r) & 1) ? 1.18 : .82;
    const radius = fat * Math.sin(Math.PI * Math.min(1, .08 + t * .9)) ** .7 * (1 - .28 * t) * (r > 0 && r < rings ? scale : 1);
    positions.push(t - .5, Math.sin(a) * radius + fat * .8, Math.cos(a) * radius);
    uvs.push(i / around * .4, t * .8);
    // The scales and the gaps between them (their own colours; the shade in the gaps is the light's).
    const shade = scale > 1 ? 1.15 : .85;
    colors.push(shade * 1.1, shade * .86, shade * .66);
    if (r < rings && i < around) { const n = r * (around + 1) + i, m = n + around + 1; indices.push(n, n + 1, m, n + 1, m + 1, m); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); g.setIndex(indices); g.computeVertexNormals();
  return g;
}

/** A dead twig lying down: a kinked stick with two forks, unit length along x. */
export function twigGeometry() {
  const rnd = random(4127), out = new Parts();
  const stem = (t: number) => v3(t - .5, .012 + .008 * Math.sin(t * 9), .06 * Math.sin(t * 5.3) + .025 * Math.sin(t * 17));
  tube(out, stem, t => .011 * (1 - .6 * t), 4, 5, 0, 0, () => 1);
  for (const [at, side, length] of [[.34, 1, .32], [.62, -1, .24]] as const) {
    const base = stem(at);
    tube(out, t => base.clone().add(v3(t * length * .75, .006 * t, side * length * t * (.7 + .2 * rnd()))), t => .0065 * (1 - .65 * t), 3, 2, 0, 0, () => .9);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.c, 3)); g.setIndex(out.idx); g.computeVertexNormals();
  return g;
}

/** A needle sprig: a card of one photographed spray (its rectangle in the 2048 px twig atlas) lying flat, curled a little. */
export function sprigGeometry([x, y, w, h]: readonly [number, number, number, number]) {
  const width = w / h, positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let r = 0; r <= 2; r++) for (let side = 0; side < 2; side++) {
    const t = r / 2;
    positions.push((side - .5) * width, .012 + .045 * (t - .5) ** 2 + (side ? .01 : 0), .5 - t);
    uvs.push((x + side * w) / 2048, 1 - (y + h) / 2048 + t * h / 2048);
    if (r < 2 && !side) { const a = r * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

/** A moss cushion: a low uneven dome of radius 1, its ragged rim tucked under the soil; `rim` 0 in the middle, 1 at the edge. */
export function cushionGeometry(seed: number) {
  const rnd = random(seed), rings = 4, around = 14;
  const lumps = Array.from({ length: 5 }, () => [rnd() * 6.28, rnd() * .7, .25 + rnd() * .35] as const);
  const positions: number[] = [0, 0, 0], rim: number[] = [0], indices: number[] = [];
  const heightAt = (x: number, z: number) => {
    let h = .2 * (1 - (x * x + z * z));
    for (const [a, d, s] of lumps) h += .22 * Math.max(0, 1 - ((x - Math.cos(a) * d) ** 2 + (z - Math.sin(a) * d) ** 2) / (s * s));
    return h;
  };
  positions[1] = heightAt(0, 0);
  const edge = Array.from({ length: around }, (_, i) => .72 + .28 * rnd() + .18 * Math.sin(i * 2.3 + seed));
  for (let r = 1; r <= rings; r++) for (let i = 0; i < around; i++) {
    const t = r / rings, a = i / around * Math.PI * 2, d = t * edge[i], x = Math.cos(a) * d, z = Math.sin(a) * d;
    positions.push(x, r === rings ? -.06 : heightAt(x, z) + (rnd() - .5) * .07, z); rim.push(t);
    const next = (i + 1) % around, here = 1 + (r - 1) * around + i, over = 1 + (r - 1) * around + next;
    if (r === 1) indices.push(0, over, here);
    else indices.push(here - around, over - around, here, over - around, over, here);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

/** The cushions' look: the ground's own moss carpet laid over them from above (ground-layers.ts, layer 3, already on the GPU),
 *  its rim fraying into the floor (no darkened edge: docs/lighting.md). Without the layers (tests) a plain moss colour. */
export function cushionMaterial(layers: { color: THREE.Texture; surface: THREE.Texture } | undefined) {
  const material = new THREE.MeshStandardMaterial({ color: layers ? 0xffffff : 0x3f4a1c, roughness: .97, metalness: 0 });
  material.name = 'Moss cushions';
  if (!layers) return material;
  material.onBeforeCompile = shader => {
    shader.uniforms.uMossColor = { value: layers.color }; shader.uniforms.uMossSurface = { value: layers.surface };
    shader.vertexShader = `attribute float rim;varying float vRim;varying vec3 vMossWorld;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 mossAt=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          mossAt=instanceMatrix*mossAt;
        #endif
        vMossWorld=(modelMatrix*mossAt).xyz;vRim=rim;`);
    shader.fragmentShader = `uniform sampler2DArray uMossColor,uMossSurface;varying float vRim;varying vec3 vMossWorld;\n${shader.fragmentShader}`
      .replace('#include <map_fragment>', `
        vec3 mossUv=vec3(vMossWorld.xz/.8+vMossWorld.y*.37,3.);
        vec4 mossScan=texture(uMossColor,mossUv);
        // The rim breaks up where the scan stands low, so the cushion's edge follows the moss, not the mesh's outline.
        if(vRim>.55&&mossScan.a<(vRim-.55)*2.1)discard;
        diffuseColor.rgb*=mossScan.rgb*1.05;`)
      .replace('#include <normal_fragment_maps>', `
        vec3 mossN=texture(uMossSurface,mossUv).xyz;
        normal=normalize(normal+(viewMatrix*vec4(mossN.x*2.-1.,0.,1.-mossN.y*2.,0.)).xyz*.9);`);
  };
  material.customProgramCacheKey = () => 'silence-moss-cushion';
  return material;
}

/** Dead needles, faded from the atlas's green to the rust and straw of a shed branch. */
export function sprigMaterial(source: THREE.MeshStandardMaterial) {
  const material = new THREE.MeshStandardMaterial({ map: source.map, alphaMap: source.alphaMap, alphaTest: .35, alphaToCoverage: true, roughness: .95, side: THREE.DoubleSide });
  material.name = 'Dead needle sprigs';
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float needle=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)); diffuseColor.rgb=vec3(2.6,1.45,.62)*min(needle,.09); }`);
    leafCoverTest(shader);
  };
  material.customProgramCacheKey = () => 'silence-dead-sprig-v2';
  return material;
}

const up = new THREE.Vector3(0, 1, 0);

/** Lays one tree's debris. `edge(angle)` is the bark's distance from its axis at the soil, `heightAt` the ground. */
export function layDebris(tree: DebrisTree, edge: (angle: number) => number, heightAt: (x: number, z: number) => number,
    blocked: (x: number, z: number) => boolean): Debris {
  const rnd = random(Math.imul(tree.seed + 1, 2654435761) ^ 0x51ce), range = (a: number, b: number) => a + rnd() * (b - a);
  const species = Math.floor(tree.kind / 2), conifer = species < 2;
  const lists = new Map<DebrisKind, number[]>();
  const dummy = new THREE.Object3D(), normal = new THREE.Vector3();
  const lay = (kind: DebrisKind, angle: number, out: number, sx: number, sy: number, sz: number, lift: number, yaw = rnd() * Math.PI * 2) => {
    const d = edge(angle) + out, x = tree.x + Math.cos(angle) * d, z = tree.z + Math.sin(angle) * d;
    if (blocked(x, z)) return;
    const y = heightAt(x, z), e = .15;
    normal.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
    dummy.position.set(x, y + lift, z); dummy.quaternion.setFromUnitVectors(up, normal); dummy.rotateY(yaw); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    let list = lists.get(kind);
    if (!list) lists.set(kind, list = []);
    list.push(...dummy.matrix.elements);
  };
  // Cushions against the roots, thickest on the damp side and under the dark conifers and oaks.
  const damp = -Math.PI * 2 / 3;
  for (let i = 0, n = Math.round(range(1.2, species === 1 || species === 3 ? 5 : 3.4)); i < n; i++) {
    const a = damp + (rnd() - .5) * 3.4, size = range(.09, .26) * (species === 3 ? 1.25 : 1);
    lay('moss', a, range(-.05, .28), size, size * range(.6, 1), size * range(.7, 1.3), -.004);
  }
  for (let i = 0, n = Math.round(range(1, 3)); i < n; i++) {
    const size = range(.07, .2);
    lay('moss', rnd() * Math.PI * 2, range(.3, 1.9), size, size * range(.45, .8), size * range(.7, 1.4), -.012);
  }
  if (conifer) {
    const cone = species === 0 ? 'pineCone' : 'spruceCone', sprig = species === 0 ? 'pineSprig' : 'spruceSprig';
    for (let i = 0, n = Math.round(range(3, 9)); i < n; i++) {
      const length = species === 0 ? range(.045, .075) : range(.09, .15);
      lay(cone, rnd() * Math.PI * 2, range(.02, 2.1) * rnd() + .03, length, length, length, -.004);
    }
    for (let i = 0, n = Math.round(range(7, 15)); i < n; i++) {
      const size = range(.14, .34);
      lay(sprig, rnd() * Math.PI * 2, range(.02, 2.4) * (.3 + .7 * rnd()), size, size, size, range(-.006, .012));
    }
  } else {
    for (let i = 0, n = Math.round(range(14, 30)); i < n; i++) {
      const size = range(.75, 1.5);
      lay('leaf', rnd() * Math.PI * 2, range(0, 2.2) * rnd(), size, 1, size, -.004);
    }
  }
  for (let i = 0, n = Math.round(range(2, 6)); i < n; i++) {
    const length = range(.18, .55);
    lay('twig', rnd() * Math.PI * 2, range(.02, 2), length, length * range(.7, 1.3), length, -.004);
  }
  const debris: Debris = {};
  for (const [kind, list] of lists) debris[kind] = Float32Array.from(list);
  return debris;
}
