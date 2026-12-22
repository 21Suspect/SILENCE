import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const { buildYoungTrees, youngModelOf, youngScale, YOUNG_PLANS } = await import('../../../game/render/world/young-trees.ts');
const { buildSnags, snagModelOf } = await import('../../../game/render/world/snags.ts');
const triangles = g => g.index.count / 3;
const models = buildYoungTrees();

test('every young variant stays within budget, stands on its foot and keeps its wood apart from its leaves', () => {
  assert.equal(models.length, YOUNG_PLANS.length);
  for (const [v, m] of models.entries()) {
    const name = `${m.form} ${m.height} m (variant ${v})`;
    assert.ok(triangles(m.near) < 1500, `${name}: near ${triangles(m.near)}`);
    assert.ok(triangles(m.far) <= 200, `${name}: far ${triangles(m.far)}`);
    for (const g of [m.near, m.far]) {
      g.computeBoundingBox();
      // The skirt of a young spruce rests on the floor: no spray reaches more than a hand under it.
      assert.ok(g.boundingBox.min.y > -.16 && g.boundingBox.min.y <= 0, `${name}: foot at ${g.boundingBox.min.y}`);
      assert.ok(g.boundingBox.max.y > m.height * .78 && g.boundingBox.max.y < m.height * (g === m.near ? 1.02 : 1.2), `${name}: top at ${g.boundingBox.max.y} of ${m.height}`);
      assert.ok(m.height > YOUNG_PLANS[v].height * .85 && m.height < YOUNG_PLANS[v].height * 1.35, `${name}: grew ${m.height}`);
      const position = g.getAttribute('position'), flat = g.getAttribute('flatWood');
      assert.equal(flat.count, position.count);
      assert.ok(flat.array.includes(0) && flat.array.includes(1), name);
      for (const value of position.array) assert.ok(Number.isFinite(value), name);
    }
  }
});

test('a kind takes its own species, in the size nearest the tree', () => {
  const forms = [['pine'], ['pine'], ['spruce'], ['spruce'], ['whip', 'birch'], ['whip', 'birch'], ['oak'], ['hazel']];
  for (let kind = 0; kind < 8; kind++) for (let tall = .6; tall <= 8; tall += .7) for (let seed = 0; seed < 8; seed++) {
    const m = models[youngModelOf(kind, tall, seed)];
    assert.ok(forms[kind].includes(m.form), `kind ${kind} gave ${m.form}`);
    const size = youngScale(m, tall, .5);
    assert.ok(Math.abs(size.height * m.height - tall) < 1e-9);
    assert.ok(size.height > .25 && size.height < 2.4, `${m.form} ${m.height} m stretched ${size.height} for ${tall} m`);
  }
});

test('snags are broken dead stems with root arms, one model for each size', () => {
  const snags = buildSnags();
  assert.equal(snagModelOf(12), 0); assert.equal(snagModelOf(8), 1); assert.equal(snagModelOf(3), 2);
  for (const s of snags) {
    assert.ok(triangles(s.geometry) < 3000 && triangles(s.far) < triangles(s.geometry), `${s.height} m: ${triangles(s.geometry)}`);
    assert.ok(s.rootArms.length >= 3 && s.rootArms.length <= 6);
    s.geometry.computeBoundingBox();
    assert.ok(s.geometry.boundingBox.max.y > s.height * .85 && s.geometry.boundingBox.max.y < s.height * 1.15, `${s.height} m top ${s.geometry.boundingBox.max.y}`);
    for (const value of s.geometry.getAttribute('position').array) assert.ok(Number.isFinite(value));
  }
});
