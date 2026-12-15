import test from 'node:test';
import assert from 'node:assert/strict';
import { createListeningCue } from '../../game/ui/listening-cue.ts';

test('directions come from the sound and the view at that instant',()=>{
  const cue=createListeningCue();
  assert.equal(cue.tick(1,true),'');
  for(const [x,z,yaw,where] of [[4,0,0,'right'],[4,0,Math.PI,'left'],[4,0,Math.PI/2,'behind'],[-4,0,Math.PI/2,'ahead'],[0,0,0,'close']]){
    cue.sound('clicks',x,z,yaw);
    assert.equal(cue.tick(.1,true),'Clicks · '+where);
    assert.equal(cue.tick(1,true),'Clicks · '+where);
    assert.equal(cue.tick(.5,true),'');
  }
  cue.sound('step',28,0,0);
  assert.equal(cue.tick(.02,true),'');
  cue.sound('call',60,0,0);
  assert.equal(cue.tick(.02,true),'Call · right');
  assert.equal(cue.tick(.01,false),'');
  assert.equal(cue.tick(.01,true),'');
  cue.sound('call',0,510,0);
  assert.equal(cue.tick(.1,true),'Distant call · behind');
  assert.equal(cue.tick(1.6,true),'');
  cue.sound('call',0,990,0);
  assert.equal(cue.tick(.1,true),'');
});

test('a rush of footsteps cannot drown out the warning or track a moving animal',()=>{
  const cue=createListeningCue();
  cue.sound('step',4,0,0);
  for(let i=0;i<5;i++){
    cue.sound('step',-4,0,0);
    assert.equal(cue.tick(.08,true),'Footfalls · right');
  }
  cue.sound('warning',0,2,0);
  assert.equal(cue.tick(.02,true),'Sharp intake · behind');
  assert.equal(cue.tick(1.6,true),'');
  cue.sound('step',-4,0,0);
  assert.equal(cue.tick(1.7,true),'');
  cue.sound('step',-4,0,0);
  assert.equal(cue.tick(.02,true),'Footfalls · left');
});
