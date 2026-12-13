import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { CAPTURE, createCaptureTrack }=await import('../../game/sim/player/capture.ts');
const { captureCue, captureHearing, capturePan, landingForce }=await import('../../game/audio/capture-audio.ts');
const { ForestAudio }=await import('../../game/audio/audio.ts');

test('each capture cue follows the pose track and only the victim hears the camera tumble',()=>{
  const plan=createCaptureTrack(), local=[], witness=[];
  function render(arr,name,time,personal){
    const fx={
      hit:(kind,level,delay=0)=>arr.push({name,kind,at:time+delay,level}),
      rub:(_from,_to,level,_duration,_attack,delay=0)=>arr.push({name,kind:'rub',at:time+delay,level}),
      thud:(_hz,level,_duration,delay=0)=>arr.push({name,kind:'thud',at:time+delay,level}),
      wet:(level,delay)=>arr.push({name,kind:'crunch',at:time+delay,level}),
    };
    captureCue(name,fx,personal,'wood');
  }
  for(let i=0;i<350;i++) {
    const t=i*.01;
    plan.step(t,{wall:{time:Infinity},ground:{time:2.36-CAPTURE.release}},name=>{render(local,name,t,true);render(witness,name,t,false);});
  }
  assert.equal(new Set(local.map(c=>c.name)).size,10);
  assert.ok(local.every(c=>c.at<CAPTURE.black&&c.level>0));
  assert.ok(local.some(c=>c.name==='grab'&&c.kind==='case'&&c.at===CAPTURE.clutch));
  assert.ok(local.some(c=>c.name==='bite'&&c.kind==='crunch'&&c.at===CAPTURE.bite));
  assert.ok(!local.some(c=>c.name==='bite'&&['case','frame','jaw'].includes(c.kind)));
  assert.ok(local.some(c=>c.name==='land'&&c.kind==='timber'&&c.at>=2.36));
  assert.ok(!witness.some(c=>c.name==='land'&&c.kind==='frame'));
  assert.ok(local.filter(c=>c.name==='release').length>witness.filter(c=>c.name==='release').length);
});

test('body weight follows speed, ground adds a smaller contact and a wall does not play the skid',()=>{
  assert.ok(landingForce(2)<landingForce(4)&&landingForce(4)<landingForce(7));
  assert.equal(landingForce(600),1.16);
  assert.ok(Number.isFinite(landingForce(NaN)));
  const render=(name,ground,speed)=>{
    const hits=[],skids=[],thuds=[];
    captureCue(name,{
      hit:(kind,level,at)=>hits.push({kind,level,at}),
      thud:(_f,level,d,at=0)=>thuds.push({level,d,at}),
      rub(){},
      ground:(kind,level,at)=>skids.push({kind,level,at}),
    },true,ground,speed,()=>.5);
    return {hits,skids,thuds};
  };
  const grass=render('land','grass',6),stone=render('land','stone',6);
  assert.ok(stone.thuds[0].level/grass.thuds[0].level<1.12);
  assert.ok(grass.thuds[0].level>render('land','grass',2).thuds[0].level*2);
  assert.equal(grass.hits.length,0);
  for(const s of ['grass','forest','wood','gravel','road','stone','beach','metal']){
    const g=render('land',s,6);
    assert.equal(g.thuds[0].at,0);
    assert.equal(g.skids.length,1);
    assert.equal(g.skids[0].kind,s);
    assert.ok(g.skids[0].at>.04&&g.skids[0].at<.15);
    assert.ok(g.skids[0].level<g.thuds[0].level);
  }
  assert.equal(render('land','water',6).skids.length,0);
  const wall=render('collision','tree',8);
  assert.equal(wall.skids.length,0);
  assert.equal(wall.hits[0].kind,'timber');
  assert.equal(wall.thuds.length,1);
});

test('walls hide distant sounds, muffle nearby impacts, and the camera turns with the throw',()=>{
  const open=captureHearing('bite',6,false), cabin=captureHearing('bite',6,true);
  assert.ok(cabin.volume<open.volume*.5);
  assert.ok(cabin.cutoff<open.cutoff*.5);
  assert.ok(captureHearing('land',48,false).volume<open.volume*.2);
  assert.equal(captureHearing('land',48,true),undefined);
  assert.equal(captureHearing('land',60,false),undefined);
  assert.equal(captureHearing('gape',25,false),undefined);
  assert.equal(capturePan('release',-1).from,-capturePan('release',1).from);
  assert.equal(capturePan('release',-1).to,-capturePan('release',1).to);
});

