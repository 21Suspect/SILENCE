import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { onContextLoss } from './context-loss';

/**
 * The soft shadow edge, read by the hardware. three.js r180 keeps a shadow map's depth packed in a colour and its soft filter (PCFSoft)
 * unpacks and compares sixteen texels, for the sun twice while one map hands over to the next: half a millisecond of the frame at
 * 3440 x 1440 (RTX 5070 Ti, forest at noon). A depth texture with a comparison answers for four texels at once, blended between them, so
 * the same sixteen weights are four reads: along each axis they are (1-f, 1, 1, f), and each pair of neighbours is one read placed between
 * them in proportion. Same edge, a quarter of the reads. The packed colour is still drawn and still what the fog and the
 * shafts read (`packedShadow`).
 */
const on = () => perfOn('shadowDepth');

/** The filter: `shadowCoord` with its bias in, `shadowMap` a sampler2DShadow, `shadowMapSize` in texels; writes `shadow`. */
const READS = `vec2 shadowTexel = vec2( 1.0 ) / shadowMapSize, shadowAt = shadowCoord.xy * shadowMapSize + 0.5;
			vec2 f = fract( shadowAt ), base = ( shadowAt - f - 0.5 ) * shadowTexel;
			vec2 wa = 2.0 - f, wb = 1.0 + f;
			vec2 a = base + shadowTexel * ( 1.0 / wa - 1.0 ), b = base + shadowTexel * ( 1.0 + f / wb );
			shadow = ( wa.x * wa.y * texture( shadowMap, vec3( a, shadowCoord.z ) ) + wb.x * wa.y * texture( shadowMap, vec3( b.x, a.y, shadowCoord.z ) )
				+ wa.x * wb.y * texture( shadowMap, vec3( a.x, b.y, shadowCoord.z ) ) + wb.x * wb.y * texture( shadowMap, vec3( b, shadowCoord.z ) ) ) / 9.0;`;
const SOFT = `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

			${READS}

		`;

/** The same edge for a pass after the lighting that has to know what the lighting saw (post/ambient-light.ts). Needs `shadowDepths`. */
export const softShadowGLSL = `float softShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, vec3 shadowCoord ) {
			float shadow;
			${READS}
			return shadow;
		}`;
/** Whether shadow maps are compared by the sampler (installShadowDepth has run and found three.js' words). */
export const shadowDepths = () => THREE.ShaderChunk.shadowmap_pars_fragment.includes('shadowTexel');
/** A shadow map's depth, for a comparing sampler. */
export const comparedShadow = (shadow: THREE.LightShadow) => (shadow.map as THREE.WebGLRenderTarget | null)?.depthTexture ?? null;

/** The lighting's side of it. Must run before the first material is compiled. */
export function installShadowDepth() {
  if (!on()) return false;
  let source = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (source.includes('shadowTexel')) return true;
  const from = source.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), to = source.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', from);
  const parts = ['uniform sampler2D directionalShadowMap[', 'uniform sampler2D spotShadowMap[', 'float getShadow( sampler2D shadowMap,'];
  if (from < 0 || to < 0 || parts.some(p => source.split(p).length !== 2)) {
    console.warn('SILENCE: three.js words the soft shadow filter differently: it stays at sixteen reads (shadow-depth.ts).'); return false;
  }
  source = source.slice(0, from) + SOFT + source.slice(to);
  for (const p of parts) source = source.replace(p, p.replace('sampler2D', 'sampler2DShadow'));
  THREE.ShaderChunk.shadowmap_pars_fragment = source;
  return true;
}

type Lit = THREE.Light & { shadow?: THREE.LightShadow };
const undrawn = new WeakSet<THREE.WebGLRenderTarget>();
/** False while a light's map has never been drawn (it can exist by then: see below). */
export const shadowDrawn = (shadow: THREE.LightShadow) => !!shadow.map && !undrawn.has(shadow.map as THREE.WebGLRenderTarget);
/** A shadow map's depth packed into a colour, as three.js writes it. */
export const packedShadow = (shadow: THREE.LightShadow) => (shadow.map as THREE.WebGLRenderTarget | null)?.textures[0] ?? null;

/**
 * The renderer's side: every shadow map gets a depth texture, and is shown to the lights as that texture. The lights take `map.texture`
 * straight after the shadow pass, so that property stands for the depth from the end of one pass to the start of the next. A light
 * whose map is not drawn yet gets an empty one at once: three.js would bind a plain picture for it, which a comparing sampler may not read.
 */
export function drawShadowDepth(renderer: THREE.WebGLRenderer) {
  const largest = renderer.capabilities.maxTextureSize;
  // three.js makes a new shadow map renderer after a lost context.
  watch(); onContextLoss(renderer, { restored: watch });
  function watch() {
    const maps = renderer.shadowMap as THREE.WebGLShadowMap & { render(lights: Lit[], scene: THREE.Scene, camera: THREE.Camera): void }, draw = maps.render;
    maps.render = (lights, scene, camera) => {
      const drawing = maps.enabled && (maps.autoUpdate || maps.needsUpdate);
      for (const { shadow } of lights) {
        if (!shadow) continue;
        if (!shadow.map) shadow.map = empty(shadow);
        delete (shadow.map as { texture?: THREE.Texture }).texture;
        if (drawing && (shadow.autoUpdate || shadow.needsUpdate)) undrawn.delete(shadow.map as THREE.WebGLRenderTarget);
      }
      draw.call(maps, lights, scene, camera);
      for (const { shadow } of lights) if (shadow?.map) Object.defineProperty(shadow.map, 'texture', { value: (shadow.map as THREE.WebGLRenderTarget).depthTexture, configurable: true });
    };
  }
  function empty(shadow: THREE.LightShadow) {
    const extents = shadow.getFrameExtents(), width = Math.min(largest, shadow.mapSize.x * extents.x), height = Math.min(largest, shadow.mapSize.y * extents.y);
    const depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
    depthTexture.compareFunction = THREE.LessEqualCompare; depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
    const map = new THREE.WebGLRenderTarget(width, height, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture });
    map.texture.name = 'Shadow map'; depthTexture.name = 'Shadow depth';
    undrawn.add(map);
    // Cleared by hand: the sun's own clear is limited to the half of its map that is drawn next (world/shadows.ts).
    const { state } = renderer, gl = renderer.getContext(), before = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(map); state.setScissorTest(false); state.buffers.color.setMask(true); state.buffers.depth.setMask(true); state.buffers.color.setClear(1, 1, 1, 1, false);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); renderer.setRenderTarget(before, face, level);
    return map;
  }
}
