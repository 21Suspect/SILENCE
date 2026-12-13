import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameLimit } from '../../game/core/frame-limit.ts';

test('caps track the requested rate even at non-integer refresh ratios', () => {
  for (const rate of [30, 59.94, 60, 75, 90, 100, 120, 144, 165, 240]) for (const cap of [0, 60, 120]) {
    const draw = createFrameLimit();
    let frames = 0;
    for (let i = 0; i < rate * 10; i++) if (draw(i * 1000 / rate, cap)) frames++;
    assert.ok(Math.abs(frames - Math.min(rate, cap || rate) * 10) < 2, rate + ' Hz, ' + cap + ' cap, ' + frames);
  }
});
test('a pause or settings change starts a fresh interval', () => {
  const draw = createFrameLimit();
  assert.ok(draw(0, 60)); assert.ok(draw(1000, 60)); assert.ok(!draw(1001, 60)); assert.ok(draw(1002, 120));
});
