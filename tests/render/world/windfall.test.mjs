import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { breakGeometry, pitGeometry, rootPlateGeometry, stubGeometry, taperedTrunk, tornStumpGeometry, windfallOf } = await import('../../../game/render/world/windfall.ts');

/** How many of a group's faces point the way `want` says they should (positive), out of all of them. */
function facing(geometry, group, want) {
  const p = geometry.getAttribute('position'), index = geometry.getIndex(), range = geometry.groups[group];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  let right = 0, all = 0;
  for (let i = range.start; i < range.start + range.count; i += 3) {
    a.fromBufferAttribute(p, index.getX(i)); b.fromBufferAttribute(p, index.getX(i + 1)); c.fromBufferAttribute(p, index.getX(i + 2));
    n.copy(b).sub(a).cross(e.copy(c).sub(a));
    if (n.lengthSq() < 1e-14) continue;
    all++; if (want(a.add(b).add(c).divideScalar(3), n) > 0) right++;
  }
  return right / all;
}

test('most fallen trunks are wind-thrown or snapped, a few sawn, and each the same every time', () => {
  const count = { cut: 0, broken: 0, uprooted: 0 };
  for (let i = 0; i < 2000; i++) {
    const x = i * 7.3 - 500, z = i * -3.1 + 200;
    assert.equal(windfallOf(x, z), windfallOf(x, z));
    count[windfallOf(x, z)]++;
  }
  assert.ok(count.cut > 200 && count.cut < 600, `${count.cut} sawn of 2000`);
  assert.ok(count.broken > 500 && count.uprooted > 500);
});

test('windfall pieces are whole: finite, with the attributes the batcher merges, and lit from the right side', () => {
  const plate = rootPlateGeometry(), pit = pitGeometry(), stump = tornStumpGeometry();
  for (const g of [plate, pit, stump, stubGeometry(), breakGeometry()]) {
    const p = g.getAttribute('position');
    for (const name of ['normal', 'uv', 'color']) assert.equal(g.getAttribute(name).count, p.count, name);
    assert.ok(p.array.every(Number.isFinite));
    assert.ok(g.getIndex().count / 3 < 5000);
  }
  // The plate's two faces of earth look away from each other, the pit's ground looks up, the bark out and torn wood in.
  assert.ok(facing(plate, 0, (at, n) => n.x * at.x) > .98);
  assert.ok(facing(pit, 0, (at, n) => n.y) > .98);
  assert.ok(facing(stump, 0, (at, n) => n.x * at.x + n.z * at.z) > .98);
  assert.equal(plate.groups.length, 3);
  assert.equal(pit.groups.length, 2);
});

test('a torn stump ends in points between a hand and a forearm and more above the break', () => {
  const g = tornStumpGeometry(), p = g.getAttribute('position');
  let top = 0;
  for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  // It is drawn about 1.5 to 1.9 m per unit of height over a break at .5.
  assert.ok(top > .7 && top < .9, `${top}`);
});

test('a fallen trunk thins from butt to top', () => {
  const tube = new THREE.CylinderGeometry(1, 1, 3, 12, 6).rotateZ(Math.PI / 2);
  const p = taperedTrunk(tube).getAttribute('position');
  const girth = x => Math.max(...Array.from({ length: p.count }, (_, i) => Math.abs(p.getX(i) - x) < .01 ? Math.hypot(p.getY(i), p.getZ(i)) : 0));
  assert.ok(girth(-1.5) > girth(0) && girth(0) > girth(1.5));
});
