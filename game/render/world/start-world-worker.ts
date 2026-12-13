import workerUrl from './world-worker.ts?worker&url';
import type { WorldJob } from './world-worker';
import { perfOn } from '../../core/perf-flags';
import { WORLD_SEED, WORLD_V2 } from '../../sim/world/world-flags';
import { layoutPacket } from '../../sim/world/world-layout';

export function startWorldWorker(job: WorldJob) {
  // Retain Vite's own worker query. Only the world flags belong in the URL, never room details.
  const url = new URL(workerUrl, import.meta.url);
  if (WORLD_V2) url.searchParams.set('seed', String(WORLD_SEED));
  else url.searchParams.set('classic-world', '');
  const worker = new Worker(url, { type: 'module' });
  try {
    worker.postMessage({ job, layout: perfOn('sharedLayout') ? layoutPacket() : undefined });
  } catch (error) {
    worker.terminate();
    throw error;
  }
  return worker;
}
