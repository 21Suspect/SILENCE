import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';
const { createInteraction, promptText, lineOfSight } = await import('../../../game/render/props/interaction.ts');
const { createCollisionWorld } = await import('../../../game/sim/world/collision.ts');

// A container that records what the prompt does, standing in for the DOM.
const fakeContainer = () => {
  const el = { style: {}, textContent: '', attrs: {}, removed: false, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.removed = true; } };
  const container = { children: [], ownerDocument: { createElement: () => el }, appendChild(child) { this.children.push(child); } };
  return { container, el };
};
const eyeCamera = (x = 0, y = 1.6, z = 0, yaw = 0, pitch = 0) => {
  const c = new THREE.PerspectiveCamera(69, 1.6, .075, 100); c.rotation.order = 'YXZ'; c.position.set(x, y, z); c.rotation.set(pitch, yaw, 0); c.updateMatrixWorld(true); return c;
};
const make = (camera = eyeCamera(), solids = [], options = {}) => {
  const world = createCollisionWorld(); world.replace('t', solids);
  const { container, el } = fakeContainer();
  return { ui: createInteraction(container, camera, world, options), el, container, world, camera };
};
const item = (over = {}) => ({ id: 'x', position: new THREE.Vector3(0, 1.2, -1.5), label: 'Left click to pick up', enabled: () => true, activate() { this.hits = (this.hits ?? 0) + 1; }, ...over });

test('the prompt is one centred, low line that fades over about 220 ms and says nothing until there is something to do', () => {
  const { ui, el, container } = make();
  assert.equal(container.children[0], el);
  assert.match(el.style.cssText, /left:50%/); assert.match(el.style.cssText, /transition:opacity 220ms/); assert.match(el.style.cssText, /pointer-events:none/);
  assert.equal(el.style.opacity, undefined, 'nothing is shown yet by script...');
  assert.match(el.style.cssText, /opacity:0/, '...and the stylesheet starts it invisible');
  ui.register(item()); ui.update();
  assert.equal(el.textContent, 'Left click to pick up'); assert.equal(el.style.opacity, '1');
  ui.update(false);
  assert.equal(el.style.opacity, '0'); assert.equal(el.textContent, 'Left click to pick up', 'the words stay while the line fades out');
  ui.dispose(); assert.equal(el.removed, true);
});

test('a drop lands on the visible floor within reach and can be collected straight away', () => {
  const feet = new THREE.Vector3(0, .45, 0), forward = new THREE.Vector3(0, -.5, -1);
  const deck = { kind: 'box', x: 0, z: 0, yaw: 0, halfX: 2, halfZ: .69, minY: .26, maxY: .45 };
  const { ui, camera } = make(eyeCamera(0, 2.14), [deck]);
  const at = ui.dropPoint(feet, forward, () => -3, () => .1, () => false);
  assert.ok(at && at.y === deck.maxY && Math.abs(at.z) < .6, JSON.stringify(at));
  const target = new THREE.Vector3(at.x, at.y + .08, at.z);
  ui.register(item({ id: 'fuse', position: target }));
  camera.lookAt(target); camera.updateMatrixWorld(true); ui.update();
  assert.equal(ui.focused?.id, 'fuse');
});

test('dropping near a wall avoids other parts, water and solids even on a short throw', () => {
  const wall = { kind: 'box', x: 0, z: -.34, yaw: 0, halfX: 2, halfZ: .04, minY: -.2, maxY: 2.2 };
  const { ui, world } = make(eyeCamera(), [wall]);
  const place = (water, occupied = () => false) => ui.dropPoint(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), () => 0, water, occupied);
  assert.equal(place(undefined), undefined);
  world.replace('t', []);
  assert.equal(place(() => 1.5), undefined);
  assert.equal(place(undefined, () => true), undefined);
  assert.deepEqual(place(undefined), { x: 0, y: 0, z: -.8 });
  const adjacent = place((x, z) => z < -.7 ? .3 : undefined, x => x >= 0);
  assert.ok(adjacent && adjacent.x < 0 && adjacent.z > -.7);
});

