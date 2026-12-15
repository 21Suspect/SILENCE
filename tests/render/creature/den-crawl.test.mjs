import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createHeadlessWorld, heightAt } from '../../../tools/playtest/world.mjs';

const { DESCENT_SECONDS, denCrawl } = await import('../../../game/sim/creature/den-crawl.ts');
const { NOISE } = await import('../../../game/sim/noise/noise-scale.ts');

async function watch(t, below) {
  const events = [], world = await createHeadlessWorld({opening:'night', trace:e=>events.push(e)});
  t.after(() => world.dispose());
  const { lair, encounters: listener, view } = world;
  const x = lair.x, z = lair.z - below;
  const player = new THREE.Vector3(x,heightAt(x,z),z);
  world.streamForest(player);
  const senses = {day:1,vx:0,vz:0,sprinting:false,crouching:false,flashlightOn:false,inWater:false,onLadder:false,indoors:false,breathHeld:true,untouchable:false};
  const up = new THREE.Vector3(0,1,0), dt = 1/30;
  let time = 0;
  function frame(hour) {
    time += dt; world.setClock(time);
    const p = listener.probe();
    view.position.copy(player); view.position.y += 1.69;
    view.forward.set(p.x,p.y+1.6,p.z).sub(view.position).normalize();
    view.right.crossVectors(view.forward,up).normalize(); view.up.crossVectors(view.right,view.forward);
    listener.update(dt,time,player,view.forward,1,hour,senses);
    return listener.probe();
  }
  return { listener,lair,frame,player,events,sounds:world.sounds,senses,now:()=>time,scene:world.scene };
}

test('the first loud daylight disturbance gets a distant reply without starting a hunt', async t => {
  const { listener,lair,frame,sounds,player } = await watch(t,500);
  const bell = () => listener.hear({x:player.x,z:player.z,loudness:NOISE.bell,source:'bell'});
  const start = frame(13);
  bell();
  for(let i=0;i<30*90;i++)frame(13+i/720);
  assert.deepEqual(sounds,[]);
  bell();
  let end;
  for(let i=0;i<150;i++)end=frame(16);
  assert.equal(end.behaviour,'asleep');
  assert.equal(end.visible,false);
  assert.deepEqual([end.x,end.y,end.z],[start.x,start.y,start.z]);
  assert.deepEqual(sounds.map(s=>[s.kind,s.x,s.z]),[['lair',lair.x,lair.z]]);
  assert.equal(listener.takeStrike(),false);
});

test('from below, it comes over the lip and plants its feet down to the scree before hunting', async t => {
  const { listener,lair,frame,events,player,senses,sounds,now } = await watch(t,60);
  const start=frame(18.99);
  assert.equal(start.visible,false);
  assert.ok(start.y < lair.level-7 && start.z > lair.z+12);
  listener.dusk({x:lair.x+55,z:lair.z-80});
  let previous=start,firstSight,peak=0,plants=0;
  for(let i=0;i<30*DESCENT_SECONDS;i++){
    const p=frame(19);
    assert.ok(p.visible,'the rig remains present throughout the climb');
    assert.ok(Math.hypot(p.x-previous.x,p.y-previous.y,p.z-previous.z)<.55,'continuous movement');
    assert.ok(Math.abs(heightAt(p.x,p.z)-p.y)<.05);
    if(p.directSight)firstSight??=now();
    if(i%6===0){
      const feet=listener.navigationStatus().feet;
      for(const foot of feet)if(!foot.swinging){
        assert.ok(foot.reachError<.01);
        assert.ok(Math.abs(foot.position[1]-foot.support)<.13);
        plants++;
      }
    }
    peak=Math.max(peak,listener.snapshot().peering??0);
    previous=p;
  }
  assert.ok(plants>250 && peak>.95);
  assert.ok(firstSight>4 && firstSight<10,'it starts out of sight, then comes over the ledge');
  assert.equal(sounds[0].kind,'lair');
  assert.ok(sounds[0].t < firstSight);
  const foot=denCrawl(lair,DESCENT_SECONDS);
  assert.ok(Math.hypot(previous.x-foot.x,previous.z-foot.z)<.1);
  assert.equal(events.filter(e=>e.type==='departure').length,1);
  assert.equal(events.filter(e=>e.type==='transition'&&e.inView).length,0);
  for(let i=0;i<90;i++)frame(19.5);
  assert.ok(listener.probe().x > foot.x+2,'normal navigation takes over');
  senses.blackout=true;frame(20);
  assert.equal(listener.relocate(player,now(),true),true);
  senses.day=2;senses.blackout=false;
  const next=frame(6);
  assert.equal(next.behaviour,'asleep');assert.equal(next.visible,false);
  frame(19);
  assert.equal(events.filter(e=>e.type==='departure').length,2);
});

test('a remote departure travels the same route without animating an unseen rig', async t => {
  const { listener,lair,frame,events,sounds } = await watch(t,500);
  frame(18.99);
  for(let i=1;i<=30*DESCENT_SECONDS;i++){
    const p=frame(19.01),foot=denCrawl(lair,i/30);
    assert.ok(Math.hypot(foot.x-p.x,foot.z-p.z)<.05);
    assert.equal(p.visible,false);
  }
  for(let i=0;i<20;i++)frame(19.5);
  assert.equal(events.filter(e=>e.type==='foothill').length,1);
  assert.deepEqual(sounds.map(s=>s.kind),['lair']);
  assert.equal(listener.takeStrike(),false);
});

test('the head follows the descent and flinches to the side without twisting behind the shoulders', async t => {
  const { listener,player,senses,frame,scene }=await watch(t,32);
  const model=scene.getObjectByName('Listener v2'),head=model.getObjectByName('head');
  // Remove the imported head bone's rest orientation to measure the
  // actual face in world space, independently of the navigation heading.
  const rest=head.getWorldQuaternion(new THREE.Quaternion()).invert();
  const face=new THREE.Vector3(),nose=new THREE.Quaternion(),body=new THREE.Vector3();
  const gaze=new THREE.Vector3(),toward=new THREE.Vector3(),delta=new THREE.Vector3();
  player.x-=1;player.y=heightAt(player.x,player.z);
  senses.flashlightOn=true;
  let previous=frame(18.99),retreat=0,advancing=0;
  listener.dusk({x:player.x,z:player.z});
  for(let i=0;i<30*18;i++){
    const p=frame(19);
    face.set(0,0,1).applyQuaternion(head.getWorldQuaternion(nose).multiply(rest));
    model.parent.getWorldDirection(body);
    delta.set(p.x-previous.x,p.y-previous.y,p.z-previous.z);
    previous=p;
    if(!p.directSight)continue;
    if(p.stun==='held'||p.stun==='slowing'){
      listener.headPosition(gaze);
      toward.copy(player).sub(gaze);toward.y+=1.69;toward.normalize();
      assert.ok(face.dot(toward)>.45,'the face turned too far away from the beam');
      if(p.stun==='held')retreat+=Math.max(0,-delta.dot(body));
    }else if(delta.length()>.025){
      assert.ok(delta.dot(body)>0,'normal descent runs forward');
      assert.ok(face.dot(body)>.42,'the neck follows the slope');
      advancing++;
    }
  }
  assert.ok(retreat>1 && retreat<3.6,'one brief recoil on the rock');
  assert.ok(advancing>60,'the descent and restart both run');
});
