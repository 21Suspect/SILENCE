import '../helpers/register-ts-hooks.mjs';import test from 'node:test';import assert from 'node:assert/strict';const{defaults,bindKey,readSettings,volumeGain,volumeKeys}=await import('../../game/core/settings.ts');
test('rebinding swaps conflicts and reserves menu keys',()=>{const s=defaults();assert.ok(bindKey(s,'forward','KeyS'));assert.equal(s.bindings.forward,'KeyS');assert.equal(s.bindings.back,'KeyW');assert.equal(bindKey(s,'forward','Escape'),false);assert.equal(bindKey(s,'forward','F2'),false);});
test('saved settings validate malformed preferences and round-trip bindings',()=>{assert.deepEqual(readSettings('{'),defaults());const s=defaults();s.quality='low';s.sensitivity=1.5;bindKey(s,'forward','ArrowUp');assert.deepEqual(readSettings(JSON.stringify(s)),s);assert.equal(readSettings('{"sensitivity":900,"quality":"bad"}').sensitivity,2.5);const corrupt=defaults();corrupt.bindings.back='KeyW';assert.deepEqual(readSettings(JSON.stringify(corrupt)).bindings,defaults().bindings);});

test('custom graphics survive reload and invalid GPU settings use supported defaults',()=>{const s=defaults();Object.assign(s,{quality:'custom',resolution:1440,shadows:1024,fog:.5,reflections:256,aa:0,anisotropy:2,fov:82,perfOverlay:true});assert.deepEqual(readSettings(JSON.stringify(s)),s);const invalid=readSettings(JSON.stringify({resolution:900,fov:1,shadows:8192,aa:8,anisotropy:3,fog:0,perfOverlay:'yes'}));assert.equal(invalid.resolution,-1);assert.equal(invalid.fov,55);assert.equal(invalid.perfOverlay,false);for(const key of ['shadows','aa','anisotropy','fog'])assert.equal(invalid[key],defaults()[key]);});

test('the resolution is the player\'s choice: Auto by default, Native kept as 0, and the old automatic preset becomes High',()=>{assert.equal(defaults().resolution,-1);assert.equal(defaults().quality,'high');assert.equal(defaults().perfOverlay,false);assert.equal(readSettings('{"resolution":0}').resolution,0);for(const r of [720,1440])assert.equal(readSettings(JSON.stringify({resolution:r})).resolution,r);for(const r of [-1,720,1080,1440,0])assert.equal(readSettings(JSON.stringify({settingsVersion:2,resolution:r})).resolution,r);const old=readSettings('{"quality":"auto","renderScale":60}');assert.equal(old.quality,'high');assert.equal('renderScale' in old,false);});

test('a save from before Auto holds 1080 only because it was the default, so it moves to Auto; a 1080p picked since stays',()=>{assert.equal(readSettings('{"resolution":1080,"frameCap":120}').resolution,-1);assert.equal(readSettings('{"resolution":1080,"frameCap":120}').frameCap,120);assert.equal(readSettings('{"settingsVersion":2,"resolution":1080}').resolution,1080);const s=defaults();s.resolution=1080;assert.equal(readSettings(JSON.stringify(s)).resolution,1080);});

test('old binding saves preserve custom keys when adding the drop action',()=>{const old=defaults();delete old.bindings.drop;old.bindings.forward='KeyQ';const migrated=readSettings(JSON.stringify(old));assert.equal(migrated.bindings.forward,'KeyQ');assert.equal(migrated.bindings.drop,'KeyG');assert.equal(new Set(Object.values(migrated.bindings)).size,Object.keys(defaults().bindings).length);});

test('volume sliders default to the game\'s own mix, so existing players hear no change',()=>{for(const key of volumeKeys)assert.equal(defaults()[key],100);const old=defaults();for(const key of volumeKeys)delete old[key];const migrated=readSettings(JSON.stringify(old));for(const key of volumeKeys)assert.equal(migrated[key],100);assert.equal(readSettings('{"fov":80}').masterVolume,100);});

test('saved volumes round-trip and malformed ones are clamped or ignored',()=>{const s=defaults();Object.assign(s,{masterVolume:60,ambienceVolume:0,creatureVolume:35});assert.deepEqual(readSettings(JSON.stringify(s)),s);const bad=readSettings(JSON.stringify({masterVolume:250,ambienceVolume:-20,creatureVolume:'loud'}));assert.equal(bad.masterVolume,100);assert.equal(bad.ambienceVolume,0);assert.equal(bad.creatureVolume,100);assert.equal(readSettings('{"masterVolume":42.6}').masterVolume,43);});

