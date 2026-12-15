/**
 * Two independent Chrome contexts on a running development server, with real controls,
 * WebSockets, renderer and prompts. Starts no server. Locations jump to keep the check
 * repeatable. This checks multiplayer, not the amount of time needed to find each part.
 *
 * rtk node tools/coop/live.mjs --url http://127.0.0.1:5173/ --seed 7741 --out work/coop
 * Optional SILENCE_PLAYWRIGHT points at a playwright package outside this repo.
 * --full keeps the game's default graphics. --crew-only stops after the rider still.
 * --hunt (or --warning) stages an encounter before the rescue. Without it
 * the dev catch starts the same rescue without waiting for the Listener.
 * --hour 16 stages the grab in daylight after provoking a night hunt.
 * --close frames the bite side.
 * --pebbles checks a shared ground pickup and a guest distraction through the real controls.
 * --aid searches a case for a shared kit (seed 7741).
 * --wipe also catches both hikers to check the shared dawn and gear.
 * --cargo adds a loaded ride, dismount, disconnect and recovery at the cabin.
 * --lights includes --cargo and checks lowered torch, headlamp and rider hands.
 * --preflight checks the temporary profile paths and Playwright without launching Chrome.
 * --free-gb 14 requires 14 GiB available before the browser starts.
 */
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, rmdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freemem, tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';

