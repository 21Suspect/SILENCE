import './../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { gradeFor, fogDensityFor, indoorEye, INDOOR_EYE, NOON, NIGHT } = await import('../../../game/render/post/grade.ts');
const { eyeExposure } = await import('../../../game/render/post/final-image.ts');

test('the eye does not adapt: exposure is the hour\'s anchor whatever is in view, lifted a fixed amount indoors', () => {
  const day = gradeFor(.6), night = gradeFor(-.3);
  assert.equal(day.response, 0); assert.equal(day.bright, 0);
  // A dark room, a bright beach, a lantern filling the view: the same exposure.
  for (const metered of [day.anchor * 64, day.anchor, day.anchor / 4]) assert.equal(eyeExposure(metered, day), day.anchor);
  assert.deepEqual(indoorEye(gradeFor(.6), 0), day, 'outdoors: untouched');
  const inDay = indoorEye(gradeFor(.6), 1, 1), inNight = indoorEye(gradeFor(-.3), 1, 0);
  assert.ok(Math.abs(Math.log2(inDay.anchor / day.anchor) - INDOOR_EYE.cabin.day) < 1e-9, 'by day a room is lifted by the day stops');
  assert.ok(Math.abs(Math.log2(inNight.anchor / night.anchor) - INDOOR_EYE.cabin.night) < 1e-9, 'by night, lit by its lamp, less');
  assert.ok(eyeExposure(inDay.anchor / 16, inDay) === inDay.anchor, 'and a lamp switching on in it changes nothing');
  // Each building by its own light: the bright chapel is lifted far less than the dark cabin.
  const chapel = indoorEye(gradeFor(.6), 1, 1, 'chapel');
  assert.ok(chapel.anchor < inDay.anchor && Math.abs(Math.log2(chapel.anchor / day.anchor) - INDOOR_EYE.chapel.day) < 1e-9);
  assert.ok(Math.abs(Math.log2(indoorEye(gradeFor(.6), 1, 1, 'pumphouse').anchor / day.anchor) - INDOOR_EYE.default.day) < 1e-9, 'others take the default');
  const half = indoorEye(gradeFor(.6), .5, 1);
  assert.ok(half.anchor > day.anchor && half.anchor < inDay.anchor, 'eased through the doorway');
});

test('the night grade comes in only after sunset, and the eye may open further as it gets darker', () => {
  assert.equal(gradeFor(.8).scotopic, 0);
  assert.equal(gradeFor(-.3).scotopic, 1);
  let last = 0;
  for (let e = .9; e >= -.3; e -= .02) {
    const g = gradeFor(e);
    assert.ok(g.maxExposure >= last - 1e-9, `exposure cap falls at ${e.toFixed(2)}`);
    last = g.maxExposure;
    assert.ok(g.minExposure > 0 && g.minExposure < g.maxExposure);
    assert.ok(g.shadows.isColor && g.highlights.isColor);
  }
  assert.ok(Math.abs(gradeFor(.9).maxExposure - NOON.maxExposure) < 1e-9);
  assert.ok(Math.abs(gradeFor(-.5).maxExposure - NIGHT.maxExposure) < 1e-9);
});

test('no film grain by default, and a dusk grade warmer than noon and night', () => {
  for (const e of [.9, .05, -.4]) assert.equal(gradeFor(e).grain, 0);
  assert.ok(gradeFor(.05).temperature > gradeFor(.9).temperature);
  assert.ok(gradeFor(.05).temperature > gradeFor(-.4).temperature);
});

test('the mist is a sixth as thick under a high sun as at dusk and night', () => {
  assert.equal(fogDensityFor(-.2), 1);
  assert.equal(fogDensityFor(.05), 1);
  assert.ok(Math.abs(fogDensityFor(.9) - .16) < 1e-9);
});

test('the eye rests at the hour\'s anchor: a lamp overhead or the sky above barely moves it', async () => {
  const { eyeExposure } = await import('../../../game/render/post/final-image.ts');
  const stops = (a, b) => Math.abs(Math.log2(a / b));
  const night = gradeFor(-.5), noon = gradeFor(.9);
  // Measured meter readings (work/gfx/light-probe.js, 2026-11-13): a moonlit wood wants far more than the cap; under a lamp it
  // wanted exposure 24, nearly two stops below the cap; at noon the floor wanted 7.1 and the sky 5.2.
  assert.equal(eyeExposure(790, night), night.maxExposure, 'a moonlit wood rests at the cap');
  assert.ok(stops(eyeExposure(24, night), night.maxExposure) <= 1.25 + 1e-9, 'whatever fills the view, the eye closes by at most a stop and a quarter');
  assert.equal(eyeExposure(237, night), night.maxExposure, 'a lamp overhead (the meter reading after the lamps were dimmed) leaves it at rest');
  assert.ok(stops(eyeExposure(7.06, noon), eyeExposure(5.23, noon)) < .2, 'looking from the floor to the sky swings well under a fifth of a stop');
  // No adaptation any more (grade.ts indoorEye): an open beach and a lamp in a dark room leave it exactly at the anchor.
  assert.equal(eyeExposure(noon.anchor / 4, noon), noon.anchor, 'a beach two stops brighter than the wood: no change');
  assert.equal(eyeExposure(noon.anchor / 4, noon, noon.anchor * 2), noon.anchor, 'a bright lamp in a dark room: no change');
  for (const e of [.9, .2, .05, -.05, -.5]) {
    const g = gradeFor(e);
    assert.ok(g.anchor >= g.minExposure && g.anchor <= g.maxExposure && g.response === 0 && g.bright === 0, `grade at ${e}`);
  }
});
