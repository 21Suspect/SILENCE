import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.location = { search: '?world-v2&seed=7741' };
const { createPartyGame } = await import('../../game/core/party-game.ts');
const { initialState } = await import('../../game/sim/objectives/objectives.ts');
const { HIDE_SITES } = await import('../../game/sim/world/world-layout.ts');
const [a, b] = HIDE_SITES, one = 'p1234567890abcdef', two = 'pfedcba0987654321';
const at = (site, o = {}) => ({ x: site.enter.x, y: 0, z: site.enter.z, yaw: 0, pitch: 0, ...o });

function crew() {
  const ids = ['local', one, two], actors = new Map();
  let host;
  function actor(me) {
    const client = { pose: at(a), wake: 0, frames: [], heard: [] };
    let state = initialState();
    client.game = createPartyGame({
      me, ids, guest: me !== 'local', hosting: me === 'local', online: true,
      listen: handlers => { client.handlers = handlers; },
      world(frame) {
        client.frames.push(structuredClone(frame));
        for (const [id, peer] of actors) if (id !== 'local') peer.handlers.world(structuredClone(frame));
        return true;
      },
      input(data) { host.handlers.input(me, structuredClone(data)); return true; },
    }, {
      get objectiveState() { return state; },
      objectives: { setState(s) { state = s; }, subscribe() {}, emit() {} },
      interaction: { position: () => undefined }, doors: { list: () => [] },
    }, {
      roster() {}, receive() {}, note() {}, remoteSound() {},
      heard: n => client.heard.push(n), pose: () => client.pose,
      incapacitatedAt: id => client.down === id ? client.pose : undefined,
      host: () => ({ run: { day: 1, status: 'running' }, body: {}, hours: 23, elapsed: 0, wake: client.wake }),
    });
    client.handlers.roster(ids);
    actors.set(me, client);
    return client;
  }
  host = actor('local');
  const guests = [actor(one), actor(two)];
  host.game.tick(0, true);
  for (const g of guests) g.game.tick(0, true);
  return [host, ...guests];
}

test('the host gives a hide to one hiker, and the guests learn who has it', () => {
  const [host, first, second] = crew();
  assert.ok(first.game.hides.enter(a.id));
  assert.equal(host.game.hides.who(a.id), one);
  second.game.hides.enter(a.id);
  assert.equal(host.game.hides.who(a.id), one, 'the first keeps it');
  host.game.tick(100, true);
  assert.equal(second.game.hides.who(a.id), one);
  assert.ok(second.game.hides.refused(a.id), 'pushed out');
  assert.ok(!first.game.hides.refused(a.id));
  assert.equal(second.game.hides.enter(a.id), false, 'not even asked');
  assert.equal(host.game.hides.enter(a.id), false);
  assert.ok(host.game.hides.enter(b.id));
  assert.deepEqual(host.game.hides.list(), [{ hiker: 'local', hide: b.id }, { hiker: one, hide: a.id }].sort((x, y) => x.hiker < y.hiker ? -1 : 1));
  first.game.hides.leave();
  host.game.tick(300, true);
  assert.equal(second.game.hides.who(a.id), undefined);
});

test('the host checks the way in, the bicycle and the hide, not the guest', () => {
  const [host] = crew();
  const ask = (pose, id = a.id) => host.handlers.input(one, { pose, wake: 0, hide: { kind: 'enter', id } });
  ask({ ...at(a), x: a.enter.x + 9 });
  ask(at(a, { bike: true }));
  ask(at(a), 'hide-nowhere');
  assert.equal(host.game.hides.list().length, 0);
  host.down = one; ask(at(a)); host.down = undefined;
  assert.equal(host.game.hides.who(a.id), undefined, 'a taken hiker hides nowhere');
  ask(at(a));
  assert.equal(host.game.hides.who(a.id), one);
});

test('being taken, a new dawn and leaving all empty it', () => {
  const [host, first] = crew();
  first.game.hides.enter(a.id);
  host.down = one;
  host.handlers.input(one, { pose: at(a), wake: 0 });
  assert.equal(host.game.hides.who(a.id), undefined, 'taken');
  host.down = undefined;
  first.game.hides.enter(a.id);
  host.wake = 1; host.game.tick(100, true);
  assert.equal(host.game.hides.who(a.id), undefined, 'dawn');
  host.game.hides.enter(b.id);
  host.game.hides.release('local');
  assert.equal(host.game.hides.who(b.id), undefined);
  host.handlers.input(one, { pose: at(a), wake: 1, hide: { kind: 'enter', id: a.id } });
  host.handlers.roster(['local', two]);
  assert.equal(host.game.hides.who(a.id), undefined, 'left the game');
});
