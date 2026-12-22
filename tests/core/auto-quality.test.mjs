import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { createAutoQuality, levelFor, startingLevel, calibratedLevel, effectivePicture, nextStep, rememberedLevel, rememberLevel, LEVEL_COST } = await import('../../game/core/auto-quality.ts');
const { classifyDevice } = await import('../../game/core/device.ts');
const { LEVELS, PICTURE_KEYS } = await import('../../game/core/quality-levels.ts');
const { defaults } = await import('../../game/core/settings.ts');

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const d3d = (vendor, name) => `ANGLE (${vendor}, ${name} Direct3D11 vs_5_0 ps_5_0, D3D11)`;
const metal = name => `ANGLE (Apple, ANGLE Metal Renderer: ${name}, Unspecified Version)`;
const device = (renderer, userAgent = WIN) => classifyDevice({ renderer, userAgent, devicePixelRatio: 1 });

const RTX = d3d('NVIDIA', 'NVIDIA GeForce RTX 5070 Ti (0x00002C05)');
const B390 = d3d('Intel', 'Intel(R) Arc(TM) B390 GPU (0x0000B080)');
const UHD = d3d('Intel', 'Intel(R) UHD Graphics 630 (0x00003E92)');

test('the level judged from the GPU\'s name', () => {
  const expected = {
    high: [RTX, d3d('NVIDIA', 'NVIDIA GeForce RTX 3060 Laptop GPU (0x00002520)'), d3d('NVIDIA', 'NVIDIA GeForce RTX 4090 (0x00002684)'),
      d3d('AMD', 'AMD Radeon RX 7800 XT (0x0000747E)'), d3d('AMD', 'AMD Radeon RX 9070 XT (0x00007550)'),
      d3d('Intel', 'Intel(R) Arc(TM) A770 Graphics (0x000056A0)'), d3d('Intel', 'Intel(R) Arc(TM) B580 Graphics (0x0000E20B)')],
    medium: [B390, d3d('Intel', 'Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0)'), d3d('Intel', 'Intel(R) Arc(TM) 140T GPU (16GB) (0x00007D51)'),
      d3d('Intel', 'Intel(R) Arc(TM) Graphics (0x00007D55)'), d3d('Intel', 'Intel(R) Arc(TM) A370M Graphics (0x00005693)'),
      d3d('AMD', 'AMD Radeon(TM) 890M Graphics (0x0000150E)'), d3d('AMD', 'AMD Radeon(TM) 8060S Graphics (0x00001586)'), d3d('AMD', 'AMD Radeon(TM) 8050S Graphics (0x00001586)'),
      d3d('AMD', 'AMD Radeon RX 580 Series (0x000067DF)'), d3d('AMD', 'AMD Radeon RX 6500 XT (0x0000743F)'), d3d('AMD', 'AMD Radeon RX 5500 XT (0x00007340)'),
      d3d('NVIDIA', 'NVIDIA GeForce GTX 1060 6GB (0x00001C03)'), d3d('NVIDIA', 'NVIDIA GeForce MX450 (0x00001F97)'), d3d('NVIDIA', 'NVIDIA GeForce RTX 3050 Laptop GPU (0x000025A2)'),
      'ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar'],
    low: [UHD, d3d('Intel', 'Intel(R) Iris(R) Xe Graphics (0x000046A6)'), d3d('Intel', 'Intel(R) Graphics (0x0000B0A0)'),
      d3d('AMD', 'AMD Radeon(TM) 880M Graphics (0x0000150E)'), d3d('AMD', 'AMD Radeon 780M Graphics (0x000015BF)'), d3d('AMD', 'AMD Radeon(TM) 680M (0x00001681)'),
      d3d('AMD', 'AMD Radeon(TM) Graphics (0x0000164E)'), d3d('AMD', 'AMD Radeon(TM) Vega 8 Graphics (0x000015DD)'),
      d3d('NVIDIA', 'NVIDIA GeForce GT 1030 (0x00001D01)'), d3d('Qualcomm', 'Qualcomm(R) Adreno(TM) X1-85 GPU (0x36334330)'),
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', d3d('Microsoft', 'Microsoft Basic Render Driver')],
  };
  for (const [level, names] of Object.entries(expected)) for (const name of names) assert.equal(levelFor(device(name)), level, name);
  assert.equal(levelFor(device(metal('Apple M5 Pro'), MAC)), 'high');
  assert.equal(levelFor(device(metal('Apple M3 Max'), MAC)), 'high');
  assert.equal(levelFor(device(metal('Apple M2 Ultra'), MAC)), 'high');
  assert.equal(levelFor(device(metal('Apple M2'), MAC)), 'medium');
  assert.equal(levelFor(device('Apple GPU', MAC)), 'medium');
});

test('the remembered level wins over the name, never above High, and software rendering stays at the floor', () => {
  assert.equal(startingLevel(device(RTX)), 'high');
  assert.equal(startingLevel(device(RTX), 'medium'), 'medium');
  assert.equal(startingLevel(device(UHD), 'high'), 'high');
  assert.equal(startingLevel(device(RTX), 'ultra'), 'high');
  assert.equal(startingLevel(device('ANGLE (Google, SwiftShader driver)'), 'high'), 'low');
});

test('calibration: down while clearly over budget, up only with ample room and never past High', () => {
  const at60 = 1000 / 60;
  assert.equal(calibratedLevel(5.3, 'high', at60), 'high');
  assert.equal(calibratedLevel(16, 'medium', at60), 'medium', 'a little over the budget is not clearly over');
  assert.equal(calibratedLevel(20, 'high', at60), 'medium');
  assert.equal(calibratedLevel(30, 'high', at60), 'low');
  assert.equal(calibratedLevel(400, 'high', at60), 'low');
  assert.equal(calibratedLevel(5, 'medium', at60), 'high');
  assert.equal(calibratedLevel(9, 'medium', at60), 'medium', 'High would have no room');
  assert.equal(calibratedLevel(3, 'low', at60), 'high');
  assert.equal(calibratedLevel(1, 'high', at60), 'high', 'Ultra is never picked');
  assert.equal(calibratedLevel(20, 'high', 1000 / 30), 'high');
  for (const bad of [0, -1, NaN]) assert.equal(calibratedLevel(bad, 'medium', at60), 'medium');
  assert.ok(LEVEL_COST.low < LEVEL_COST.medium && LEVEL_COST.medium < LEVEL_COST.high && LEVEL_COST.high === 1);
});

/** Plays frames into the controller from `from` (ms); returns the time it ended. */
function play(auto, from, seconds, { fps = 60, cpu = 4, gpu = 10, cap = 0 } = {}) {
  const interval = 1000 / fps;
  let t = from;
  for (let i = 0; t < from + seconds * 1000; i++) {
    t += interval;
    if (gpu !== undefined && i % 4 === 0) auto.sample(gpu);
    auto.frame(t, interval, cpu, cap);
  }
  return t;
}
const memory = (text = null) => ({ text, get() { return this.text; }, set(value) { this.text = value; } });
const make = (renderer = RTX, options = {}) => createAutoQuality({ device: device(renderer), timed: true, ...options });

test('in play: one level down after about five seconds of a late GPU, and twenty before the next', () => {
  const store = memory(), auto = make(RTX, { storage: store });
  let t = play(auto, 0, 5, { gpu: 25, fps: 40 });
  assert.equal(auto.level, 'high');
  t = play(auto, t, 3, { gpu: 25, fps: 40 });
  assert.equal(auto.level, 'medium');
  assert.equal(rememberedLevel(store.text, device(RTX).renderer), 'medium');
  t = play(auto, t, 17, { gpu: 25, fps: 40 });
  assert.equal(auto.level, 'medium', 'not again within 20 s');
  play(auto, t, 5, { gpu: 25, fps: 40 });
  assert.equal(auto.level, 'low');
  assert.equal(auto.state(0).decisions.length, 2);
  assert.match(auto.state(0).decisions[0].why, /GPU was late/);
});

test('single slow frames, a late processor, a pause and a stall move nothing', () => {
  const spikes = make();
  let t = 0;
  for (let i = 0; i < 40; i++) { t = play(spikes, t, 1); spikes.sample(200); t += 300; spikes.frame(t, 300, 200, 0); }
  assert.equal(spikes.level, 'high');
  const slowPage = make();
  play(slowPage, 0, 30, { fps: 30, cpu: 30, gpu: 20 });
  assert.equal(slowPage.level, 'high', 'the processor is what is late');
  const bothBusy = make();
  play(bothBusy, 0, 8, { fps: 30, cpu: 17, gpu: 30 });
  assert.equal(bothBusy.level, 'medium', 'the GPU is later than the processor');
  const paused = make();
  let at = play(paused, 0, 5, { gpu: 25, fps: 40 });
  at = play(paused, at + 8000, 5, { gpu: 25, fps: 40 });
  play(paused, at + 8000, 5, { gpu: 25, fps: 40 });
  assert.equal(paused.level, 'high', 'every return from a menu starts the watch again');
});

test('never up in play; one up when the menu opens after a long stretch with room, but not back to a level that was too slow', () => {
  const name = device(RTX).renderer, auto = make(RTX, { storage: memory(rememberLevel(null, name, 'medium')) });
  assert.equal(auto.level, 'medium');
  let t = play(auto, 0, 10, { gpu: 3 });
  auto.menu(t, 0);
  assert.equal(auto.level, 'medium', 'not looked at for long enough');
  t = play(auto, t, 60, { gpu: 3 });
  assert.equal(auto.level, 'medium', 'never while playing');
  auto.menu(t, 0);
  assert.equal(auto.level, 'high');
  const busy = make(RTX, { storage: memory(rememberLevel(null, name, 'medium')) });
  busy.menu(play(busy, 0, 30, { gpu: 9 }), 0);
  assert.equal(busy.level, 'medium', 'High would have no room');
  const fell = make();
  t = play(fell, 0, 8, { gpu: 25, fps: 40 });
  assert.equal(fell.level, 'medium');
  t = play(fell, t, 40, { gpu: 3 });
  fell.menu(t, 0);
  assert.equal(fell.level, 'medium');
  fell.reset();
  t = play(fell, t, 40, { gpu: 3 });
  fell.menu(t, 0);
  assert.equal(fell.level, 'high', 'another resolution is another matter');
});

test('Low is the floor: below the frame rate it stays, and the menu says so', () => {
  const auto = make(UHD);
  assert.equal(auto.level, 'low');
  assert.equal(auto.note(0), 'Automatic: running Low, aiming for 60 fps');
  const t = play(auto, 0, 40, { gpu: 40, fps: 25 });
  assert.equal(auto.level, 'low');
  assert.equal(auto.note(0), 'Automatic: running Low, below 60 fps here; a lower Resolution helps');
  play(auto, t, 8, { gpu: 8 });
  assert.equal(auto.note(0), 'Automatic: running Low, aiming for 60 fps');
});

test('the goal is the frame rate limit, or the screen\'s own rate when that is slower', () => {
  const auto = make(B390);
  assert.equal(auto.note(0), 'Automatic: running Medium, aiming for 60 fps');
  assert.equal(auto.state(120).goalFps, 120);
  for (let i = 0; i < 40; i++) auto.idle(6.94, 1);
  assert.equal(auto.state(0).goalFps, 60, 'a fast screen changes nothing without a limit');
  assert.equal(auto.state(120).goalFps, 120);
  const slow = make(B390);
  for (let i = 0; i < 40; i++) slow.idle(33.3, 1);
  for (let i = 0; i < 40; i++) slow.idle(33.3, 20); // a busy page says nothing about the screen
  assert.equal(slow.state(0).goalFps, 30);
  assert.equal(slow.state(120).goalFps, 30);
  play(slow, 0, 20, { fps: 30, gpu: 20 });
  assert.equal(slow.level, 'medium');
});

test('without a GPU timer only late frames count, and nothing goes up', () => {
  const run = (fps, cpu) => { const auto = make(RTX, { timed: false }); const t = play(auto, 0, 30, { fps, cpu, gpu: undefined }); return { auto, t }; };
  assert.equal(run(60, 4).auto.level, 'high');
  assert.equal(run(30, 4).auto.level, 'low');
  assert.equal(run(30, 20).auto.level, 'high', 'the processor');
  const { auto, t } = run(60, 4);
  auto.menu(t, 0);
  assert.equal(auto.level, 'high');
  assert.equal(auto.calibrate(0, 0), false);
});

test('behind the veil: it asks for frames until it has timed a few, then settles on a level', () => {
  const store = memory(), auto = make(RTX, { storage: store });
  let t = 1000, frames = 0;
  while (auto.calibrate(t, 0)) { auto.sample(30); t += 16.7; assert.ok(++frames < 30); }
  assert.equal(auto.level, 'low');
  assert.ok(frames >= 8, `${frames} frames`);
  assert.equal(rememberedLevel(store.text, device(RTX).renderer), 'low');
  assert.equal(auto.calibrate(t, 0), false);
  const fine = make();
  frames = 0;
  while (fine.calibrate(frames * 16.7, 0)) { fine.sample(5); assert.ok(++frames < 30); }
  assert.equal(fine.level, 'high');
  const slow = make();
  let at = 0;
  frames = 0;
  while (slow.calibrate(at, 0)) { slow.sample(400); at += 400; assert.ok(++frames < 30); }
  assert.equal(slow.level, 'low');
  assert.ok(at < 4000, `a slow GPU is not kept waiting: ${at} ms`);
  const silent = make();
  at = 0;
  while (silent.calibrate(at, 0)) at += 100;
  assert.equal(silent.level, 'high');
  assert.equal(at, 4000);
});

test('what was found is remembered by GPU name, and a bad store never throws', () => {
  for (const bad of [null, '', '{', '[]', '5', '"high"', 'null', '{"a":"enormous"}', '{"a":{}}']) assert.equal(rememberedLevel(bad, 'a'), undefined, String(bad));
  assert.equal(rememberedLevel(rememberLevel('{broken', 'a', 'low'), 'a'), 'low');
  let text = null;
  for (let i = 0; i < 12; i++) text = rememberLevel(text, `gpu ${i}`, 'medium');
  text = rememberLevel(text, 'gpu 5', 'low');
  assert.equal(Object.keys(JSON.parse(text)).length, 8);
  assert.equal(rememberedLevel(text, 'gpu 5'), 'low');
  assert.equal(rememberedLevel(text, 'gpu 0'), undefined);
  const broken = { get() { throw new Error('no storage'); }, set() { throw new Error('no storage'); } };
  const auto = make(RTX, { storage: broken });
  play(auto, 0, 10, { gpu: 25, fps: 40 });
  assert.equal(auto.level, 'medium');
});

test('dev: a held level and a made-up GPU load, neither of them remembered', () => {
  const store = memory(), auto = make(RTX, { storage: store });
  auto.force('low');
  assert.equal(auto.level, 'low');
  assert.equal(auto.forced, 'low');
  assert.equal(auto.calibrate(0, 0), false);
  auto.force(undefined);
  assert.equal(auto.level, 'high', 'back to its own');
  auto.load = 30;
  let t = play(auto, 0, 8, { gpu: 5 });
  assert.equal(auto.level, 'medium');
  t = play(auto, t, 25, { gpu: 5 });
  assert.equal(auto.level, 'low');
  assert.equal(store.text, null);
  auto.load = 0;
  play(auto, t, 8, { gpu: 5 });
  assert.equal(auto.level, 'low');
});

test('switched off, the level judged by name stays put', () => {
  const auto = make(RTX, { fixed: true, storage: memory(rememberLevel(null, device(RTX).renderer, 'low')) });
  assert.equal(auto.level, 'high', 'what was remembered is left out too, so measurements compare');
  assert.equal(auto.calibrate(0, 0), false);
  play(auto, 0, 30, { gpu: 40, fps: 20 });
  assert.equal(auto.level, 'high');
});

test('the picture: the preset\'s, the automatic level\'s, or the player\'s own, which are never written over', () => {
  const pc = device(RTX), mac = device(metal('Apple M5 Pro'), MAC);
  const settings = Object.assign(defaults(), { shadows: 1024, aa: 2, forestDetail: 3 }), before = JSON.stringify(settings);
  const auto = { level: 'medium' };
  assert.deepEqual(effectivePicture(settings, pc, auto), LEVELS.medium);
  for (const quality of ['low', 'medium', 'high', 'ultra']) assert.deepEqual(effectivePicture({ ...settings, quality }, pc, auto), LEVELS[quality]);
  assert.equal(effectivePicture({ ...settings, quality: 'high' }, mac, auto).aa, 1, 'FXAA on Apple Metal');
  assert.equal(effectivePicture({ ...settings, quality: 'high' }, mac, auto, false).aa, 4);
  const own = effectivePicture({ ...settings, quality: 'custom' }, mac, auto);
  assert.deepEqual(Object.keys(own), PICTURE_KEYS);
  assert.deepEqual([own.shadows, own.aa, own.forestDetail], [1024, 2, 3]);
  assert.deepEqual(effectivePicture({ ...settings, quality: 'custom' }, pc, { level: 'low', forced: 'low' }), LEVELS.low);
  assert.equal(JSON.stringify(settings), before);
});

test('a change of level in play goes one costly thing at a time and ends at the new picture', () => {
  for (const [from, to] of [['high', 'medium'], ['medium', 'low'], ['high', 'low'], ['low', 'ultra']]) {
    const wanted = { ...LEVELS[to] };
    let picture = { ...LEVELS[from] }, steps = 0;
    while (picture !== wanted) {
      const next = nextStep(picture, wanted), moved = PICTURE_KEYS.filter(key => next[key] !== picture[key]);
      assert.ok(moved.length <= 2, `${moved}`);
      picture = next;
      assert.ok(++steps <= 8);
    }
    for (const key of PICTURE_KEYS) assert.equal(picture[key], LEVELS[to][key]);
  }
  const same = { ...LEVELS.high };
  assert.equal(nextStep({ ...same }, same), same);
});
