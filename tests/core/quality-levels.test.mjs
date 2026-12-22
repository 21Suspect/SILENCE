import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, PICTURE_CHOICES, PICTURE_KEYS, QUALITY_LEVELS, forestReach } from '../../game/core/quality-levels.ts';

test('every level sets every part of the picture to a choice the menu has', () => {
  for (const level of QUALITY_LEVELS) for (const key of PICTURE_KEYS)
    assert.ok(PICTURE_CHOICES[key].includes(LEVELS[level][key]), `${level} ${key}`);
});

test('no level gives more than the one above it', () => {
  for (let i = 1; i < QUALITY_LEVELS.length; i++) for (const key of PICTURE_KEYS)
    assert.ok(LEVELS[QUALITY_LEVELS[i - 1]][key] <= LEVELS[QUALITY_LEVELS[i]][key], `${QUALITY_LEVELS[i]} ${key}`);
});

test('no level draws at less than the chosen resolution', () => {
  assert.ok(!PICTURE_KEYS.some(key => /scale|resolution/i.test(key)));
});

test('the forest hands over nearer on fewer rows and on lower levels, never past its bounds', () => {
  assert.equal(forestReach(2, 1440), 1);
  assert.equal(forestReach(2, 1080), .75);
  assert.equal(forestReach(2, 2160), 1, 'more rows than it was judged at change nothing');
  assert.equal(forestReach(2, 0), 1, 'rows not known yet');
  for (const rows of [600, 720, 1080, 1440, 2160]) for (let detail = 1; detail < 4; detail++)
    assert.ok(forestReach(detail, rows) >= forestReach(detail - 1, rows));
  for (const rows of [1, 720, 1440, 9999]) for (let detail = 0; detail < 4; detail++) {
    const reach = forestReach(detail, rows);
    assert.ok(reach >= .55 && reach <= 1.25);
    assert.ok(Math.abs(reach * 20 - Math.round(reach * 20)) < 1e-9, 'in twentieths, so a resized window does not replace the forest at every pixel');
  }
});
