import * as THREE from 'three';
import { farShadowGLSL } from '../world/far-shadow';
import { SKY_FIELD_GLSL } from '../world/sky-field';
import { BODY_SHADOW_GLSL } from '../world/body-shadows';
import { CLOUD_SHADOW_GLSL } from '../world/cloud-map';
import { BRIGHTEST_ALBEDO, GROUND_ALBEDO, LAMPLIT_BY, LAMPLIT_SHARE } from './ambient-light-math';
import { shadowDepths, softShadowGLSL } from '../gpu/shadow-depth';

/**
 * All the light that does not come straight from the sun, in one place.
 *
 * Every material is lit in the forward pass by the sun and by one even sky light (a hemisphere light and the sky's image). Even is
 * what was wrong with it: the same light under a closed spruce as on the beach, half as strong as the sun at noon, and the shade
 * laid over it six separate times (screen-space occlusion on the finished colour, dark trunk feet and plant bases painted into their
 * colours, the far trees' own): flat ground with dark blotches round every plant.
 *
 * Here that even light is taken out of the picture again and the right one put in, once, for every opaque pixel. A matt surface sends
 * back (its colour) x (ambient + sun), and both are known, so new = old x (right ambient + sun) / (even ambient + sun): exact, whatever
 * the surface's colour, and the sun's part stays untouched, so occlusion can no longer darken sunlight. The right ambient is
 *   the open sky, as much of it as the spot sees through the trees (world/sky-field.ts), from the side it faces,
 *   what the crowns let through and pass on among themselves, a dim green-gold,
 *   what the sunlit ground throws back up, on whatever faces down,
 * all of it closed off in creases by the fine occlusion (ambient-occlusion.ts), which only knows the nearest two metres.
 * The hikers' shadows go in here too (world/body-shadows.ts): the key light's part is known, so what a body hides of it can be left out.
 * So do the clouds' (world/cloud-map.ts), on everything the sun or the moon reaches, near and far; the ambient light stays.
 * Torches, lamps, glowing things and leaves with the sun behind them are brighter than ambient light could make any surface; the part
 * above that is left as it was.
 */
export type AmbientLight = {
  /** The even light the forward pass used, from above and from below (irradiance: the hemisphere light and the sky's image). */
  evenUp: THREE.Color; evenDown: THREE.Color;
  /** The open sky's light on a level surface with nothing over it. */
  open: THREE.Color;
  /** The light under a closed canopy that has come through it. */
  leaf: THREE.Color;
};

export function ambientUniforms() {
  return {
    ambEvenUp: { value: new THREE.Color(.33, .48, .75) }, ambEvenDown: { value: new THREE.Color(.1, .11, .1) },
    ambOpen: { value: new THREE.Color(.33, .4, .5) }, ambLeaf: { value: new THREE.Color(.05, .06, .035) },
    /** The sun's (or moon's) own light: colour times intensity. */
    keyLight: { value: new THREE.Color(1, .9, .8) },
    /** x: how strongly the fine occlusion counts, y: 1 the whole stage on. */
    ambTune: { value: new THREE.Vector2(1, 1) },
  };
}

