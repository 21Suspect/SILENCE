import { installLayout, type LayoutPacket } from '../../sim/world/layout-transfer';

export type WorldJob = 'terrain' | 'bake' | 'plants';
type Init = { job: WorldJob; layout?: LayoutPacket };

// Import after receiving the island. A static import would run the path search and scatter
// generation before the first message arrived. Terrain can already have several tiles in flight.
self.onmessage = (event: MessageEvent<Init>) => {
  const { job, layout } = event.data;
  installLayout(layout);
  const pending: MessageEvent[] = [];
  self.onmessage = request => pending.push(request);
  const ready = job === 'terrain' ? import('./terrain-worker') :
    job === 'plants' ? import('./far-plants-worker') : import('./mountain-bake-worker');
  void ready.then(({ handle }) => {
    self.onmessage = handle;
    for (const request of pending) handle(request);
  }).catch(error => {
    // Surface import and first-job failures through Worker.onerror, just like a later tile.
    queueMicrotask(() => { throw error; });
  });
};
