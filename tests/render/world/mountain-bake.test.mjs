import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { search: '?seed=7741' };
const { islandBake } = await import('../../../game/render/world/mountain-bake.ts');
const { mountainLayers, MOUNTAIN_LAYERS } = await import('../../../game/render/world/mountain-surface.ts');
const { gridHeights, packHorizonSurface } = await import('../../../game/render/world/terrain-horizon.ts');
const { landform } = await import('../../../game/sim/world/world-landform.ts');

test('near mountain lighting shares the horizon normal and sky without overwriting the road mask', () => {
  const normals = [], road = [], a = [], b = [];
  for (let i = 0; i <= 256; i++) {
    const r = Math.sqrt(i / 256);
    normals.push(r * Math.cos(i), Math.sqrt(1 - r * r), r * Math.sin(i));
    road.push(i % 256, 0, 0, 0);
    for (let j = 0; j < 4; j++) { a.push(i % 256); b.push(Math.floor(i / 2)); }
  }
  const bytes = Uint8Array.from(road);
  packHorizonSurface(bytes, normals, a, b);
  for (let k = 0, i = 0; k < road.length; k += 4, i += 3) {
    assert.equal(bytes[k], road[k]);
    const x = bytes[k + 1] / 127.5 - 1, z = bytes[k + 2] / 127.5 - 1, r2 = x * x + z * z;
    const dot = (2 * x * normals[i] + (1 - r2) * normals[i + 1] + 2 * z * normals[i + 2]) / (1 + r2);
    assert.ok(dot > .9999, `normal ${i / 3} changed by more than a degree`);
    const sky = Math.max(.2, 1 - 1.7 * (a[k] + b[k]) / 510);
    assert.ok(Math.abs(bytes[k + 3] / 255 - sky) <= .5 / 255 + 1e-8);
  }
});

test('distant conifers root on the actual triangle and sparse crowns grow near a stand', () => {
  // Flight sightline over the eastern headland. This retains the real grid origin, spacing and tree jitter.
  const n = 385, step = 4, start = -768;
  const h = Float32Array.from({ length: n * n }, (_, k) => {
    const x = (k % n) * step + start, z = Math.floor(k / n) * step + start;
    return x >= 375 && z >= 240 && z < 450 ? landform(x, z) : 0;
  });
  const { masks, trees, treeHorizons } = islandBake(h, n, step, start);
  const cover = gridHeights(Float32Array.from(h, (_, i) => masks[i * 4 + 3] / 255), n, step, start, start);
  assert.ok(trees.length > 40);
  assert.equal(treeHorizons.length, trees.length * 2);
  for (let i = 0; i < trees.length; i += 4) {
    const x = trees[i], y = trees[i + 1], z = trees[i + 2];
    const fx = (x - start) / step, fz = (z - start) / step, k = Math.floor(fz) * n + Math.floor(fx);
    const u = fx % 1, v = fz % 1;
    const expected = u + v <= 1 ? h[k] + (h[k+1] - h[k]) * u + (h[k+n] - h[k]) * v
      : h[k+n+1] + (h[k+n] - h[k+n+1]) * (1-u) + (h[k+1] - h[k+n+1]) * (1-v);
    assert.ok(Math.abs(y - expected) < .001, `misplaced trunk at ${x},${z}`);
    const nearby = (cover(x-7, z) + cover(x+7, z) + cover(x, z-7) + cover(x, z+7)) / 4;
    assert.ok(Math.max(cover(x,z), nearby) >= .247, `isolated sapling at ${x},${z}`);
  }
});

test('the summer surface loads the three scans used by both levels of detail', async () => {
  const { color, surface, ready } = mountainLayers();
  await ready;
  assert.deepEqual(MOUNTAIN_LAYERS, ['alpine', 'crag', 'blocks']);
  assert.equal(color.image.depth, 3);
  assert.equal(surface.image.depth, 3);
  color.dispose();
  surface.dispose();
});
