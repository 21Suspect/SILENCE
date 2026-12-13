import * as THREE from 'three';
import { coastZ, SEA_LEVEL } from '../../sim/world/coastal-geography';
import { hash } from '../../sim/world/world-noise';
import { createRockMaterial } from './surfaces';

type Anchor={x:number;z:number};
type Surface=(x:number,z:number)=>number;
type Color=readonly [number,number,number];
const stones:Color[]=[[.66,.7,.74],[.35,.39,.45],[.58,.44,.33],[1.09,1,.85],[.45,.42,.4]];
const kelp:Color[]=[[.46,.34,.11],[.44,.25,.13],[.28,.32,.13]];

/** Pebble pockets and washed-up bladderwrack on two high-water lines. The largest
 * stone is ankle-high. All pieces share the rock surface and one draw. */
export function strandGeometry(launch:Anchor,posts:readonly Anchor[],surface:Surface) {
  const pos:number[]=[],colors:number[]=[],idx:number[]=[];
  const point=(x:number,y:number,z:number,color:Color,value:number)=>{
    pos.push(x,y,z);colors.push(color[0]*value,color[1]*value,color[2]*value);
  };
  const stone=(x:number,y:number,z:number,scale:number,angle:number,seed:number)=>{
    const start=pos.length/3,around=scale>.07?9:6;
    const c=Math.cos(angle),s=Math.sin(angle),width=.54+.42*hash(seed,4),height=.3+.32*hash(seed,5);
    const color=stones[Math.floor(hash(seed,7)*stones.length)];
    // The bottom rim is buried. The upper facets stay worn and slightly asymmetric.
    for(let j=0;j<3;j++){
      const radius=[.78,1,.68][j];
      for(let i=0;i<around;i++){
        const a=i/around*Math.PI*2,r=scale*radius*(.86+.25*hash(seed+i,j));
        const u=Math.cos(a)*r+scale*j*.05,v=Math.sin(a)*r*width;
        const h=([-.26,.1,.76][j]+hash(seed+i,7)*.14)*scale*height;
        point(x+u*c-v*s,y+h,z+u*s+v*c,color,[.4,.74,.96][j]);
        if(j){
          const b=start+j*around+i,d=start+j*around+(i+1)%around;
          idx.push(b-around,b,d-around,d-around,b,d);
        }
      }
    }
    const crown=pos.length/3;
    point(x+.11*scale*c,y+scale*height,z+.11*scale*s,color,1);
    point(x,y-height*scale,z,color,.4);
    for(let i=0;i<around;i++){
      const a=start+i,b=start+(i+1)%around;
      idx.push(a+2*around,crown,b+2*around,a,b,crown+1);
    }
  };
  const leaf=(x:number,z:number,angle:number,seed:number)=>{
    const color=kelp[Math.floor(hash(seed,8)*kelp.length)];
    const c=Math.cos(angle),s=Math.sin(angle),length=.26+.38*hash(seed,1),curl=hash(seed,2)-.5;
    const start=pos.length/3;
    for(let j=0;j<=7;j++){
      const t=j/7,a=t*length,b=Math.sin(t*5.7+seed)*.023+t*t*curl*.32;
      const radius=(.014+.026*hash(j,seed))*Math.sin(.19+t*2.83);
      for(let k=-1;k<=1;k++){
        const u=x+c*a-s*(b+k*radius),v=z+s*a+c*(b+k*radius);
        const fold=(!j||j===7)?-.004:.006+(1-Math.abs(k))*.008+hash(seed+k,j)*.009;
        point(u,surface(u,v)+fold,v,color,k===0?1.32:.74);
        if(k<1&&j){
          const m=start+j*3+k+1;
          idx.push(m-3,m-2,m,m,m-2,m+1);
        }
      }
    }
  };
  const clear=(x:number,z:number)=>Math.abs(x-launch.x)>.84&&!posts.some(p=>(p.x-x)**2+(p.z-z)**2<.8);
  for(let i=-26;i<=26;i++){
    const seed=401+i*41,x=launch.x+i*(1.1+.2*hash(i,6)),tangent=coastZ(x+.5)-coastZ(x-.5);
    const line=hash(i,5)<.31?1.8:5.1;
    const z=coastZ(x)+(line+(hash(i,8)-.5)*1.6)*Math.hypot(1,tangent);
    const scale=.025+.096*hash(i,9)**2;
    const n=3+Math.floor(hash(i,0)*8);
    for(let j=0;j<n;j++){
      const along=(hash(seed,j+5)-.5)*1.97,u=x+along;
      const v=z+along*tangent+(hash(j+29,seed)-.5)*.8;
      if(!clear(u,v))continue;
      const y=surface(u,v);
      if(y<SEA_LEVEL-.16||y>SEA_LEVEL+.75)continue;
      const radius=j===0?scale*1.36:scale*(.18+.82*hash(j,seed));
      stone(u,y,v,radius,Math.PI*hash(j,seed+7),seed+j);
      if(!j&&hash(i,11)<.53){
        for(let l=0;l<4;l++)leaf(u,v,Math.atan(tangent)+hash(i+l,19)*2.1-1.05+(l===3?Math.PI:0),seed+l);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(idx);geo.computeVertexNormals();geo.computeBoundingSphere();
  return geo;
}

export function createStrand(scene:THREE.Scene,launch:Anchor,posts:readonly Anchor[],surface:Surface) {
  const material=createRockMaterial();
  material.vertexColors=true;material.roughness=.68;
  const strip=new THREE.Mesh(strandGeometry(launch,posts,surface),material);
  strip.name='Wrack line';strip.castShadow=true;strip.receiveShadow=true;
  const centre=strip.geometry.boundingSphere!.center;
  scene.add(strip);
  return {
    update(player:Anchor){
      // Lower individual pebbles into the sand well before the terrain begins
      // to morph. The next frame that omits their draw changes no pixels.
      const distance=Math.hypot(player.x-centre.x,player.z-centre.z);
      strip.position.y=-.17*THREE.MathUtils.smoothstep(distance,65,84);
      strip.visible=distance<84;
    },
    dispose(){scene.remove(strip);strip.geometry.dispose();material.dispose();},
  };
}
