import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFlareAudio } from '../../audio/flare-audio';
import { LIGHT_TUNING } from '../../core/light-tuning';
import { FLARE, flarePosition, flareStrength } from '../../sim/player/flare';
import type { BurningFlare } from '../../sim/player/flare-pocket';
import { flareSites, type FlareSite } from '../../sim/world/flare-sites';
import { exposureOf, type Grade } from '../post/final-image';
import { litInEveryPass } from '../world/pass-lights';
import type { Interaction } from './interaction';

/**
 * Road flares, on the ground and burning. A burning one is a white-hot head in a red-orange glow, a short spitting jet and
 * slag sparks that skitter on the ground, smoke that goes off with the wind, a hot patch and a scorch under it, and the light.
 *
 * Budget: at rest, nothing but the sticks. Each burning flare is three small draws whose particles move in the vertex shader
 * (no buffer is written per frame), and ONE point light serves whichever flare is nearest. It always exists, dark, so the
 * scene's materials are never rebuilt for another light when the first one is struck.
 */
type Options = {
  scene: THREE.Scene; interaction: Interaction; heightAt(x: number, z: number): number;
  taken(id: string): boolean; count(): number; collect(id: string): void;
  burning(): readonly BurningFlare[]; reducedMotion?(): boolean;
};

export const FLARE_LIGHT = { candela: 11, reach: 18, decay: 1.8, lift: .4 } as const;
/** Burning flares drawn at once (an island holds five), and the burnt-out ends left lying about. */
const SLOTS = 6, STUBS = 8, FAR = 45;
/** Seconds its smoke and embers outlast the flame. */
const LINGER = 5;
/** Downwind, the way the mist drifts. */
const WIND = new THREE.Vector2(-.94, -.33);
const HALF = .12, RADIUS = .0135, TIP = .092;
const UP = new THREE.Vector3(0, 1, 0);

function tube(radius: number, length: number, y: number, hex: number) {
  const g = new THREE.CylinderGeometry(radius, radius, length, 12).translate(0, y, 0);
  const colour = new THREE.Color(hex), colours = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < colours.length; i += 3) { colours[i] = colour.r; colours[i + 1] = colour.g; colours[i + 2] = colour.b; }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}
function merged(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}
// Red waxed card with its printed label and the butt plug; the striker cap is separate, since a burning one has lost it.
const bodyShape = () => merged([
  tube(RADIUS, TIP + HALF, (TIP - HALF) / 2, 0xa51d16), tube(RADIUS + .0004, .07, -.035, 0xcfc4a4), tube(RADIUS + .0007, .012, -.02, 0x2a1b14),
  tube(RADIUS + .001, .014, -HALF + .004, 0x1a1716),
]);
const capShape = () => merged([tube(RADIUS + .003, .045, TIP + .012, 0x151312), tube(RADIUS + .0042, .006, TIP - .008, 0x3a3432)]);

