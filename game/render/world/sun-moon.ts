import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { SUN_ILLUMINANCE, transmittance } from './sky-model';
import { MOON_RADIUS, MOON_TEXTURE_DISC, SUN_RADIUS, celestialPole, discAxes, moonTint, refractionSquash } from './sun-moon-math';

/**
 * The sun and the moon the sky dome draws (sky.ts), and what they do in the air round them. Both are beyond the air and the clouds:
 * the dome adds their light after its clouds, by what those let through.
 *
 * The sun: a white-hot disc with a darkened, soft limb, its colour the air's transmittance at its lower and upper limb (so a setting
 * sun is redder below), flattened by refraction and cut by the horizon. Round it the circumsolar glow of the air's larger particles,
 * which the sky table lacks: the table already scatters forward with g = .8 (sky-model.ts), a wide lobe it resolves at two degrees,
 * so what is added here is only a narrow one (g = .97), gone by twenty degrees.
 *
 * The moon: NASA's near side (public/sky/moon.webp, tools/assets/generate-moon.py), nearly as bright at the limb as in the middle,
 * as a full moon is, turned by the pole its path goes round, yellow and dim when low. A faint glow round it, and a corona where thin
 * cloud passes. It stands opposite the sun, so it is always full.
 */

const number = (v: number) => { const s = v.toPrecision(9); return /[.e]/.test(s) ? s : s + '.'; };

/** The sun's disc in scene light at the zenith, before the air: far past white at every hour's exposure, as it was. */
const SUN_DISC = 40;
/** The narrow glow's optical depth through a clear noon's air (one air mass): the large particles' share of the haze. */
const SUN_GLOW_DEPTH = .0013;
/** The moon's scene light for an albedo of 1, high up. At the night's exposure (grade.ts NIGHT) the highlands (.5 in the texture)
 * come out at .82 of white and the maria (.12) at .45: a face that can be read, not a white blob. */
export const MOON_DISC = .0142;
/** Round the sun the sky's brightness is eased to a shoulder that exposes to at most twice this (before the tone curve). */
const SKY_SHOULDER = .55;
/** And the narrow glow at the limb to no more than this once exposed: more, and the disc is lost in its own glare. */
const GLOW_MOST = .9;
/** The narrow lobe's value at the limb (g = .97), for that limit. */
const GLOW_AT_LIMB = 150;
/** The moon's height (radians) whose transmittance counts as white. */
const MOON_HIGH = .5;

