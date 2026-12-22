import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/register-ts-hooks.mjs';
const { bearingTo, headingOfYaw, relativeBearing, rangeText, createCompassStrip, SPAN } = await import('../../game/ui/compass-strip.ts');
const { makeProjection, MAP_BOUNDS } = await import('../../game/sim/world/map-shapes.ts');

test('north is up the paper map and east to its right', () => {
  const p = makeProjection(MAP_BOUNDS, 1000, 900, 20), [x0, y0] = p.toCanvas(0, 0);
  for (const [bearing, dx, dy] of [[0, 0, -1], [90, 1, 0], [180, 0, 1], [270, -1, 0]]) {
    const [wx, wz] = p.toWorld(x0 + dx * 100, y0 + dy * 100);
    assert.ok(Math.abs(relativeBearing(bearingTo(wx, wz), bearing)) < 1e-6, `${bearing}`);
  }
});

test('the heading follows the camera: yaw 0 looks north and turning left is anticlockwise', () => {
  assert.equal(headingOfYaw(0), 0);
  assert.ok(Math.abs(headingOfYaw(Math.PI / 2) - 270) < 1e-9, 'a quarter turn to the left faces west');
  assert.ok(Math.abs(headingOfYaw(-Math.PI / 2) - 90) < 1e-9);
  assert.ok(Math.abs(headingOfYaw(9 * Math.PI) - 180) < 1e-9);
  // The camera's forward vector is (-sin yaw, -cos yaw): a pin dead ahead is at no relative bearing whatever the yaw.
  for (const yaw of [0, .7, 2.9, -2, 11]) assert.ok(Math.abs(relativeBearing(bearingTo(-Math.sin(yaw), -Math.cos(yaw)), headingOfYaw(yaw))) < 1e-9);
});

test('relative bearing takes the short way round, and ranges read in tens of metres', () => {
  assert.equal(relativeBearing(10, 350), 20);
  assert.equal(relativeBearing(350, 10), -20);
  assert.equal(relativeBearing(180, 0), 180);
  assert.equal(rangeText(3), 'HERE'); assert.equal(rangeText(147), '150 m'); assert.equal(rangeText(1260), '1.3 km');
});

const fakeDom = () => {
  const writes = [];
  const make = () => {
    const el = { children: [], className: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); }, remove() { this.removed = true; } };
    let text = '';
    el.style = new Proxy({}, { set(t, k, v) { t[k] = v; writes.push(`${String(k)}=${v}`); return true; } });
    Object.defineProperty(el, 'textContent', { get: () => text, set: v => { text = v; writes.push(`text=${v}`); } });
    return el;
  };
  const container = { children: [], ownerDocument: { createElement: make }, appendChild(c) { this.children.push(c); } };
  return { container, writes };
};
const make = options => {
  const { container, writes } = fakeDom(), compass = createCompassStrip(container, options);
  const root = container.children[0], [view, , marker, range] = root.children, [track] = view.children;
  let now = 1000;
  const state = { x: 0, z: 0, yaw: 0, allowed: true, pin: undefined };
  const run = (seconds, change = () => {}) => { for (let t = 0; t < seconds * 1000 - 1e-6; t += 100) { now += 100; change(state); compass.update({ now, ...state }); } };
  return { compass, root, track, marker, range, writes, state, run };
};

test('it is faded out while the player stands still with no pin, and comes up on walking or looking about', () => {
  const c = make();
  c.run(1);
  assert.equal(c.compass.shown, false);
  c.run(1, s => { s.z -= .2; });
  assert.equal(c.compass.shown, true, 'walking');
  c.run(2);
  assert.equal(c.compass.shown, true, 'it lingers');
  c.run(2);
  assert.equal(c.compass.shown, false, 'and fades');
  c.run(1, s => { s.yaw += .004; });
  assert.equal(c.compass.shown, false, 'a drifting mouse is not looking about');
  c.run(.5, s => { s.yaw += .25; });
  assert.equal(c.compass.shown, true, 'a look round');
});

test('a pin keeps it up, marked where it lies, clamped to the edge when behind', () => {
  const c = make();
  c.state.pin = { x: 0, z: -147 };
  c.run(5);
  assert.equal(c.compass.shown, true);
  assert.equal(c.marker.style.left, '50.0%'); assert.equal(c.range.textContent, '150 m'); assert.equal(c.marker.className, 'sl-compass-pin');
  c.run(.1, s => { s.pin = { x: 100, z: -100 }; });
  assert.equal(c.marker.style.left, `${(50 + 45 / SPAN * 100).toFixed(1)}%`, 'north-east, to the right');
  c.run(.1, s => { s.pin = { x: -20, z: 300 }; });
  assert.equal(c.marker.className, 'sl-compass-pin sl-left');
  c.run(.1, s => { s.pin = { x: 3, z: 3 }; });
  assert.equal(c.range.textContent, 'HERE'); assert.equal(c.marker.style.left, '50.0%');
  // Lifted: it fades, and the next time the strip comes up there is no mark on it.
  c.run(.1, s => { s.pin = undefined; });
  assert.equal(c.compass.shown, false);
  c.run(.3, s => { s.x += .2; });
  assert.equal(c.marker.style.display, 'none'); assert.equal(c.range.textContent, '');
});

test('the strip slides with the view and the DOM is left alone while nothing changes', () => {
  const c = make();
  c.state.pin = { x: 50, z: 50 };
  c.run(1);
  const slide = c.track.style.transform;
  c.writes.length = 0;
  c.run(3);
  assert.deepEqual(c.writes, []);
  c.run(.1, s => { s.yaw -= .3; });
  assert.notEqual(c.track.style.transform, slide);
  // The heading is under the centre: the track is shifted by heading + 90 - half the span, out of its 540 degrees.
  assert.equal(c.track.style.transform, `translateX(${(-(headingOfYaw(-.3) + 90 - SPAN / 2) / 540 * 100).toFixed(3)}%)`);
});

test('the setting hides it, and menus take it away at once', () => {
  let enabled = false;
  const c = make({ enabled: () => enabled });
  c.state.pin = { x: 50, z: 50 };
  c.run(1);
  assert.equal(c.compass.shown, false);
  enabled = true; c.run(.1);
  assert.equal(c.compass.shown, true);
  c.run(.1, s => { s.allowed = false; });
  assert.equal(c.compass.shown, false); assert.equal(c.root.style.transition, 'none');
  c.run(.1, s => { s.allowed = true; });
  assert.equal(c.root.style.transition, '', 'the stylesheet\'s fade again');
  c.compass.dispose(); assert.equal(c.root.removed, true);
});

test('reduced motion drops the fade', () => {
  const c = make({ reducedMotion: () => true });
  c.run(.1);
  assert.equal(c.root.style.transition, 'none');
});
