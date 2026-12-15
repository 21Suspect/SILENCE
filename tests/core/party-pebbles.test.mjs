import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '?seed=7741' };
const { createPartyGame } = await import('../../game/core/party-game.ts');
const { initialState } = await import('../../game/sim/objectives/objectives.ts');
const { pebbleSites } = await import('../../game/sim/world/pebble-sites.ts');
const { surveyHeightAt } = await import('../../game/sim/world/world.ts');
const { NOISE } = await import('../../game/sim/noise/noise-scale.ts');
const [a, b, c] = pebbleSites(), guest = 'p1234567890abcdef';
const feet = ({ x, z }) => ({ x, z, y: surveyHeightAt(x, z), yaw: 0, pitch: -.9 });
const stone = { x: a.x + 8, z: a.z, source: 'stone', loudness: NOISE.alarm };

function crew() {
  const ids = ['local', guest];
  let host, peer;
  function actor(me) {
    const client = { pose: feet(a), heard: [], picked: 0, frames: [], inputs: [], wake: 0 };
    let state = initialState();
    client.game = createPartyGame({
      me, ids, guest: me === guest, hosting: me === 'local', online: true,
      listen: handlers => { client.handlers = handlers; },
      world(frame) {
        if (client.block) return false;
        client.frames.push(structuredClone(frame));
        if (!client.miss) peer.handlers.world(structuredClone(frame));
        return true;
      },
      input(data) {
        if (client.block) return false;
        client.inputs.push(structuredClone(data));
        if (!client.miss) host.handlers.input(me, structuredClone(data));
        return true;
      },
    }, {
      get objectiveState() { return state; },
      objectives: { setState(s) { state = s; }, subscribe() {}, emit() {} },
      interaction: { position: () => undefined }, doors: { list: () => [] },
    }, {
      roster() {}, receive() {}, note() {}, remoteSound() {},
      heard: n => client.heard.push(n), pose: () => client.pose,
      incapacitatedAt: id => client.down === id ? client.pose : undefined,
      pebblePicked: () => client.picked++,
      host: () => ({ run: { day: 1, status: 'running' }, body: {}, hours: 10, elapsed: 0, wake: client.wake }),
    });
    client.handlers.roster(ids);
    client.pocket = client.game.pebbles;
    return client;
  }
  host = actor('local'); peer = actor(guest);
  host.game.tick(0, true); peer.game.tick(0, true);
  return [host, peer];
}

test('the first claimant wins and timely full frames recover a missed pickup notification', () => {
  const [host, peer] = crew();
  assert.ok(host.pocket.collect(a.id));
  peer.pocket.collect(a.id);
  assert.ok(peer.pocket.collect(b.id));
  assert.equal(peer.pocket.collect(b.id), false);
  assert.equal(peer.pocket.toss(), false, 'no spendable stone before confirmation');
  host.miss = true; host.game.tick(100, true);
  host.miss = false; host.game.tick(600, true);
  assert.equal(peer.pocket.count(), 1);
  assert.equal(host.pocket.count(), 1);
  assert.equal(peer.picked, 1);
  assert.ok(peer.pocket.taken(a.id) && host.pocket.taken(b.id));
  assert.ok(peer.pocket.toss());
  assert.equal(peer.pocket.count(), 0);
  peer.handlers.world(host.frames[1]);
  assert.equal(peer.pocket.count(), 0, 'a delayed snapshot must not refill the pocket');
  host.game.tick(700, true);
  assert.equal(peer.pocket.count(), 0);
  assert.ok(host.pocket.taken(b.id));
});

test('host checks real sites, reach, player state, wake and cap independently of guest prompts', () => {
  const [host, peer] = crew();
  const take = (id, pose = feet(a), wake = 0) => host.handlers.input(guest, { pose, wake, pebble: { kind: 'take', id } });
  take('unknown'); take(a.id, { ...feet(a), y: 80 }); take(a.id, { ...feet(a), x: 400 });
  take(a.id, { ...feet(a), bike: true }); take(a.id, feet(a), 1);
  host.down = guest; take(a.id); host.down = undefined;
  host.game.tick(100, false); take(a.id);
  assert.ok(!host.pocket.taken(a.id));
  host.game.tick(200, true);
  peer.pose.bike = true; assert.equal(peer.pocket.collect(a.id), false);
  for (const p of [a, b, c, pebbleSites()[3]]) take(p.id, feet(p));
  host.game.tick(300, true);
  assert.equal(peer.pocket.count(), 3);
  assert.ok(!host.pocket.taken(pebbleSites()[3].id));
  host.handlers.roster(['local']);
  assert.ok(!host.pocket.taken(a.id));
});

test('a remote impact needs the matching paid launch, never a generic sound packet', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const [host, peer] = crew();
  const input = data => host.handlers.input(guest, { pose: feet(a), wake: 0, ...data });
  input({ sound: stone });
  input({ pebble: { kind: 'impact', id: a.id, ...stone } });
  assert.equal(host.heard.length, 0);
  peer.pocket.collect(a.id); host.game.tick(100, true);
  peer.block = true; assert.equal(peer.pocket.toss(), false); assert.equal(peer.pocket.count(), 1);
  peer.block = false; assert.ok(peer.pocket.toss());
  input({ sound: stone });
  input({ pebble: { kind: 'impact', id: b.id, ...stone } });
  assert.equal(host.heard.length, 0);
  peer.game.sound(stone);
  input(peer.inputs.at(-1));
  assert.deepEqual(host.heard, [{ ...stone, hiker: guest }]);
  host.block = true; host.game.tick(200, true);
  host.block = false; host.game.tick(300, true);
  assert.deepEqual(host.frames.at(-1).sounds, host.heard);
  peer.pocket.collect(c.id); host.game.tick(400, true);
  now = 700;
  assert.ok(peer.pocket.toss());
  assert.equal(host.pocket.taken(c.id), true);
  host.wake++; host.game.tick(500, true);
  peer.game.sound(stone);
  input({ wake: host.wake, pebble: { kind: 'impact', id: c.id, ...stone } });
  assert.equal(host.heard.length, 1);
});

test('local tosses spend exactly once and only their actual contact is broadcast', () => {
  const [host, peer] = crew();
  assert.equal(host.pocket.toss(), false);
  assert.ok(host.pocket.collect(a.id));
  assert.ok(host.pocket.toss());
  assert.equal(host.pocket.count(), 0);
  host.game.sound(stone); host.game.sound(stone);
  host.game.tick(100, true);
  assert.deepEqual(host.frames.at(-1).sounds, [stone]);
  assert.ok(peer.pocket.taken(a.id));
  assert.equal(peer.pocket.count(), 0);
});

test('a lost guest input returns the prompt without granting a free pebble', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const [host, peer] = crew();
  peer.miss = true;
  assert.ok(peer.pocket.collect(b.id));
  assert.ok(peer.pocket.taken(b.id));
  assert.equal(peer.pocket.count(), 0);
  now = 2800;
  host.game.tick(now, true);
  assert.equal(peer.pocket.taken(b.id), false);
  peer.miss = false;
  assert.ok(peer.pocket.collect(b.id));
  host.game.tick(now + 100, true);
  assert.equal(peer.pocket.count(), 1);
});
