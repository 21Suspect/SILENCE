import * as THREE from 'three';
import { CAPTURE } from '../../sim/player/capture';
import type { CaptureContacts } from './attack-pose';

const { smoothstep }=THREE.MathUtils;
const UP=new THREE.Vector3(0,1,0), COUNT=42;
const vector=()=>new THREE.Vector3();

/** A single short burst at the tooth socket. Once free the drops remain in
 * the world as the head recoils, even for an observer at a different FPS. */
export function createBiteSpray(scene:THREE.Scene){
  const mat=new THREE.MeshBasicMaterial({vertexColors:true});
  const geo=new THREE.SphereGeometry(1,6,5);
  const vertices=geo.getAttribute('position'),tints=[];
  // Round leading bead, narrower tail and a small wet shoulder. A faceted
  // diamond projects as a square just as it crosses the lens.
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i);
    const width=.8+.36*y,l=.7+.34*y+.26*z+.28*x;
    vertices.setXYZ(i,x*width,y,z*width);
    tints.push(l,l,l);
  }
  geo.setAttribute('color',new THREE.Float32BufferAttribute(tints,3));
  const mesh=new THREE.InstancedMesh(geo,mat,COUNT);
  mesh.name='Collar spray';mesh.visible=false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled=false;
  const transform=new THREE.Object3D(), velocity=vector(), lateral=vector(),anchor=vector();
  let active=false,seed=1;
  function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
  const drops=Array.from({length:COUNT},(_,i)=>{
    const fine=i>=14;
    const colour=new THREE.Color(i%7===0?0xc6382e:i%3===0?0x5f090b:0x971517);
    mesh.setColorAt(i,colour);
    return {colour,start:vector(),speed:vector(),birth:i===0?0:random()**1.65*.069,
      size:(fine?.0016:.0035)*(1+random()*1.25),life:(fine?.135:.245)+.145*random(),drag:fine?6:2.9};
  });
  scene.add(mesh);

  function reset(){
    active=false;mesh.visible=false;mesh.count=0;
  }
  function update(seconds:number,grip:Pick<CaptureContacts,'bite'|'left'|'right'|'up'|'forward'>,side:-1|1,reduced:boolean){
    const t=seconds-CAPTURE.bite;
    if(reduced||t<0||t>.48){mesh.visible=false;mesh.count=0;return;}
    if(!active){
      // A late join must never fire a fresh spray from the rising jaw.
      if(t>.12)return;
      active=true;anchor.copy(grip.bite);
      // The scene brightens as much as 90 times at night. Meter the tiny
      // moving beads with the same exposure as the jacket under the lamp.
      mat.color.setScalar(.52/Math.max(1,scene.userData.grade?.anchor??4.4));
      seed=(Math.round(anchor.x*29)^Math.round(anchor.z*377)^0x81fb3)>>>0;
      lateral.subVectors(grip.right,grip.left).normalize().multiplyScalar(side);
      drops.forEach(({start,speed},i)=>{
        const fast=i%4===0;
        start.copy(lateral).multiplyScalar(.006+random()*.009)
          .addScaledVector(grip.up,(random()-.5)*.021).addScaledVector(grip.forward,(random()-.5)*.012);
        speed.copy(lateral).multiplyScalar((fast?1.87:.57)+random()*1.42)
          .addScaledVector(grip.forward,(random()-.38)*2.21)
          .addScaledVector(grip.up,(random()-.39)*2.36);
      });
      // Instance matrices stay near the origin, including on the far shore.
      mesh.position.copy(anchor);
    }
    let count=0;
    for(const {colour,start,speed,birth,size,life,drag} of drops){
      const age=t-birth;
      if(age<0||age>=life)continue;
      const ease=Math.exp(-drag*age),distance=(1-ease)/drag;
      transform.position.copy(start).addScaledVector(speed,distance);
      transform.position.y-=(age-distance)*9.81/drag;
      velocity.copy(speed).multiplyScalar(ease);velocity.y-=9.81*distance;
      const stretch=velocity.length()*.0049;
      transform.quaternion.setFromUnitVectors(UP,velocity.normalize());
      const radius=size*(1-smoothstep(age,life*.55,life));
      transform.scale.set(radius,radius+stretch*(radius/size),radius);
      transform.updateMatrix();mesh.setColorAt(count,colour);mesh.setMatrixAt(count++,transform.matrix);
    }
    mesh.count=count;mesh.visible=count>0;
    if(count){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true;}
  }
  return {update,reset,mesh,dispose(){mesh.removeFromParent();mesh.dispose();mat.dispose();geo.dispose();}};
}
