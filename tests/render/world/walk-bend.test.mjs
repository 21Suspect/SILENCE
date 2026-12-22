import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { createWalkBend, patchStemShader, packStems, packBodies, packTread, stemUniforms, treadUniforms, STEM_SLOTS, STEM_BODIES, STEM_ZONES, TREAD_SLOTS } = await import('../../../game/render/world/walk-bend.ts');
const { youngMaterial, youngDepthMaterial } = await import('../../../game/render/world/young-trees.ts');
const { stemProfile } = await import('../../../game/sim/world/stem-sway.ts');

const count = (text, what) => text.split(what).length - 1;
function compiled(material, lib) {
  const shader = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}

test('lit and depth shaders take one bend: set up first, the normal turned where there is one, the point just before projection', () => {
  const walk = createWalkBend(() => {});
  const source = new THREE.MeshStandardMaterial();
  for (const [material, lib, lit] of [[youngMaterial(source, { value: 0 }, 'Young'), THREE.ShaderLib.standard, true], [youngDepthMaterial(source), THREE.ShaderLib.depth, false],
    [new THREE.MeshDepthMaterial(), THREE.ShaderLib.depth, false]]) {
    const before = material.customProgramCacheKey();
    walk.bend(material);
    assert.equal(material.customProgramCacheKey(), `${before}-stems-v2`);
    const shader = compiled(material, lib), v = shader.vertexShader;
    assert.equal(count(v, 'void stemSetup()'), 1);
    assert.equal(count(v, 'uniform vec4 uStemFoot'), 1);
    assert.match(v, /void main\(\)\s*\{\s*stemSetup\(\);/);
    assert.ok(v.indexOf('void stemSetup()') < v.indexOf('void main'));
    assert.equal(count(v, 'transformed=stemPosition(transformed);'), 1);
    assert.match(v, /transformed=stemPosition\(transformed\);\s*#include <project_vertex>/);
    assert.equal(count(v, 'objectNormal=stemNormal(objectNormal);'), 1);
    if (!lit) assert.ok(v.indexOf('objectNormal=stemNormal') < v.indexOf('#endif', v.indexOf('#include <beginnormal_vertex>')), 'inside the depth shader\'s own guard');
    assert.equal(count(v, '{'), count(v, '}'));
    // The same uniforms for all: one update bends every pass.
    assert.equal(shader.uniforms.uStemFoot, walk.stemUniforms.uStemFoot);
    assert.equal(shader.uniforms.uStemCount, walk.stemUniforms.uStemCount);
  }
  assert.throws(() => patchStemShader({ vertexShader: 'void main(){}' }));
});

test('the shader\'s bend has the simulation\'s shape', () => {
  const shader = { vertexShader: '#include <project_vertex>' };
  patchStemShader(shader);
  const line = /float share=(.*);/.exec(shader.vertexShader)[1];
  const share = new Function('h', 'a', 'spread', 'exp', `const k=Math.min(h/a,1);return ${line};`);
  for (let h = 0; h < 8; h += .21) for (const [a, spread] of [[.4, .7], [1.1, 2.2], [1.1, 1]]) assert.ok(Math.abs(share(h, a, spread, Math.exp) - stemProfile(h, a, spread)) < 1e-9, `${h} ${a} ${spread}`);
});

test('every bend lies in a zone, unused slots match nothing, and the trail has its box', () => {
  const stems = stemUniforms();
  const bends = Array.from({ length: 30 }, (_, i) => ({ x: i < 10 ? i * .4 : i * 9, z: 100, contact: 1, spread: 2, dx: .1, dz: 0, qx: .05, qz: 0 }));
  packStems(bends, stems);
  assert.equal(stems.uStemCount.value, STEM_SLOTS);
  const zone = stems.uStemZone.value;
  for (let i = 0; i < STEM_SLOTS; i++) {
    const x = stems.uStemFoot.value[i * 4], z = stems.uStemFoot.value[i * 4 + 1];
    let inside = false;
    for (let k = 0; k < STEM_ZONES; k++) inside ||= (x - zone[k * 4]) ** 2 + (z - zone[k * 4 + 1]) ** 2 < zone[k * 4 + 2];
    assert.ok(inside, `bend ${i} at ${x} is in no zone`);
  }
  packStems([], stems);
  assert.equal(stems.uStemCount.value, 0);
  assert.ok(stems.uStemZone.value.every(v => v === 0));
  const tread = treadUniforms();
  packTread([{ x: 1, y: 2, z: 3, strength: .5 }, { x: 4, y: 2, z: -1, strength: 1 }], tread);
  assert.equal(tread.uTreadCount.value, 2);
  assert.deepEqual([...tread.uTread.value.slice(0, 4)], [1, 3, .5, 2]);
  const box = tread.uTreadZone.value;
  assert.ok(box.x < .3 && box.y < -1.7 && box.z > 4.7 && box.w > 3.7);
  packTread(Array.from({ length: 40 }, () => ({ x: 0, y: 0, z: 0, strength: 1 })), tread);
  assert.equal(tread.uTreadCount.value, TREAD_SLOTS);
});

test('an update moves the uniforms only with time passing, and the switch puts everything back', async () => {
  const stem = { x: 5, y: 0, z: 5, height: 2, radius: .03, reach: .8 };
  const walk = createWalkBend((x, z, r, into) => { if (Math.hypot(stem.x - x, stem.z - z) < r) into.push(stem); });
  const hiker = x => [{ id: 'me', x, y: 0, z: 5.05 }];
  let met = 0;
  for (let i = 0; i < 60; i++) met += walk.update(1 / 60, hiker(4 + i * .016), { x: 5, z: 5 }).length;
  assert.equal(met, 1);
  assert.equal(walk.stemUniforms.uStemCount.value, 1);
  assert.equal(walk.stemUniforms.uStemFoot.value[0], 5);
  assert.ok(walk.treadUniforms.uTreadCount.value > 0 && walk.moving);
  const held = [...walk.stemUniforms.uStemBend.value];
  walk.update(0, hiker(9), { x: 5, z: 5 });
  assert.deepEqual([...walk.stemUniforms.uStemBend.value], held, 'paused');
  assert.equal(walk.moving, false);
});

test('twigs part round the hikers nearest the eye, lower round one who crouches', () => {
  const into = stemUniforms(), walkers = Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, x: 10 - i, y: 2, z: 0, crouch: i === 5 }));
  packBodies(walkers, { x: 4, z: 0 }, into);
  const bodies = Array.from({ length: STEM_BODIES }, (_, i) => Array.from(into.uStemBody.value.slice(i * 4, i * 4 + 4)));
  assert.deepEqual(bodies.map(b => b[0]).sort((a, b) => a - b), [5, 6, 7, 8]);
  assert.ok(Math.abs(bodies[0][3] - 1.15) < 1e-6, 'the crouched one, nearest');
  packBodies([], { x: 0, z: 0 }, into);
  assert.ok(into.uStemBody.value.every(v => v === 0), 'nobody left behind');
});
