import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const { createForest } = await import('../../../game/render/world/forest.ts');
const { naturalLayout } = await import('../../../game/sim/world/placement.ts');

/** A plant of one card of three rows, left side then right, as floor.py builds them. */
function card(name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-.05, 0, 0, -.05, .1, .02, -.05, .2, .06, .05, 0, 0, .05, .1, .02, .05, .2, .06], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([0, 1, 0]).flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, .5, 0, 1, 1, 0, 1, .5, 1, 1], 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array(18).fill(1), 3));
  g.setIndex([0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5]);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: new THREE.Texture(), normalMap: new THREE.Texture() }));
  mesh.name = name;
  return mesh;
}

// Exercise the real placement, batching and swaps, with no network or renderer.
function mockAssets(t, failScans = false) {
  const textures = [], models = [];
  const previous = globalThis.document;
  const context = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }),
    putImageData() {}, beginPath() {}, moveTo() {}, quadraticCurveTo() {}, stroke() {},
  };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  t.mock.method(THREE.TextureLoader.prototype, 'load', (url, loaded) => {
    const texture = new THREE.Texture();
    texture.name = url;
    textures.push(url);
    loaded?.(texture);
    return texture;
  });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', async url => {
    models.push(url);
    if (failScans) throw new Error('test scan unavailable');
    const surface = new THREE.Texture();
    // The floor's plants are cards by name, one of each (tools/assets/plants/floor.py).
    if (url.includes('/floor/')) {
      const scene = new THREE.Group();
      for (const name of ['bilberry_a', 'heather_a', 'lichen_a', 'bracken_a', 'rust_a', 'sedge_a', 'bramble_a']) scene.add(card(name));
      return {scene};
    }
    return {scene: new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({roughnessMap: surface, metalnessMap: surface}))};
  });
  return {textures, models};
}

function shaderFor(material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = {vertexShader, fragmentShader, uniforms: {}};
  material.onBeforeCompile(shader, {});
  return { ...shader, key: material.customProgramCacheKey() };
}

function assertSameProgram(a, b) {
  assert.equal(a.key, b.key);
  assert.ok(a.vertexShader === b.vertexShader, 'no hidden species constant in vertex code');
  assert.ok(a.fragmentShader === b.fragmentShader, 'no hidden species constant in fragment code');
}

