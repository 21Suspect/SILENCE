import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
const C = await import('../../../game/render/world/floor-cards.ts');
const E = await import('../../../game/sim/world/ecology.ts');

/** The plants as floor.py built them: positions, uvs and indices of each mesh of floor.glb (no loader, no textures). */
function floor() {
  const bytes = fs.readFileSync('public/plantassets/floor/floor.glb');
  const jsonLength = bytes.readUInt32LE(12), json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString());
  const bin = bytes.subarray(20 + jsonLength + 8);
  const read = accessor => {
    const a = json.accessors[accessor], view = json.bufferViews[a.bufferView], size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const Type = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    const out = new Type(a.count * size), stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
    for (let i = 0; i < a.count; i++) {
      const at = (view.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * stride;
      out.set(new Type(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + size * Type.BYTES_PER_ELEMENT)), i * size);
    }
    return new THREE.BufferAttribute(out, size, !!a.normalized);
  };
  return Object.fromEntries(json.meshes.map(mesh => {
    const p = mesh.primitives[0], g = new THREE.BufferGeometry();
    for (const [name, key] of [['position', 'POSITION'], ['normal', 'NORMAL'], ['uv', 'TEXCOORD_0'], ['color', 'COLOR_0']]) g.setAttribute(name, read(p.attributes[key]));
    g.setIndex(read(p.indices));
    return [mesh.name, g];
  }));
}
const meshes = floor();
const byName = prefix => Object.keys(meshes).filter(n => n.startsWith(prefix + '_')).sort().map(n => C.cardsOf(meshes[n]));
const triangles = cards => cards.reduce((n, c) => n + (c.rows - 1) * 2, 0);

test('each plant comes apart into its cards and goes together again with the same triangles', () => {
  for (const [name, mesh] of Object.entries(meshes)) {
    const cards = C.cardsOf(mesh), again = C.cardsGeometry(cards);
    assert.equal(triangles(cards), mesh.index.count / 3, name);
    assert.equal(again.index.count, mesh.index.count, name);
    mesh.computeBoundingBox(); again.computeBoundingBox();
    assert.ok(mesh.boundingBox.min.distanceTo(again.boundingBox.min) < 1e-5 && mesh.boundingBox.max.distanceTo(again.boundingBox.max) < 1e-5, name);
  }
});

test('further out a plant is a few broader cards with the same outline', () => {
  for (const [prefix, shape] of [['bilberry', 'sprigs'], ['heather', 'sprigs'], ['lichen', 'pad'], ['bracken', 'frond'], ['bramble', 'bramble']]) {
    for (const cards of byName(prefix)) {
      const [near, mid, far] = [0, 1, 2].map(level => C.levelOfDetail(cards, shape, level));
      assert.ok(triangles(mid) < triangles(near) * .68, `${prefix} mid ${triangles(mid)} of ${triangles(near)}`);
      assert.ok(triangles(far) < triangles(near) * .3, `${prefix} far ${triangles(far)} of ${triangles(near)}`);
      const size = list => { const g = C.cardsGeometry(list); g.computeBoundingBox(); return g.boundingBox.getSize(new THREE.Vector3()); };
      const a = size(near), b = size(far);
      assert.ok(b.x > a.x * .7 && b.x < a.x * 1.45 && b.y > a.y * .6 && b.y < a.y * 1.4, `${prefix} far ${b.x.toFixed(2)} x ${b.y.toFixed(2)} against ${a.x.toFixed(2)} x ${a.y.toFixed(2)}`);
    }
  }
});

test('grass is painted tufts on a few bent cards, standing within its height', () => {
  for (const [tall, most] of [[true, .62], [false, .36]]) for (const level of [0, 1, 2]) {
    const cards = C.grassTuft(3, level, tall), g = C.cardsGeometry(cards); g.computeBoundingBox();
    assert.ok(cards.length <= 5 && triangles(cards) <= 20, `${triangles(cards)} triangles at level ${level}`);
    assert.ok(g.boundingBox.max.y > (tall ? .22 : .1) && g.boundingBox.max.y < most, `${g.boundingBox.max.y}`);
    assert.ok(g.boundingBox.min.y > -.04);
  }
});

test('the variants of a group share one layout: each vertex of each plant is in it, the rest are folded away', () => {
  const variants = [...byName('bracken'), ...byName('rust')], layout = C.variantLayout(variants);
  assert.equal(layout.index.length, layout.triangles * 3);
  assert.ok(Math.max(...layout.index) < layout.count);
  variants.forEach((cards, v) => {
    const expected = new Set(cards.flatMap(c => Array.from({ length: c.p.length / 3 }, (_, i) => `${c.p[i * 3].toFixed(4)},${c.p[i * 3 + 1].toFixed(4)},${c.p[i * 3 + 2].toFixed(4)}`)));
    let visible = 0;
    const at = i => (v * layout.count + i) * 3 * 4;
    for (let t = 0; t < layout.index.length; t += 3) {
      const corners = [0, 1, 2].map(k => new THREE.Vector3().fromArray(layout.data, at(layout.index[t + k])));
      const area = corners[1].sub(corners[0]).cross(corners[2].sub(corners[0])).length();
      if (area > 1e-9) visible++;
    }
    assert.ok(visible <= triangles(cards) && visible > triangles(cards) * .9, `variant ${v}: ${visible} of ${triangles(cards)}`);
    const got = new Set(Array.from({ length: layout.count }, (_, i) => { const o = at(i); return `${layout.data[o].toFixed(4)},${layout.data[o + 1].toFixed(4)},${layout.data[o + 2].toFixed(4)}`; }));
    for (const p of expected) assert.ok(got.has(p), `variant ${v} lost ${p}`);
  });
});

test('the low layer is cheap small plants: a few cards to an instance, none wide, all of a level in one layout', () => {
  for (const [names, make, most] of [[E.HERBS, C.herb, [28, 8, 6]], [E.WISPS, C.wisp, [28, 6, 4]]]) {
    for (const level of [0, 1, 2]) {
      const list = names.map(kind => make(kind, level)), layout = C.variantLayout(list);
      assert.ok(layout.triangles <= most[level], `${names[0]} level ${level}: ${layout.triangles} triangles`);
      for (const [i, cards] of list.entries()) {
        const g = C.cardsGeometry(cards); g.computeBoundingBox();
        const size = g.boundingBox.getSize(new THREE.Vector3());
        assert.ok(size.y < .5 && size.x < 1.2 && size.z < 1.2, `${names[i]} at ${level}: ${size.toArray().map(v => v.toFixed(2))}`);
        // No card is a patch: each is a shoot, a leaf, a blade or a petal, at most a few hand-breadths wide.
        for (const card of cards) {
          const R = card.rows, width = Math.hypot(card.p[R * 3] - card.p[0], card.p[R * 3 + 1] - card.p[1], card.p[R * 3 + 2] - card.p[2]);
          assert.ok(width < (level < 2 ? .42 : .55), `${names[i]} at ${level}: a card ${width.toFixed(2)} m wide`);
        }
      }
    }
  }
});


test('a sedge is a few painted cards half a metre high, fewer further out', () => {
  for (const level of [0, 1, 2]) {
    const cards = C.sedgeTuft(2, level), g = C.cardsGeometry(cards); g.computeBoundingBox();
    assert.ok(triangles(cards) <= [24, 8, 6][level], `${triangles(cards)} triangles at level ${level}`);
    assert.ok(g.boundingBox.max.y > .28 && g.boundingBox.max.y < .75, `${g.boundingBox.max.y}`);
  }
});