export const SUN_MOON_GLSL = `
  uniform float smOn;
  uniform vec3 smSun,smSunRight,smSunUp,smSunLow,smSunHigh,smSunAir;uniform float smSunSquash;
  uniform vec3 smMoon,smMoonRight,smMoonUp,smMoonZenith,smMoonLight;uniform float smMoonSquash;
  uniform sampler2D smMoonMap;uniform float smKnee;
  const float SM_SUN=${number(SUN_RADIUS)},SM_MOON=${number(MOON_RADIUS)},SM_DISC=${number(MOON_TEXTURE_DISC)};
  // A direction's place on a disc's plane, x to its right, y up, stretched back by what refraction takes off its height.
  vec2 smPlane(vec3 v,vec3 right,vec3 up,float squash){return vec2(dot(v,right),dot(v,up)/squash);}
  // Forward scattering (Henyey-Greenstein) by the squared chord between two unit vectors: exact near zero, where a cosine is not.
  float smLobe(float chord2,float g){float d=(1.-g)*(1.-g)+g*chord2;return (1.-g*g)/(12.5663706*d*sqrt(d));}
  // The share of this pixel above the sea's horizon: a disc sets behind a clean edge.
  float smAbove(vec3 ray,float pixel){return clamp(ray.y/max(pixel,1e-6)+.5,0.,1.);}

  // Refraction flattens towards the horizon, whichever way the moon's face is turned: a direction near it is stretched back along
  // the zenith's side before it is read on the face.
  vec3 smLift(vec3 v){return v+smMoonZenith*(dot(v,smMoonZenith)*(1./smMoonSquash-1.));}
  vec2 smFace(vec3 v){vec3 l=smLift(v);return vec2(dot(l,smMoonRight),dot(l,smMoonUp));}
  /** The moon's disc: rgb its light towards this ray, a how much of the pixel it covers (nothing from behind it shows). */
  vec4 moonAt(vec3 ray){
    vec3 dx=dFdx(ray),dy=dFdy(ray);
    if(smOn<.5||dot(ray,smMoon)<.99)return vec4(0.);
    float pixel=max(max(length(dx),length(dy)),1e-6);
    vec2 q=smFace(ray)/SM_MOON;
    float r=length(q),cover=clamp((1.-r)*SM_MOON/pixel+.5,0.,1.)*smAbove(ray,pixel);
    if(cover<=0.)return vec4(0.);
    float k=.5*SM_DISC/SM_MOON;
    // The gradient is given (a plain read in a branch has none), a little under the pixel's own: the maria's shores stay crisp.
    float albedo=textureGrad(smMoonMap,q*(.5*SM_DISC)+.5,smFace(dx)*k*.75,smFace(dy)*k*.75).r;
    // Hardly any limb darkening: a full moon's dust throws the light straight back, out to the edge.
    float limb=1.-.07*(1.-sqrt(max(0.,1.-r*r)));
    return vec4(smMoonLight*(albedo*limb*cover),cover);
  }
  /** Whether the moon stands in front of a point of light (the stars, drawn after the dome). */
  float moonCover(vec3 ray){
    if(smOn<.5||dot(ray,smMoon)<.99||ray.y<0.)return 0.;
    return step(length(smFace(ray)),SM_MOON*1.04);
  }
  /** The sky table's colour towards this ray, eased near the sun. Its forward lobe round a low sun alone reaches the tone curve's
   * white for degrees about, and no disc can show in that: the brightest of it is held to a shoulder, in the dome only (the haze
   * and the light on things keep the table's). */
  vec3 smShoulder(vec3 sky,vec3 ray){
    vec3 off=ray-smSun;float chord2=dot(off,off),near=1.-smoothstep(.0012,.05,chord2);
    float l=dot(sky,vec3(.2126,.7152,.0722)),over=l-smKnee;
    if(smOn<.5||near<=0.||over<=0.)return sky;
    return sky*mix(1.,(smKnee+over/(1.+over/smKnee))/l,near);
  }
  /** The sun's disc and the glow of the air close round it. 'through' is what the clouds let by: thin cloud softens the limb. */
  vec3 sunAt(vec3 ray,float through){
    vec3 off=ray-smSun;float chord2=dot(off,off);
    vec3 dx=dFdx(ray),dy=dFdy(ray);
    if(chord2>.12)return vec3(0.);
    vec3 light=smSunAir*(smLobe(chord2,.97)*(1.-smoothstep(.03,.12,chord2)));
    float pixel=max(max(length(dx),length(dy)),1e-6);
    vec2 q=smPlane(off,smSunRight,smSunUp,smSunSquash)/SM_SUN;
    float r=length(q);
    if(r<4.){
      // The limb falls off in light, not across a smoothed edge: the tone curve flattens everything a few percent of the disc's
      // radiance and up to white, so a linear edge showed as a hard sticker. A fall of e every .06 of a radius leaves it soft to
      // the eye, and never faster than a pixel can follow; through cloud it spreads further.
      float fall=min(17.,2.2*SM_SUN/pixel)*mix(.3,1.,through),disc=exp(-max(r-.76,0.)*fall);
      float limb=1.-.6*(1.-sqrt(max(0.,1.-r*r)));
      vec3 colour=mix(smSunLow,smSunHigh,clamp(q.y*.5+.5,0.,1.));
      light+=colour*(disc*limb*smAbove(ray,pixel));
      // The brightest of the glow, hugging the limb: it carries the edge down into the sky over a few pixels.
      light+=colour*(.009*exp(-max(r-1.,0.)*2.)*(1.-smoothstep(3.,4.,r))*smAbove(ray,pixel));
    }
    return light;
  }
  // The light round the moon in the air, and what droplets of a passing thin cloud bend into a corona: a bluish white heart and a
  // russet rim nearly three degrees out.
  vec3 moonGlow(vec3 ray,float through){
    vec3 off=ray-smMoon;float chord2=dot(off,off);
    if(chord2>.06)return vec3(0.);
    float fade=1.-smoothstep(.015,.06,chord2),theta=sqrt(chord2);
    vec3 light=smMoonLight*(smLobe(chord2,.97)*.00022*fade*through);
    float thin=4.*through*(1.-through);
    if(thin>.01){
      float heart=exp(-theta*theta/(.026*.026)),rim=exp(-(theta-.044)*(theta-.044)/(.011*.011));
      light+=smMoonLight*thin*fade*(vec3(.86,.93,1.06)*(heart*.11)+vec3(1.,.66,.42)*(rim*.035));
    }
    return light;
  }
  /** All of it, to be added over the clouds: 'moon' is moonAt(ray), 'through' what the clouds let by. */
  vec3 skyBodies(vec3 ray,vec4 moon,float through){
    vec3 sunLight=sunAt(ray,through),glow=moonGlow(ray,through);
    if(smOn<.5)return vec3(0.);
    return (sunLight+moon.rgb)*through+glow;
  }
`;

