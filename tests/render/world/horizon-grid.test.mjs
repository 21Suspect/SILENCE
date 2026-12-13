import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { buildHorizonGrid, requestHorizonGrid } = await import('../../../game/render/world/horizon-grid.ts');
const { groundGeometry } = await import('../../../game/render/world/terrain-geometry.ts');
const { gridHeights, horizonAngles } = await import('../../../game/render/world/terrain-horizon.ts');
const { handle } = await import('../../../game/render/world/mountain-bake-worker.ts');

test('the transferred grid recreates every vertex, normal, UV and horizon byte of the synchronous mesh', t => {
  const size = 64, segments = 16, n = segments + 1, step = size / segments, x0 = -size / 2;
  const before = groundGeometry(size, segments, 0, 0);
  const oldSelf = globalThis.self;
  t.after(() => { if (oldSelf) globalThis.self = oldSelf; else delete globalThis.self; });
  let grid;
  globalThis.self = { postMessage: (data, options) => {
    grid = structuredClone(data, options);
    for (const array of [data.heights, data.a, data.b]) assert.equal(array.byteLength, 0, 'transferred rather than copied');
  } };
  handle({ data: { kind: 'horizon', n, step, x0 } });
  assert.deepEqual([grid.n, grid.step, grid.x0], [n, step, x0]);
  const after = groundGeometry(size, segments, 0, 0, undefined, grid.heights);
  assert.deepEqual(after.index.array, before.index.array);
  for (const key of ['normal', 'position', 'uv']) assert.deepEqual(after.attributes[key].array, before.attributes[key].array);
  const points = before.attributes.position.array;
  const expected = horizonAngles(points, n * n, gridHeights(grid.heights, n, step, x0, x0), step, 480);
  for (let i = 0; i < n * n; i++) for (let k = 0; k < 4; k++) {
    assert.equal(grid.a[i * 4 + k], expected[i * 8 + k]);
    assert.equal(grid.b[i * 4 + k], expected[i * 8 + 4 + k]);
  }
});

test('a late reply cannot touch a disposed world or release its loading item twice', () => {
  const order = [];
  const worker = { postMessage: job => order.push(job.kind), terminate: () => order.push('stop') };
  const cancel = requestHorizonGrid(3, 4, -4, () => worker, () => order.push('apply'), () => order.push('finish'));
  assert.deepEqual(order, ['horizon']);
  cancel();
  worker.onmessage({ data: buildHorizonGrid(3, 4, -4) });
  worker.onmessageerror();
  cancel();
  assert.deepEqual(order, ['horizon', 'stop', 'finish']);
});

test('a worker result installs before the load gate opens', () => {
  const order = [];
  const grid = buildHorizonGrid(3, 4, -4);
  const worker = { postMessage: job => order.push(job), terminate: () => order.push('stop') };
  const cancel = requestHorizonGrid(3, 4, -4, () => worker, value => order.push(value), () => order.push('finish'));
  worker.onmessage({ data: grid });
  cancel();
  assert.deepEqual(order, [{ kind: 'horizon', n: 3, step: 4, x0: -4 }, grid, 'stop', 'finish']);
});

test('unavailable workers, blocked imports and failed transfers use the same local build once', () => {
  const expected = buildHorizonGrid(3, 4, -4);
  for (const mode of ['unavailable', 'constructor', 'post', 'transfer', 'import', 'malformed']) {
    const order = [];
    const worker = { postMessage() { if (mode === 'post') throw Error('worker blocked'); }, terminate() {} };
    const start = () => {
      if (mode === 'constructor') throw Error('worker blocked');
      return mode === 'unavailable' ? undefined : worker;
    };
    const cancel = requestHorizonGrid(3, 4, -4, start, data => order.push(data), () => order.push('finish'));
    if (mode === 'transfer') worker.onmessageerror();
    if (mode === 'import') worker.onerror({ preventDefault() {} });
    if (mode === 'malformed') worker.onmessage({ data: { n: 3, step: 4, x0: -4 } });
    cancel();
    assert.deepEqual(order, [expected, 'finish'], mode);
  }
});
