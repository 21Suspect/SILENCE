import * as THREE from 'three';
import { FOREARM } from '../props/crew-arm';
import { EDGE, OWN_FAR, OWN_NEAR, SUN_HALF } from './body-shadows-math';

/**
 * The shadows hikers throw in the sun and the moon. The sun's shadow map is redrawn a slice at a time as the sun moves (shadows.ts), so
 * whoever walks would drag a shadow behind them; hikers had none, only a soft patch under the boots, and looked pasted on in every
 * clearing. Here each hiker is thirteen capsules on their joints, and the pass that puts the ambient light in (post/ambient-light.ts),
 * which knows how much of a pixel is the key light, asks for each lit pixel whether one of them stands in the way. The shadow is this
 * frame's, sharp at the boots and softer with distance. The player's own body is one of them.
 */
type Side = { s: number; arm: THREE.Object3D; elbow: THREE.Object3D; leg: THREE.Object3D; calf: THREE.Object3D; foot: THREE.Object3D };
export type Body = { root: THREE.Object3D; torso: THREE.Object3D; head: THREE.Object3D; sides: readonly Side[]; packed: () => boolean };

export const MAX_BODIES = 4, CAPSULES = 13;
const REACH = 1.25;
/** Past this a hiker's shadow is a few pixels of a floor seen edge on (metres). */
const FAR = 70;
const bodies = new Set<Body>();
/** A hiker throws a shadow from now on, for as long as they hang in a scene and are visible; returns how to stop it. */
export function throwsShadow(body: Body) { bodies.add(body); return () => { bodies.delete(body); }; }

/** Nearer than this to a torch a body is whoever holds it (or is carried by them): it would blot out the whole beam. */
const HOLDER = .95;
const EYE = new THREE.Vector3(), AT = new THREE.Vector3();
/** How far a body is from a light whose shadow map takes hikers (`userData.bodies` on its shadow camera: a torch), or 0 if it is not to be drawn there. */
export function takesBodies(light: THREE.Camera, torso: THREE.Object3D) {
  if (!light.userData.bodies) return 0;
  const away = EYE.setFromMatrixPosition(light.matrixWorld).distanceTo(AT.setFromMatrixPosition(torso.matrixWorld));
  return away > HOLDER ? away : 0;
}
/** Does anyone stand in a beam from `from` along `along` (a unit vector) with this half angle and reach? They breathe and sway, so its shadows are never still. */
export function bodyInBeam(scene: THREE.Object3D, from: THREE.Vector3, along: THREE.Vector3, angle: number, reach: number) {
  for (const { root, torso } of bodies) {
    const away = AT.setFromMatrixPosition(torso.matrixWorld).sub(from).length();
    // A body is up to a metre and a bit across its joints: part of it is in the beam before its middle is.
    if (away > HOLDER && away < reach && (away < REACH || AT.angleTo(along) < angle + Math.asin(REACH / away)) && shown(root, scene)) return true;
  }
  return false;
}

export function bodyShadowUniforms() {
  const list = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
  return { bodyCount: { value: 0 }, bodyRound: { value: list(MAX_BODIES) }, bodyA: { value: list(MAX_BODIES * CAPSULES) }, bodyB: { value: list(MAX_BODIES * CAPSULES) } };
}

const P = new THREE.Vector3(), near: { body: Body; away: number }[] = [];
const shown = (o: THREE.Object3D, scene: THREE.Object3D) => { let q: THREE.Object3D | null = o; for (; q && q !== scene; q = q.parent) if (!q.visible) return false; return q === scene; };

