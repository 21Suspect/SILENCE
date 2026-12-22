import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/register-ts-hooks.mjs';

const { requestLook, movementKeys, createTabGuard } = await import('../../game/core/input-guard.ts');
const { defaults } = await import('../../game/core/settings.ts');

/** A canvas whose pointer lock answers `answer(options)`, and remembers what it was asked. */
const canvas = answer => { const asked = []; return { asked, requestPointerLock(...options) { asked.push(options[0]); return answer(options[0]); } }; };
const refusal = name => Object.assign(new Error(name), { name });

test('the pointer is asked for unadjusted, and plainly when raw input is off', async () => {
  const raw = canvas(async () => {});
  await requestLook(raw, true);
  assert.deepEqual(raw.asked, [{ unadjustedMovement: true }]);
  const plain = canvas(async () => {});
  await requestLook(plain, false);
  assert.deepEqual(plain.asked, [undefined]);
});

test('a browser that refuses unadjusted movement is asked again plainly, by rejection or by throwing', async () => {
  for (const refuse of [async () => Promise.reject(refusal('NotSupportedError')), () => { throw refusal('NotSupportedError'); }]) {
    const el = canvas(options => options ? refuse() : Promise.resolve());
    await requestLook(el, true);
    assert.deepEqual(el.asked, [{ unadjustedMovement: true }, undefined]);
  }
});

test('any other refusal stands: no second grab after Escape', async () => {
  const el = canvas(async () => { throw refusal('SecurityError'); });
  await assert.rejects(requestLook(el, true), { name: 'SecurityError' });
  assert.equal(el.asked.length, 1);
});

test('an older browser that returns no promise is asked once', () => {
  const el = canvas(() => undefined);
  assert.equal(requestLook(el, true), undefined);
  assert.equal(el.asked.length, 1);
});

test('the keys held back in fullscreen are the movement bindings, Control and W', () => {
  assert.deepEqual(movementKeys(defaults().bindings).sort(),
    ['ControlLeft', 'ControlRight', 'KeyA', 'KeyC', 'KeyD', 'KeyS', 'KeyW', 'ShiftLeft', 'Space']);
  const arrows = { ...defaults().bindings, forward: 'ArrowUp' };
  assert.ok(movementKeys(arrows).includes('ArrowUp') && movementKeys(arrows).includes('KeyW'));
  assert.ok(!movementKeys(defaults().bindings).includes('Escape'), 'Escape still leaves fullscreen');
});

function guard(refuse = false) {
  const listeners = new Set(), calls = [];
  const window = { addEventListener: (type, f) => { assert.equal(type, 'beforeunload'); listeners.add(f); }, removeEventListener: (type, f) => listeners.delete(f) };
  const keyboard = { lock: codes => { calls.push(codes.join(' ')); return refuse ? Promise.reject(new Error('no')) : Promise.resolve(); }, unlock: () => calls.push('unlock') };
  return { listeners, calls, guard: createTabGuard(window, keyboard) };
}
const state = (running, pointerLocked, fullscreen) => ({ running, pointerLocked, fullscreen, keys: ['KeyW', 'ControlLeft'] });

test('the browser asks before leaving only while the mouse is locked in a running game', () => {
  const g = guard();
  g.guard.update(state(true, false, false));
  assert.equal(g.listeners.size, 0);
  g.guard.update(state(true, true, false)); g.guard.update(state(true, true, false));
  assert.equal(g.listeners.size, 1);
  const event = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
  [...g.listeners][0](event);
  assert.ok(event.prevented && event.returnValue === '');
  g.guard.update(state(false, true, false));
  assert.equal(g.listeners.size, 0, 'the menu is open');
  g.guard.update(state(true, true, false));
  g.guard.update(state(true, false, false));
  assert.equal(g.listeners.size, 0, 'the pointer unlocked');
  assert.deepEqual(g.calls, [], 'no keys are locked outside fullscreen');
});

test('the movement keys are locked once on going fullscreen and unlocked on leaving', () => {
  const g = guard();
  for (let i = 0; i < 3; i++) g.guard.update(state(true, true, true));
  assert.deepEqual(g.calls, ['KeyW ControlLeft']);
  g.guard.update(state(true, true, false)); g.guard.update(state(true, true, false));
  assert.deepEqual(g.calls, ['KeyW ControlLeft', 'unlock']);
  g.guard.update(state(true, true, true));
  g.guard.release(); g.guard.release();
  assert.deepEqual(g.calls, ['KeyW ControlLeft', 'unlock', 'KeyW ControlLeft', 'unlock']);
  assert.equal(g.listeners.size, 0);
});

test('a refused or missing keyboard lock is passed over', async () => {
  const g = guard(true);
  g.guard.update(state(true, true, true));
  await new Promise(r => setImmediate(r));
  const none = createTabGuard({ addEventListener() {}, removeEventListener() {} });
  assert.doesNotThrow(() => { none.update(state(true, true, true)); none.release(); });
});