test('the first forest consumes worker cells behind the veil and swaps in whole, with the original 94 m collision range', async t => {
  const requests = mockAssets(t);
  const scene = new THREE.Scene(), player = new THREE.Vector3(16, 0, 16);
  const heightAt = () => 0, exclusion = () => .15;
  const coverage = { pendingNear: 4, detailRadius: 0 };
  const forest = createForest(scene, heightAt, exclusion, player, undefined, () => coverage);
  t.after(() => forest.dispose());
  const layout = naturalLayout({ heightAt });
  await new Promise(resolve => setImmediate(resolve));
  const plants = scene.getObjectByName('Photographic forest understory');
  assert.equal(plants.userData.ready, true, plants.userData.error);
  assert.equal(forest.ready, false);
  assert.equal(forest.update(0, player), false);
  assert.equal(layout.stats().rawCells, 0);
  assert.equal(forest.colliders.length, 0);

  const tree = (x, seed) => ({ x, z: 16, y: 0, kind: 2, width: 1, height: 1, yaw: .3, seed });
  const cells = new Set();
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
    if (Math.hypot(Math.max(0, Math.abs(x * 32) - 16), Math.max(0, Math.abs(z * 32) - 16)) >= 112) continue;
    const trees = z !== 0 ? [] : x === 0 ? [tree(18, 0)] : x === 3 ? [tree(110, 1), tree(110.1, 2), tree(121.49, 3), tree(121.6, 4)] : [];
    layout.cacheCell(x, z, { trees, young: [], snags: [], scatter: [], rubble: [], deadfall: [], sticks: [], stumps: [], river: [], footprints: [] });
    cells.add(`${x},${z}`);
  }
  const cell = layout.cell;
  t.mock.method(layout, 'cell', (x, z) => {
    assert.ok(cells.has(`${x},${z}`), 'no outer cell can force synchronous generation');
    return cell(x, z);
  });
  coverage.detailRadius = 80;
  forest.update(.1, player);
  assert.equal(forest.collisionVersion, 0);
  assert.equal(forest.ready, false);
  coverage.pendingNear = 0;
  let swaps = 0;
  for (let frame = 0; frame < 500 && !forest.ready; frame++) {
    if (forest.update(frame, player)) swaps++;
    assert.ok([0, 2].includes(forest.colliders.length), 'no partly built collider list can escape');
  }
  assert.equal(forest.ready, true);
  assert.ok(plants.userData.counts);
  await t.test('healthy scans skip fallback maps, and the floor loads its own cards and the fern only', () => {
    assert.ok(!requests.textures.some(url => url.includes('/granite-')));
    assert.deepEqual(requests.models.filter(url => url.includes('/plantassets/')).sort(), ['/plantassets/fern_02/fern_02.gltf', '/plantassets/floor/floor.glb']);
    const bilberry = forest.impostorSource.plants.find(p => p.flora === 'bilberry').models[0].material;
    // Tagged as a cut-out, so its mips keep their coverage (render/gpu/texture-compressor.ts).
    assert.equal(bilberry.alphaMap.userData.cutout, bilberry.alphaTest);
    assert.equal(bilberry.alphaMap.flipY, false);
    // The vertex colour is occlusion: it goes to the sky's light (impostor sky factor), not into the colour.
    assert.equal(bilberry.vertexColors, false);
    const rock = forest.impostorSource.scatter.rocks[0].material;
    assert.ok(rock.roughnessMap);
    assert.equal(rock.metalnessMap, null);
  });
  assert.equal(swaps, 1);
  assert.equal(layout.stats().rawCells, 0);
  assert.deepEqual(forest.colliders.map(c => c.x), [18, 110]);
  const stand = scene.children.find(group => group.userData.species);
  assert.equal(stand.userData.species.reduce((n, s) => n + s.count, 0), 4, 'render buffer extends past the collision range');
  const trunk = forest.solidColliders.find(c => c.tag === 'tree');
  assert.equal(trunk.radius, forest.impostorSource.radius(2, 1, 1, 0));
  for (const height of [1.5, 6, 12, 22]) for (const angle of [0, 1, 3, 5]) {
    const hit = trunk.barkContact(angle, height);
    assert.ok(hit && Number.isFinite(hit.x + hit.z), 'a climbing foot can still find the bent trunk');
  }

  await t.test('tree bounds are uniforms, so oak and pine can share a compiled lighting program', () => {
    const models = forest.impostorSource.models;
    for (const part of ['bark', 'leaves']) {
      const pine = shaderFor(models[0][part]), oak = shaderFor(models[12][part]);
      assertSameProgram(pine, oak);
      assert.ok(oak.uniforms.uForestBounds.value.z > pine.uniforms.uForestBounds.value.z);
      assert.deepEqual(pine.uniforms.uForestFade.value.toArray(), [83 ** 2, 98 ** 2]);
    }
  });

  await t.test('the plant levels share one program, each dissolving into the next over one band', () => {
    const meshes = [];
    plants.traverse(o => { if (o.isMesh && o.name.startsWith('Floor plants')) meshes.push(o); });
    assert.ok(meshes.length >= 2, `${meshes.length} plant draws`);
    const shaders = meshes.map(mesh => shaderFor(mesh.material));
    for (const shader of shaders.slice(1)) assertSameProgram(shaders[0], shader);
    assert.match(shaders[0].fragmentShader, /lodFadeDiscard\(vPlantFadeIn,vPlantFadeOut\)/);
    const bands = new Map(meshes.map((mesh, i) => [mesh.name, shaders[i].uniforms.uPlantBand.value.toArray()]));
    for (const [name, band] of bands) {
      const [, kind, level] = /Floor plants (\w+) (\d)/.exec(name), next = bands.get(`Floor plants ${kind} ${+level + 1}`);
      if (next) assert.deepEqual(next.slice(0, 2), band.slice(2), `${kind}: levels ${level} and ${+level + 1} overlap`);
    }
  });
});

test('a failed scan falls back to procedural placement without trapping the player behind the loading veil', async t => {
  const requests = mockAssets(t, true);
  const error = t.mock.method(console, 'error', () => {}), warn = t.mock.method(console, 'warn', () => {});
  const scene = new THREE.Scene(), player = new THREE.Vector3(), heightAt = () => 0;
  const forest = createForest(scene, heightAt, () => 1, player, undefined, () => ({ pendingNear: 0, detailRadius: 0 }));
  t.after(() => forest.dispose());
  const layout = naturalLayout({ heightAt });
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
    const stumps = x || z ? [] : [{ x: 2, y: 0, z: 2, size: .4, yaw: .7, variant: .1 }];
    const rubble = x || z ? [] : [{ x: 4, y: 0, z: 2, size: .6, yaw: .3, variant: 1.1 }];
    layout.cacheCell(x,z,{trees:[], young:[], snags:[], scatter:[], rubble, deadfall:[], sticks:[], stumps, river:[], footprints:[]});
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(error.mock.calls.some(c => /botanical assets/.test(c.arguments[0])));
  assert.ok(warn.mock.calls.some(c => /forest scatter/.test(c.arguments[0])));
  for (let frame = 0; frame < 100 && !forest.ready; frame++) forest.update(frame, player);
  assert.equal(forest.ready, true);
  assert.ok(forest.solidColliders.some(c => c.tag === 'stump'));
  assert.ok(forest.solidColliders.some(c => c.tag === 'rock'));
  const granite = scene.getObjectByName('Weathered granite').material;
  for (const [map, kind] of [[granite.map,'diff'], [granite.normalMap,'normal'], [granite.roughnessMap,'rough']]) {
    const url = `/plantassets/forest-variety/granite-${kind}.jpg`;
    assert.equal(map.name, url);
    assert.equal(requests.textures.filter(item => item === url).length, 1);
  }
});

