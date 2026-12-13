import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import '../../helpers/register-ts-hooks.mjs';

const { createEncounters } = await import('../../../game/render/creature/encounters.ts');
const { SPIDER_MODEL_URL } = await import('../../../game/render/creature/spider-rig.ts');
const { createCaughtHiker } = await import('../../../game/render/props/caught-hiker.ts');
const { createCollisionWorld } = await import('../../../game/sim/world/collision.ts');
const { CAPTURE: T } = await import('../../../game/sim/player/capture.ts');
const v = (...args) => new THREE.Vector3(...args);

async function stage(t, floor) {
  // Exercise the shipped bones and skinned vertices. Only texture decoding is skipped.
  const bytes = readFileSync(new URL(`../../../public${SPIDER_MODEL_URL}`, import.meta.url));
  const loader = new GLTFLoader().register(parser => {
    parser.loadTextureImage = async () => new THREE.Texture();
    return { name: 'noImages' };
  });
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  t.mock.method(GLTFLoader.prototype, 'load', (_url, loaded) => loaded(gltf));
  const scene = new THREE.Scene(), world = createCollisionWorld();
  const audio = new Proxy({}, { get: () => () => true });
  const creature = createEncounters(scene, floor, audio, world, undefined, undefined, { seed: 3, opening: false });
  t.after(() => creature.dispose());
  assert.ok(creature.modelStatus().ready);
  return { scene, creature, world };
}

function checkGrip(skin, sleeve, sign) {
  // The sleeve is about 17 cm across. Measure the actual tips in its moving
  // frame so a flat hand lined up beside the shoulder cannot pass this test.
  const side = sign < 0 ? 'L' : 'R', inverse = sleeve.matrixWorld.clone().invert();
  const { skinIndex } = skin.geometry.attributes, point = v();
  const digits = skin.skeleton.bones.map(b => b.name.startsWith('finger_' + side) && b.name.endsWith('_2') ? +b.name[8] : -1);
  const reach = Array(5).fill(Infinity), distance = Array(5).fill(Infinity);
  for (let i = 0; i < skinIndex.count; i++) {
    const f = digits[skinIndex.getX(i)];
    if (f < 0) continue;
    skin.getVertexPosition(i, point).applyMatrix4(skin.matrixWorld).applyMatrix4(inverse);
    reach[f] = Math.min(reach[f], sign * point.x);
    distance[f] = Math.min(distance[f], Math.hypot(point.x, point.z));
  }
  for (let f = 0; f < 5; f++) {
    assert.ok(reach[f] < -.045, `${side}${f} stopped short of wrapping the sleeve`);
    assert.ok(distance[f] > .045 && distance[f] < .095, `${side}${f} sleeve radius ${distance[f]}`);
    const height = joint => skin.skeleton.getBoneByName(`finger_${side}${f}_${joint}`).getWorldPosition(point).applyMatrix4(inverse).y;
    assert.ok(height(1) > height(2) + .02, `${side}${f} should also hook down the sleeve`);
  }
}

