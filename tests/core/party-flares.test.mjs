import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '?seed=7741' };
const { createPartyGame } = await import('../../game/core/party-game.ts');
const { initialState } = await import('../../game/sim/objectives/objectives.ts');
const { flareSites } = await import('../../game/sim/world/flare-sites.ts');
const { surveyHeightAt } = await import('../../game/sim/world/world.ts');
const { NOISE } = await import('../../game/sim/noise/noise-scale.ts');
const [a, b, c] = flareSites(), guest = 'p1234567890abcdef';
const feet = ({ x, z }) => ({ x, z, y: surveyHeightAt(x, z), yaw: 0, pitch: -.3 });
const landing = (pose, d = 4) => ({ x: pose.x + d, y: pose.y + .03, z: pose.z, flight: .8 });

function crew() {
  const ids = ['local', guest];
  let host, peer;
  function actor(me) {
    const client = { pose: feet(a), heard: [], remote: [], echoed: [], picked: 0, frames: [], inputs: [], wake: 0 };
    let state = initialState();
    client.game = createPartyGame({
      me, ids, guest: me === guest, hosting: me === 'local', online: true,
      listen: handlers => { client.handlers = handlers; },
      world(frame) {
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
      objectives: { setState(s) { state = s; }, subscribe() {}, emit(e) { client.echoed.push(e); } },
      interaction: { position: () => undefined }, doors: { list: () => [] },
    }, {
      roster() {}, receive() {}, note() {}, remoteSound: n => client.remote.push(n),
      heard: n => client.heard.push(n), pose: () => client.pose,
      flarePicked: () => client.picked++,
      host: () => ({ run: { day: 1, status: 'running' }, body: {}, hours: 23, elapsed: 0, wake: client.wake }),
    });
    client.handlers.roster(ids);
    client.flares = client.game.flares;
    return client;
  }
  host = actor('local'); peer = actor(guest);
  host.game.tick(0, true); peer.game.tick(0, true);
  return [host, peer];
}

test('the host settles who takes a flare, from real sites and real reach, two to a hiker', () => {
  const [host, peer] = crew();
  const take = (id, pose, wake = 0) => host.handlers.input(guest, { pose, wake, flare: { kind: 'take', id } });
  take('unknown', feet(a)); take(a.id, { ...feet(a), y: 80 }); take(a.id, { ...feet(a), x: 400 }); take(a.id, { ...feet(a), bike: true }); take(a.id, feet(a), 1);
  assert.ok(!host.flares.taken(a.id));
  assert.ok(peer.flares.collect(a.id));
  assert.ok(peer.flares.taken(a.id), 'gone from the guest\'s ground at once');
  assert.equal(peer.flares.count(), 0, 'not theirs until the host says');
  host.game.tick(100, true);
  assert.equal(peer.flares.count(), 1);
  assert.equal(peer.picked, 1);
  assert.equal(host.flares.collect(a.id), false);
  peer.pose = feet(b); assert.ok(peer.flares.collect(b.id)); host.game.tick(200, true);
  peer.pose = feet(c); assert.equal(peer.flares.collect(c.id), false, 'two at most');
  take(c.id, feet(c));
  assert.ok(!host.flares.taken(c.id), 'and the host holds them to it');
});

test('a guest\'s strike burns for everyone, and the host makes the noise of it', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const [host, peer] = crew();
  peer.flares.collect(a.id); host.game.tick(100, true);
  assert.ok(peer.flares.strike(landing(peer.pose)));
  assert.equal(peer.flares.count(), 0);
  assert.equal(peer.flares.burning.length, 1, 'it leaves the guest\'s hand at once');
  assert.equal(host.flares.burning.length, 1);
  assert.equal(host.flares.burning[0].by, guest);
  assert.deepEqual(host.heard, [{ source: 'flare', x: peer.pose.x, z: peer.pose.z, loudness: NOISE.flare, hiker: guest }]);
  assert.deepEqual(host.flares.rings().map(r => r.r), [7]);
  peer.game.sound({ source: 'flare', x: peer.pose.x, z: peer.pose.z, loudness: NOISE.flare });
  host.handlers.input(guest, { pose: peer.pose, wake: 0, sound: { source: 'flare', x: 0, z: 0, loudness: 5 } });
  assert.equal(host.heard.length, 1, 'no second noise, and none from a bare sound packet');
  host.game.tick(200, true); host.game.tick(300, true);
  assert.equal(peer.flares.burning.length, 1);
  assert.ok(peer.echoed.some(e => e.type === 'noise' && e.source === 'flare'), 'the striker is told their own noise');
});

test('the host refuses strikes that could not have happened', () => {
  const [host, peer] = crew();
  peer.flares.collect(a.id); host.game.tick(100, true);
  const strike = (over, data = {}) => host.handlers.input(guest, { pose: feet(a), wake: 0, ...data, flare: { kind: 'strike', id: a.id, ...landing(feet(a)), ...over } });
  strike({ x: feet(a).x + 60 }); strike({ y: NaN }); strike({ y: feet(a).y + 30 }); strike({ flight: 90 }); strike({ id: b.id });
  strike({}, { wake: 3 }); strike({}, { pose: { ...feet(a), bike: true } });
  assert.equal(host.flares.burning.length, 0);
  assert.equal(host.heard.length, 0);
  strike({});
  assert.equal(host.flares.burning.length, 1);
});

test('a late joiner sees it burning, unspent flares go back when a hiker leaves, and a new night is dark', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const [host, peer] = crew();
  peer.flares.collect(a.id); host.game.tick(100, true);
  peer.pose = feet(b); peer.flares.collect(b.id); host.game.tick(200, true);
  assert.ok(peer.flares.strike(landing(peer.pose)));
  host.flares.update(11); now = 500; host.game.tick(1000, true);
  const full = host.frames.at(-1).flares;
  assert.ok(full, 'a full snapshot carries them');
  const late = crew()[1];
  late.handlers.world({ ...structuredClone(host.frames.at(-1)) });
  assert.equal(late.flares.burning.length, 1);
  assert.ok(late.flares.burning[0].age >= 11);
  host.handlers.roster(['local']);
  assert.ok(!host.flares.taken(a.id) !== !host.flares.taken(b.id), 'the unstruck one is back; the burning one is spent');
  host.handlers.roster(['local', guest]);
  host.wake++; host.game.tick(2000, true);
  assert.equal(host.flares.burning.length, 0);
});

test('a lost request puts the flare back in the hand and on the ground', t => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const [host, peer] = crew();
  peer.miss = true;
  assert.ok(peer.flares.collect(a.id));
  now = 2800; host.game.tick(now, true);
  assert.equal(peer.flares.taken(a.id), false);
  peer.miss = false;
  assert.ok(peer.flares.collect(a.id)); host.game.tick(now + 100, true);
  peer.miss = true;
  assert.ok(peer.flares.strike(landing(peer.pose)));
  assert.equal(peer.flares.count(), 0);
  now = 6000; peer.miss = false; host.game.tick(now, true);
  assert.equal(peer.flares.count(), 1, 'the strike never reached the host');
  assert.equal(peer.flares.burning.length, 0);
});
