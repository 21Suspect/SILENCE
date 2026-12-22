import { LIGHT_TUNING } from '../../core/light-tuning';
import { litInEveryPass } from '../world/pass-lights';
import { bodyInBeam } from '../world/body-shadows';
import { perfOn } from '../../core/perf-flags';
import { shadowDrawn } from '../gpu/shadow-depth';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { solidContact, type SolidCollider } from '../../sim/world/collision';
import { createTorchHand } from './hand-pose';
import { warmGloves } from './field-glove';
import { patchHandSpill } from './hand-spill';

const TORCH_MODEL = '/torch/small-plastic-torch.glb';
/**
 * The torch's centre beam, in candela (the game's units: the sun is 1.62, a street lamp 10). It was 14, which put a trunk at 8 m in
 * the hot spot at a clear mid-grey but burnt anything pale up close to white: the Listener at 3 m had 11 to 33 % of its pixels
 * clipped, its skin's grain and its black eyes lost in it. 8.4 (.6 of it, chosen by the user from stills on 2026-11-17) leaves 6 %
 * clipped there; the tone curve's shoulder keeps the creature bright (its mean only fell from 137 to 128 of 255), the ground darkens
 * more. The ground at your feet still burns, as it does.
 */
export const TORCH_CANDELA = 6.5;
/**
 * The flashbang (2026-12-06): with the exposure fixed (final-image.ts exposureOf, 90 at night) nothing closes for the torch, and a
 * point source's 1/d2 put a wall or the ground at 1 m a hundred times brighter than a trunk at 10 m: 50 to 70 times white once
 * exposed, a screenful of it fed to the bloom at its ceiling. Every turn of the head that swept the beam across something near
 * flashed the picture white. The torch's light falls off as I / (d2 + d0 2) instead: physical beyond d0, levelling to I / d0 2
 * inside it. d0 5.5 m with 6.5 cd (TORCH_CANDELA, was 8.4 at 1/d2): at night arm's length exposes to about 1.8 (bright, under
 * the tone curve's shoulder), 10 m to .43, 20 m to .13; near against 10 m is 4 to 1, not 100.
 */
export const TORCH_NEAR = 5.5;
/** three.js reads a light's `decay` as the exponent of its distance; at SOFT_DECAY and above it means d0 = decay - SOFT_DECAY instead. */
export const SOFT_DECAY = 10;
/** Patch three.js's distance falloff for soft-near lights (see TORCH_NEAR). Before the first material is compiled. */
export function installSoftNearLights() {
  const physical = 'float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );';
  const source = THREE.ShaderChunk.lights_pars_begin;
  if (!source.includes(physical)) { console.warn("SILENCE: the soft torch falloff did not find three.js's distance falloff; the torch flashes white up close."); return false; }
  THREE.ShaderChunk.lights_pars_begin = source.replace(physical, `float softNear = decayExponent - ${SOFT_DECAY.toFixed(1)};
	float distanceFalloff = softNear >= 0.0 ? 1.0 / ( lightDistance * lightDistance + softNear * softNear ) : 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );`);
  return true;
}

function disposeModel(model: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  textures.forEach(texture => texture.dispose());
  materials.forEach(material => material.dispose());
}