/** Built when the pass is (after installShadowDepth). */
export const ambientLightGLSL = () => `
  uniform vec3 ambEvenUp,ambEvenDown,ambOpen,ambLeaf,keyLight;uniform vec2 ambTune;
  ${SKY_FIELD_GLSL}
  ${farShadowGLSL}
  ${BODY_SHADOW_GLSL}
  ${CLOUD_SHADOW_GLSL}
  ${shadowDepths() ? `uniform highp sampler2DShadow sunDepth;uniform mat4 sunOtherMatrix;uniform vec2 sunOtherAtlas;uniform float sunOtherShare;
  ${softShadowGLSL}
  float sunIn(mat4 m,vec2 atlas,vec3 p){
    vec4 pr=m*vec4(p,1.);vec3 uv=pr.xyz/pr.w;
    return softShadow(sunDepth,vec2(1.,atlas.y)/shadowTexel/vec2(atlas.y,atlas.y),vec3(uv.x*atlas.y+atlas.x,uv.y,uv.z-.00006));
  }` : ''}
  // The sun on this point, 0 to 1: its own map near the eye, the island's past it. This divides the light the ground was drawn with, so it
  // has to be the very shadow that was drawn: the same soft edge, both maps while one hands over to the other, and the same place. Raised
  // 6 cm off the ground against speckle, it lay 11 cm beside the real one under a low sun, and every patch of sunlight on the road had a
  // dark copy next to it, like something pressed into the asphalt. What is left is what a pixel's depth can be off by.
  float keySeen(vec3 p,vec3 n){
    vec3 at0=p+n*(.004+.0006*distance(p,cameraWorld[3].xyz));
    vec4 pr=sunMatrix*vec4(at0,1.);vec3 uv=pr.xyz/pr.w;
    float border=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
    float far=border<.055?farShadow(p+n*.3,1.2):1.;
    if(border<=0.||uv.z<=0.||uv.z>=1.)return far;
    float lit=0.;
    ${shadowDepths() ? `if(sunOtherShare<1.)lit+=(1.-sunOtherShare)*sunIn(sunMatrix,sunAtlas,at0);
    if(sunOtherShare>0.)lit+=sunOtherShare*sunIn(sunOtherMatrix,sunOtherAtlas,at0);` : `vec2 at=vec2(uv.x*sunAtlas.y+sunAtlas.x,uv.y),t=vec2(shadowTexel*sunAtlas.y,shadowTexel);
    for(int i=0;i<4;i++){
      vec2 o=vec2(i==0||i==3?-.75:.75,i<2?-.75:.75)*t;
      lit+=.25*step(uv.z-.00006,dot(textureLod(sunShadow,at+o,0.),vec4(255./256.,255./65536.,255./16777216.,1./16777216.)));
    }`}
    return mix(far,lit,smoothstep(0.,.055,border));
  }
  vec3 ambientLight(vec3 color,vec3 p,vec3 n,float crease){
    float up=n.y*.5+.5,luma;vec3 even=mix(ambEvenDown,ambEvenUp,up);
    float seen=skySeen(p,n.xz*3.),sunny=smoothstep(.12,.75,seen);
    // The surface's turn to the sun from the depth buffer is rough on leaves and needles; softened, it cannot speckle them.
    vec3 sun=keyLight*keySeen(p,n)*(.2+.66*max(dot(n,sunDirection),0.));
    vec3 left=sun*(dot(sun,sun)>0.?sunPastBodies(p):1.);
    // A cloud takes its share only from what faces the key: a side turned from it has none to lose, though the estimate above
    // gives it a little (and the shadow map's speckle there would show through as stripes).
    if(dot(left,left)>0.)left*=1.-(1.-cloudShadow(p))*smoothstep(-.1,.3,dot(n,sunDirection));
    vec3 ground=vec3(${GROUND_ALBEDO.join(',')})*(ambOpen*seen+keyLight*max(sunDirection.y,0.)*sunny);
    vec3 right=(ambOpen*seen*mix(.18,1.,up)+ambLeaf*(1.-seen)*mix(.55,1.,up)+ground*(1.-up))*mix(1.,crease,ambTune.x);
    luma=dot(color,vec3(.2126,.7152,.0722));
    float most=dot(even+sun,vec3(.2126,.7152,.0722))*${(BRIGHTEST_ALBEDO / Math.PI).toFixed(5)},share=min(1.,most*mix(1.,${LAMPLIT_SHARE},smoothstep(1.,${LAMPLIT_BY}.,luma/max(most,1e-9)))/max(luma,1e-7));
    return color*(1.-share+share*(right+left)/max(even+sun,vec3(1e-7)));
  }
`;
