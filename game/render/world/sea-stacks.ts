import * as THREE from 'three';
import { SEA_LEVEL } from '../../sim/world/coastal-geography';
import { hash } from '../../sim/world/world-noise';
import { createRockMaterial } from './surfaces';

// A ridge of harder beds, a shallower reef beyond the launch, then a short
// eastern headland. Members of a ridge dip together and erode by different amounts.
const reefs = [
  { x:-224, z:-535, yaw:-.54, lean:.21, beds:[
    [-78,3,9,5,2], [-54,5,13,9,6], [-32,-3,9,8,8], [-18,0,11,14,19], [-9,-2,9,15,26],
    [6,3,13,12,19], [17,-1,14,9,15], [25,6,8,7,6], [34,4,8,6,4], [42,10,5,7,2],
    [68,8,8,6,1], [92,6,5,4,5],
  ] },
  { x:99, z:-622, yaw:.44, lean:-.44, beds:[
    [-98,13,7,5,1.3], [-83,9,4,6,3], [-54,6,12,6,3], [-38,1,6,4,4], [-17,-2,14,8,3],
    [-1,0,16,11,7], [11,-5,11,8,12], [22,-4,10,6,8], [36,3,5,6,4], [43,0,7,5,2],
  ] },
  { x:274, z:-536, yaw:-.03, lean:.5, beds:[
    [-46,-8,8,5,6], [-30,1,11,7,13], [-18,3,14,12,24], [-3,-4,10,10,18], [8,2,8,7,11],
    [16,-2,8,8,10], [27,-7,7,4,3], [43,-6,9,5,2],
  ] },
] as const;

/** A single opaque mesh for the three offshore outcrops. Root each bed in
 * the continental shelf (46 m at its deepest), including the skerries just
 * awash. The water masks the base and supplies the reflected silhouette. */
export function seaStackGeometry() {
  const pos:number[]=[],colors:number[]=[],idx:number[]=[];
  let seed=8;
  for(const reef of reefs){
    const c=Math.cos(reef.yaw),s=Math.sin(reef.yaw);
    for(const [x,z,rx,rz,h] of reef.beds){
      const large=h>7,around=large?22:14,up=large?11:6;
      seed+=17;
      const start=pos.length/3,lean=reef.lean*(.68+hash(seed,12)*.64);
      const put=(u:number,v:number,y:number,tint:number)=>{
        pos.push(reef.x+c*u-s*v,SEA_LEVEL+y,reef.z+c*v+s*u);
        colors.push(tint*.86,tint*.91,tint*.96);
      };
      for(let j=0;j<=up;j++) {
        const t=Math.max(0,(j-1)/(up-1)),slope=1-.31*t-.38*t**7;
        const bed=.9+.26*hash(seed,j+5);
        for(let i=0;i<around;i++){
          const a=Math.PI*2*i/around,cut=hash(seed+i,71),chipped=hash(seed+i,j+2);
          // Keep the major fractures running from the crown to the foot.
          // Finer breaks catch light on a single shelf and disappear below it.
          const radius=slope*(.87+.34*cut+.21*Math.sin(a*3+seed))*(.8+.37*chipped);
          const u=rx*Math.cos(a)*radius,v=rz*Math.sin(a)*radius;
          const y=j===0?-49:-.45+(h+.45)*t+(.19*u+.08*v+(.5-chipped)*h*.09)*t;
          const wet=THREE.MathUtils.smoothstep(y,.1,1.9);
          const tone=(.33+.48*wet)*bed*(.42+.59*chipped+.4*cut);
          put(x+u+lean*h*t,z+v,y,tone);
          if(j){
            const b=start+j*around+i,d=start+j*around+(i+1)%around;
            idx.push(b-around,b,d-around,d-around,b,d);
          }
        }
      }
      const top=pos.length/3;
      put(x+lean*h,z,h*.97,.98);
      put(x,z,-49,.3);
      for(let i=0;i<around;i++){
        const a=start+i,b=start+(i+1)%around;
        idx.push(a+up*around,top,b+up*around,a,b,top+1);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(idx);geo.computeVertexNormals();geo.computeBoundingSphere();
  return geo;
}

export function createSeaStacks(scene:THREE.Scene){
  // Same world-space rock scan and shader as the verge posts. A single
  // reflection-layer draw keeps distant reefs past the near reflection plane.
  const material=createRockMaterial();
  material.vertexColors=true;material.color.set(0xbab9b5);
  const stacks=new THREE.Mesh(seaStackGeometry(),material);
  stacks.name='Southern skerries';stacks.receiveShadow=true;stacks.layers.enable(3);
  scene.add(stacks);
  return {dispose(){scene.remove(stacks);stacks.geometry.dispose();material.dispose();}};
}