test('volume curve is silent at 0, untouched at 100, perceptual in between, and monotonic',()=>{assert.equal(volumeGain(0),0);assert.equal(volumeGain(100),1);assert.equal(volumeGain(50),.25);assert.equal(volumeGain(-5),0);assert.equal(volumeGain(140),1);let last=-1;for(let v=0;v<=100;v+=5){const g=volumeGain(v);assert.ok(g>last);last=g;}});

test('the objective hint is on by default, including for saves from before it existed',()=>{assert.equal(defaults().objectiveHints,true);const old=defaults();delete old.objectiveHints;assert.equal(readSettings(JSON.stringify(old)).objectiveHints,true);assert.equal(readSettings('{"fov":80}').objectiveHints,true);assert.equal(readSettings(null).objectiveHints,true);assert.equal(readSettings('{').objectiveHints,true);});

test('turning the objective hint off survives a reload, and only a real boolean counts',()=>{const s=defaults();s.objectiveHints=false;assert.equal(readSettings(JSON.stringify(s)).objectiveHints,false);assert.deepEqual(readSettings(JSON.stringify(s)),s);s.objectiveHints=true;assert.deepEqual(readSettings(JSON.stringify(s)),s);for(const bad of ['false',0,1,null,'no',[],{}])assert.equal(readSettings(JSON.stringify({objectiveHints:bad})).objectiveHints,true,JSON.stringify(bad));assert.equal(readSettings('{"objectiveHints":false,"fov":80}').fov,80);});

test('the objective key is a rebindable action now, and rebinding it does not disturb the hint setting',()=>{assert.equal(defaults().bindings.hints,'KeyO');const s=defaults();s.objectiveHints=false;bindKey(s,'hints','KeyH');assert.equal(s.objectiveHints,false);assert.equal(s.bindings.hints,'KeyH');bindKey(s,'forward','ArrowUp');assert.equal(s.objectiveHints,false);assert.equal(readSettings(JSON.stringify(s)).bindings.forward,'ArrowUp');assert.equal(readSettings(JSON.stringify(s)).bindings.hints,'KeyH');});

test('the frame rate limit defaults to the display refresh, keeps 60, 120 or off, and ignores anything else', async () => {
  const { readSettings, defaults } = await import('../../game/core/settings.ts');
  assert.equal(defaults().frameCap, 0);
  for (const cap of [0, 60, 120]) assert.equal(readSettings(JSON.stringify({ frameCap: cap })).frameCap, cap);
  for (const bad of [30, 144, -1, 'fast', null]) assert.equal(readSettings(JSON.stringify({ frameCap: bad })).frameCap, 0);
});

test('ambient occlusion defaults to high, keeps off, medium or high, and ignores anything else', async () => {
  const { readSettings, defaults } = await import('../../game/core/settings.ts');
  assert.equal(defaults().ambientOcclusion, 2);
  assert.equal(readSettings('{"fov":80}').ambientOcclusion, 2);
  for (const level of [0, 1, 2]) assert.equal(readSettings(JSON.stringify({ ambientOcclusion: level })).ambientOcclusion, level);
  for (const bad of [3, -1, '2', null, true, 1.5]) assert.equal(readSettings(JSON.stringify({ ambientOcclusion: bad })).ambientOcclusion, 2);
});

