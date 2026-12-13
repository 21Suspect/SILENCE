import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter, once } from 'node:events';
import WebSocket from 'ws';
import { attachRelay } from '../../tools/coop/relay.mjs';
const { createCoop } = await import('../../game/core/coop.ts');
const { createPartyGame } = await import('../../game/core/party-game.ts');
const { createRescue } = await import('../../game/sim/run/rescue.ts');
const { initialState, applyAction } = await import('../../game/sim/objectives/objectives.ts');

// Real JSON and WebSockets through the production loopback relay. Delay delivery
// in each direction on a virtual clock so an exact release near the three-second
// boundary stays reproducible on a busy machine. A stutter blocks later messages
// in the same direction, as it would on the ordered WebSocket connection.
async function room(t,parts=[]) {
  const events=new EventEmitter(),links=[],sockets=[];
  let now=0,flight=0;
  const epoch=Date.now();
  t.mock.method(Date,'now',()=>epoch+now);
  t.mock.method(performance,'now',()=>now);
  const server=createServer(),relay=attachRelay(server,{origin:''});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const Socket=globalThis.WebSocket;
  globalThis.WebSocket=class extends WebSocket {constructor(url){super(url,{origin});sockets.push(this);}};
  t.after(()=>{
    for(const socket of sockets)socket.terminate();
    relay.dispose();server.close();globalThis.WebSocket=Socket;delete globalThis.location;
  });
  const flush=async()=>{while(flight)await once(events,'packet');};
  function path(){
    const packets=[];
    let i=0,extra=0,blocked=false,skip=0;
    const link={
      delay(ms){extra=ms;},stall(value){blocked=value;},miss(){skip++;},
      transmit(send,value){
        if(blocked)return false;
        if(skip){skip--;return true;}
        if(!send(value))return false;
        flight++;
        return true;
      },
      receive(call){
        const due=now+[50,70,60,70,50,60][i++%6]+extra;
        packets.push({due:Math.max(due,packets.at(-1)?.due??0),call});
        extra=0;
        flight--;events.emit('packet');
      },
      deliver(){while(packets.length&&packets[0].due<=now)packets.shift().call();},
    };
    links.push(link);
    return link;
  }
  const up=path(),down=path(),cues=[];
  const base={x:1,y:0,z:0,yaw:0,pitch:0,bike:false,breath:false,torch:false};
  const clock={day:1,wake:0,hours:8};
  let host,guest;
  const rescue=createRescue({
    pose:id=>id==='local'?host.pose:host.game.others.get(id),visible:()=>true,
    placement:(p,drop)=>({x:p.x,y:p.y,z:p.z-(drop?1:0)}),
    cue:event=>cues.push(event.kind),
  });
  async function connect(url) {
    globalThis.location=new URL(url);
    const channel=createCoop(7741),{listen,input,world}=channel;
    channel.input=data=>up.transmit(input,data);
    channel.world=data=>down.transmit(world,data);
    channel.listen=handlers=>listen({...handlers,
      input:(id,data)=>up.receive(()=>handlers.input(id,data)),
      world:frame=>down.receive(()=>handlers.world(frame)),
    });
    let items=initialState({
      belt:{kind:'belt',status:'world',poi:'ruin',inCase:'ruin'},
      wheel:{kind:'wheel',status:'world',poi:'well',inCase:'well'},
      ...Object.fromEntries(parts.map(([id,kind])=>[id,{kind,status:'world',poi:'ruin'}])),
    });
    const output=[],listeners=new Set(),pose={...base,z:1.35};
    const emit=event=>{output.push(event.type);for(const cb of listeners)cb(event);};
    const dispatch=action=>{
      const result=applyAction(items,action);items=result.state;result.events.forEach(emit);
    };
    const actor={pose,channel,output,dispatch,helicopter:{phase:'inbound'},get state(){return items;}};
    actor.game=createPartyGame(channel,{
      get objectiveState(){return items;},
      objectives:{dispatch,emit,subscribe(cb){listeners.add(cb);return()=>listeners.delete(cb);},setState(s){items=s;}},
      interaction:{position:()=>base},doors:{list:()=>[]},debug:{helicopter:actor.helicopter},
    },{
      roster:ids=>{if(!channel.guest)rescue.roster(ids);events.emit('roster');},
      host:()=>({run:{day:clock.day,status:'running'},hours:clock.hours,elapsed:now/1000,body:{x:4,z:6},paused:false,
        wake:clock.wake,rescue:rescue.state}),
      pose:()=>pose,attending:()=>actor.held,receive:s=>{if(s.rescue)actor.rescue=s.rescue;},
      intent(id,serial,request,receipt){
        if(request)rescue.request(id,request);
        rescue.attend(id,serial,now/1000,receipt);
      },
      heard(){},remoteSound(){},note(){},disconnected(){},
    });
    await channel.connect();
    t.after(()=>actor.game.dispose());
    return actor;
  }
  host=await connect(origin+'/');
  guest=await connect(host.channel.url);
  while(host.channel.ids.length!==2)await once(events,'roster');
  async function advance(ms) {
    const end=now+ms;
    await flush();
    while(now<end){
      now+=10;
      for(const path of links)path.deliver();
      assert.equal(rescue.step(now/1000,host.channel.ids),false,'unexpected wipe');
      host.game.tick(now,true);guest.game.tick(now,true);
      await flush();
    }
  }
  await advance(300);
  assert.equal(guest.game.waiting,false);
  assert.ok(host.game.others.has(guest.channel.me));
  return {up,down,host,guest,cues,clock,advance,rescue,base,get ms(){return now;}};
}

