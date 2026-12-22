/**
 * The random numbers under the shaders' value noise, in a small texture. The ground asks for noise some fifty times a pixel, the bark
 * and the soil's cover a dozen, and each asking hashed the four corners of its cell: 2.4 of the 9.6 ms the opaque pass took at
 * 3440 x 1440 (RTX 5070 Ti) went into that arithmetic. One texel holds the four corners of its cell, so a noise is one read and the
 * same smooth interpolation as before. The lattice repeats after 256 cells, further than any two like places can be seen together.
 *
 * Beside it lies a second square of four unrelated numbers a texel, for noise4: four noises of one scale in one read, blended by the
 * sampler itself (its 256 steps between two texels are too coarse for a texture's coordinates, and far finer than any mask needs).
 */
import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

export const LATTICE = 256;
/** Where the second square starts, and the size of both together: it has its first column and row again at its end. */
export const FOUR_AT = LATTICE + 4, LATTICE_WIDTH = FOUR_AT + LATTICE + 1, LATTICE_HEIGHT = LATTICE + 1;
/** The corners of cell (i, j): r here, g one to the right, b one up, a both; and from FOUR_AT on the four numbers of noise4. */
export function latticeData(): Uint8Array<ArrayBuffer> {
  const corner = new Uint8Array(LATTICE * LATTICE * 5), data = new Uint8Array(LATTICE_WIDTH * LATTICE_HEIGHT * 4);
  let s = 0x51f15e;
  for (let k = 0; k < corner.length; k++) {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    corner[k] = (t ^ (t >>> 14)) >>> 24;
  }
  const at = (i: number, j: number) => corner[(j & 255) * LATTICE + (i & 255)];
  for (let j = 0; j < LATTICE; j++) for (let i = 0; i < LATTICE; i++) data.set([at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)], (j * LATTICE_WIDTH + i) * 4);
  for (let j = 0; j <= LATTICE; j++) for (let i = 0; i <= LATTICE; i++) {
    const k = LATTICE * LATTICE + ((j & 255) * LATTICE + (i & 255)) * 4;
    data.set(corner.subarray(k, k + 4), (j * LATTICE_WIDTH + FOUR_AT + i) * 4);
  }
  return data;
}
let texture: THREE.DataTexture | undefined;
/** One for all shaders, for as long as the page lives. */
export function latticeTexture() {
  if (texture) return texture;
  texture = new THREE.DataTexture(latticeData(), LATTICE_WIDTH, LATTICE_HEIGHT);
  texture.name = 'Noise lattice'; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}
/**
 * Lets a shader's textureVariationGLSL (texture-variation.ts) read the lattice. Last of all changes to the shader: the switch must stand
 * above every copy of that code. `macro`: for a shader that has it all in its uMacro, from that row on, and that texture's size.
 */
export function useNoiseLattice(shader: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, macro?: { row: number; width: number; height: number }) {
  if (!perfOn('noiseLattice')) return;
  const { row, width, height } = macro ?? { row: 0, width: LATTICE_WIDTH, height: LATTICE_HEIGHT };
  if (!macro) shader.uniforms.uNoiseLattice = { value: latticeTexture() };
  shader.fragmentShader = `#define NOISE_LATTICE\n${macro ? '#define NOISE_IN_MACRO\n' : ''}#define NOISE_ROW ${row}\n#define NOISE_FOUR_AT vec2(${FOUR_AT}.5,${row}.5)\n#define NOISE_SIZE vec2(${width}.,${height}.)\n${shader.fragmentShader}`;
}
/** For a program's cache key: it differs with the switch. */
export const latticeKey = () => perfOn('noiseLattice') ? '-lattice' : '';
