import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCase } from '../../tools/playtest/escape-bot.mjs';

const { caseCrew } = await import('../../game/sim/run/field-cases.ts');
const ids = ['trailhead-board', 'watertower', 'ruin', 'pumphouse', 'logging-camp', 'well', 'graves', 'shrine'];

test('the search bot checks each case once and gives priority to the crew on a slip', () => {
  const maintenance = 'Starter cord · Maintenance took it on a road inspection.';
  assert.equal(nextCase('boat', ['trailhead-board'], maintenance), 'watertower');
  assert.equal(nextCase('boat', ['trailhead-board','watertower'], maintenance), 'logging-camp');
  for (const job of ['boat','belt','wheel']) {
    const checked = [];
    for (let i = 0; i < ids.length; i++) {
      const site = nextCase(job, checked);
      assert.ok(ids.includes(site) && !checked.includes(site));
      checked.push(site);
    }
    assert.equal(nextCase(job, checked), undefined);
  }
  for (const crew of new Set(ids.map(caseCrew))) {
    const clue = 'Hull patch · ' + crew + ' took it.';
    const first = nextCase('boat', [], clue);
    const second = nextCase('boat', [first], clue);
    assert.equal(caseCrew(first), crew);
    assert.equal(caseCrew(second), crew);
    assert.notEqual(first, second);
  }
});
