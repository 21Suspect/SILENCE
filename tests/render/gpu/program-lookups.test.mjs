// What keeps a settled frame free of program lookups (three.js getParameters): one light set for every pass, a program per kind of
// mesh in the depth passes, window glass drawn as two one-sided groups. game/dev/perf-probe.ts countProgramLookups measures it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { steadyDepthPrograms, meshKind } = await import('../../../game/render/gpu/shadow-variants.ts');
const { splitSeeThrough } = await import('../../../game/render/gpu/see-through.ts');
const { litInEveryPass, PASS_LAYERS } = await import('../../../game/render/world/pass-lights.ts');
const { countProgramLookups } = await import('../../../game/dev/perf-probe.ts');

/** A stand-in renderer that records what each draw was given. */
function stubRenderer() {
  const drawn = [];
  return { drawn, renderBufferDirect(_camera, scene, _geometry, material, object) { drawn.push({ scene, material, object }); } };
}
const geometry = new THREE.BoxGeometry();
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []);
const sources = walk(fileURLToPath(new URL('../../../game', import.meta.url)).replaceAll('\\', '/')).map(file => ({ file, text: fs.readFileSync(file, 'utf8') }));

test('a depth material shared by plain, instanced and skinned casters becomes one material per kind, kept', () => {
  const renderer = stubRenderer(); steadyDepthPrograms(renderer);
  const depth = new THREE.MeshDepthMaterial();
  const plain = new THREE.Mesh(geometry), instanced = new THREE.InstancedMesh(geometry, undefined, 2), tinted = new THREE.InstancedMesh(geometry, undefined, 2);
  tinted.setColorAt(0, new THREE.Color(1, 0, 0));
  depth.side = THREE.BackSide; depth.alphaTest = 0;
  for (const object of [plain, instanced, plain, instanced, tinted]) renderer.renderBufferDirect(null, null, geometry, depth, object, null);
  const [a, b, c, d, e] = renderer.drawn.map(x => x.material);
  assert.equal(a, depth, 'a plain mesh keeps the material itself');
  assert.equal(c, depth);
  assert.notEqual(b, depth);
  assert.equal(d, b, 'the same twin every time');
  assert.notEqual(e, b, 'instance colours are another program');
  assert.equal(b.side, THREE.BackSide, 'carries what the shadow pass set');
  depth.side = THREE.DoubleSide; renderer.renderBufferDirect(null, null, geometry, depth, instanced, null);
  assert.equal(renderer.drawn.at(-1).material.side, THREE.DoubleSide, 'and what it sets later');
  assert.equal(meshKind(plain, geometry), 0);
});

test('an override material is split the same way, and ordinary draws are left alone', () => {
  const renderer = stubRenderer(); steadyDepthPrograms(renderer);
  const scene = new THREE.Scene(), override = new THREE.MeshBasicMaterial(), own = new THREE.MeshStandardMaterial();
  scene.overrideMaterial = override;
  const instanced = new THREE.InstancedMesh(geometry, own, 2);
  renderer.renderBufferDirect(null, scene, geometry, override, instanced, null);
  assert.notEqual(renderer.drawn[0].material, override);
  renderer.renderBufferDirect(null, scene, geometry, own, instanced, null);
  assert.equal(renderer.drawn[1].material, own);
});

test('window glass becomes its back faces then its front faces, with the shader hooks on both', () => {
  const root = new THREE.Group(), glass = new THREE.MeshStandardMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const key = () => 'patched'; glass.customProgramCacheKey = key;
  const pane = new THREE.Mesh(new THREE.BoxGeometry(), glass), wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
  root.add(pane, wall);
  splitSeeThrough(root);
  assert.ok(Array.isArray(pane.material));
  assert.deepEqual(pane.material.map(m => m.side), [THREE.BackSide, THREE.FrontSide]);
  assert.equal(pane.material[1], glass);
  assert.equal(pane.material[0].customProgramCacheKey, key);
  assert.equal(pane.material[0].depthWrite, false);
  assert.deepEqual(pane.geometry.groups.slice(-2).map(g => g.materialIndex), [0, 1]);
  assert.ok(!Array.isArray(wall.material), 'solid double-sided surfaces are drawn once');
  splitSeeThrough(root);
  assert.equal(pane.material.length, 2, 'splitting twice changes nothing');
  assert.equal(pane.geometry.groups.length, new THREE.BoxGeometry().groups.length + 2);
});

test('panes that share a material or a geometry are each drawn from both sides', () => {
  const root = new THREE.Group(), glass = new THREE.MeshStandardMaterial({ transparent: true, side: THREE.DoubleSide }), box = new THREE.PlaneGeometry();
  const a = new THREE.Mesh(box, glass), b = new THREE.Mesh(new THREE.PlaneGeometry(), glass), c = new THREE.Mesh(box, glass);
  root.add(a, b, c); splitSeeThrough(root);
  assert.equal(b.material, a.material);
  assert.equal(c.material, a.material);
  assert.equal(box.groups.length, 2);
  assert.equal(b.geometry.groups.length, 2);
});

test('a see-through double-sided material written in the code is drawn in one pass, not two', () => {
  // Two passes set needsUpdate each frame the mesh is drawn (window glass from the models is split instead, see-through.ts).
  for (const { file, text } of sources) for (const made of text.match(/new THREE\.\w*Material\(\{[^}]*\}\)/gs) ?? [])
    if (/DoubleSide/.test(made) && /transparent:\s*true/.test(made) && !/forceSinglePass/.test(made))
      assert.match(text, /forceSinglePass = true/, `${file}: ${made.slice(0, 80)}`);
});

test('every light in the game is seen by every pass of a frame', () => {
  const light = new THREE.SpotLight();
  litInEveryPass(light);
  for (const layer of PASS_LAYERS) { const layers = new THREE.Layers(); layers.set(layer); assert.ok(light.layers.test(layers), `layer ${layer}`); }
  // A new light without it would empty the water pass's light state again, and every lit material would be looked up each frame.

  // (shadows.ts makes one only for its shadow's class.)
  const makers = sources.filter(s => !s.file.endsWith('/shadows.ts') && /new THREE\.(Point|Spot|Directional|Hemisphere|Ambient|RectArea)Light\(/.test(s.text));
  assert.ok(makers.length >= 5);
  for (const { file, text } of makers) assert.match(text, /litInEveryPass\(/, `${file} makes a light`);
});

test('the lookup counter names each material looked up and puts everything back', () => {
  const own = new THREE.MeshStandardMaterial({ name: 'patched' }), key = () => 'k'; own.customProgramCacheKey = key;
  const renderer = { properties: { get: () => ({}) } }, get = renderer.properties.get, base = THREE.Material.prototype.customProgramCacheKey;
  const count = countProgramLookups(renderer);
  const plain = new THREE.MeshStandardMaterial({ name: 'plain' });
  renderer.properties.get(own); own.customProgramCacheKey(); own.customProgramCacheKey(); plain.customProgramCacheKey();
  const rows = count.stop();
  assert.deepEqual(rows.map(([k, n]) => [k.split(' ')[0], n]), [['patched', 2], ['plain', 1]]);
  assert.equal(renderer.properties.get, get);
  assert.equal(own.customProgramCacheKey, key);
  assert.equal(THREE.Material.prototype.customProgramCacheKey, base);
});
