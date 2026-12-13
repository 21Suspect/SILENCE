import models from '../data/compact-models.json';
import { perfOn } from './perf-flags';

/** Preload exactly what the scene will fetch. Keep tools and non-WASM
 * clients on the original asset pipeline. */
export function modelUrl(url:string) {
  return typeof window!=='undefined' && typeof WebAssembly!=='undefined' && perfOn('modelDelivery') && models.includes(url)
    ? url.replace(/\.glb$/,'.mesh.glb') : url;
}
