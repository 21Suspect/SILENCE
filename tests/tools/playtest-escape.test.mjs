import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/*
 * The escape playtest (tools/playtest/escape.mjs): a bot plays a whole run to the helicopter on a few seeds (one process each, since a
 * world's seed is read when its modules load) and every one of them must board it with no refusal, no wrong prompt, no HUD mismatch,
 * no part without a place on the map, and inside the five days.
 */
const root = resolve(fileURLToPath(import.meta.url), '../../..');
const SEEDS = [1, 3, 4];

const play = seed => new Promise((done, fail) => {
  const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'tools/playtest/escape.mjs', '--child', String(seed)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
  child.on('error', fail);
  child.on('close', code => {
    const line = out.split('\n').find(l => l.startsWith('ESCAPE_RESULT '));
    if (line) done(JSON.parse(line.slice(14))); else fail(new Error(`seed ${seed} died (${code}): ${err.slice(-600)}`));
  });
});

test('the bot escapes by helicopter on every seed', { timeout: 120000 }, async () => {
  const results = await Promise.all(SEEDS.map(play));
  for (const r of results) {
    const why = r.issues.map(i => `[step ${i.step} "${i.stepName}" ${i.at}] ${i.kind}: ${i.detail}`).join('\n');
    assert.ok(r.escaped, `seed ${r.seed} did not escape:\n${why}`);
    assert.deepEqual(r.issues, [], `seed ${r.seed} escaped but:\n${why}`);
    assert.ok(r.hours < 120, `seed ${r.seed} used ${r.hours} of the 120 game hours`);
  }
});
