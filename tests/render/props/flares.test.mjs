import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

globalThis.location = { search: '?seed=7741' };
const { createFlares } = await import('../../../game/render/props/flares.ts');
const { createInteraction } = await import('../../../game/render/props/interaction.ts');
const { createFlarePocket } = await import('../../../game/sim/player/flare-pocket.ts');
const { flareSites } = await import('../../../game/sim/world/flare-sites.ts');
const [site] = flareSites(), key = 'flare:' + site.id;

function setup(t) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const element = { style: {}, remove() {}, setAttribute() {} };
  const container = { ownerDocument: { createElement: () => element }, appendChild() {} };
  const interaction = createInteraction(container, camera, { nearby: () => [] }, { touch: false });
  const pocket = createFlarePocket();
  const flares = createFlares({
    scene, interaction, heightAt: () => 0, taken: id => pocket.taken(id), count: () => pocket.held('me').length,
    collect: id => pocket.take('me', id), burning: () => pocket.burning,
  });
  const player = { x: site.x, z: site.z + 1 };
  camera.position.set(player.x, 1.69, player.z);
  const lights = () => { const out = []; scene.traverse(o => { if (o.isLight) out.push(o); }); return out; };
  let time = 0;
  const frame = (dt = 1 / 30) => { time += dt; pocket.update(dt); flares.update(dt, time, 1, player); };
  t.after(() => { flares.dispose(); interaction.dispose(); });
  return { scene, camera, interaction, pocket, flares, player, lights, frame };
}

test('lying flares are picked up by looking at them', t => {
  const { camera, interaction, pocket, flares, frame } = setup(t);
  frame();
  assert.ok(flares.stats().sticks >= 1 && flares.stats().caps === flares.stats().sticks, 'whole, caps on');
  camera.lookAt(interaction.position(key)); camera.updateMatrixWorld();
  interaction.update();
  assert.equal(interaction.focused?.id, key);
  assert.ok(interaction.activate());
  assert.deepEqual(pocket.held('me'), [site.id]);
  frame();
  assert.equal(interaction.position(key), undefined);
});

test('one light, there before and after: a strike changes its brightness, never the number of lights', t => {
  const { pocket, flares, lights, frame, player } = setup(t);
  frame();
  const [light] = lights();
  assert.equal(lights().length, 1);
  assert.ok(light.visible && light.intensity === 0);
  pocket.light('me', { x: player.x, y: 0, z: player.z - 4 });
  for (let i = 0; i < 30; i++) frame();
  assert.equal(lights().length, 1);
  assert.ok(light.intensity > 4, `${light.intensity.toFixed(1)} cd`);
  assert.ok(Math.hypot(light.position.x - player.x, light.position.z - player.z + 4) < .2, 'over the flare');
  assert.equal(flares.stats().burning.length, 1);
  for (let i = 0; i < 30 * 27.2; i++) frame();
  assert.equal(pocket.burning.length, 0);
  assert.equal(light.intensity, 0);
  assert.equal(flares.stats().burning.length, 0);
  const smouldering = flares.stats().sticks;
  for (let i = 0; i < 30 * 7; i++) frame();
  assert.equal(flares.stats().sticks, smouldering, 'its burnt end stays');
});

test('a thrown flare flies from the hand and comes to rest with its glow on the ground', t => {
  const { scene, pocket, lights, frame, player } = setup(t);
  pocket.take('me', 'f0');
  pocket.strike('me', 'f0', { x: player.x, y: 1.44, z: player.z }, { x: player.x, y: .03, z: player.z - 4, flight: .8 }, 0);
  frame(.1);
  const [light] = lights(), glow = scene.getObjectByName('Flare glow 0'), fire = scene.getObjectByName('Flare fire 0');
  assert.ok(fire.visible && !glow.visible, 'in the air');
  assert.ok(fire.material.uniforms.uTip.value.y > .8 && light.position.y > 1);
  for (let i = 0; i < 30; i++) frame();
  assert.ok(glow.visible);
  assert.ok(fire.material.uniforms.uTip.value.y < .1 && Math.abs(fire.material.uniforms.uTip.value.z - (player.z - 4)) < .15);
});

test('warming up shows a burning flare for one draw and puts everything back', t => {
  const { scene, flares, frame } = setup(t);
  frame();
  const names = ['Flare fire 0', 'Flare smoke 0', 'Flare glow 0'], seen = () => names.map(n => scene.getObjectByName(n).visible);
  const undo = flares.warm();
  assert.deepEqual(seen(), [true, true, true]);
  undo();
  assert.deepEqual(seen(), [false, false, false]);
});