for (const [side, hz, yaw] of [[1, 60, .777], [-1, 30, -2.08]]) {
  test(`catch at ${hz} Hz, side ${side}: both palms, teeth and cast follow the hiker on a bank`, async t => {
    const floor = (x, z) => .07 * x + .17 * z;
    const { scene, creature, world } = await stage(t, floor);
    const victim = createCaughtHiker(scene, floor, world);
    t.after(() => victim.dispose());
    const snapshot = { ...creature.snapshot(), x: 13, z: -8, y: floor(13, -8), yaw, grabbing: true, visible: true };
    const forward = v(Math.sin(yaw), 0, Math.cos(yaw)), lateral = v(forward.z, 0, -forward.x);
    const target = v(snapshot.x, 0, snapshot.z).addScaledVector(forward, 1.78);
    target.y = floor(target.x, target.z);
    victim.begin(0, { ...target, yaw: yaw + 1.7, crouch: side < 0 }, false, side);
    const sleeves = scene.getObjectByName('Field jacket').children.filter(o => o.name === 'Shoulder');
    const skin = scene.getObjectsByProperty('isSkinnedMesh', true).find(o => o.material.name === 'Skin v2 face');
    const point = name => scene.getObjectByName(name).getWorldPosition(v());
    const times = new Set([T.clutch, T.hoist, T.gape, T.bite, T.cast, T.release - .001, T.release, T.recover]);
    for (let i = 0; i <= hz * 2.6; i++) times.add(i / hz);
    let last = -1 / hz, neck, held, gap;
    for (const seconds of [...times].sort((a, b) => a - b)) {
      creature.attack(seconds, target, side);
      // A guest watching from a moving point never becomes the bite target.
      creature.follow(snapshot, seconds - last, 30 + seconds, 1, v(12 * Math.sin(seconds), 0, 0));
      last = seconds;
      const c = creature.contacts(), b = victim.update(seconds, c);
      scene.updateMatrixWorld(true);
      assert.ok(Math.abs(c.up.dot(c.forward)) < 1e-6);
      if (seconds === T.clutch) held = c.neck.y;
      if (seconds === T.hoist) assert.ok(c.neck.y > held + .32);
      if (seconds >= T.clutch && seconds < T.release) {
        assert.ok(c.left.distanceTo(b.left) < 1e-5 && c.right.distanceTo(b.right) < 1e-5);
      }
      if ([T.hoist, T.gape, T.bite, T.cast].includes(seconds)) {
        checkGrip(skin, sleeves[0], -1);
        checkGrip(skin, sleeves[1], 1);
      }
      const upper = creature.bitePoint(v(), 0), lower = creature.bitePoint(v(), 1);
      if (seconds === T.gape) gap = upper.distanceTo(lower);
      if (seconds >= T.bite && seconds < T.unlock - .04) {
        const shoulder = side > 0 ? b.right : b.left;
        assert.ok(gap > .15 && upper.distanceTo(lower) < gap * .65, 'the jaw closes around the shoulder');
        assert.ok(upper.distanceTo(shoulder) < .1 && lower.distanceTo(shoulder) < .1);
        assert.ok(c.bite.distanceTo(b.head) > .19);
      }
      if (seconds === T.release - .001) neck = c.neck.clone();
      if (seconds === T.release) {
        const derivative = c.neck.clone().sub(neck).multiplyScalar(1000);
        assert.ok(derivative.distanceTo(c.velocity) < .08, 'the cast never stops at the handoff');
        assert.ok(c.velocity.dot(forward) > 3 && side * c.velocity.dot(lateral) > 1 && c.velocity.y > 1);
      }
      if (seconds > T.release && seconds < T.recover) {
        const leg = side > 0 ? 'R0' : 'L0';
        const lower = new THREE.Line3(point('meta_' + leg), point('tarsus_' + leg));
        const upper = new THREE.Line3(point('tibia_' + leg), lower.start);
        for (const segment of [lower, upper]) for (const p of [b.head, b.chest, b.hip]) {
          assert.ok(segment.closestPointToPoint(p, true, v()).distanceTo(p) > .25, 'the throw clears the forward leg');
        }
      }
      if (seconds === T.recover) assert.equal(c.grip, 0);
    }
    creature.attack(undefined);
    assert.equal(creature.contacts(), undefined);
  });
}

test('releasing a co-op victim turns the visible Listener away and buys a rescue before a fresh sprint draws it back', async t => {
  const { creature } = await stage(t, () => 0);
  const player = v(), view = v(0, 0, -1), dt = 1 / 30;
  const senses = { vx: 0, vz: 0, sprinting: false, crouching: false, flashlightOn: false, inWater: false, onLadder: false, indoors: false };
  let elapsed = 0;
  const frame = () => {
    creature.update(dt, elapsed += dt, player, view, 1, 23.5, senses);
    return creature.snapshot();
  };
  frame();
  creature.spawn(player, view, 'hunt');
  for (let i = 0; i < 300 && !creature.grabbing; i++) frame();
  assert.ok(creature.grabbing);
  for (let i = 0; i * dt <= T.black; i++) { creature.attack(i * dt, player, 1); frame(); }
  const at = creature.snapshot();
  creature.release(elapsed);
  assert.equal(creature.contacts(), undefined);
  assert.equal(creature.takeStrike(), false);
  assert.equal(creature.feedback().contact, false);
  senses.hiker = 'rescuer';
  let previous = at;
  for (let i = 0; i < 165; i++) {
    if (!(i % 10)) creature.hear({ loudness: 1, source: 'aid', x: 0, z: 0, hiker: senses.hiker });
    const body = frame();
    assert.ok(body.visible && !body.grabbing);
    assert.ok(Math.hypot(body.x - previous.x, body.z - previous.z) < .4, 'walks continuously');
    assert.ok(Math.abs(body.yaw - previous.yaw) < .2, 'turns continuously');
    previous = body;
  }
  const distance = () => { const { x, z } = creature.snapshot(); return Math.hypot(x, z); };
  const away = distance();
  assert.ok(away > 15 && Math.cos(previous.yaw - at.yaw) < -.5);
  for (let i = 0; i < 12; i++) frame();
  assert.notEqual(creature.feedback().source, 'aid', 'unheard sounds are never replayed');
  for (let i = 0; i < 60; i++) {
    if (!(i % 8)) creature.hear({ loudness: 1, source: 'sprint', x: 0, z: 0, hiker: senses.hiker });
    frame();
  }
  assert.equal(creature.feedback().source, 'sprint');
  assert.ok(distance() < away - 4);
});
