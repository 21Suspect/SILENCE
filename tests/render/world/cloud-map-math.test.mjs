import test from 'node:test';
import assert from 'node:assert/strict';
import '../../helpers/register-ts-hooks.mjs';

const M = await import('../../../game/render/world/cloud-map-math');
const { CLOUDS, MAP, SHADOW, hemiOctEncode, hemiOctDecode, shellDistance, driftedRay, unitsDue, crossfade, hasJumped, cloudWeather, coverThreshold, cloudLobes, scattered, shadowStrength, penumbraRadius, shadowFrame, dot3 } = M;

const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const angle = (a, b) => Math.acos(Math.min(1, dot3(a, b)));
const at = (azimuth, elevation) => [Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)];

test('the sky map holds the whole upper half: a ray goes to a texel and back', () => {
  for (let i = 0; i < 24; i++) for (let j = 0; j <= 9; j++) {
    const ray = at(i / 24 * Math.PI * 2, j / 9 * Math.PI / 2), [u, v] = hemiOctEncode(...ray);
    assert.ok(u >= -1e-9 && u <= 1 + 1e-9 && v >= -1e-9 && v <= 1 + 1e-9);
    assert.ok(angle(ray, hemiOctDecode(u, v)) < 1e-4, `${i} ${j}`);
  }
  assert.deepEqual(hemiOctEncode(0, 1, 0), [.5, .5]);
  // The horizon runs round the square's border.
  for (let i = 0; i < 16; i++) { const [u, v] = hemiOctEncode(...at(i / 16 * Math.PI * 2, 0)); assert.ok(Math.min(u, v, 1 - u, 1 - v) < 1e-9); }
});

test('a layer round the planet is met straight up at its height and at the horizon some tens of kilometres off', () => {
  assert.ok(Math.abs(shellDistance(1, 2, 1000) - 998) < 1e-6);
  const level = shellDistance(0, 2, 1000);
  assert.ok(Math.abs(level - Math.sqrt((CLOUDS.planet + 1000) ** 2 - (CLOUDS.planet + 2) ** 2)) < 1e-3 && level > 20_000 && level < 50_000, String(level));
  let last = Infinity;
  for (let mu = 0; mu <= 1; mu += .05) { const d = shellDistance(mu, 2, 1000); assert.ok(d <= last && d > 0); last = d; }
});

test('a map is read where its cloud was: after the player walks and after the wind blows', () => {
  const eye = 20;
  for (const elevation of [.25, .6, 1.3]) for (let i = 0; i < 6; i++) {
    const ray = at(i, elevation), d = shellDistance(ray[1], eye, CLOUDS.mean), cloud = [ray[0] * d, eye + ray[1] * d, ray[2] * d];
    assert.ok(angle(ray, driftedRay(ray, [0, 0, 0], 0, eye)) < 1e-4);
    // The player walks: the cloud stands still and is seen another way; the drift brings that way back to the map's.
    const moved = [40, 0, -25], seen = unit([cloud[0] - moved[0], cloud[1] - eye, cloud[2] - moved[2]]);
    assert.ok(angle(ray, driftedRay(seen, moved, 0, eye)) < .002, `walk ${elevation} ${i}`);
    // The wind carries it on for four seconds.
    const later = unit([cloud[0] + CLOUDS.wind[0] * 4, cloud[1] - eye, cloud[2] + CLOUDS.wind[1] * 4]);
    assert.ok(angle(ray, driftedRay(later, [0, 0, 0], 4, eye)) < .002, `wind ${elevation} ${i}`);
  }
});

test('a map is drawn over the same seconds at any frame rate, never more than two tiles a frame', () => {
  const total = 161;
  for (const [fps, seconds] of [[144, MAP.seconds], [60, MAP.seconds], [30, total / MAP.perFrame / 30]]) {
    let done = 0, frames = 0;
    while (done < total) { const n = unitsDue(frames / fps, done, total, MAP.perFrame); assert.ok(n >= 0 && n <= MAP.perFrame); done += n; frames++; assert.ok(frames < 2000); }
    assert.equal(done, total);
    assert.ok(Math.abs(frames / fps - seconds) < .1, `${fps}: ${frames / fps}`);
  }
});

test('the blend between maps follows the next one and never goes back; a hurried map fades in by its own clock', () => {
  let shown = 0;
  for (const progress of [.1, .3, .25, .6, .2, 1]) { const next = crossfade(shown, progress, false, 1 / 60); assert.ok(next >= shown && next <= 1); shown = next; }
  assert.equal(shown, 1);
  let fade = 0, time = 0;
  while (fade < 1) { fade = crossfade(fade, 0, true, 1 / 60); time += 1 / 60; }
  assert.ok(Math.abs(time - MAP.quickFade) < .05);
});

