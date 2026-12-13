import '../helpers/register-ts-hooks.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { attachRelay } from '../../tools/coop/relay.mjs';
const { createCoop } = await import('../../game/core/coop.ts');
const { createPartyGame } = await import('../../game/core/party-game.ts');
const { applyAction, initialState } = await import('../../game/sim/objectives/objectives.ts');

// Exercise JSON, both halves of the transport, actual room membership and the reducer together.
// Only the view, poses and the positions of the prompts are fixtures.
test('a late joiner sees the winner of a pickup race and can retrieve their gear after a disconnect', {timeout:8000}, async t=>{
  const server=createServer(), relay=attachRelay(server,{origin:''});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const NativeSocket=globalThis.WebSocket, clients=[], changes=new EventEmitter(), wires=[];
  // Node's browser-compatible socket does not supply the Origin header.
  globalThis.WebSocket=class extends WebSocket { constructor(url) {super(url,{origin});wires.push(this);} };
  t.after(()=>{
    for(const c of clients)c.game.dispose();
    relay.dispose();server.close();globalThis.WebSocket=NativeSocket;delete globalThis.location;
  });
  const changed=()=>changes.emit('change');
  const until=async condition=>{while(!condition())await once(changes,'change');};
  const p={x:0,y:0,z:0,pitch:0,yaw:0,breath:false};
  const join=async url=>{
    globalThis.location=new URL(url);
    const channel=createCoop(7741);
    let state=initialState({cord:{kind:'cord',part:'cord',poi:'ruin',inCase:'ruin',bell:true,status:'world',at:{x:0,z:0}}});
    const listeners=new Set(), actions=[], events=[];
    const emit=e=>{events.push(e);for(const cb of listeners)cb(e);};
    const dispatch=action=>{
      actions.push(action);
      const result=applyAction(state,action);
      state=result.state;result.events.forEach(emit);changed();
    };
    const game=createPartyGame(channel,{
      get objectiveState(){return state;},
      objectives:{dispatch,emit,subscribe(cb){listeners.add(cb);return()=>listeners.delete(cb);},setState(s){state=s;}},
      interaction:{position:()=>p},doors:{list:()=>[]}
    },{
      pose:()=>p,host:()=>({run:{day:1},hours:7,elapsed:0,body:{x:20,z:30},wake:0,paused:false}),
      roster:changed,disconnected:changed,receive:changed,note(){},heard(){},remoteSound(){}
    });
    const c={game,channel,actions,events,get state(){return state;}};
    clients.push(c);
    assert.ok(!channel.online);
    await channel.connect();
    return c;
  };
  const host=await join(origin+'/game/?seed=7741&playtest&perf-off=shadowWarmup');
  const link=host.channel.url;
  assert.equal(new URL(link).search,'?seed=7741');
  assert.equal(new URL(link).pathname,'/game/');
  assert.match(new URL(link).hash,/^#room=[A-Za-z0-9_-]{16}$/);
  const a=await join(link), b=await join(link);
  await until(()=>host.channel.ids.length===3);
  host.game.tick(0,true);
  await until(()=>!a.game.waiting&&!b.game.waiting);
  for (const c of [a,b])c.game.submit({type:'search',site:'ruin'});
  await until(()=>host.actions.length===2);
  assert.deepEqual(host.state.searched,['ruin']);
  assert.equal(host.events.filter(e=>e.type==='case-opened').length,1);
  host.game.tick(100,true);
  await until(()=>a.state.searched&&b.state.searched);
  for (const c of [a,b])c.game.submit({type:'pickup',item:'cord',player:'local'});
  await until(()=>host.actions.length===4);
  const holder=host.state.items.cord.holder;
  const winner=[a,b].find(c=>c.channel.me===holder);
  assert.ok(winner);
  assert.equal(host.events.filter(e=>e.type==='picked-up').length,1);
  host.game.tick(200,true);
  await until(()=>a.state.items.cord.holder===holder&&b.state.items.cord.holder===holder);
  const late=await join(link);
  await until(()=>host.channel.ids.length===4);
  host.game.tick(300,true);
  await until(()=>!late.game.waiting);
  assert.equal(late.state.items.cord.holder,holder);
  assert.equal(late.channel.slot,3);
  assert.equal(host.channel.slotOf(late.channel.me),3);
  assert.deepEqual(late.state.searched,['ruin']);
  assert.equal(late.events.length,0);
  wires[clients.indexOf(winner)].close(4001,'Test reconnect');
  await until(()=>host.channel.ids.length===3&&!winner.channel.online);
  assert.equal(host.channel.slotOf(late.channel.me),3,'a teammate keeps their coat colour after a departure');
  assert.ok(winner.game.waiting);
  assert.equal(host.state.items.cord.bank,'chest');
  host.game.tick(400,true);
  await until(()=>late.state.items.cord.bank==='chest');
  late.game.submit({type:'withdraw',item:'cord',bank:'chest'});
  late.game.submit({type:'fit',part:'cord'});
  await until(()=>host.actions.length===6);
  assert.equal(host.state.repairs.cord,true);
  host.game.tick(500,true);
  await until(()=>late.state.repairs.cord);
  assert.equal(late.state.items.cord.status,'used');
  await winner.channel.connect();
  await until(()=>host.channel.ids.length===4);
  assert.ok(winner.game.waiting);
  host.game.tick(600,true);
  await until(()=>!winner.game.waiting);
  assert.equal(winner.channel.me,holder);
  assert.equal(late.channel.slot,3);
  assert.equal(new Set(host.channel.ids.map(host.channel.slotOf)).size,4);
  assert.equal(winner.state.items.cord.status,'used');
  assert.equal(winner.state.carrying[holder],undefined);
  assert.ok(winner.state.packs[holder].every(slot=>slot===null));
  host.game.dispose();
  await until(()=>!late.channel.online);
  assert.equal(relay.roomCount,0);
});

test('a closing or invalid connection never strands the lobby controls',async t=>{
  const original=globalThis.WebSocket,wires=[];
  class Socket {
    static OPEN=1;
    readyState=1;
    bufferedAmount=0;
    messages=[];
    constructor(){wires.push(this);}
    send(json){this.messages.push(JSON.parse(json));}
    close(){this.readyState=3;}
    roster(code,ids=['local']){this.onmessage({data:JSON.stringify({type:'roster',code,ids})});}
  }
  globalThis.WebSocket=Socket;
  t.after(()=>{globalThis.WebSocket=original;delete globalThis.location;});
  globalThis.location=new URL('https://game.example/#room=broken');
  await assert.rejects(createCoop(1).connect(),/invitation/);
  assert.equal(wires.length,0);
  globalThis.location=new URL('https://game.example/');
  const lobby=createCoop(1), stop=lobby.connect();
  lobby.dispose();
  await assert.rejects(stop,/Room closed/);
  assert.equal(lobby.online,false);
  await assert.rejects(lobby.connect(),/Room closed/);
  const channel=createCoop(1),bad=channel.connect();
  wires.at(-1).roster('invalid');
  await assert.rejects(bad,/Invalid room/);
  const retry=channel.connect(),ws=wires.at(-1);
  ws.roster('abcd1234abcd1234',['local','p0000000000000001']);
  await retry;
  wires.at(-2).onclose({reason:'Late close'});
  assert.ok(channel.online);
  ws.bufferedAmount=140000;
  assert.equal(channel.world({}),false);
  assert.equal(channel.world({events:[{type:'escaped'}]}),true);
  assert.equal(ws.messages.length,1);
  ws.bufferedAmount=280000;
  assert.equal(channel.world({events:[{type:'escaped'}]}),false);
  assert.equal(ws.readyState,3);
  channel.dispose();
});
