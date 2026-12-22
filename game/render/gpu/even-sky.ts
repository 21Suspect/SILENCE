import * as THREE from 'three';

/**
 * The open sky as the rough materials see it. three.js reads the environment image twice a pixel (the light from all round, and the
 * dull reflection), each time from two blurred copies packed into one texture: finding the face, the copy and the place in it is some
 * hundred operations, .8 ms of the frame at 3440 x 1440 (RTX 5070 Ti, a forest at noon). But this sky (cloudless-day.hdr, the only
 * environment the game has) comes out of that blur as a smooth gradient from the ground to the zenith: every sideways term of a fit to it
 * is under a hundredth of the light. So the light from a direction of height y is one polynomial of the fourth degree in y, for a
 * roughness of 1, and a second for what a smoother surface adds. Fitted to what textureCubeUV returns:
 * off by .002 to .005 of a mean of .249 for roughness .8 to 1, .0075 at .65 and .015 at .55, of which a
 * surface that is not metal sends back a twenty-fifth. Smoother ones (wet road, glass, metal) still read the image.
 */
export const EVEN_SKY: readonly (readonly [number, number, number])[] = [
  [0.20689, 0.29155, 0.42132],
  [0.15576, 0.25726, 0.43733],
  [-0.12015, -0.11920, -0.09122],
  [-0.07806, -0.10341, -0.14021],
  [0.02504, 0.02526, 0.02068],
];
/** For a reflection: the same for roughness 1, and what is added per step of smoothness (1 - roughness). */
export const EVEN_GLOSS: readonly (readonly [number, number, number])[] = [
  [0.20520, 0.28987, 0.42000],
  [0.14986, 0.24893, 0.42507],
  [-0.11015, -0.10916, -0.08325],
  [-0.06963, -0.09223, -0.12493],
  [0.01747, 0.01757, 0.01440],
];
export const EVEN_GLOSS_MORE: readonly (readonly [number, number, number])[] = [
  [0.05653, 0.05664, 0.04453],
  [0.19158, 0.27705, 0.41692],
  [-0.29122, -0.29204, -0.22892],
  [-0.25176, -0.33521, -0.45820],
  [0.18480, 0.18763, 0.15223],
];
/** Below the first roughness a reflection is read from the image, above the second from the polynomial. */
export const EVEN_FROM = .45, EVEN_FULL = .55;

const vec = (c: readonly number[]) => `vec3(${c.map(v => v.toFixed(5)).join(',')})`;
const horner = (c: readonly (readonly number[])[]) => c.slice(0, -1).reduceRight((rest, k) => `${vec(k)}+y*(${rest})`, vec(c[c.length - 1]));
/** The same sums in TypeScript, for the test. */
export const evenSky = (y: number, c = EVEN_SKY) => [0, 1, 2].map(k => c.reduceRight((sum, v) => sum * y + v[k], 0));

/** Must run before the first material is compiled. */
export function installEvenSky() {
  const source = THREE.ShaderChunk.envmap_physical_pars_fragment;
  if (source.includes('evenSky')) return true;
  const wide = 'textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 )', dull = 'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );';
  if (source.split(wide).length !== 2 || source.split(dull).length !== 2) { console.warn('SILENCE: three.js words the environment lookup differently: it is read from the image, at its full cost (even-sky.ts).'); return false; }
  THREE.ShaderChunk.envmap_physical_pars_fragment = `#ifdef USE_ENVMAP
	vec3 evenSky( const in float y ) { return ${horner(EVEN_SKY)}; }
	vec3 evenGloss( const in float y, const in float smoothness ) { return ${horner(EVEN_GLOSS)} + smoothness * ( ${horner(EVEN_GLOSS_MORE)} ); }
#endif
${source.replace(wide, 'vec4( evenSky( worldNormal.y ), 1.0 )').replace(dull, `vec4 envMapColor = vec4( evenGloss( reflectVec.y, 1.0 - roughness ), 1.0 );
			if ( roughness < ${EVEN_FULL} ) envMapColor = mix( textureCubeUV( envMap, envMapRotation * reflectVec, roughness ), envMapColor, smoothstep( ${EVEN_FROM}, ${EVEN_FULL}, roughness ) );`)}`;
  return true;
}