test('sleeping, a set clock and a teleport count as jumps; play does not', () => {
  assert.equal(hasJumped(.25 * Math.PI / 180 * MAP.seconds, 20, MAP.seconds), false);
  assert.equal(hasJumped(2 * Math.PI / 180, 0, 1), true);
  assert.equal(hasJumped(0, 200, 1), true);
  assert.equal(hasJumped(0, 0, -5), true);
  assert.equal(hasJumped(0, 0, 3600), true);
});

test('the weather runs smoothly round the clock', () => {
  let last = cloudWeather(0);
  for (let h = .05; h <= 24.001; h += .05) {
    const now = cloudWeather(h);
    assert.ok(Math.abs(now.cover - last.cover) < .03 && Math.abs(now.base - last.base) < 40 && Math.abs(now.thick - last.thick) < 60 && Math.abs(now.flat - last.flat) < .1, `at ${h}`);
    for (const value of Object.values(now)) assert.ok(Number.isFinite(value) && value >= 0);
    last = now;
  }
  assert.deepEqual(cloudWeather(24), cloudWeather(0));
  assert.deepEqual(cloudWeather(-1), cloudWeather(23));
  // Stratus in the morning, heaps at midday, a thin night.
  assert.ok(cloudWeather(6.6).flat > .9 && cloudWeather(12).flat < .1 && cloudWeather(1).cover < .2);
  assert.ok(cloudWeather(12).cover > .25 && cloudWeather(12).cover < .35);
});

test('more cover asks for a lower level of the weather field', () => {
  let last = Infinity;
  for (let c = 0; c <= 1.0001; c += .02) { const t = coverThreshold(c); assert.ok(t <= last + 1e-12, `at ${c}`); last = t; }
  assert.equal(coverThreshold(-1), coverThreshold(0));
  assert.equal(coverThreshold(2), coverThreshold(1));
});

test('cloud scatters mostly on, and the deeper the point the less of the key it gets', () => {
  // Over the whole sphere the lobes give back what they got.
  let sum = 0; const n = 4000;
  for (let i = 0; i < n; i++) sum += cloudLobes(-1 + (i + .5) * 2 / n);
  assert.ok(Math.abs(sum / n - 1) < .01, String(sum / n));
  assert.ok(cloudLobes(1) > cloudLobes(0) * 4 && cloudLobes(-1) > cloudLobes(0));
  for (const moon of [false, true]) {
    let last = Infinity;
    for (let depth = 0; depth < 8; depth += .5) { const v = scattered(.3, depth, moon); assert.ok(v > 0 && v < last); last = v; }
  }
  // A moonlit cloud's shadow side is darker against its lit edge than a sunlit one's.
  assert.ok(scattered(0, 3, true) / scattered(0, 0, true) < scattered(0, 3) / scattered(0, 0));
});

test('cloud shadows show in full from 5 degrees and are gone by 2', () => {
  const sine = degrees => Math.sin(degrees * Math.PI / 180);
  assert.equal(shadowStrength(sine(1.9)), 0);
  assert.ok(shadowStrength(sine(3.5)) > 0 && shadowStrength(sine(3.5)) < 1);
  assert.equal(shadowStrength(sine(5.1)), 1);
  // The sun is half a degree wide: from a base 900 m up, the rim of a shadow is some ten to twenty metres across.
  for (const degrees of [30, 45, 70]) { const width = 2 * penumbraRadius(900, sine(degrees)); assert.ok(width > 8 && width < 20, `${degrees}: ${width}`); }
  assert.ok(penumbraRadius(900, sine(10)) > penumbraRadius(900, sine(45)));
});

test('the shadow map lies across the key light and covers the island from its lowest to its highest ground', () => {
  for (const key of [[0, 1, 0], unit([1, 1, 0]), unit([-.6, .1, .8]), unit([.2, .02, -.98])]) {
    const { right, up, centre, half } = shadowFrame(key);
    for (const [a, b] of [[right, up], [right, key], [up, key]]) assert.ok(Math.abs(dot3(a, b)) < 1e-9);
    for (const axis of [right, up]) assert.ok(Math.abs(Math.hypot(...axis) - 1) < 1e-9);
    for (const x of [-SHADOW.extent, SHADOW.extent]) for (const y of [SHADOW.low, SHADOW.high]) for (const z of [-SHADOW.extent, SHADOW.extent]) {
      const p = [x, y, z];
      assert.ok(Math.abs(dot3(p, right) - centre[0]) <= half[0] + 1e-6 && Math.abs(dot3(p, up) - centre[1]) <= half[1] + 1e-6);
      // Every point on one ray of the key reads one texel.
      const further = [x + key[0] * 500, y + key[1] * 500, z + key[2] * 500];
      assert.ok(Math.abs(dot3(further, right) - dot3(p, right)) < 1e-6 && Math.abs(dot3(further, up) - dot3(p, up)) < 1e-6);
    }
  }
});
