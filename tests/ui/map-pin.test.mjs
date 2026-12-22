import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/register-ts-hooks.mjs';
const { createPressTracker, placePin, DRAG_SLOP, PIN_REACH, PIN_TOUCH_REACH } = await import('../../game/ui/map-pin.ts');

test('a press that stays put is a click', () => {
  const press = createPressTracker();
  press.down(1, 100, 100); press.move(1, 100 + DRAG_SLOP - 1, 100);
  assert.equal(press.up(1, 101, 101), true);
  assert.equal(press.up(1, 101, 101), false, 'only once');
});

test('a drag pans the map and never pins, even if it comes back to where it began', () => {
  const press = createPressTracker();
  press.down(1, 100, 100); press.move(1, 160, 130); press.move(1, 100, 100);
  assert.equal(press.up(1, 100, 100), false);
  press.down(1, 100, 100);
  assert.equal(press.up(1, 100 + DRAG_SLOP + 1, 100), false, 'travel seen only at release counts too');
});

test('a second finger or a cancelled pointer spoils the press, and the next one starts afresh', () => {
  const press = createPressTracker();
  press.down(3, 50, 50); press.down(4, 90, 90, false);
  assert.equal(press.up(4, 90, 90), false);
  assert.equal(press.up(3, 50, 50), false, 'a pinch is not a click');
  press.down(5, 50, 50); press.cancel();
  assert.equal(press.up(5, 50, 50), false);
  press.down(6, 50, 50);
  // Its release was lost: a new first finger must not be taken for a second one.
  press.down(7, 80, 80);
  assert.equal(press.up(7, 80, 80), true);
});

test('a click drops the pin, a click on it lifts it, a click elsewhere moves it', () => {
  const first = placePin(undefined, { x: 10, z: -20 }, undefined);
  assert.deepEqual(first, { x: 10, z: -20 });
  assert.equal(placePin(first, { x: 11, z: -20 }, PIN_REACH - 1), undefined);
  assert.deepEqual(placePin(first, { x: 200, z: 40 }, 90), { x: 200, z: 40 });
  assert.equal(placePin(first, { x: 13, z: -20 }, 18, PIN_TOUCH_REACH), undefined, 'a fingertip reaches further');
  assert.deepEqual(placePin(first, { x: 13, z: -20 }, 18), { x: 13, z: -20 });
});