export function createSunMoon() {
  const placeholder = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255]), 1, 1); placeholder.colorSpace = THREE.SRGBColorSpace; placeholder.needsUpdate = true;
  const uniforms = {
    smOn: { value: 1 },
    smSun: { value: new THREE.Vector3(0, 1, 0) }, smSunRight: { value: new THREE.Vector3(1, 0, 0) }, smSunUp: { value: new THREE.Vector3(0, 0, 1) },
    smSunLow: { value: new THREE.Color(0, 0, 0) }, smSunHigh: { value: new THREE.Color(0, 0, 0) }, smSunAir: { value: new THREE.Color(0, 0, 0) },
    smSunSquash: { value: 1 },
    smMoon: { value: new THREE.Vector3(0, -1, 0) }, smMoonRight: { value: new THREE.Vector3(1, 0, 0) }, smMoonUp: { value: new THREE.Vector3(0, 0, 1) },
    smMoonZenith: { value: new THREE.Vector3(0, 1, 0) }, smMoonLight: { value: new THREE.Color(0, 0, 0) }, smMoonSquash: { value: 1 },
    smMoonMap: { value: placeholder as THREE.Texture }, smKnee: { value: 1 },
  };
  let map: THREE.Texture | undefined, disposed = false;
  if (typeof document !== 'undefined') new THREE.TextureLoader().load('/sky/moon.webp', texture => {
    if (disposed) { texture.dispose(); return; }
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; map = texture; uniforms.smMoonMap.value = texture;
  });
  const pair = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z];
  const low = new THREE.Color(), high = new THREE.Color(), middle = new THREE.Color(), moonAir = new THREE.Color();
  const moonHigh = transmittance(Math.sin(MOON_HIGH)), moonHighParts: [number, number, number] = [moonHigh.r, moonHigh.g, moonHigh.b];
  let last = NaN;

  return {
    uniforms,
    /** `sun` towards the sun (the moon is opposite), `turn` how far the sky's paths are turned (sky.ts SUN_TURN), `haze` the
     * hour's thickness of air against a clear one, `exposure` the hour's (grade.ts). */
    update(sun: THREE.Vector3, turn: number, haze = 1, exposure = 1) {
      uniforms.smOn.value = perfOn('sunMoon') ? 1 : 0;
      const height = THREE.MathUtils.clamp(sun.y, -1, 1), elevation = Math.asin(height), moonElevation = -elevation;
      uniforms.smSun.value.copy(sun);
      uniforms.smMoon.value.copy(sun).negate();
      // The sun's up is the zenith's side, for refraction; the moon's is the pole's, for its face.
      const sunAxes = discAxes(pair(sun), [0, 1, 0]), moonAxes = discAxes(pair(uniforms.smMoon.value), celestialPole(turn));
      uniforms.smSunRight.value.set(...sunAxes.right); uniforms.smSunUp.value.set(...sunAxes.up);
      uniforms.smMoonRight.value.set(...moonAxes.right); uniforms.smMoonUp.value.set(...moonAxes.up);
      uniforms.smMoonZenith.value.set(...discAxes(pair(uniforms.smMoon.value), [0, 1, 0]).up);
      uniforms.smSunSquash.value = refractionSquash(elevation);
      uniforms.smMoonSquash.value = refractionSquash(moonElevation);
      if (!(Math.abs(height - last) < 5e-5)) {
        last = height;
        // Each disc's colour is the air's along the way to it (24 steps: a few microseconds, only as it moves).
        transmittance(Math.max(Math.sin(elevation - SUN_RADIUS), 0), low);
        transmittance(Math.max(Math.sin(elevation + SUN_RADIUS), 0), high);
        transmittance(Math.max(height, 0), middle);
        transmittance(Math.max(-height, 0), moonAir);
      }
      const sunUp = THREE.MathUtils.smoothstep(height, -.014, -.006), moonUp = THREE.MathUtils.smoothstep(-height, -.014, -.006);
      uniforms.smSunLow.value.copy(low).multiplyScalar(SUN_DISC * sunUp);
      uniforms.smSunHigh.value.copy(high).multiplyScalar(SUN_DISC * sunUp);
      // The glow is the light that crossed the air and was bent a little: more of it the longer the way, as the sun gets low.
      const airmass = 1 / (Math.max(height, 0) + .14);
      const glow = uniforms.smSunAir.value.copy(middle).multiplyScalar(SUN_ILLUMINANCE * SUN_GLOW_DEPTH * airmass * haze * THREE.MathUtils.smoothstep(height, -.02, .015));
      const most = GLOW_MOST / (GLOW_AT_LIMB * Math.max(exposure, 1e-3)), brightest = Math.max(glow.r, glow.g, glow.b);
      if (brightest > most) glow.multiplyScalar(most / brightest);
      uniforms.smKnee.value = SKY_SHOULDER / Math.max(exposure, 1e-3);
      const tint = moonTint([moonAir.r, moonAir.g, moonAir.b], moonHighParts);
      uniforms.smMoonLight.value.setRGB(tint[0], tint[1], tint[2]).multiplyScalar(MOON_DISC * moonUp);
    },
    dispose() { disposed = true; uniforms.smMoonMap.value = placeholder; map?.dispose(); placeholder.dispose(); },
  };
}
export type SunMoon = ReturnType<typeof createSunMoon>;