test('loopback room at 100–140 ms RTT replicates one search, fit, carry, revive, mark, dawn and escape under stutters', {timeout:8000},async t=>{
  const r=await room(t),{up,down,host,guest,advance,rescue,cues,clock,base}=r;
  const send=action=>guest.game.submit(action);
  up.delay(145);
  send({type:'search',site:'ruin'});
  await advance(90);
  assert.equal(guest.state.searched?.length??0,0,'no predicted search');
  await advance(350);
  assert.deepEqual(guest.state.searched,['ruin']);
  for(const [item,site] of [['belt','ruin'],['wheel','well']]){
    if(item==='wheel'){send({type:'search',site});await advance(260);}
    send({type:'pickup',item});await advance(260);
    assert.equal(guest.state.items[item].holder,guest.channel.me);
    down.delay(145);
    send({type:'fit',part:item});await advance(460);
    assert.equal(guest.state.repairs[item],true);
    if(item==='belt'){send({type:'start-pump'});await advance(240);}
  }
  rescue.down('local',0,base,r.ms/1000);await advance(260);
  const act=kind=>guest.game.requestRescue({kind,serial:guest.rescue.down[0].serial});
  act('carry');act('carry');await advance(260);
  assert.equal(guest.rescue.down[0].carrier,guest.channel.me);
  guest.pose.x+=3.4;await advance(220);
  act('drop');act('drop');await advance(270);
  assert.equal(guest.rescue.down[0].carrier,undefined);
  assert.equal(guest.rescue.down[0].pose.x,guest.pose.x);
  const heldAt=r.ms;
  guest.held=guest.rescue.down[0].serial;
  await advance(1380);up.delay(175);
  await advance(1510);
  assert.equal(rescue.state.kits,1);
  while(!guest.rescue.returned.length&&r.ms<heldAt+3700)await advance(10);
  assert.equal(guest.rescue.kits,0);
  assert.deepEqual(cues,['down','carry','drop','revive']);
  assert.deepEqual(guest.rescue,rescue.state);
  t.diagnostic('Press to replicated revive '+(r.ms-heldAt)+' ms');
  guest.held=undefined;guest.pose.x=base.x;await advance(220);
  guest.game.ping({x:4,z:7});await advance(260);
  assert.deepEqual(guest.game.mark,host.game.mark);assert.equal(host.game.mark.x,4);
  clock.wake++;clock.day++;clock.hours=6.25;
  host.dispatch({type:'time',hours:30.25});await advance(240);
  assert.equal(guest.game.snapshot.run.day,2);assert.equal(guest.game.snapshot.hours,6.25);
  assert.equal(guest.game.snapshot.wake,1);assert.equal(guest.state.clock,30.25);
  send({type:'leave-mine'});await advance(290);
  for(const client of [host,guest]){
    assert.equal(client.state.repairs.exit,'mine');
    assert.equal(client.output.filter(e=>e==='case-opened').length,2);
    assert.equal(client.output.filter(e=>e==='fitted').length,2);
    assert.equal(client.output.filter(e=>e==='escaped').length,1);
  }
  assert.deepEqual(guest.state,host.state);
});

test('a guest releasing just before completion never revives during a delayed release or outage', {timeout:8000},async t=>{
  const r=await room(t),{up,guest,advance,rescue,cues,base}=r;
  rescue.down('local',0,base,r.ms/1000);await advance(260);
  const serial=guest.rescue.down[0].serial;
  guest.held=serial;
  await advance(2810);
  up.delay(245);await advance(90);
  guest.held=undefined;await advance(570);
  assert.equal(rescue.state.kits,1,'queued pre-release holds cannot finish a revive');
  assert.equal(rescue.state.down[0].help,undefined);
  guest.held=serial;await advance(2880);
  up.stall(true);guest.held=undefined;await advance(620);
  assert.equal(rescue.state.kits,1,'silence in the final 120 ms cannot revive');
  assert.equal(rescue.state.down[0].help,undefined);
  up.stall(false);await advance(250);
  guest.held=serial;await advance(1900);
  // Lose the release and press again before the next 80 ms pose. The
  // press counter still proves this is a new, incomplete attempt.
  up.miss();guest.held=undefined;await advance(30);
  guest.held=serial;await advance(1560);
  assert.equal(rescue.state.kits,1,'missing one release cannot join two different presses');
  await advance(2070);
  assert.deepEqual(cues,['down','revive']);assert.equal(guest.rescue.kits,0);
});