const value = (name, fallback) => {
  const idx = process.argv.indexOf('--' + name);
  return idx === -1 ? fallback : process.argv[idx + 1];
};
const flag = name => process.argv.includes('--' + name);
const url = new URL(value('url', 'http://127.0.0.1:5173/'));
const work = fileURLToPath(new URL('../../work/', import.meta.url));
const seed = Number(value('seed', '7741')), out = resolve(value('out', join(work,'coop')));
const local = relative(work,out);
if (isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw new Error('Keep test captures under work/');
// Set these before loading Playwright. Its temporary Chrome profiles are created
// through os.tmpdir(), separately from the downloads and tracing paths.
const runtime = join(work,'coop-runtime'), temp = join(runtime,'temp'), cache = join(runtime,'cache');
const localData=join(runtime,'AppData','Local'),appData=join(runtime,'AppData','Roaming');
for (const path of [out,temp,cache,localData,appData,join(runtime,'downloads'),join(runtime,'traces'),join(runtime,'artifacts'),
  join(runtime,'crashes'),join(runtime,'config'),join(runtime,'Desktop'),join(runtime,'Documents')]) await mkdir(path,{recursive:true});
Object.assign(process.env,{
  TEMP:temp, TMP:temp, TMPDIR:temp, HOME:runtime, USERPROFILE:runtime,
  PLAYWRIGHT_BROWSERS_PATH:join(runtime,'browsers'), PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD:'1',
  XDG_CACHE_HOME:cache, XDG_CONFIG_HOME:join(runtime,'config'), LOCALAPPDATA:localData, APPDATA:appData,
});
if (resolve(tmpdir()) !== temp) throw new Error('Playwright profiles must be created under work/coop-runtime');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.SILENCE_PLAYWRIGHT ? resolve(process.env.SILENCE_PLAYWRIGHT) : 'playwright');
if(process.env.CHROME)await access(process.env.CHROME);
const required=Number(value('free-gb','0'));
let available=freemem()/1024**3;
if(!flag('preflight') && available<required){
  console.log('Waiting for '+required+' GiB free before launch');
  for(let n=0;n<90&&available<required;n++){await wait(1000);available=freemem()/1024**3;}
}
if(flag('preflight')){
  const dir=await mkdtemp(join(tmpdir(),'profile-check-'));
  await rmdir(dir);
  console.log({browser:chromium.name(),executable:process.env.CHROME??'channel:chrome',profile:dir,cache,out,freeGiB:+available.toFixed(2)});
}
if(available<required)throw new Error('Need '+required+' GiB free before launch, have '+available.toFixed(2));
if(flag('preflight'))process.exit(0);
const [width, height] = value('size', '960x600').split('x').map(Number);
const loadTimeout = Number(value('timeout', '360')) * 1000;
url.searchParams.set('seed', String(seed)); url.searchParams.delete('playtest'); url.hash = '';
const hunt=flag('hunt')||flag('warning');
const report = { seed, width, height, full: flag('full'), hunt, stages: [], captures: [], errors: [], sockets: {} };
const started = performance.now();
const stage = name => {
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  console.log(seconds + 's  ' + name);
  report.stages.push({ seconds, name });
};
const browser = await chromium.launch({
  headless: true,
  downloadsPath:join(runtime,'downloads'), tracesDir:join(runtime,'traces'), artifactsDir:join(runtime,'artifacts'),
  env:{...process.env,HOME:runtime,USERPROFILE:runtime},
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
  args: ['--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-breakpad','--disable-crash-reporter','--disk-cache-dir='+cache,'--crash-dumps-dir='+join(runtime,'crashes'),
    '--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
});
const pages = {};
let aborted=false;
const abort = reason => {
  if(aborted)return;
  aborted=true;report.errors.push(reason);console.error(reason);
  void browser.close().catch(()=>{});
};
const guard = setInterval(()=>{
  const gib=freemem()/1024**3;
  report.minimumFreeGiB=Math.min(report.minimumFreeGiB??Infinity,+gib.toFixed(2));
  if(gib<1.5)abort('Closing test contexts due to low available physical memory');
},500);
const clean = text => String(text).replace(/#room=[\w-]+/g, '#room=…');
async function open(name, address) {
  const context = await browser.newContext({ viewport: { width, height },acceptDownloads:false });
  const page = pages[name] = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await page.exposeFunction('coopLostContext',()=>abort(name+' lost its WebGL context'));
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const stats = report.sockets[name] = { opens: 0, sent: 0, received: 0, largest: 0 };
  page.on('websocket', ws => {
    if (new URL(ws.url()).pathname !== '/coop') return;
    stats.opens++;
    ws.on('framesent', f => { stats.sent += Buffer.byteLength(f.payload); });
    ws.on('framereceived', f => {
      const n = Buffer.byteLength(f.payload);
      stats.received += n; stats.largest = Math.max(stats.largest, n);
    });
  });
  page.on('pageerror', e => report.errors.push(name + ' · ' + clean(e.stack ?? e)));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(name + ' · ' + clean(m.text()).slice(0, 800)); });
  await page.addInitScript(full => {
    window.addEventListener('webglcontextlost',()=>window.coopLostContext(),true);
    if (!full) localStorage.setItem('silence-settings', JSON.stringify({
      settingsVersion: 2, resolution: 0, quality: 'low', shadows: 1024, shadowRate: 30, aa: 0, ambientOcclusion: 0,
      anisotropy: 4, reflections: 256, waterDetail: 0, fog: .5, frameCap: 60,
    }));
    // Keep an explicit switch for disconnect testing. Connect and every byte still go
    // through the browser's real socket, leaving Vite's reload channel alone.
    window.WebSocket = class extends window.WebSocket {
      constructor(...args) {
        super(...args);
        if (new URL(this.url).pathname === '/coop') window.closeCoopTestConnection = () => this.close(4001, 'Test reconnect');
      }
    };
  }, flag('full'));
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: loadTimeout });
  await page.waitForFunction(() => !!window.__SILENCE__ && !!window.__WORLD__ && !document.querySelector('#start-run')?.disabled
    && !!window.render_game_to_text && JSON.parse(window.render_game_to_text()).mode === 'arrival', null,
  { timeout: loadTimeout, polling: 250 });
  assert.equal(await page.evaluate(() => document.hidden), false, name + ' needs its own visible context');
  return page;
}
const state = page => page.evaluate(() => JSON.parse(window.render_game_to_text()));
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 30000, polling: 80 }).then(handle => handle.dispose());
async function shot(page, name) {
  if (flag('no-shots')) return;
  await page.screenshot({path:join(out, name + '.png'),timeout:30000,mask:[page.locator('.sl-arrival input:visible')]});
  report.captures.push(name + '.png');
}
async function enterGuest(page) {
  await page.locator('#start-run').click();
  await until(page, () => {
    const button=document.querySelector('#start-run');
    return button.closest('[hidden]') || (!button.disabled && button.textContent==='Enter game');
  });
  if (await page.locator('#start-run').isVisible()) await page.locator('#start-run').click();
}
const waitPlay = page => until(page, () => {
  const s = JSON.parse(window.render_game_to_text());
  return s.mode === 'play' && s.crew.length === 1;
});
const settle = async page => {
  await until(page, () => window.__SILENCE__.inspect().terrain.pendingNear === 0);
  await wait(340);
};
const captureTimes=[.8,1.18,1.75,2.45,3];
async function observe(host,guest,yaw){
  const first=(await state(host)).player;
  await guest.evaluate(({victim,yaw})=>{
    const g=window.__SILENCE__,dx=-Math.sin(yaw),dz=-Math.cos(yaw);
    // Perpendicular to the charge, far enough from either landing side.
    const x=victim.x+dz*6.7+.13*dx,z=victim.z-dx*6.7+.13*dz;
    g.teleport(x,z);
    const [ex,ey,ez]=g.snap();
    const sx=ex-victim.x,sz=ez-victim.z;
    g.look(Math.atan2(sx,sz),Math.atan2(victim.y+1.49-ey,Math.hypot(sx,sz)));
    g.snap();
  },{victim:first,yaw});
  await settle(guest);
  const observer=(await state(guest)).player;
  const distance=Math.hypot(first.x-observer.x,first.z-observer.z);
  assert.ok(distance>5&&distance<8,'side camera is clear of the charge');
  report.staging={host:[first.x,first.z],guest:[observer.x,observer.z],yaw};
  await shot(guest,'witness-position');
}
async function captureAttack(page){
  if(flag('no-shots'))return;
  await page.evaluate(async ({targets,close})=>{
    const source=document.querySelector('canvas[aria-label*="First-person"]');
    if(!source)throw new Error('Missing game canvas');
    const frames=window.coopAttackFrames=[];
    const {lineOfSight}=await import('/game/render/props/interaction.ts');
    let staging;
    function frameWitness(body){
      // The Listener is free to pick either participant, even when provoked
      // near the host. Once it commits, place only the observer off its axis.
      const g=window.__SILENCE__,{THREE}=g.perf.handles();
      const s=JSON.parse(window.render_game_to_text()),p=s.crew[0][1];
      const x=p.x-(s.listener?.x??body.bite[0]),z=p.z-(s.listener?.z??body.bite[2]);
      const length=Math.hypot(x,z)||1,dx=x/length,dz=z/length;
      const side=body.side??1;
      const target=new THREE.Vector3(p.x-.62*dx,p.y+(close?1.27:1.4),p.z-.62*dz);
      const landing=new THREE.Vector3(p.x+1.65*dx+2.15*side*dz,p.y+.35,p.z+1.65*dz-2.15*side*dx);
      const angles=close?[1.75,.65,1.29,1.55]:[1.57,-1.57,1.23,-1.23];
      let best;
      for(const theta of angles){
        const d=close?2.45:5.7,off=d*Math.sin(theta)*side,along=d*Math.cos(theta);
        g.teleport(target.x+off*dz+along*dx,target.z-off*dx+along*dz);
        const [ex,ey,ez]=g.inspect().position;
        const eye=new THREE.Vector3(ex,ey+1.69,ez);
        const solids=g.collisionProbe((ex+p.x)/2,(ez+p.z)/2).filter(c=>!c.tag?.startsWith('creature'));
        const visible=lineOfSight({nearby:()=>solids},eye,target);
        const clear=close||lineOfSight({nearby:()=>solids},eye,landing);
        const score=Number(visible)*3+Number(clear)-Math.abs(p.y-ey);
        if(!best||score>best.score)best={score,ex,ez,eye:eye.toArray(),target:target.toArray(),visible,clear,theta};
        if(visible&&clear&&Math.abs(p.y-ey)<.68)break;
      }
      const {ex,ez,eye}=best;
      g.teleport(ex,ez);
      const pitch=Math.atan2(target.y-eye[1],Math.hypot(ex-target.x,ez-target.z));
      g.look(Math.atan2(ex-target.x,ez-target.z),close?Math.max(-.32,Math.min(-.15,pitch)):pitch);
      staging=best;
    }
    // Copy in the frame that renders the moment, before WebGL discards its
    // buffer. Encode later so slow PNG compression never advances the pose.
    function record(){
      const state=window.__SILENCE__.run().scene;
      const body=state?.kind==='caught'?window.__SILENCE__.capture?.():undefined;
      const seconds=body?.t??state?.t;
      if(body&&!body.local&&!staging)frameWitness(body);
      if(state?.kind==='caught'&&seconds>=targets[frames.length]){
        const canvas=document.createElement('canvas');
        canvas.width=source.width;canvas.height=source.height;
        canvas.getContext('2d',{willReadFrequently:true}).drawImage(source,0,0);
        frames.push({canvas,t:seconds,body,staging,at:targets[frames.length]});
      }
      if(frames.length<targets.length)requestAnimationFrame(record);
    }
    requestAnimationFrame(record);
  },{targets:captureTimes,close:flag('close')});
}
async function saveAttack(page,label){
  if(flag('no-shots'))return;
  await until(page,n=>window.coopAttackFrames.length>=n,captureTimes.length);
  const timing=[];
  for(let i=0;i<captureTimes.length;i++){
    const {at,t,data,nonEmpty,body,staging}=await page.evaluate(i=>{
      const {at,t,canvas,body,staging}=window.coopAttackFrames[i];
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      let nonEmpty=false;
      for(let j=0;j<pixels.length;j+=256)if(pixels[j]+pixels[j+1]+pixels[j+2]>12){nonEmpty=true;break;}
      const data=canvas.toDataURL('image/png').split(',')[1];
      canvas.width=canvas.height=1;
      return {at,t,data,nonEmpty,body,staging};
    },i);
    const name=label+'-'+String(Math.round(at*1000)).padStart(4,'0')+'.png';
    await writeFile(join(out,name),Buffer.from(data,'base64'));
    timing.push({at,t:+t.toFixed(3),nonEmpty,body});
    if(staging)report.staging.observer=staging;
    report.captures.push(name);
  }
  report[label]=timing;
  console.log(label+' times',timing.map(f=>f.t));
}

