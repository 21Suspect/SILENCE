import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/**
 * A lighter shadow filter for foliage: leaf, needle and grass cards cover most of the screen in the forest and are the
 * largest fragment cost (hiding the crowns alone saved 2.3 ms of a 12 ms frame at 1920x1080, work/perf). three's PCF_SOFT
 * takes 16 depth compares per fragment for the sun (and the torch); on a card with a ragged alpha edge a softer penumbra
 * cannot be seen, so foliage takes the bilinear 2x2 (four compares). Interleaved A/B at 1920x1080: -0.2 to -0.35 ms at the
 * canopy station, -0.2 at dusk and under the torch, less at spawn.
 *
 * Dropping the sky's specular reflection on the cards as well was measured too: no gain beyond noise, and the leaves lost the
 * soft grey sheen that keeps a crown seen from below from going a saturated dark green. It stays.
 *
 * `foliageLiteSwitch` is a uniform (1 the 2x2, 0 three's filter), so the two can be measured without a recompile.
 */
export const foliageLiteSwitch = { value: perfOn('foliageLite') ? 1 : 0 };
const alphaFirst = perfOn('foliageAlphaFirst');

/** three's shadow chunk with the lighter filter in front. Read when a shader is built, not when this file loads: by then the soft filter
 *  may compare in the sampler (gpu/shadow-depth.ts), where the 2x2 is a single read. */
function shadowChunk() {
  const source = THREE.ShaderChunk.shadowmap_pars_fragment, head = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', compares = source.includes('sampler2DShadow directionalShadowMap[');
  const from = source.indexOf(head), to = source.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', from);
  if (from < 0 || to < 0) throw new Error('three.js shadow chunk changed: foliage shadow filter not patched');
  const lite = compares ? 'shadow = texture( shadowMap, shadowCoord.xyz );' : `
        vec2 liteTexel = vec2( 1. ) / shadowMapSize, liteF = fract( shadowCoord.xy * shadowMapSize + .5 ), liteUv = shadowCoord.xy - liteF * liteTexel;
        shadow = mix( mix( texture2DCompare( shadowMap, liteUv, shadowCoord.z ), texture2DCompare( shadowMap, liteUv + vec2( liteTexel.x, 0. ), shadowCoord.z ), liteF.x ),
          mix( texture2DCompare( shadowMap, liteUv + vec2( 0., liteTexel.y ), shadowCoord.z ), texture2DCompare( shadowMap, liteUv + liteTexel, shadowCoord.z ), liteF.x ), liteF.y );`;
  return `${source.slice(0, from)}${head}
      if ( uFoliageLite > .5 ) {
        ${lite}
      } else {${source.slice(from + head.length, to)}
      }
      ${source.slice(to)}`;
}

/**
 * Where a cut-out card's soft edge lies. three.js lets coverage start at the cut-off and be whole a pixel further in, so every leaf
 * lost half a pixel all round: nothing near by, but from 50 m a spruce's twigs are a pixel wide and the trees stood there as bare
 * poles (against the sky, the road bridge at 15:12: 54% of the spruces' stretch covered, 66% with the edge centred on the cut-off,
 * and 67% in the far forest's pictures, impostors.ts, which are photographed from close by). Call it before materials compile.
 */
export function centreCoverage() {
  const chunk = THREE.ShaderChunk.alphatest_fragment, from = 'smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a )';
  if (!chunk.includes(from)) throw new Error('three.js alpha test chunk changed: coverage edge not centred');
  THREE.ShaderChunk.alphatest_fragment = chunk.replace(from, 'clamp( ( diffuseColor.a - alphaTest ) / max( fwidth( diffuseColor.a ), 1e-4 ) + .5, 0., 1. )');
}

/**
 * The coverage a leaf's pixel needs to be drawn. With MSAA any will do, for the coverage goes to that many of the pixel's samples.
 * Without it the whole pixel would be drawn for the least touch of a leaf: every edge half a pixel further out, and the crowns of
 * Medium and Low were visibly fuller than High's. There the pixel is a leaf's from half its cover on. (atmosphere.ts sets it.)
 */
export const leafCover = { value: 0 };
export function leafCoverTest(shader: THREE.WebGLProgramParametersWithUniforms) {
  const chunk = THREE.ShaderChunk.alphatest_fragment, from = 'if ( diffuseColor.a == 0.0 ) discard;';
  if (!chunk.includes(from)) throw new Error('three.js alpha test chunk changed: leaf cover not tested');
  shader.uniforms.uLeafCover = leafCover;
  shader.fragmentShader = `uniform float uLeafCover;\n${shader.fragmentShader}`
    .replace('#include <alphatest_fragment>', chunk.replace(from, 'if ( diffuseColor.a <= uLeafCover ) discard;'));
}

/** Applies the lighter path to a MeshStandardMaterial's shader in onBeforeCompile. */
export function foliageLite(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.uniforms.uFoliageLite = foliageLiteSwitch;
  shader.fragmentShader = `uniform float uFoliageLite;\n${shader.fragmentShader}`.replace('#include <shadowmap_pars_fragment>', shadowChunk());
  // The scanned cards have RGB colour maps and separate opacity masks. A
  // spruce spray covers just 13–30% of its atlas rectangle. Keep derivatives
  // before the cutout and LOD tests, sample colour only where the leaf survives.
  if (alphaFirst) shader.fragmentShader = shader.fragmentShader
    .replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec2 leafDx=dFdx(vMapUv),leafDy=dFdy(vMapUv);
      #endif`)
    .replace('#include <roughnessmap_fragment>', `
      #ifdef USE_MAP
        diffuseColor.rgb*=textureGrad(map,vMapUv,leafDx,leafDy).rgb;
      #endif
      #include <roughnessmap_fragment>`);
}

/**
 * The occlusion baked into the tree models (tree-parts.ts, attribute `skyHidden`: the share of the sky a vertex cannot see).
 * It dims sky light only, never the sun or the torch; a geometry without the attribute reads 0, open.
 */
export function skyOcclusion(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = `attribute float skyHidden;varying float vSkyHidden;\n${shader.vertexShader}`.replace(/void main\s*\(\s*\)\s*\{/, 'void main(){\n vSkyHidden=skyHidden;');
  shader.fragmentShader = `varying float vSkyHidden;\n${shader.fragmentShader}`.replace('#include <aomap_fragment>', `#include <aomap_fragment>
    {float open=1.-vSkyHidden;reflectedLight.indirectDiffuse*=open;reflectedLight.indirectSpecular*=open;}`);
}

/**
 * Light through leaves and needles, the one knob for every foliage material (grown crowns, young growth, impostors): a leaf
 * lit from behind passes on about as much as it reflects, shifted to the yellow. `color` is that light's colour and strength,
 * `forward` how much more comes toward an eye that looks into it. The light's colour already carries its shadow, so only
 * leaves the sun reaches glow.
 */
export const leafThrough = { color: { value: new THREE.Vector3(.6, .68, .3) }, forward: { value: .5 } };

/**
 * The share of its shine a leaf or needle keeps. The standard material makes any surface a mirror at a grazing angle (F90 of 1), and a
 * card stands for hundreds of needles that hide each other's: at 13:00 the sunlit side of a young spruce wore a grey film, its needles
 * paler than their own colour. The same rule as the loose ground (terrain.ts LOOSE_SHEEN) and the floor's plants (undergrowth.ts).
 */
export const leafSheen = { value: .3 };
/** How much of its colour a leaf keeps: the grey film had hidden how vivid the twig scans are (in shade a young spruce went a glowing green). */
export const leafColour = { value: .65 };
if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __LEAF__: unknown }).__LEAF__ = { leafThrough, leafSheen, leafColour };
/** `mask` as in leafLight: what is not leaf keeps its own shine and colour. With foliageLite the map is multiplied in after this, so it is
 *  the vertex colour that is toned down, never the scan: `tinted` false for a picture that has it in already (impostors.ts). */