/** Puts the nearest hikers' capsules into the uniforms, from the matrices the frame was drawn with. */
export function gatherBodies(scene: THREE.Object3D, eye: THREE.Vector3, u: ReturnType<typeof bodyShadowUniforms>) {
  near.length = 0;
  for (const body of bodies) if (shown(body.root, scene)) { const away = P.setFromMatrixPosition(body.torso.matrixWorld).distanceTo(eye); if (away < FAR) near.push({ body, away }); }
  near.sort((a, b) => a.away - b.away);
  const count = u.bodyCount.value = Math.min(MAX_BODIES, near.length);
  for (let i = 0; i < count; i++) {
    const { torso, head, sides, packed } = near[i].body; let k = i * CAPSULES;
    const put = (from: THREE.Object3D, ax: number, ay: number, az: number, to: THREE.Object3D, bx: number, by: number, bz: number, r: number) => {
      P.set(ax, ay, az).applyMatrix4(from.matrixWorld); u.bodyA.value[k].set(P.x, P.y, P.z, r);
      P.set(bx, by, bz).applyMatrix4(to.matrixWorld); u.bodyB.value[k++].set(P.x, P.y, P.z, 0);
    };
    put(head, 0, -.02, .01, head, 0, .055, .005, .118);
    put(torso, -.075, .06, 0, torso, -.085, .44, 0, .115); put(torso, .075, .06, 0, torso, .085, .44, 0, .115);
    if (packed()) put(torso, 0, .10, .26, torso, 0, .52, .27, .13); else put(torso, 0, .2, 0, torso, 0, .4, 0, .11);
    put(sides[0].leg, 0, .02, 0, sides[1].leg, 0, .02, 0, .1);
    for (const { arm, elbow, leg, calf, foot } of sides) {
      put(arm, 0, -.01, 0, elbow, 0, 0, 0, .068); put(elbow, 0, 0, 0, elbow, 0, -FOREARM - .1, 0, .048);
      put(leg, 0, -.05, 0, calf, 0, 0, 0, .078); put(calf, 0, 0, 0, foot, 0, -.02, 0, .062);
    }
    P.setFromMatrixPosition(torso.matrixWorld); u.bodyRound.value[i].set(P.x, P.y, P.z, REACH);
  }
}

/** GLSL: `sunPastBodies(p)`, the share of the key light the hikers leave at a point. `sunDirection` as the pass has it. */
export const BODY_SHADOW_GLSL = `
  uniform int bodyCount;uniform vec4 bodyRound[${MAX_BODIES}],bodyA[${MAX_BODIES * CAPSULES}],bodyB[${MAX_BODIES * CAPSULES}];
  float sunPastBodies(vec3 p){
    float left=1.;
    for(int i=0;i<${MAX_BODIES};i++){
      if(i>=bodyCount)break;
      vec3 to=bodyRound[i].xyz-p;float ahead=dot(to,sunDirection),wide=bodyRound[i].w+max(ahead,0.)*${SUN_HALF.toFixed(4)};
      if(ahead<-wide||dot(to,to)-ahead*ahead>wide*wide)continue;
      float near=0.,far=0.,gap=1e9;
      for(int k=i*${CAPSULES};k<(i+1)*${CAPSULES};k++){
        vec3 axis=bodyB[k].xyz-bodyA[k].xyz,from=p-bodyA[k].xyz;float r=bodyA[k].w;
        float len=max(dot(axis,axis),1e-6),lean=dot(axis,sunDirection),along=dot(axis,from),back=dot(sunDirection,from);
        float s=clamp((along-lean*back)/max(len-lean*lean,1e-6),0.,1.),t=max(0.,s*lean-back),edge=${EDGE.toFixed(4)}+t*${SUN_HALF.toFixed(4)};
        float hidden=t>0.?1.-smoothstep(r-edge,r+edge,length(from+sunDirection*t-axis*s)):0.;
        near=max(near,hidden);far=max(far,hidden*smoothstep(${(OWN_FAR * .6).toFixed(3)},${OWN_FAR.toFixed(3)},t));
        gap=min(gap,length(from-axis*clamp(along/len,0.,1.))-r);
      }
      float own=1.-smoothstep(${OWN_NEAR.toFixed(3)},${(OWN_NEAR * 2).toFixed(3)},gap);
      left*=1.-mix(near,far,own);
    }
    return left;
  }
`;
