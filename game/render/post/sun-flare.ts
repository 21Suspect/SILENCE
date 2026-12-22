import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { CLOUD_DOME_GLSL, cloudDomeUniforms } from '../world/cloud-map';
import { transmittance } from '../world/sky-model';
import { MOON_RADIUS, SUN_RADIUS } from '../world/sun-moon-math';
import { GHOSTS, MOON_FLARE, NEAR_LIMIT, VEIL_LIMIT, discSamples, easeShare, frameFade, gazeStrength, glassPattern, horizonShare, outsideFrame, rayPattern, screenOf } from './sun-flare-math';

/**
 * Looking towards the sun through the walker's dark wraparound glacier glasses: a veil of scattered light round it, thin uneven
 * rays from lashes and scratches, two or three very faint reflections between lens and eye, a hint of light on the frame's edge,
 * and the dust on the glass lit close to the sun. A hint of the veil and the rays with the moon. Added by the final image
 * (final-image.ts) to the picture the eye sees, screened and held under a hard limit, so it never blinds or hides anything.
 *
 * How much of the light shows is found on the GPU in a target of one pixel: the depth buffer at twenty points over the disc
 * (trunks and hills hide it, branches part of it, a roof all of it), what the clouds let through (cloud-map.ts) and the mist's
 * transmittance, eased over some 75 ms. Nothing is read back. With no light in or near the view nothing is drawn at all.
 */

export type FlareInput = {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  /** The opaque scene's depth: 1 is open sky. */
  depth: THREE.Texture;
  /** The mist's march (atmosphere.ts): r is what it lets through along each ray. */
  mist?: THREE.Texture | null;
};

const number = (v: number) => { const s = v.toPrecision(9); return /[.e]/.test(s) ? s : s + '.'; };
const vec2 = (v: readonly [number, number]) => `vec2(${number(v[0])},${number(v[1])})`;

const ghost = (i: number) => `(.5+(flareLight.xy-.5)*${number(GHOSTS[i])})`;

/** For the final image's shader. `sunFlare(colour, uv, screen)`: the picture seen through the glasses; uv the scene's own coordinate of
 * this pixel (after the lens's bend), screen the pixel's. */
export const SUN_FLARE_GLSL = `
  uniform sampler2D flareSeen,flareRays,flareGlass;
  /** xy the light on the screen, z its strength here (0: draw nothing), w 1 for the sun and 0 for the moon. */
  uniform vec4 flareLight;
  /** x the picture's width over its height, y the turn of the ray pattern, z how near the middle of the view the light is. */
  uniform vec3 flareView;uniform vec3 flareTint;
  // A soft reflection with the outline of a lens: wider than tall, a shade brighter towards its rim.
  float flareGhost(vec2 uv,vec2 centre,float size){
    float r=length((uv-centre)*vec2(flareView.x,1.)/vec2(size*1.35,size));
    return (1.-smoothstep(.74,1.,r))*(.42+.58*smoothstep(.2,.92,r));
  }
  vec3 sunFlare(vec3 colour,vec2 uv,vec2 screen){
    float seen=textureLod(flareSeen,vec2(.5),0.).r,amount=flareLight.z*seen;
    if(amount<=.002)return colour;
    vec2 wide=vec2(flareView.x,1.),q=(uv-flareLight.xy)*wide;
    float d=length(q);
    float limit=${number(VEIL_LIMIT)}+${number(NEAR_LIMIT - VEIL_LIMIT)}*(1.-smoothstep(.07,.26,d));
    // The veil: light scattered in lens and eye, steep by the light and faint and wide further out (sun-flare-math.ts veilAt).
    vec3 add=flareTint*(flareView.z*(.07*exp(-d*d*4.)+.25/(1.+d*d/(.055*.055))));
    if(d<.3){
      // Short, faint streaks off lashes and fine scratches: a texture round the light, not a star.
      vec4 ray=textureLod(flareRays,vec2(atan(q.y,q.x)*.15915494+flareView.y,.5),0.);
      // Partly behind something, the light comes through from another part of the glass: other scratches show.
      float partly=4.*seen*(1.-seen);
      float rays=ray.r*exp(-d/(.01+.05*ray.g*sqrt(seen)))+ray.b*partly*.8*exp(-d/(.01+.045*ray.a));
      add+=flareTint*(rays*.2*flareView.z*smoothstep(.006,.022,d)*(1.-smoothstep(.2,.3,d)));
    }
    float sunny=flareLight.w;
    vec2 from=(flareLight.xy-.5)*wide;
    float off=length(from);
    float lens=0.;
    if(sunny>0.){
      // Wiped smears and dust on the glass, which only the light brings out: mixed in like the reflections below, or a bright sky
      // would swallow them.
      vec2 glass=textureLod(flareGlass,vec2((screen.x-.5)*flareView.x/2.4+.5,screen.y),0.).rg;
      lens=min(glass.r*exp(-d*d/(.24*.24))*.8+glass.g*exp(-d*d/(.34*.34))*.45,.6)*amount;
      // Near the edge of the view the frame catches it: a thin arc at the lens's rim, on the light's side.
      vec2 p=(screen-.5)*wide;
      float rim=length(p/vec2(flareView.x*.56,.6)),side=max(dot(p,from)/max(length(p)*off,1e-4),0.);
      float band=exp(-(rim-1.)*(rim-1.)/(.014*.014))+.4*exp(-(rim-1.04)*(rim-1.04)/(.06*.06));
      add+=flareTint*(band*pow(side,10.)*smoothstep(.3,.65,off)*(1.-smoothstep(1.,1.4,off))*.16);
    }
    vec3 lit=colour+min(add,vec3(limit))*amount*max(1.-colour,0.);
    // Only ever brighter: mixed plainly, a low sun's orange showed the specks as reddish dirt against a white sky.
    lit=mix(lit,max(lit,mix(vec3(1.),flareTint,.6)),lens);
    if(sunny>0.){
      // Light off the back of the curved lens, on the far side of the middle from the sun: soft rounded patches in the coating's
      // amber and green, and part of an arc. Mixed in as a tint, so they show against a bright sky as well as against the wood.
      float apart=smoothstep(.07,.24,off)*(1.-smoothstep(.8,1.1,off))*amount;
      if(apart>0.){
        lit=mix(lit,vec3(.86,.58,.27),flareGhost(uv,${ghost(0)},.085)*.085*apart);
        lit=mix(lit,vec3(.24,.70,.60),flareGhost(uv,${ghost(1)},.16)*.075*apart);
        lit=mix(lit,vec3(.93,.70,.38),flareGhost(uv,${ghost(2)},.038)*.11*apart);
        vec2 centre=.5-(flareLight.xy-.5)*.55,a=(uv-centre)*wide;
        float r=length(a),facing=max(dot(a,from)/max(r*off,1e-4),0.),ring=r-.25;
        float arc=exp(-ring*ring/(.026*.026))*pow(facing,6.);
        lit=mix(lit,mix(vec3(.46,.70,.62),vec3(.86,.66,.42),smoothstep(-.03,.03,ring)),arc*.075*apart);
      }
    }
    // Held under the limit whatever falls together: nothing in the world is hidden by it.
    return colour+clamp(lit-colour,-vec3(limit),vec3(limit));
  }
`;

