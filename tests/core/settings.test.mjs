import '../helpers/register-ts-hooks.mjs';import test from 'node:test';import assert from 'node:assert/strict';const{defaults,bindKey,actionKeys,readSettings,volumeGain,volumeKeys}=await import('../../game/core/settings.ts');
test('rebinding swaps conflicts and reserves menu keys',()=>{const s=defaults();assert.ok(bindKey(s,'forward','KeyS'));assert.equal(s.bindings.forward,'KeyS');assert.equal(s.bindings.back,'KeyW');assert.equal(bindKey(s,'forward','Escape'),false);assert.equal(bindKey(s,'forward','F2'),false);});
test('saved settings validate malformed preferences and round-trip bindings',()=>{assert.deepEqual(readSettings('{'),defaults());const s=defaults();s.quality='low';s.sensitivity=1.5;bindKey(s,'forward','ArrowUp');assert.deepEqual(readSettings(JSON.stringify(s)),s);assert.equal(readSettings('{"sensitivity":900,"quality":"bad"}').sensitivity,2.5);const corrupt=defaults();corrupt.bindings.back='KeyW';assert.deepEqual(readSettings(JSON.stringify(corrupt)).bindings,defaults().bindings);});

test('custom graphics survive reload and invalid GPU settings use supported defaults',()=>{const s=defaults();Object.assign(s,{quality:'custom',resolution:1440,shadows:1024,fog:.5,reflections:256,aa:0,anisotropy:2,fov:82,perfOverlay:true});assert.deepEqual(readSettings(JSON.stringify(s)),s);const invalid=readSettings(JSON.stringify({resolution:900,fov:1,shadows:8192,aa:8,anisotropy:3,fog:0,perfOverlay:'yes'}));assert.equal(invalid.resolution,-1);assert.equal(invalid.fov,55);assert.equal(invalid.perfOverlay,false);for(const key of ['shadows','aa','anisotropy','fog'])assert.equal(invalid[key],defaults()[key]);});

test('the resolution is the player\'s choice: Auto by default, Native kept as 0, and the old automatic preset is Automatic again',()=>{assert.equal(defaults().resolution,-1);assert.equal(defaults().quality,'auto');assert.equal(defaults().perfOverlay,false);assert.equal(readSettings('{"resolution":0}').resolution,0);for(const r of [720,1440])assert.equal(readSettings(JSON.stringify({resolution:r})).resolution,r);for(const r of [-1,720,1080,1440,0])assert.equal(readSettings(JSON.stringify({settingsVersion:2,resolution:r})).resolution,r);const old=readSettings('{"quality":"auto","renderScale":60}');assert.equal(old.quality,'auto');assert.equal('renderScale' in old,false);});

test('a save from before Auto holds 1080 only because it was the default, so it moves to Auto; a 1080p picked since stays',()=>{assert.equal(readSettings('{"resolution":1080,"frameCap":120}').resolution,-1);assert.equal(readSettings('{"resolution":1080,"frameCap":120}').frameCap,120);assert.equal(readSettings('{"settingsVersion":2,"resolution":1080}').resolution,1080);const s=defaults();s.resolution=1080;assert.equal(readSettings(JSON.stringify(s)).resolution,1080);});

test('old binding saves preserve custom keys when adding the drop action',()=>{const old=defaults();delete old.bindings.drop;delete old.bindings.flare;old.bindings.forward='KeyQ';const migrated=readSettings(JSON.stringify(old));assert.equal(migrated.bindings.forward,'KeyQ');assert.equal(migrated.bindings.drop,'KeyG');assert.equal(new Set(Object.values(migrated.bindings)).size,Object.keys(defaults().bindings).length);});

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

