import * as THREE from 'three';

type Floor=(x:number,z:number,y:number)=>number;

// A moving friend should not force the entire forest into a new depth pass.
// One transparent batch grounds soles and tyres within walking distance.
function footprint() {
  const pos=[0,0,0], colour=[0,0,0,.54], index:number[]=[], sides=16;
  for(const [row,[radius,opacity]] of [[.23,.42],[.55,.18],[1,0]].entries()){
    for(let i=0;i<sides;i++){
      const a=i*Math.PI*2/sides;
      pos.push(Math.cos(a)*radius,0,-Math.sin(a)*radius);
      colour.push(0,0,0,opacity);
      const p=1+row*sides+i,q=1+row*sides+(i+1)%sides;
      if(row===0)index.push(0,p,q);
      else index.push(p-sides,p,q,p-sides,q,q-sides);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colour,4));
  g.setIndex(index);
  return g;
}

export function createCrewShadows(scene:THREE.Scene,ground:Floor){
  const material=new THREE.MeshBasicMaterial({transparent:true,vertexColors:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const shadows=new THREE.InstancedMesh(footprint(),material,16);
  shadows.name='Boot and wheel contact';shadows.frustumCulled=false;
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.visible=false;scene.add(shadows);
  const transform=new THREE.Matrix4(),center=new THREE.Vector3(),eye=new THREE.Vector3();
  const patches=new WeakMap<THREE.Group,{x:number;y:number;z:number;dx:number;dz:number}>();
  const fade=(p:THREE.Vector3)=>1-THREE.MathUtils.smoothstep(p.distanceToSquared(eye),11*11,22*22);
  function put(x:number,y:number,z:number,yaw:number,rx:number,rz:number,sx=0,sz=0){
    if(shadows.count>=shadows.instanceMatrix.count)return;
    const c=Math.cos(yaw),s=Math.sin(yaw);
    transform.set(c*rx,0,s*rz,x,sx*rx,1,sz*rz,y+.012,-s*rx,0,c*rz,z,0,0,0,1);
    shadows.setMatrixAt(shadows.count++,transform);
  }
  return {
    begin(camera:THREE.Vector3){eye.copy(camera);shadows.count=0;},
    patch:put,
    feet(root:THREE.Group,sides:{foot:THREE.Mesh}[]){
      const p=root.position,k=fade(p);
      if(!root.visible||k<=0)return;
      // Refresh the floor tangent only after leaving the last small patch.
      // Supports include the cabin, bridges and decks. Never project onto the
      // valley below them, or leave a spot in mid-air on a ladder.
      let patch=patches.get(root);
      if(!patch||Math.abs(p.y-patch.y)>.18||Math.hypot(p.x-patch.x,p.z-patch.z)>.145){
        const y=ground(p.x,p.z,p.y),dx=(ground(p.x+.14,p.z,p.y)-y)/.14,dz=(ground(p.x,p.z+.14,p.y)-y)/.14;
        patch={x:p.x,z:p.z,y,dx:Math.abs(dx)<.75?dx:0,dz:Math.abs(dz)<.75?dz:0};
        patches.set(root,patch);
      }
      const {x,y,z,dx,dz}=patch;
      if(Math.abs(p.y-y)>.28)return;
      const yaw=root.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw);
      for(const {foot} of sides){
        foot.localToWorld(center.set(0,-.105,-.051));
        const floor=y+(center.x-x)*dx+(center.z-z)*dz;
        const f=k*(1-THREE.MathUtils.smoothstep(center.y-floor,.05,.255));
        if(f>.01)put(center.x,floor,center.z,yaw,.156*f,.239*f,c*dx-s*dz,s*dx+c*dz);
      }
    },
    wheels(bike:THREE.Group){
      if(!bike.visible||bike.parent?.visible===false)return;
      bike.updateWorldMatrix(true,false);
      const m=bike.matrixWorld.elements,k=fade(center.setFromMatrixPosition(bike.matrixWorld));
      if(k<=0)return;
      const yaw=Math.atan2(m[8],m[10]);
      for(const t of [-.56,.56]){
        put(m[12]+m[8]*t,m[13]+m[9]*t,m[14]+m[10]*t,yaw,.152*k,.357*k,0,m[9]);
      }
    },
    seat(parent:THREE.Group,x:number,y:number,z:number){
      parent.localToWorld(center.set(x,y,z));
      const m=parent.matrixWorld.elements;
      put(center.x,center.y,center.z,0,.29,.145,m[1],m[9]);
    },
    end(){
      shadows.visible=shadows.count>0;
      if(shadows.visible)shadows.instanceMatrix.needsUpdate=true;
    },
    dispose(){
      shadows.removeFromParent();shadows.geometry.dispose();material.dispose();shadows.dispose();
    },
  };
}

export type CrewShadows=ReturnType<typeof createCrewShadows>;
