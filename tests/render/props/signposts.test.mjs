import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import '../../helpers/register-ts-hooks.mjs';

const { GLYPHS, STROKE, CAP_PX, atlasLayout, paintAtlas, setText, distanceText } = await import('../../../game/render/props/signpost-lettering');
const { createSignposts, armLayout, ARM } = await import('../../../game/render/props/signposts');

const post = { id: 'mark-0', replaces: ['mark-0', 'mark-1'], x: 4, z: -2, arms: [
  { place: 'bridge', label: 'ROAD BRIDGE', dx: 1, dz: 0, metres: 340 },
  { place: 'water-tower', label: 'WATER TOWER', dx: 0, dz: 1, metres: 1240 },
] };

test('every glyph has its own cell in the atlas and its paint stays inside it', () => {
  const atlas = atlasLayout(), cells = [...atlas.cells.values()];
  assert.equal(cells.length, Object.keys(GLYPHS).length);
  for (const [i, a] of cells.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= atlas.width && a.y + a.h <= atlas.height);
    for (const b of cells.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  }
  const painted = paintAtlas(atlas), alpha = (x, y) => painted.color[(y * painted.width + x) * 4 + 3];
  for (const [char, c] of atlas.cells) {
    let most = 0;
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) most = Math.max(most, alpha(x, y));
    assert.ok(most > 200, `${char} is painted`);
    for (let x = c.x; x < c.x + c.w; x++) assert.equal(alpha(x, c.y) + alpha(x, c.y + c.h - 1), 0, `${char} has a clear margin`);
  }
  // Flat where there is no cut, sloped in the groove.
  assert.deepEqual([...painted.normal.slice(0, 3)], [128, 128, 255]);
  assert.ok(painted.normal.some((v, i) => i % 4 === 0 && Math.abs(v - 128) > 60));
});

test('the groove is about a sixth of a capital across, at some 975 texels a metre on the board', () => {
  assert.ok(STROKE * 2 / 6 > .12 && STROKE * 2 / 6 < .22);
  assert.ok(CAP_PX / .082 > 900 && CAP_PX / .082 < 1000);
});

test('words are set left to right and distances read in metres, then kilometres', () => {
  const { glyphs, width } = setText('NO 1');
  assert.deepEqual(glyphs.map(g => g.char), ['N', 'O', '1']);
  assert.ok(glyphs.every((g, i) => !i || g.x > glyphs[i - 1].x) && width > glyphs[2].x);
  assert.equal(distanceText(340), '340 m');
  assert.equal(distanceText(1240), '1.2 km');
});

test('a board is long enough for its words, within its limits', () => {
  for (const [label, metres] of [['WELL', 10], ['ROAD BRIDGE', 1240], ['LOGGING CAMP', 990]]) {
    const l = armLayout(label, metres);
    assert.ok(l.length >= ARM.shortest && l.length <= ARM.longest);
    assert.ok(l.squeeze > .75 && l.squeeze <= 1, `${label} ${l.squeeze}`);
    const nameEnd = l.nameAt + l.name.width * .082 / 6 * l.squeeze;
    assert.ok(nameEnd < l.distanceAt && l.distanceAt + l.distance.width * .062 / 6 <= l.length - ARM.tip + 1e-9);
  }
});

test('posts build as a few merged meshes with a solid post each, standing on the ground', () => {
  const scene = new THREE.Scene(), signs = createSignposts({ scene, heightAt: x => 3 + x * .01, posts: [post] });
  assert.equal(signs.root.children.length, 3);
  assert.deepEqual([...signs.replaced], ['mark-0', 'mark-1']);
  const [c] = signs.colliders;
  assert.deepEqual([c.kind, c.ax, c.az, c.tag], ['capsule', 4, -2, 'waymark']);
  const ground = c.minY + .05, box = new THREE.Box3().setFromObject(signs.root.children[0]);
  assert.ok(Math.abs(ground - (3 + (4 - .055) * .01)) < .02);
  assert.ok(box.min.y < ground && box.max.y - ground > 2.5 && box.max.y - ground < 2.7);
  // Each arm reaches out its own way.
  assert.ok(box.max.x > 4 + ARM.shortest && box.max.z > -2 + ARM.shortest);
  // Closed, outward-facing boards and post: their volume comes out positive (the post's buried end alone is open).
  const p = signs.root.children[0].geometry.getAttribute('position'), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), o = new THREE.Vector3(4, ground - .2, -2);
  let volume = 0;
  for (let i = 0; i < p.count; i += 3) volume += a.fromBufferAttribute(p, i).sub(o).dot(b.fromBufferAttribute(p, i + 1).sub(o).cross(d.fromBufferAttribute(p, i + 2).sub(o))) / 6;
  assert.ok(volume > .03 && volume < .07, `${volume}`);
  signs.dispose();
  assert.equal(scene.children.length, 0);
});

test('the lettering faces out on both sides of a board and reads left to right from either', () => {
  const scene = new THREE.Scene(), signs = createSignposts({ scene, heightAt: () => 0, posts: [{ ...post, arms: [post.arms[0]] }] });
  const geometry = signs.root.children[2].geometry, at = name => geometry.getAttribute(name);
  const position = at('position'), normal = at('normal'), uv = at('uv');
  const sides = new Set();
  // Two triangles (six vertices) to a letter; the arm points east, so the front faces +z.
  for (let i = 0; i < position.count; i += 6) {
    const side = Math.sign(normal.getZ(i)); sides.add(side);
    assert.ok(Math.abs(position.getZ(i) - (-2 + side * (ARM.thickness / 2 + .0006))) < 1e-6);
    let left = i, right = i, top = i, bottom = i;
    for (let k = i; k < i + 6; k++) {
      if (position.getX(k) * side < position.getX(left) * side) left = k;
      if (position.getX(k) * side > position.getX(right) * side) right = k;
      if (position.getY(k) > position.getY(top)) top = k;
      if (position.getY(k) < position.getY(bottom)) bottom = k;
    }
    // Seen from in front, the reader's right is +x; from behind, -x. Rows run down a glyph (no flip), so its top is the smaller v.
    assert.ok(uv.getX(right) > uv.getX(left), 'mirrored');
    assert.ok(uv.getY(top) < uv.getY(bottom), 'upside down');
  }
  assert.deepEqual([...sides].sort(), [-1, 1]);
  signs.dispose();
});

test('an island with no posts adds nothing', () => {
  const scene = new THREE.Scene(), signs = createSignposts({ scene, heightAt: () => 0, posts: [] });
  assert.equal(scene.children.length, 0);
  assert.deepEqual(signs.colliders, []);
  signs.dispose();
});
