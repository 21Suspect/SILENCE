import { guardUnlitLights, loopPlainLights } from '../render/gpu/light-guards';
import { installEvenSky } from '../render/gpu/even-sky';
import { centreCoverage } from '../render/world/foliage-shading';
import { drawShadowDepth, installShadowDepth, shadowDrawn } from '../render/gpu/shadow-depth';
import { litInEveryPass } from '../render/world/pass-lights';
import * as THREE from 'three';
import { WORLD_V2, WORLD_SEED } from '../sim/world/world-flags';
import { createWorldV2, doorAt, bedPlan, bedWakePoint } from '../render/props/world-v2';
import { jobNote } from '../render/props/jobs-runtime';
import { channelOffset } from '../sim/world/world-noise';
import {readSettings,keyLabel,actionKeys,type Action} from './settings';
import { createTerrain, heightAt, exclusion, riverX, roadZ, pathX } from '../render/world/terrain';
import { createForest } from '../render/world/forest';
import { createAtmosphere } from '../render/world/atmosphere';
import { createSkyField } from '../render/world/sky-field';
import { ForestAudio } from '../audio/audio';
import { createEncounters } from '../render/creature/encounters';
import { createCaptureScene } from '../render/creature/capture-scene';
import { captureFov, catchUp, type CaptureStamp } from '../sim/player/capture';
import { creatureBuildings } from '../sim/creature/buildings';
import { catchLesson } from '../sim/creature/catch-lesson';
import worldAssets from '../data/world-assets.json';
import { createStory } from '../render/props/story';
import { createStableSunShadow, installSunBlend } from '../render/world/shadows';
import { renderRatio, configureAuto } from './quality';
import { detectDevice, describeDevice } from './device';
import { createAutoQuality, effectivePicture, nextStep, AUTO_KEY, STEP_MS } from './auto-quality';
import type { QualityLevel } from './quality-levels';
import { createGpuTimer } from '../render/gpu/gpu-timer';
import { createCollisionWorld, moveCharacter, characterSupportAt, solidContact, yieldingPace } from '../sim/world/collision';
import { hikersAbout } from '../sim/world/stem-sway';
import { createAdmin } from '../ui/admin';
import { createSky } from '../render/world/sky';
import { createFarForest } from '../render/world/far-forest';
import { createFarScatter } from '../render/world/far-scatter';
import { createFarPlants } from '../render/world/far-plants';
import { createFarShadow } from '../render/world/far-shadow';
import { bakeFarForest } from '../render/world/mountain-bake-run';
import { biomeAt, riverSurfaceAt, WORLD_DESTINATIONS, terrainHeightStats, surveyHeightAt } from '../sim/world/world';
import { createFlashlight, installSoftNearLights } from '../render/props/flashlight';
import { createTapTracker } from './tap';
import type { EncounterView } from '../sim/creature/encounter-visibility';
import type { NoiseEvent as CreatureNoise } from '../sim/creature/creature-brain';
import { NOISE, footstepNoise, createFootfalls } from '../sim/noise/noise-scale';
import { createRun, RUN, runClockRate, openingGrace, type RunEvent, type SleepResult } from '../sim/run/run';
import { createDayNoise } from '../sim/run/day-noise';
import { surfaceAt, stepSurfaceOf, WATER_DEPTH } from '../sim/world/surface';
import type { CreatureSenses, CreatureMode } from '../render/creature/encounters';
import { canCallRescue, canSprint, heldItem, heldKind, isHeavy, rewindClock, type ObjectiveEvent, type Exit } from '../sim/objectives/objectives';
import { clockText, EXIT_NAME, GEAR, pickupAlert, planStatus, routeClue, routeOf, routeProgress, type Goal } from '../sim/objectives/guide';
import { createFieldNotes } from '../sim/run/field-cases';
import { createFieldHud } from '../ui/field-hud';
import { createGroundPebbles } from '../render/props/ground-pebbles';
import { createPebble, PEBBLE_CAPACITY } from '../sim/player/pebble';
import { createFlares } from '../render/props/flares';
import { FLARE, throwFlare } from '../sim/player/flare';
import { createObjectiveHud } from '../ui/objective-hud';
import { createCompassStrip } from '../ui/compass-strip';
import { createInventory } from '../ui/inventory';
import { createIslandMap } from '../ui/island-map';
import { createPlaceBanner, createBannerTracker } from '../ui/place-banner';
import { placeAt } from '../sim/world/places';
import { createPerfOverlay, PERF_OVERLAY_KEY } from '../ui/perf-overlay';
import { MOUNTAIN_LAIR, lairRock } from '../sim/world/lair';
import { POI_PLACEMENTS, LANDING_PAD, HIDE_SITES, placeLocal } from '../sim/world/world-layout';
import { createBicycle, BICYCLE, cabinBikeBay } from '../sim/player/bicycle';
import { createBicycleView } from '../render/props/bicycle';
import { landingMaterial } from '../audio/impact-surface';
import { createBicycleAudio } from '../audio/bicycle-audio';
import { angleDelta } from '../render/props/bicycle-math';
import { islandRoutes as islandRoutesFrom } from '../sim/world/island-routes';
// Lives are retired (the run keeps everything and only loses time, game/sim/run/run.ts); lives.ts stays for the timing of being taken.
import { grabTimeline, GRAB } from '../sim/player/lives';
import { createPerfProbe, drawList, shadowInstanceCulling, textureReport, countProgramLookups } from '../dev/perf-probe';
import { createTravelLog } from '../dev/travel-log';
import { perfOn, perfSwitches } from './perf-flags';
import { createGpuWarmup } from '../render/gpu/gpu-warmup';
import { createTextureSlicer } from '../render/gpu/texture-slicer';
import { createDecodeAhead } from '../render/gpu/decode-ahead';
import { createTextureCompressor, materialTextures } from '../render/gpu/texture-compressor';
import { createSlice, runSlice } from './time-slice';
import { onContextLoss, rebuildBaked } from '../render/gpu/context-loss';
import { filterFor, isCard, setAnisotropy } from '../render/gpu/filter-policy';
import { limitLod } from '../render/props/prop-textures';
import { createShadowProgramWarmer } from '../render/gpu/shadow-programs';
import { steadyDepthPrograms } from '../render/gpu/shadow-variants';
import { createStamina, sprintFov } from '../sim/player/stamina';
import { createLocomotion, lowestCeiling, slopeAlong, sprintsToward, targetSpeed, LOCOMOTION } from '../sim/player/locomotion';
import { createTabGuard, movementKeys, requestLook, type KeyboardLock } from './input-guard';
import { createStaminaHud } from '../ui/stamina-hud';
import { createLoadingHud, type LoadingHud } from '../ui/loading-hud';
import { createLoadingProgress } from '../ui/loading-progress';
import { waterDepthAt, wadeSpeedFactor, limitWading } from '../sim/world/water-depth';
import { exposureOf, type Grade } from '../render/post/final-image';
import { setRoomFill } from '../render/props/prop-materials';
import { LIGHT_TUNING } from './light-tuning';
import { createCoop } from './coop';
import { createPartyGame } from './party-game';
import { createFieldRescue } from './field-rescue';
import { createCrew } from '../render/props/crew';
import { createHides, type Hides } from '../render/props/hides';
import { createBodyCam } from '../render/props/body-cam';
import { createFirstAidHands } from '../render/props/first-aid-hands';
import { RESCUE } from '../sim/run/rescue';
import { aimsAtOwnBike, blocksDismount, type Pose, type Sound } from '../sim/run/party';
import { createArrival } from '../ui/arrival';
import { createFrameLimit } from './frame-limit';

// Deep lakes and open sea support a swimming body, rather than a player
// walking across the bottom with the camera below the water surface.
const movementGround=(x:number,z:number)=>{
  const bed=heightAt(x,z),water=riverSurfaceAt(x,z);
  return water!==undefined?Math.max(bed,water-.95):bed;
};

