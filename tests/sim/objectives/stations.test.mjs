import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { applyAction, initialState, draining } = await import('../../../game/sim/objectives/objectives.ts');
const { stationStep } = await import('../../../game/sim/objectives/stations.ts');
const { goal } = await import('../../../game/sim/objectives/guide.ts');
const { salvage } = await import('../../../game/sim/run/salvage.ts');

const sites = ['ruin', 'hunter-camp', 'well', 'logging-camp', 'watertower'].map((id, i) => ({ id, asset: id, x: i * 75, z: 50, yaw: .45 }));
function play(route, seed, pack, at) {
  let s = initialState({ ...salvage(sites, seed), 'backpack-cabin': { kind: 'backpack', poi: 'cabin', status: 'world' } });
  let player = at;
  const apply = a => {
    const result = applyAction(s, { player: 'local', ...a });
    assert.ok(!result.events.some(e => e.type === 'refused'), JSON.stringify({ a, events: result.events }));
    s = result.state;
  };
  if (pack) apply({ type: 'pickup', item: 'backpack-cabin' });
  apply({ type: 'read-board' });
  const targets = { 'exit:pump': { x: 0, z: -310 }, 'exit:stern': { x: -145, z: -352 }, 'exit:gallery': { x: 38, z: 340 } };
  const locate = id => targets[id] ?? s.items[id.slice(7)]?.at;
  let t = 21;
  apply({ type: 'time', hours: t });
  for (let i = 0; i < 20 && s.phase !== 'escaped'; i++) {
    const g = goal({ state: s, me: 'local', route, torch: true, player, briefed: true, locate, place: id => id });
    assert.ok(g.target, g.title);
    player = g.target;
    if (g.id.startsWith('pickup:')) {
      const item = g.id.slice(7), site = s.items[item].inCase;
      if (site && !s.searched?.includes(site)) apply({ type: 'search', site });
      apply({ type: 'pickup', item });
    }
    else {
      const station = g.id.slice(5);
      const { work, label } = stationStep(s, station, 'local');
      if (!work) {
        if (draining(s) && station === 'gallery') t = s.repairs.drainedAt;
        else assert.equal(label, 'Starter rewinding');
      } else {
        assert.ok(work.seconds > 0);
        apply(work.action);
      }
    }
    t += .015;
    apply({ type: 'time', hours: t });
  }
  assert.equal(s.repairs.exit, route, JSON.stringify(s.repairs));
}

for (const route of ['boat', 'mine']) test(route + ' directions and station prompts reach the ending with or without a backpack', () => {
  for (const seed of [1, 2, 3, 4, 7741]) for (const pack of [true, false]) for (const start of [{ x: 0, z: 0 }, { x: 310, z: 0 }]) play(route, seed, pack, start);
});