function graph(){
  const nodes=[],sources=[],world=[],stereo=[];
  const param=()=>({value:0,setValueAtTime(v){this.value=v;},setTargetAtTime(v){this.value=v;},
    exponentialRampToValueAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;}});
  const node=()=>{
    const result={connect(to){return to;},disconnect(){this.closed=true;}};
    nodes.push(result);return result;
  };
  const voice=()=>{
    const v={...node(),playbackRate:param(),frequency:param(),start(){},stop(){}};
    sources.push(v);return v;
  };
  const c={currentTime:3,state:'running',sampleRate:24000,createGain:()=>({...node(),gain:param()}),
    createBiquadFilter:()=>({...node(),frequency:param(),Q:param()}),
    createBuffer:(_,n,rate)=>{const a=new Float32Array(n);return{duration:n/rate,getChannelData:()=>a};},
    createBufferSource:voice,createOscillator:voice,
    createPanner(){const p={...node(),positionX:param(),positionY:param(),positionZ:param()};world.push(p);return p;},
    createStereoPanner(){const p={...node(),pan:param()};stereo.push(p);return p;}};
  const audio=new ForestAudio();
  Object.assign(audio,{context:c,noise:c.createBuffer(1,8*c.sampleRate,c.sampleRate),master:node(),creatureGroup:node()});
  return {audio,c,nodes,sources,world,stereo};
}

test('a witness hears a single point per contact and no local effects or voices outside range',()=>{
  const {audio,c,sources,world,stereo}=graph();
  assert.equal(audio.capture('grab',{x:80,y:0,z:0}),false);
  assert.equal(sources.length,0);
  assert.equal(audio.capture('grab',{x:4,y:1,z:0},true),true);
  assert.equal(world.length,1);
  assert.equal(stereo.length,0);
  assert.equal(audio.caughtUntil,0);
  assert.equal(audio.impactUntil,0);
  assert.ok(audio.jaws.filter.frequency.value<1500);
  c.currentTime+=CAPTURE.bite;
  audio.capture('bite',{x:4,y:1,z:0});
  assert.equal(world.length,2);
  assert.equal(audio.impactUntil,0);
  for(const src of sources.reverse())src.onended();
  assert.equal(audio.sources.size,0);
  assert.ok(world.every(p=>p.closed));
});

test('landing stops the victim’s fall even when the frame advances contact early',()=>{
  const {audio,c,sources,world,stereo}=graph();
  audio.capture('grab');
  assert.equal(audio.caughtUntil,c.currentTime+CAPTURE.black);
  c.currentTime+=CAPTURE.release;
  audio.capture('release',undefined,false,-1);
  const old=audio.flight;
  c.currentTime+=.26;
  audio.capture('land');
  assert.equal(audio.flight,undefined);
  assert.equal(old.gain.value,0);
  assert.ok(audio.impactUntil>c.currentTime);
  assert.equal(world.length,0);
  assert.equal(stereo.length,2);
  for(const src of sources)src.onended();
  assert.ok(stereo.every(p=>p.closed));
  assert.equal(audio.sources.size,0);
});

test('a tree collision also ends the air rush if it replaces a simultaneous landing',()=>{
  const {audio,c}=graph();
  audio.capture('release');
  const flight=audio.flight;
  c.currentTime+=.13;
  audio.capture('collision',undefined,false,1,'tree',7.4);
  assert.equal(flight.gain.value,0);
  assert.equal(audio.flight,undefined);
  assert.ok(audio.impactUntil>c.currentTime);
});

test('a close grab alternates the chittering takes and never borrows the distant scream',()=>{
  const {audio,c,sources}=graph(), point={x:1,y:0,z:-2};
  const scream=c.createBuffer(1,48000,24000);
  audio.install({family:'voice',name:'screech',path:'screech_1.mp3'},scream);
  const calls=[3,4].map(i=>{
    const b=c.createBuffer(1,48000,24000);
    audio.install({family:'voice',name:'hiss',path:'hiss_'+i+'.mp3'},b);
    return b;
  });
  for(let i=0;i<4;i++){
    audio.screech(point,1);
    assert.equal(sources.at(-1).buffer,calls[i%2]);
    c.currentTime+=2;
  }
  const n=sources.length;
  audio.screech({x:60,y:0,z:0},1);
  assert.equal(sources.length,n);
});

test('a rear softens the upper voice and releases the filter when it ends',()=>{
  const {audio,c,sources,world}=graph(), point={x:4,y:1,z:5};
  const clip=c.createBuffer(1,48000,24000), filters=[];
  const create=c.createBiquadFilter;
  c.createBiquadFilter=()=>{const f=create();filters.push(f);return f;};
  audio.install({family:'voice',name:'screech',path:'screech_1.mp3'},clip);
  audio.screech(point,.5);
  assert.equal(sources.length,1);
  assert.equal(sources[0].buffer,clip);
  assert.equal(world.length,1);
  assert.equal(filters.length,1);
  assert.equal(filters[0].type,'lowpass');
  assert.ok(filters[0].frequency.value<2000);
  sources[0].onended();
  assert.ok(filters[0].closed&&world[0].closed);
});

test('a nearby dropped item sounds at the item, with a single emitter and no distant echo',()=>{
  const {audio,world,sources}=graph();
  assert.equal(audio.gearCue('dropped','jerry',{x:80,y:0,z:0},'gravel'),false);
  assert.equal(sources.length,0);
  assert.equal(audio.gearCue('dropped','jerry',{x:3,y:.1,z:-2},'gravel'),true);
  assert.equal(world.length,1);
  assert.equal(world[0].positionX.value,3);
  assert.equal(world[0].positionY.value,.1);
  for (const src of sources.reverse())src.onended();
  assert.ok(world[0].closed);
  assert.equal(audio.sources.size,0);
});