/** `hud` is the loading corner main.ts made before this chunk arrived; without one (tools, tests) the game makes its own. */
export async function createGame(container:HTMLElement,hud?:LoadingHud):Promise<()=>void> {
  let saved:string|null=null;try{saved=localStorage.getItem('silence-settings');}catch{}
  const settings=readSettings(saved);
  const veil=document.createElement('div');veil.style.cssText='position:absolute;inset:0;background:#000;z-index:100;pointer-events:none;opacity:1';container.appendChild(veil);
  const channel=createCoop(WORLD_SEED);
  let entered=!WORLD_V2||!!(import.meta.env.DEV&&/\b(spider-lab|door-test|playtest)\b/.test(location.search));
  const arrival=entered?undefined:createArrival(container,channel,settings,()=>{entered=true;start(coarse);});
  let party:ReturnType<typeof createPartyGame>|undefined;
  let hides:Hides|undefined;
  let loading=true,loadCompleteAt=Infinity,pendingAssets=0,lastAsset=performance.now(),texturesDirty=true;
  // Where the start-up's synchronous building goes, stage by stage, in ms since createGame began (dev: __SILENCE__.perf.startup()).
  const startupAt=performance.now(),startupMarks:[string,number][]=[],startupMark=(stage:string)=>{startupMarks.push([stage,Math.round(performance.now()-startupAt)]);};
  // What the veil is still waiting for, marked each time it comes true (the last mark of each is the one that counts).
  const gates=new Map<string,boolean>(),gate=(name:string,open:boolean)=>{if(open&&!gates.get(name))startupMark(name);gates.set(name,open);};
  startupMarks.push(['createGame, ms after navigation',Math.round(startupAt)]);
  // The corner on the veil that says what is loading and how far along it is (ui/loading-hud.ts); it is fed from the counts below.
  const loadingHud=hud??createLoadingHud(container),loadingProgress=createLoadingProgress();
  // The world is built in stages with a painted frame between them, so the tab is never frozen for the whole build at once and the
  // corner says what is being built. Each stage is still one long task (the terrain, the forest and the props were 1.6 to 2.7 s each,
  // the whole build 6.6 s, on the Windows PC this was measured on). A hidden tab gets no frames: the timeout keeps it building.
  const buildStage=async(label:string,fraction:number)=>{
    loadingHud.update(loadingProgress.stage(label,fraction),performance.now());
    await new Promise<void>(resolve=>{let done=false;const go=()=>{if(!done){done=true;resolve();}};requestAnimationFrame(()=>setTimeout(go,0));setTimeout(go,100);});
  };
  const manager=THREE.DefaultLoadingManager,oldStart=manager.onStart,oldLoad=manager.onLoad,oldProgress=manager.onProgress;
  manager.onStart=()=>{pendingAssets++;lastAsset=performance.now();};manager.onLoad=()=>{pendingAssets=0;lastAsset=performance.now();};manager.onProgress=(url,loaded,total)=>{lastAsset=performance.now();texturesDirty=true;loadingProgress.asset(url,loaded,total);};
  const scene = new THREE.Scene();
  // The far plane reaches the sea's horizon: the island stands alone in open water, the sea drawn out to 16 km (river.ts). Depth
  // precision near the eye is set by the near plane alone (1/z), so this costs the near ground nothing.
  const camera = new THREE.PerspectiveCamera(69,window.innerWidth/window.innerHeight,.075,20000);
  camera.rotation.order='YXZ';camera.layers.enable(2);
  const handPose=camera.userData.handPose={phase:0,motion:0,running:0,landing:0,rack:false,reduced:false,slot:0,bodyYaw:0,height:1.69,mounted:false,
    leftShoulder:new THREE.Vector3(),rightShoulder:new THREE.Vector3(),leftBusy:false,rightBusy:false};
  // The field of view the settings ask for, eased towards; the sprint widening is added on top of it each frame.
  let baseFov=camera.fov;
  if(perfOn('lightGuards'))guardUnlitLights(perfOn('idleSlots'));if(perfOn('lightLoops'))loopPlainLights();if(perfOn('evenSky'))installEvenSky();if(perfOn('coverageEdge'))centreCoverage();
  const shadowDepth=installShadowDepth();
  // The torch's soft near field (flashlight.ts TORCH_NEAR): up close a point source's 1/d2 flashed the fixed exposure white.
  installSoftNearLights();
  // The sun's second shadow map (shadows.ts): carried to the lighting chunk in a light probe that lights nothing. Must run after the guard.
  installSunBlend();
  const renderer=new THREE.WebGLRenderer({antialias:false,powerPreference:'high-performance',alpha:false});
  // What this is running on (device.ts): the per-device policies are read from here, and the line in the console says which apply.
  const device=detectDevice(renderer.getContext());configureAuto(device.policy.nativeRows);scene.userData.device=device;
  // What is drawn (quality-levels.ts): a preset's values, the player's own while custom, or the level auto-quality.ts picks.
  // Computed, never written back over the player's values. `picture` is what is being drawn, `wanted` what it is heading for.
  const gpuTimer=createGpuTimer(renderer);
  const auto=createAutoQuality({device,timed:gpuTimer.available,fixed:!perfOn('autoQuality'),storage:{get:()=>localStorage.getItem(AUTO_KEY),set:text=>localStorage.setItem(AUTO_KEY,text)}});
  // Running: the level shown is the automatic one. Adjusting: it may also move (`?perf-off=autoQuality` holds it).
  const autoRunning=()=>!!auto.forced||settings.quality==='auto',autoAdjusting=()=>autoRunning()&&perfOn('autoQuality');
  const effective=()=>effectivePicture(settings,device,auto,perfOn('deviceAA'));
  let wanted=effective(),picture=wanted,steppedAt=0,drawnResolution=settings.resolution;
  console.info(`SILENCE: ${describeDevice(device)} (${device.discrete?'discrete':'shared-memory'} GPU, ${device.highDensity?'high':'standard'}-density screen).`);
  let pixelRatio=renderRatio(settings.resolution,window.innerWidth,window.innerHeight,window.devicePixelRatio);
  renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
  renderer.toneMapping=THREE.NoToneMapping;
  renderer.info.autoReset=false;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;steadyDepthPrograms(renderer);if(shadowDepth)drawShadowDepth(renderer);
  scene.userData.maxAnisotropy=renderer.capabilities.getMaxAnisotropy();
  renderer.domElement.setAttribute('aria-label','First-person view of a misty forest');
  renderer.domElement.tabIndex=0;
  container.appendChild(renderer.domElement);
  const hemi=new THREE.HemisphereLight(0xc5d7d4,0x383e29,1.0);scene.add(hemi);
  const sun=new THREE.DirectionalLight(0xffefd0,.95);
  sun.position.set(25,37,-68);sun.castShadow=true;sun.shadow.autoUpdate=false;
  // three lights only what shares a layer with the camera: the water's far reflection pass draws layer 3 (river.ts), and
  // without them the reflected mountains were lit by the environment alone, nearly black. The torch and the lamps join too.
  // Layer 1, the water pass's, is there for another reason (pass-lights.ts).
  litInEveryPass(sun);litInEveryPass(hemi);
  const sunProbe=new THREE.LightProbe();
  const sunShadow=createStableSunShadow(sun,renderer.capabilities.maxTextureSize,()=>perfOn('sunShadowThrottle'),sunProbe,renderer);
  scene.add(sun,sun.target,sunProbe);
  startupMark('renderer');const sky=createSky(renderer,scene,sun,hemi);startupMark('sky');
  // A new game starts at 13:00 on day 1, waking beside the cabin's bed (the trail spawn only if the model has none).
  const home=WORLD_V2?bedWakePoint():undefined;
  const player=home?new THREE.Vector3(home.x,heightAt(home.x,home.z),home.z):new THREE.Vector3(pathX(12),heightAt(pathX(12),12),12);
  // The sun's shadows over the whole island (far-shadow.ts): the distant ground and the forest cast into it and sample it.
  const farShadow=WORLD_V2?createFarShadow(renderer):undefined;
  startupMark('far shadow');await buildStage('Shaping the land',.01);const terrain=createTerrain(scene,player,renderer,farShadow);startupMark('terrain');
  await buildStage('Planting the forest',.02);const forest=createForest(scene,heightAt,exclusion,player,farShadow,()=>terrain.streamingStats);startupMark('forest');
  // The forest past the streamed trees, to the island's edge and up the range (far-forest.ts): the same trees, as impostors.
  const farForest=WORLD_V2?createFarForest(scene,renderer,forest.impostorSource,player,farShadow):undefined;
  let listenerTrees:Float32Array|undefined;
  // The forest floor's boulders, stumps, fallen trunks and branches past the streamed ones (far-scatter.ts): the same pieces, as impostors.
  const farScatter=WORLD_V2?createFarScatter(scene,renderer,forest.impostorSource,player,farShadow):undefined;
  // The undergrowth past its streamed ring (far-plants.ts): the same plants from the same ecology, as impostors, grown in a worker.
  const farPlants=WORLD_V2?createFarPlants(scene,renderer,forest.impostorSource,player,farShadow):undefined;startupMark('far forest, scatter and plants');
  // How much of the sky each spot sees through the trees (sky-field.ts): the ambient light's map, from the same layout.
  const skyField=WORLD_V2?createSkyField(renderer):undefined;
  if(farForest){
    void terrain.mountainTrees.then(d=>farForest.setRange(d.trees,d.horizons));
    void terrain.heightGridReady.then(grid=>{
      if(!grid||terrain.heightGrid!==grid)return;
      return bakeFarForest(grid.heights,grid.n,grid.step,grid.x0).then(d=>{
        if(terrain.heightGrid!==grid)return;
        listenerTrees=d.trees;farForest.setIsland(d);skyField?.setForest(d.trees,grid);farScatter?.setData(d);terrain.setFarGround(d.groundA,d.groundB);farPlants?.start(grid,player);
      });
    }).catch(error=>console.warn('SILENCE: distant forest unavailable.',error));
  }
  const story=createStory(scene,heightAt);startupMark('story');
  const collisions=createCollisionWorld();scene.userData.treesNear=(x:number,z:number,r:number)=>collisions.nearby(x,z,r);   // the fog shades itself under the crowns (atmosphere.ts)
  collisions.replace('story',story.solidColliders);
  if(WORLD_V2)collisions.replace('lair',[lairRock()]);
  let forestCollisionVersion=-1,terrainCollisionVersion=-1;
  startupMark('collisions');const atmosphere=createAtmosphere(renderer,scene,camera,terrain.water,sun,terrain.heightGrid??terrain.heightGridReady,farShadow,skyField);startupMark('atmosphere');
  const audio=new ForestAudio();audio.setVolumes(settings);
  let stepSound:'dirt'|'forest'|'wood'|'road'|'beach'|'water'='dirt';
  // The run (game/sim/run/run.ts): five days, dawn 06:00, a start at 13:00 on day 1. Being taken or sleeping moves the run's own time
  // (caught(), sleep()) and the clock is set to where it says: advance() is never called across such a jump, or it would count it twice.
  const gameRun=createRun(),dayNoise=createDayNoise();
  let hours:number=RUN.startHour;
  /** The objectives' clock: absolute game hours that never go back (a night past midnight belongs to the day it began in, so it adds 24). */
  const absHours=()=>(gameRun.day-1+(hours<RUN.dawnHour?1:0))*24+hours;
  // One stream of sounds for the creature. The rebuilt world owns it (the objectives' noises go there); the
  // classic world has only what the engine adds: footsteps and the torch switch.
  type Noise=Extract<ObjectiveEvent,{type:'noise'}>;
  const classicNoise=new Set<(e:Noise)=>void>();
  const noise={
    emit:(e:Noise)=>{if(world2)world2.noise.emit(e);else for(const listener of classicNoise)listener(e);},
    subscribe:(listener:(e:Noise)=>void)=>{if(world2)return world2.noise.subscribe(listener);classicNoise.add(listener);return()=>{classicNoise.delete(listener);};},
  };
  const flashlight=createFlashlight(scene,camera,heightAt,collisions,()=>{audio.flashlightClick();noise.emit({type:'noise',loudness:NOISE.torchClick,source:'flashlight',x:player.x,z:player.z});});
  // The run's machines as world-v2 reports them (the relay's and the pad's generators, the helicopter while its rotors turn): synced
  // each frame into the creature's running sources and, for a generator, the game's own engine voice (syncMachines).
  const machines=new Map<string,{x:number;y:number;z:number;kind:'generator'|'helicopter'|'siren'}>();
  let route:Exit|undefined,hudRoute:Exit|undefined,guide:Goal|undefined,reading=false;
  const routes={current:()=>route,choose:(next:Exit)=>{route=next;mapAt=-Infinity;}};
  const fieldNotes=createFieldNotes();
  await buildStage('Putting up the buildings',.04);const world2=WORLD_V2?createWorldV2({scene,camera,container,heightAt:perfOn('sparseSurvey')?surveyHeightAt:heightAt,farShadow,collisions,flashlight,water:terrain.water,viewHeight:()=>renderer.domElement.height,riverX,exclusion,interactCode:()=>settings.bindings.interact,onSleep:()=>trySleep(),
    remembered:fieldNotes.remembered,canSleep:()=>gameRun.canSleepNow,localPlayer:channel.me,submit:action=>party?.submit(action)??false,doorRequest:door=>party?.door(door)??false,
    firstAid:{active:()=>channel.ids.length>1,claimed:site=>rescue.state().claimed.includes(site),take:site=>rescue.request({kind:'kit',site})},
    watch:keepWatch,reducedMotion:()=>settings.reducedMotion,
    crouch:{held:()=>held('crouch'),label:()=>coarse?'Crouch':'['+keyLabel(settings.bindings.crouch)+']'},
    routes,reading:open=>{
      reading=open;mapAt=-Infinity;clearInput();
      if(open){if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();}
      else if(!grab&&!gameRun.over)start(coarse);
    },
    onMachine:(id,at,kind)=>{if(at)machines.set(id,{x:at.x,y:at.y,z:at.z,kind});else machines.delete(id);return kind==='generator';},
    onGeneratorPull:(at,caught,pull)=>{audio.generatorPull(at,caught,pull);},
    // Where it is, drawn or not (unseen it still travels): the lookout names a bearing from it at night.
    listener:()=>{const c=encounters.probe();return c.behaviour!=='asleep'?c:undefined;},
    onReplay:newIsland,onEscaped:()=>{gameRun.won();clearInput();rescue.reset();if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();}}):undefined;startupMark('world props');
  // Standing on the cabin's floor, not under it: the colliders are registered by now.
  if(home)player.y=characterSupportAt(player.x,player.z,player.y+.5,heightAt,collisions);
  // The objective in the top-left corner (rebuilt world only): always shown. O hides or shows it, and so does the Settings checkbox;
  // both are the one saved setting, so the choice is still there after a reload.
  const saveSettings=()=>{try{localStorage.setItem('silence-settings',JSON.stringify(settings));}catch{}};
  const objectiveHud=world2?createObjectiveHud(container,{enabled:()=>settings.objectiveHints,setEnabled:on=>{settings.objectiveHints=on;saveSettings();},keyName:()=>keyLabel(settings.bindings.hints)}):undefined;
  // The pack key (I by default): the backpack. Opening it frees the mouse to drag things about (the view stops turning, walking goes on); losing the pointer lock
  // for it is not a pause. Closing it takes the mouse back.
  const pebbleCount=()=>party?.pebbles.count()??0,flareCount=()=>party?.flares.count()??0;
  let inventoryOpen=false;
  const inventory=world2?createInventory(container,{
    read:()=>world2.inventory(),pebbles:pebbleCount,flares:flareCount,
    torch:()=>flashlight.owned,kits:()=>channel.ids.length>1?rescue.state().kits:undefined,
    move:(from,to)=>{world2.moveItem(from,to);},
    drop:slot=>{if(world2.drop(slot))shadowDirty=true;},
    onOpenChange:open=>{
      inventoryOpen=open;clearInput();
      if(open){if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();}
      else if(!grab&&!gameRun.over)start(coarse);
    },
  }):undefined;
  // The paper map frees the mouse like the backpack. The game goes on behind it.
  let mapOpen=false,mapAt=-1e9;
  const compass=world2?createCompassStrip(container,{enabled:()=>settings.compass,reducedMotion:()=>settings.reducedMotion}):undefined;
  const islandMap=world2?createIslandMap(container,{routes,mapKey:()=>keyLabel(settings.bindings.map),onOpenChange:open=>{mapOpen=open;mapAt=-Infinity;clearInput();if(open){if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();}else if(!inventoryOpen&&!grab&&!gameRun.over)start(coarse);}}):undefined;
  const placeBanner=world2?createPlaceBanner(container):undefined,bannerTracker=createBannerTracker();
  // Sprint stamina (game/sim/player/stamina.ts) and its bar, which only shows while stamina is below full (game/ui/stamina-hud.ts).
  const stamina=createStamina(),staminaHud=createStaminaHud(container);
  const interact=(pickupOnly=false)=>{
    if(grab||rescue.mine()||rescue.focus)return false;
    // In a hide the only thing to do is hold to get out.
    if(hides?.busy)return true;
    if(bike.mounted||rescue.carried())return !pickupOnly&&flashlight.toggle();
    return world2?world2.activate(pickupOnly)||(!pickupOnly&&flashlight.toggle()):flashlight.interact(pickupOnly);
  };
  const mouseTap=createTapTracker(),touchTap=createTapTracker();
  let touchTapId:number|undefined,lastTouch=-Infinity;
  const reflectionView={position:new THREE.Vector3(),forward:new THREE.Vector3(),right:new THREE.Vector3(),up:new THREE.Vector3(),verticalFov:camera.fov,aspect:camera.aspect};
  const encounterView={position:new THREE.Vector3(),forward:new THREE.Vector3(),right:new THREE.Vector3(),up:new THREE.Vector3(),verticalFov:camera.fov,aspect:camera.aspect,reflected:reflectionView};
  const readEncounterView=():EncounterView=>{
    camera.updateMatrixWorld(true);encounterView.position.copy(camera.position);camera.getWorldDirection(encounterView.forward);
    encounterView.right.setFromMatrixColumn(camera.matrixWorld,0);encounterView.up.setFromMatrixColumn(camera.matrixWorld,1);
    encounterView.verticalFov=reflectionView.verticalFov=camera.fov;encounterView.aspect=reflectionView.aspect=camera.aspect;
    const plane=terrain.water.reflectionPlane,n=plane.normal;
    reflectionView.position.copy(camera.position).addScaledVector(n,-2*plane.distanceToPoint(camera.position));
    for(const axis of ['forward','right','up'] as const){reflectionView[axis].copy(encounterView[axis]);reflectionView[axis].addScaledVector(n,-2*reflectionView[axis].dot(n));}
    return encounterView;
  };
  // The places the old patrol walked, kept as the brain's fallback round: the rebuilt world's landmarks, or the classic destinations.
  const creaturePlaces=WORLD_V2?POI_PLACEMENTS.filter(p=>['cabin','hut','generator','mast','lookout','logstack','camp','chapel','mine'].includes(p.asset)).map(p=>({x:p.x,z:p.z})):WORLD_DESTINATIONS.map(d=>({x:d.x,z:d.z}));
  const lair=WORLD_V2?MOUNTAIN_LAIR:undefined;
  // Its night's round: the day's noisy places (the player's own doing, loudest first) and then the island's paths and roads from the lair
  // outward (game/sim/world/island-routes.ts), built on the first dusk.
  let routePoints:{x:number;z:number}[]|undefined;
  const islandRoutes=()=>routePoints??=WORLD_V2?islandRoutesFrom(lair):[];
  const creatureRound=()=>[...dayNoise.places(6).map(p=>({x:p.x,z:p.z})),...islandRoutes()];
  // The first encounter is part of the night patrol. The daylight warning never starts a hunt.
  startupMark('player and HUD');const encounters=createEncounters(scene,perfOn('sparseSurvey')?surveyHeightAt:heightAt,audio,collisions,readEncounterView,riverSurfaceAt,{places:creaturePlaces,seed:WORLD_SEED||7741,doorAt:world2?doorAt:undefined,opening:WORLD_V2?'night':false,lair,den:lair,round:creatureRound,
    forest:farForest?{origin:player,trees:()=>listenerTrees,radius:forest.impostorSource.radius}:undefined,
    buildings:WORLD_V2?creatureBuildings(POI_PLACEMENTS,worldAssets as unknown as Parameters<typeof creatureBuildings>[1]):undefined,doors:world2?.debug.doors,
    hides:world2?HIDE_SITES:undefined});startupMark('creature');
  // What syncMachines last told the creature and the speakers was running, and when each was last written into the day's noise.
  const machinesOn=new Map<string,{x:number;y:number;z:number;recordIn:number}>();
  /**
   * The machines into the creature's hearing and the speakers. A generator is heard to 150 m for as long as it runs; the helicopter,
   * as the design has it, by the whole island ("the helicopter is the noise, and it brings the Listener running"). Each also goes in
   * the day's noise every few seconds while it runs, so the loudest place of the day can be a machine left running.
   */
  function syncMachines(dt:number){
    for(const [id,m] of machines){
      const loudness=m.kind==='generator'?NOISE.generator:NOISE.island;
      encounters.source(id,{x:m.x,z:m.z,loudness});
      if(m.kind==='generator')audio.engine(id,m,true,id==='pump'||id==='outboard'?id:'generator',
        id==='outboard'&&world2?.objectiveState.repairs.exit==='boat'?1.52:1);
      let on=machinesOn.get(id);if(!on){on={x:m.x,y:m.y,z:m.z,recordIn:0};machinesOn.set(id,on);}
      on.x=m.x;on.y=m.y;on.z=m.z;
      if((on.recordIn-=dt)<=0){on.recordIn=7;dayNoise.record({x:m.x,z:m.z,loudness,sustained:true,hours:absHours()});}
    }
    for(const [id,on] of machinesOn)if(!machines.has(id)){encounters.source(id,null);audio.engine(id,on,false);machinesOn.delete(id);}
  }
  // Every noise reaches the Listener and goes into the day's log (game/sim/run/day-noise.ts), which picks its first stop at dusk.
  const unsubscribeNoise=noise.subscribe(e=>{
    if(e.x===undefined||e.z===undefined)return;
    const sound={loudness:e.loudness,source:e.source,x:e.x,z:e.z,sustained:e.sustained,hiker:e.hiker??channel.me} satisfies CreatureNoise;
    if(!channel.guest)hear(sound);
    if(!e.sustained)party?.sound(sound);
    if(!e.sustained&&sound.hiker===channel.me&&Math.hypot(e.x-player.x,e.z-player.z)<6){
      field.noise(e.loudness);
      if(e.source==='door')audio.foley('door',{x:e.x,y:player.y+1,z:e.z});
      else if(e.source==='ladder'||e.source==='water')audio.foley(e.source);
    }
  });
  function hear(n:CreatureNoise){
    encounters.hear(n);
    dayNoise.record({x:n.x,z:n.z,loudness:n.loudness,sustained:n.sustained,hours:absHours()});
  }
  const creature=scene.getObjectByName('something-between-the-trees')!;
  const velocity=new THREE.Vector3();
  let jumpVelocity=0, airborne=false;
  // Speeding up and slowing down, the jump's buffer and grace, hard landings and standing up (sim/player/locomotion.ts).
  const legs=createLocomotion();
  // With toggle crouch a press latches it here.
  let crouchLatched=false;
  // Ctrl+W: held back from the browser in fullscreen, and asked about while the mouse is locked (input-guard.ts).
  const tabGuard=createTabGuard(window,(navigator as Navigator&{keyboard?:KeyboardLock}).keyboard);
  let lockKeys=movementKeys(settings.bindings);
  // Last frame's measured ground speed and ladder state: the stamina model decides about sprinting before this frame's movement is known.
  let lastSpeed=0,wasClimbing=false;
  const forward=new THREE.Vector3(0,0,-1);
  const keys=new Set<string>();
  let yaw=home?home.yaw:Math.atan2(player.x-pathX(player.z-8),8),pitch=home?-.08:-.045,elapsed=0,cameraHeight=1.69;
  // Introduce the first interaction in view. Only the initial wake faces the
  // backpack. Later dawns and the other hikers keep their usual room poses.
  const packAtBed=home&&!channel.guest?world2?.interaction.position('pickup:backpack-cabin'):undefined;
  if(packAtBed){
    const dx=player.x-packAtBed.x,dz=player.z-packAtBed.z;
    yaw=Math.atan2(dx,dz);pitch=Math.atan2(packAtBed.y-player.y-cameraHeight,Math.hypot(dx,dz))+.15;
  }
  handPose.bodyYaw=yaw;
  const steps=createFootfalls();
  const startPoint={x:player.x,z:player.z,yaw};
  // The bicycle (game/sim/player/bicycle.ts rules, game/render/props/bicycle.ts parts, game/audio/bicycle-audio.ts sounds): one per hiker, parked by the
  // cabin's door facing out, back there each dawn. E on it rides, E again gets off; W pedals, S brakes, A and D steer, Z rings the bell.
  // While ridden the bicycle owns the heading and the speed, the engine owns the position (the same collision, a wider body), and the camera
  // sits at the rider's eye on the saddle, rolled by a share of the lean. A heavy part in hand can be strapped to the rack.
  const cabinSeat=WORLD_V2?POI_PLACEMENTS.find(p=>p.id==='cabin'):undefined;
  const cabinBay=()=>cabinSeat?(([x,z])=>({x,z,yaw:cabinSeat.yaw}))(placeLocal(cabinSeat,...cabinBikeBay(channel.slot))):undefined;
  let bikeSpot=cabinBay();
  const bike=createBicycle(bikeSpot??{x:player.x,z:player.z}),bikeAudio=createBicycleAudio();
  // Keep the wheels on their current layer even after the rider walks off a bridge.
  let parkedY:number|undefined;
  const bikeSurface=()=>surfaceAt(player.x,player.z,player.y);
  const bikeView=world2&&bikeSpot?createBicycleView({scene,ground:(x,z)=>characterSupportAt(x,z,(bike.mounted?player.y:parkedY??heightAt(x,z))+.3,heightAt,collisions,.05)}):undefined;
  const BIKE_BODY=.45,LOOK_LIMIT=100*Math.PI/180;
  let rideHeading=0,rideSpeed=0,rideInput={throttle:0,brake:0,steer:0},wasRolling=false;
  const resetBike=()=>{
    if(!bikeView||!bikeSpot)return;
    bike.home();parkedY=undefined;rideSpeed=0;bikeView.park(bikeSpot.x,bikeSpot.z,bikeSpot.yaw);
  };
  if(bikeView&&bikeSpot)resetBike();
  function seatBike(){
    const spot=cabinBay();
    if(!bikeView||!spot||!bikeSpot||spot.x===bikeSpot.x&&spot.z===bikeSpot.z)return;
    // Roster changes don't move a bike somebody has already taken out.
    const parked=!bike.mounted&&Math.hypot(bike.position.x-bikeSpot.x,bike.position.z-bikeSpot.z)<.05;
    bikeSpot=spot;bike.setHome(spot.x,spot.z);
    if(parked)resetBike();
  }
  const ringBell=()=>{
    const loudness=bike.ring();if(loudness<=0)return;
    bikeAudio.bell();noise.emit({type:'noise',loudness,source:'bell',x:player.x,z:player.z});
  };
  function rackHint(place:'hand'|'rack'){
    if(!grab&&entered)field.note(place==='rack'?'Jerry can on rack · louder on trails':'Jerry can in hand',2);
  }
  function syncRack(){
    if(!world2||(!bike.loadKind&&!bike.mounted))return;
    const state=world2.objectiveState,id=heldItem(state,world2.localPlayer),kind=id?state.items[id]?.kind:undefined;
    const change=bike.syncRack(player,id,isHeavy(kind)?kind:undefined);
    if(change)rackHint(change);
  }
  function mountBike(){
    if(!bikeView?.loaded||bike.mounted||grab||rescue.mine()||rescue.carried()||flying||world2?.climbing||airborne||hides?.busy)return false;
    const stand={x:bike.position.x,z:bike.position.z};
    // In a row keep both wheels in the same lane when mounting from the side.
    let heading=yaw;
    if(party)for(const p of party.others.values()){
      const b=p.bike?p:p.parked;
      if(b&&Math.hypot(b.x-stand.x,b.z-stand.z)<1.9){
        heading=bikeView.yaw+(Math.cos(yaw-bikeView.yaw)<0?Math.PI:0);break;
      }
    }
    if(!bike.mount({x:player.x,z:player.z},bikeSurface(),heading))return false;
    // Taking the ride prompt directly still puts the can on the rack. It must
    // rattle and slow the rider just like a can strapped on before mounting.
    syncRack();
    bike.place(stand.x,stand.z);player.x=stand.x;player.z=stand.z;player.y=characterSupportAt(stand.x,stand.z,player.y+.3,movementGround,collisions);
    velocity.set(0,0,0);legs.clearJump();rideHeading=heading;rideSpeed=0;rideInput={throttle:0,brake:0,steer:0};
    return true;
  }
  function dismountBike(){
    const loaded=!!bike.loadKind;
    if(!bikeView||!bike.dismount())return;
    parkedY=player.y;
    if(loaded)rackHint('hand');
    const at=bikeView.yaw,right=new THREE.Vector3(-Math.cos(at),0,Math.sin(at)),back=new THREE.Vector3(-Math.sin(at),0,-Math.cos(at));
    // Beside it on a free spot: the right, the left, behind, ahead; the bicycle itself stays where it stands.
    const free=(x:number,z:number,y:number)=>waterDepthAt(x,z,y)<=WATER_DEPTH&&!collisions.nearby(x,z,.5).some(c=>c.minY<=y+1.69+.025&&c.maxY>y+.025&&solidContact(c,x,z,.3).depth>0);
    const spots=[[right,.95],[right,-.95],[back,1.25],[back,-1.25]] as const;
    for(const[direction,distance]of spots){
      const x=player.x+direction.x*distance,z=player.z+direction.z*distance;
      if(party&&[...party.others.values()].some(p=>blocksDismount(p,x,player.y,z)))continue;
      const y=characterSupportAt(x,z,player.y+.3,movementGround,collisions);
      if(free(x,z,y)){player.set(x,y,z);break;}
    }
    bikeView.park(bike.position.x,bike.position.z,at);rideSpeed=0;velocity.set(0,0,0);
  }
  // Heavy parts in hand go on the rack (the part stays "carried" in the objectives' state, so the rules for a heavy load stay the same,
  // and is drawn on the rack hook for as long as it is strapped); letting go of it any other way (dropping it) frees the rack.
  let aimBike:()=>void=()=>{};
  if(world2&&bikeView){
    const itemName=(kind:string|undefined)=>kind==='jerry'?'jerry can':kind??'part';
    const ride=new THREE.Vector3(),rack=new THREE.Vector3(),me=()=>world2.localPlayer,state=()=>world2.objectiveState;
    const aim=()=>{bikeView.promptPoint(ride);bikeView.rackPoint(rack);};
    const ours=(at:THREE.Vector3)=>bikeView.loaded&&(!party?.others.size||aimsAtOwnBike(camera.position,forward,at,party.others.values()));
    aimBike=aim;
    const ui=world2.debug.interaction;
    ui.register({id:'bicycle:ride',position:ride,range:2.6,keyOnly:true,label:()=>channel.online?'Left click to ride your bicycle':'Left click to ride the bicycle',
      enabled:()=>!grab&&!bike.mounted&&ours(ride)&&bike.canMount(player,bikeSurface(),world2.climbing),activate:()=>{mountBike();}});
    ui.register({id:'bicycle:strap',position:rack,range:2.6,keyOnly:true,label:()=>`Left click to strap the ${itemName(heldKind(state(),me()))} to the rack`,
      enabled:()=>!grab&&!bike.mounted&&!bike.loadKind&&isHeavy(heldKind(state(),me()))&&ours(rack)&&Math.hypot(player.x-bike.position.x,player.z-bike.position.z)<=BICYCLE.reach,
      activate:()=>{const kind=heldKind(state(),me());if(kind&&isHeavy(kind)&&bike.strap(kind,heldItem(state(),me())))rackHint('rack');}});
    ui.register({id:'bicycle:unstrap',position:rack,range:2.6,keyOnly:true,label:()=>`Left click to take the ${itemName(bike.loadKind??undefined)} off the rack`,
      enabled:()=>!grab&&!bike.mounted&&!!bike.loadKind&&ours(rack)&&Math.hypot(player.x-bike.position.x,player.z-bike.position.z)<=BICYCLE.reach,
      activate:()=>{if(bike.unstrap())rackHint('hand');}});
  }
  const strapQuaternion=new THREE.Quaternion(),strapPosition=new THREE.Vector3();
  /** After the world's frame (which puts a carried part at the hand): a strapped part goes to the rack instead. */
  function placeStrapped(){
    if(!world2||!bikeView||!bike.loadKind)return;
    if(heldItem(world2.objectiveState,world2.localPlayer)!==bike.loadId){bike.unstrap();return;}
    const group=scene.getObjectByName(`Pickup ${bike.loadId}`);if(!group)return;
    bikeView.rack(strapPosition,strapQuaternion);group.position.copy(strapPosition);group.quaternion.copy(strapQuaternion);
  }
  // The host confirms the catch. Clients share its start pose, throw side and
  // clock. The host decides whether someone is still standing to help.
  type Scene={t:number;kind:'caught'|'sleep'|'lost';respawned:boolean;sleep?:Extract<SleepResult,{ok:true}>};
  let grab:Scene|undefined,wokeAt=-Infinity,reloading=false;
  let lean=0,landing=0,pressure=0,impact=0,lastYaw=yaw,caughtBy='';
  let taken:string|undefined,wakeCount=0,remoteWake:number|undefined,blinkUntil=0;
  const lastFoot=new THREE.Vector3(player.x,player.y,player.z);
  const blackout=document.createElement('div');blackout.style.cssText='position:absolute;inset:0;background:#000;z-index:4;pointer-events:none;opacity:0;display:flex;align-items:center;justify-content:center';
  const card=document.createElement('div');card.style.cssText='opacity:0;text-align:center;color:#c9ccc2;font:300 15px/1.6 system-ui,sans-serif;letter-spacing:.34em;text-transform:uppercase';
  const cardTitle=document.createElement('div'),cardLine=document.createElement('div');cardLine.style.cssText='margin-top:12px;font-size:11px;letter-spacing:.42em;color:#868d82';
  card.appendChild(cardTitle);card.appendChild(cardLine);blackout.appendChild(card);container.appendChild(blackout);
  // A short line over the view (why the bed refused you) and the day's name at a dawn the player is awake for: both fade by themselves.
  const noticeStyle='position:absolute;left:50%;transform:translateX(-50%);max-width:84%;text-align:center;pointer-events:none;z-index:20;opacity:0;transition:opacity 500ms ease;color:#dcd8c9;text-shadow:0 1px 3px #000,0 0 14px rgba(0,0,0,.75)';
  const notice=document.createElement('div'),banner=document.createElement('div');notice.setAttribute('role','status');
  notice.style.cssText=noticeStyle+';bottom:24%;font:400 15px/1.35 system-ui,sans-serif;letter-spacing:.05em';
  banner.style.cssText=noticeStyle+';top:36%;font:300 20px/1.6 system-ui,sans-serif;letter-spacing:.4em;text-transform:uppercase;transition-duration:900ms';
  container.appendChild(notice);container.appendChild(banner);
  let noticeUntil=0,bannerUntil=0;
  const say=(text:string,seconds=3.2)=>{notice.textContent=text;notice.style.opacity='1';noticeUntil=performance.now()+seconds*1000;};
  const showDay=(day:number,seconds=4)=>{banner.textContent=`Day ${day}`;banner.style.opacity='1';bannerUntil=performance.now()+seconds*1000;};
  const ramp=(v:number,a:number,b:number)=>Math.max(0,Math.min(1,(v-a)/(b-a)));
  const screenOf=(g:Scene)=>grabTimeline(g.t,g.kind==='sleep');
  function startScene(kind:Scene['kind'],t=0,sleep?:Scene['sleep']){
    if(kind!=='caught')capture.clear();
    grab={t,kind,respawned:kind==='lost',sleep};
    world2?.closeBoard();inventory?.close();islandMap?.close();clearInput();
  }
  function beginGrab(cause=encounters.feedback().cause,stamp?:CaptureStamp){
    if(grab||gameRun.over)return;
    caughtBy=cause??'';
    const id=taken??channel.me;
    if(!channel.guest)rescue.host.interrupt(id);
    if(id===channel.me)hides?.drop();
    party?.hides.release(id);
    const victim=party?.others.get(id)??pose();
    if(stamp||creature.visible&&Math.hypot(creature.position.x-victim.x,creature.position.z-victim.z)<10)
      capture.begin(id,id===channel.me,channel.slotOf(id),victim,stamp);
    cardTitle.textContent='It found you.';cardLine.textContent='';
    startScene('caught',stamp?.seconds??0);
  }
  function finishCapture(){
    capture.clear();grab=undefined;taken=undefined;
    blackout.style.opacity=card.style.opacity='0';
    clearInput();pressure=0;
  }
  function leaveHiker(id:string){
    const p=party?.others.get(id)??pose();
    const at=capture.landing()??{x:p.x,y:p.y,z:p.z,yaw:p.yaw};
    if(channel.ids.includes(id))rescue.host.down(id,channel.slotOf(id),at,elapsed);
    encounters.release(elapsed);
    finishCapture();
  }
  /** The run is over: the black stays, a line, and the island is laid out again (a page reload with a new seed in the address). */
  function beginLost(){
    if(grab?.kind==='lost')return;
    cardTitle.textContent='The sixth dawn.';cardLine.textContent='The island keeps you.';
    // From a scene already under black the black does not restart; from play it fades in first.
    startScene('lost',grab&&screenOf(grab).black>=1?1.8:0);
  }
  function newIsland(){
    if(reloading)return;reloading=true;
    // The game leaves the page itself here; the browser must not ask about it.
    tabGuard.release();
    const next=new URL(location.href);next.hash='';next.searchParams.set('seed',String(1+Math.floor(Math.random()*999998)));
    location.href=next.href;
  }
  /** What the run says happened: each dawn rolls the day's noise log and (awake) names the day; each dusk sends the Listener out. */
  function onRunEvents(events:RunEvent[],atWake=false){
    for(const e of events){
      if(e.type==='dawn'){dayNoise.dawn();if(!atWake)showDay(e.day);}
      else if(e.type==='dusk'){const l=dayNoise.loudest();encounters.dusk(l?{x:l.x,z:l.z}:null);if(!atWake)field.note('Dusk · it hunts by sound',5);}
      else beginLost();
    }
  }
  /** The clock to an hour of a day (developer hooks, the menu's time slider): the run is put to that moment without events. */
  function setClock(h:number,day=gameRun.day){
    const d=Math.min(RUN.days,Math.max(1,Math.round(day))),first=((RUN.dawnHour-RUN.startHour)%24+24)%24||24;
    hours=((h%24)+24)%24;
    gameRun.restore({day:d,elapsed:(d<=1?0:first+24*(d-2))+((hours-(d<=1?RUN.startHour:RUN.dawnHour))%24+24)%24,duskSeen:false,status:'running'});
    if(gameRun.phase==='night'){const l=dayNoise.loudest();encounters.dusk(l?{x:l.x,z:l.z}:null);}
    if(world2&&!channel.guest){
      if(absHours()<world2.objectiveState.clock)world2.objectives.setState(rewindClock(world2.objectiveState,absHours()));
      world2.time(absHours(),true);
    }
  }
  /** Under black: wake by the bed with the clock where the run says, or (the sixth dawn) lose. The creature goes back to its lair and round. */
  function wake(now:number){
    const g=grab!;let door=false;
    capture.clear();rescue.reset();
    hides?.drop();party?.hides.clear();
    world2?.letGo();
    if(g.kind==='caught'&&channel.guest){
      cardTitle.textContent=taken===channel.me?catchLesson(caughtBy):'A hiker was taken.';
      cardLine.textContent='The crew wakes at dawn';
    }else if(g.kind==='caught'){
      const r=gameRun.caught();onRunEvents(r.events,true);
      if(r.outcome==='lost')return;
      hours=r.wakeHour;cardTitle.textContent=taken&&taken!==channel.me?'A hiker was taken.':catchLesson(caughtBy);cardLine.textContent=`Day ${gameRun.day} · Gear kept`;
    }else{
      const r=g.sleep!;onRunEvents(r.events,true);
      if(r.outcome==='lost')return;
      if(r.outcome==='dawn'){hours=r.wakeHour;cardTitle.textContent=`Day ${gameRun.day}`;cardLine.textContent='You slept.';}
      else{hours=r.interruptedAt;cardTitle.textContent='Something is at the door.';cardLine.textContent='';door=true;}
    }
    placeAtHome();
    if(!channel.guest){encounters.relocate(player,elapsed,!door);wakeCount++;}
    // The Listener at the door: it is a very loud knock to it (250 m), so it runs to the door from wherever it was put and searches there.
    const doorPoint=door?world2?.doorPoint():undefined;
    if(doorPoint)encounters.hear({loudness:2.5,source:'door',x:doorPoint.x,z:doorPoint.z});
    wokeAt=now;shadowDirty=true;crouchLatched=false;stamina.reset();resetBike();pebble.reset();pressure=0;party?.flares.douse();
    world2?.time(absHours(),true);
  }
  /** The bed: sleep till dawn if the night allows it, else a line saying why not. */
  function trySleep(){
    if(!world2||grab||bike.mounted||!isActive())return;
    if(channel.ids.length>1){say('Stay awake while your crew is out.');return;}
    const bed=bedPlan();if(!bed)return;
    const c=encounters.probe(),near=Math.hypot(c.x-bed.x,c.z-bed.z)<=60,restless=['run','trot','prowl','search','pry','strike'].includes(String(c.behaviour));
    const r=gameRun.sleep({doorBarred:world2.cabinDoorBarred(),quiet:!(near||restless),loudHereToday:dayNoise.loudNear(bed.x,bed.z,40)});
    if(!r.ok){say(r.reason==='daytime'?'Too early to sleep':r.reason==='door-open'?'Bar the door first':r.reason==='not-quiet'?'Not now: it is close':'');return;}
    cardTitle.textContent='';cardLine.textContent='';
    startScene('sleep',0,r);
  }
  function keepWatch(until:number){
    if(channel.guest){field.note('The host keeps watch at the switch');return;}
    if(party&&(party.others.size<channel.ids.length-1||[...party.others.values()].some(p=>Math.hypot(p.x-LANDING_PAD.x,p.z-LANDING_PAD.z)>24))){
      field.note('Gather the crew at the landing pad');return;
    }
    if(creature.visible&&creature.position.distanceTo(player)<32){field.note('Draw it away before keeping watch');return;}
    if(gameRun.day===RUN.days){field.note('No more dawns · try the boat or mine');return;}
    if(until<=absHours())return;
    hours=until%24;onRunEvents(gameRun.advance(hours));world2?.time(until,true);
    field.note('05:20 · light the pad and stay inside the ring',5);
  }
  /** What the creature is told about the player each frame, beyond where they are. */
  const senses=(dt:number,crouch:boolean,hurry:boolean,inWater:boolean,climbing:boolean):CreatureSenses=>({
    // A teleport is not a velocity.
    ...(Math.hypot(player.x-lastFoot.x,player.z-lastFoot.z)>dt*12?{vx:0,vz:0}:{vx:(player.x-lastFoot.x)/Math.max(dt,.001),vz:(player.z-lastFoot.z)/Math.max(dt,.001)}),
    sprinting:hurry&&!crouch,crouching:crouch,flashlightOn:flashlight.active&&!hides?.busy,inWater,onLadder:climbing,
    hidden:hides?.id,inHides:party?.hides.list(),
    indoors:world2?.indoors(player)??false,untouchable:flying||!!grab||gameRun.over||sheltered(),blackout:!!grab&&(grab.kind==='lost'||screenOf(grab).black>=1),
    day:gameRun.day,exploring:!mapOpen&&!inventoryOpen&&!reading&&!flying&&!grab&&!gameRun.over&&!rescue.mine(),
    rings:party?.flares.rings(),
  });
  let cycleSpeed=1,flying=false;
  let disposed=false,raf=0,last=performance.now(),frameAverage=16.67;
  let pointerWasLocked=false,pointerLockPending=false,lockedAt=-Infinity;
  let drag=false,mouseX=0,mouseY=0;
  let profileUntil=0,benchmarking=false;
  let diagnosticRatio:number|undefined;
  let shadowDirty=true,sunDirty=true,lastSunDraw=-Infinity;
  let warmupDraws=0,warmupFence:WebGLSync|null=null;
  const gl=renderer.getContext() as WebGL2RenderingContext;
  const probe=import.meta.env.DEV?createPerfProbe(renderer):undefined;
  const pace=import.meta.env.DEV&&new URLSearchParams(location.search).has('pacing')?createTravelLog(channel.me):undefined;
  // FPS, lows, CPU and GPU time in the top-right corner; P or the Graphics setting. Costs nothing while hidden.
  const perfOverlay=createPerfOverlay(container,renderer,{frameCap:()=>settings.frameCap,timed:()=>gpuTimer.available,note:()=>autoRunning()?auto.note(settings.frameCap):undefined});
  const profileRows:{frame:number,update:number,forest:number,terrain:number,encounter:number,submit:number,calls:number,triangles:number,sunShadow:boolean,creature:boolean}[]=[];
  const coarse=matchMedia('(pointer: coarse)').matches;
  const sheltered=(at:{x:number;z:number}=player)=>!!world2&&(openingGrace(gameRun.day,hours,elapsed,WORLD_SEED)||
    (world2.objectiveState.pad.lit&&Math.hypot(at.x-LANDING_PAD.x,at.z-LANDING_PAD.z)<6.5));
  const groundPebbles=world2?createGroundPebbles({scene,interaction:world2.interaction,heightAt,
    taken:id=>party?.pebbles.taken(id)??false,count:pebbleCount,collect:id=>party?.pebbles.collect(id)}):undefined;
  const thrownSolid=(p:{x:number;y:number;z:number})=>p.y<=movementGround(p.x,p.z)+.035||collisions.nearby(p.x,p.z,.04).some(c=>c.minY<p.y&&p.y<c.maxY&&solidContact(c,p.x,p.z,.035).depth>0);
  const pebble=createPebble(thrownSolid);
  // Road flares (G): what lies about and what burns. The pockets and the burning are the crew's, in party-game.
  const flares=world2?createFlares({scene,interaction:world2.interaction,heightAt,taken:id=>party?.flares.taken(id)??false,count:flareCount,
    collect:id=>party?.flares.collect(id),burning:()=>party?.flares.burning??[],reducedMotion:()=>settings.reducedMotion}):undefined;
  const stone=new THREE.Mesh(new THREE.IcosahedronGeometry(.043,0),new THREE.MeshStandardMaterial({color:0xb4a897,roughness:.89}));
  stone.visible=false;stone.name='Beach pebble';scene.add(stone);
  const toss=()=>{
    if(!isActive()||grab||rescue.mine()||rescue.carried()||rescue.attending!==undefined||bike.mounted||world2?.climbing||hides?.busy)return;
    if(pebble.flying||pebble.cooling>0||mapOpen||inventoryOpen||reading)return;
    if(!party?.pebbles.toss()){field.note('No pebbles · look for pale stones on trails and beaches',2.6);return;}
    pebble.toss(camera.position,camera.getWorldDirection(forward));audio.foley('throw');
    field.note(`Pebbles · ${pebbleCount()}/${PEBBLE_CAPACITY}`,.95);
  };
  const strikeFlare=()=>{
    if(!isActive()||grab||rescue.mine()||rescue.carried()||rescue.attending!==undefined||bike.mounted||world2?.climbing)return;
    if(mapOpen||inventoryOpen||reading)return;
    if(!flareCount()){field.note('No flares · look by the huts and the camp',2.6);return;}
    if(!party?.flares.strike(throwFlare(camera.position,camera.getWorldDirection(forward),thrownSolid)))return;
    audio.foley('throw');
    // It tells the Listener where the hand was. A guest's strike is made noise of by the host.
    if(!channel.guest)noise.emit({type:'noise',source:'flare',x:player.x,z:player.z,loudness:NOISE.flare});
    field.note(`Flares · ${flareCount()}/${FLARE.carry}`,.95);
  };
  const finger=(a:Action,down:boolean)=>{if(down)keys.add(settings.bindings[a]);else keys.delete(settings.bindings[a]);};
  const markSpot=()=>{
    if(!isActive()||grab||!channel.online||rescue.mine()?.carrier)return;
    if(rescue.mine()){party?.ping(player);return;}
    camera.getWorldDirection(forward);
    const metres=THREE.MathUtils.clamp(1.6/Math.max(.03,-forward.y),2,55);
    party?.ping({x:player.x+forward.x*metres,z:player.z+forward.z*metres});field.note('Marked on the map',1.8);
  };
  const jump=()=>{
    if(!isActive()||grab||rescue.mine()||rescue.carried()||!bike.allows('jump')||hides?.busy)return;
    if(world2?.climbing)world2.letGo();else if(!flying)legs.pressJump();
  };
  const field=createFieldHud(container,settings,coarse&&WORLD_V2,{
    map:()=>islandMap?.toggle(),inventory:()=>inventory?.toggle(),menu:()=>admin.show(),mark:markSpot,
    jump,bell:ringBell,pebble:toss,flare:strikeFlare,crouch:on=>{if(on&&settings.crouchToggle)crouchLatched=!crouchLatched;finger('crouch',on);},leave:dismountBike,
  });
  audio.onCreatureCue=(kind,at)=>field.heard(kind,at.x-player.x,at.z-player.z,yaw);
  const groundSound=(at:{x:number;y?:number;z:number})=>landingMaterial(collisions,!!world2?.indoors(at),at);
  const offFeedback=world2?.objectives.subscribe(e=>{
    pace?.event(e);
    if(e.type==='picked-up'){
      if(e.kind==='belt')audio.prepareEngine('pump');
      if(e.kind==='jerry')audio.prepareEngine('generator');
      if(e.kind==='patch'||e.kind==='cord')audio.prepareEngine('outboard');
    }
    if(e.type==='outboard')audio.generatorPull(world2.stations.targets.stern,e.pull===3,e.pull,'outboard');
    if(e.type==='case-opened'){
      const at=world2.interaction.position('case:'+e.site);
      if(at&&at.distanceToSquared(camera.position)<38*38)audio.foley('case',at);
      mapAt=-Infinity;
      const pouch=channel.ids.length>1&&world2.interaction.position('aid:'+e.site)&&!rescue.state().claimed.includes(e.site);
      if(e.player===channel.me)field.note(e.found?'Found · '+GEAR[e.found]:pouch?'Found · First-aid pouch'+(e.note?'\n'+e.note:''):e.note?'Packing slip · '+e.note:'Empty case',e.note?5:1.75);
      return;
    }
    if(e.type==='rescue-bell'){
      if(!e.quiet){
        const at=world2.interaction.position('pickup:cord');
        if(at)audio.foley('rescue-bell',at);
        field.note('Rescue bell · move away from the sound',3.6);
      }else if(e.player===channel.me)field.note('Cord free · bell muffled');
      return;
    }
    if(e.type==='drained'){field.note('The pump fell silent · gallery drained');return;}
    if(e.type==='helicopter-left'){field.note(canCallRescue(absHours())?'Rescue missed · radio again at the relay hut':'Last flight gone · try the boat or the mine',5);return;}
    if(e.type==='helicopter-circling'){field.note('They need the lights · now');return;}
    if(e.type==='helicopter-landed'){field.note('Coming in · board after touchdown');return;}
    // Play replicated gear from the hiker who actually handled it. A dropped
    // part strikes the ground where it came to rest, even for the local player.
    const jobWords=jobNote(e,channel.me);
    if(jobWords){field.note(jobWords.text,jobWords.seconds);mapAt=-Infinity;return;}
    if(e.type==='pad-lights'){
      const at=world2.interaction.position('pad:switch');
      if(at)audio.gearCue(e.type,undefined,at);
      return;
    }
    if(!('player' in e))return;
    const local=e.player===world2.localPlayer;
    const peer=!local&&e.player?party?.others.get(e.player):undefined;
    if(local||peer){
      const at=peer?{x:peer.x,y:peer.y+(peer.crouch?.65:1),z:peer.z}:undefined;
      switch(e.type){
        case 'dropped':{
          const place=e.at??peer??player;
          audio.gearCue(e.type,e.kind,place,groundSound(place));break;
        }
        case 'picked-up':case 'banked':case 'withdrawn':
          audio.gearCue(e.type,e.kind,at);break;
        case 'fitted':case 'pad-fitted':
          audio.gearCue(e.type,e.part,at);break;
        case 'moved':case 'signal-sent':case 'generator-stopped':case 'pump-started':
        case 'refueled':case 'pad-refueled':case 'fuse-inserted':
          audio.gearCue(e.type,undefined,at);break;
      }
    }
    if(!local)return;
    mapAt=-Infinity;
    if(e.type==='picked-up'){
      field.note(e.kind==='backpack'?(coarse?'Pack secured · Map for escape plans':`[${keyLabel(settings.bindings.pack)}] Backpack   ·   [${keyLabel(settings.bindings.map)}] Escape plans`):`${GEAR[e.kind]} · ${e.to==='hand'?'left hand':'packed'}${coarse?'':`   [${keyLabel(settings.bindings.pack)}]`}`);
    }else if(e.type==='fitted'||e.type==='pad-fitted'||e.type==='fuse-inserted'){
      field.note(e.type==='fuse-inserted'?`Fuse fitted · ${e.inserted} / 3`:GEAR[e.part]+' fitted');
    }else if(e.type==='pump-started'){field.note('Pump running · leave before it gets here');}
    else if(e.type==='generator-pull'&&!e.caught)field.note('No ignition · pull again',1);
    else if(e.type==='refused'&&e.reason==='hands-full')field.note(coarse?'Drop what you carry':`[${keyLabel(settings.bindings.drop)}] Drop · [${keyLabel(settings.bindings.pack)}] Backpack`);
    else if(e.type==='refused'&&e.reason==='no-ground')field.note('No clear ground · move to drop');
  });
  const touches=new Map<number,{x:number,y:number,startX:number,startY:number,side:'move'|'look'}>();
  const touchMove=new THREE.Vector2();
  // On touch there is no sprint key: a push on the stick of at least this many pixels asks to sprint (stamina permitting), a lighter one walks.
  // Once sprinting, the push may ease back to 80% of it before it counts as a walk again, so a thumb resting on the line does not flicker.
  const TOUCH_SPRINT_PUSH=44;let touchPushed=false;
  const temp=new THREE.Vector3();
  // Dev measurement only (window.__SILENCE__.perf): run the simulation as if the player were playing, with scripted keys and, optionally, the creature.
  let benchActive=false,benchCreature=false;let benchHiker:ReadonlyMap<string,{x:number,y:number,z:number}>|undefined;const benchHeld=new Set<Action>(),perfHidden:THREE.Object3D[]=[];
  const isActive=()=>!loading && (entered||benchActive) && (benchActive||!document.hidden) && !admin.open && !world2?.ended&&!party?.waiting;

  const pressed=(action:Action)=>(import.meta.env.DEV&&benchHeld.has(action))||actionKeys(settings.bindings,action).some(code=>keys.has(code));
  // With toggle crouch the body, the hides and the prompts read the latch; flying still goes down only while the key is down.
  const held=(action:Action)=>action==='crouch'&&settings.crouchToggle?crouchLatched||(import.meta.env.DEV&&benchHeld.has(action)):pressed(action);
  const guardTab=()=>tabGuard.update({running:!disposed&&!reloading&&isActive(),pointerLocked:document.pointerLockElement===renderer.domElement,fullscreen:!!document.fullscreenElement,keys:lockKeys});
  const start=(touch=false)=>{
    if(!entered||admin.open||reading||mapOpen||inventoryOpen||gameRun.over)return;
    void audio.start();
    const output=audio.outputs;
    if(output){world2?.debug.runAudio.attach(output.context,output.ambience);bikeAudio.attach(output.context,output.effects);flares?.attach(output.context,output.effects);}
    void audio.resume();
    renderer.domElement.focus({preventScroll:true});
    if(!touch && !coarse && !pointerLockPending && document.pointerLockElement!==renderer.domElement){
      pointerLockPending=true;
      try {
        const result=requestLook(renderer.domElement,settings.rawMouse);
        if(result)void result.catch(()=>{}).finally(()=>{pointerLockPending=false;});
      } catch { pointerLockPending=false; /* Drag controls remain available inside embedded browsers. */ }
    }
  };
  const mouseDown=(e:MouseEvent)=>{if(e.button!==0||admin.open||mapOpen||reading||inventoryOpen||performance.now()-lastTouch<700)return;if(isActive())mouseTap.begin(performance.now());else mouseTap.cancel();drag=true;mouseX=e.clientX;mouseY=e.clientY;start();};
  const mouseUp=(e:MouseEvent)=>{if(e.button===0&&drag&&isActive()&&mouseTap.end(performance.now())&&interact())shadowDirty=true;drag=false;};
  const mouseMove=(e:MouseEvent)=>{
    if(admin.open||mapOpen||inventoryOpen||reading||(grab&&(!taken||taken===channel.me||grab.respawned||grab.kind!=='caught'))||!isActive())return;
    // Chrome can deliver the cursor's return from the map as a large relative move,
    // sometimes before pointerlockchange. Ignore that handoff, including queued events.
    const locked=document.pointerLockElement===renderer.domElement;
    if(locked&&(!pointerWasLocked||e.timeStamp-lockedAt<65))return;
    if(drag)mouseTap.move(locked?Math.hypot(e.movementX,e.movementY):Math.hypot(e.clientX-mouseX,e.clientY-mouseY));
    const lift=settings.invertY?-settings.sensitivity:settings.sensitivity;
    if(locked){yaw-=e.movementX*.00165*settings.sensitivity;pitch-=e.movementY*.00165*lift;}
    else if(drag){yaw-=(e.clientX-mouseX)*.003*settings.sensitivity;pitch-=(e.clientY-mouseY)*.003*lift;}
    mouseX=e.clientX;mouseY=e.clientY;pitch=THREE.MathUtils.clamp(pitch,-1.28,1.32);
  };
  const keyDown=(e:KeyboardEvent)=>{
    if(!entered||reading||world2?.ended)return;
    if(e.code==='Escape'&&e.repeat)return;
    if((e.code==='F2'||e.code==='Backquote')&&!e.repeat){e.preventDefault();admin.show('developer');return;}
    if(admin.open){if(e.code==='Escape'){e.preventDefault();admin.close();}return;}
    if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','ControlLeft','ControlRight','KeyF','Space'].includes(e.code))e.preventDefault();
    if(e.code==='Escape'&&!e.repeat&&(inventoryOpen||mapOpen)){e.preventDefault();inventory?.close();islandMap?.close();return;}
    if(mapOpen){
      if(e.code===settings.bindings.map){e.preventDefault();if(!e.repeat)islandMap?.close();}
      else if((!e.repeat||e.code.startsWith('Arrow'))&&islandMap?.shortcut(e.code))e.preventDefault();
      return;
    }
    if(inventoryOpen){if(e.code===settings.bindings.pack&&!e.repeat)inventory?.close();return;}
    if(e.code==='Escape'&&!e.repeat){e.preventDefault();admin.show();return;}
    if(rescue.mine()?.carrier)return;
    if(Object.values(settings.bindings).includes(e.code))e.preventDefault();
    keys.add(e.code);
    if(settings.crouchToggle&&!e.repeat&&isActive()&&actionKeys(settings.bindings,'crouch').includes(e.code))crouchLatched=!crouchLatched;
    // Running is standing up: with a crouch that stays on, the sprint key takes it off (where there is headroom).
    if(crouchLatched&&!e.repeat&&isActive()&&actionKeys(settings.bindings,'sprint').includes(e.code))crouchLatched=false;
    if(e.code===settings.bindings.interact&&!e.repeat){start();if(bike.mounted){if(isActive()&&!grab)dismountBike();}else if(isActive()&&interact(true))shadowDirty=true;}
    if(e.code===settings.bindings.bell&&!e.repeat&&isActive()&&!grab&&bike.mounted)ringBell();
    if(e.code===settings.bindings.lure&&!e.repeat)toss();
    if(e.code===settings.bindings.flare&&!e.repeat)strikeFlare();
    if(e.code===settings.bindings.ping&&!e.repeat)markSpot();
    if(e.code===settings.bindings.rise&&!e.repeat)jump();
    if(e.code===settings.bindings.drop&&!e.repeat&&isActive()&&!grab&&!rescue.mine()&&!hides?.busy&&(rescue.carry()||world2?.drop()))shadowDirty=true;
    if(e.code===settings.bindings.map&&!e.repeat&&isActive()&&!grab){e.preventDefault();islandMap?.toggle();}
    if(e.code===settings.bindings.hints&&!e.repeat&&isActive()&&!grab)objectiveHud?.toggle();
    if(e.code===settings.bindings.pack&&!e.repeat&&isActive()&&!grab&&!rescue.mine()&&!rescue.carried()){e.preventDefault();inventory?.toggle();}
    if(e.code===PERF_OVERLAY_KEY&&!e.repeat&&!Object.values(settings.bindings).includes(e.code)){settings.perfOverlay=!settings.perfOverlay;saveSettings();}
    if(e.code===settings.bindings.fullscreen && !loading && !e.repeat){
      if(!document.fullscreenElement)void container.requestFullscreen?.().catch(()=>{});
      else void document.exitFullscreen();
    }
    if(!e.repeat && [settings.bindings.forward,settings.bindings.back,settings.bindings.left,settings.bindings.right].includes(e.code))start();
  };
  const keyUp=(e:KeyboardEvent)=>keys.delete(e.code);
  const clearInput=()=>{legs.clearJump();keys.clear();velocity.set(0,0,0);drag=false;touchMove.set(0,0);touches.clear();mouseTap.cancel();touchTap.cancel();touchTapId=undefined;};
  const blur=()=>{clearInput();void audio.suspend();};
  const focus=()=>{if(!admin.open&&!document.hidden)void audio.resume();};
  const visibilityChange=()=>{if(document.hidden)blur();else{clearInput();focus();}guardTab();};
  const lockError=()=>{pointerLockPending=false;};
  const lockChange=()=>{
    pointerLockPending=false;
    guardTab();
    if(document.pointerLockElement===renderer.domElement){
      if(admin.open||mapOpen||inventoryOpen||reading){document.exitPointerLock();return;}
      lockedAt=performance.now();pointerWasLocked=true;
      void audio.resume();
    }else if(pointerWasLocked){
      pointerWasLocked=false;
      // Opening a menu releases the mouse without pausing.
      if(inventoryOpen||mapOpen||reading||world2?.ended)return;
      // Chrome can consume Escape while releasing the mouse, without a keydown.
      admin.show();
    }
  };
  const touchStart=(e:TouchEvent)=>{
    if(admin.open||inventoryOpen||mapOpen||reading||grab||rescue.mine()?.carrier||!isActive())return;
    const canInteract=isActive();e.preventDefault();lastTouch=performance.now();start(true);
    if(canInteract&&touches.size===0&&e.changedTouches.length===1){touchTap.begin(performance.now());touchTapId=e.changedTouches[0].identifier;}else{touchTap.cancel();touchTapId=undefined;}
    // Portrait is preferred where the browser supports orientation locking.
    const orientation=screen.orientation as ScreenOrientation & {lock?:(mode:string)=>Promise<void>};
    void orientation?.lock?.('portrait').catch(()=>{});
    const rect=renderer.domElement.getBoundingClientRect();
    for(const t of Array.from(e.changedTouches)){
      const side=t.clientX-rect.left<rect.width*.42&&!Array.from(touches.values()).some(t=>t.side==='move')?'move':'look';
      if(side==='move')touchPushed=false;
      touches.set(t.identifier,{x:t.clientX,y:t.clientY,startX:t.clientX,startY:t.clientY,side});
    }
  };
  const touchUpdate=(e:TouchEvent)=>{
    e.preventDefault();
    for(const t of Array.from(e.changedTouches)){
      const old=touches.get(t.identifier);if(!old)continue;
      if(t.identifier===touchTapId)touchTap.move(Math.hypot(t.clientX-old.x,t.clientY-old.y));
      if(old.side==='look'){const sensitivity=2.2*settings.sensitivity/Math.min(container.clientWidth,container.clientHeight);yaw-=(t.clientX-old.x)*sensitivity;pitch=THREE.MathUtils.clamp(pitch-(t.clientY-old.y)*sensitivity,-1.28,1.32);}
      else{touchMove.set(t.clientX-old.startX,t.clientY-old.startY);const push=touchMove.length();touchPushed=push>=TOUCH_SPRINT_PUSH*(touchPushed?.8:1);if(push<7)touchMove.set(0,0);else touchMove.normalize();}
      old.x=t.clientX;old.y=t.clientY;
    }
  };
  const touchEnd=(e:TouchEvent)=>{lastTouch=performance.now();for(const t of Array.from(e.changedTouches)){if(t.identifier===touchTapId){if(e.type==='touchend'&&isActive()&&touchTap.end(performance.now())&&interact())shadowDirty=true;touchTap.cancel();touchTapId=undefined;}if(touches.get(t.identifier)?.side==='move')touchMove.set(0,0);touches.delete(t.identifier);}};
  const rendererSize=new THREE.Vector2();
  // The render resolution is the player's choice and nothing else changes it (game/core/quality.ts): a fixed number of rows with the
  // window's shape, or Native, which follows the window and the screen it is on. The post chain sizes its targets from it.
  const resize=()=>{
    const w=Math.max(1,container.clientWidth),h=Math.max(1,container.clientHeight);
    pixelRatio=diagnosticRatio??renderRatio(settings.resolution,w,h,window.devicePixelRatio);
    scene.userData.graphicsAnisotropy=picture.anisotropy;scene.userData.graphicsWaterDetail=picture.waterDetail;scene.userData.graphicsAA=picture.aa;scene.userData.graphicsFog=picture.fog;scene.userData.graphicsAO=picture.ambientOcclusion;
    // The ground's shader, and how far modelled trees and plants reach on this many rows (quality-levels.ts forestReach).
    scene.userData.graphicsGround=picture.groundDetail;scene.userData.graphicsForest=picture.forestDetail;scene.userData.graphicsRows=Math.floor(h*pixelRatio);
    renderer.getSize(rendererSize);if(rendererSize.x!==w||rendererSize.y!==h||renderer.getPixelRatio()!==pixelRatio)renderer.setDrawingBufferSize(w,h,pixelRatio);camera.aspect=w/h;camera.updateProjectionMatrix();
    atmosphere.resize(w,h,pixelRatio);terrain.water.setQuality(picture.reflections,picture.waterDetail,renderer);
    shadowDirty=sunShadow.setQuality(picture.shadows)||shadowDirty;
  };
  /** A new picture at once: the menu, a dev hook, or behind the veil. */
  const applyPicture=()=>{picture=wanted=effective();resize();filterTextures();};
  /** In play one costly thing at a time (auto-quality.ts nextStep). The textures' new filtering comes with the next walk through the
   *  scene, a slice a frame (walkScene, every few seconds): all of them at once took 10 ms. */
  const stepPicture=(now:number)=>{
    if(picture===wanted||now-steppedAt<STEP_MS)return;
    picture=nextStep(picture,wanted);steppedAt=now;resize();
  };
  // Moving the window to a screen with another pixel density changes devicePixelRatio without always firing a resize.
  let densityQuery:MediaQueryList|undefined;
  const densityChanged=()=>{densityQuery?.removeEventListener('change',densityChanged);densityQuery=window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);densityQuery?.addEventListener('change',densityChanged);resize();};
  renderer.domElement.addEventListener('mousedown',mouseDown);
  window.addEventListener('mouseup',mouseUp);window.addEventListener('mousemove',mouseMove);
  window.addEventListener('keydown',keyDown);window.addEventListener('keyup',keyUp);
  window.addEventListener('blur',blur);window.addEventListener('focus',focus);window.addEventListener('resize',resize);window.visualViewport?.addEventListener('resize',resize);window.addEventListener('orientationchange',clearInput);
  document.addEventListener('pointerlockchange',lockChange);document.addEventListener('pointerlockerror',lockError);document.addEventListener('visibilitychange',visibilityChange);document.addEventListener('fullscreenchange',guardTab);
  renderer.domElement.addEventListener('touchstart',touchStart,{passive:false});
  renderer.domElement.addEventListener('touchmove',touchUpdate,{passive:false});
  renderer.domElement.addEventListener('touchend',touchEnd);renderer.domElement.addEventListener('touchcancel',touchEnd);
  const teleport=(x:number,z:number)=>{player.set(x,heightAt(x,z)+(flying?5:0),z);velocity.set(0,0,0);jumpVelocity=0;airborne=false;legs.reset();};
  function placeAtHome(){
    const at=world2?.wakePoint(channel.slot)??startPoint;
    teleport(at.x,at.z);if(!flying)player.y=characterSupportAt(player.x,player.z,player.y+.5,heightAt,collisions);
    handPose.bodyYaw=lastYaw=yaw=at.yaw;pitch=-.08;lastFoot.copy(player);steps.reset();
  }
  let guestPlaced=false;
  const admin=createAdmin(container,{
    settings,picture:()=>wanted,autoNote:()=>autoRunning()?auto.note(settings.frameCap):undefined,volumeChanged:()=>audio.setVolumes(settings),listening:(on)=>audio.listen(on),settingsChanged:()=>{try{localStorage.setItem('silence-settings',JSON.stringify(settings));}catch{}diagnosticRatio=undefined;lockKeys=movementKeys(settings.bindings);if(!settings.crouchToggle)crouchLatched=false;
      if(settings.resolution!==drawnResolution){drawnResolution=settings.resolution;auto.reset();}applyPicture();},
    getState:()=>({hours,day:gameRun.day,cycleSpeed,flying,position:player.toArray(),fps:Math.round(1000/frameAverage),solids:collisions.stats().solids}),
    setHours:(h)=>{setClock(h);},setSpeed:(speed)=>{cycleSpeed=speed;},
    setFlying:(value)=>{flying=value;jumpVelocity=0;airborne=false;legs.reset();velocity.set(0,0,0);if(!flying)player.y=characterSupportAt(player.x,player.z,player.y,heightAt,collisions);},
    spawn:(mode)=>{camera.getWorldDirection(forward);encounters.spawn(player,forward,mode);},dismiss:()=>{encounters.dismiss(elapsed);shadowDirty=true;},teleport,
    visibility:(open)=>{
      clearInput();
      if(open){
        // Consume our own unlock before its asynchronous event can reopen the menu.
        pointerWasLocked=false;
        if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();
        void audio.suspend();
        // With the menu up is the one moment in a session the automatic quality may go back up a level.
        if(autoAdjusting()){const level=auto.level;auto.menu(performance.now(),settings.frameCap);if(auto.level!==level)applyPicture();}
      }else start(coarse);
      guardTab();
    },
  });
  const support=(x:number,z:number,y:number)=>characterSupportAt(x,z,y,movementGround,collisions,.05);
  const crew=createCrew(scene,bikeView,world2?.debug.stations.boat,support);
  const wearer=createBodyCam(scene,support),firstAid=createFirstAidHands(scene,camera),patient=new THREE.Vector3();
  const capture=createCaptureScene({scene,camera,world:collisions,support,groundSound,crew,encounters,audio,torch:flashlight.light});
  const peerPosition=new THREE.Vector3(),peerForward=new THREE.Vector3(),orbitHead=new THREE.Vector3();
  const cm=(n:number)=>Math.round(n*100)/100;
  const pose=():Pose=>({x:player.x,y:player.y,z:player.z,yaw,pitch,crouch:cameraHeight<1.38,torch:flashlight.active&&!rescue.mine()&&!hides?.busy,torchOwned:flashlight.owned||undefined,bike:bike.mounted,
    parked:channel.online&&!bike.mounted&&bikeView?.loaded?{x:cm(bike.position.x),y:cm(bikeView.root.position.y),z:cm(bike.position.z),
      yaw:cm(bikeView.yaw),slope:cm(bikeView.root.rotation.x),loaded:bike.loadKind?true:undefined}:undefined,
    riding:bike.mounted&&bikeView?{heading:bike.heading,slope:bikeView.root.rotation.x,lean:bikeView.lean,wheel:bikeView.wheelAngle,crank:bikeView.crankAngle,steer:bikeView.steer}:undefined});
  const rescue:ReturnType<typeof createFieldRescue>=createFieldRescue({
    scene,crew,support,collisions,channel,audio,world:world2,settings,container,ground:movementGround,water:riverSurfaceAt,
    pose:id=>id===channel.me?pose():party?.others.get(id),now:()=>elapsed,send:r=>party?.requestRescue(r),
    note:(text,seconds)=>field.note(text,seconds),
    restored(id,at){
      if(id===channel.me){
        clearInput();crouchLatched=false;world2?.letGo();teleport(at.x,at.z);player.y=at.y;
        lastFoot.copy(player);steps.reset();pitch=-.12;
        blinkUntil=performance.now()+400;shadowDirty=true;
      }else{
        const peer=party?.others.get(id);
        if(peer)Object.assign(peer,{x:at.x,y:at.y,z:at.z,bike:false});
      }
    },
  });
  const waitingForHelp=()=>!!rescue.mine();
  const standing=new Map<string,Pose>();
  const guestSound=(n:Sound)=>{
    if(Math.hypot(n.x-player.x,n.z-player.z)>Math.max(28,n.loudness*100))return;
    const hiker=n.hiker?party?.others.get(n.hiker):undefined;
    const feet=hiker&&n.source!=='stone'?hiker.y:surveyHeightAt(n.x,n.z);
    const at={x:n.x,y:feet+.22,z:n.z};
    if(n.source==='flashlight'){at.y+=.97;audio.flashlightClick(at);}
    else if(n.source==='landing')audio.foley('landing',at,groundSound({x:n.x,y:feet,z:n.z}));
    else if(n.source==='stone'||n.source==='water'||n.source==='bicycle'||n.source==='ladder')audio.foley(n.source,at);
    else if(n.source==='footstep')audio.hikerStep(at,n.loudness,!!(hiker&&world2?.indoors(hiker)));
    else if(n.source==='door'){at.y+=.78;audio.foley('door',at);}
    else if(n.source==='hide'||n.source==='creak')audio.foley(n.source,at,undefined,n.loudness<NOISE.hide/2?.5:1);
    else if(n.source==='bell'){at.y+=.84;bikeAudio.bell(Math.random,at);}
    else if(n.source==='siren-wind')world2?.jobs.windHeard();
  };
  const inviteButton=document.createElement('button');inviteButton.textContent='Copy room link';inviteButton.hidden=true;
  container.querySelector('.silence-admin header')?.appendChild(inviteButton);
  inviteButton.onclick=async()=>{try{await navigator.clipboard.writeText(channel.url);inviteButton.textContent='Link copied';}
    catch{window.prompt('Copy the room link',channel.url);}};
  const waiting=document.createElement('div');waiting.style.cssText='display:none;position:absolute;inset:0;place-items:center;pointer-events:none;background:#07110f99;z-index:5;color:#e3ddca;font:12px monospace;letter-spacing:.13em;text-transform:uppercase';
  waiting.textContent='Waiting for the host';container.appendChild(waiting);
  if(world2)party=createPartyGame(channel,world2,{
    pose,heard:hear,remoteSound:guestSound,note:text=>field.note(text),
    pebblePicked(){
      audio.foley('pickup');
      const action=coarse?'Tap Pebble':`[${keyLabel(settings.bindings.lure)}]`;
      field.note(`Pebbles ${pebbleCount()}/${PEBBLE_CAPACITY} · ${action} to throw`,1.6);
    },
    flarePicked(){
      audio.foley('pickup');
      const action=coarse?'Tap Flare':`[${keyLabel(settings.bindings.flare)}]`;
      field.note(`Flares ${flareCount()}/${FLARE.carry} · ${action} to strike`,1.6);
    },
    attending:()=>rescue.attending,incapacitatedAt:id=>{const d=rescue.host.fallen(id);return d&&rescue.location(d);},
    intent(id,serial,request,receipt){
      if(channel.ids.length<2||grab)return;
      if(request)rescue.host.request(id,request);
      rescue.host.attend(id,serial,elapsed,receipt);
    },
    host:()=>({run:gameRun.state(),hours,elapsed,body:encounters.snapshot(),wake:wakeCount,capture:capture.snapshot(),taken:grab?.kind==='caught'&&!grab.respawned?taken:undefined,
      rescue:rescue.state(),paused:!entered||admin.open||document.hidden}),
    receive:s=>{
      gameRun.restore(s.run);hours=s.hours;
      // Interpolate the animation clock between packets. A frozen tab still catches up in one frame.
      if(remoteWake===undefined||s.paused||Math.abs(elapsed-s.elapsed)>.22)elapsed=s.elapsed;
      if(s.rescue)rescue.receive(s.rescue);
      if(s.run.status==='lost')beginLost();
      else if(s.run.status==='running'){
        if(s.taken&&!grab){taken=s.taken;beginGrab(s.body.cause,s.capture);}
        if(s.capture&&grab?.kind==='caught'&&!grab.respawned)grab.t=catchUp(grab.t,s.capture.seconds);
        if(!s.taken&&grab?.kind==='caught'&&!grab.respawned&&remoteWake===s.wake)finishCapture();
        // A tab may have missed the entire catch. Rejoin the team at the bed once, without
        // replaying an attack at the location the Listener has since left.
        if(remoteWake!==undefined&&remoteWake!==s.wake){
          if(!grab){taken=undefined;startScene('caught',GRAB.respawn);}
          if(grab?.kind==='caught'&&!grab.respawned){
            grab.t=GRAB.respawn;grab.respawned=true;wake(performance.now());
          }
        }
      }
      remoteWake=s.wake;
    },
    roster:()=>{
      // We only know our colour and starting place once the room has accepted
      // the invitation. A reconnect on this page keeps our current position.
      if(channel.guest&&channel.slot>0&&!guestPlaced){placeAtHome();guestPlaced=true;}
      rescue.roster();
      seatBike();crew.identify(channel.online?channel.slot:undefined);
      arrival?.roster();inviteButton.hidden=!channel.hosting;
      if(channel.guest||channel.ids.length>1)field.note(`First aid shared · [${keyLabel(settings.bindings.ping)}] Mark a spot`,5);
    },
    disconnected:reason=>{
      if(channel.guest){
        rescue.reset();finishCapture();
        entered=false;clearInput();void audio.suspend();pointerWasLocked=false;
        if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();
      }else field.note('Relay disconnected · continuing solo');
      inviteButton.hidden=true;arrival?.disconnected(reason);
    },
  });
  if(world2)hides=createHides({scene,container,interaction:world2.interaction,collisions,heightAt,sites:HIDE_SITES,me:channel.me,rooms:()=>party?.hides,
    player,camera,stand:(x,z)=>teleport(x,z),turn:(y,p)=>{yaw=lastYaw=y;pitch=p;},
    noise:(source,loudness,x,z)=>noise.emit({type:'noise',source,loudness,x,z}),
    sound:(source,quiet)=>audio.foley(source,undefined,undefined,quiet?.5:1),note:(text,seconds)=>field.note(text,seconds),
    allowed:()=>isActive()&&!grab&&!bike.mounted&&!flying&&!airborne&&!world2.climbing&&!rescue.mine()&&!rescue.carried()&&rescue.attending===undefined,
    crouched:()=>held('crouch'),reducedMotion:()=>settings.reducedMotion});
  /** All sounds go to one brain. For touch and door reach use the closest eligible hiker.
   * Everybody's beam and view still count, including a friend covering a retreat. */
  const hunt=(dt:number,darkness:number,crouch:boolean,sprinting:boolean,inWater:boolean,climbing:boolean)=>{
    const input=senses(dt,crouch,sprinting,inWater,climbing);
    if(rescue.host.protected(channel.me,elapsed)){input.untouchable=true;input.flashlightOn=false;}
    let subject=player,heading=forward,id=channel.me;
    if(party&&party.others.size){
      const down=rescue.state().down;
      if(down.length){
        standing.clear();
        for(const [key,p] of party.others)if(!rescue.host.fallen(key))standing.set(key,p);
      }
      input.others=down.length?standing:party.others;
      let closest=input.untouchable?Infinity:encounters.hikerScore(id,player,crouch);
      for(const [key,p] of input.others){
        if(rescue.host.protected(key,elapsed))continue;
        const dist=encounters.hikerScore(key,p,p.crouch);
        if(grab ? taken!==key : dist>=closest||sheltered(p))continue;
        closest=dist;id=key;subject=peerPosition.set(p.x,p.y,p.z);
        heading=peerForward.set(-Math.sin(p.yaw)*Math.cos(p.pitch),Math.sin(p.pitch),-Math.cos(p.yaw)*Math.cos(p.pitch));
        Object.assign(input,{vx:0,vz:0,crouching:p.crouch,indoors:world2?.indoors(p),untouchable:!!grab||gameRun.over,hidden:party.hides.of(key)});
      }
    }
    input.hiker=id;
    encounters.update(dt,elapsed,subject,heading,darkness,hours,input);lastFoot.copy(player);
    if(encounters.takeStrike()){taken=id;beginGrab();}
  };
  densityChanged();
  let frame=0;
  let filtered=new WeakMap<THREE.Texture,number>(),filteredAt=-1;const anisotropy=renderer.capabilities.getMaxAnisotropy();
  // What each texture gets is in render/gpu/filter-policy.ts (the setting is the most any may have). Streamed textures are set here as they
  // arrive; the walk through the scene (walkScene) then settles every one, the arrays and the shaders' own included.
  const mostFilter=()=>Math.min(anisotropy,picture.anisotropy,device.policy.solidAnisotropy);
  const wantedFilter=(t:THREE.Texture,card:boolean)=>perfOn('filterPolicy')?filterFor(t,card,mostFilter()):Math.min(anisotropy,picture.anisotropy);
  function filterTextures(){
    // A texture shared by two kinds of material keeps the higher of the two; a change of the setting starts over.
    if(filteredAt!==picture.anisotropy){filtered=new WeakMap();filteredAt=picture.anisotropy;}
    scene.traverse(o=>{if(!(o instanceof THREE.Mesh))return;for(const material of Array.isArray(o.material)?o.material:[o.material]){const card=isCard(material);for(const value of Object.values(material))if(value instanceof THREE.Texture&&!value.isRenderTargetTexture&&value.image?.width>0&&value.image?.complete!==false){const af=wantedFilter(value,card);if((filtered.get(value)??-1)<af){filtered.set(value,af);if(value.anisotropy!==af)setAnisotropy(renderer,value,af);}}}});}
  // Props stream in with textures of up to 4096 px and their own shader programs. pois.ts hands each model to this queue as it arrives; one
  // texture or one light state's programs is built per step, with a pause that grows with the cost of the last step (game/render/gpu/gpu-warmup.ts).
  // The light states the warm-ups cover: whatever changes the scene's light count, torch on or off and the street lamps lit or not.
  // With a steady torch (flashlight.ts) only the lamps do: half the programs to compile, and switching the torch on swaps none.
  const steadyTorch=perfOn('steadyTorchLight'),torchStates=steadyTorch?1:2;
  const torchOnIn=(state:number)=>steadyTorch||state%2===1,lampsLitIn=(state:number)=>state>=torchStates;
  const lampStates=()=>torchStates*(!perfOn('steadyStreetLights')&&world2?.debug.streetLights.count?2:1),slicer=createTextureSlicer(renderer),compressor=createTextureCompressor(renderer),shadowPrograms=createShadowProgramWarmer(renderer),lightSync=new THREE.Object3D();
  // Shader programs where the GPU compiles them off the page's thread (KHR_parallel_shader_compile: ANGLE offers it on Direct3D 11 and
  // on Metal). three.js links a program when a draw first needs it and that draw then waits for the compiler. On Direct3D 11 that is
  // 0.85 s a program on average and up to 13 s for the largest, one after another, with the page and Chrome's whole GPU process stalled
  // meanwhile (Windows, RTX 5070 Ti: 434 programs, 141 s of a 264 s first load waiting in getProgramInfoLog; Metal compiles fast enough
  // that it never showed). Linked ahead and left to finish on their own they compile side by side, and nothing waits on them.
  const parallelCompile=renderer.extensions.has('KHR_parallel_shader_compile');
  type Program={isReady():boolean};
  const programOf=(material:THREE.Material)=>(renderer.properties.get(material) as {currentProgram?:Program}).currentProgram;
  const programsReady=(list:Iterable<Program|undefined>)=>{for(const p of list)if(p&&!p.isReady())return false;return true;};
  const allProgramsReady=()=>programsReady((renderer.info.programs??[]) as unknown as Program[]);
  /** Links every program `object` needs in light state `state` (torchOnIn, lampsLitIn), waiting for none. */
  function linkPrograms(object:THREE.Object3D,state:number){
    const light=flashlight.light,was=light.visible;light.visible=torchOnIn(state);
    const unlit=lampsLitIn(state)?world2?.debug.streetLights.warm():undefined;
    try{const materials=renderer.compile(object,camera,scene);if(perfOn('shadowWarmup'))shadowPrograms.compile(object,camera,scene);return [...materials].map(programOf);}finally{
      unlit?.();light.visible=was;
      // compile() leaves the scene's light setup as it was for this light state, and three.js (r180) draws the next frame's shadow
      // maps before that frame sets its lights up again: without this the shadow pass would build depth programs for street lamps
      // and a torch that are off, the very stall this warm-up is for. An empty object only gathers the lights.
      if(perfOn('shadowWarmup'))renderer.compile(lightSync,camera,scene);
    }
  }
  let linking=new WeakMap<THREE.Object3D,{state:number;programs:(Program|undefined)[]}>();
  let programScan=-Infinity,linkedFor=-2;
  let uploaded=new WeakMap<THREE.Source,number>(),frameTexels=0,sceneQueued=false;
  const budgetUploads=perfOn('loadBudget'),decodeAhead=createDecodeAhead();
  compressor?.prime();
  /** A queued texture's plain upload; 'done' once it is on the GPU with its mips. */
  const rawUpload=(t:THREE.Texture,urgent:boolean)=>{
    // Reusing a shared material should not copy each tile of its atlas from the CPU again.
    // initTexture still registers each view with three.js, including views with different samplers.
    if(budgetUploads&&uploaded.get(t.source)===t.source.version){decodeAhead.upload(t,()=>renderer.initTexture(t));return 'done' as const;}
    // Already there (a draw got to it first): slicing it in again would be wasted work.
    const held=renderer.properties.get(t) as {__webglTexture?:unknown;__version?:number};
    if(held.__webglTexture&&held.__version===t.version&&!slicer.busy(t)){decodeAhead.drop(t);uploaded.set(t.source,t.source.version);return 'done' as const;}
    // Behind the veil an <img>'s picture is decoded off this thread first (decode-ahead.ts).
    if(loading&&!decodeAhead.ready(t))return 'wait' as const;
    if(loading&&budgetUploads){
      const pixels=t.image.width*t.image.height;
      if(frameTexels&&frameTexels+pixels>8*1024*1024)return 'wait' as const;
      frameTexels+=pixels;
    }else if(perfOn('slicedUpload')){
      const status=slicer.upload(t,urgent);
      if(status==='done'){decodeAhead.drop(t);uploaded.set(t.source,t.source.version);}
      return status;
    }
    decodeAhead.upload(t,()=>renderer.initTexture(t));uploaded.set(t.source,t.source.version);return 'done' as const;
  };
  const gpuWarmup=createGpuWarmup({
    states:lampStates(),
    prepare:textures=>{if(loading)decodeAhead.want(textures);},
    upload:(t,urgent)=>{
      if(!(t.image?.width>0)||t.image?.complete===false)return 'wait';
      // A streamed prop's texture comes without any filtering of its own (1): solid until the walk finds what wears it. Given to every
      // texture and kept as the higher of two, this left leaves and normals at 16x whatever the policy said.
      if(t.anisotropy===1&&t.minFilter===THREE.LinearMipmapLinearFilter&&!uploaded.has(t.source))t.anisotropy=wantedFilter(t,false);
      if(!compressor)return rawUpload(t,urgent);
      // Then block-compressed, one texture at a time so only one is ever held both ways (texture-compressor.ts).
      if(compressor.claim(t)){decodeAhead.drop(t);return 'done';}
      if(!compressor.busy(t)){const status=rawUpload(t,urgent);if(status!=='done')return status;}
      return compressor.step(t,urgent,loading);
    },
    compile:(object,state)=>{
      // In play a streamed prop waits, hidden, until its programs have compiled, so its first draw does not stall on the compiler.
      // Behind the veil nothing waits here: every prop links at once and they compile side by side (the loading frames hold the draw).
      const waits=!loading&&parallelCompile&&perfOn('asyncPrograms'),pending=linking.get(object);
      if(waits&&pending?.state===state){if(!programsReady(pending.programs))return 'wait';linking.delete(object);return 'done';}
      const programs=linkPrograms(object,state);
      if(waits&&!programsReady(programs)){linking.set(object,{state,programs});return 'wait';}
      return 'done';
    },
  });
  scene.userData.gpuWarmup=gpuWarmup;
  /** Queues whatever reached the GPU outside the queue (texture arrays, first draws) to be compressed, and gives
   *  every texture the filtering its use is worth (filter-policy.ts). */
  function compressScene(){for(sceneWalk=walkScene(()=>false);sceneWalk;)stepWalk();}
  // In play the walk goes a slice a frame: done at once it took 10 ms, a dropped frame every four seconds.
  const walkSlice=createSlice(.3),filterSet=new WeakMap<object,number>();let sceneWalk:Generator<void,void,void>|undefined;
  const stepWalk=()=>{if(sceneWalk&&runSlice(sceneWalk,walkSlice))sceneWalk=undefined;};
  function* walkScene(over:()=>boolean):Generator<void,void,void>{
    // What each texture is worth over all its materials. Views of one picture can share one GPU texture: it takes the best of theirs.
    const wants=new Map<THREE.Texture,number>(),best=new Map<unknown,number>();
    const each=(t:THREE.Texture,material:THREE.Material)=>{
      if(t.isRenderTargetTexture||(t as THREE.DepthTexture).isDepthTexture||t.minFilter!==THREE.LinearMipmapLinearFilter)return;
      // Only a shader's own texture (not one of the material's maps) that its maker wanted plain stays plain.
      const own=t.anisotropy>1||Object.values(material).includes(t);if(!own)return;
      const af=Math.max(wants.get(t)??1,wantedFilter(t,isCard(material))),handle=(renderer.properties.get(t) as {__webglTexture?:WebGLTexture}).__webglTexture;
      wants.set(t,af);if(handle)best.set(handle,Math.max(best.get(handle)??1,af));
    };
    let list:THREE.Texture[]=[];
    // With nothing waiting, the bitmaps of pictures now held as blocks are closed too.
    if(compressor)list=yield* compressor.scan(scene,()=>gpuWarmup.pending===0&&!loading,over,each);
    else{const seen=new Set<THREE.Material>();scene.traverse(o=>{const m=(o as THREE.Mesh).material;if(m)for(const material of Array.isArray(m)?m:[m])if(!seen.has(material)){seen.add(material);materialTextures(renderer,material,t=>each(t,material));}});}
    for(const [t,af] of wants){
      const handle=(renderer.properties.get(t) as {__webglTexture?:WebGLTexture}).__webglTexture,most=handle?best.get(handle)??af:af;
      if(filterSet.get(handle??t)!==most||t.anisotropy!==most){filterSet.set(handle??t,most);filtered.set(t,most);setAnisotropy(renderer,t,most);}
    }
    if(list.length)gpuWarmup.add({label:'textures',textures:list});
  }
  // A lost context (game/render/gpu/context-loss.ts): what was uploaded or linked is gone. Compressed textures are queued again,
  // and what was drawn once from them (impostor atlases, the far shadow) is drawn again when they are back.
  const offContextLoss=onContextLoss(renderer,{
    lost:()=>{uploaded=new WeakMap();linking=new WeakMap();warmupFence=null;},
    restored:()=>{
      const again=compressor?.lost()??[];
      if(again.length){compressor?.prime();gpuWarmup.add({label:'textures',textures:again,onDone:()=>rebuildBaked(renderer)});}
      else rebuildBaked(renderer);
      if(loading){warmupDraws=0;sceneQueued=false;}
      texturesDirty=true;shadowDirty=true;sunDirty=true;
    },
  });
  scene.userData.limitLod=(texture:THREE.Texture,min:number)=>limitLod(renderer,texture,min);
  const diagnostic={ready:true,position:player,elapsed:0,darkness:0,fps:60,drawCalls:0,triangles:0,active:false,pace,audio,
    flashlightStatus(){return flashlight.inspect();},
    /** Dev: play one creature sound 4 m in front of the player. Names: screech, grab, hiss, stalk (clicks), knock, branch, breath, call, reveal. */
    hear(name:string){
      void audio.start();void audio.resume();
      camera.getWorldDirection(forward);const at=player.clone().addScaledVector(forward,4);at.y+=1.5;
      if(name==='screech')audio.screech(at,.6);else if(name==='grab')audio.screech(at,1);else if(name==='hiss')audio.hiss(at);
      else if(name==='stalk')audio.stalkCue(at);else if(name==='reveal')audio.creatureReveal(at);
      else if(name==='knock')audio.knock(at);
      else if(name==='branch'||name==='breath'||name==='call')audio.cue(name,at);
      else return 'unknown: screech, grab, hiss, stalk, knock, branch, breath, call, reveal';
      return 'playing '+name;
    },
    /** Dev: every hide with its place and who is in it; get into one (crouched with `quiet`), and out. */
    hides(){return hides?.list();},hide(id:string,quiet=false){return hides?.enter(id,quiet);},unhide(){return hides?.leave();},
    creatureModelStatus(){return encounters.modelStatus();},
    creatureVisibility(){return encounters.visibilityStatus();},
    creatureNavigation(){return encounters.navigationStatus();},
    creaturePreview(x:number,z:number,yaw=0){encounters.preview(x,z,yaw);},
    /** The creature's mind: behaviour, scores, boldness, what it sees and remembers. */
    creatureBrain(){return encounters.visibilityStatus().brain;},
    /** Run the creature's AI for a number of seconds without rendering (a hidden tab pauses the game). */
    creatureThink(seconds=1,step=1/30,crouch=false,sprint=false){
      camera.getWorldDirection(forward);
      for(let t=0;t<seconds;t+=step){elapsed+=step;encounters.update(step,elapsed,player,forward,diagnostic.darkness,hours,senses(step,crouch,sprint,false,false));lastFoot.copy(player);if(encounters.takeStrike())beginGrab();}
      collisions.replace('creature',encounters.solidColliders());
      return {brain:encounters.visibilityStatus().brain,presence:encounters.visibilityStatus().presence,position:creature.position.toArray(),grab:grab?{...grab}:undefined};
    },
    /** The scripted opening: phase ('quiet', 'glimpse', 'interlude', 'tree', 'breathing', 'free'), clock, the encounter running. */
    opening(){return encounters.openingStatus();},
    /** Jump the opening to a phase now, e.g. 'glimpse' or 'tree' to see an encounter without waiting for it. */
    openingJump(phase:'quiet'|'glimpse'|'interlude'|'tree'|'breathing'|'free'){encounters.jumpOpening(phase);return encounters.openingStatus();},
    /** The pause menu's creature spawns: 'natural', 'hunt', 'tree', 'idle', 'walk' or 'run'. */
    creatureSpawn(mode:CreatureMode='natural'){camera.getWorldDirection(forward);encounters.spawn(player,forward,mode);},
    creatureHunt(){this.creatureSpawn('hunt');},
    /** The run: day, clock, status, the day's noise (its loudest place and noisiest ones), and the scene playing (caught, sleep or lost). */
    run(){return{...gameRun.state(),hours,absHours:absHours(),noise:{loudest:dayNoise.loudest(),places:dayNoise.places(6)},scene:grab?{...grab,sleep:undefined}:undefined,doorBarred:world2?.cabinDoorBarred()??false};},
    /** Put the run on day `n` (1 to 5) at clock hour `hour`, no events (a night: `setDay(2, 19.5)`). It changes where the run is, not the noise log. */
    setDay(n:number,hour=RUN.startHour){setClock(hour,n);return this.run();},
    /** Press the bed as the player would: sleeps (or says why not). */
    sleepNow(){trySleep();return this.run();},
    /** Show the line that appears over the view, and the day's name. */
    sayDay(){showDay(gameRun.day);},
    /** Raise the torch without fetching it from the bench. */
    equipTorch(){flashlight.devEquip();},
    /** The bicycle: its state, the view's parts, and where it stands. Dev only. */
    bike(){return{mounted:bike.mounted,speed:bike.speed,heading:bike.heading,position:{...bike.position},load:bike.loadKind,lean:bikeView?.lean,steer:bikeView?.steer,wheel:bikeView?.wheelAngle,crank:bikeView?.crankAngle,roll:bikeView?.roll,loaded:bikeView?.loaded,surface:bikeSurface()};},
    /** Stand at the bicycle and get on it (facing the way you look). Returns whether it worked. */
    rideNow(){if(!bikeView||bike.mounted)return bike.mounted;teleport(bike.position.x,bike.position.z);player.y=characterSupportAt(player.x,player.z,(parkedY??player.y)+.5,movementGround,collisions);return mountBike();},
    dismountNow(){dismountBike();return !bike.mounted;},
    ringBell(){ringBell();},
    /** Where its face is, for aiming the torch at it. */
    creatureHead(){return encounters.headPosition(new THREE.Vector3()).toArray();},
    /** Be taken now, as if it had reached you. */
    die(id=channel.me){
      if(channel.guest||grab||rescue.host.fallen(id))return;
      taken=channel.ids.includes(id)?id:channel.me;beginGrab();
    },
    capture(){return capture.inspect();},
    rescue(){return structuredClone(rescue.state());},
    creatureStep(dt:number,time:number,speed:number){return encounters.previewStep(dt,time,speed);},
    setRatio(r:number){diagnosticRatio=r;pixelRatio=r;renderer.setPixelRatio(r);resize();},
    graphics(){const gl=renderer.getContext();return{device:describeDevice(device),policy:device.policy,timer:!!gl.getExtension('EXT_disjoint_timer_query_webgl2'),version:gl.getParameter(gl.VERSION),size:renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),memory:renderer.info.memory,anisotropy:Math.min(anisotropy,picture.anisotropy),settings:{...settings,bindings:undefined},picture:{...picture},shadowSize:sunShadow.size,antialias:picture.aa,pacing:'requestAnimationFrame'};},
    /** Open, close or (no argument) toggle the paper map; returns whether it is open. */
    map(open?:boolean){if(open===undefined)islandMap?.toggle();else if(open)islandMap?.open();else islandMap?.close();return islandMap?.isOpen;},
    inventory(){const rows:{name:string,triangles:number,instances:number}[]=[];scene.traverse(o=>{if(o instanceof THREE.Mesh){const count=o instanceof THREE.InstancedMesh?o.count:1;rows.push({name:o.name||o.parent?.name||o.type,triangles:((o.geometry.index?.count??o.geometry.attributes.position.count)/3)*count,instances:count});}});return rows.sort((a,b)=>b.triangles-a.triangles).slice(0,25);},
    async record(seconds=6){profileRows.length=0;profileUntil=performance.now()+seconds*1000;await new Promise(r=>setTimeout(r,seconds*1000+50));return profileRows.slice();},
    async benchmark(excluded:string[]=[],frames=10){
      benchmarking=true;
      const hidden:THREE.Object3D[]=[];
      scene.traverse(o=>{if(o.visible&&((excluded.includes('undergrowth')&&o.name==='Photographic forest understory')||(excluded.includes('canopy')&&o.name.startsWith('Canopy')))){hidden.push(o);o.visible=false;}});
      scene.userData.profileForceReflection=true;scene.userData.profileSkipReflection=excluded.includes('reflection');scene.userData.profileSkipFog=excluded.includes('fog');
      const results:Record<string,number>[]=[];
      try{for(let i=0;i<frames+3;i++){renderer.info.reset();const row=await atmosphere.measure(elapsed,diagnostic.darkness);if(i>=3)results.push({...row,triangles:renderer.info.render.triangles,calls:renderer.info.render.calls});}}
      finally{hidden.forEach(o=>o.visible=true);scene.userData.profileForceReflection=false;scene.userData.profileSkipReflection=false;scene.userData.profileSkipFog=false;benchmarking=false;}
      return results;
    },
    shadowProbe(x:number,y:number,z:number){const uv=new THREE.Vector3(x,y,z).applyMatrix4(sun.shadow.matrix);return {size:sunShadow.size,texel:sunShadow.texel,uv:uv.toArray(),matrix:sun.shadow.matrix.toArray()};},
    inspect(){return {position:player.toArray(),elapsed,hours,flying,collision:collisions.stats(),biome:biomeAt(player.x,player.z),darkness:this.darkness,fps:this.fps,drawCalls:this.drawCalls,triangles:this.triangles,active:isActive(),terrain:terrain.streamingStats,trees:forest.colliders.length,encounterVisible:scene.getObjectByName('something-between-the-trees')?.visible};},
    groundingAudit(){
      let maxGap=-Infinity,minGap=Infinity,vertices=0,trunks=0;
      const matrix=new THREE.Matrix4(),v=new THREE.Vector3(),scale=new THREE.Vector3();
      scene.traverse(object=>{
        if(!(object instanceof THREE.InstancedMesh)||!object.geometry.getAttribute('rootHeightsA'))return;
        const p=object.geometry.attributes.position,names=['rootHeightsA','rootHeightsB','rootHeightsC','rootHeightsD'];
        for(let i=0;i<object.count;i++){
          object.getMatrixAt(i,matrix);scale.setFromMatrixScale(matrix);trunks++;
          for(let j=0;j<16;j++){
            const a=object.geometry.getAttribute(names[Math.floor(j/4)]);const shift=a.array[i*4+j%4];
            v.set(p.getX(j),p.getY(j)+shift,p.getZ(j)).applyMatrix4(matrix);
            const gap=v.y-heightAt(v.x,v.z);maxGap=Math.max(maxGap,gap);minGap=Math.min(minGap,gap);vertices++;
          }
        }
      });return{maxGap,minGap,vertices,trunks};
    },
    sceneStats(){const rocks:{x:number,y:number,z:number,d:number}[]=[];const m=new THREE.Matrix4(),v=new THREE.Vector3();scene.traverse(o=>{if(o instanceof THREE.InstancedMesh&&!Array.isArray(o.material)&&o.material.name==='Scanned mossy stone'){for(let i=0;i<o.count;i++){o.getMatrixAt(i,m);v.setFromMatrixPosition(m);rocks.push({x:v.x,y:v.y,z:v.z,d:v.distanceTo(player)});}}});return {rocks:rocks.sort((a,b)=>a.d-b.d).slice(0,5),plants:scene.getObjectByName('Photographic forest understory')?.userData,treeSample:forest.colliders.filter(t=>Math.hypot(t.x-player.x,t.z-player.z)<12).slice(0,6)};},
    setTime(t:number){elapsed=Math.max(0,t);setClock(RUN.startHour+t/60,1);},
    setHours(h:number){setClock(h);},
    setFlying(value:boolean){flying=value;},
    collisionProbe(x:number,z:number){return collisions.nearby(x,z,5);},
    move(dx:number,dz:number){const p=moveCharacter(player,dx,dz,1.69,heightAt,collisions);player.set(p.x,p.y,p.z);return player.toArray();},
    teleport,
    look(y:number,p:number){yaw=y;pitch=p;},
    /** Every door of the rebuilt world: id ("<placement>#<n>"), placement, open (0 shut .. 1 wide), target, closed, hinge position and yaw. */
    doors(){return world2?world2.debug.doors.list():[];},
    /** Put a door at `open` (0..1 or true/false) at once, or pass animate=true to swing it; `id` may be just the placement id. */
    setDoor(id:string,open:number|boolean,animate=false){return world2?world2.debug.doors.set(id,open,animate):false;},
    /** Run one whole engine frame now (sky, forest and colliders, drawing): a hidden tab may not run frames at all. */
    snap(){
      cancelAnimationFrame(raf);last=performance.now()-16;stepping=true;
      try{animate(performance.now());return camera.position.toArray();}finally{stepping=false;}
    },
    /** Dev measurement (game/dev/perf-probe.ts, game/core/perf-flags.ts). drive() runs the real simulation without a focused tab; hold() presses scripted keys; start()/stop() record one row per frame. */
    perf:{
      gpuTimer:!!probe?.gpuTimer,
      /** Changes whenever the game is rebuilt (a hot update remounts it without reloading the page); a measurement is only valid if it did not change. */
      instance:Math.round(performance.now()*1000),
      drive(on:boolean,creature=false){benchActive=on;benchCreature=creature;if(on){arrival?.hide();entered=true;}if(!on)benchHeld.clear();},
      /** An unseen hiker standing at (x, z), so that what gives way to one can be watched from outside; none without arguments. */
      hiker(x?:number,z=0){benchHiker=x===undefined?undefined:new Map([['bench',{x,y:heightAt(x,z),z}]]);},
      hold(...actions:Action[]){benchHeld.clear();for(const a of actions)benchHeld.add(a);},
      start(){probe?.start();},stop(){return probe?.stop()??[];},
      switches:perfSwitches,on:perfOn,
      /** The automatic quality: what runs and why. quality('low') holds a level and quality('auto') lets go; {gpuLoad:ms} adds a made-up
       *  GPU cost (ms at High), and {live:true} lets it adjust while the bench drives or the window has no focus. */
      quality(ask?:QualityLevel|'auto'|{gpuLoad?:number;live?:boolean}){
        if(typeof ask==='string'){auto.force(ask==='auto'?undefined:ask);applyPicture();}
        else if(ask){if(ask.gpuLoad!==undefined)auto.load=ask.gpuLoad;if(ask.live!==undefined)auto.live=ask.live;}
        return{setting:settings.quality,running:autoRunning(),picture:{...picture},...auto.state(settings.frameCap)};
      },
      setSpeed(speed:number){cycleSpeed=speed;},
      /** True once nothing is still streaming in: loading done, no asset in flight, terrain chunks cut, props loaded. */
      settled(){return !loading&&forest.ready&&pendingAssets===0&&terrain.streamingStats.pendingChunks===0&&(world2?world2.debug.pois.ready():true)&&!!scene.getObjectByName('Photographic forest understory')?.userData.ready&&gpuWarmup.pending===0;},
      /** Ablation for measurement: hide every named object matching the regex (a vegetation rebuild may bring sectors back), and put them back. */
      hide(pattern:string){const re=new RegExp(pattern,'i'),found:THREE.Object3D[]=[];scene.traverse(o=>{if(o.visible&&o.name&&re.test(o.name)&&!(o as THREE.Light).isLight)found.push(o);});for(const o of found){o.visible=false;perfHidden.push(o);}return found.length;},
      unhide(){for(const o of perfHidden)o.visible=true;perfHidden.length=0;},
      /** Ablation: switch the sun's shadow pass off or on, skip the fog passes or the water reflection. */
      ablate(o:{sunShadow?:boolean;fog?:boolean;reflection?:boolean}){if(o.sunShadow!==undefined){sun.castShadow=o.sunShadow;shadowDirty=true;}scene.userData.profileSkipFog=o.fog===false;scene.userData.profileSkipReflection=o.reflection===false;},
      /** Time the collision query the sun-ray canopy map is built from: `runs` calls of nearby(player, radius). Dev measurement only. */
      nearbyCost(radius=54,runs=40){const times:number[]=[];let n=0;for(let i=0;i<runs;i++){const t=performance.now();n=collisions.nearby(player.x+i*.37,player.z,radius).length;times.push(performance.now()-t);}times.sort((a,b)=>a-b);return{count:n,medianMs:times[Math.floor(runs/2)],maxMs:times[runs-1]};},
      /** The live renderer, scene and sun, for one-off measurements from the console. Dev only. */
      handles(){return{renderer,scene,sun,camera,THREE,farShadow,atmosphere};},
      /** Switch the torch on or off (it eases up or down over half a second of game time). Dev measurement only. */
      torch(on:boolean){const s=flashlight.inspect();if(s.owned&&s.on!==on)flashlight.toggle();},
      /** GPU texture memory estimate by source file, with duplicate uploads called out. */
      textures(){return textureReport(scene);},
      /** Decodes every compressed texture on the GPU and compares it with its image (game/dev/texture-check.ts). */
      textureCheck(options?:{limit?:number}){return import('../dev/texture-check').then(m=>m.checkTextures(renderer,scene,compressor,options));},
      /** What the GPU warm-up queue has done so far and what is left. */
      warmup(){return{pending:gpuWarmup.pending,log:gpuWarmup.log()};},
      /** What the camera would submit, grouped by mesh name (frustum and layer tests only). */
      drawList(){return drawList(scene,camera);},
      /** The scene itself, for one-off inspection from the console (instance positions, materials). */
      scene(){return scene;},
      /** The player's camera, for picking from the console (what is under this pixel). */
      camera(){return camera;},
      /** The forest's crown band (metres, near crown to light crown), live: set x and y to measure another band. */
      crownBand(){return forest.crownBand;},
      /** The eye's state: the metered scene luminance (log2) it has adapted to and the exposure the final image applies (dev). */
      exposure(){const g=scene.userData.grade as Grade|undefined;return{exposure:g?+(exposureOf(g)*2**(g.bias+LIGHT_TUNING.exposure)).toFixed(3):null,anchor:g?.anchor};},
      /** What the sun's shadow pass would draw right now: casters inside the shadow camera's frustum. */
      shadowList(){sun.shadow.updateMatrices(sun);return drawList(scene,camera,sun.shadow.camera);},
      /** Of the instances the sun's shadow pass submits, how many reach the shadow frustum. */
      shadowCulling(){sun.shadow.updateMatrices(sun);return shadowInstanceCulling(scene,camera,sun.shadow.camera);},
      /** The start-up's synchronous building, stage by stage: [stage, ms since createGame began when it ended]. */
      startup(){return startupMarks.slice();},
      /** The terrain height cache on this thread: blocks held, and how many were built from scratch and how long that took. */
      heights(){return terrainHeightStats();},
      /** Programs three.js looked up again over the next `frames` frames, per frame and by material (none on a settled frame). */
      async programLookups(frames=60){const count=countProgramLookups(renderer);for(let i=0;i<frames;i++)await new Promise(requestAnimationFrame);const rows=count.stop();return{perFrame:rows.reduce((a,r)=>a+r[1],0)/frames,rows};},
      /** Names of the compiled shader programs, to see which ones appeared between two moments. */
      programNames(){return (renderer.info.programs??[]).map(p=>`${p.name}#${(p as unknown as {id:number}).id}`);},
      renderInfo(){const i=renderer.info;return{programs:i.programs?.length??0,textures:i.memory.textures,geometries:i.memory.geometries,lights:(()=>{let n=0;scene.traverse(o=>{if((o as THREE.Light).isLight&&o.visible)n++;});return n;})(),buffer:renderer.getDrawingBufferSize(new THREE.Vector2()).toArray()};},
      /** GPU milliseconds per stage of one frame (opaque, water, terrainSun, fog, resolve, antialias); shadows=true redraws the sun and torch maps inside 'opaque'. */
      async gpuStages(shadows=false){benchmarking=true;try{renderer.info.reset();renderer.shadowMap.needsUpdate=shadows;sun.shadow.needsUpdate=shadows;return await atmosphere.measure(elapsed,diagnostic.darkness);}finally{benchmarking=false;}},
    },
  };
  if(import.meta.env.DEV)(window as unknown as {__SILENCE__:typeof diagnostic}).__SILENCE__=diagnostic;

  // __WORLD__.flares: give(n) fills the pocket, light(x,z) sets one burning (by default 4 m toward -z of you), stats().
  if(import.meta.env.DEV&&world2)Object.assign(world2.debug,{flares:{give:(n=FLARE.carry)=>party?.flares.give(n),light:(x=player.x,z=player.z-4)=>party?.flares.light(x,z),stats:()=>flares?.stats()}});
  if(import.meta.env.DEV&&world2)(window as unknown as {__WORLD__:typeof world2.debug}).__WORLD__=world2.debug;
  let stepping=false;
  const testPage=window as Window&{render_game_to_text?:()=>string;advanceTime?:(ms:number)=>void};
  if(import.meta.env.DEV){
    testPage.render_game_to_text=()=>{
      const focus=world2?.interaction.focused,body=party?.snapshot?.body??encounters.snapshot();
      const state=world2?.objectiveState;
      return JSON.stringify({
        mode:loading?'loading':!entered?'arrival':gameRun.over?gameRun.status:admin.open?'pause':party?.waiting?'waiting':
          grab?.kind??(mapOpen?'map':inventoryOpen?'pack':reading?'board':waitingForHelp()?'down':rescue.carried()?'carrying':'play'),
        coordinates:'metres, +x east, -z north, y up, yaw zero toward -z',seed:WORLD_SEED,day:gameRun.day,hours,elapsed,
        player:{...pose(),speed:lastSpeed,velocity:velocity.toArray(),airborne,climbing:world2?.climbing,stamina:stamina.state,
          pebble:pebble.cooling,pebbles:pebbleCount(),torch:flashlight.inspect(),inventory:world2?.inventory()},
        crew:party?[...party.others]:[],mark:party?.mark,route:route??null,guide,feedback:field.message,
        rescue:channel.ids.length>1?rescue.state():undefined,
        focus:focus?{id:focus.id,text:world2?.interaction.text,progress:world2?.interaction.progress}:undefined,
        nearby:world2?.interaction.entries().filter(e=>e.enabled&&e.position.distanceTo(player)<9).map(e=>[e.id,e.position.toArray()]),
        listener:body.visible?body:undefined,repairs:state?.repairs,helicopter:state?.helicopter,pad:state?.pad,generator:state?.generator,
      },(_,v)=>typeof v==='number'?Math.round(v*1000)/1000:v);
    };
    testPage.advanceTime=(ms:number)=>{
      if(disposed||loading||!Number.isFinite(ms)||ms<=0)return;
      const count=Math.ceil(ms/(1000/60));
      stepping=true;
      try{for(let i=0;i<count;i++){cancelAnimationFrame(raf);animate(last+ms/count);}}
      finally{stepping=false;last=performance.now();}
    };
  }
  // Dev-only creature review stage: open the game with ?spider-lab.
  let spiderLab:Awaited<ReturnType<typeof import('../dev/spider-lab')['createSpiderLab']>>|undefined;
  if(import.meta.env.DEV&&new URLSearchParams(location.search).has('spider-lab'))void import('../dev/spider-lab').then(m=>{
    spiderLab=m.createSpiderLab({scene,camera,heightAt,world:collisions,setHours:h=>{hours=h;},teleport,equip:()=>{flashlight.devEquip();},markShadows:()=>{shadowDirty=true;},darkness:()=>diagnostic.darkness});
    (window as unknown as {__SPIDER__:typeof spiderLab}).__SPIDER__=spiderLab;
  });

  // The torch and the street lamps are the only lights that come and go, and each combination is a different shader program for every lit
  // material: torch off/on, then (when there are lamps) the same with the lamp pool lit. Every one is drawn here, behind the loading veil,
  // so neither picking the torch up nor the first dusk ever compiles anything mid-game.
  // Every texture a material in the scene (or a shader uniform) holds goes to the GPU now, behind the veil: the river's normal and foam
  // maps, the understory atlases, the creature's skin. Each is 50-100 ms in the frame it would otherwise be first drawn.
  function uploadSceneTextures(queued=false){
    const seen=new Set<THREE.Texture>(),pending:THREE.Texture[]=[];
    const add=(value:unknown)=>{
      const t=value as THREE.Texture|undefined;
      if(!t?.isTexture||seen.has(t))return;seen.add(t);
      const d=t as unknown as {isRenderTargetTexture?:boolean;isDepthTexture?:boolean;isCubeTexture?:boolean;isData3DTexture?:boolean;isCompressedTexture?:boolean};
      if(d.isRenderTargetTexture||d.isDepthTexture||d.isCubeTexture||d.isData3DTexture||d.isCompressedTexture)return;
      if(!(t.image?.width>0)||t.image?.complete===false)return;
      // On the GPU as it stands. One sent before its filtering was settled (the distant forest's bake takes the trees' maps early) is
      // queued again here, rather than decoded and sent anew by the warm-up draw.
      const sent=renderer.properties.get(t) as {__webglTexture?:unknown;__version?:number};
      if(sent.__webglTexture&&sent.__version===t.version)return;
      if(queued){filtered.set(t,t.anisotropy);pending.push(t);}else renderer.initTexture(t);
    };
    scene.traverse(o=>{
      const m=(o as THREE.Mesh).material as THREE.Material|THREE.Material[]|undefined;if(!m)return;
      for(const material of Array.isArray(m)?m:[m]){
        for(const v of Object.values(material))add(v);
        const uniforms=(material as THREE.ShaderMaterial).uniforms;if(uniforms)for(const key of Object.keys(uniforms))add(uniforms[key]?.value);
        // The pictures a patched material's shader reads (the ground's, the creature's skin) are only in its compiled uniforms;
        // left out, each was decoded and uploaded in the middle of the first draw that used it.
        const compiled=(renderer.properties.get(material) as {uniforms?:Record<string,{value:unknown}>}).uniforms;
        if(compiled)for(const key in compiled){const v=compiled[key]?.value as THREE.Texture|undefined;if(v?.isTexture&&v.image instanceof HTMLImageElement)add(v);}
      }
    });
    // The forest's own maps too, rather than all in the warm-up draw's frame (forest.ts warmupTextures).
    for(const t of forest.impostorSource.textures)add(t);
    if(pending.length)gpuWarmup.add({label:'scene',textures:pending});
  }
  const warmupTotal=()=>perfOn('lampWarmup')?lampStates():torchStates;
  function warmupRender(darkness:number){
    // Draw the rig and its depth material with every light configuration while
    // the loading veil still covers the canvas. A compile alone would leave
    // skin buffers, bone textures, and texture uploads to the first encounter.
    if(warmupDraws===0){forest.warmupTextures(renderer);farForest?.update();farScatter?.update();farPlants?.update();if(perfOn('streamWarmup'))uploadSceneTextures();if(perfOn('slicedUpload'))slicer.prime();if(perfOn('streamWarmup'))compressScene();}
    const light=flashlight.light,wasVisible=creature.visible,beamWasVisible=light.visible,intensityWas=light.intensity,flashWas=scene.userData.flashlight;
    const listener=scene.getObjectByName('The Listener'),listenerWasVisible=listener?.visible;
    if(listener)listener.visible=true;
    // Program linking alone leaves the first uniform lookup until draw. On
    // Metal the hidden star field stalled that first night frame for 46–64 ms.
    const stars=perfOn('starWarmup')?scene.getObjectByName('Resolved stellar points'):undefined;
    const starsVisible=stars?.visible;
    if(stars)stars.visible=true;
    if(perfOn('shadowWarmup')&&perfOn('rigWarmup'))shadowPrograms.warmSkinnedUniforms();
    const restoreHands=flashlight.warmHands();
    creature.visible=true;light.visible=torchOnIn(warmupDraws);
    // The torch as it is when switched on: lit, and handed to the fog's beam (atmosphere.ts), so the beam's shadow-map and cookie reads
    // are first bound here and not on the night the player switches it on.
    if(light.visible){light.intensity=14;scene.userData.flashlight=light;}
    const unlit=lampsLitIn(warmupDraws)?world2?.debug.streetLights.warm():undefined;
    const unstruck=flares?.warm();
    // Direct3D 11 (ANGLE) builds part of each program only at its first real draw, for the vertex layout and the render target it
    // meets there; a compile alone leaves that to whichever frame first shows the thing. So the warm-up draws draw the whole world,
    // not just the view from the start: the cabin, the far props, everything in every light state, behind the veil.
    const culled:THREE.Object3D[]=[];
    if(perfOn('warmupUnculled'))scene.traverse(o=>{if(o.frustumCulled){o.frustumCulled=false;culled.push(o);}});
    renderer.shadowMap.needsUpdate=true;sun.shadow.needsUpdate=true;light.shadow.needsUpdate=light.visible;
    try{atmosphere.render(elapsed,darkness);}finally{
      restoreHands();if(stars)stars.visible=!!starsVisible;
      for(const o of culled)o.frustumCulled=true;
      unlit?.();unstruck?.();creature.visible=wasVisible;if(listener)listener.visible=!!listenerWasVisible;light.visible=beamWasVisible;light.intensity=intensityWas;scene.userData.flashlight=flashWas;shadowDirty=true;
    }
    if(++warmupDraws===warmupTotal()){
      warmupFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
      if(perfOn('streamWarmup'))compressScene();
      // Everything already in the scene, in every light state it can meet, shadow passes included: materials that were out of view
      // during the warm-up draws too. Queued now, it is worked off behind the veil (the drain below keeps loading on until it is),
      // instead of in 15 to 30 ms steps while the veil fades.
      startupMark('warm-up drawn');
      if(perfOn('streamWarmup'))gpuWarmup.add({label:'scene',textures:[],object:scene});
    }
  }

  // The game starts indoors, which costs far less than the forest does: the frames the automatic quality times behind the veil
  // are drawn from just outside the cabin door, looking away from it.
  const outside=world2?.doorPoint();
  function renderOutside(darkness:number){
    const position=camera.position.clone(),turn=camera.quaternion.clone();
    camera.position.set(outside!.x,heightAt(outside!.x,outside!.z)+1.69,outside!.z);camera.rotation.set(-.15,outside!.yaw+Math.PI,0,'YXZ');camera.updateMatrixWorld();
    try{atmosphere.render(elapsed,darkness);}finally{camera.position.copy(position);camera.quaternion.copy(turn);camera.updateMatrixWorld();}
  }

  const mayDraw=createFrameLimit();
  function animate(now:number){
    if(disposed)return;
    raf=requestAnimationFrame(animate);
    // The frame rate limit. A 120 or 144 Hz screen asks for a frame every 7 to 8 ms; drawing every one keeps the GPU
    // flat out (heat, fans, a laptop slowing itself down) and the time between frames swings with how busy the scene is.
    // Skipping a refresh when the last frame is younger than the limit allows gives an even 60 (or 120) instead. The
    // margin lets a frame that arrives a little early still be drawn. Measurements (perf.drive) are never held back.
    const idle=!loading&&!entered&&now-loadCompleteAt>3400;
    const cap=benchActive?0:idle?8:settings.frameCap;
    if(!stepping&&(perfOn('frameDeadlines')?!mayDraw(now,cap):cap>0&&now-last<1000/cap*.85))return;
    const frameDuration=now-last,startCPU=performance.now();
    if(probe)probe.marks.start=startCPU;
    // Never negative: after snap() (dev) or a long block the browser can hand the next frame a timestamp older than `last`, and a negative
    // step ran the clock, the fades and the camera's easing backwards (the camera left the world, measurements and stills went wrong).
    const rawDelta=Math.max(0,Math.min(frameDuration/1000,.1));last=now;
    if(benchmarking)return;
    guardTab();
    if(document.hidden&&!stepping)return;
    party?.tick(now,isActive()&&!grab);
    if(world2?.finished){void audio.suspend();world2.debug.runAudio.update(0,{position:camera.position,forward},false);return;}
    if(channel.guest)waiting.style.display=entered&&party?.waiting?'grid':'none';
    if(!loading&&admin.open){if(!cap)auto.idle(frameDuration,performance.now()-startCPU);admin.update(now);return;}
    const dt=Math.min(rawDelta,.04);
    frameAverage=frameAverage*.98+rawDelta*1000*.02;
    // One complete, continuous day every 24 active minutes; test tools can accelerate it.
    const active=isActive(),simulate=active;
    // The clock runs on through a catch (the run counts it) but stands still while a sleep fades out: the run has already moved to dawn.
    if(simulate){
      elapsed+=dt;
      // Shorten the first quiet afternoon. Timed repairs and any running machinery use the normal
      // one-minute hour so an objective's displayed seconds always match play time.
      const rate=world2?runClockRate(gameRun.day,hours,machines.size+Number(world2.jobs.busy),world2.objectiveState.repairs.pulls,cycleSpeed):cycleSpeed;
      if(!channel.guest&&(!grab||grab.kind==='caught')){hours=(hours+dt*rate/60)%24;onRunEvents(gameRun.advance(hours));}
      if(!channel.guest)world2?.time(absHours());
      party?.flares.update(dt);
      const hit=pebble.update(dt);
      stone.visible=pebble.flying;
      if(stone.visible)stone.position.copy(pebble.pos);
      if(hit){
        audio.foley('stone',hit);noise.emit({type:'noise',source:'stone',x:hit.x,z:hit.z,loudness:NOISE.alarm});
      }
    }
    if(noticeUntil&&now>noticeUntil){notice.style.opacity='0';noticeUntil=0;}
    if(bannerUntil&&now>bannerUntil){banner.style.opacity='0';bannerUntil=0;}
    if(!grab&&simulate&&!channel.guest&&rescue.host.step(elapsed,channel.ids)){
      taken=rescue.state().down[0]?.id;
      startScene('caught',GRAB.black);
    }
    if(grab){
      if(simulate)grab.t+=dt;
      if(grab.kind==='lost'){
        // The run is over: black, the line, and then the island laid out again. The black never lifts.
        blackout.style.opacity=String(ramp(grab.t,0,1.8));card.style.opacity=String(ramp(grab.t,2.2,3.2));
        if(grab.t>8)newIsland();
      }else{
        const g=screenOf(grab);
        if(g.respawn&&!grab.respawned&&!channel.guest){
          if(grab.kind==='caught'&&taken&&channel.ids.some(id=>id!==taken&&!rescue.host.fallen(id))&&
              !rescue.host.fallen(taken))leaveHiker(taken);
          else{grab.respawned=true;wake(now);}
        }
        // A wake that was the lost run starts that scene at once; leave the screen to it.
        const after=grab as Scene|undefined;
        if(after&&after.kind!=='lost'){
          const witness=taken&&taken!==channel.me&&!after.respawned;
          blackout.style.opacity=String(witness?0:g.black);card.style.opacity=String(witness?0:g.card);
          if(g.done&&after.respawned)finishCapture();
        }
      }
    }
    if(!grab&&blinkUntil){blackout.style.opacity=String(Math.max(0,(blinkUntil-now)/400));if(now>=blinkUntil)blinkUntil=0;}
    const skyState=sky.update(hours,player,elapsed),darkness=skyState.darkness;
    // One exposure everywhere (final-image.ts exposureOf); the room is lit to read at it instead: its daylight fill follows the sky.
    setRoomFill(1-darkness);
    // For shaders that work out light themselves (the ground's relief shadows, terrain.ts).
    scene.userData.sunDirection=skyState.sunDirection;
    diagnostic.darkness=darkness;diagnostic.elapsed=elapsed;
    if(probe)probe.marks.sky=performance.now();
    const down=rescue.mine(),carrying=!!rescue.carried();
    const helping=rescue.state().down.find(d=>d.help?.by===channel.me);
    const watching=grab?.kind==='caught'&&taken&&taken!==channel.me&&!grab.respawned;
    // In a hide: no walking, no footsteps, hands and torch away.
    if(down)hides?.drop();
    hides?.update(active?dt:0,camera);
    const tucked=!!hides?.busy,locked=!!down||!!grab&&!watching||tucked;
    if(bike.mounted&&(locked||flying))dismountBike();
    if(down){
      const at=rescue.location(down);
      if(down.carrier&&mapOpen)islandMap?.close();
      world2?.letGo();player.set(at.x,at.y,at.z);velocity.setScalar(0);jumpVelocity=0;airborne=false;
    }
    const directionZ=locked?0:(held('forward')?1:0)-(held('back')?1:0)-touchMove.y;
    const directionX=locked?0:(held('right')?1:0)-(held('left')?1:0)+touchMove.x;
    // A latched crouch is let go by whatever takes the body over.
    if(down||bike.mounted||world2?.climbing)crouchLatched=false;
    // Let go under something lower than standing height, the crouch stays until there is room (locomotion.ts).
    const crouch=legs.stance(collisions,player,!!helping||held('crouch'),!locked&&!carrying&&!flying&&!world2?.climbing&&bike.allows('crouch'));
    // Asked to sprint: the key, or on touch a firm push on the stick. Whether the player really sprints is up to the stamina model
    // (game/sim/player/stamina.ts): it needs breath, movement and no crouching, flying or ladder, and it drives speed, field of view, noise and breathing.
    // A full jerry can is carried at a walk (objectives.ts canSprint).
    const heavy=world2?!canSprint(world2.objectiveState,world2.localPlayer):false;
    const sprintAsked=!locked&&!carrying&&!heavy&&bike.allows('sprint')&&((touchMove.lengthSq()>0&&touchPushed)||held('sprint'));
    // Sideways or backwards the wish counts as walking.
    const run=stamina.update(active?dt:0,sprintAsked&&sprintsToward(directionX,directionZ)&&!crouch&&!flying&&!wasClimbing,lastSpeed);
    const waterDistance=WORLD_V2?channelOffset(player.x,player.z):Math.abs(player.x-riverX(player.z));
    const waterY=riverSurfaceAt(player.x,player.z);
    const inWater=waterY!==undefined&&player.y<waterY+.10;
    const swimming=!flying&&waterY!==undefined&&waterY-heightAt(player.x,player.z)>1.2&&player.y<waterY+.1;
    // Walking through dense living ground cover gives soft resistance; its thin stems
    // bend rather than behaving like rigid posts. Leaf litter and twigs remain stepable.
    const offTrail=exclusion(player.x,player.z);
    temp.set(directionX,0,-directionZ);if(temp.length()>1)temp.normalize();
    // Run every frame, whatever moves the body, so a landing's recovery does not wait for the next walk.
    const recovery=legs.recovery(active?dt:0);
    let stride={x:0,z:0};
    if(flying){
      temp.applyEuler(new THREE.Euler(pitch,yaw,0,'YXZ'));
      if(!locked)temp.y+=(held('rise')?1:0)-(pressed('crouch')?1:0);
      temp.multiplyScalar(active?sprintAsked?36:10:0);
      velocity.lerp(temp,1-Math.exp(-dt*(temp.lengthSq()>0?6:10)));
    }else{
      temp.applyAxisAngle(THREE.Object3D.DEFAULT_UP,yaw);
      const wade=inWater?wadeSpeedFactor(waterDepthAt(player.x,player.z)):1;
      // No slope in the air, in water or on a ladder; the bicycle has its own.
      const slope=airborne||inWater||bike.mounted||world2?.climbing?1:slopeAlong(collisions,player,temp.x,temp.z,movementGround);
      temp.multiplyScalar(active?targetSpeed({blend:run.blend,inputX:directionX,inputZ:directionZ,cover:offTrail,crouching:crouch,carrying,wade,slope,recovery})*(perfOn('stemBend')?yieldingPace(collisions,player):1):0);
      stride=legs.steer(velocity,temp.x,temp.z,dt,airborne);
    }
    const oldX=player.x,oldZ=player.z;
    // WORLD_V2 ladders: while attached the climber holds the player on the line (no gravity, strafing or collision) and normal movement is skipped.
    const climb=world2?.climb({dt:active?dt:0,forward:active?THREE.MathUtils.clamp(directionZ,-1,1):0,player,enabled:!flying});
    if(down)legs.clearJump();
    else if(climb){jumpVelocity=0;airborne=false;legs.clearJump();player.set(climb.x,climb.y,climb.z);velocity.set(0,0,0);}
    else if(flying)player.addScaledVector(velocity,dt);
    else if(bike.mounted){
      // On the bicycle: W pedals, S brakes (and, held at a standstill, backs up slowly), A and D steer (positive is left, as the heading is); the bicycle decides speed and heading.
      rideInput={throttle:Math.max(0,directionZ),brake:Math.max(0,-directionZ),steer:-directionX};
      syncRack();
      const loaded=!!bike.loadKind,ride=bike.update(active?dt:0,rideInput,bikeSurface());
      if(ride.events.includes('dismounted-water'))say(loaded?'Water · dismounted with the jerry can in hand.':'The bicycle will not ride through water.');
      else{
        // Signed: negative while backing up, which turns the wheels the other way in the view.
        rideSpeed=ride.reversing?-ride.speed:ride.speed;
        const next=moveCharacter(player,-Math.sin(ride.heading)*rideSpeed*dt,-Math.cos(ride.heading)*rideSpeed*dt,1.69,movementGround,collisions,BIKE_BODY);
        // Stop at the last dry spot so the rider can back out without losing the bike or its load.
        if(waterDepthAt(next.x,next.z,next.y)>WATER_DEPTH){
          next.x=player.x;next.z=player.z;next.y=player.y;rideSpeed=0;bike.limitSpeed(0);
        }
        const moved=Math.hypot(next.x-player.x,next.z-player.z);
        player.x=next.x;player.z=next.z;player.y=THREE.MathUtils.damp(player.y,next.y,18,dt);
        // A wall or a trunk takes the speed it stopped; the bicycle cannot go on at 5 m/s with its nose against it.
        if(dt>0&&moved<ride.speed*dt*.9)bike.limitSpeed(moved/dt);
        bike.place(player.x,player.z);
        if(simulate&&ride.noise>0)noise.emit({type:'noise',loudness:ride.noise,source:'bicycle',x:player.x,z:player.z});
        // The view turns with the bicycle, and the head may turn about 100 degrees either way from straight ahead.
        yaw+=angleDelta(ride.heading,rideHeading);rideHeading=ride.heading;
        const look=angleDelta(yaw,ride.heading);if(Math.abs(look)>LOOK_LIMIT)yaw=ride.heading+Math.sign(look)*LOOK_LIMIT;
      }
      velocity.set(0,0,0);
    }
    else{
      // On foot a hiker pushes past the thinnest trunks (collision.ts yields); the bicycle above does not.
      const next=moveCharacter(player,stride.x,stride.z,crouch?1.05:1.69,movementGround,collisions,LOCOMOTION.bodyRadius,perfOn('stemBend'));
      if(inWater||waterY!==undefined){const wade=limitWading(oldX,oldZ,next.x,next.z);next.x=wade.x;next.z=wade.z;}
      player.x=next.x;player.z=next.z;
      // A press waits .12 s for the ground, and the ground still counts for .1 s after an edge.
      if(legs.jump(active?dt:0,!airborne,active&&!locked&&!crouch&&!swimming)){jumpVelocity=LOCOMOTION.jumpSpeed;airborne=true;}
      if(airborne||player.y-next.y>.32){
        airborne=true;jumpVelocity-=LOCOMOTION.gravity*dt;let y=player.y+jumpVelocity*dt;
        if(jumpVelocity>0){
          const ceiling=lowestCeiling(collisions,player.x,player.z,player.y+1.69-.02,y+1.69);
          if(ceiling!==undefined){y=ceiling-1.69-.01;jumpVelocity=0;}
        }
        if(jumpVelocity<=0&&y<=next.y){
          legs.land(velocity,-jumpVelocity);
          if(simulate&&jumpVelocity< -2&&!grab){
            landing=Math.min(1,-jumpVelocity/6);
            audio.foley('landing',undefined,groundSound(next),-jumpVelocity);
            noise.emit({type:'noise',source:'landing',x:player.x,z:player.z,loudness:crouch?NOISE.walkStep:NOISE.sprintStep});
          }
          y=next.y;jumpVelocity=0;airborne=false;
        }player.y=y;
      }else player.y=THREE.MathUtils.damp(player.y,next.y,18,dt);
    }
    const speed=climb?0:Math.hypot(player.x-oldX,player.z-oldZ)/Math.max(dt,.001);
    lastSpeed=speed;wasClimbing=!!climb;
    let stepped=false;
    // Every footfall goes into the creature's noise stream, as loud as the gait and the ground make it. Wading
    // is left to the rebuilt world's splashes, which are already in the stream.
    if(simulate&&!bike.mounted&&!swimming&&!airborne&&!flying&&!climb&&!locked){
      if(steps.advance(dt,speed,crouch)&&!(world2&&inWater)){
        stepped=true;
        // The ground is one query (sim/world/surface.ts); indoors it is a wooden floor, and the walls do not stop the sound.
        const material=inWater?'water':world2?.indoors(player)?'wood':WORLD_V2?surfaceAt(player.x,player.z,player.y):Math.abs(player.z-roadZ(player.x))<2.7?'road':offTrail<.25?'forest':'dirt';
        stepSound=material==='path'?'dirt':material;
        const surface=material==='wood'?'wood':stepSurfaceOf(material);
        const loudness=footstepNoise({speed,sprinting:run.sprinting,crouching:crouch,surface});
        if(loudness>0)noise.emit({type:'noise',loudness,source:'footstep',x:player.x,z:player.z});
      }
    }
    if(tucked&&active)({yaw,pitch}=hides!.look(yaw,pitch,dt));
    const walkingPhase=steps.phase;
    cameraHeight=THREE.MathUtils.damp(cameraHeight,carrying?1.51:(crouch||tucked&&held('crouch'))&&!swimming?1.05:1.69,7,dt);
    const motion=flying||swimming||airborne||bike.mounted?0:THREE.MathUtils.clamp(speed/1.8,0,1);
    const motionScale=settings.reducedMotion?0:1;
    lean=THREE.MathUtils.damp(lean,THREE.MathUtils.clamp(angleDelta(yaw,lastYaw)/Math.max(dt,.005),-3,3)*.008-directionX*.012,9,dt);
    lastYaw=yaw;landing*=Math.exp(-dt*9);impact*=Math.exp(-dt*7);
    const bob=(-Math.cos(walkingPhase*2)*(.017+run.blend*.012)*motion-landing*.108)*motionScale;
    const breath=(Math.sin(now*.0013)*.004+Math.sin(now*.004)*pressure*.005)*motionScale;
    if(bikeView){
      if(!bike.mounted){rideInput={throttle:0,brake:0,steer:0};rideSpeed=0;}
      bikeView.update(active?dt:0,{mounted:bike.mounted,x:bike.position.x,z:bike.position.z,heading:bike.heading,speed:rideSpeed,steer:rideInput.steer,throttle:rideInput.throttle,brake:rideInput.brake});
      aimBike();
    }
    camera.position.set(player.x,player.y+cameraHeight+bob+breath+(climb?.bob??0),player.z);
    if(bike.mounted&&bikeView)bikeView.eye(camera.position);
    // The animation pass updates the victim's lens once both rigs have posed.
    // Eyes open slowly, after loading and after waking at the cabin.
    const awakening=loading?0:Math.min(THREE.MathUtils.smoothstep((now-loadCompleteAt)/1000,0,3.2),THREE.MathUtils.smoothstep((now-wokeAt)/1000,0,3.2));
    camera.rotation.set(THREE.MathUtils.lerp(-1.18,pitch,settings.reducedMotion?1:awakening)+motionScale*(Math.sin(walkingPhase)*.0028*motion-.032*landing),
      yaw,motionScale*(Math.cos(walkingPhase)*.006*motion+lean+(bikeView?.roll??0)),'YXZ');
    hides?.camera(camera);
    // The settings' field of view eases in as before; sprinting adds a few degrees on top, eased by the stamina model's own blend.
    // The projection matrix is rebuilt only on a frame where the value really changed.
    baseFov=Math.abs(baseFov-settings.fov)<.001?settings.fov:THREE.MathUtils.damp(baseFov,settings.fov,2,dt);
    const targetFov=baseFov+motionScale*(sprintFov(run.blend)+(grab&&capture.mine?captureFov(grab.t):0));
    if(camera.fov!==targetFov){camera.fov=targetFov;camera.updateProjectionMatrix();}
    staminaHud.update({allowed:active&&!locked&&!flying,value:run.value,exhausted:run.exhausted});
    if(!grab||watching)rescue.view.watch(rescue.state(),camera,dt,settings.reducedMotion,
      down&&creature.visible?encounters.headPosition(orbitHead):undefined);
    camera.getWorldDirection(forward);
    const startTerrain=performance.now(),terrainChanged=terrain.update(elapsed,player,darkness),startForest=performance.now(),forestChanged=forest.update(elapsed,player),endForest=performance.now();farForest?.update();farScatter?.update();farPlants?.update();
    if(probe){const m=probe.marks;m.terrain0=startTerrain;m.forest0=startForest;m.forest1=endForest;}
    // Growth gives way to every hiker of the crew, with a soft brush of leaves at a stem newly met.
    for(const brush of forest.walk(simulate?dt:0,hikersAbout(channel.me,flying||tucked?undefined:{x:player.x,y:player.y,z:player.z,crouch,bike:bike.mounted},(import.meta.env.DEV&&benchHiker)||party?.others,party?.hides.list()),camera.position,settings.reducedMotion))audio.stemBrush(brush,brush.strength);
    const storyChanged=story.update(player);
    // Both hands follow the footfalls, landing and breath that already move this camera.
    handPose.phase=walkingPhase;handPose.motion=climb?0:motion;handPose.running=run.blend;
    // At rest the chest follows the gaze gently, except when looking
    // down a sleeve. Keep the lamp aligned when turning to face a sound.
    const glance=THREE.MathUtils.clamp(angleDelta(yaw,handPose.bodyYaw),-.87,.87);
    const turn=Math.max(motion*8,3.8*THREE.MathUtils.smoothstep(pitch,-.62,-.13));
    handPose.bodyYaw=bike.mounted?bike.heading:yaw-glance*Math.exp(-dt*turn);
    handPose.height=cameraHeight;handPose.mounted=bike.mounted;
    if(!bike.mounted)syncRack();
    handPose.landing=landing;handPose.rack=!!bike.loadKind;handPose.reduced=settings.reducedMotion;handPose.slot=channel.slot;
    const free=active&&!grab&&!mapOpen&&!inventoryOpen&&!reading;
    rescue.frame(free,!bike.mounted&&!airborne&&!climb&&!swimming&&!flying&&!tucked,held('interact'));
    handPose.leftBusy=handPose.rightBusy=false;
    wearer.update(player,camera,velocity,handPose,perfOn('fieldBody')&&!loading&&!locked&&!flying&&!swimming&&!climb&&!world2?.ended,airborne,bike.mounted?bikeView:undefined);
    groundPebbles?.update(player);
    flares?.update(dt,elapsed,darkness,player,renderer.domElement.height);
    const worldChanged=world2?world2.update({dt,time:elapsed,player,darkness,active:free&&!down&&!carrying&&!rescue.focus,simulate,handsHidden:locked||carrying||!!helping,
      work:!bike.mounted&&(hides?hides.work(held('interact'),drag||touchTapId!==undefined):held('interact')||drag||touchTapId!==undefined)}):false;
    if(world2?.ended)camera.getWorldDirection(forward);
    syncMachines(simulate?dt:0);
    // The backpack panel follows what is carried (a pickup or a drop with it open), and goes away with play (a menu, being taken).
    if(inventoryOpen){if(!active||grab||down||carrying)inventory?.close();else inventory?.refresh();}
    // Only items the crew has uncovered or dropped get a pencil ring.
    if(islandMap&&world2){
      fieldNotes.look(free?world2.interaction.focused?.id:undefined,dt);
      if(mapOpen&&(!active||grab))islandMap.close();
      if(now-mapAt>200){
        mapAt=now;const here=placeAt(player.x,player.z),state=world2.objectiveState;
        const parts=fieldNotes.remembered(state.items,state.searched);
        const boarding=pickupAlert(state,Math.hypot(player.x-LANDING_PAD.x,player.z-LANDING_PAD.z),world2.touchdown);
        hudRoute=boarding?'helicopter':route;
        guide=boarding??planStatus(state,route);
        const relevant=Object.entries(state.items).filter(([,i])=>(!route||routeOf(i.kind)===route)&&i.status==='world');
        const dropped=relevant.flatMap(([,i])=>i.at?.y!==undefined?[i.at]:[]);
        const note=route&&routeClue(state,route);
        const crewMarks=party?[...party.others].map(([id,p])=>{
          const d=rescue.state().down.find(h=>h.id===id);
          if(!d)return p;
          const {x,z}=rescue.location(d);return {x,z,down:true};
        }):[];
        islandMap.update({x:player.x,z:player.z,yaw,items:parts,crew:crewMarks,mark:party?.mark,dropped,
          day:`Day ${gameRun.day} of ${RUN.days}`,clock:clockText(hours),
          checks:route?routeProgress(state,channel.me,route,parts):[],searched:state.searched,slip:note,seen:world2.jobs.marks()});
        if(active&&!locked&&!reading&&!mapOpen&&bannerTracker.update(here?.id,now/1000)&&here){placeBanner?.show(here.title);pace?.mark(here.title);}
      }
      objectiveHud?.update({now,allowed:active&&!locked&&!reading&&!mapOpen&&!inventoryOpen&&!helping&&!carrying&&!rescue.focus,text:guide,
        day:`Day ${gameRun.day}/${RUN.days}   ·   ${clockText(hours)}${hudRoute?'   ·   '+EXIT_NAME[hudRoute]:''}${coarse?'':'   ·   ['+keyLabel(settings.bindings.map)+'] Map'}`});
      compass?.update({now,allowed:active&&!grab&&!locked&&!reading&&!mapOpen&&!inventoryOpen,x:player.x,z:player.z,yaw,pin:islandMap?.pin});
    }
    placeStrapped();if(probe)probe.marks.world1=performance.now();
    const creatureWasVisible=creature.visible;
    if(forest.collisionVersion!==forestCollisionVersion){forestCollisionVersion=forest.collisionVersion;collisions.replace('forest',forest.solidColliders);}
    if(terrain.collisionVersion!==terrainCollisionVersion){terrainCollisionVersion=terrain.collisionVersion;collisions.replace('terrain',terrain.solidColliders);}
    const profile=import.meta.env.DEV&&now<profileUntil;
    const startEncounter=profile?performance.now():0;
    if(import.meta.env.DEV&&spiderLab&&!loading)spiderLab.update(rawDelta);
    if(grab?.kind==='caught'&&!grab.respawned)capture.beforePose(grab.t);
    rescue.view.prepare(rescue.state());
    if(party){crew.tucked(new Set(party.hides.list().map(h=>h.hiker)));crew.update(party.others,channel.ids,dt,camera.position,world2?.objectiveState);}
    rescue.view.draw(rescue.state(),dt);
    const replica=party?.snapshot?.body;
    if(simulate&&(!benchActive||benchCreature)){
      if(channel.guest){if(replica)encounters.follow(replica,dt,elapsed,darkness,player);}
      else hunt(dt,darkness,crouch,run.sprinting,inWater,!!climb);
      if(creatureWasVisible||creature.visible)collisions.replace('creature',encounters.solidColliders());
      // Resolve limbs that entered the player during this tick against the new
      // pose, before drawing. The movement sweep above uses the previous pose.
      if(active&&!flying&&!climb&&!locked&&creature.visible&&player.distanceToSquared(creature.position)<36){
        const separated=moveCharacter(player,0,0,crouch?1.05:1.69,heightAt,collisions,LOCOMOTION.bodyRadius,perfOn('stemBend'));
        camera.position.x+=separated.x-player.x;camera.position.z+=separated.z-player.z;
        player.x=separated.x;player.z=separated.z;
      }
    }
    const encounterCost=profile?performance.now()-startEncounter:0;
    if(probe)probe.marks.encounter1=performance.now();
    if(grab?.kind==='caught'&&!grab.respawned){
      impact=Math.max(impact,capture.update(settings.reducedMotion));
      camera.getWorldDirection(forward);
    }
    flashlight.update(elapsed,speed,locked||!!world2?.ended,carrying||!!helping||bike.mounted);
    const assisting=helping?.help&&!locked&&!world2?.ended?(elapsed-helping.help.start)/RESCUE.seconds:undefined;
    if(helping)patient.copy(helping.pose);
    firstAid.update(assisting,patient,channel.slot,settings.reducedMotion);
    wearer.arms(handPose.leftBusy||assisting!==undefined,handPose.rightBusy,carrying);
    if(world2?.ended||capture.mine)wearer.root.visible=false;
    scene.userData.fieldLens=WORLD_V2&&!settings.reducedMotion&&perfOn('fieldLens');
    // The glare in the walker's glasses (post/sun-flare.ts) shows only where the walker's own eyes are the camera, in play: not in
    // a menu or on the map or the pack, not while taken, down or watching another, not on the way off the island.
    scene.userData.lensFlare=settings.lensFlare&&entered&&!loading&&!admin.open&&!mapOpen&&!inventoryOpen&&!reading&&!grab&&!down&&!world2?.ended&&!party?.waiting;
    scene.userData.calmFlare=settings.reducedMotion;
    scene.userData.shock=Math.min(1,impact+landing*.12);
    const hostile=replica??encounters.probe(),tell=replica??encounters.feedback(),dx=hostile.x-player.x,dz=hostile.z-player.z,d=Math.hypot(dx,dz)||.01;
    const nearby=hostile.visible&&hostile.behaviour!=='asleep'&&!sheltered()&&(!locked||tucked);
    pressure=THREE.MathUtils.damp(pressure,nearby?1-THREE.MathUtils.smoothstep(d,3,23):0,8,dt);
    pace?.tick(dt,player,route,!active||grab||flying?'away':reading||mapOpen||inventoryOpen?'reading':
      pressure>.16?'danger':world2?.interaction.progress?'working':bike.mounted?'riding':'walking');
    const listen=hostile.behaviour==='search'||hostile.behaviour==='pry'||hostile.behaviour==='drift'||hostile.behaviour==='wait';
    // A friend's torch on the other side of the island cannot tell us where the Listener is.
    const lightInView=hostile.visible&&d<30&&dx*forward.x+dz*forward.z>0;
    field.update({active:active&&!locked&&!reading&&!inventoryOpen&&!mapOpen,dt,now,threat:pressure,
      assisting:!!helping||carrying||!!rescue.focus||!!grab,
      phase:lightInView?hostile.stun:'none',pin:lightInView&&flashlight.active?tell.pin:0,left:tell.left,listening:listen,heldLight:flashlight.owned,bike:bike.mounted,bikeSpeed:bike.speed,online:channel.online,pebbles:pebbleCount(),flares:flareCount(),cooldown:pebble.flying?1:pebble.cooling,impact,hint:settings.objectiveHints});
    if(grab?.kind==='caught'&&!grab.respawned)capture.light(darkness);
    // The sun's shadow in two maps blended by the sun's progress between them (shadows.ts), or one map redrawn on a cadence (the dev switch off).
    const blend=perfOn('sunBlend');
    const shadowMoved=blend?false:sunShadow.update(player,skyState.sunDirection);
    farShadow?.update(skyState.sunDirection);
    const castersChanged=shadowDirty||terrainChanged||forestChanged||storyChanged||worldChanged||creatureWasVisible!==creature.visible;
    const animatedCaster=simulate&&(creature.visible||world2?.debug.helicopter?.phase==='land'||!!world2?.ended);
    sunDirty||=castersChanged||shadowMoved||animatedCaster;
    // At normal cycle speed a 30 Hz depth refresh moves the shadows less than
    // a texel for most of the day. Keep fast admin scrubbing and low sun smooth.
    // Redrawing the sun's shadow map sends about a million triangles through again. It was redrawn about 20 times a
    // second all day just to follow the sun, and on every single frame at low sun and whenever the creature was in
    // view, which is where dusk went from a 10 ms frame to 17. The sun turns a quarter of a degree a second: followed 8
    // times a second (15 at low sun, where shadows are long) the tip of the longest shadow steps by a few centimetres,
    // under the softness of its own edge. A moving caster (the creature) gets 30 a second. Anything that changes what
    // casts (a door, a streamed-in tree, a dropped item) still redraws at once.
    const sunGap=!perfOn('sunCadence')?0:animatedCaster?1000/30:skyState.sunElevation<.18?1000/15:1000/8;
    const drawSun=blend?sunShadow.frame({position:player,direction:skyState.sunDirection,casters:castersChanged,animated:animatedCaster,active:darkness<.975||skyState.moonLight>0,now,minGap:picture.shadowRate?1000/picture.shadowRate:0,spread:perfOn('sunSpread')?3:1})
      :(darkness<.975||skyState.moonLight>0)&&sunDirty&&(castersChanged||!shadowDrawn(sun.shadow)||cycleSpeed>1||(now-lastSunDraw>=sunGap&&(picture.shadowRate===0||now-lastSunDraw>=1000/picture.shadowRate)));
    if(!blend)sun.shadow.needsUpdate=drawSun;
    if(drawSun){lastSunDraw=now;sunDirty=false;}
    flashlight.updateShadow(castersChanged||animatedCaster||forest.bending);
    renderer.shadowMap.needsUpdate=drawSun||flashlight.light.shadow.needsUpdate;
    shadowDirty=false;
    if(probe)probe.marks.shadow1=performance.now();
    audio.update(dt,{position:camera.position,direction:forward,pressure,elapsed,step:stepped,speed:active&&!bike.mounted&&!airborne&&!flying&&!climb&&!swimming?speed:0,
      escapeSeconds:world2?.escapeSeconds,escapeRide:world2?.escapeRide,exit:world2?.objectiveState.repairs.exit,gate:world2?.stations.targets.gallery,
      sprinting:active&&run.sprinting,stamina:run.value,winded:run.exhausted,
      crouching:crouch,indoors:!!world2?.indoors(player),blackout:grab&&!watching?screenOf(grab).black:0,workId:world2?.interaction.focused?.id,workProgress:world2?.interaction.progress,
      darkness,surface:inWater?'water':stepSound,riverDistance:waterDistance});
    if(bikeView){const rolling=bike.mounted&&active&&!grab;if(rolling||wasRolling)bikeAudio.roll(rolling?Math.abs(rideSpeed):0,bikeSurface(),rideInput.throttle>0||rideSpeed<0?1:0);wasRolling=rolling;}
    if(probe)probe.marks.audio1=performance.now();
    renderer.info.reset();
    if(texturesDirty){filterTextures();texturesDirty=false;}
    // While the veil is up the queue is emptied without pauses, so nothing near the start is half built when it lifts.
    frameTexels=0;
    if(loading&&budgetUploads&&!sceneQueued&&perfOn('streamWarmup')&&forest.ready&&pendingAssets===0&&frame>8){
      sceneQueued=true;uploadSceneTextures(true);
    }
    const warming=loading&&perfOn('streamWarmup')?gpuWarmup.drain(24):0;
    // Said before the draw below: the whole-scene warm-up draws each block this frame for seconds on a first load, and the page only paints
    // once they return, so the words for a draw have to be on screen from the frames before it (the 900 ms the files must stay quiet).
    if(loading)loadingHud.update(loadingProgress.update({assetsPending:pendingAssets>0,queuePending:gpuWarmup.pending,queueLast:gpuWarmup.last,warmupDraws,warmupTotal:warmupTotal(),groundPending:terrain.streamingStats.pendingNear,quiet:forest.ready&&pendingAssets===0&&warming===0&&frame>8&&now-lastAsset>300&&terrain.streamingStats.pendingNear===0}),now);
    // The ground round the spawn comes from the terrain worker (terrain.ts): the veil also waits for the last of it.
    const groundPending=loading?terrain.streamingStats.pendingNear:0;
    const fastLoad=perfOn('coveredFrames');
    const startRender=performance.now(),loadingQuiet=loading&&forest.ready&&pendingAssets===0&&now-lastAsset>(fastLoad?240:900)&&frame>8&&warming===0&&groundPending===0&&(!world2||world2.debug.pois.ready());
    // Behind the veil with a parallel compiler (see linkPrograms): every half second whatever has streamed in is linked, in the light
    // state of the next whole-scene warm-up draw once the files are in, and nothing is drawn while any program is still compiling. A
    // draw then would wait for the compiler on this thread, one program at a time, and freeze the page and the browser with it.
    let programsBusy=false;
    if(loading){gate('files in',pendingAssets===0&&forest.ready);gate('ground ready',groundPending===0);gate('buildings in',!world2||world2.debug.pois.ready());gate('textures up',warming===0&&frame>8);gate('quiet',loadingQuiet);}
    if(loading&&parallelCompile&&perfOn('asyncPrograms')){
      // Once the files are in, every light state still to be drawn is linked at once, so they compile side by side instead of a
      // state at a time (four passes took 90 s one after another); never left to the draw itself.
      const next=loadingQuiet&&warmupDraws<warmupTotal()?warmupDraws:-1;
      if(next!==linkedFor||now-programScan>500){
        programScan=now;linkedFor=next;
        if(next>=0)for(let state=next;state<warmupTotal();state++)linkPrograms(scene,state);
        else linkPrograms(scene,!steadyTorch&&flashlight.light.visible?1:0);
      }
      programsBusy=!allProgramsReady();gate('programs compiled',loadingQuiet&&!programsBusy);
    }
    if(probe){probe.marks.render0=startRender;probe.beginRender();}
    perfOverlay.setVisible(settings.perfOverlay);
    const drawn=!(programsBusy||(loading&&!loadingQuiet&&fastLoad));
    // The GPU's time: every frame for the overlay and behind the veil (after the warm-up draws), one in four for the automatic quality.
    const timing=loading&&warmupDraws>=warmupTotal()&&autoAdjusting()&&gpuTimer.available;
    if(drawn&&!(loading&&warmupDraws<warmupTotal())&&!probe?.recording&&(perfOverlay.visible||timing||autoAdjusting()&&frame%4===0))gpuTimer.begin();
    if(!drawn){/* Avoid a full invisible scene and post pass behind the veil. */auto.idle(frameDuration,performance.now()-startCPU);}
    else if(loadingQuiet&&warmupDraws<warmupTotal())warmupRender(darkness);
    else{
      if(timing&&outside)renderOutside(darkness);else atmosphere.render(elapsed,darkness);
      if(loadingQuiet&&(!warmupFence||gl.clientWaitSync(warmupFence,0,0)!==gl.TIMEOUT_EXPIRED)){
        if(warmupFence){gl.deleteSync(warmupFence);warmupFence=null;}
        // A few frames are timed behind the veil, so the first seconds already run at a level the machine holds (auto-quality.ts).
        const level=auto.level,more=autoAdjusting()&&auto.calibrate(now,settings.frameCap);
        if(auto.level!==level)applyPicture();
        if(!more){loading=false;loadCompleteAt=now;loadingHud.update(loadingProgress.finish(),now);loadingHud.finish();startupMark('first playable frame');arrival?.ready();decodeAhead.clear();}
      }
    }
    gpuTimer.end();
    gpuTimer.poll(ms=>{auto.sample(ms);perfOverlay.pushGpu(ms);});
    if(probe)probe.marks.render1=performance.now();
    if(!loading&&veil.isConnected){veil.style.opacity=String(1-THREE.MathUtils.smoothstep((now-loadCompleteAt)/1000,0,2.8));if(now-loadCompleteAt>3300){veil.remove();loadingHud.dispose();}}
    if(profile)profileRows.push({frame:frameDuration,update:startRender-startCPU,forest:endForest-startForest,terrain:startForest-startTerrain,encounter:encounterCost,submit:performance.now()-startRender,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,sunShadow:drawSun,creature:creature.visible});
    if(!loading&&perfOn('streamWarmup'))gpuWarmup.update();
    // What streamed in past the queue (a first draw, a late texture array) is found every few seconds.
    if(!loading&&perfOn('streamWarmup')){if(frame%240===120)sceneWalk??=walkScene(()=>walkSlice.over());stepWalk();}
    if(probe)probe.endFrame(frameDuration,drawSun);
    perfOverlay.frame(now,frameDuration,performance.now()-startCPU);
    // The automatic quality judges played frames only: not the menu, loading, another window, or frames a measurement drives.
    if(autoAdjusting()&&isActive()&&!stepping&&(auto.live||!benchActive&&!probe?.recording&&diagnosticRatio===undefined&&document.hasFocus())){
      const level=auto.level;auto.frame(now,frameDuration,performance.now()-startCPU,settings.frameCap);
      if(auto.level!==level)wanted=effective();
    }
    stepPicture(now);
    frame++;admin.update(now);
    if(frame%120===0){
      diagnostic.elapsed=elapsed;diagnostic.darkness=darkness;diagnostic.fps=Math.round(1000/frameAverage);diagnostic.active=active;
      diagnostic.drawCalls=renderer.info.render.calls;diagnostic.triangles=renderer.info.render.triangles;
    }
  }
  startupMark('controls, warm-up and the rest');
  raf=requestAnimationFrame(animate);
  return ()=>{
    if(import.meta.env.DEV){delete testPage.advanceTime;delete testPage.render_game_to_text;}
    waiting.remove();party?.dispose();capture.dispose();rescue.dispose();wearer.dispose();firstAid.dispose();crew.dispose();arrival?.dispose();
    offFeedback?.();field.dispose();hides?.dispose();groundPebbles?.dispose();flares?.dispose();stone.removeFromParent();stone.geometry.dispose();stone.material.dispose();
    disposed=true;veil.remove();loadingHud.dispose();if(warmupFence)gl.deleteSync(warmupFence);manager.onStart=oldStart;manager.onLoad=oldLoad;manager.onProgress=oldProgress;cancelAnimationFrame(raf);if(document.pointerLockElement===renderer.domElement)document.exitPointerLock();
    window.removeEventListener('mouseup',mouseUp);window.removeEventListener('mousemove',mouseMove);window.removeEventListener('keydown',keyDown);window.removeEventListener('keyup',keyUp);window.removeEventListener('blur',blur);window.removeEventListener('focus',focus);window.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('resize',resize);densityQuery?.removeEventListener('change',densityChanged);window.removeEventListener('orientationchange',clearInput);
    document.removeEventListener('pointerlockchange',lockChange);document.removeEventListener('pointerlockerror',lockError);document.removeEventListener('visibilitychange',visibilityChange);document.removeEventListener('fullscreenchange',guardTab);tabGuard.release();
    renderer.domElement.removeEventListener('mousedown',mouseDown);renderer.domElement.removeEventListener('touchstart',touchStart);renderer.domElement.removeEventListener('touchmove',touchUpdate);renderer.domElement.removeEventListener('touchend',touchEnd);renderer.domElement.removeEventListener('touchcancel',touchEnd);
    unsubscribeNoise();blackout.remove();notice.remove();banner.remove();objectiveHud?.dispose();inventory?.dispose();islandMap?.dispose();compass?.dispose();placeBanner?.dispose();staminaHud.dispose();world2?.dispose();bikeView?.dispose();bikeAudio.dispose();admin.dispose();slicer.dispose();skyField?.dispose();offContextLoss();compressor?.dispose();gpuTimer.dispose();perfOverlay.dispose();flashlight.dispose();sunShadow.dispose();sky.dispose();audio.dispose();encounters.dispose();forest.dispose();farForest?.dispose();farScatter?.dispose();farPlants?.dispose();farShadow?.dispose();story.dispose();terrain.dispose();atmosphere.dispose();
    scene.traverse(object=>{if(object instanceof THREE.Mesh){object.geometry.dispose();const mats=Array.isArray(object.material)?object.material:[object.material];for(const mat of mats){for(const v of Object.values(mat))if(v instanceof THREE.Texture)v.dispose();mat.dispose();}}});
    gpuWarmup.clear();decodeAhead.clear();renderer.dispose();renderer.domElement.remove();
  };
}
