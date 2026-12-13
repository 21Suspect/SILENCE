import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/*
 * The world's seed is read at module load. Play each run in a fresh process, with
 * at most two worlds resident together, and go all the way through departure.
 */
const root = resolve(fileURLToPath(import.meta.url), '../../..');
const runs = [
  ['helicopter', 1],
  ['helicopter', 3, '--luck', 'worst', '--drop', '--miss-flight'],
  ['helicopter', 4],
  // The direct route passes the lair. Walking lets us test recovery and
  // completion without requiring the same noisy charge to work every dawn.
  ['mine', 2, '--search', '--creature', '--pace', 'walk'],
  ['boat', 7741, '--search', '--quiet-cord'],
];

const play = (route, seed, flags, signal) => new Promise((done, fail) => {
  const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'tools/playtest/escape.mjs', '--child', String(seed), '--route', route, ...flags], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], signal, windowsHide: true });
  let out = '', err = '';
  child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
  child.on('error', fail);
  child.on('close', code => {
    const line = out.split('\n').find(l => l.startsWith('ESCAPE_RESULT '));
    if (!line) return fail(new Error(`seed ${seed} died (${code}): ${err.slice(-600)}`));
    try { done(JSON.parse(line.slice('ESCAPE_RESULT '.length))); } catch (e) { fail(e); }
  });
});

test('all exits can be reached through the actual interaction prompts', { concurrency: 2 }, async t => {
  await Promise.all(runs.map(([route, seed, ...flags]) => t.test(`${route} · seed ${seed}`, { timeout: 120000 }, async sub => {
    const r = await play(route, seed, flags, sub.signal);
    const why = r.issues.map(i => `[step ${i.step} "${i.stepName}" ${i.at}] ${i.kind}: ${i.detail}`).join('\n');
    assert.ok(r.escaped, `seed ${r.seed} did not escape:\n${why}`);
    assert.deepEqual(r.issues, [], `seed ${r.seed} escaped but:\n${why}`);
    assert.deepEqual(r.refusals, []);
    assert.ok(r.hours < 120, `seed ${r.seed} used ${r.hours} of the 120 game hours`);
    assert.ok(r.rideMetres > .5);
    if (route === 'helicopter') {
      assert.ok(r.waitRadius < 6.5);
      assert.ok(r.boardWindow > 0);
    }
    if (flags.includes('--creature')) assert.ok(r.threat);
    if (flags.includes('--miss-flight')) {
      assert.equal(r.pulls, 6);
      assert.ok(r.missedFlight.restored.length);
      assert.deepEqual(Object.keys(r.drops).sort(), ['heavy', 'held', 'packed']);
    }
    if (flags.includes('--search')) {
      const found = r.cases.map(c => c.found);
      for (const item of route === 'boat' ? ['patch', 'cord'] : ['belt', 'wheel']) assert.ok(found.includes(item));
    }
    if (flags.includes('--quiet-cord')) assert.equal(r.quietCord, true);
  })));
});
