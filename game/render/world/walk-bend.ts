/**
 * Draws growth giving way to hikers (docs/forest.md section 8): the stem springs of sim/world/stem-sway.ts bend young trees and
 * thin standing ones in the vertex shader, and the trail of sim/world/tread.ts keeps the low plants down for a moment
 * (undergrowth.ts has that code). Both reach the card as a few uniforms; no instance buffer is written, and an instance is
 * found by where its foot stands, so a bend carries across a batch rebuild and both levels of detail.
 */
import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { createStemSway, type Stem, type StemBend, type StemBrush, type Walker } from '../../sim/world/stem-sway';
import { createTread, type TreadPoint } from '../../sim/world/tread';

/** Stems bent at once, the clusters they stand in, the hikers whose bodies part their twigs, and trail points. 42 and 18 vertex uniform vectors. */
export const STEM_SLOTS = 16, STEM_ZONES = 4, STEM_BODIES = 4, TREAD_SLOTS = 16;
/** Twigs keep this far from a hiker's middle (m), or this share of the way there: a stronger push (.55 and .75) drew the needle sprays out into long blades. */
export const TWIG_CLEAR = .5, TWIG_SHARE = .55;

export type StemUniforms = { uStemFoot: { value: Float32Array }; uStemBend: { value: Float32Array }; uStemZone: { value: Float32Array }; uStemCount: { value: number }; uStemBody: { value: Float32Array } };
export type TreadUniforms = { uTread: { value: Float32Array }; uTreadZone: { value: THREE.Vector4 }; uTreadCount: { value: number } };
export const stemUniforms = (): StemUniforms => ({
  uStemFoot: { value: new Float32Array(STEM_SLOTS * 4) }, uStemBend: { value: new Float32Array(STEM_SLOTS * 4) },
  uStemZone: { value: new Float32Array(STEM_ZONES * 4) }, uStemCount: { value: 0 }, uStemBody: { value: new Float32Array(STEM_BODIES * 4) },
});
export const treadUniforms = (): TreadUniforms => ({ uTread: { value: new Float32Array(TREAD_SLOTS * 4) }, uTreadZone: { value: new THREE.Vector4() }, uTreadCount: { value: 0 } });

