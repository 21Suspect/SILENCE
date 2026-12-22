import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { createGpuTimer } = await import('../../../game/render/gpu/gpu-timer.ts');

/** A WebGL2 context as far as the timer needs one: queries resolve when the test says so. */
function fake({ extension = true } = {}) {
  const listeners = {}, ext = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };
  const gl = {
    CURRENT_QUERY: 10, QUERY_RESULT: 11, QUERY_RESULT_AVAILABLE: 12,
    open: null, made: 0, deleted: 0, disjoint: false, lost: false, asked: 0,
    getExtension: () => { gl.asked++; return extension ? ext : null; },
    isContextLost: () => gl.lost,
    createQuery: () => ({ id: ++gl.made, ready: false, ns: 0 }),
    deleteQuery: () => { gl.deleted++; },
    beginQuery: (_, q) => { assert.equal(gl.open, null, 'one TIME_ELAPSED query at a time'); gl.open = q; gl.last = q; },
    endQuery: () => { assert.ok(gl.open); gl.open = null; },
    getQuery: () => gl.open,
    getQueryParameter: (q, name) => name === gl.QUERY_RESULT_AVAILABLE ? q.ready : q.ns,
    getParameter: () => gl.disjoint,
  };
  const renderer = { getContext: () => gl, domElement: { addEventListener: (type, fn) => { listeners[type] = fn; } } };
  return { gl, renderer, listeners };
}
const results = timer => { const out = []; timer.poll(ms => out.push(ms)); return out; };
const time = (timer, gl, ms) => { timer.begin(); const q = gl.open; timer.end(); Object.assign(q, { ready: true, ns: ms * 1e6 }); return q; };

test('one query at a time, polled without waiting, in milliseconds', () => {
  const { gl, renderer } = fake(), timer = createGpuTimer(renderer);
  assert.equal(timer.available, true);
  timer.begin();
  const first = gl.open;
  timer.begin();
  assert.equal(gl.open, first);
  timer.end();
  timer.end();
  assert.deepEqual(results(timer), [], 'not there yet');
  Object.assign(first, { ready: true, ns: 4.5e6 });
  assert.deepEqual(results(timer), [4.5]);
  time(timer, gl, 8);
  assert.equal(gl.made, 1, 'queries are used again');
  assert.deepEqual(results(timer), [8]);
});

test('it stands aside for another\'s query, and drops a disjoint result', () => {
  const { gl, renderer } = fake(), timer = createGpuTimer(renderer);
  const other = { id: 'probe' };
  gl.open = other;
  timer.begin();
  timer.end();
  assert.equal(gl.open, other);
  gl.open = null;
  time(timer, gl, 3);
  gl.disjoint = true;
  assert.deepEqual(results(timer), []);
});

test('a lost context forgets its queries and asks for the extension again; dispose lets go of them', () => {
  const { gl, renderer, listeners } = fake(), timer = createGpuTimer(renderer);
  timer.begin();
  gl.lost = true; gl.open = null;
  listeners.webglcontextlost();
  timer.end();
  timer.begin();
  assert.equal(gl.open, null);
  gl.lost = false;
  const asked = gl.asked;
  listeners.webglcontextrestored();
  assert.equal(gl.asked, asked + 1);
  time(timer, gl, 6);
  assert.deepEqual(results(timer), [6]);
  time(timer, gl, 6);
  timer.dispose();
  assert.equal(gl.deleted, 1);
});

test('without the extension it does nothing', () => {
  const { gl, renderer } = fake({ extension: false }), timer = createGpuTimer(renderer);
  assert.equal(timer.available, false);
  timer.begin();
  timer.end();
  assert.deepEqual(results(timer), []);
  assert.equal(gl.made, 0);
});

test('it never lets queries pile up when results stop coming', () => {
  const { gl, renderer } = fake(), timer = createGpuTimer(renderer);
  for (let i = 0; i < 50; i++) { timer.begin(); timer.end(); }
  assert.ok(gl.made <= 9, `${gl.made}`);
});