test('old saves discard the retired breath key and keep custom movement keys',()=>{
  const old=defaults();old.bindings.breath='KeyC';old.bindings.crouch='KeyV';
  const restored=readSettings(JSON.stringify(old));
  assert.equal(restored.bindings.crouch,'KeyV');
  assert.ok(!('breath' in restored.bindings));
  bindKey(restored,'crouch','KeyC');
  assert.equal(restored.bindings.crouch,'KeyC');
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
test('the flare is on G, rebindable beside the pebble, and saves from before it keep their keys',()=>{
  assert.equal(defaults().bindings.flare,'KeyG');
  const old=defaults();delete old.bindings.flare;old.bindings.lure='KeyH';
  const m=readSettings(JSON.stringify(old));
  assert.equal(m.bindings.flare,'KeyG');assert.equal(m.bindings.lure,'KeyH');assert.equal(m.bindings.drop,'KeyQ');
  old.bindings.ping='KeyG';
  const clash=readSettings(JSON.stringify(old));
  assert.equal(clash.bindings.ping,'KeyG','a key already in use stays where the player put it');
  assert.notEqual(clash.bindings.flare,'KeyG');
  assert.equal(new Set(Object.values(clash.bindings)).size,Object.keys(defaults().bindings).length);
  const s=defaults();assert.ok(bindKey(s,'flare','KeyH'));assert.equal(readSettings(JSON.stringify(s)).bindings.flare,'KeyH');
});

test('the compass strip is on by default, including for saves from before it existed, and staying off survives a reload',()=>{assert.equal(defaults().compass,true);const old=defaults();delete old.compass;assert.equal(readSettings(JSON.stringify(old)).compass,true);const off=defaults();off.compass=false;assert.equal(readSettings(JSON.stringify(off)).compass,false);assert.equal(readSettings('{"compass":"no"}').compass,true);});

test('crouch is on C, and toggle crouch, raw mouse and inverted look start off, on and off and survive a reload',()=>{
  const d=defaults();
  assert.equal(d.bindings.crouch,'KeyC');assert.equal(d.crouchToggle,false);assert.equal(d.rawMouse,true);assert.equal(d.invertY,false);assert.equal(d.settingsVersion,5);
  const s=defaults();Object.assign(s,{crouchToggle:true,rawMouse:false,invertY:true});
  assert.deepEqual(readSettings(JSON.stringify(s)),s);
  const bad=readSettings('{"crouchToggle":"yes","rawMouse":0,"invertY":1}');
  assert.equal(bad.crouchToggle,false);assert.equal(bad.rawMouse,true);assert.equal(bad.invertY,false);
});

test('a save with crouch on Control moves it to C where C is free, and keeps it where C is taken or it was chosen since',()=>{
  const saved=(version,change)=>{const s=defaults();s.settingsVersion=version;s.bindings.crouch='ControlLeft';change?.(s);return readSettings(JSON.stringify(s));};
  const moved=saved(3);
  assert.equal(moved.bindings.crouch,'KeyC');assert.equal(moved.settingsVersion,5);
  assert.equal(new Set(Object.values(moved.bindings)).size,Object.keys(defaults().bindings).length);
  const taken=saved(3,s=>{s.bindings.lure='KeyC';});
  assert.equal(taken.bindings.crouch,'ControlLeft');assert.equal(taken.bindings.lure,'KeyC');
  assert.equal(saved(4).bindings.crouch,'ControlLeft','chosen at the new version, it stays');
  // Versions older than the map's move, and saves with none, move too; another crouch key is left alone.
  assert.equal(saved(undefined).bindings.crouch,'KeyC');
  assert.equal(saved(3,s=>{s.bindings.crouch='KeyV';}).bindings.crouch,'KeyV');
  // A save missing a newer action still gets a free key for it after crouch has taken C.
  const old=saved(2,s=>{delete s.bindings.flare;});
  assert.equal(old.bindings.crouch,'KeyC');assert.equal(old.bindings.flare,'KeyG');
});

test('Control still crouches beside the bound key while nothing else is on it',()=>{
  const s=defaults();
  assert.deepEqual(actionKeys(s.bindings,'crouch'),['KeyC','ControlLeft','ControlRight']);
  assert.deepEqual(actionKeys(s.bindings,'forward'),['KeyW']);
  assert.deepEqual(actionKeys(s.bindings,'sprint'),['ShiftLeft','ShiftRight']);
  bindKey(s,'lure','ControlRight');
  assert.deepEqual(actionKeys(s.bindings,'crouch'),['KeyC','ControlLeft']);
  bindKey(s,'lure','ControlLeft');
  assert.deepEqual(actionKeys(s.bindings,'crouch'),['KeyC'],'the left one answers to the right one too');
  assert.deepEqual(actionKeys(s.bindings,'lure'),['ControlLeft','ControlRight']);
  const c=defaults();bindKey(c,'crouch','ControlLeft');
  assert.deepEqual(actionKeys(c.bindings,'crouch'),['ControlLeft','ControlRight']);
});

test('the lens flare is on by default, including for saves from before it existed, and staying off survives a reload',()=>{assert.equal(defaults().lensFlare,true);const old=defaults();delete old.lensFlare;assert.equal(readSettings(JSON.stringify(old)).lensFlare,true);const off=defaults();off.lensFlare=false;assert.equal(readSettings(JSON.stringify(off)).lensFlare,false);assert.equal(readSettings('{"lensFlare":"no"}').lensFlare,true);});

test('Automatic is the default, and takes over from a High saved before version 5, when High was the default anyway',()=>{
  assert.equal(readSettings(null).quality,'auto');
  for(const version of [undefined,2,4])assert.equal(readSettings(JSON.stringify({settingsVersion:version,quality:'high'})).quality,'auto');
  for(const quality of ['low','medium','custom'])assert.equal(readSettings(JSON.stringify({settingsVersion:4,quality})).quality,quality);
  for(const quality of ['auto','low','medium','high','ultra','custom'])assert.equal(readSettings(JSON.stringify({settingsVersion:5,quality})).quality,quality);
});

test('a hand-set picture from an older save gets the newer settings from the level it is nearest to, else High',()=>{
  const custom=values=>readSettings(JSON.stringify({settingsVersion:4,quality:'custom',...values}));
  const low={shadows:1024,shadowRate:30,waterDetail:0,reflections:256,fog:.5,ambientOcclusion:0,aa:1,anisotropy:4};
  assert.deepEqual([custom(low).groundDetail,custom(low).forestDetail,custom(low).shadowRate],[0,0,30]);
  const medium=custom({shadows:2048,waterDetail:1,reflections:512,fog:.75,ambientOcclusion:1,aa:2,anisotropy:16});
  assert.deepEqual([medium.groundDetail,medium.forestDetail,medium.anisotropy],[1,1,16]);
  for(const values of [{},{shadows:'many',fog:7}])assert.deepEqual([custom(values).groundDetail,custom(values).forestDetail],[2,2]);
  const kept=readSettings(JSON.stringify({settingsVersion:5,quality:'custom',...low,groundDetail:2,forestDetail:3,reflections:1024}));
  assert.deepEqual([kept.groundDetail,kept.forestDetail,kept.reflections],[2,3,1024]);
  const bad=readSettings(JSON.stringify({settingsVersion:5,quality:'custom',groundDetail:5,forestDetail:'far'}));
  assert.deepEqual([bad.groundDetail,bad.forestDetail],[2,2]);
});

test('no save crashes the game',()=>{
  for(const value of ['','{','5','"x"','true','[]','{}','[1,2]','{"quality":{}}','{"quality":null,"shadows":[4096]}','{"bindings":5}','{"bindings":"abc"}','{"bindings":{"forward":{}}}','{"__proto__":{"quality":"low"}}']){
    const read=readSettings(value);
    assert.equal(read.settingsVersion,5,value);
    assert.ok(['auto','low','medium','high','ultra','custom'].includes(read.quality),value);
    assert.ok(Number.isFinite(read.shadows)&&Number.isFinite(read.groundDetail),value);
  }
});