test('holding the breath is on C, and an old save without it gets C (or another free key) with every key still distinct',()=>{assert.equal(defaults().bindings.breath,'KeyC');const old=defaults();delete old.bindings.breath;const m=readSettings(JSON.stringify(old));assert.equal(m.bindings.breath,'KeyC');assert.equal(new Set(Object.values(m.bindings)).size,Object.keys(defaults().bindings).length);old.bindings.forward='KeyC';const clash=readSettings(JSON.stringify(old));assert.notEqual(clash.bindings.breath,'KeyC');assert.equal(new Set(Object.values(clash.bindings)).size,Object.keys(defaults().bindings).length);});
test('a save from before the breath moved off B follows it to C, unless C is taken; a B chosen since is kept',()=>{
  const before=defaults();before.settingsVersion=2;before.bindings.breath='KeyB';
  assert.equal(readSettings(JSON.stringify(before)).bindings.breath,'KeyC');
  assert.equal(readSettings(JSON.stringify(before)).settingsVersion,3);
  const kept=readSettings(JSON.stringify(before));assert.equal(new Set(Object.values(kept.bindings)).size,Object.keys(defaults().bindings).length);
  const taken=defaults();taken.settingsVersion=2;taken.bindings.breath='KeyB';taken.bindings.crouch='KeyC';
  assert.equal(readSettings(JSON.stringify(taken)).bindings.breath,'KeyB');
  const other=defaults();other.settingsVersion=2;other.bindings.breath='KeyV';
  assert.equal(readSettings(JSON.stringify(other)).bindings.breath,'KeyV');
  const chosen=defaults();bindKey(chosen,'breath','KeyB');assert.equal(chosen.settingsVersion,3);
  assert.equal(readSettings(JSON.stringify(chosen)).bindings.breath,'KeyB');
  const unversioned=JSON.parse(JSON.stringify(before));delete unversioned.settingsVersion;
  assert.equal(readSettings(JSON.stringify(unversioned)).bindings.breath,'KeyC');
});
test('the bicycle bell is on Z, and an old save without it gets Z (or another free key) with every key still distinct',()=>{assert.equal(defaults().bindings.bell,'KeyZ');const old=defaults();delete old.bindings.bell;const m=readSettings(JSON.stringify(old));assert.equal(m.bindings.bell,'KeyZ');old.bindings.forward='KeyZ';const clash=readSettings(JSON.stringify(old));assert.notEqual(clash.bindings.bell,'KeyZ');assert.equal(new Set(Object.values(clash.bindings)).size,Object.keys(defaults().bindings).length);});
test('the map is on Tab, the pack on I and the objective on O, Tab can be bound, and every default key is distinct',()=>{
  const d=defaults().bindings;assert.equal(d.map,'Tab');assert.equal(d.pack,'KeyI');assert.equal(d.hints,'KeyO');
  assert.equal(new Set(Object.values(d)).size,Object.keys(d).length);
  const s=defaults();assert.ok(bindKey(s,'forward','Tab'));assert.equal(s.bindings.forward,'Tab');assert.equal(s.bindings.map,'KeyW','a taken key swaps');
  assert.equal(bindKey(s,'forward','CapsLock'),false);assert.equal(bindKey(s,'forward','Escape'),false);
});
test('a save from before the map moved follows it from M to Tab, and gets the pack and objective keys without disturbing any other',()=>{
  const old=defaults();old.settingsVersion=2;old.bindings.map='KeyM';delete old.bindings.pack;delete old.bindings.hints;old.bindings.forward='ArrowUp';
  const m=readSettings(JSON.stringify(old));
  assert.equal(m.bindings.map,'Tab');assert.equal(m.bindings.pack,'KeyI');assert.equal(m.bindings.hints,'KeyO');assert.equal(m.bindings.forward,'ArrowUp');
  assert.equal(new Set(Object.values(m.bindings)).size,Object.keys(defaults().bindings).length);
  const kept=defaults();kept.settingsVersion=2;kept.bindings.map='KeyN';assert.equal(readSettings(JSON.stringify(kept)).bindings.map,'KeyN');
  const taken=defaults();taken.settingsVersion=2;taken.bindings.map='KeyM';taken.bindings.lure='Tab';
  assert.equal(readSettings(JSON.stringify(taken)).bindings.map,'KeyM','Tab was already in use');
  const chosen=defaults();bindKey(chosen,'map','KeyM');assert.equal(readSettings(JSON.stringify(chosen)).bindings.map,'KeyM','an M chosen at the new version stays');
  // A player who had bound I or O to something else before they were actions keeps that, and the pack and objective take free keys.
  const clash=defaults();clash.settingsVersion=2;delete clash.bindings.pack;delete clash.bindings.hints;clash.bindings.lure='KeyI';clash.bindings.ping='KeyO';
  const c=readSettings(JSON.stringify(clash));assert.equal(c.bindings.lure,'KeyI');assert.equal(c.bindings.ping,'KeyO');
  assert.notEqual(c.bindings.pack,'KeyI');assert.notEqual(c.bindings.hints,'KeyO');assert.equal(new Set(Object.values(c.bindings)).size,Object.keys(defaults().bindings).length);
});
