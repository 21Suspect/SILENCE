import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/register-ts-hooks.mjs';

globalThis.location = { search: '?seed=7741' };
const { loadMapDataNow, renderMap, runNow } = await import('../../game/ui/map-art.ts');
const { ROAD_ENDS, roadLine } = await import('../../game/sim/world/world-layout.ts');
const { PLACES } = await import('../../game/sim/world/places.ts');
const { boxesTouch, boxDistance, MAP_BOUNDS } = await import('../../game/sim/world/map-shapes.ts');

// Capture printed names without depending on a browser or local font files.
function recordingCanvas(text) {
  const gradient = () => ({ addColorStop() {} });
  const g = new Proxy({
    letterSpacing: '0px',
    createRadialGradient: gradient, createLinearGradient: gradient,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    fillText(name) { text.push(name); },
    measureText(name) {
      const px = parseFloat(this.font.split(' ')[1]);
      return { width: name.length * (px * (this.font.startsWith('bold') ? .72 : .52) + parseFloat(this.letterSpacing)) };
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  return { getContext: () => g };
}

test('the survey follows the sampled road all the way to both tunnel mouths', () => {
  const { road } = loadMapDataNow();
  assert.deepEqual(road, roadLine());
  for (const end of ROAD_ENDS) {
    assert.ok([road[0], road.at(-1)].some(([x, z]) => Math.hypot(x - end.x, z - end.z) < 1e-6));
  }
});

test('the field map devotes the frame to the island and prints all key sites clear of symbols and furniture', () => {
  const text = [];
  globalThis.document = { createElement: () => recordingCanvas(text) };
  const data = loadMapDataNow();
  for (const [w, h, dpr] of [[645, 575, 2], [800, 715, 2], [600, 535, 1]]) {
    text.length = 0;
    const { labels, proj } = runNow(s => renderMap(data, { w, h, dpr, style: 'field' }, s));
    assert.ok(text.includes('N') && text.includes('200 m') && !text.includes('LEGEND'));
    const [left, top] = proj.toCanvas(MAP_BOUNDS.x0, MAP_BOUNDS.z0);
    const [right, bottom] = proj.toCanvas(MAP_BOUNDS.x1, MAP_BOUNDS.z1);
    assert.ok(left > 0 && top > 0 && right < w * dpr && bottom < h * dpr);
    assert.ok(right - left > w * dpr * .9);
    for (const end of ROAD_ENDS) {
      const [x, y] = proj.toCanvas(end.x, end.z);
      assert.ok(labels.blocked.some(box => boxDistance(x, y, box) === 0), 'labels give each portal room');
    }
    for (const place of PLACES) {
      const spot = labels.spots.get(place.id);
      if (place.key) assert.ok(text.includes(place.title.replace(/^The /, '').toUpperCase()), place.id);
      assert.ok(spot?.clear, place.id);
      for (const b of labels.blocked) assert.ok(!boxesTouch(spot.box, b), place.id);
      for (const item of labels.items) {
        const { cx, cy, r } = item;
        assert.ok(!boxesTouch(spot.box, [cx - r, cy - r, cx + r, cy + r]), place.id);
      }
    }
  }
});