// The bend is a turn about the foot by an angle that grows with the height (stemProfile in stem-sway.ts): a point keeps its
// distance from the foot, so nothing stretches, and leaves and twigs go with the wood at their height. The upper part takes the
// lagging push. One instance in a few thousand does more than compare its foot with four circles.
// The twigs of such a stem part round the body itself: a point out from the stem moves off the hiker's middle, further the nearer it
// is (TWIG_SHARE of the way to TWIG_CLEAR), so they slide past the shoulders and never through the eyes. It follows the body and
// nothing else, so it starts and ends at nothing, and the wood at the stem keeps still.
const stemGLSL = `
#define STEM_SLOTS ${STEM_SLOTS}
#define STEM_ZONES ${STEM_ZONES}
#define STEM_BODIES ${STEM_BODIES}
uniform vec4 uStemBody[STEM_BODIES];
uniform vec4 uStemFoot[STEM_SLOTS];
uniform vec4 uStemBend[STEM_SLOTS];
uniform vec4 uStemZone[STEM_ZONES];
uniform int uStemCount;
vec3 gStemAxis=vec3(1.,0.,0.),gStemScale=vec3(1.);float gStemAngle=0.;bool gStemMet=false;
void stemSetup(){
#ifdef USE_INSTANCING
  if(uStemCount==0)return;
  vec2 stemFoot=instanceMatrix[3].xz;
  bool stemClose=false;
  for(int i=0;i<STEM_ZONES;i++){vec2 off=stemFoot-uStemZone[i].xy;if(dot(off,off)<uStemZone[i].z)stemClose=true;}
  if(!stemClose)return;
  for(int i=0;i<STEM_SLOTS;i++){
    if(i>=uStemCount)break;
    if(any(greaterThan(abs(stemFoot-uStemFoot[i].xy),vec2(.02))))continue;
    vec3 sx=instanceMatrix[0].xyz,sz=instanceMatrix[2].xyz;
    vec3 scale=vec3(length(sx),length(instanceMatrix[1].xyz),length(sz));
    gStemMet=true;gStemScale=scale;
    float h=max(position.y*scale.y,0.),a=uStemFoot[i].z,spread=uStemFoot[i].w,k=min(h/a,1.);
    float share=h<a?.5*k*k*(3.-k):1.+spread*(1.-exp(-1.5*(h-a)/(a*spread)));
    vec2 push=mix(uStemBend[i].xy,uStemBend[i].zw,smoothstep(a,a*2.2,h))*share;
    // The push in the instance's own frame, which is only turned about the vertical.
    vec2 local=vec2(dot(sx.xz,push)/scale.x,dot(sz.xz,push)/scale.z);
    float reach=length(local);
    if(reach<1e-5)return;
    gStemAngle=reach/max(h,.05);gStemAxis=vec3(local.y,0.,-local.x)/reach;
    return;
  }
#endif
}
vec3 stemTurn(vec3 v){float c=cos(gStemAngle);return v*c+cross(gStemAxis,v)*sin(gStemAngle)+gStemAxis*dot(gStemAxis,v)*(1.-c);}
vec3 stemPosition(vec3 p){
  if(!gStemMet)return p;
  vec3 q=gStemAngle==0.?p:stemTurn(p*gStemScale)/gStemScale;
#ifdef USE_INSTANCING
  float give=smoothstep(.08,.45,length(p.xz*gStemScale.xz));
  if(give>0.){
    vec3 at=(instanceMatrix*vec4(q,1.)).xyz;vec2 part=vec2(0.);
    for(int i=0;i<STEM_BODIES;i++){
      vec4 body=uStemBody[i];if(body.w<=0.)continue;
      vec2 off=at.xz-body.xz;float d=length(off);
      if(d<${TWIG_CLEAR})part+=off/max(d,.03)*(${TWIG_CLEAR}-d)*${TWIG_SHARE}*smoothstep(body.y,body.y+.4,at.y)*(1.-smoothstep(body.y+body.w,body.y+body.w+.35,at.y));
    }
    part*=give;
    q.x+=dot(instanceMatrix[0].xz,part)/(gStemScale.x*gStemScale.x);q.z+=dot(instanceMatrix[2].xz,part)/(gStemScale.z*gStemScale.z);
  }
#endif
  return q;
}
vec3 stemNormal(vec3 n){return gStemAngle==0.?n:stemTurn(n/gStemScale)*gStemScale;}
`;

/** Adds the bend to a vertex shader, lit or depth. It goes in just before the projection, after everything a material already
 *  does to the point (wind, root arms) and after what pins bark and moss to the world, so their patterns stay on the surface. */
