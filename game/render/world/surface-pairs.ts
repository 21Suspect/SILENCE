import * as THREE from 'three';

export const surfaceNames = ['road', 'riverbed'] as const;
export type SurfaceName = typeof surfaceNames[number];
export type SurfaceReply = { name: SurfaceName; image?: ImageBitmap };

/** The supplied JPEG pairs decode to the same four channels as the single
 * normal-rough PNGs. Keep one sampler per surface, including on 16-unit GPUs.
 * One worker processes both pairs in sequence to bound its scratch memory. */
export function loadSurfacePairs(loader: THREE.TextureLoader, enabled: boolean,
  start: () => Worker = () => new Worker(new URL('./surface-worker.ts', import.meta.url), { type: 'module' })) {
  const url = (name: SurfaceName) => `/textures/${name}-normal-rough.png`;
  const originals = () => ({ road: loader.load(url('road')), riverbed: loader.load(url('riverbed')) });
  if (!enabled) return originals();
  let worker: Worker;
  try { worker = start(); }
  catch { return originals(); }
  const maps = { road: new THREE.Texture(), riverbed: new THREE.Texture() };
  const pending = new Set(surfaceNames), disposed = new Set<SurfaceName>();
  const finish = (name: SurfaceName, image?: ImageBitmap) => {
    if (!pending.delete(name)) { image?.close(); return; }
    const target = maps[name];
    try {
      if (disposed.has(name)) { image?.close(); return; }
      if (image && image.width === 1024 && image.height === 1024) {
        // ImageBitmap applies orientation at decode, unlike TextureLoader's HTML image.
        target.flipY = false;
        target.image = image;
        target.needsUpdate = true;
      } else {
        image?.close();
        // Start the fallback before releasing our load item so the veil stays up.
        loader.load(url(name), original => {
          if (disposed.has(name)) return;
          target.image = original.image;
          target.needsUpdate = true;
        });
      }
    } finally {
      if (!pending.size) { clearTimeout(timer); worker.terminate(); }
      loader.manager.itemEnd(url(name));
    }
  };
  const fallback = () => { for (const name of pending) finish(name); };
  const timer = setTimeout(fallback, 60000);
  for (const name of surfaceNames) {
    loader.manager.itemStart(url(name));
    maps[name].addEventListener('dispose', () => {
      if (disposed.has(name)) return;
      disposed.add(name);
      maps[name].image?.close?.();
      finish(name);
    });
  }
  worker.onmessage = ({ data }: MessageEvent<SurfaceReply>) => finish(data.name, data.image);
  worker.onerror = event => { event.preventDefault(); fallback(); };
  worker.onmessageerror = fallback;
  try { worker.postMessage(surfaceNames); }
  catch { fallback(); }
  return maps;
}
