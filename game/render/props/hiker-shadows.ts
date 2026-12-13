import * as THREE from 'three';
import { createCrewShadows } from './crew-shadows';
import type { Hiker } from './hiker-pose';

type Floor=(x:number,z:number,y:number)=>number;

// A fallen hiker can rest on a shoulder, the pack or the side of a boot.
// Fit a small tangent under each contact and batch them into a single draw.
export function createHikerShadows(scene:THREE.Scene,support:Floor) {
  const shadow=new THREE.Vector3(),shadows=createCrewShadows(scene,support);
  function shade(part:THREE.Object3D,y:number,z:number,radius:number,reach:number) {
    part.localToWorld(shadow.set(0,y,z));
    const floor=support(shadow.x,shadow.z,shadow.y);
    const size=radius*(1-THREE.MathUtils.smoothstep(shadow.y-floor,reach,reach+.25));
    if(size<.01||shadow.y<floor-.08)return;
    const dx=(support(shadow.x+.12,shadow.z,shadow.y)-floor)/.12;
    const dz=(support(shadow.x,shadow.z+.12,shadow.y)-floor)/.12;
    shadows.patch(shadow.x,floor,shadow.z,0,size,size,Math.abs(dx)<.85?dx:0,Math.abs(dz)<.85?dz:0);
  }
  return {
    update(rig:Hiker){
      shadows.begin(rig.root.position);
      shade(rig.root,.30,.23,.47,.19);
      shade(rig.root,.31,0,.32,.18);
      shade(rig.root,.02,.02,.34,.18);
      shade(rig.head,0,0,.285,.20);
      for (const {foot,elbow,calf} of rig.sides) {
        shade(foot,-.05,-.055,.205,.09);
        shade(elbow,-.09,0,.155,.07);
        shade(calf,-.1,0,.19,.09);
      }
      shadows.end();
    },
    hide(){shadows.begin(shadow);shadows.end();},
    dispose(){shadows.dispose();},
  };
}
