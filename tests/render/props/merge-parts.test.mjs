import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const { mergeParts } = await import('../../../game/render/props/merge-parts.ts');
const { doorLeafMaterial } = await import('../../../game/render/props/prop-materials.ts');

const map = new THREE.Texture(), macro = new THREE.Texture();
function library(name, tint, extras = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: extras.roughness ?? .8, metalness: extras.metalness ?? 0 });
  m.name = name; m.color.setRGB(...tint); m.map = map; m.normalMap = map; m.roughnessMap = map; m.metalnessMap = map; m.aoMap = macro;
  m.normalScale.set(extras.normal ?? 1, -(extras.normal ?? 1));
  m.userData = { lib: extras.lib ?? 'paint', vary: extras.vary ?? .2, grey: extras.grey ?? 0, ...(extras.glow ? { glow: true } : {}) };
  return m;
}
function model() {
  const root = new THREE.Group(), body = new THREE.Group(); body.name = 'camp'; body.position.x = 2; root.add(body);
  // A GLB primitive has no draw groups (a box from three has six).
  const mesh = (name, material) => { const g = new THREE.BoxGeometry(1, 1, 1); g.clearGroups(); const o = new THREE.Mesh(g, material); o.name = name; o.castShadow = o.receiveShadow = true; body.add(o); return o; };
  const red = mesh('camp_1', library('camp cooler_red', [3.8, .75, .5], { normal: .5, grey: .95 }));
  const bark = mesh('camp_2', library('camp bark', [1, 1, 1], { lib: 'bark' }));
  const white = mesh('camp_3', library('camp cooler_white', [6.8, 6.7, 6.3], { roughness: .55, vary: .04 }));
  const glass = mesh('camp_glass', library('camp pane', [1, 1, 1]));
  const lit = mesh('camp_5', library('camp window_glow', [1, 1, 1]));
  root.updateMatrixWorld(true);
  return { root, body, meshes: [red, bark, white, glass, lit] };
}
/** A level of each mesh: its first triangle only. */
const level = meshes => ({ error: .01, geometries: meshes.map(m => { const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(m.geometry.attributes)) g.setAttribute(n, a); g.setIndex([0, 1, 2]); return g; }) });

test('primitives on the same scanned maps become one, each vertex naming whose numbers it takes; names looked up stay', () => {
  const { root, body, meshes } = model();
  const out = mergeParts(root, meshes, [level(meshes)]);
  assert.deepEqual(out.meshes.map(m => m.name), ['camp_1', 'camp_2', 'camp_glass', 'camp_5'], 'one for the paint, in the first one\'s place');
  assert.deepEqual(body.children, out.meshes);
  const [paint] = out.meshes, box = new THREE.BoxGeometry(1, 1, 1);
  assert.equal(paint.geometry.index.count, box.index.count * 2);
  const part = paint.geometry.getAttribute('propPart');
  assert.equal(part.count, box.attributes.position.count * 2);
  assert.equal(part.getX(0), 0); assert.equal(part.getX(part.count - 1), 1);
  // The level's indices reach the second box's own vertices.
  assert.deepEqual([...out.levels[0].geometries[0].index.array], [0, 1, 2, 24, 25, 26]);
  assert.equal(out.levels[0].geometries[0].attributes.position, paint.geometry.attributes.position);
  assert.equal(out.levels[0].geometries[1], out.levels[0].geometries[1]);
  assert.deepEqual(paint.material.userData.parts.map(p => p.map(v => Math.round(v * 100) / 100)), [[3.8, .75, .5, .8, 0, .5, .2, .95], [6.8, 6.7, 6.3, .55, 0, 1, .04, 0]]);
});

test('the merged shader takes each number from its part, and a door leaf made from it too', () => {
  const { root, meshes } = model();
  const [paint] = mergeParts(root, meshes, []).meshes;
  for (const material of [paint.material, doorLeafMaterial(paint.material, 1, false)]) {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader, {});
    const { fragmentShader: f, vertexShader: v } = shader;
    assert.match(v, /attribute float propPart;/); assert.match(v, /vPropPart = propPart;/);
    for (const line of ['diffuse * partA.rgb', 'float roughnessFactor = partA.a;', 'float metalnessFactor = partB.x;', 'mapN.xy *= vec2( partB.y, - partB.y );', '#define uPropVary partB.z', '#define uPropGrey partB.w'])
      assert.ok(f.includes(line), line);
    assert.equal(shader.uniforms.uPartA.value.length, 16);
    assert.ok(material.customProgramCacheKey().includes('-parts'));
  }
});
