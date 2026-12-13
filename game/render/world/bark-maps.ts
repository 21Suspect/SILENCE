import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

type BarkMap = 'diff' | 'normal';
type Scan = { original: THREE.Texture; views: Set<THREE.Texture> };
const scenes = new WeakMap<THREE.Scene, Map<BarkMap, Scan>>();

/** The broken waymarker repeats the same two bark scans as the fallen timber.
 * Three shares their upload by Source and sampler, while the UV transforms and
 * the lifetime of each material's Texture stay independent. */
export function barkMap(scene: THREE.Scene, loader: THREE.TextureLoader, kind: BarkMap) {
  let scans = scenes.get(scene);
  if (!scans) {
    scans = new Map();
    if (perfOn('forestPayload')) scenes.set(scene, scans);
  }
  let scan = scans.get(kind);
  if (!scan) {
    const views = new Set<THREE.Texture>();
    const original = loader.load(`/textures/bark-${kind}.jpg`, () => {
      for (const view of views) view.needsUpdate = true;
    });
    scan = {original, views};
    scans.set(kind, scan);
  }
  // The second consumer usually arrives while the first is still decoding.
  // Wait for that image before marking either texture ready for its first upload.
  const view = new THREE.Texture();
  view.source = scan.original.source;
  view.wrapS = view.wrapT = THREE.RepeatWrapping;
  view.anisotropy = 8;
  if (kind === 'diff') view.colorSpace = THREE.SRGBColorSpace;
  if (view.image) view.needsUpdate = true;
  scan.views.add(view);
  const release = () => {
    view.removeEventListener('dispose', release);
    scan.views.delete(view);
    if (!scan.views.size) {
      scans.delete(kind);
      scan.original.dispose();
    }
  };
  view.addEventListener('dispose', release);
  return view;
}