test('touch devices are told to tap; other wording is left alone', () => {
  assert.equal(promptText('Left click to pick up', true), 'Tap to pick up');
  assert.equal(promptText('Left click to pull the cord', false), 'Left click to pull the cord');
  assert.equal(promptText('Click to insert fuse', false), 'Left click to insert fuse');
  assert.equal(promptText('Hands full', true), 'Hands full');
  const { ui, el } = make(eyeCamera(), [], { touch: true }); ui.register(item()); ui.update();
  assert.equal(el.textContent, 'Tap to pick up');
});

test('range, view cone and enabled all have to agree, and the cone narrows with distance', () => {
  const { ui } = make();
  const target = (x, y, z, over = {}) => item({ id: 'a', position: new THREE.Vector3(x, y, z), ...over });
  const focusOf = it => { ui.register(it); ui.update(); return ui.focused?.id; };
  assert.equal(focusOf(target(0, 1.6, -1)), 'a', 'straight ahead');
  assert.equal(focusOf(target(0, 1.6, -2.6)), undefined, 'beyond the default 2.4 m');
  assert.equal(focusOf(target(0, 1.6, -2.6, { range: 3 })), 'a', 'a longer range is honoured');
  assert.equal(focusOf(target(0, 1.6, 1.5)), undefined, 'behind the player');
  assert.equal(focusOf(target(1.2, 1.6, -1.2)), undefined, '45 degrees off axis');
  assert.equal(focusOf(target(.45, 1.6, -1)), 'a', '24 degrees off, a metre away: inside the cone');
  assert.equal(focusOf(target(.9, 1.6, -2)), undefined, 'the same 24 degrees at two metres: the far cone is tighter');
  assert.equal(focusOf(target(0, 1.6, -1, { enabled: () => false })), undefined);
  assert.equal(focusOf(target(0, 1.4, -.1)), 'a', 'an item right under the nose is reachable whichever way you face');
});

test('the best item wins: the one in the middle of the view, then the nearer one', () => {
  const { ui } = make();
  ui.register(item({ id: 'edge', position: new THREE.Vector3(.5, 1.6, -1) }));
  ui.register(item({ id: 'centre', position: new THREE.Vector3(0, 1.6, -2) }));
  ui.update(); assert.equal(ui.focused.id, 'centre');
  ui.register(item({ id: 'centre-near', position: new THREE.Vector3(0, 1.6, -1) })); ui.update(); assert.equal(ui.focused.id, 'centre-near');
});

test('a wall between the eye and the item blocks it, but not a wall the item is leaning on', () => {
  const wall = { kind: 'box', x: 0, z: -1, halfX: 2, halfZ: .1, yaw: 0, minY: 0, maxY: 2.5 };
  const { ui } = make(eyeCamera(), [wall]);
  ui.register(item({ position: new THREE.Vector3(0, 1.6, -2) })); ui.update();
  assert.equal(ui.focused, undefined, 'behind the wall');
  assert.equal(ui.activate(), false);
  ui.register(item({ position: new THREE.Vector3(0, 1.6, -1.05) })); ui.update();
  assert.ok(ui.focused, 'hanging on the near face of the wall is fine');
  const low = { ...wall, maxY: 1 };
  const o = make(eyeCamera(), [low]); o.ui.register(item({ position: new THREE.Vector3(0, 1.6, -2) })); o.ui.update();
  assert.ok(o.ui.focused, 'a low wall is stepped over by the sight line, as in flashlight.canPick');
  const tall = make(eyeCamera(), [{ ...wall, minY: 0, maxY: 3 }]); assert.equal(lineOfSight(tall.world, new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(0, 1.6, -2)), false);
  assert.equal(lineOfSight(tall.world, new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(0, 1.6, .8)), true);
});

test('activate runs the focused item once and reports whether there was one', () => {
  const { ui } = make(); const a = item();
  assert.equal(ui.activate(), false);
  ui.register(a);
  assert.equal(ui.activate(), true); assert.equal(a.hits, 1);
  const away = make(eyeCamera(0, 1.6, 0, Math.PI)); away.ui.register(item());
  assert.equal(away.ui.activate(), false, 'turned the other way, so the click falls through to the torch');
});

