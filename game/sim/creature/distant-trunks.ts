import type { SolidCollider, createCollisionWorld } from '../world/collision';

type Nearby = Pick<ReturnType<typeof createCollisionWorld>, 'nearby'>;
export type DistantForest = {
  origin: { x:number; z:number };
  trees: () => Float32Array | undefined;
  radius: (kind:number, height:number, width:number, seed:number) => number;
};

// The host only streams bark collisions within 94 m, but a guest on the far
// side of the island can bring the Listener to life there. Reuse the island
// bake (far-forest-bake.ts, x/y/z/yaw/height/width/kind/seed), never stream a
// second forest. The overlap allows for movement since the last stream step.
const INNER = 84, CELL = 32, STRIDE = 8;
const key = (x:number, z:number) => x * 2048 + z;
export function withDistantTrunks(world:Nearby, forest:DistantForest, active:()=>boolean):Nearby {
  const cells=new Map<number, number[]>(), trunks=new Map<number, SolidCollider>();
  let indexed:Float32Array | undefined;
  return {nearby(x,z,radius=.45) {
    const local=world.nearby(x,z,radius);
    if(!active())return local;
    const host=forest.origin, reach=radius+2;
    if(reach<INNER&&(x-host.x)**2+(z-host.z)**2<(INNER-reach)**2)return local;
    const trees=forest.trees();
    if(!trees)return local;
    if(trees!==indexed){
      cells.clear();trunks.clear();indexed=trees;
      for(let i=0;i<trees.length;i+=STRIDE){
        const id=key(Math.floor(trees[i]/CELL),Math.floor(trees[i+2]/CELL));
        const cell=cells.get(id);
        if(cell)cell.push(i);else cells.set(id,[i]);
      }
    }
    let result=local;
    for(let ix=Math.floor((x-reach)/CELL);ix<=Math.floor((x+reach)/CELL);ix++){
      for(let iz=Math.floor((z-reach)/CELL);iz<=Math.floor((z+reach)/CELL);iz++){
        const cell=cells.get(key(ix,iz));if(!cell)continue;
        for(const i of cell){
          const tx=trees[i],tz=trees[i+2];
          if((tx-x)**2+(tz-z)**2>reach*reach||(tx-host.x)**2+(tz-host.z)**2<INNER*INNER)continue;
          // Prefer the streamed collider, including its exact bark and crown.
          if(local.some(c=>c.kind==='capsule'&&c.tag==='tree'&&Math.fround(c.ax)===tx&&Math.fround(c.az)===tz))continue;
          let trunk=trunks.get(i);
          if(!trunk){
            const y=trees[i+1],height=trees[i+4],r=forest.radius(trees[i+6],height,trees[i+5],trees[i+7]);
            trunk={kind:'capsule',tag:'tree',ax:tx,az:tz,bx:tx,bz:tz,radius:r,minY:y-.65,maxY:y+31*height};
            trunks.set(i,trunk);
          }
          if(result===local)result=local.slice();
          result.push(trunk);
        }
      }
    }
    return result;
  }};
}
