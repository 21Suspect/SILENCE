import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const { SUN_RADIUS, MOON_RADIUS, MOON_TEXTURE_DISC, refractionSquash, celestialPole, discAxes, discPixels, moonTint } = await import('../../../game/render/world/sun-moon-math.ts');
const { solarDirection, SUN_TURN } = await import('../../../game/render/world/sky.ts');

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('the discs are drawn large enough to read: the sun twice the real one, the moon three to four times', () => {
  assert.ok(SUN_RADIUS / .00465 > 1.8 && SUN_RADIUS / .00465 < 2.3);
  assert.ok(MOON_RADIUS / .0045 >= 3 && MOON_RADIUS / .0045 <= 4);
  // Diameters in the game's own lens: a moon of a few pixels was the complaint.
  assert.ok(discPixels(MOON_RADIUS, 69, 720) > 15);
  assert.ok(discPixels(MOON_RADIUS, 69, 2160) > 45);
});

test('refraction flattens a disc only near the horizon, and never turns it inside out', () => {
  close(refractionSquash(0), .81);
  close(refractionSquash(-.1), .81);
  assert.ok(refractionSquash(.026) > .89 && refractionSquash(.026) < .93);
  assert.ok(refractionSquash(.3) > .999);
  for (let e = 0, last = 0; e < .5; e += .01) { assert.ok(refractionSquash(e) >= last); last = refractionSquash(e); }
});

test('a disc\'s right and up are square to the way to it and to each other', () => {
  const pole = celestialPole(SUN_TURN);
  close(Math.hypot(...pole), 1);
  close(pole[1], Math.sin(49 * Math.PI / 180));
  for (const d of [[0, 0, -1], [1, 0, 0], [.3, .5, -.81], [0, 1, 0]]) {
    const l = Math.hypot(...d), direction = d.map(v => v / l), { right, up } = discAxes(direction, pole);
    close(Math.hypot(...right), 1); close(Math.hypot(...up), 1);
    close(dot(right, up), 0); close(dot(right, direction), 0); close(dot(up, direction), 0);
    assert.ok(dot(up, pole) > 0, 'north is towards the pole');
  }
});

test('the moon stands upright where it is highest and leans as it rises and sets, right way round', () => {
  const axes = hours => {
    const d = solarDirection(hours).negate();
    return { d, ...discAxes([d.x, d.y, d.z], celestialPole(SUN_TURN)) };
  };
  const high = axes(0);
  assert.ok(high.d.y > 0 && high.up[1] > .8, 'north up');
  close(high.right[1], 0, 1e-6);
  // East is on the right of a northern observer's moon as the eye sees it: the way a camera looking at it calls right.
  const looking = [high.d.x, 0, high.d.z], right = [-looking[2], 0, looking[0]];
  assert.ok(dot(high.right, right) / Math.hypot(...right) > .9);
  const rising = axes(20), setting = axes(4);
  assert.ok(rising.right[1] * setting.right[1] < 0, 'it leans one way coming up and the other going down');
});

test('the low moon is yellow-orange and dimmer, the high one neutral', () => {
  const high = [.87, .73, .55];
  assert.deepEqual(moonTint(high, high), [1, 1, 1]);
  const [r, g, b] = moonTint([.47, .19, .04], high);
  assert.ok(r > g && g > b);
  assert.ok(r < .75 && b < .2);
  assert.deepEqual(moonTint([1, 1, 1], [.5, .5, .5]), [1.04, 1.04, 1.04]);
});

test('the moon\'s picture is baked for the disc the shader reads, is small, and is credited', () => {
  const generator = readFileSync(new URL('../../../tools/assets/generate-moon.py', import.meta.url), 'utf8');
  assert.equal(Number(/^DISC\s*=\s*([\d.]+)/m.exec(generator)?.[1]), MOON_TEXTURE_DISC);
  assert.ok(statSync(new URL('../../../public/sky/moon.webp', import.meta.url)).size < 80 * 1024);
  const credit = JSON.parse(readFileSync(new URL('../../../public/sky/attribution.json', import.meta.url), 'utf8'));
  assert.match(JSON.stringify(credit), /moon\.webp[\s\S]*NASA/);
});
