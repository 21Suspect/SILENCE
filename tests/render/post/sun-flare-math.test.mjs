import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const m = await import('../../../game/render/post/sun-flare-math.ts');
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('the glare follows what shows of the light gently: no single frame can strobe it, slower with reduced motion', () => {
  close(m.easeShare(0, false), 0);
  close(m.easeShare(m.EASE, false), 1 - Math.exp(-1));
  assert.ok(m.EASE >= .06 && m.EASE <= .09);
  assert.ok(m.easeShare(1 / 60, false) < .25);
  assert.ok(m.easeShare(1 / 60, true) < m.easeShare(1 / 60, false) / 2);
  // Stepping into the open: nearly there within a third of a second at any frame rate.
  for (const fps of [30, 60, 144]) {
    let seen = 0;
    for (let i = 0; i < Math.ceil(fps / 3); i++) seen += (1 - seen) * m.easeShare(1 / fps, false);
    assert.ok(seen > .98, `${fps} fps: ${seen}`);
  }
});

test('the depth is read at points filling the disc evenly', () => {
  const points = m.discSamples();
  assert.ok(points.length >= 16 && points.length <= 24);
  for (const [x, y] of points) assert.ok(Math.hypot(x, y) <= 1);
  for (const axis of [0, 1]) assert.ok(Math.abs(points.reduce((s, p) => s + p[axis], 0) / points.length) < .08);
  assert.ok(points.filter(p => Math.hypot(...p) < Math.SQRT1_2).length === points.length / 2, 'half inside half the area');
});

test('a direction lands on the screen where the camera would draw it, and fades out over 8 degrees past the frame', () => {
  const tanY = Math.tan(69 * Math.PI / 360), tanX = tanY * 16 / 9;
  assert.deepEqual(m.screenOf([0, 0, -1], tanX, tanY), [.5, .5]);
  close(m.screenOf([tanX, 0, -1], tanX, tanY)[0], 1);
  assert.equal(m.screenOf([0, 0, 1], tanX, tanY), null);
  const at = degrees => [0, Math.sin(degrees * Math.PI / 180), -Math.cos(degrees * Math.PI / 180)];
  assert.equal(m.outsideFrame(at(0), tanX, tanY), 0);
  assert.equal(m.outsideFrame(at(34), tanX, tanY), 0);
  close(m.outsideFrame(at(38.5), tanX, tanY), 4 * Math.PI / 180, 1e-6);
  assert.equal(m.frameFade(0), 1);
  close(m.frameFade(m.EDGE_FADE / 2), .5);
  assert.equal(m.frameFade(m.EDGE_FADE), 0);
});

test('a disc going under the horizon takes its glare with it by the share still showing', () => {
  close(m.horizonShare(0, .0095), .5);
  close(m.horizonShare(.0095, .0095), 1);
  close(m.horizonShare(-.0095, .0095), 0);
  assert.equal(m.horizonShare(.5, .0095), 1);
});

test('the lens reflections lie on the line from the light through the middle of the view', () => {
  const light = [.8, .75];
  m.ghostCentres(light).forEach(([x, y], i) => {
    close((x - .5) * (light[1] - .5) - (y - .5) * (light[0] - .5), 0);
    close((x - .5) / (light[0] - .5), m.GHOSTS[i]);
  });
  assert.ok(m.GHOSTS.length >= 2 && m.GHOSTS.length <= 3);
});

test('the glare has a hard limit and cannot hide anything away from the light', () => {
  assert.ok(m.VEIL_LIMIT <= .12);
  assert.equal(m.glareLimit(.3), m.VEIL_LIMIT);
  assert.equal(m.glareLimit(0), m.NEAR_LIMIT);
  // With the sun near the middle of the view, the veil a fifth of a screen away stays under the limit.
  assert.ok(m.veilAt(.2, m.gazeStrength(0)) < m.VEIL_LIMIT);
  assert.ok(m.gazeStrength(0) > m.gazeStrength(.5) && m.gazeStrength(.5) > m.gazeStrength(1.2));
  for (let d = 0, last = Infinity; d < 2; d += .05) { assert.ok(m.veilAt(d, 1) <= last); last = m.veilAt(d, 1); }
  assert.ok(m.MOON_FLARE <= .2);
});

test('the scratches and smears are the same every time, uneven, and leave most of the glass clear', () => {
  const rays = m.rayPattern();
  assert.deepEqual(rays, m.rayPattern());
  const strength = Array.from({ length: rays.length / 4 }, (_, i) => rays[i * 4]);
  const bright = strength.filter(v => v > 128).length / strength.length;
  assert.ok(bright > .005 && bright < .4, `${bright}`);
  // No regular star: turned by a sixth, a quarter or half a turn it does not fall on itself.
  for (const part of [6, 4, 2]) {
    const turn = strength.length / part | 0;
    assert.ok(strength.reduce((s, v, i) => s + Math.abs(v - strength[(i + turn) % strength.length]), 0) / strength.length > 10);
  }
  const glass = m.glassPattern(256);
  assert.deepEqual(glass, m.glassPattern(256));
  for (const channel of [0, 1]) {
    const mean = glass.reduce((s, v, i) => s + (i % 2 === channel ? v : 0), 0) / (glass.length / 2);
    assert.ok(mean > .5 && mean < 80, `${channel}: ${mean}`);
  }
});