// Use the real first-person view and focus ray. The camera height can change on a deck.
async function reach(page, id) {
  const found = await page.evaluate(async id => {
    const a=window.__SILENCE__, i=window.__WORLD__.interaction, target=i.position(id);
    if (!target) throw new Error('No prompt for ' + id);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const aim = () => {
      const [x,y,z]=a.snap(), dx=x-target.x, dz=z-target.z;
      a.look(Math.atan2(dx,dz),Math.atan2(target.y-y,Math.hypot(dx,dz)));
      a.snap();
    };
    if (i.focused?.id===id) return true;
    for (const radius of [1.32,1.81,1]) for (let k=0;k<12;k++) {
      const theta=k*Math.PI/6;
      a.teleport(target.x+Math.sin(theta)*radius,target.z+Math.cos(theta)*radius);
      // Give streaming, host packets and the camera a chance to settle at the
      // new location. Snapping dozens of candidates in one task starves all three.
      await frame();await frame();
      aim();
      await frame();
      if (i.focused?.id!==id) continue;
      aim();
      await frame();
      if(i.focused?.id===id) return true;
    }
    return false;
  },id);
  await settle(page);
  if (!found) assert.equal(await page.evaluate(()=>window.__WORLD__.interaction.focused?.id),id,'no usable sight line to '+id);
  await until(page, id=>window.__WORLD__.interaction.focused?.id===id,id);
}
async function use(page, id, done, arg) {
  await reach(page,id);
  await page.keyboard.down('e');
  try { await until(page,done,arg); }
  finally { await page.keyboard.up('e'); }
  await wait(160);
}
async function search(page, id, quiet=false) {
  const site=await page.evaluate(id=>window.__WORLD__.state.items[id].inCase,id);
  await use(page,'case:'+site, site=>window.__WORLD__.state.searched?.includes(site),site);
  await reach(page,'pickup:'+id);
  await wait(330);
  if(quiet){
    await page.keyboard.down('ControlLeft');
    await until(page,()=>JSON.parse(window.render_game_to_text()).player.crouch);
  }
  try {
    await use(page,'pickup:'+id,id=>window.__WORLD__.state.items[id].holder===window.__WORLD__.objectives.localPlayer,id);
  } finally { if(quiet)await page.keyboard.up('ControlLeft'); }
}
async function rejoin(host,guest,item){
  const identity=await guest.evaluate(()=>window.__SILENCE__.perf.instance);
  await guest.evaluate(()=>window.closeCoopTestConnection());
  await until(host,id=>window.__WORLD__.state.items[id].bank==='chest',item);
  await guest.locator('#start-run').waitFor({state:'visible'});
  stage('Guest dropped, '+item+' returned to chest');
  await enterGuest(guest);
  await Promise.all([waitPlay(host),waitPlay(guest)]);
  assert.equal(await guest.evaluate(()=>window.__SILENCE__.perf.instance),identity);
  await until(guest,id=>window.__WORLD__.state.items[id].bank==='chest'&&!window.__SILENCE__.bike().load,item);
  if(await guest.evaluate(()=>window.__SILENCE__.bike().mounted))await guest.keyboard.press('e');
  await use(guest,'bank:chest:take',id=>!!window.__WORLD__.state.items[id].holder,item);
  await until(host,id=>!!window.__WORLD__.state.items[id].holder,item);
  stage('Rejoined without rebuilding and recovered '+item);
}
async function cargo(host,guest){
  const id='call-fuel';
  await use(guest,'pickup:'+id,id=>!!window.__WORLD__.state.items[id].holder,id);
  await until(host,id=>!!window.__WORLD__.state.items[id].holder,id);
  await guest.evaluate(()=>{window.__SILENCE__.look(-2.44,0);window.__SILENCE__.rideNow();});
  await until(guest,()=>window.__SILENCE__.bike().load==='jerry');
  await until(host,()=>JSON.parse(window.render_game_to_text()).crew[0]?.[1].bike);
  await guest.keyboard.down('a');
  try{
    await until(host,()=>JSON.parse(window.render_game_to_text()).crew[0]?.[1].riding?.steer>.4);
    await shot(host,'cargo');
  }finally{await guest.keyboard.up('a');}
  await guest.keyboard.press('e');
  await until(guest,()=>!window.__SILENCE__.bike().mounted&&!window.__SILENCE__.bike().load);
  assert.equal((await state(guest)).player.inventory.hand?.id,id);
  await shot(guest,'dismounted-can');
  await guest.evaluate(({x,z})=>{
    const g=window.__SILENCE__,[gx,,gz]=g.inspect().position;
    g.look(Math.atan2(gx-x,gz-z),0);g.equipTorch();
  },(await state(host)).player);
  await until(host,()=>!!JSON.parse(window.render_game_to_text()).crew[0]?.[1].torch);
  await wait(340);await shot(host,'hiker-with-can-and-torch');
  await guest.evaluate(()=>window.__SILENCE__.perf.torch(false));
  await until(host,()=>!JSON.parse(window.render_game_to_text()).crew[0]?.[1].torch);
  if(flag('lights')){
    await until(host,()=>JSON.parse(window.render_game_to_text()).crew[0]?.[1].torchOwned===true);
    await wait(350);await shot(host,'torch-at-hip');
  }
  await guest.evaluate(()=>window.__SILENCE__.rideNow());
  await until(guest,()=>window.__SILENCE__.bike().load==='jerry');
  if(flag('lights')){
    await guest.evaluate(()=>{
      const g=window.__SILENCE__,p=JSON.parse(window.render_game_to_text()).player;
      g.look(p.yaw,-.96);g.perf.torch(true);
    });
    await guest.keyboard.down('a');
    try{
      await until(host,()=>{
        const p=JSON.parse(window.render_game_to_text()).crew[0]?.[1];
        const hiker=window.__SILENCE__.perf.handles().scene.getObjectByName('Hiker '+(p.slot+1));
        return p.bike&&p.torch&&p.riding?.steer>.4&&hiker?.getObjectByName('Headlamp')?.visible&&
          !hiker.getObjectByName('Hiker torch')?.visible;
      });
      await wait(380);
      await Promise.all([shot(guest,'hands-on-bars'),shot(host,'mounted-headlamp')]);
    }finally{await guest.keyboard.up('a');}
    await guest.evaluate(()=>window.__SILENCE__.perf.torch(false));
    await until(host,()=>!JSON.parse(window.render_game_to_text()).crew[0]?.[1].torch);
    stage('Torch lowered on foot and switched to the hood on a loaded turn');
  }
  stage('Rattle load, live steering and dismount checked');
  await rejoin(host,guest,id);
  await guest.keyboard.press('q');
  await until(host,id=>window.__WORLD__.state.items[id].status==='world',id);
  await until(guest,id=>window.__WORLD__.state.items[id].status==='world',id);
}

