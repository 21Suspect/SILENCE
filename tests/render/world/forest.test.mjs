import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const { createForest } = await import('../../../game/render/world/forest.ts');
const { naturalLayout } = await import('../../../game/sim/world/placement.ts');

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
    layout.cacheCell(x, z, { trees, scatter: [], rubble: [], deadfall: [], sticks: [], stumps: [], river: [], footprints: [] });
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
  await t.test('healthy scans skip fallback maps and the unused grass mesh, keeping the glTF material layout', () => {
    assert.ok(!requests.textures.some(url => url.includes('/granite-')));
    assert.ok(!requests.models.some(url => url.includes('/grass_medium_02/')));
    const fine = forest.impostorSource.plants.find(p => p.flora === 'fine').models[0].material;
    assert.equal(fine.map.colorSpace, THREE.SRGBColorSpace);
    for (const [map, kind] of [[fine.map,'diff'], [fine.normalMap,'nor_gl'], [fine.roughnessMap,'arm']]) {
      assert.equal(map.name, `/plantassets/grass_medium_02/textures/grass_medium_02_${kind}_1k.jpg`);
      assert.equal(map.flipY, false);
      assert.equal(map.wrapS, THREE.RepeatWrapping);
      assert.equal(map.wrapT, THREE.RepeatWrapping);
    }
    assert.equal(fine.alphaMap.name, '/plantassets/grass_medium_02/alpha.png');
    assert.equal(fine.alphaMap.flipY, false);
    assert.equal(fine.metalnessMap, null);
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

  await t.test('the two plant levels use the same program while retaining their complementary dither and wind', () => {
    const foliage = forest.impostorSource.plants;
    const fern = shaderFor(foliage.find(p => p.flora === 'fern').models[0].material);
    const shrub = shaderFor(foliage.find(p => p.flora === 'shrub').models[0].material);
    assertSameProgram(fern, shrub);
    assert.deepEqual(fern.uniforms.uPlantShape.value.toArray(), [48, .17, 12, 16]);
    assert.deepEqual(shrub.uniforms.uPlantShape.value.toArray(), [40, .22, 12, 16]);
    const materials = new Set();
    plants.traverse(o => { if (o.isMesh) materials.add(o.material); });
    const distant = [...materials].map(shaderFor).find(shader => shader.uniforms.uPlantFar?.value);
    assert.ok(distant, 'the real understory ring contains the distant level');
    assertSameProgram(fern, distant);
    assert.equal(fern.uniforms.uPlantFar.value, false);
    assert.match(fern.fragmentShader, /getAlphaHashThreshold\(vPosition\)<vFernBlend\)!=uPlantFar/);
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
    layout.cacheCell(x,z,{trees:[], scatter:[], rubble, deadfall:[], sticks:[], stumps, river:[], footprints:[]});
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