export function patchStemShader(shader: { vertexShader: string }) {
  if (!shader.vertexShader.includes('#include <project_vertex>')) throw new Error('walk-bend: no project_vertex to bend before');
  shader.vertexShader = stemGLSL + shader.vertexShader
    .replace(/void main\s*\(\s*\)\s*\{/, 'void main(){\n stemSetup();')
    // (A depth shader includes this only under displacement mapping, which none of these use.)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal=stemNormal(objectNormal);')
    .replace('#include <project_vertex>', 'transformed=stemPosition(transformed);\n#include <project_vertex>');
}

/** The bends into the uniforms, and round them at most `STEM_ZONES` circles outside which no instance looks further. */
export function packStems(bends: readonly StemBend[], into: StemUniforms) {
  const foot = into.uStemFoot.value, push = into.uStemBend.value, count = Math.min(bends.length, STEM_SLOTS);
  const zones: { x: number; z: number; r: number }[] = [];
  for (let i = 0; i < count; i++) {
    const b = bends[i];
    foot[i * 4] = b.x; foot[i * 4 + 1] = b.z; foot[i * 4 + 2] = b.contact; foot[i * 4 + 3] = b.spread;
    push[i * 4] = b.dx; push[i * 4 + 1] = b.dz; push[i * 4 + 2] = b.qx; push[i * 4 + 3] = b.qz;
    let near: typeof zones[number] | undefined, best = Infinity;
    for (const zone of zones) { const d = Math.hypot(b.x - zone.x, b.z - zone.z); if (d < best) { best = d; near = zone; } }
    if (near && (best < 6 || zones.length === STEM_ZONES)) near.r = Math.max(near.r, best + .5);
    else zones.push({ x: b.x, z: b.z, r: .5 });
  }
  const circle = into.uStemZone.value;
  circle.fill(0);
  zones.forEach((zone, i) => { circle[i * 4] = zone.x; circle[i * 4 + 1] = zone.z; circle[i * 4 + 2] = zone.r * zone.r; });
  into.uStemCount.value = count;
}

/** The hikers nearest the eye, their feet and how tall they stand: what the twigs part round. */
export function packBodies(walkers: readonly Walker[], eye: { x: number; z: number }, into: StemUniforms) {
  const data = into.uStemBody.value, far = (w: Walker) => (w.x - eye.x) ** 2 + (w.z - eye.z) ** 2;
  data.fill(0);
  (walkers.length > STEM_BODIES ? [...walkers].sort((a, b) => far(a) - far(b)) : walkers).slice(0, STEM_BODIES)
    .forEach((w, i) => { data[i * 4] = w.x; data[i * 4 + 1] = w.y; data[i * 4 + 2] = w.z; data[i * 4 + 3] = w.crouch ? 1.15 : 1.75; });
}

export function packTread(points: readonly TreadPoint[], into: TreadUniforms) {
  const data = into.uTread.value, count = Math.min(points.length, TREAD_SLOTS);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const p = points[i];
    data[i * 4] = p.x; data[i * 4 + 1] = p.z; data[i * 4 + 2] = p.strength; data[i * 4 + 3] = p.y;
    x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z);
  }
  // A little past the press's reach (.75 m).
  if (count) into.uTreadZone.value.set(x0 - .8, z0 - .8, x1 + .8, z1 + .8);
  into.uTreadCount.value = count;
}

/** The whole of it for one forest: `stemsNear` lists the stems that can give way. */
export function createWalkBend(stemsNear: (x: number, z: number, radius: number, into: Stem[]) => void) {
  const sway = createStemSway(stemsNear), tread = createTread();
  const stems = stemUniforms(), trodden = treadUniforms();
  const none: readonly StemBrush[] = [];
  let moved = false;
  return {
    treadUniforms: trodden,
    stemUniforms: stems,
    /** Lets a material's instances bend: every level and pass of what can give way takes this. */
    bend(material: THREE.Material) {
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        compile.call(material, shader, renderer);
        patchStemShader(shader);
        Object.assign(shader.uniforms, stems);
      };
      material.customProgramCacheKey = () => `${key}-stems-v2`;
    },
    /** Once a frame. Returns the stems newly met, for their sound. `calm` is the reduced motion setting. */
    update(dt: number, walkers: readonly Walker[], eye: { x: number; z: number }, calm = false): readonly StemBrush[] {
      moved = false;
      if (!perfOn('stemBend')) {
        sway.clear(); tread.clear(); stems.uStemCount.value = trodden.uTreadCount.value = 0;
        return none;
      }
      if (!(dt > 0)) return none;
      const brushes = sway.step(dt, walkers, calm);
      tread.step(dt, walkers, eye.x, eye.z);
      packStems(sway.bends(eye.x, eye.z, STEM_SLOTS), stems);
      packBodies(walkers, eye, stems);
      packTread(tread.points(TREAD_SLOTS), trodden);
      moved = sway.moving;
      return brushes;
    },
    /** Something bent moved in the last update (never while paused: the torch's shadow is left as it is). */
    get moving() { return moved; },
  };
}
export type WalkBend = ReturnType<typeof createWalkBend>;