export function leafSurface(shader: THREE.WebGLProgramParametersWithUniforms, mask = '1.', tinted = true) {
  shader.uniforms.uLeafSheen = leafSheen; shader.uniforms.uLeafColour = leafColour;
  shader.fragmentShader = `uniform float uLeafSheen,uLeafColour;\n${shader.fragmentShader}`.replace('#include <color_fragment>', !tinted ? '#include <color_fragment>' : `#include <color_fragment>
    diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))),diffuseColor.rgb,mix(1.,uLeafColour,${mask}));`).replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
    {float sheen=mix(1.,uLeafSheen,${mask});material.specularColor*=sheen;material.specularF90*=sheen;}`);
}

/** `share` is this material's own part of it (needles pass less than broad leaves); `mask` a GLSL factor (the wood: none). */
export function leafLight(shader: THREE.WebGLProgramParametersWithUniforms, share: number, mask = '1.') {
  leafSurface(shader, mask);
  shader.uniforms.uLeafThrough = leafThrough.color; shader.uniforms.uLeafForward = leafThrough.forward; shader.uniforms.uLeafShare = { value: share };
  shader.fragmentShader = `uniform vec3 uLeafThrough;uniform float uLeafForward,uLeafShare;\n${shader.fragmentShader}`.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
    'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
    `$&\n\treflectedLight.directDiffuse += uLeafShare * ( ${mask} ) * ( saturate( - dot( geometryNormal, directLight.direction ) ) + uLeafForward * pow( saturate( - dot( geometryViewDir, directLight.direction ) ), 3. ) ) * directLight.color * BRDF_Lambert( material.diffuseColor ) * uLeafThrough;`));
}
