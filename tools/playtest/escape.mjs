/**
 * The escape playtest: a bot plays a whole run to the selected exit on each seed, headless, with the game's real modules (see
 * tools/playtest/escape-bot.mjs), and the table says where and why it got stuck, if it did.
 *
 *   node --experimental-strip-types --no-warnings tools/playtest/escape.mjs --seeds 20 [--from 1] [--jobs 4]
 *        [--route boat|mine|helicopter] [--pace sprint|walk|adapt] [--luck seeded|worst] [--search] [--quiet-cord] [--creature] [--no-bank] [--trace] [--out work/playtest/escape.json]
 *   --pace adapt sprints until the first catch, then walks to make less noise. It never consults the lair location.
 *   --search on boat and mine tries cases in the bot’s own order, following packing slips without knowing case contents. --quiet-cord attempts the crouched release.
 *   --drop checks recovery of hand, pack and heavy items. --miss-flight waits out one rescue and recovers after the pad runs dry.
 *   node ... tools/playtest/escape.mjs --seed 7 --trace        (one seed in this process, steps printed as they happen)
 *
 * One process per seed (a world's seed is read when its modules load). Exits 1 if any seed did not escape cleanly.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const argv = process.argv.slice(2);
const flag = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i < 0 ? fallback : argv[i + 1]; };
const has = name => argv.includes(`--${name}`);
const options = { pace: flag('pace', 'sprint'), luck: flag('luck', 'seeded'), creature: has('creature'), quietCord: has('quiet-cord'), search: has('search'), bank: !has('no-bank'), trace: has('trace'), drop: has('drop'), missFlight: has('miss-flight') };
options.route = flag('route', 'helicopter');
if (!['boat', 'mine', 'helicopter'].includes(options.route)) throw new Error('Choose --route boat, mine or helicopter');
if (options.search && options.route === 'helicopter') throw new Error('Case search applies to --route boat or --route mine');
if (options.quietCord && options.route !== 'boat') throw new Error('The bell is on the boat starter cord. Choose --route boat');
if (options.missFlight && options.route !== 'helicopter') throw new Error('Missing a flight applies to --route helicopter');
if (!['sprint', 'walk', 'adapt'].includes(options.pace) || !['worst', 'seeded'].includes(options.luck)) throw new Error('Use --pace walk, sprint or adapt and --luck seeded or worst');

/** Play one seed in this process (the child, or a single run with --seed). */
async function playHere(seed) {
  process.env.SILENCE_WORLD_SEED = String(seed);
  const { playEscape } = await import('./escape-bot.mjs');
  return playEscape({ seed, ...options });
}

if (has('child') || has('seed')) {
  const seed = +flag(has('child') ? 'child' : 'seed');
  const result = await playHere(seed);
  if (has('child')) console.log(`ESCAPE_RESULT ${JSON.stringify(result)}`);
  else {
    const data = JSON.stringify(result, null, 1);
    console.log(data);
    const out = flag('out');
    if (out) { mkdirSync(dirname(resolve(root, out)), { recursive: true }); writeFileSync(resolve(root, out), data); }
  }
  process.exit(result.ok ? 0 : 1);
}

const count = +flag('seeds', 20), from = +flag('from', 1), jobs = Math.min(4, Math.max(1, +flag('jobs', 4)));
if (!Number.isInteger(count) || count <= 0 || !Number.isInteger(from) || !Number.isInteger(jobs)) throw new Error('Use whole numbers for --seeds, --from and --jobs');
const seeds = Array.from({ length: count }, (_, i) => from + i);
const results = new Map();
const started = performance.now();

function runChild(seed) {
  return new Promise(resolveRun => {
    const args = ['--experimental-strip-types', '--no-warnings', resolve(here, 'escape.mjs'), '--child', String(seed), '--pace', options.pace, '--luck', options.luck, ...(options.creature ? ['--creature'] : []), ...(options.bank ? [] : ['--no-bank'])];
    args.push('--route', options.route);
    if (options.quietCord) args.push('--quiet-cord');
    if (options.search) args.push('--search');
    if (options.drop) args.push('--drop');
    if (options.missFlight) args.push('--miss-flight');
    if (options.trace) args.push('--trace');
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', code => {
      if (options.trace && err) process.stderr.write(`\nSeed ${seed}\n${err}`);
      const line = out.split('\n').find(l => l.startsWith('ESCAPE_RESULT '));
      if (line) resolveRun(JSON.parse(line.slice('ESCAPE_RESULT '.length)));
      else resolveRun({ seed, ok: false, escaped: false, steps: 0, hours: 0, metres: 0, issues: [{ kind: 'crash', step: 0, stepName: 'start', detail: `the process died (${code}): ${(err || out).trim().split('\n').slice(-6).join(' / ').slice(0, 400)}` }] });
    });
  });
}

