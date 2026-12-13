import '../../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { salvage } = await import('../../../game/sim/run/salvage.ts');
const { kitSites } = await import('../../../game/sim/run/first-aid.ts');
const { initialState, applyAction } = await import('../../../game/sim/objectives/objectives.ts');

const near = ['trailhead-board', 'watertower', 'ruin', 'pumphouse'];
const far = ['logging-camp', 'well', 'graves', 'shrine'];
const places = [...near, ...far].map((id, i) => ({ id, asset: id, x: i * 18, z: i * 12 }));

test('one pouch per half, always in a spare case, independent of object order', () => {
  const layouts = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    const items = salvage(places, seed), sites = kitSites(items);
    assert.deepEqual(kitSites(Object.fromEntries(Object.entries(items).reverse())), sites);
    assert.equal(sites.length, 2);
    assert.ok(near.includes(sites[0]) && far.includes(sites[1]));
    for (const item of Object.values(items)) assert.ok(!sites.includes(item.inCase));
    layouts.add(sites.join('/'));
  }
  assert.ok(layouts.size > 6);
});

test('host and late joiner agree after parts leave cases, move to new ground or get fitted', () => {
  let state = initialState(salvage(places, 1842));
  const sites = kitSites(state.items);
  const act = action => {
    const result = applyAction(state, { ...action, player: 'host' });
    assert.ok(!result.events.some(e => e.type === 'refused'));
    state = result.state;
    assert.deepEqual(kitSites(structuredClone(state.items)), sites);
  };
  for (const [part, item] of Object.entries(state.items)) {
    act({ type: 'search', site: item.inCase });
    act({ type: 'pickup', item: part });
    act({ type: 'drop', at: { x: 10, y: 1, z: 17 } });
    act({ type: 'pickup', item: part });
    act({ type: 'fit', part });
  }
  assert.ok(Object.values(state.items).every(item => !item.inCase && item.status === 'used'));
  assert.deepEqual(kitSites({ ...state.items, other: { kind: 'fuse', poiId: sites[0] } }), sites);
});

test('no cases in a classic run, and two distinct spares if the first half is full', () => {
  assert.deepEqual(kitSites(initialState().items), []);
  const crowded = Object.fromEntries(['patch', 'cord', 'wheel', 'belt'].map((kind, i) =>
    [kind, { kind, poiId: near[i], inCase: near[i] }]));
  const sites = kitSites(crowded);
  assert.equal(new Set(sites).size, 2);
  assert.ok(sites.every(site => far.includes(site)));
});
