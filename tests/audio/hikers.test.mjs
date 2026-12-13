import '../helpers/register-ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { ForestAudio } = await import('../../game/audio/audio.ts');

// A silent graph. Track connections and disposal without opening an audio device.
function graph() {
  const sources = [], pans = [], connections = [];
  const param = () => ({ value: 0, setValueAtTime() {}, setTargetAtTime(v) {this.value=v;}, exponentialRampToValueAtTime() {}, setValueCurveAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {} });
  const node = () => ({
    connect(to) { connections.push([this, to]); return to; },
    disconnect() { this.closed = true; },
  });
  const source = () => {
    const s = { ...node(), frequency: param(), playbackRate: param(), start() {}, stop() {} };
    sources.push(s);
    return s;
  };
  const ctx = {
    currentTime: 3, state: 'running', createGain: () => ({ ...node(), gain: param() }),
    sampleRate:48000,createBuffer:(_,n)=>({getChannelData:()=>new Float32Array(n)}),
    createBiquadFilter: () => ({ ...node(), Q: param(), frequency: param() }),
    createBufferSource: source, createOscillator: source,
    createPanner() {
      const pan = { ...node(), positionX: param(), positionY: param(), positionZ: param() };
      pans.push(pan);
      return pan;
    },
  };
  const audio = new ForestAudio();
  Object.assign(audio, { context: ctx, master: node(), breathBus:ctx.createGain(), noise: {} });
  return { audio, sources, pans, connections };
}

test('holding my breath mutes my bus alone and another hiker still gasps in the world', () => {
  const { audio, sources, connections, pans } = graph();
  audio.gasp();
  assert.equal(pans.length, 0);
  assert.equal(connections.filter(([,to])=>to===audio.breathBus).length, 4);
  assert.equal(audio.ownBreaths.size,4);
  connections.length = 0;
  audio.gasp({x:4,y:1.6,z:-2});
  assert.equal(pans.length, 1);
  assert.equal(audio.ownBreaths.size,4);
  assert.equal(connections.some(([,to])=>to===audio.breathBus), false);
  assert.equal(connections.filter(([,to])=>to===audio.master).length, 1);
  assert.deepEqual(pans.map(p=>[p.positionX.value,p.positionY.value,p.positionZ.value]), [[4,1.6,-2]]);
  for (const s of sources) s.onended();
  assert.ok(pans.every(p=>p.closed));
  assert.equal(audio.sources.size, 0);
  assert.equal(audio.ownBreaths.size,0);
});

test('a missing or suppressed take does not report phantom clicks', () => {
  const { audio } = graph(), cues = [], at = { x: 4, y: 1.1, z: 7 };
  audio.creatureGroup = audio.master;
  audio.onCreatureCue = (kind, point) => cues.push([kind, point]);
  assert.equal(audio.stalkCue(at), false);
  assert.deepEqual(cues, []);
  audio.samples.set('clicks', [{ duration: 5.9 }]);
  assert.equal(audio.stalkCue(at), true);
  assert.equal(audio.stalkCue(at), false);
  audio.warning(at);
  assert.deepEqual(cues, [['clicks', at], ['warning', at]]);
});

test('a rescue has one emitter per nearby action, with no waking breath for the witnesses',()=>{
  const {audio,sources,pans,connections}=graph();
  for(const kind of ['down','carry','shoulder','drop','settle','kit','unpack','unwrap','press','fasten','revive']){
    const count=pans.length;
    assert.equal(audio.rescueCue(kind,35,.54,0,false),false);
    assert.equal(pans.length,count);
    assert.equal(audio.rescueCue(kind,2,.54,-4,false),true);
    assert.equal(pans.length,count+1);
    assert.equal(pans.at(-1).positionX.value,2);
    assert.equal(pans.at(-1).positionZ.value,-4);
  }
  assert.equal(audio.ownBreaths.size,0);
  assert.ok(!connections.some(([,to])=>to===audio.breathBus));
  for(const src of sources.reverse())src.onended();
  assert.ok(pans.every(p=>p.closed));
  assert.equal(audio.sources.size,0);
});

test('the revived hiker hears one close breathing cycle and exits the capture mix',()=>{
  const {audio,sources,pans,connections}=graph();
  audio.caughtUntil=audio.impactUntil=audio.focusUntil=10;
  audio.wasHolding=true;
  audio.rescueCue('kit',0,0,0,true);
  assert.equal(audio.ownBreaths.size,0);
  audio.rescueCue('revive',0,0,0,true);
  assert.equal(pans.length,0);
  assert.equal(audio.ownBreaths.size,2);
  assert.equal(audio.breathBus.gain.value,1);
  assert.equal(connections.filter(([,to])=>to===audio.breathBus).length,2);
  assert.equal(audio.caughtUntil+audio.impactUntil+audio.focusUntil,0);
  assert.ok(audio.wakingUntil>audio.context.currentTime+.4);
  assert.equal(audio.wasHolding,false);
  for(const src of sources)src.onended();
  assert.equal(audio.sources.size,0);
  assert.equal(audio.ownBreaths.size,0);
});

test('each spatial movement cue releases its panners after playing', () => {
  const { audio, sources, pans } = graph(), at = { x: 5, y: 1.23, z: 7 };
  for (const cue of ['water','ladder','step','stone','bicycle','door','rescue-bell','case','flashlight']) {
    const count = pans.length;
    if (cue === 'flashlight') audio.flashlightClick(at);
    else audio.foley(cue,at);
    assert.equal(pans.length, count+1, cue);
  }
  assert.ok(pans.every(p=>p.positionX.value===5 && p.positionZ.value===7));
  for (const s of sources) s.onended();
  assert.ok(pans.every(p=>p.closed));
  assert.equal(audio.sources.size, 0);
});

test('one positional bell stays attached through all the tails even when voices end out of order',()=>{
  const {audio,sources,pans}=graph();
  audio.foley('rescue-bell',{x:1,y:1,z:2});
  assert.equal(pans.length,1);assert.equal(sources.length,15);
  for(const s of sources.slice(1).reverse())s.onended();
  assert.ok(!pans[0].closed);
  sources[0].onended();assert.ok(pans[0].closed);
});

test('a nearby friend has a quieter crouch and leaves the local feet in phase',()=>{
  const {audio,sources,pans,connections}=graph();
  const wood={name:'planks'};
  audio.beds.set('wood0',wood);
  const at={x:2,y:.3,z:-5};
  audio.hikerStep(at,.06,true);audio.hikerStep(at,.45,true);
  assert.equal(audio.stepSide,1);
  assert.equal(audio.stepTake,0);
  assert.equal(pans.length,2);
  assert.equal(sources[0].buffer,wood);
  assert.equal(sources[1].buffer,wood);
  const levels=sources.map(s=>connections.find(([node])=>node===s)[1].gain.value);
  assert.ok(levels[0]<levels[1]*.45);
  for(const s of sources)s.onended();
  assert.ok(pans.every(p=>p.closed));
});
