import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { createArrival } = await import('../../game/ui/arrival.ts');
const { defaults } = await import('../../game/core/settings.ts');

function fixture(t, guest, ready=true) {
  const element=()=>({children:[],append(...list){this.children.push(...list);},appendChild(o){this.append(o);}});
  const buttons = [{disabled:true},{disabled:true}], status = {}, link = { hidden: true };
  const help=element(),start=element(),load=element();
  const page = {...element(),querySelector:k=>k==='.sl-loading'?load:null};
  const panel = {
    classList:new Set(),setAttribute(){},remove(){},querySelectorAll:s=>s==='button'?buttons:[],
    querySelector:k=>({input:link,output:status,small:help,'.sl-start':start})[k]??null,
  };
  const globals = {
    matchMedia:()=>({matches:false}),
    document:{head:page,createElement:name=>name==='section'?panel:element()},
    navigator:{userActivation:{isActive:true}},
  };
  for(const [name,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>{ if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]; });
  }
  let entered=0,attempts=0;
  const party={
    guest,online:false,ids:['local','p0000000000000002'],
    url:'http://127.0.0.1:5173/?seed=2#room=test',
    async connect(){ attempts++;party.online=true; },
  };
  const ui=createArrival(page,party,defaults(),()=>{entered++;});
  if(ready)ui.ready();
  t.after(()=>ui.dispose());
  return {ui,party,panel,play:buttons[0],host:buttons[1],status,link,help,start,load,get entered(){return entered;},get attempts(){return attempts;}};
}

test('desktop controls and loading state remain visible until both actions are ready',t=>{
  const f=fixture(t,false,false);
  assert.equal(f.start.children[0],f.load);
  assert.equal(f.play.id,'start-run');assert.equal(f.host.id,'room-action');
  assert.ok(f.play.disabled&&f.host.disabled);
  assert.equal(f.panel.classList.has('sl-ready'),false);
  assert.deepEqual(f.help.children.map(pair=>pair.children[0].textContent),['WASD','E','Control left','Tab']);
  assert.ok(f.help.children.some(pair=>/crouch/i.test(pair.children[1])));
  f.ui.ready();
  assert.ok(f.panel.classList.has('sl-ready'));
  assert.equal(f.play.disabled,false);assert.equal(f.host.disabled,false);
  assert.equal(f.attempts,0);
});

test('rejoining reuses the already loaded scene, and a timed-out gesture gets a fresh entry button', async t=>{
  const f=fixture(t,true);
  await f.play.onclick();
  assert.equal(f.attempts,1);assert.equal(f.entered,1);
  f.party.online=false;f.ui.disconnected('Connection lost');
  assert.equal(f.panel.hidden,false);assert.match(f.play.textContent,/Rejoin/);
  navigator.userActivation.isActive=false;
  await f.play.onclick();
  assert.equal(f.attempts,2);assert.equal(f.entered,1);
  assert.match(f.play.textContent,/Enter/);
  navigator.userActivation.isActive=true;
  await f.play.onclick();
  assert.equal(f.attempts,2);assert.equal(f.entered,2);
  assert.equal(f.panel.hidden,true);
});

test('loopback links are labelled for local testing and cleared on disconnect', async t=>{
  const f=fixture(t,false);
  await f.host.onclick();
  assert.equal(f.link.value,f.party.url);assert.match(f.status.textContent,/computer only/);
  f.party.online=false;f.ui.disconnected('Room closed');
  assert.equal(f.link.value,'');assert.equal(f.link.hidden,true);
  assert.equal(f.host.disabled,false);
  await f.play.onclick();
  assert.equal(f.attempts,1);
  assert.equal(f.entered,1);
});

test('a late handshake cannot enter a disposed game',async t=>{
  const f=fixture(t,true);
  const started=f.play.onclick();
  f.ui.dispose();
  await started;
  assert.equal(f.entered,0);
});