const samples = discSamples();
const SEEN_SHADER = `
  precision highp float;precision highp sampler2D;
  uniform sampler2D tDepth,tMist,tBefore;uniform vec2 centre,radius;uniform vec3 light;uniform float keep,share,misty,fresh;
  ${CLOUD_DOME_GLSL}
  const vec2 POINTS[${samples.length}]=vec2[${samples.length}](${samples.map(vec2).join(',')});
  void main(){
    float seen=0.;
    // Past the frame's edge the edge itself answers: a wall or canopy there is taken to go on.
    for(int i=0;i<${samples.length};i++)seen+=step(.999999,textureLod(tDepth,clamp(centre+POINTS[i]*radius,vec2(.002),vec2(.998)),0.).r);
    seen*=share/${number(samples.length)}*cloudsAt(light).a;
    if(misty>.5)seen*=textureLod(tMist,clamp(centre,vec2(.002),vec2(.998)),0.).r;
    // Back from a rest it comes up from nothing, not from what showed when it left.
    gl_FragColor=vec4(mix(seen,textureLod(tBefore,vec2(.5),0.).r*(1.-fresh),keep));
  }
`;

export function createSunFlare(renderer: THREE.WebGLRenderer) {
  const one = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const seen = [one(), one()];
  const rays = new THREE.DataTexture(rayPattern(), 1024, 1, THREE.RGBAFormat);
  rays.wrapS = THREE.RepeatWrapping; rays.magFilter = rays.minFilter = THREE.LinearFilter; rays.needsUpdate = true;
  const glass = new THREE.DataTexture(glassPattern(), 512, 512, THREE.RGFormat);
  glass.magFilter = glass.minFilter = THREE.LinearFilter; glass.needsUpdate = true;
  /** Read by the final image's shader. */
  const uniforms = {
    flareSeen: { value: seen[0].texture as THREE.Texture }, flareRays: { value: rays as THREE.Texture }, flareGlass: { value: glass as THREE.Texture },
    flareLight: { value: new THREE.Vector4(.5, .5, 0, 1) }, flareView: { value: new THREE.Vector3(16 / 9, 0, 1) }, flareTint: { value: new THREE.Color(1, 1, 1) },
  };
  const pass = {
    ...cloudDomeUniforms,
    tDepth: { value: null as THREE.Texture | null }, tMist: { value: null as THREE.Texture | null }, tBefore: { value: seen[1].texture as THREE.Texture },
    centre: { value: new THREE.Vector2() }, radius: { value: new THREE.Vector2() }, light: { value: new THREE.Vector3() },
    keep: { value: 0 }, share: { value: 0 }, misty: { value: 0 }, fresh: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({ uniforms: pass, depthTest: false, depthWrite: false, fragmentShader: SEEN_SHADER, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}' });
  const scene = new THREE.Scene(), camera = new THREE.Camera(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false; scene.add(quad);
  const toView = new THREE.Matrix3(), light = new THREE.Vector3(), view = new THREE.Vector3(), air = new THREE.Color(), white = new THREE.Color(1, 1, 1);
  let index = 0, resting = true, built = false, airAt = NaN;

  const draw = () => {
    index = 1 - index;
    pass.tBefore.value = seen[1 - index].texture;
    const saved = renderer.getRenderTarget();
    renderer.setRenderTarget(seen[index]); renderer.render(scene, camera); renderer.setRenderTarget(saved);
    uniforms.flareSeen.value = seen[index].texture;
  };

  return {
    uniforms,
    /** The one-pixel target that holds how much of the light shows, for measurements. */
    get target() { return seen[index]; },
    /** How strong the glare may be this frame, and where; draws the one-pixel visibility when it can show at all. */
    update(input: FlareInput | undefined, dt: number) {
      // Linked with the first frame, behind the loading veil, not at the first look towards the sun.
      if (!built && input) { built = true; pass.tDepth.value = input.depth; pass.share.value = 0; draw(); }
      uniforms.flareLight.value.z = 0;
      const data = input?.scene.userData, key = data?.sunDirection as THREE.Vector3 | undefined, sunHeight = data?.solarElevation as number | undefined;
      if (!input || !key || sunHeight === undefined || data!.lensFlare !== true || !perfOn('sunFlare')) { resting = true; return; }
      // The key light is the sun by day and the moon by night (sky.ts); the sun's disc is still up a little after that turns.
      light.copy(key); if (sunHeight < -.006) light.negate();
      const moon = light.y <= -SUN_RADIUS; if (moon) light.negate();
      const radius = moon ? MOON_RADIUS : SUN_RADIUS, up = horizonShare(Math.asin(THREE.MathUtils.clamp(light.y, -1, 1)), radius);
      const cam = input.camera, e = cam.projectionMatrix.elements, tanX = 1 / e[0], tanY = 1 / e[5];
      view.copy(light).applyMatrix3(toView.setFromMatrix4(cam.matrixWorld).transpose());
      const fade = up * frameFade(outsideFrame([view.x, view.y, view.z], tanX, tanY));
      const at = fade > 0 ? screenOf([view.x, view.y, view.z], tanX, tanY) : null;
      if (!at) { resting = true; return; }
      const height = Math.max(light.y, 0);
      if (!(Math.abs(height - airAt) < 1e-3)) { airAt = height; transmittance(height, air); }
      // Weaker as the air takes the light's strength near the horizon; the moon's only in the dark.
      const brightness = Math.min(1, Math.pow(air.r * .2126 + air.g * .7152 + air.b * .0722, .25));
      const strength = moon ? MOON_FLARE * brightness * THREE.MathUtils.smoothstep(-sunHeight, 0, .1) : brightness;
      const aspect = tanX / tanY, calm = data!.calmFlare === true;
      uniforms.flareLight.value.set(at[0], at[1], strength * fade, moon ? 0 : 1);
      // The rays turn a little with where the light meets the glass and with the head's lean; held still with reduced motion.
      const lean = Math.atan2(cam.matrixWorld.elements[1], cam.matrixWorld.elements[5]);
      uniforms.flareView.value.set(aspect, calm ? 0 : (at[0] - .5) * .085 + (at[1] - .5) * .06 + lean * .12, gazeStrength(Math.hypot((at[0] - .5) * aspect, at[1] - .5)));
      const most = Math.max(air.r, 1e-6);
      uniforms.flareTint.value.setRGB(1, air.g / most, air.b / most).lerp(white, .25);
      if (moon) uniforms.flareTint.value.lerp(white, .5);
      pass.tDepth.value = input.depth; pass.tMist.value = input.mist ?? null; pass.misty.value = input.mist ? 1 : 0;
      pass.centre.value.set(at[0], at[1]); pass.radius.value.set(radius / tanX * .5, radius / tanY * .5); pass.light.value.copy(light);
      pass.share.value = 1;
      pass.keep.value = 1 - easeShare(dt, calm); pass.fresh.value = resting ? 1 : 0; resting = false;
      draw();
    },
    dispose() { for (const t of seen) t.dispose(); rays.dispose(); glass.dispose(); material.dispose(); quad.geometry.dispose(); },
  };
}
export type SunFlare = ReturnType<typeof createSunFlare>;