const field=page=>page.evaluate(()=>window.__SILENCE__.rescue());
const team=(fn,arg)=>Promise.all([pages.host,pages.guest].map(page=>until(page,fn,arg)));
const localId=page=>page.evaluate(()=>window.__WORLD__.objectives.localPlayer);
async function firstAid(host,guest){
  const site='trailhead-board',id='aid:'+site;
  assert.equal((await field(host)).kits,1);
  if(!(await guest.evaluate(site=>window.__WORLD__.state.searched?.includes(site),site))){
    await use(guest,'case:'+site,site=>window.__WORLD__.state.searched?.includes(site),site);
  }
  await reach(guest,id);
  await shot(guest,'first-aid');
  await guest.keyboard.press('e');
  await team(site=>{
    const r=window.__SILENCE__.rescue();
    return r.kits===2&&r.claimed.filter(k=>k===site).length===1;
  },site);
  for(const page of [host,guest]){
    const enabled=await page.evaluate(id=>window.__WORLD__.interaction.entries().find(e=>e.id===id)?.enabled,id);
    assert.ok(!enabled,'a claimed kit cannot be collected again');
  }
  stage('One search kit credited to both hikers');
}
async function approach(helper,target,move=true){
  const found=await helper.evaluate(async({target,move})=>{
    const g=window.__SILENCE__,frame=()=>new Promise(r=>requestAnimationFrame(r));
    for(let i=0;i<=(move?15:0);i++){
      if(move){
        const yaw=i*Math.PI/4,d=i<8?1.41:.84;
        g.teleport(target.x+d*Math.sin(yaw),target.z+d*Math.cos(yaw));
      }
      const [x,y,z]=g.inspect().position;
      g.look(Math.atan2(x-target.x,z-target.z),Math.atan2(target.y-y-1.42,Math.hypot(x-target.x,z-target.z)));
      await frame();await frame();await frame();
      const hud=document.querySelector('.sl-rescue.sl-near:not([hidden]) span');
      if(hud&&/carry/i.test(hud.textContent))return true;
    }
    return false;
  },{target,move});
  assert.ok(found,'clear sight and valid range to help the downed hiker');
  await wait(230);
}
async function checkPassenger(patient,helper,by){
  const view=page=>page.evaluate(()=>window.__SILENCE__.perf.handles().camera.quaternion.toArray());
  const [patientBefore,helperBefore,q]=await Promise.all([state(patient),state(helper),view(patient)]);
  await patient.keyboard.down('w');
  try{
    for(const key of ['e','t','q'])await patient.keyboard.press(key);
    await patient.mouse.move(width*.46,height*.53);
    await patient.mouse.down();
    try{await patient.mouse.move(width*.74,height*.57,{steps:6});}
    finally{await patient.mouse.up();}
    await wait(440);
  }finally{await patient.keyboard.up('w');}
  const [now,carrying,r]=await Promise.all([state(patient),state(helper),view(patient)]);
  const look=2*Math.acos(Math.min(1,Math.abs(r.reduce((sum,x,i)=>sum+x*q[i],0))));
  assert.ok(look>.08,'mouse look rotates the passenger view');
  assert.ok(Math.abs(now.player.yaw-patientBefore.player.yaw)>.08,'passenger yaw follows the mouse');
  assert.equal(now.rescue.down[0]?.carrier,by);
  assert.equal(carrying.mode,'carrying');
  assert.equal(carrying.rescue.down[0]?.carrier,by);
  assert.equal(carrying.rescue.down[0]?.help,undefined);
  assert.equal(now.rescue.kits,patientBefore.rescue.kits);
  assert.deepEqual(now.player.inventory,patientBefore.player.inventory);
  assert.deepEqual(carrying.player.inventory,helperBefore.player.inventory);
  assert.ok(!carrying.mark||carrying.mark.by===helperBefore.mark?.by,'passenger cannot mark the map mid-lift');
  const a=helperBefore.player,b=carrying.player;
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<.06&&Math.abs(a.yaw-b.yaw)<.03,'only the carrier can steer');
  report.passengerLookRadians=+look.toFixed(3);
  stage('Passenger camera rotates independently while movement, use, mark and drop remain locked');
}
async function rescue(host,guest){
  await team(()=>window.__SILENCE__.rescue().down.length===1);
  await host.evaluate(()=>window.__SILENCE__.perf.drive(true,false));
  const first=await field(host),fallen=first.down[0];
  const hostId=await localId(host),guestId=await localId(guest);
  const [patient,helper]=fallen.id===hostId?[host,guest]:[guest,host];
  const by=patient===host?guestId:hostId;
  assert.equal(first.kits,flag('aid')?2:1);
  assert.equal(fallen.id,await localId(patient));
  const [day,kit]=[(await state(patient)).day,first.kits];
  assert.equal(day,1);
  await until(patient,()=>JSON.parse(window.render_game_to_text()).mode==='down');
  await approach(helper,fallen.pose);
  await Promise.all([shot(helper,'reach-friend'),shot(patient,'down')]);
  await helper.keyboard.press('q');
  await team(by=>window.__SILENCE__.rescue().down[0]?.carrier===by,by);
  const here=(await state(helper)).player;
  await patient.evaluate(yaw=>window.__SILENCE__.look(yaw+1.06,-.07),here.yaw);
  await helper.evaluate(yaw=>window.__SILENCE__.look(yaw,-.83),here.yaw);
  await wait(890);
  await Promise.all([shot(helper,'shoulders'),shot(patient,'being-carried')]);
  stage('Both perspectives of the lift');
  await checkPassenger(patient,helper,by);

  // The actual walk is driven by keys. Try a different direction if a tree
  // blocks the original route, without moving either actor by a dev hook.
  let distance=0;
  for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2]){
    await helper.evaluate(yaw=>window.__SILENCE__.look(yaw,-.09),here.yaw+angle);
    await helper.keyboard.down('w');
    try {
      for(let i=0;i<12;i++){
        await wait(220);
        const p=(await state(helper)).player;
        distance=Math.hypot(p.x-here.x,p.z-here.z);
        if(distance>=2.2)break;
        if(i===4&&distance<.28)break;
      }
    } finally {await helper.keyboard.up('w');}
    if(distance>=2.2)break;
  }
  assert.ok(distance>=2,'walked at least two metres with the passenger');
  await wait(350);
  const carried=(await state(helper)).player;
  await until(patient,({x,z})=>{
    const p=JSON.parse(window.render_game_to_text()).crew[0]?.[1];
    return !!p&&Math.hypot(p.x-x,p.z-z)<.15;
  },carried);
  await patient.evaluate(yaw=>window.__SILENCE__.look(yaw-.73,-.13),carried.yaw);
  await wait(360);
  await shot(patient,'carried-walk');
  await helper.keyboard.press('q');
  await team(()=>{const d=window.__SILENCE__.rescue().down[0];return !!d&&!d.carrier;});
  const dropped=(await field(host)).down[0];
  assert.ok(dropped.serial>fallen.serial);
  assert.ok(Math.hypot(dropped.pose.x-carried.x,dropped.pose.z-carried.z)<1.4);
  await approach(helper,dropped.pose,false);
  await patient.evaluate(yaw=>window.__SILENCE__.look(yaw+1.91,-.14),carried.yaw);
  await wait(610);await patient.keyboard.press('t');
  await team(({id,x,z})=>{
    const m=JSON.parse(window.render_game_to_text()).mark;
    return m?.by===id&&Math.hypot(m.x-x,m.z-z)<.15;
  },{id:fallen.id,x:dropped.pose.x,z:dropped.pose.z});
  await shot(helper,'set-down');
  stage('Walk, set-down and the new distress mark replicated');
  await helper.keyboard.down('e');
  try{
    await team(by=>window.__SILENCE__.rescue().down[0]?.help?.by===by,by);
    await wait(910);
    await Promise.all([shot(helper,'giving-aid'),shot(patient,'receiving-aid')]);
    await patient.evaluate(yaw=>window.__SILENCE__.look(yaw-1.42,-.22),carried.yaw);
    await wait(425);
    await shot(patient,'aid-side');
    await team(({id,kits})=>{
      const s=window.__SILENCE__.rescue();
      return s.down.length===0&&s.kits===kits-1&&s.returned.some(r=>r.id===id);
    },{id:fallen.id,kits:kit});
  }finally{await helper.keyboard.up('e');}
  await Promise.all([waitPlay(host),waitPlay(guest)]);
  await wait(540);
  const revived=(await state(patient)).player;
  assert.ok(Math.hypot(revived.x-dropped.pose.x,revived.z-dropped.pose.z)<.65);
  for(const page of [host,guest])assert.equal((await state(page)).day,day);
  assert.equal((await state(guest)).player.inventory.hand?.id,'patch');
  await Promise.all([shot(helper,'friend-revived'),shot(patient,'on-your-feet')]);
  report.rescue={patient:patient===host?'host':'guest',distance:+distance.toFixed(2),day,kitsRemaining:kit-1};
  stage('First aid restored the hiker and kept gear on day '+day);
}
async function wipe(host,guest){
  const id=await localId(guest);
  await host.evaluate(id=>window.__SILENCE__.die(id),id);
  await team(id=>window.__SILENCE__.rescue().down[0]?.id===id,id);
  await host.evaluate(()=>window.__SILENCE__.die());
  await team(()=>{const s=JSON.parse(window.render_game_to_text());return s.day===2&&s.mode==='play';});
  assert.equal((await state(guest)).player.inventory.hand?.id,'patch');
  for(const page of [host,guest])assert.equal((await field(page)).down.length,0);
  stage('Full crew wipe, shared dawn and retained gear');
}

