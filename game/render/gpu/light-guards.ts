import * as THREE from 'three';

/**
 * three.js runs the full surface lighting for every light in the scene on every pixel, and reads that light's shadow map,
 * even when the light is contributing nothing: the sun at night (intensity 0, and a 16-tap shadow lookup per pixel), a
 * street-lamp slot with no lamp assigned, a torch that is switched off, a spot light whose cone does not reach the pixel.
 * This adds one test to the built-in loop, so a light with no colour to give is skipped. The picture is identical: a
 * skipped light would have added exactly zero. It must run before the first material is compiled.
 */
export function guardUnlitLights(idleSlots = true) {
  const lit = 'dot( directLight.color, vec3( 1.0 ) ) > 0.0';
  let source = THREE.ShaderChunk.lights_fragment_begin;
  if (source.includes(lit)) return;
  const shadows = source.split('( directLight.visible && receiveShadow )').length - 1, calls = source.split('RE_Direct( directLight,').length - 1;
  source = source.replaceAll('( directLight.visible && receiveShadow )', `( directLight.visible && receiveShadow && ${lit} )`);
  source = source.replaceAll('RE_Direct( directLight,', `if ( directLight.visible && ${lit} ) RE_Direct( directLight,`);
  // The torch and all three lamp slots stay linked even in daylight. Test the
  // uniform before evaluating distance, angular falloff, shadow and cookie.
  // The loop is unrolled by three.js before the GLSL compiler sees it.
  if (idleSlots) {
    const spot = 'spotLight = spotLights[ i ];';
    const from = source.indexOf(spot), to = source.indexOf('#pragma unroll_loop_end', from);
    if (from >= 0 && to > from) {
      const brace = source.lastIndexOf('}', to);
      if (brace > from) source = source.slice(0, from + spot.length) +
        '\n\t\tif ( dot( spotLight.color, vec3( 1.0 ) ) > 0.0 ) {\n' +
        source.slice(from + spot.length, brace) + '}\n\t' + source.slice(brace);
    }
  }
  // A different three.js release may word the loop differently: say so instead of silently doing nothing.
  if (shadows < 3 || calls < 3) console.warn(`SILENCE: the unlit-light guard matched ${shadows} shadow reads and ${calls} lighting calls (expected 3 of each); lights may cost more than they should.`);
  THREE.ShaderChunk.lights_fragment_begin = source;
  return { shadows, calls };
}

/**
 * three.js writes the whole lighting out once for every light: three lamps on the landing pad and for a flare, the torch and three street
 * lamps made eight copies in every material, seven of them for lights that are off for most of a run. Only the lights that cast a shadow
 * or throw a picture need a copy of their own (their textures cannot be chosen by a loop's index); the others go through one loop that asks
 * for the colour first. Less to compile too. Runs after guardUnlitLights.
 */
export function loopPlainLights() {
  const source = THREE.ShaderChunk.lights_fragment_begin;
  if (source.includes('plainLight')) return true;
  const points = 'for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {', spots = 'for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {', end = '#pragma unroll_loop_end';
  const call = 'if ( directLight.visible && dot( directLight.color, vec3( 1.0 ) ) > 0.0 ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const a = source.indexOf(points), aEnd = source.indexOf(end, a), b = source.indexOf(spots), bEnd = source.indexOf(end, b);
  if (a < 0 || b < aEnd || !source.slice(a, aEnd).includes('NUM_POINT_LIGHT_SHADOWS') || !source.slice(b, bEnd).includes('NUM_SPOT_LIGHT_SHADOWS')) {
    console.warn('SILENCE: three.js words the light loops differently: every light keeps its own copy of the lighting (light-guards.ts).'); return false;
  }
  const loop = (kind: 'Point' | 'Spot') => {
    const name = kind.toLowerCase(), NUM = `NUM_${kind.toUpperCase()}_LIGHT`;
    // Asked for all together first: going round the loop only to find each one off still took .2 to .3 ms of the frame.
    return `
	float ${name}Sum = 0.0;
	#pragma unroll_loop_start
	for ( int i = 0; i < ${NUM}S; i ++ ) {
		#if UNROLLED_LOOP_INDEX >= ${NUM}_SHADOWS
		${name}Sum += dot( ${name}Lights[ i ].color, vec3( 1.0 ) );
		#endif
	}
	#pragma unroll_loop_end
	if ( ${name}Sum > 0.0 ) for ( int plainLight = ${NUM}_SHADOWS; plainLight < ${NUM}S; plainLight ++ ) {
		${name}Light = ${name}Lights[ plainLight ];
		if ( dot( ${name}Light.color, vec3( 1.0 ) ) > 0.0 ) {
			get${kind}LightInfo( ${name}Light, geometryPosition, directLight );
			${call}
		}
	}
`;
  };
  // A light that throws a picture without a shadow (there is none in the game) would lose it: say so while compiling.
  THREE.ShaderChunk.lights_fragment_begin = source.slice(0, a) + points.replace('NUM_POINT_LIGHTS', 'NUM_POINT_LIGHT_SHADOWS') + source.slice(a + points.length, aEnd + end.length) + loop('Point')
    + source.slice(aEnd + end.length, b) + spots.replace('NUM_SPOT_LIGHTS', 'NUM_SPOT_LIGHT_SHADOWS') + source.slice(b + spots.length, bEnd + end.length)
    + '\n\t#if NUM_SPOT_LIGHT_MAPS > NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS\n\t#error A spot light with a picture needs a shadow (light-guards.ts loopPlainLights)\n\t#endif' + loop('Spot') + source.slice(bEnd + end.length);
  return true;
}