const COMMON = `float hash(float n){return fract(sin(n*91.3458)*47453.5453);}`;
/** Head, halo, jet and sparks, in one draw. */
const FIRE_VERTEX = `
  attribute vec2 corner;attribute vec4 aSeed;attribute float aKind;
  uniform vec3 uTip,uAxis;uniform float uTime,uAge,uStrength,uGain,uGround,uViewHeight,uCalm;
  varying vec2 vP;varying vec3 vColour;varying float vLen,vSoft;
  ${COMMON}
  void main(){
    vec3 pos=uTip,tail=uTip,col=vec3(0.);float size=0.,soft=1.,keep=0.;
    if(aKind<.5){
      pos=uTip+uAxis*.012;tail=pos;soft=0.;keep=.22;
      size=.03*(.85+.3*mix(hash(floor(uTime*31.)),.5,uCalm))*(.4+.6*uStrength);
      col=vec3(1.,.72,.58)*11.*uStrength;
    }else if(aKind<1.5){
      pos=uTip+vec3(0.,.04,0.);tail=pos;
      // Never so small far off that the crew cannot see where it is burning.
      size=max(.4,length((modelViewMatrix*vec4(pos,1.)).xyz)*.011)*(.9+.2*mix(hash(floor(uTime*17.)),.5,uCalm));
      col=vec3(1.,.11,.035)*.7*uStrength;keep=1.;
    }else if(aKind<2.5){
      float life=.07+.1*aSeed.y,cycle=uTime/life+aSeed.x,t=fract(cycle),k=floor(cycle);
      vec3 j=vec3(hash(k+aSeed.z*17.),hash(k+aSeed.w*29.),hash(k+aSeed.x*43.))-.5;
      pos=uTip+(uAxis*(.015+.2*t*(.5+aSeed.z))+vec3(0.,.1*t*t,0.)+j*.08*t)*(.35+.65*uStrength);
      tail=pos-uAxis*.04*(1.-t);
      size=mix(.024,.011,t)*(.8+.5*aSeed.w);
      col=mix(vec3(1.,.55,.36),vec3(1.,.07,.02),smoothstep(0.,.6,t))*(1.-t)*6.*uStrength;
    }else{
      float life=.3+.65*aSeed.y,cycle=uTime/life+aSeed.x,k=floor(cycle),tau=fract(cycle)*life,born=uAge-tau;
      vec3 h=vec3(hash(k+aSeed.z*71.),hash(k+aSeed.w*53.),hash(k+aSeed.y*37.))-.5;
      vec3 v=uAxis*(.3+1.4*hash(k+aSeed.x*19.))+vec3(h.x*1.5,.55+h.y*1.5,h.z*1.5);
      pos=uTip+v*tau+vec3(0.,-4.9*tau*tau,0.);
      vec3 vel=v+vec3(0.,-9.8*tau,0.);
      // On the ground they skitter on and die.
      if(pos.y<uGround+.006){pos.y=uGround+.006;vel=vec3(v.x,0.,v.z)*.35;}
      tail=pos-vel*.016;
      size=.004+.004*aSeed.z;
      col=mix(vec3(1.,.6,.3),vec3(1.,.18,.035),tau/life)*(1.-tau/life)*7.*step(0.,born)*step(born,${FLARE.burn.toFixed(1)})*step(aSeed.w,1.-.65*uCalm);
    }
    vec4 head=modelViewMatrix*vec4(pos,1.),back=modelViewMatrix*vec4(tail,1.);
    float pixelsPerMetre=projectionMatrix[1][1]*uViewHeight*.5/max(-head.z,.05);
    // At least a pixel across; the light that widening adds is mostly taken back.
    float r=max(size,1.1/pixelsPerMetre),dim=max(size*size/(r*r),keep);
    vec2 axis=back.xy-head.xy;float len=length(axis);vec2 dir=len>1e-5?axis/len:vec2(0.,1.),across=vec2(-dir.y,dir.x);
    float along=-r+(len+2.*r)*(corner.y*.5+.5);
    vec3 view=vec3(head.xy+dir*along+across*r*corner.x,head.z);
    // The glow is in the air round the head: stood off toward the eye so the ground does not slice it.
    if(aKind<1.5)view-=normalize(head.xyz)*min(.3,size);
    gl_Position=projectionMatrix*vec4(view,1.);
    if(col.r<=0.)gl_Position=vec4(2.,2.,2.,1.);
    vP=vec2(corner.x,along/r);vLen=len/r;vSoft=soft;vColour=col*uGain*dim;
  }`;
const FIRE_FRAGMENT = `
  varying vec2 vP;varying vec3 vColour;varying float vLen,vSoft;
  void main(){
    float d=length(vec2(vP.x,vP.y-clamp(vP.y,0.,vLen)));
    if(d>1.)discard;
    float a=vSoft>.5?(1.-d)*(1.-d):smoothstep(1.,.35,d);
    gl_FragColor=vec4(vColour*a,1.);
  }`;
