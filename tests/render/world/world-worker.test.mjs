import '../../helpers/register-ts-hooks.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('a worker reuses the full island and drains jobs posted during import in order', { timeout: 30000 }, async t => {
  globalThis.location = { search: '?seed=7741' };
  t.after(() => { delete globalThis.location; delete globalThis.self; });
  // A distinct module instance models the page. Only the structured clone crosses to the worker.
  const page = await import('../../../game/sim/world/world-layout.ts?producer');
  const packet = structuredClone(page.layoutPacket());
  const received = [], ready = Promise.withResolvers();
  globalThis.self = { postMessage: ({ masks }) => {
    received.push(masks.length);
    if (received.length === 2) ready.resolve();
  } };
  await import('../../../game/render/world/world-worker.ts');
  self.onmessage({ data: { job: 'bake', layout: packet } });
  const send = n => self.onmessage({ data: { kind: 'island', heights: new Float32Array(n * n), n, step: 4, x0: -4 } });
  send(3);
  send(5);
  await ready.promise;
  send(7);
  assert.deepEqual(received, [36, 100, 196]);
  const worker = await import('../../../game/sim/world/world-layout.ts');
  assert.notEqual(worker, page);
  assert.equal(worker.TRAIL_LINES, packet.routes.lines);
  assert.equal(worker.POI_PLACEMENTS, packet.places);
  assert.equal(worker.SCATTER_PLACEMENTS, packet.scatter);
  assert.equal(worker.GROUND_PADS, packet.ground);
  assert.deepEqual(worker.layoutPacket(), page.layoutPacket());
});