async function pebbleCheck(host,guest) {
  const spot=await host.evaluate(async()=>{
    const {pebbleSites}=await import('/game/sim/world/pebble-sites.ts');
    return pebbleSites()[0];
  });
  const key='pebble:'+spot.id;
  for(const page of [host,guest]){
    assert.equal((await state(page)).player.pebbles,0);
    await page.evaluate(({x,z})=>window.__SILENCE__.teleport(x,z+1),spot);
    await until(page,id=>!!window.__WORLD__.interaction.position(id),key);
  }
  await reach(guest,key);
  const old=await host.evaluate(()=>window.__SILENCE__.run().noise.loudest?.loudness??0);
  await guest.keyboard.press('e');
  await until(guest,()=>JSON.parse(window.render_game_to_text()).player.pebbles===1);
  for(const page of [host,guest])await until(page,id=>!window.__WORLD__.interaction.position(id),key);
  assert.equal((await state(host)).player.pebbles,0,'only the guest pocketed the stone');
  await guest.evaluate(()=>{const g=window.__SILENCE__;g.look(0,-.25);g.snap();});
  await guest.keyboard.press('r');
  await until(guest,()=>JSON.parse(window.render_game_to_text()).player.pebbles===0);
  await until(host,old=>window.__SILENCE__.run().noise.loudest?.loudness>old,old);
  const alarm=await host.evaluate(()=>window.__SILENCE__.run().noise.loudest);
  assert.ok(alarm.loudness>=.7&&Math.hypot(alarm.x-spot.x,alarm.z-spot.z)<50,'host heard the landing');
  stage('One shared pebble claimed, thrown and heard by the host');
}