const queue = seeds.slice();
await Promise.all(Array.from({ length: Math.min(jobs, seeds.length) }, async () => {
  for (let seed; (seed = queue.shift()) !== undefined;) {
    const r = await runChild(seed); results.set(seed, r);
    process.stderr.write(`\r${results.size}/${seeds.length} seeds, ${((performance.now() - started) / 1000).toFixed(0)} s          `);
  }
}));
process.stderr.write('\n');

const pad = (v, n) => String(v).padEnd(n), padL = (v, n) => String(v).padStart(n);
const lines = [
  `escape playtest: ${options.route}, ${seeds.length} seeds, pace ${options.pace}, cord luck ${options.luck}, creature ${options.creature ? 'on' : 'off'}` +
    (options.search ? ', unopened cases unknown' : '') + (options.quietCord ? ', crouch for the cord' : '') +
    (options.drop ? ', drop and recover' : '') + (options.missFlight ? ', miss first flight' : ''),
  `${pad('seed', 6)}${pad('result', 9)}${padL('steps', 6)}${padL('hours', 8)}${padL('day', 5)}${padL('walked m', 10)}${padL('pulls', 6)}${padL('window s', 9)}  first problem`,
];
for (const seed of seeds) {
  const r = results.get(seed), first = r.issues[0];
  lines.push(`${pad(seed, 6)}${pad(r.ok ? 'escaped' : r.escaped ? 'ESCAPED*' : 'FAILED', 9)}${padL(r.steps, 6)}${padL((r.hours ?? 0).toFixed(1), 8)}${padL(r.day ?? '-', 5)}${padL(r.metres ?? 0, 10)}${padL(r.pulls ?? '-', 6)}${padL(r.boardWindow ?? '-', 9)}  ${first ? `[step ${first.step} "${first.stepName}" ${first.at ?? ''}] ${first.kind}: ${first.detail}`.slice(0, 260) : ''}`);
}
const { RUN } = await import('../../game/sim/run/run.ts');
const availableHours = RUN.days * 24 + RUN.dawnHour - RUN.startHour;
const ok = [...results.values()].filter(r => r.ok), hoursOf = ok.map(r => r.hours).sort((a, b) => a - b);
lines.push('', `${ok.length} of ${seeds.length} escaped cleanly`
  + (ok.length ? `; game hours used: min ${hoursOf[0].toFixed(1)}, median ${hoursOf[Math.floor(hoursOf.length / 2)].toFixed(1)}, max ${hoursOf.at(-1).toFixed(1)} (of ${availableHours}); walked ${Math.min(...ok.map(r => r.metres))} to ${Math.max(...ok.map(r => r.metres))} m` : ''));
if (options.creature) {
  const played = [...results.values()].filter(r => r.threat);
  lines.push(`caught: ${seeds.map(s => `${s}:${results.get(s).caught ?? 0}`).join(' ')}`);
  lines.push(`Listener within 24 m: ${played.filter(r => r.threat.secondsNear > 0).length} of ${played.length} runs, ` +
    `${played.reduce((s, r) => s + r.threat.secondsNear, 0).toFixed(1)} s total`);
}
const extra = [...results.values()].filter(r => r.issues.length > 1 || (r.ok === false && r.issues.length));
for (const r of extra) { lines.push(`seed ${r.seed}:`); for (const i of r.issues) lines.push(`   [step ${i.step} "${i.stepName}" ${i.at ?? ''}] ${i.kind}: ${i.detail}`.slice(0, 400)); }
console.log(lines.join('\n'));
const out = flag('out');
if (out) { mkdirSync(dirname(resolve(root, out)), { recursive: true }); writeFileSync(resolve(root, out), JSON.stringify([...results.values()], null, 1)); }
process.exit(ok.length === seeds.length ? 0 : 1);