test('a late assist started within the 90-second deadline can receive its final confirmation', {timeout:8000},async t=>{
  const r=await room(t),{up,down,guest,advance,rescue,cues,base}=r;
  rescue.down('local',0,base,r.ms/1000);
  const deadline=rescue.state.down[0].until;
  await advance(86920);
  guest.held=guest.rescue.down[0].serial;
  await advance(2990);
  const start=rescue.state.down[0].help.start;
  assert.ok(start+3<=deadline&&deadline-(start+3)<.03,'last possible start');
  down.delay(185);await advance(160);
  up.delay(205);await advance(650);
  assert.deepEqual(cues,['down','revive']);
  assert.equal(guest.rescue.kits,0);
  t.diagnostic('Deadline confirmation '+Math.round((rescue.state.returned[0].safeUntil-4-deadline)*1000)+' ms after nominal finish');
});

test('a held key cannot preserve progress across a long network interruption', {timeout:8000},async t=>{
  const r=await room(t),{up,guest,advance,rescue,cues,base}=r;
  rescue.down('local',0,base,r.ms/1000);await advance(250);
  guest.held=guest.rescue.down[0].serial;
  await advance(2440);
  const first=rescue.state.down[0].help.start;
  up.stall(true);await advance(700);
  assert.equal(guest.rescue.down[0].help,undefined);
  up.stall(false);await advance(280);
  assert.ok(guest.rescue.down[0].help.start>first+3);
  await advance(2410);assert.equal(rescue.state.kits,1);
  await advance(820);assert.deepEqual(cues,['down','revive']);
  assert.equal(guest.rescue.kits,0);
});

test('a guest cannot finish from an absent or future clock receipt', {timeout:8000},async t=>{
  const r=await room(t),{guest,advance,rescue,cues,base}=r;
  rescue.down('local',0,base,r.ms/1000);await advance(270);
  const serial=guest.rescue.down[0].serial;
  for(const receipt of [undefined,{attempt:2,seen:1e6},{attempt:0,seen:.1}]){
    guest.channel.input({pose:guest.pose,wake:0,attending:serial,receipt});
    await advance(120);
    assert.equal(rescue.state.down[0].help,undefined);
  }
  assert.deepEqual(cues,['down']);
});

test('a late duplicate pull cannot skip the starter cooldown or cast off twice', {timeout:8000},async t=>{
  const {up,host,guest,advance}=await room(t,[['patch','patch'],['cord','cord']]);
  const send=action=>guest.game.submit(action);
  for(const part of ['patch','cord']){
    send({type:'pickup',item:part});await advance(260);
    send({type:'fit',part});await advance(260);
    assert.ok(guest.state.repairs[part]);
  }
  for(let i=1;i<=3;i++){
    host.dispatch({type:'time',hours:8+i*.03});
    up.delay(145);
    send({type:'pull-outboard'});send({type:'pull-outboard'});await advance(440);
    assert.equal(guest.state.repairs.pulls,i);
  }
  send({type:'cast-off'});send({type:'cast-off'});await advance(260);
  assert.deepEqual(guest.state,host.state);
  assert.equal(guest.state.repairs.exit,'boat');
  for(const actor of [host,guest]){
    assert.equal(actor.output.filter(e=>e==='outboard').length,3);
    assert.equal(actor.output.filter(e=>e==='escaped').length,1);
  }
});

test('a guest can call the helicopter, but boarding still waits for the host to see touchdown', {timeout:8000},async t=>{
  const parts=[['fuel','jerry'],['pad','jerry'],['bulbs','bulbs'],['cable','cable'],['a','fuse'],['b','fuse'],['c','fuse']];
  const {down,host,guest,advance}=await room(t,parts);
  const act=async(type,data)=>{guest.game.submit({type,...data});await advance(260);};
  await act('pickup',{item:'fuel'});await act('refuel');
  host.dispatch({type:'pull-start',player:'local',roll:0});await advance(260);
  for(const [slot,item] of ['a','b','c'].entries()){
    await act('pickup',{item});await act('insert-fuse',{slot});
  }
  await act('transmit');
  assert.equal(guest.state.helicopter.status,'inbound');
  await act('stop-generator');
  for(const [item,type] of [['pad','pad-refuel'],['bulbs','pad-fit-bulbs'],['cable','pad-lay-cable']]){
    await act('pickup',{item});await act(type);
  }
  const dawn=host.state.helicopter.arrives;
  host.dispatch({type:'time',hours:dawn-.25});await advance(260);
  await act('pad-lights',{on:true});
  down.delay(145);host.dispatch({type:'time',hours:dawn});await advance(460);
  assert.equal(guest.state.helicopter.status,'landed');
  await act('board');assert.notEqual(host.state.phase,'escaped');
  host.helicopter.phase='landed';await act('board');
  assert.equal(guest.state.repairs.exit,'helicopter');
  assert.deepEqual(guest.state,host.state);
  for(const actor of [host,guest])assert.equal(actor.output.filter(e=>e==='escaped').length,1);
});
