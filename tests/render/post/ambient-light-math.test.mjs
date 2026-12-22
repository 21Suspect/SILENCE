import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { relight, sectors, bitCount, BRIGHTEST_ALBEDO, LAMPLIT_SHARE } = await import('../../../game/render/post/ambient-light-math.ts');
const lit = (albedo, light) => light.map((l, i) => l * albedo[i] / Math.PI);
const near = (a, b, e = 1e-9) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, `${a} against ${b}`));

test('a matt surface comes out exactly as if it had been lit with the right light, whatever its colour', () => {
  const was = [.33, .48, .75], now = [.12, .15, .1], sun = [2, 1.8, 1.5];
  for (const albedo of [[.02, .03, .01], [.3, .2, .1], [.5, .5, .5]]) for (const key of [[0, 0, 0], sun]) {
    const color = lit(albedo, was.map((w, i) => w + key[i]));
    near(relight(color, was, now, key), lit(albedo, now.map((n, i) => n + key[i])));
  }
});

test('the sun weighs in, so shade cannot darken sunlit ground much', () => {
  const was = [.3, .3, .3], albedo = [.2, .2, .2], sun = [3, 3, 3], dark = [.03, .03, .03];
  const shaded = relight(lit(albedo, was), was, dark, [0, 0, 0])[0] / lit(albedo, was)[0];
  const sunny = relight(lit(albedo, was.map((w, i) => w + sun[i])), was, dark, sun)[0] / lit(albedo, was.map((w, i) => w + sun[i]))[0];
  assert.ok(Math.abs(shaded - .1) < 1e-9 && sunny > .9, `${shaded} ${sunny}`);
});

test('what a torch adds above the brightest matt surface is left as it was', () => {
  const was = [.01, .01, .01], most = .01 * BRIGHTEST_ALBEDO / Math.PI, torch = [5, 5, 5];
  const out = relight(torch, was, [0, 0, 0], [0, 0, 0]);
  near(out, torch.map(t => t - most * LAMPLIT_SHARE), 1e-6);
});

test('more sky light by night lifts the dark, hardly a lamplit wall, and never turns the brighter of two spots into the darker', () => {
  const was = [.01, .01, .01], now = [.029, .029, .029], most = .01 * BRIGHTEST_ALBEDO / Math.PI, out = l => relight([l, l, l], was, now, [0, 0, 0])[0];
  assert.ok(Math.abs(out(most * .3) / (most * .3) - 2.9) < 1e-9, 'bare ground in the dark: all of it');
  assert.ok(out(most * 8) / (most * 8) < 1.08, `a lamplit wall: ${out(most * 8) / (most * 8)}`);
  for (let k = .05, last = 0; k < 8; k += .05) { const v = out(most * k); assert.ok(v > last, `${k}`); last = v; }
});

test('sectors: whole half circle, none, and any part, counted right', () => {
  assert.equal(bitCount(sectors(0, 1)), 32);
  assert.equal(sectors(.5, .5), 0);
  assert.equal(sectors(.7, .2), 0);
  assert.equal(bitCount(sectors(.25, .75)), 16);
  assert.equal((sectors(0, .5) & sectors(.5, 1)) >>> 0, 0);
  assert.equal((sectors(0, .5) | sectors(.5, 1)) >>> 0, 0xffffffff);
  assert.equal(bitCount(sectors(-3, 9)), 32);
});
