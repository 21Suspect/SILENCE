import * as THREE from 'three';
import { createGlove } from './field-glove';
import { CARRY, createSleevePose } from './hand-pose';
import { patchHandSpill } from './hand-spill';
import { firstAidPouch } from './salvage-models';

const { smoothstep, clamp }=THREE.MathUtils;
const UP=new THREE.Vector3(0,1,0);
// The pouch is broader than the bulb carton. Turn its narrow side across the
// same open palm, letting the thumb pinch the piping clear of the brass pull.
const EDGE=new THREE.Vector3(.012,.001,.084);
const ACROSS=new THREE.Quaternion().setFromAxisAngle(UP,-Math.PI/2);

/** Draw the field kit from the hip, steady it beside the patient and withdraw.
 * The arm follows the torso, so looking around never swings it through a hiker. */
export function createFirstAidHands(scene:THREE.Scene,camera:THREE.PerspectiveCamera) {
  const support=createGlove(scene,'left'),hand=support.mesh,arm=createSleevePose(support,camera);
  hand.name='First aid glove';
  const pouch=firstAidPouch();
  pouch.name='First aid in hand';
  pouch.castShadow=false;pouch.visible=false;
  patchHandSpill(scene,pouch.material);
  scene.add(pouch);
  const position=new THREE.Vector3(),offset=new THREE.Vector3();
  const body=new THREE.Quaternion(),wrist=new THREE.Quaternion(),mount=new THREE.Quaternion();
  const angles=new THREE.Euler(0,0,0,'YXZ');
  function update(progress:number|undefined,target:THREE.Vector3,slot:number,reduced:boolean) {
    if(progress===undefined){
      if(pouch.visible){pouch.visible=false;support.hide();}
      return;
    }
    const t=reduced ? .55 : clamp(progress,0,1);
    const lift=smoothstep(t,0,.24),reach=smoothstep(t,.23,.69),away=smoothstep(t,.85,1);
    const approach=lift*(1-away);
    const yaw=camera.userData.handPose?.bodyYaw??camera.rotation.y;
    body.setFromAxisAngle(UP,-yaw);
    offset.subVectors(target,camera.position).applyQuaternion(body);
    const aim=clamp(offset.x,-.32,.32),distance=clamp(-offset.z,.4,1.3);
    const lower=reach*clamp(-offset.y*.22,.08,.19);
    position.set(-.361+approach*(.082+aim*.18),-.636+approach*(.281-lower),
      -.06-approach*(.203+distance*.062+reach*.055));
    wrist.setFromEuler(angles.set(.12+approach*.16,1.33-aim*.43,.49+approach*(1.16-.46*reach)));
    mount.copy(wrist).multiply(CARRY.bulbs.mount);
    support.grip('bulbs',slot,0);
    arm.origin();arm.solve(CARRY.bulbs,position,wrist,mount);
    body.setFromAxisAngle(UP,yaw);
    hand.position.copy(position).applyQuaternion(body).add(camera.position);
    hand.quaternion.copy(body).multiply(mount);
    pouch.quaternion.copy(hand.quaternion).multiply(ACROSS);
    pouch.position.copy(hand.position).sub(offset.copy(EDGE).applyQuaternion(pouch.quaternion));
    pouch.visible=true;
  }
  return {
    update,
    dispose(){support.dispose();pouch.removeFromParent();pouch.geometry.dispose();pouch.material.dispose();},
  };
}