async function run() {
  stage('Opening host');
  const host=await open('host',url.href);
  await host.locator('#room-action').click();
  const link=host.locator('.sl-arrival input');
  await link.waitFor({state:'visible'});
  const invitation=await link.inputValue();
  assert.equal(new URL(invitation).origin,url.origin);
  assert.equal(new URL(invitation).searchParams.get('seed'),String(seed));
  assert.match(new URL(invitation).hash,/^#room=[\w-]{16}$/);
  stage('Opening invited guest');
  const guest=await open('guest',invitation);
  await enterGuest(guest);
  await until(guest,()=>JSON.parse(window.render_game_to_text()).mode==='waiting'&&
    !!window.__WORLD__.state.packs[window.__WORLD__.objectives.localPlayer]);
  assert.equal((await state(host)).elapsed,0);
  await wait(1050);await shot(guest,'guest-waiting');
  stage('Lobby paused, starting together');
  await host.locator('#start-run').click();
  await Promise.all([waitPlay(host),waitPlay(guest)]);
  const [a,b]=await Promise.all([state(host),state(guest)]);
  assert.equal(a.seed,b.seed);assert.equal(a.day,b.day);assert.ok(Math.abs(a.hours-b.hours)<.5);
  assert.equal(a.route,null);assert.equal(b.route,null);
  assert.equal(b.player.inventory.hasPack,true);
  const apart=Math.hypot(a.player.x-b.player.x,a.player.z-b.player.z);
  assert.ok(apart>1.4&&apart<5,'crew starts together in different spots around the cabin table');
  const owner=a.player.parked,bay=b.player.parked;
  assert.ok(owner&&bay&&Math.hypot(owner.x-bay.x,owner.z-bay.z)>.94,'separate bicycle bays');
  await until(host,bay=>{
    const park=JSON.parse(window.render_game_to_text()).crew[0]?.[1].parked;
    return park&&Math.hypot(park.x-bay.x,park.z-bay.z)<.05;
  },bay);
  await wait(680);
  await Promise.all([shot(host,'host-wake'),shot(guest,'guest-wake')]);
  await guest.keyboard.down('ControlLeft');
  await until(host,()=>JSON.parse(window.render_game_to_text()).crew[0]?.[1].crouch);
  await guest.keyboard.up('ControlLeft');
  await until(host,()=>!JSON.parse(window.render_game_to_text()).crew[0]?.[1].crouch);
  await guest.keyboard.press('t');
  await until(host,()=>!!JSON.parse(window.render_game_to_text()).mark);
  await until(guest,()=>!!JSON.parse(window.render_game_to_text()).mark);
  await host.keyboard.press('Tab');
  await until(host,()=>JSON.parse(window.render_game_to_text()).mode==='map');
  await wait(600);await shot(host,'shared-mark');
  stage('Breath and map mark shared');
  await host.keyboard.press('1');
  await until(host,()=>JSON.parse(window.render_game_to_text()).route==='boat');
  await host.keyboard.press('Tab');
  assert.equal((await state(guest)).route,null);
  await guest.keyboard.press('Tab');
  await until(guest,()=>JSON.parse(window.render_game_to_text()).mode==='map');
  await guest.keyboard.press('2');
  await until(guest,()=>JSON.parse(window.render_game_to_text()).route==='mine');
  await guest.keyboard.press('Tab');
  await Promise.all([waitPlay(host),waitPlay(guest)]);
  assert.equal((await state(host)).route,'boat');
  stage('Host chose boat and guest chose mine independently');
  if(flag('pebbles'))await pebbleCheck(host,guest);
  await host.evaluate(({x,z,yaw})=>{
    const dx=Math.sin(yaw)*3.25-Math.cos(yaw)*1.6,dz=Math.cos(yaw)*3.25+Math.sin(yaw)*1.6;
    window.__SILENCE__.teleport(x+dx,z+dz);window.__SILENCE__.look(Math.atan2(dx,dz),-.19);
  },bay);
  await settle(host);await shot(host,'assigned-bikes');
  await reach(guest,'bicycle:ride');
  await guest.keyboard.press('e');
  await until(host,()=>JSON.parse(window.render_game_to_text()).crew[0]?.[1].bike);
  await settle(host);await shot(host,'rider');
  await guest.keyboard.down('w');
  try{await until(host,()=>Math.abs(JSON.parse(window.render_game_to_text()).crew[0]?.[1].riding?.crank)>.1);}
  finally{await guest.keyboard.up('w');}
  await guest.keyboard.press('e');
  await until(host,()=>!!JSON.parse(window.render_game_to_text()).crew[0]?.[1].parked);
  const stopped=(await state(host)).crew[0][1].parked;
  assert.ok(Math.hypot(stopped.x-bay.x,stopped.z-bay.z)>.04,'pedal motion changed the parked position');
  await wait(400);await shot(host,'hiker');
  stage('Distinct bicycles, riding and dismount shared');
  if (flag('crew-only')) return;

  // Disable incidental captures during the staged network checks. The host still
  // runs the real clock, collision, station, inventory, door and rendering logic.
  await host.evaluate(()=>window.__SILENCE__.perf.drive(true,false));
  await host.evaluate(()=>window.__SILENCE__.setDoor('cabin',true));
  await until(guest,()=>window.__WORLD__.doors.get('cabin').target>.5);
  await host.evaluate(()=>window.__SILENCE__.setDoor('cabin',false));
  await until(guest,()=>window.__WORLD__.doors.get('cabin').target<.5);
  stage('Door replicated');
  if(flag('cargo')||flag('lights'))await cargo(host,guest);
  stage('Searching a tool case');
  await search(guest,'patch');
  await until(host,()=>!!window.__WORLD__.state.items.patch.holder);
  await shot(guest,'gear-in-hand');
  await rejoin(host,guest,'patch');
  if(flag('aid'))await firstAid(host,guest);
  if(hunt){
    const yaw=bay.yaw-Math.PI;
    await observe(host,guest,yaw);
    await host.evaluate(({yaw,hour})=>{
      const g=window.__SILENCE__;
      g.perf.drive(true,true);g.perf.hold();g.setFlying(false);g.setDay(1,hour<19.5?19.75:hour);
      g.look(yaw,0);g.snap();g.creatureHunt();
    },{yaw,hour:Number(value('hour','19.75'))});
    await Promise.all([captureAttack(host),captureAttack(guest)]);
    await Promise.all([host,guest].map(page=>until(page,()=>!!JSON.parse(window.render_game_to_text()).listener?.warning)));
    stage('Warning shared before the grab');
    await Promise.all([host,guest].map(page=>until(page,()=>JSON.parse(window.render_game_to_text()).mode==='caught')));
    const hour=Number(value('hour','19.75'));
    if(hour<19.5)await host.evaluate(h=>window.__SILENCE__.setDay(1,h),hour);
    await until(host,()=>typeof window.__SILENCE__.capture()?.local==='boolean');
    const local=await host.evaluate(()=>window.__SILENCE__.capture().local);
    report.staging.taken=local?'host':'guest';
    await Promise.all([saveAttack(local?host:guest,'victim'),saveAttack(local?guest:host,'witness')]);
    stage('Catch shared');
  }else await host.evaluate(()=>window.__SILENCE__.die());
  await rescue(host,guest);
  if(flag('wipe'))await wipe(host,guest);
  await wait(3300);
  await search(host,'cord',true);
  await until(guest,()=>!!window.__WORLD__.state.items.cord.holder);
  stage('Cord released quietly');
  await use(guest,'exit:stern',()=>window.__WORLD__.state.repairs.patch);
  await until(host,()=>window.__WORLD__.state.repairs.patch);
  await use(host,'exit:stern',()=>window.__WORLD__.state.repairs.cord);
  await until(guest,()=>window.__WORLD__.state.repairs.cord);
  assert.equal((await state(host)).route,'boat');
  assert.equal((await state(guest)).route,'mine');
  stage('Both repairs synced without changing either plan');
  for(let n=1;n<=3;n++){
    await until(guest,()=>/pull starter/i.test(window.__WORLD__.interaction.text));
    await use(guest,'exit:stern',n=>window.__WORLD__.state.repairs.pulls===n,n);
    await until(host,n=>window.__WORLD__.state.repairs.pulls===n,n);
  }
  await use(guest,'exit:stern',()=>window.__WORLD__.state.phase==='escaped');
  await until(host,()=>window.__WORLD__.state.phase==='escaped');
  for(const page of [host,guest])assert.equal((await state(page)).repairs.exit,'boat');
  stage('Both clients escaped on the launch');
  await wait(900);await shot(guest,'departure');
}
try {
  await run();
  assert.deepEqual(report.errors,[]);
  if(hunt&&!flag('no-shots')&&!flag('crew-only')){
    for(const label of ['victim','witness'])assert.ok(report[label].every(f=>f.nonEmpty),label+' contains an empty WebGL capture');
    assert.ok(report.victim.every(f=>f.body?.local===true),'the victim should see the capture from their own camera');
    assert.ok(report.witness.every(f=>f.body?.local===false),'the other hiker should witness the capture from the side');
  }
  report.ok=true;
} catch(error) {
  report.ok=false;report.reason=clean(error.stack??error);
  for (const [name,page] of Object.entries(pages)) if (!page.isClosed()) {
    await shot(page,'failure-'+name).catch(()=>{});
    await state(page).then(s=>{report[name]={mode:s.mode,day:s.day,hours:s.hours,focus:s.focus,guide:s.guide,player:s.player,crew:s.crew.length,repairs:s.repairs,rescue:s.rescue,listener:s.listener};}).catch(()=>{});
  }
  console.error(report.reason);
  process.exitCode=1;
} finally {
  clearInterval(guard);
  await browser.close();
  await writeFile(join(out,'run.json'),JSON.stringify(report,null,2));
  console.log(report.ok?'PASS':'FAIL',report.sockets);
}