const SMOKE_VERTEX = `
  attribute vec2 corner;attribute vec4 aSeed;
  uniform vec3 uTip,uAmbient;uniform vec2 uWind;uniform float uTime,uAge,uStrength,uGain,uCalm;
  varying vec2 vUv;varying vec3 vColour;varying float vAlpha,vSeed;
  ${COMMON}
  void main(){
    float life=3.2+1.8*aSeed.y,cycle=uTime/life+aSeed.x,k=floor(cycle),t=fract(cycle),tau=t*life,born=uAge-tau;
    vec3 h=vec3(hash(k+aSeed.z*13.),hash(k+aSeed.w*31.),hash(k+aSeed.x*57.))-.5;
    float rise=.5*(1.-exp(-tau*1.7))+.3*tau,drift=.45*(tau-(1.-exp(-tau*1.2))/1.2);
    vec3 pos=uTip+vec3(uWind.x*drift,rise,uWind.y*drift)+h*(.05+.2*tau)+vec3(sin(tau*2.3+aSeed.z*6.),0.,cos(tau*1.9+aSeed.w*6.))*.05*tau;
    float size=.04+.17*tau;
    vec4 view=modelViewMatrix*vec4(pos,1.);
    // Only smoke the flame has made, and none in the eye itself.
    vAlpha=step(.15,born)*step(born,${FLARE.burn.toFixed(1)})*smoothstep(0.,.05,t)*pow(1.-t,1.5)*.4*smoothstep(.3,1.4,-view.z);
    float turn=aSeed.z*6.28+tau*(aSeed.w-.5)*1.2*(1.-uCalm),c=cos(turn),s=sin(turn);
    view.xy+=mat2(c,s,-s,c)*corner*size;
    gl_Position=projectionMatrix*view;
    if(vAlpha<=0.)gl_Position=vec4(2.,2.,2.,1.);
    vColour=uAmbient*.7+vec3(1.,.17,.055)*uStrength*(2.4*exp(-tau*1.6)+.22*exp(-tau*.45))*uGain;
    vUv=corner;vSeed=aSeed.w*19.+mod(k,31.);
  }`;
const SMOKE_FRAGMENT = `
  varying vec2 vUv;varying vec3 vColour;varying float vAlpha,vSeed;
  void main(){
    // The corners cost nothing, and a lumpy puff, not a disc.
    if(dot(vUv,vUv)>1.35)discard;
    float lump=sin(vUv.x*5.1+vSeed)*sin(vUv.y*4.3+vSeed*1.7)+.5*sin((vUv.x+vUv.y)*9.+vSeed*2.9);
    float a=vAlpha*(1.-smoothstep(.25,1.,length(vUv)+lump*.16));
    if(a<=.002)discard;
    gl_FragColor=vec4(vColour,a);
  }`;
