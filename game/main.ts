/**
 * The page's entry point (index.html): starts the game in <main id="game">. The engine is loaded as its own chunk so the page
 * shell appears at once. The loading corner is made here, before that chunk arrives, so even the wait for the code says something;
 * the engine takes it over from there. A hot update during development disposes the running game before the new one starts.
 */
import { createLoadingHud } from './ui/loading-hud';
import './ui/silence.css';
import './ui/island-map.css';
import { perfOn } from './core/perf-flags';
import { modelUrl } from './core/model-url';
import { WORLD_V2 } from './sim/world/world-flags';

const container = document.getElementById('game');
let dispose: (() => void) | undefined;
const loadingHud = container ? createLoadingHud(container) : undefined;
loadingHud?.update({ fraction: 0, label: 'Loading the game' }, performance.now());
// Overlap transfers with building the terrain and forest. Use the same anonymous, same-origin
// fetch as FileLoader so the browser hands the responses to the real model loaders.
const hints: HTMLLinkElement[] = [];
if (container && WORLD_V2 && perfOn('preloadHome')) {
  for (const href of ['/world/cabin.glb', '/world/lod/cabin.bin', '/torch/small-plastic-torch.glb', '/world/backpack.glb', '/creature/silence-creature-v2.glb']) {
    const link = document.createElement('link');
    link.rel = 'preload'; link.as = 'fetch'; link.crossOrigin = 'anonymous'; link.href = modelUrl(href);
    link.fetchPriority = href.startsWith('/creature/') ? 'low' : 'auto';
    document.head.appendChild(link); hints.push(link);
  }
}
// Development: ?gl-trace times the WebGL calls that can stall, from before the engine exists (game/dev/gl-trace.ts).
const trace = import.meta.env.DEV && new URLSearchParams(location.search).has('gl-trace') ? import('./dev/gl-trace').then(m => m.installGlTrace()) : Promise.resolve();
let disposed = false;
// createGame builds the world in stages (it yields to paint the loading corner), so it hands back its dispose when it is done.
if (container) void trace.then(() => import('./core/engine')).then(({ createGame }) => createGame(container, loadingHud)).then(d => { if (disposed) d(); else dispose = d; });
import.meta.hot?.dispose(() => { disposed = true; dispose?.(); loadingHud?.dispose(); hints.forEach(link => link.remove()); });
