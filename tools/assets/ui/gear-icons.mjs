/**
 * Run in the browser on the local Vite origin. This renders the same GLBs,
 * patina and castings as play without shipping an extra renderer in the game.
 * In DevTools: (await import('/tools/assets/ui/gear-icons.mjs')).renderGearIcons()
 * returns transparent WebP data URLs by item kind.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { salvageModel } from '../../../game/render/props/salvage-models.ts';

const views = {
  bulbs: ['bulbs', -.46,1.12,1],
  cable: ['cable_coil', .3,1,.48],
  wheel: [null,-.36,1,.39],
  belt: [null,-.38,1,.57],
  cord: [null,.41,1,.27],
  patch: [null,-.62,1,.68],
};
export async function renderGearIcons() {
  const renderer = new THREE.WebGLRenderer({ alpha:true, antialias:true });
  renderer.setSize(512,512,false);
  renderer.setClearColor(0,0);
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  const scene=new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff8ef,0xa7a1a0,1.8));
  for (const [tint,strength,x,y,z] of [[0xffe6c6,3.8,-1,2,1.3],[0xd1e8ff,3.1,1,1,-1],[0xf0f6ff,1.45,.5,.3,.85]]) {
    const light=new THREE.DirectionalLight(tint,strength);light.position.set(x,y,z);scene.add(light);
  }
  const out=document.createElement('canvas');out.width=out.height=256;
  const ctx=out.getContext('2d');ctx.imageSmoothingQuality='high';
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.01,15);
  const loader = new GLTFLoader(), result = {};
  try {
    for(const [id,[file,x,y,z]] of Object.entries(views)) {
      const obj=file?(await loader.loadAsync('/world/'+file+'.glb')).scene:salvageModel(id);
      renderer.toneMappingExposure=id==='cable'||id==='belt'?1.98:1;
      scene.add(obj);obj.updateMatrixWorld(true);
      const center=new THREE.Box3().setFromObject(obj,true).getCenter(new THREE.Vector3());
      camera.position.set(x,y,z).setLength(5).add(center);camera.lookAt(center);camera.updateMatrixWorld();
      const bounds=new THREE.Box3(),point=new THREE.Vector3();
      obj.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const vertices=mesh.geometry.attributes.position;
        const modelView=new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
        for(let i=0;i<vertices.count;i++)bounds.expandByPoint(point.fromBufferAttribute(vertices,i).applyMatrix4(modelView));
      });
      const span=bounds.getSize(new THREE.Vector3()), origin=bounds.getCenter(new THREE.Vector3());
      const radius=.553*Math.max(span.x,span.y);
      camera.left=origin.x-radius;camera.right=origin.x+radius;
      camera.top=origin.y+radius;camera.bottom=origin.y-radius;
      camera.updateProjectionMatrix();
      renderer.render(scene,camera);
      ctx.clearRect(0,0,256,256);ctx.drawImage(renderer.domElement,0,0,256,256);
      result[id]=out.toDataURL('image/webp',.94);
      scene.remove(obj);
      obj.traverse(mesh=>{
        if(!mesh.isMesh)return;
        mesh.geometry.dispose();
        for(const mat of [mesh.material].flat()) {
          if(file)for(const v of Object.values(mat))if(v?.isTexture)v.dispose();
          mat.dispose();
        }
      });
    }
  } finally { renderer.dispose();renderer.forceContextLoss(); }
  return result;
}
