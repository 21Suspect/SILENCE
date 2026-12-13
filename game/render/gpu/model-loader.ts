import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { modelUrl } from '../../core/model-url';

/** If a host disallows WebAssembly, or has only the original public
 * directory, retry the same asset without compression. */
export function readModel(loader:GLTFLoader,url:string,ready:(gltf:GLTF)=>void,failed:(reason:unknown)=>void) {
  const packed=modelUrl(url);
  const original=()=>loader.load(url,ready,undefined,failed);
  if(packed===url){original();return;}
  void import('three/addons/libs/meshopt_decoder.module.js').then(async({MeshoptDecoder})=>{
    if(!MeshoptDecoder.supported)return original();
    await MeshoptDecoder.ready;
    loader.setMeshoptDecoder(MeshoptDecoder).load(packed,ready,undefined,original);
  }).catch(original);
}