const GROUND_VERTEX = `
  attribute vec2 aDisc;varying vec2 vQ;
  void main(){vQ=aDisc;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
/** Premultiplied: light added, and the ground under the head blackened. */
const GROUND_FRAGMENT = `
  uniform vec3 uGlow;uniform float uScorch;varying vec2 vQ;
  void main(){
    float r=length(vQ);
    if(r>1.)discard;
    float a=atan(vQ.y,vQ.x),ragged=r*(1.+.22*sin(a*3.+1.7)+.13*sin(a*7.));
    float glow=exp(-r*r*60.)*1.5+exp(-r*r*10.)*.34+(1.-r)*(1.-r)*.05;
    gl_FragColor=vec4(uGlow*glow,uScorch*.82*(1.-smoothstep(.07,.17,ragged)));
  }`;

const RINGS = 7, SPOKES = 24, DISC = 1.7;
function discShape() {
  const n = 1 + RINGS * SPOKES, disc = new Float32Array(n * 2), index: number[] = [];
  for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SPOKES; s++) {
    // Rings packed toward the middle, where the light falls off fastest and the ground is closest to look at.
    const i = 1 + (r - 1) * SPOKES + s, q = (r / RINGS) ** 1.4, a = s / SPOKES * Math.PI * 2;
    disc[i * 2] = Math.cos(a) * q; disc[i * 2 + 1] = Math.sin(a) * q;
    const next = 1 + (r - 1) * SPOKES + (s + 1) % SPOKES;
    if (r === 1) index.push(0, next, i);
    else index.push(i - SPOKES, next, i, i - SPOKES, next - SPOKES, next);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aDisc', new THREE.BufferAttribute(disc, 2)); g.setIndex(index);
  return g;
}
function particles(kinds: readonly number[], seed: number) {
  const g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(kinds.length * 4);
  let s = seed;
  for (let i = 0; i < seeds.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; seeds[i] = s / 4294967296; }
  g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(kinds), 1));
  g.instanceCount = kinds.length;
  return g;
}

/** A repeatable heading for a flare from its ID, so every screen lays it the same way. */
export function flareYaw(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296 * Math.PI * 2;
}

type Slot = {
  id: string; live: boolean; age: number; strength: number; yaw: number; ground: number; landed: boolean; ash: number;
  center: THREE.Vector3; tip: THREE.Vector3; axis: THREE.Vector3; turn: THREE.Quaternion;
  fire: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>; smoke: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  patch: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
};
type Pickup = { site: FlareSite; key: string; unregister?: () => void; at?: THREE.Vector3; turn?: THREE.Quaternion };

export function createFlares(o: Options) {
  const group = new THREE.Group(); group.name = 'Road flares';
  const pickups: Pickup[] = flareSites().map(site => ({ site, key: 'flare:' + site.id }));
  const audio = createFlareAudio();

  // The sticks: every one, wherever it is, in one draw, and the caps of the unstruck in another.
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62 });
  const stick = (shape: THREE.BufferGeometry, n: number, name: string) => {
    const mesh = new THREE.InstancedMesh(shape, material, n);
    mesh.name = name; mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.visible = false; group.add(mesh);
    return mesh;
  };
  const bodies = stick(bodyShape(), pickups.length + SLOTS + STUBS, 'Flare sticks'), caps = stick(capShape(), pickups.length, 'Flare caps');

  const fireShape = particles([0, 1, ...Array<number>(26).fill(2), ...Array<number>(42).fill(3)], 9173);
  const smokeShape = particles(Array<number>(28).fill(0), 40961);
  const fireMaterial = new THREE.ShaderMaterial({
    uniforms: { uTip: { value: new THREE.Vector3() }, uAxis: { value: new THREE.Vector3(1, 0, 0) }, uTime: { value: 0 }, uAge: { value: 0 }, uStrength: { value: 0 },
      uGain: { value: .2 }, uGround: { value: 0 }, uViewHeight: { value: 900 }, uCalm: { value: 0 } },
    vertexShader: FIRE_VERTEX, fragmentShader: FIRE_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const smokeMaterial = new THREE.ShaderMaterial({
    uniforms: { uTip: { value: new THREE.Vector3() }, uAmbient: { value: new THREE.Color() }, uWind: { value: WIND }, uTime: { value: 0 }, uAge: { value: 0 },
      uStrength: { value: 0 }, uGain: { value: .2 }, uCalm: { value: 0 } },
    vertexShader: SMOKE_VERTEX, fragmentShader: SMOKE_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const patchMaterial = new THREE.ShaderMaterial({
    uniforms: { uGlow: { value: new THREE.Color() }, uScorch: { value: 0 } }, vertexShader: GROUND_VERTEX, fragmentShader: GROUND_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const slots: Slot[] = Array.from({ length: SLOTS }, (_, i) => {
    const fire = new THREE.Mesh(fireShape, fireMaterial.clone()), smoke = new THREE.Mesh(smokeShape, smokeMaterial.clone()), patch = new THREE.Mesh(discShape(), patchMaterial.clone());
    fire.name = `Flare fire ${i}`; smoke.name = `Flare smoke ${i}`; patch.name = `Flare glow ${i}`;
    fire.frustumCulled = smoke.frustumCulled = patch.frustumCulled = false; patch.renderOrder = 1; smoke.renderOrder = 4; fire.renderOrder = 5;
    fire.visible = smoke.visible = patch.visible = false; group.add(patch, smoke, fire);
    return { id: '', live: false, age: 0, strength: 0, yaw: 0, ground: 0, landed: false, ash: 0,
      center: new THREE.Vector3(), tip: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), turn: new THREE.Quaternion(), fire, smoke, patch };
  });
  fireMaterial.dispose(); smokeMaterial.dispose(); patchMaterial.dispose();

  // The one light. Always in the scene and visible: dark is intensity 0, which the lighting loop skips.
  const light = new THREE.PointLight(0xff5a24, 0, FLARE_LIGHT.reach, FLARE_LIGHT.decay);
  light.name = 'Flare light'; light.castShadow = false; light.position.y = -40;
  litInEveryPass(light);   // the water and its reflection are drawn with the same lights as the main view
  group.add(light);
  o.scene.add(group);
  let lampOn: Slot | undefined, lampLevel = 0;

  const stubs = Array.from({ length: STUBS }, () => ({ used: false, at: new THREE.Vector3(), turn: new THREE.Quaternion() }));
  let nextStub = 0, disposed = false;

  const matrix = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), scale = new THREE.Vector3(), colour = new THREE.Color();
  const point = new THREE.Vector3(), along = new THREE.Vector3(), flight = new THREE.Vector3(), flat = new THREE.Quaternion(), ambient = new THREE.Color();

  /** A stick lying at a spot, its head toward `yaw`, tilted with the ground under its two ends. */
  function lie(x: number, y: number, z: number, yaw: number, turn: THREE.Quaternion, at: THREE.Vector3) {
    const dx = Math.sin(yaw) * HALF, dz = Math.cos(yaw) * HALF;
    const rise = o.heightAt(x + dx, z + dz) - o.heightAt(x - dx, z - dz);
    at.set(x, y + RADIUS, z);
    along.set(dx * 2, Math.abs(rise) < .2 ? rise : 0, dz * 2).normalize();
    turn.setFromUnitVectors(UP, along);
  }
  function offer(p: Pickup) {
    const id = p.site.id;
    return o.interaction.register({
      id: p.key, position: p.at!, range: 2.48,
      get groundPickup(): 'available' | 'full' { return o.count() < FLARE.carry ? 'available' : 'full'; },
      label: () => o.count() >= FLARE.carry ? `Flares full · ${FLARE.carry}/${FLARE.carry}` : 'Left click to take flare',
      enabled: () => !o.taken(id) && !o.interaction.progress,
      activate: () => { if (!o.taken(id) && o.count() < FLARE.carry) o.collect(id); },
    });
  }
  /** Drape the glow over the ground where it landed; flat where it lies on a floor or a deck. */
  function drape(slot: Slot) {
    const geometry = slot.patch.geometry, position = geometry.getAttribute('position') as THREE.BufferAttribute, disc = geometry.getAttribute('aDisc');
    const { x, z } = slot.tip, floor = slot.ground, raised = floor - o.heightAt(x, z) > .15;
    for (let i = 0; i < position.count; i++) {
      const px = x + disc.getX(i) * DISC, pz = z + disc.getY(i) * DISC;
      const h = raised ? floor : THREE.MathUtils.clamp(o.heightAt(px, pz), floor - .5, floor + .5);
      position.setXYZ(i, px - x, h - floor + .012, pz - z);
    }
    position.needsUpdate = true; geometry.computeBoundingSphere();
    slot.patch.position.set(x, floor, z);
  }
  function release(slot: Slot) {
    slot.id = ''; slot.live = false; slot.strength = 0; slot.fire.visible = slot.smoke.visible = slot.patch.visible = false;
    if (lampOn === slot) { lampOn = undefined; lampLevel = 0; light.intensity = 0; }
  }
  function claim(id: string) {
    let slot: Slot | undefined;
    for (const s of slots) if (!s.id) { slot = s; break; }
    // All busy: the oldest ash gives up its place.
    if (!slot) for (const s of slots) if (!s.live && (!slot || s.ash > slot.ash)) slot = s;
    if (!slot) return;
    release(slot); slot.id = id; slot.live = true; slot.landed = false; slot.ash = 0; slot.yaw = flareYaw(id);
    return slot;
  }
  function follow(f: BurningFlare) {
    let slot: Slot | undefined;
    for (const s of slots) if (s.id === f.id) { slot = s; break; }
    slot ??= claim(f.id);
    if (!slot) return;
    slot.live = true; slot.ash = 0; slot.age = f.age; slot.strength = flareStrength(f.age);
    if (f.age < f.flight) {
      // Tumbling end over end along its arc.
      slot.landed = false;
      flarePosition(f, f.age, flight);
      flat.setFromAxisAngle(UP, Math.atan2(f.x - f.from.x, f.z - f.from.z));
      slot.turn.setFromAxisAngle(along.set(1, 0, 0), Math.PI / 2 + f.age * 13).premultiply(flat);
      slot.center.copy(flight); slot.ground = o.heightAt(flight.x, flight.z);
    } else if (!slot.landed) {
      slot.landed = true;
      const terrain = o.heightAt(f.x, f.z), floor = Math.abs(f.y - terrain) < .2 ? terrain : f.y;
      lie(f.x, floor, f.z, slot.yaw, slot.turn, slot.center);
      slot.ground = floor;
    }
    slot.axis.copy(UP).applyQuaternion(slot.turn);
    slot.tip.copy(slot.center).addScaledVector(slot.axis, TIP);
    // The jet lifts off the ground it lies on.
    if (slot.landed) { slot.axis.y += .3; slot.axis.normalize(); if (!slot.patch.visible) { drape(slot); slot.patch.visible = true; } }
    else slot.patch.visible = false;
  }
  function place(n: number, mesh: THREE.InstancedMesh, at: THREE.Vector3, turn: THREE.Quaternion, size: THREE.Vector3, shade: number) {
    mesh.setMatrixAt(n, matrix.compose(at, turn, size));
    mesh.setColorAt(n, colour.setScalar(shade));
  }
  function flush(mesh: THREE.InstancedMesh, n: number) {
    mesh.count = n; mesh.visible = n > 0;
    if (!n) return;
    // A score of instances at most: the whole buffer goes, without an update range allocated every frame.
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true;
  }

  return {
    /** Sound goes into the game's mix once it has one. */
    attach(context: AudioContext, out: AudioNode) { audio.attach(context, out); },
    update(dt: number, time: number, darkness: number, player: { x: number; z: number }, viewHeight = 900) {
      if (disposed) return;
      const burning = o.burning(), calm = o.reducedMotion?.() ? 1 : 0;
      for (const s of slots) s.live = false;
      for (let i = 0; i < burning.length; i++) if (burning[i].age < FLARE.burn) follow(burning[i]);
      for (const s of slots) {
        if (!s.id || s.live) continue;
        // Put out before its time (dawn, or a throw the host refused): gone. Burnt right down: ash, smoke, then a stub.
        if (s.age < FLARE.burn - 1) { release(s); continue; }
        s.ash += dt; s.age += dt; s.strength = 0;
        if (s.ash > LINGER) {
          const stub = stubs[nextStub++ % STUBS];
          stub.used = true; stub.at.copy(s.center); stub.turn.copy(s.turn);
          release(s);
        }
      }

      const grade = o.scene.userData.grade as Grade | undefined;
      // Sparks and glow are set in what the eye sees, so they burn alike in the night's long exposure and at noon.
      const gain = 1 / (grade ? exposureOf(grade) * 2 ** (grade.bias + LIGHT_TUNING.exposure) : 4.4);
      const fog = o.scene.userData.fogColor as THREE.Color | undefined;
      ambient.copy(fog ?? colour.setRGB(.01, .012, .016));
      const clock = time % 3600, night = .3 + .7 * THREE.MathUtils.clamp(darkness, 0, 1);
      let nearest: Slot | undefined, best = Infinity;
      for (const s of slots) {
        if (!s.id) continue;
        const flicker = 1 + (calm ? .25 : 1) * (.11 * Math.sin(clock * 23.7 + s.yaw * 7) + .07 * Math.sin(clock * 41.3 + s.yaw) + .06 * Math.sin(clock * 9.1));
        const fire = s.fire.material.uniforms, smoke = s.smoke.material.uniforms, patch = s.patch.material.uniforms;
        s.fire.visible = s.smoke.visible = true;
        fire.uTip.value.copy(s.tip); fire.uAxis.value.copy(s.axis); fire.uTime.value = clock; fire.uAge.value = s.age;
        fire.uStrength.value = s.strength * flicker; fire.uGain.value = gain; fire.uGround.value = s.ground; fire.uViewHeight.value = viewHeight; fire.uCalm.value = calm;
        smoke.uTip.value.copy(s.tip); smoke.uAmbient.value.copy(ambient); smoke.uTime.value = clock; smoke.uAge.value = s.age;
        smoke.uStrength.value = s.strength * flicker; smoke.uGain.value = gain; smoke.uCalm.value = calm;
        // Embers glow on a while after the flame is gone.
        const ember = s.strength > 0 ? 0 : .22 * Math.exp(-s.ash * .9);
        (patch.uGlow.value as THREE.Color).setRGB(1, .14, .035).multiplyScalar((s.strength * flicker * 1.5 + ember) * night * gain);
        patch.uScorch.value = Math.min(1, s.age / 3) * (1 - THREE.MathUtils.smoothstep(s.ash, LINGER - 1.5, LINGER));
        if (s.strength > 0) {
          const d = Math.hypot(s.tip.x - player.x, s.tip.z - player.z) - (s === lampOn ? 1.5 : 0);
          if (d < best) { best = d; nearest = s; }
        }
        if (s.live) audio.burn(s.id, s.tip, s.age);
      }
      audio.settle();

      // The light goes to the nearest flame, dipping while it changes hands.
      if (nearest !== lampOn) { lampLevel = Math.max(0, lampLevel - dt * 6); if (lampLevel === 0 || !lampOn?.strength) { lampOn = nearest; lampLevel = 0; } }
      else lampLevel = Math.min(1, lampLevel + dt * 8);
      if (lampOn?.strength) {
        const flicker = lampOn.fire.material.uniforms.uStrength.value as number;
        light.position.set(lampOn.tip.x, lampOn.tip.y + FLARE_LIGHT.lift, lampOn.tip.z);
        light.intensity = FLARE_LIGHT.candela * flicker * lampLevel * (.35 + .65 * THREE.MathUtils.clamp(darkness, 0, 1));
      } else light.intensity = 0;

      // Sticks: what lies to be taken, what burns, and the burnt ends.
      let n = 0, c = 0;
      for (const p of pickups) {
        const d2 = (p.site.x - player.x) ** 2 + (p.site.z - player.z) ** 2, visible = d2 < FAR ** 2 && !o.taken(p.site.id);
        if (p.unregister && (!visible || d2 > 4 ** 2)) { p.unregister(); p.unregister = undefined; }
        if (!visible) continue;
        if (!p.at) { p.at = new THREE.Vector3(); p.turn = new THREE.Quaternion(); lie(p.site.x, o.heightAt(p.site.x, p.site.z), p.site.z, p.site.yaw, p.turn, p.at); }
        if (!p.unregister && d2 < 3 ** 2) p.unregister = offer(p);
        let shade = 1;
        if (o.interaction.focused?.id === p.key && o.count() < FLARE.carry) shade = 1.25 + .5 * (.5 + .5 * Math.sin(performance.now() * .003)) ** 4;
        scale.setScalar(1 - THREE.MathUtils.smoothstep(d2, (FAR - 10) ** 2, FAR ** 2));
        place(n++, bodies, p.at, p.turn!, scale, shade); place(c++, caps, p.at, p.turn!, scale, shade);
      }
      for (const s of slots) if (s.id) place(n++, bodies, s.center, s.turn, one, s.strength > 0 ? 1 : .2);
      for (const stub of stubs) if (stub.used && point.copy(stub.at).setY(0).distanceToSquared(along.set(player.x, 0, player.z)) < FAR ** 2) place(n++, bodies, stub.at, stub.turn, one, .16);
      flush(bodies, n); flush(caps, c);
    },
    /** Loading only: show a burning flare's parts for one draw, so the first strike compiles nothing. Returns the undo. */
    warm() {
      const meshes = [bodies, caps, ...slots.slice(0, 1).flatMap(s => [s.fire, s.smoke, s.patch])];
      const was = meshes.map(m => m.visible), counts = [bodies.count, caps.count];
      for (const m of meshes) m.visible = true;
      bodies.count = Math.max(1, bodies.count); caps.count = Math.max(1, caps.count);
      return () => { meshes.forEach((m, i) => { m.visible = was[i]; }); [bodies.count, caps.count] = counts; };
    },
    stats() {
      return { sticks: bodies.visible ? bodies.count : 0, caps: caps.visible ? caps.count : 0, burning: slots.filter(s => s.id && s.strength > 0).map(s => s.id), light: light.intensity };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const p of pickups) p.unregister?.();
      audio.dispose();
      group.removeFromParent();
      bodies.dispose(); caps.dispose(); bodies.geometry.dispose(); caps.geometry.dispose(); material.dispose();
      fireShape.dispose(); smokeShape.dispose();
      for (const s of slots) { s.fire.material.dispose(); s.smoke.material.dispose(); s.patch.material.dispose(); s.patch.geometry.dispose(); }
      light.dispose();
    },
  };
}
export type Flares = ReturnType<typeof createFlares>;