/** The bench pickup and first-person pose share the same scanned torch. */
export function createFlashlight(scene:THREE.Scene,camera:THREE.PerspectiveCamera,heightAt:(x:number,z:number)=>number,world:{nearby:(x:number,z:number,r?:number)=>SolidCollider[]},click:()=>void){
  const yaw=.22,seat=new THREE.Vector3(-18+.6*Math.cos(yaw)-.36*Math.sin(yaw),heightAt(-18,-46)+.02+.60,-46-.6*Math.sin(yaw)-.36*Math.cos(yaw));
  const group=new THREE.Group();group.name='Bench flashlight';group.position.copy(seat);scene.add(group);
  group.rotation.y = 1.1;
  const hand=createTorchHand(scene,camera);

  const inBrowser = typeof window !== 'undefined';
  const beamOrigin = new THREE.Vector3(0, 0, -.125);
  let model: THREE.Group | undefined;
  let lens: THREE.MeshStandardMaterial | undefined;
  let modelBottom = 0, benchClearance = .60 - (.51 + .035 / 2);
  let disposed = false;
  let owned=false,on=false,wanted=false,equip=0,press=0,lastUpdate=performance.now();

  function restOnBench() {
    group.position.copy(seat);
    if (model) group.position.y -= benchClearance + modelBottom + .001;
  }

  // Use the default loading manager so the startup fade waits for the GLB.
  if (inBrowser) {
    new GLTFLoader().load(TORCH_MODEL, ({ scene: asset }) => {
      if (disposed) {
        disposeModel(asset);
        return;
      }
      model = asset;
      model.name = 'Small Plastic Torch';
      // The source lens faces +Z. Our first-person mount points along -Z.
      model.rotation.y = Math.PI;
      const bounds = new THREE.Box3().setFromObject(model, true);
      modelBottom = bounds.min.y;
      beamOrigin.z = bounds.min.z - .009;
      model.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const material = object.material;
        const glass = material instanceof THREE.MeshStandardMaterial && material.name === 'small_plastic_torch_glass';
        object.castShadow = !owned && !glass;
        object.receiveShadow = true;
        if (glass) {
          lens = material;
          material.opacity = .24;
          material.depthWrite = false;
          material.forceSinglePass = true;
          material.emissive.setHex(0xffe4bd);
          material.emissiveIntensity = 0;
        } else if(material instanceof THREE.MeshStandardMaterial) patchHandSpill(scene,material,'torch');
      });
      group.add(model);
      if (!owned) restOnBench();
    }, undefined, error => {
      if (!disposed) console.error('SILENCE: the bench torch could not load.', error);
    });
  }

  const beamCanvas=document.createElement('canvas');beamCanvas.width=beamCanvas.height=256;const bc=beamCanvas.getContext('2d')!;
  // A torch's beam as its reflector throws it: a tight hot spot (7 to 8 degrees), a faint bright ring where the reflector's edge
  // focuses, then a wide dim spill that fades out over the whole 54 degree cone, never a hard disc. The spill is what keeps the wood
  // round the spot from going black: a real torch throws 3 to 6 % of its centre out to 40 or 50 degrees. Stops are fractions of the
  // cone's tangent; the texture is sRGB (90 is 10 % of the centre, 62 is 4 %). Neutral in the texture; the light's own colour warms it.
  const gradient=bc.createRadialGradient(128,128,0,128,128,127);
  for(const [at,v] of [[0,255],[.05,250],[.085,234],[.105,236],[.14,186],[.19,138],[.25,110],[.33,90],[.45,74],[.6,62],[.75,48],[.88,30],[.96,12],[1,0]] as const)gradient.addColorStop(at,`rgb(${v},${v},${v})`);
  bc.fillStyle=gradient;bc.fillRect(0,0,256,256);
  const cookie=new THREE.CanvasTexture(beamCanvas);cookie.colorSpace=THREE.SRGBColorSpace;
  // Physical beyond 5.5 m and soft inside it (TORCH_NEAR); at decay 1.35 a wall at 30 m was lit nearly as hard as one at 10.
  const light=new THREE.SpotLight(0xfff0dc,0,45,.95,.5,SOFT_DECAY+TORCH_NEAR);light.map=cookie;light.castShadow=true;light.shadow.autoUpdate=false;light.shadow.mapSize.set(1024,1024);light.shadow.camera.near=.06;light.shadow.bias=-.00002;light.shadow.normalBias=.015;
  light.shadow.camera.userData.bodies=true;
  // On the water's far reflection layer too (river.ts), so the reflected land keeps the main view's set of lights.
  litInEveryPass(light);
  // The spot stays in the scene when the torch is off, at zero intensity (light-guards.ts skips it per pixel), like the street lamps'
  // pool. Hidden, it changed the scene's light count: every lit material needed a second program for "torch on", twice the compiling
  // at load, and switching on swapped programs mid-game, where Direct3D 11 (ANGLE) still finishes a program's first draw on the spot.
  const steady = () => perfOn('steadyTorchLight');
  scene.add(light,light.target);const direction=new THREE.Vector3(),target=new THREE.Vector3(),offset=new THREE.Vector3();
  // No light of its own away from the hand: a point light at wherever the beam landed (a stand-in for what the lit patch throws
  // back) jumped to far trunks and was dragged through the trees as the view swept, a lamp floating in the wood. All the torch's
  // light comes from the torch; the wide spill in the cookie is what keeps the wood round the spot from going black.
  const shadowPosition=new THREE.Vector3(Infinity,Infinity,Infinity),shadowDirection=new THREE.Vector3();
  const available = () => !inBrowser || model !== undefined;
  function canPick(){
    if (!available()) return false;
    camera.getWorldDirection(direction);target.copy(seat).sub(camera.position);const distance=target.length();
    if(distance>2.4||target.normalize().dot(direction)<.86)return false;
    for(let t=.15;t<distance-.18;t+=.12){offset.copy(camera.position).addScaledVector(target,t);for(const c of world.nearby(offset.x,offset.z,.02))if(offset.y>c.minY&&offset.y<c.maxY&&solidContact(c,offset.x,offset.z,.01).depth>0)return false;}
    return true;
  }
  function pickUp() {
    if (owned || !available()) return false;
    owned = true;
    wanted = true;
    group.name = 'Carried flashlight';
    group.traverse(object => { if (object instanceof THREE.Mesh) object.castShadow = false; });
    return true;
  }
  function toggle() {
    if (!owned) return false;
    wanted = !wanted;
    if (!wanted && on) {
      on = false;
      press = 1;
      click();
    }
    return true;
  }
  return {
    light,
    warmHands:()=>warmGloves(scene,camera),
    interact(pickupOnly=false){return owned ? !pickupOnly && toggle() : canPick() && pickUp();},
    // WORLD_V2 only: game/render/props/interaction.ts owns the pickup prompt, so pickup and switch are separate calls
    // here instead of interact()'s combined silent behaviour, and the rebuilt cabin can relocate the bench.
    get owned(){return owned;},
    get available(){return available();},
    setSeat(position: THREE.Vector3) {
      seat.copy(position);
      // The cabin hook is 8 cm above the centre of its 4.5 cm planks.
      benchClearance = .08 - .045 / 2;
      if (!owned) restOnBench();
    },
    canPickNow(){return !owned&&canPick();},
    pickUp,
    toggle,
    update(time:number,_speed:number,handsHidden=false,headlamp=false){
      const now=performance.now(),dt=Math.min((now-lastUpdate)/1000,.05);lastUpdate=now;
      equip=THREE.MathUtils.clamp(equip+(wanted?1:-1)*dt/0.48,0,1);
      const raised=equip*equip*(3-2*equip);
      press=Math.max(0,press-dt/.16);
      if(!handsHidden&&owned&&wanted&&equip===1&&!on){on=true;press=1;click();}
      const lit=owned&&on&&!handsHidden;
      scene.userData.flashlight=lit?light:null;
      // The unlit torch hangs beside the thigh. Free both hands when riding
      // or assisting another hiker and keep the switch state on the head strap.
      const strapped=headlamp||!!camera.userData.handPose?.mounted;
      group.visible=!owned||(!handsHidden&&!strapped);
      const thumb=wanted&&!on ? THREE.MathUtils.smoothstep(equip,.77,.99) : THREE.MathUtils.smoothstep(press,0,1);
      hand.update(owned&&group.visible?group:undefined,time,camera.userData.handPose?.reduced?(lit?1:0):raised,thumb);
      // The developer tab's lighting knobs (core/light-tuning.ts) scale brightness, cone and reach; all 1 by default.
      light.visible=lit||steady();light.intensity=lit?TORCH_CANDELA*LIGHT_TUNING.torch:0;light.angle=Math.min(1.5,.95*LIGHT_TUNING.torchCone);light.distance=45*LIGHT_TUNING.torchReach;
      if (lens) lens.emissiveIntensity = lit ? 1.8 : 0;
      camera.getWorldDirection(direction);
      // Emit just beyond the physical lens, not from behind the torch housing.
      // That avoids lighting its own barrel into a distracting white silhouette.
      // When both arms support another hiker the same light rides just above the eyes.
      if(strapped&&owned)light.position.set(0,.06,-.035).applyQuaternion(camera.quaternion).add(camera.position);
      else light.position.copy(beamOrigin).applyQuaternion(group.quaternion).add(group.position);
      light.target.position.copy(camera.position).addScaledVector(direction,16);light.target.updateMatrixWorld();
    },
    /** A restarted night: the torch lies on its bench again, switched off. */
    reset(){
      owned=false;wanted=false;on=false;equip=press=0;lastUpdate=performance.now();
      scene.userData.flashlight=null;
      hand.update(undefined,0,0);
      group.name='Bench flashlight';restOnBench();group.rotation.set(0,1.1,0);group.visible=available();
      group.traverse(o=>{if(o instanceof THREE.Mesh)o.castShadow=!(o.material instanceof THREE.MeshStandardMaterial&&o.material===lens);});
      light.visible=steady();light.intensity=0;if(lens)lens.emissiveIntensity=0;
    },
    /** Dev capture only: skip the pickup and raise the torch immediately. */
    devEquip(){if(owned||pickUp()){wanted=true;equip=1;}},
    inspect(){return {owned,on,modelReady:!!model,modelVisible:!!model&&group.visible,pickupPosition:seat.toArray(),canPick:!owned&&canPick()};},
    get active(){return owned&&on;},
    updateShadow(castersChanged:boolean){
      direction.subVectors(light.target.position,light.position).normalize();
      const moved=light.position.distanceToSquared(shadowPosition)>.004**2||direction.distanceToSquared(shadowDirection)>.001**2;
      light.shadow.needsUpdate=light.visible&&light.intensity>0&&(castersChanged||moved||!shadowDrawn(light.shadow)||bodyInBeam(scene,light.position,direction,light.angle,light.distance));
      if(light.shadow.needsUpdate){shadowPosition.copy(light.position);shadowDirection.copy(direction);}
    },
    dispose() {
      disposed = true;
      scene.remove(group, light, light.target);
      hand.dispose();
      if (model) disposeModel(model);
      cookie.dispose();
      light.dispose();
      delete scene.userData.flashlight;
    }
  };
}