test('a label can change under the player and the prompt follows; unregistering removes the item', () => {
  const { ui, el } = make(); let hands = false;
  const off = ui.register(item({ label: () => hands ? 'Hands full' : 'Left click to pick up' }));
  ui.update(); assert.equal(el.textContent, 'Left click to pick up');
  hands = true; ui.update(); assert.equal(el.textContent, 'Hands full');
  off(); ui.update(); assert.equal(ui.focused, undefined); assert.equal(el.style.opacity, '0');
  ui.register(item()); ui.unregister('x'); ui.update(); assert.equal(ui.focused, undefined);
});

test('an item that disappears when used is no longer offered straight away', () => {
  const { ui, el } = make(); let there = true;
  ui.register(item({ enabled: () => there, activate() { there = false; } }));
  ui.update(); assert.equal(el.style.opacity, '1');
  assert.equal(ui.activate(), true);
  assert.equal(el.style.opacity, '0'); assert.equal(ui.activate(), false);
});

test('a key-only thing (a door) is worked by the interact key, never by a click, and its prompt names the key', () => {
  const { ui, el } = make(eyeCamera(), [], { touch: false, keyLabel: () => 'E' });
  const door = item({ id: 'door', label: 'Left click to open', keyOnly: true });
  ui.register(door); ui.update();
  assert.equal(el.textContent, 'Open');
  assert.equal(el.attrs['data-control'],'E', 'the prompt says which key');
  assert.equal(ui.text, 'E to open');
  assert.equal(ui.activate(), false, 'a click does nothing to it, so the click can go to the torch');
  assert.equal(door.hits ?? 0, 0);
  assert.equal(ui.activate(true), true, 'the key works it');
  assert.equal(door.hits, 1);
  // A rebound key appears in the keycap and its accessible equivalent.
  // Pickups still take a click, even when the prompt names the key.
  const rebound = make(eyeCamera(), [], { touch: false, keyLabel: () => 'F' });
  rebound.ui.register(item({ id: 'door', label: 'Left click to close', keyOnly: true })); rebound.ui.update();
  assert.equal(rebound.el.textContent, 'Close');
  assert.equal(rebound.el.attrs['data-control'], 'F');
  assert.equal(rebound.el.attrs['aria-label'], 'F to close');
  const pickup = make(eyeCamera(), [], { touch: false, keyLabel: () => 'E' });
  const torch = item(); pickup.ui.register(torch); pickup.ui.update();
  assert.equal(pickup.el.textContent, 'Pick up');
  assert.equal(pickup.el.attrs['data-control'], 'E'); assert.equal(pickup.ui.text,'E to pick up');
  assert.equal(pickup.ui.activate(), true); assert.equal(torch.hits, 1);
  // On a touch screen there is no key: a tap works the door and the prompt says so.
  const phone = make(eyeCamera(), [], { touch: true });
  const leaf = item({ id: 'door', label: 'Left click to open', keyOnly: true }); phone.ui.register(leaf); phone.ui.update();
  assert.equal(phone.el.textContent, 'Tap to open'); assert.equal(phone.ui.activate(), true); assert.equal(leaf.hits, 1);
  assert.equal(promptText('Left click to open', false, 'E'), 'E to open'); assert.equal(promptText('Hands full', false, 'E'), 'Hands full');
});

test('work requires an uninterrupted hold on the same action and a release before the next', () => {
  const { ui, el } = make(eyeCamera(), [], { keyLabel: () => 'R' });
  let verb = 'fit the patch';
  const part = item({ work: () => ({ seconds: 1, verb }) });
  ui.register(part); ui.update();
  assert.equal(el.textContent, 'Fit the patch');
  assert.equal(el.attrs['data-control'],'Hold R');
  assert.equal(ui.text, 'Hold R to fit the patch');
  ui.activate(true); assert.equal(part.hits, undefined);
  ui.update(true, .6, true); assert.equal(ui.progress, .6);
  ui.update(false); assert.equal(ui.progress, 0);
  ui.update(true, .6, true); verb = 'pull the starter';
  ui.update(true, .6, true); assert.equal(ui.progress, 0);
  assert.match(ui.text, /Release R, then hold it again to pull the starter/);
  assert.equal(el.attrs['data-control'], '');
  assert.equal(el.attrs['aria-label'], el.textContent);
  ui.update(true, 0, false);
  assert.equal(el.attrs['data-control'], 'Hold R');
  for (let i = 0; i < 10; i++) ui.update(true, .25, true);
  assert.equal(part.hits, 1);
  assert.match(ui.text, /Release R/);
});