test('thin trunks are marked to yield, and young growth, thin trees and the plants underfoot give way to a walker', async t => {
  mockAssets(t);
  const scene = new THREE.Scene(), player = new THREE.Vector3(), heightAt = () => 0;
  const forest = createForest(scene, heightAt, () => .15, player, undefined, () => ({ pendingNear: 0, detailRadius: 0 }));
  t.after(() => forest.dispose());
  const layout = naturalLayout({ heightAt });
  const thin = { x: 6, z: 0, y: 0, kind: 4, width: .3, height: .22, yaw: 0, seed: 0 }, thick = { x: -6, z: 0, y: 0, kind: 2, width: 1, height: 1, yaw: 0, seed: 0 };
  const sapling = { x: 3, z: 3, y: 0, tall: 2.4, kind: 2, yaw: .4, seed: 1, dense: .5 };
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
    const here = x === 0 && z === 0;
    layout.cacheCell(x, z, { trees: here ? [thin] : x === -1 && z === 0 ? [thick] : [], young: here ? [sapling] : [], snags: [], scatter: [], rubble: [], deadfall: [], sticks: [], stumps: [], river: [], footprints: [] });
  }
  await new Promise(resolve => setImmediate(resolve));
  for (let frame = 0; frame < 100 && !forest.ready; frame++) forest.update(frame, player);
  assert.equal(forest.ready, true);
  const solid = x => forest.solidColliders.find(c => c.tag === 'tree' && c.ax === x);
  assert.equal(solid(6).yields, true, 'a birch stem a hand can close round');
  assert.equal(solid(-6).yields, undefined, 'a grown spruce');
  // Both thin things are met: walk from 1.5 m off straight into each.
  for (const stem of [sapling, thin]) {
    let met = 0;
    for (let i = 0; i <= 50; i++) met += forest.walk(1 / 60, [{ id: 'me', x: stem.x - 1.5 + i * .03, y: 0, z: stem.z + .05 }], player).length;
    assert.equal(met, 1);
    assert.ok(forest.bending);
  }
  const meshes = [];
  scene.traverse(o => { if (o.isMesh) meshes.push(o); });
  const bent = material => material.customProgramCacheKey().endsWith('-stems-v2');
  const young = meshes.filter(o => o.name.startsWith('Young '));
  assert.ok(young.length > 0);
  for (const mesh of young) {
    if (/shadow$/.test(mesh.name)) assert.ok(bent(mesh.customDepthMaterial), mesh.name);
    else assert.ok(bent(mesh.material), mesh.name);
  }
  const birch = meshes.filter(o => /^Silver birch|^Canopy broadleaf/.test(o.name));
  assert.ok(birch.length > 0);
  for (const mesh of birch) {
    if (/shadow$/.test(mesh.name)) assert.ok(mesh.customDepthMaterial && bent(mesh.customDepthMaterial), mesh.name);
    else if (/^Silver birch/.test(mesh.name)) {
      for (const material of [mesh.material, mesh.customDepthMaterial]) if (material && material.type !== 'MeshBasicMaterial') assert.ok(bent(material), mesh.name);
    } else assert.ok(bent(mesh.material), mesh.name);
  }
  // The same uniforms reach the young growth's lit and shadow shaders, and hold both bends' feet.
  const look = young.find(o => !/shadow$/.test(o.name));
  const lit = shaderFor(look.material);
  // Taking a grown tree's maps does not take its bend twice: one of each in every young shader.
  for (const mesh of young) {
    const text = shaderFor(/shadow$/.test(mesh.name) ? mesh.customDepthMaterial : mesh.material).vertexShader;
    for (const once of ['void stemSetup()', ' stemSetup();', 'transformed=stemPosition(transformed);']) assert.equal(text.split(once).length, 2, `${mesh.name}: ${once}`);
  }
  assert.ok(lit.uniforms.uStemCount.value >= 1);
  const feet = [...lit.uniforms.uStemFoot.value];
  assert.ok(Array.from({ length: lit.uniforms.uStemCount.value }, (_, i) => feet[i * 4]).includes(6));
  // The bend is laid after the root arms and the wind, before the projection, on the bark as on the leaves.
  const bark = shaderFor(forest.impostorSource.models[8].bark).vertexShader;
  assert.ok(bark.indexOf('rootShift') < bark.indexOf('transformed=stemPosition'), 'after the root arms');
  assert.ok(bark.indexOf('vBarkWorld=') < bark.indexOf('transformed=stemPosition'), 'bark patterns stay with the surface');
  const plant = meshes.find(o => o.name.startsWith('Floor plants'));
  const floor = shaderFor(plant.material);
  assert.equal(floor.uniforms.uTreadCount.value > 0, true);
  assert.match(floor.vertexShader, /uniform vec4 uTread\[16\];uniform vec4 uTreadZone;uniform int uTreadCount;/);
  assert.equal(floor.vertexShader.split('{').length, floor.vertexShader.split('}').length);
});
