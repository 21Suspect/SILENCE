import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Raycaster, ShaderLib } from 'three';
import '../../helpers/register-ts-hooks.mjs';
const { CASE_BED, caseLid, firstAidPouch, launchPost, salvageCase, salvageModel, skiffModel, stationModel } = await import('../../../game/render/props/salvage-models.ts');
const { salvageFinish } = await import('../../../game/render/props/salvage-finish.ts');

function assertWinding(g, id) {
  const { position, normal } = g.attributes, indices = g.index.array;
  assert.ok(indices.length < 48000 && indices.length % 3 === 0, id);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  for (let i = 0; i < indices.length; i += 3) {
    a.fromBufferAttribute(position, indices[i]);
    b.fromBufferAttribute(position, indices[i + 1]);
    c.fromBufferAttribute(position, indices[i + 2]);
    const face = b.sub(a).cross(c.sub(a));
    assert.ok(face.lengthSq() > 1e-18, id);
    for (let j = 0; j < 3; j++) assert.ok(n.fromBufferAttribute(normal, indices[i + j]).dot(face) > 0, id);
  }
}

// Build only the small vertex buffers. No world, renderer, assets or graphics context.
test('portable equipment has a ground contact, finite attributes and one draw per assembly', () => {
  for (const id of ['patch', 'cord', 'wheel', 'belt', 'gate', 'pump', 'boat', 'post', 'tall', 'case', 'lid', 'alarm']) {
    const mesh = id === 'boat' ? skiffModel() : id === 'case' ? salvageCase() : ['lid','alarm'].includes(id) ? caseLid(id === 'alarm') : ['post', 'tall'].includes(id) ?
      launchPost(id === 'tall') : ['gate', 'pump'].includes(id) ? stationModel(id === 'gate') : salvageModel(id);
    const g = mesh.geometry;
    const { position, normal, color, uv, coating } = g.attributes;
    assert.ok(position.count > 30 && position.count < 24000, id);
    for (const a of [position, normal, color, uv, coating]) {
      assert.equal(a.count, position.count);
      assert.ok(a.array.every(Number.isFinite), id);
    }
    assert.ok(coating.normalized && coating.itemSize === 4);
    assertWinding(g, id);
    assert.equal(g.groups.length, 0);
    assert.ok(mesh.material.vertexColors);
    g.computeBoundingBox();
    const box = g.boundingBox;
    assert.ok(box.min.y <= .001 && box.max.y > .025, id);
    if (id === 'boat') assert.ok(box.max.z > 2.2 && box.min.z < -2 && box.min.y < -.2);
    else if (id === 'gate') assert.ok(box.max.y > 2.15 && box.min.x < -.8);
    else if (id === 'pump') assert.ok(box.max.y > 1 && box.max.z > .35);
    else if (id === 'case') assert.ok(box.max.y > CASE_BED && box.min.y < 0 && box.max.x > .2);
    else if (id === 'lid' || id === 'alarm') assert.ok(box.max.y > .4 && box.max.x > .25);
    else if (id === 'post' || id === 'tall') assert.ok(box.min.y < -.4 && box.max.y > (id === 'tall' ? 2 : .8));
    else assert.ok(box.max.y < .1 && box.min.y >= -.001 && box.max.x < .2);
    g.dispose(); mesh.material.dispose();
  }
});

test('equipment clears the shut lid at any pickup angle and the rescue bell stays hidden', () => {
  const alarm = caseLid(true), plain = caseLid();
  function exterior(mesh) {
    const { position, color } = mesh.geometry.attributes;
    const outside = [];
    for (let i = 0; i < position.count; i++) if (position.getZ(i) < 0) {
      outside.push(position.getX(i), position.getY(i), position.getZ(i), color.getX(i), color.getY(i), color.getZ(i));
    }
    return outside;
  }
  assert.deepEqual(exterior(alarm), exterior(plain));
  for (const id of ['cord', 'patch', 'wheel', 'belt', 'aid']) {
    const mesh = id === 'aid' ? firstAidPouch() : salvageModel(id), p = mesh.geometry.attributes.position;
    const lid = id === 'cord' ? alarm : plain;
    lid.geometry.computeBoundingBox();
    const height = .246 - lid.geometry.boundingBox.max.z - CASE_BED;
    for (let i = 0; i < p.count; i++) {
      assert.ok(Math.hypot(p.getX(i), p.getZ(i)) < .187, id);
      assert.ok(p.getY(i) < height, id);
    }
    mesh.geometry.dispose(); mesh.material.dispose();
  }
  for (const m of [alarm, plain]) { m.geometry.dispose(); m.material.dispose(); }
});

test('the first-aid patch reads as a pale plus on green canvas in a single draw', () => {
  const mesh = firstAidPouch(), g = mesh.geometry;
  assertWinding(g, 'pouch');
  assert.equal(g.groups.length, 0);
  g.computeBoundingBox();
  assert.ok(Math.abs(g.boundingBox.min.y) < .001);
  const sample = (x, z) => {
    const ray = new Raycaster(new Vector3(x, 1, z), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(mesh)[0];
    return new Vector3().fromBufferAttribute(g.attributes.color, hit.face.a);
  };
  for (const s of [-.04, .04]) {
    for (const white of [sample(s, 0), sample(0, s)]) assert.ok(Math.min(...white.toArray()) > .45);
    const green = sample(s, s);
    assert.ok(green.y > green.x * 2 && green.y > green.z);
  }
  g.dispose(); mesh.material.dispose();
});

test('hardware shares one mipmapped weathering field until the last material is released', () => {
  const a = salvageFinish(), b = salvageFinish();
  assert.equal(a.normalMap, b.normalMap);
  assert.equal(a.normalMap.image.data.byteLength, 64 * 1024);
  assert.ok(a.normalMap.generateMipmaps);
  const shader = { ...ShaderLib.standard };
  a.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vCoat = coating/);
  assert.match(shader.fragmentShader, /vec4 patina = texture2D/);
  assert.doesNotMatch(shader.fragmentShader, /#include <(normal_fragment_maps|roughnessmap_fragment|metalnessmap_fragment)>/);
  let releases = 0;
  b.normalMap.addEventListener('dispose', () => { releases++; });
  a.dispose(); a.dispose();
  assert.equal(releases, 0);
  b.dispose();
  assert.equal(releases, 1);
});
