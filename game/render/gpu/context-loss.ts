import type * as THREE from 'three';

/**
 * A lost WebGL context takes with it everything made on it. three.js rebuilds its own bookkeeping and re-uploads from the
 * images it still has; what it cannot know about is dealt with here: GPU objects this game made itself and cached (they
 * belong to the old context, and binding one is an INVALID_OPERATION that leaves the wrong thing bound), storage it
 * filled itself (three.js allocates it again and leaves it empty, which draws black), and pictures drawn once on the GPU.
 */
export type ContextHooks = {
  /** At once, on the loss: forget cached GPU objects and pending work. No GPU calls. */
  lost?: () => void;
  /** The new context is up (three.js has set itself up again, since it listens first). */
  restored?: () => void;
  /** Later, when the textures are back: draw again what was drawn once from them (engine.ts calls `rebuildBaked`). */
  rebuild?: () => void;
};

const registries = new WeakMap<object, Set<ContextHooks>>();

/** Register for this renderer's context loss and restore; returns the way to stop. */
export function onContextLoss(renderer: THREE.WebGLRenderer, hooks: ContextHooks): () => void {
  const canvas = renderer.domElement as HTMLCanvasElement | undefined;
  if (!canvas?.addEventListener) return () => {};
  let set = registries.get(renderer);
  if (!set) {
    const all = set = new Set<ContextHooks>();
    registries.set(renderer, all);
    canvas.addEventListener('webglcontextlost', () => { for (const h of all) h.lost?.(); });
    canvas.addEventListener('webglcontextrestored', () => { for (const h of all) h.restored?.(); });
  }
  set.add(hooks);
  return () => { set!.delete(hooks); };
}

export function rebuildBaked(renderer: THREE.WebGLRenderer) {
  for (const h of registries.get(renderer) ?? []) h.rebuild?.();
}
