import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { buildConifer } = await import('../../../game/render/world/conifer.ts');
const { buildBroadleaf } = await import('../../../game/render/world/broadleaf.ts');
const { TRUNK_RINGS, TRUNK_SEGMENTS, Parts, tube, onTube, stemLine, card, v3 } = await import('../../../game/render/world/tree-parts.ts');

test('near and distant trunks agree on every ring, and their growing tips stay inside culling bounds', () => {
  const width = TRUNK_SEGMENTS + 1;
  for (const species of ['pine', 'spruce', 'birch', 'oak']) {
    const conifer = species === 'pine' || species === 'spruce';
    const radii = [];
    for (let seed = 1; seed <= 4; seed++) {
      const t = (conifer ? buildConifer : buildBroadleaf)(species, seed);
      const vertices = width * TRUNK_RINGS.length;
      for (const key of ['position', 'normal', 'uv', 'color', 'rootIndex']) {
        const a = t.trunk.attributes[key], b = t.farTrunk.attributes[key];
        assert.deepEqual(a.array.slice(0, vertices * a.itemSize), b.array.slice(0, vertices * b.itemSize));
      }
      const n = t.trunk.attributes.normal;
      for (let r = 0; r < TRUNK_RINGS.length; r++) {
        const a = r * width, b = a + TRUNK_SEGMENTS;
        assert.deepEqual([n.getX(a), n.getY(a), n.getZ(a)], [n.getX(b), n.getY(b), n.getZ(b)]);
      }
      const p = t.trunk.attributes.position;
      const shoulder = TRUNK_RINGS.indexOf(1.5) * width;
      for (let i = shoulder; i < shoulder + TRUNK_SEGMENTS; i++) {
        assert.ok(Math.hypot(p.getX(i), p.getZ(i)) <= t.boleRadius + .08, 'the collision margin contains the stem');
      }
      radii.push(t.boleRadius);
      for (const g of [t.trunk, t.farTrunk, t.crown, t.farCrown]) {
        const a = g.attributes.position.array;
        let r2 = 0;
        for (let i = 0; i < a.length; i += 3) r2 = Math.max(r2, a[i] ** 2 + a[i + 2] ** 2);
        assert.ok(Math.sqrt(r2) < (species === 'oak' ? 19 : 10) - .1, 'room to sway inside the shader bounds');
      }
    }
    if (conifer) assert.ok(Math.min(...radii) < .7 * Math.max(...radii), 'both young and old trees');
  }
});

test('branches start at the actual mesh between samples and carry stable normals through a vertical bend', () => {
  const curve = t => v3(t * t, 3 * t, 0);
  const mid = onTube(curve, 2, .75);
  assert.deepEqual(mid.toArray(), [.625, 2.25, 0]);
  const stem = stemLine(curve);
  assert.ok(Math.abs(stem(4.92).x - 26) < 1e-8, 'centreline interpolates the 4 and 6 m rings, sunk by 8 cm');
  const parts = new Parts();
  tube(parts, curve, () => .08, 6, 8, 0, 0, () => 1);
  const normals = parts.geometry(false).attributes.normal;
  const n = i => v3().fromBufferAttribute(normals, i);
  for (let ring = 1; ring <= 8; ring++) for (let i = 0; i < 6; i++) {
    assert.ok(n(ring * 7 + i).dot(n((ring - 1) * 7 + i)) > .85);
  }
});

test('tight spray edges keep the authored stem on its branch without stretching the image or adding triangles', () => {
  for (const sideways of [false, true]) {
    const parts = new Parts(), outline = { stem: 25, mid: 32, bent: [20, 70, 0, 0, 0, 0] };
    const rect = sideways ? [0, 0, 200, 100, true, outline] : [0, 0, 100, 200, false, outline];
    card(parts, v3(), v3(0, 1, 0), v3(1, 0, 0), 2, rect, 0, 2, () => [1, v3(0, 0, 1)], 200);
    assert.equal(parts.idx.length, 12);
    assert.ok(parts.p[0] < 0 && parts.p[3] > 0, 'the stem is inside the base edge');
    assert.ok(parts.p[3] - parts.p[0] < .11, 'the clear corners are gone');
    for (let i=0; i<6; i++) {
      const u = parts.uv[2*i], v = parts.uv[2*i+1];
      const across = sideways ? (v - .5) * 2 : u * 2;
      assert.ok(Math.abs(parts.p[3*i] - (across - .25)) < 1e-6);
      assert.ok(Math.abs(parts.p[3*i+1] - (sideways ? u : v) * 2) < 1e-6);
    }
  }
});
