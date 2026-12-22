import {RESOLUTIONS,DEFAULT_RESOLUTION} from './quality';
import {LEVELS,PICTURE_KEYS,PICTURE_CHOICES,QUALITY_LEVELS,type Picture,type Quality} from './quality-levels';
export const defaultBindings={forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD',sprint:'ShiftLeft',crouch:'KeyC',interact:'KeyE',fullscreen:'KeyF',rise:'Space',drop:'KeyQ',bell:'KeyZ',map:'Tab',pack:'KeyI',hints:'KeyO',lure:'KeyR',flare:'KeyG',ping:'KeyT'};
export type Action=keyof typeof defaultBindings;
export type Settings={/** 2 since the resolution gained Auto, 3 since the map moved from M to Tab, 4 since crouch moved from Control to C, 5 since Automatic quality. */settingsVersion:number;/** Which picture is drawn (quality-levels.ts): a named level, `auto` (auto-quality.ts picks one) or `custom`, the values below. */quality:Quality;/** Rows to render (720, 1080, 1440), 0 for the screen's own pixels, or -1 for Auto (game/core/quality.ts). */resolution:number;/** The player's own picture: drawn only while `quality` is custom. */shadows:number;shadowRate:number;waterDetail:number;fog:number;/** Screen-space ambient occlusion: 0 off, 1 medium, 2 high (game/render/post/ambient-occlusion.ts). */ambientOcclusion:number;reflections:number;aa:number;anisotropy:number;groundDetail:number;forestDetail:number;/** Most frames a second to draw; 0 draws one for every refresh of the screen. */frameCap:number;fov:number;sensitivity:number;/** The pointer lock without the system's pointer acceleration (game/core/input-guard.ts). */rawMouse:boolean;invertY:boolean;/** A press of the crouch key latches it, rather than holding it down. */crouchToggle:boolean;masterVolume:number;ambienceVolume:number;creatureVolume:number;objectiveHints:boolean;/** The compass strip at the top of the view (game/ui/compass-strip.ts). */compass:boolean;/** The glare in the walker's glasses towards the sun and the moon (game/render/post/sun-flare.ts). */lensFlare:boolean;reducedMotion:boolean;/** The frame-time corner (game/ui/perf-overlay.ts). */perfOverlay:boolean;bindings:Record<Action,string>};
/** The three sound sliders, in percent. 100 is the game's own mix; the slider sets how far below it you want it. */
export const volumeKeys=['masterVolume','ambienceVolume','creatureVolume'] as const;
export type VolumeKey=typeof volumeKeys[number];
/** Slider percent to gain. Squared, so the steps feel even to the ear: 50% is a quarter of the power, and 100% leaves the mix untouched. */
export const volumeGain=(percent:number)=>{const v=Math.max(0,Math.min(100,percent))/100;return v*v;};
export const defaults=():Settings=>({settingsVersion:5,quality:'auto',resolution:DEFAULT_RESOLUTION,...LEVELS.high,frameCap:0,fov:69,sensitivity:1,rawMouse:true,invertY:false,crouchToggle:false,masterVolume:100,ambienceVolume:100,creatureVolume:100,objectiveHints:true,compass:true,lensFlare:true,reducedMotion:typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,perfOverlay:false,bindings:{...defaultBindings}});
export function validKey(code:string){return /^(Key[A-Z]|Digit[0-9]|Tab|ShiftLeft|ShiftRight|ControlLeft|ControlRight|Space|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(code);}
export function bindKey(settings:Settings,action:Action,code:string){
 if(!validKey(code))return false;
 const other=(Object.keys(settings.bindings) as Action[]).find(a=>a!==action&&settings.bindings[a]===code);
 if(other)settings.bindings[other]=settings.bindings[action];settings.bindings[action]=code;return true;
}
/**
 * Every key that works an action: its binding, the right-hand twin of a left Shift or Control, and for crouch either
 * Control as well while nothing else is bound to it.
 */
export function actionKeys(bindings:Record<Action,string>,action:Action):string[]{
 const own=bindings[action],codes=[own];
 if(own==='ShiftLeft')codes.push('ShiftRight');if(own==='ControlLeft')codes.push('ControlRight');
 if(action==='crouch'){
  const taken=(code:string)=>(Object.keys(bindings) as Action[]).some(a=>a!=='crouch'&&bindings[a]===code);
  // A binding on the left Control answers to the right one too, so then neither is free to crouch.
  if(!taken('ControlLeft'))for(const code of ['ControlLeft','ControlRight'])if(!codes.includes(code)&&!taken(code))codes.push(code);
 }
 return codes;
}
/** The level a hand-set picture from an older save is nearest to (High when it says nothing): the settings added since come from it. */
function nearestLevel(data:Record<string,unknown>){
 let best:keyof typeof LEVELS='high',least=Infinity;
 for(const level of ['high','medium','low'] as const){
  let away=0;
  for(const key of PICTURE_KEYS){const choices=PICTURE_CHOICES[key],at=choices.indexOf(data[key] as number);if(at>=0&&choices.length>1)away+=Math.abs(at-choices.indexOf(LEVELS[level][key]))/(choices.length-1);}
  if(away<least){best=level;least=away;}
 }
 return best;
}
export function readSettings(value:string|null){const result=defaults();try{const data=JSON.parse(value??'null');if(!data)return result;
 if(['auto',...QUALITY_LEVELS,'custom'].includes(data.quality))result.quality=data.quality;
 // Before version 5 High was the default whether or not the player chose it, so it says nothing: Automatic.
 if(!(data.settingsVersion>=5)){
  if(data.quality==='high')result.quality='auto';
  const near=LEVELS[nearestLevel(data)];result.groundDetail=near.groundDetail;result.forestDetail=near.forestDetail;
 }
 // Before Auto existed every save held 1080 whether or not the player chose it (it was the default), so a save without the
 // version keeps Auto unless it holds another choice. Saves from now on carry the version, and a picked 1080p stays.
 if((RESOLUTIONS as readonly number[]).includes(data.resolution)&&(data.settingsVersion>=2||data.resolution!==1080))result.resolution=data.resolution;
 if(Number.isFinite(data.sensitivity))result.sensitivity=Math.max(.25,Math.min(2.5,data.sensitivity));
 for(const key of PICTURE_KEYS)if(PICTURE_CHOICES[key].includes(data[key]))(result as Picture)[key]=data[key];
 if([0,60,120].includes(data.frameCap))result.frameCap=data.frameCap;
 if(Number.isFinite(data.fov))result.fov=Math.max(55,Math.min(95,data.fov));
 for(const key of volumeKeys)if(Number.isFinite(data[key]))result[key]=Math.round(Math.max(0,Math.min(100,data[key])));
 /** The objective corner: on unless the player turned it off. Anything but a real boolean keeps the default. */
 if(typeof data.objectiveHints==='boolean')result.objectiveHints=data.objectiveHints;
 if(typeof data.compass==='boolean')result.compass=data.compass;
 if(typeof data.lensFlare==='boolean')result.lensFlare=data.lensFlare;
 if(typeof data.rawMouse==='boolean')result.rawMouse=data.rawMouse;
 if(typeof data.invertY==='boolean')result.invertY=data.invertY;
 if(typeof data.crouchToggle==='boolean')result.crouchToggle=data.crouchToggle;
 if(typeof data.reducedMotion==='boolean')result.reducedMotion=data.reducedMotion;
 if(typeof data.perfOverlay==='boolean')result.perfOverlay=data.perfOverlay;
 if(data.bindings){
 const actions=Object.keys(defaultBindings) as Action[],codes=new Set<string>();
 // Old saves have no drop action. Preserve all valid existing assignments, then
 // choose an unused key for newly introduced actions instead of resetting them.
 const provided=actions.filter(a=>Object.hasOwn(data.bindings,a));
 if(provided.length&&provided.every(a=>{const c=data.bindings[a];if(!validKey(c)||codes.has(c))return false;codes.add(c);return true;})){
  for(const a of provided)result.bindings[a]=data.bindings[a];
  // Crouch was on Control until version 4, and Control with W is Ctrl+W, which closes the tab. It moves to C if C is free.
  if(!(data.settingsVersion>=4)&&data.bindings.crouch==='ControlLeft'&&!codes.has('KeyC')){result.bindings.crouch='KeyC';codes.delete('ControlLeft');codes.add('KeyC');}
  for(const a of actions.filter(a=>!provided.includes(a))){const code=[defaultBindings[a],'KeyQ','KeyG','KeyR',...Array.from({length:26},(_,i)=>'Key'+String.fromCharCode(65+i))].find(c=>!codes.has(c))!;result.bindings[a]=code;codes.add(code);}
 }
 // Preserve custom keys when migrating the old map binding.
 if(!(data.settingsVersion>=3)){
  const free=(code:string)=>!Object.values(result.bindings).includes(code);
  if(result.bindings.map==='KeyM'&&free('Tab'))result.bindings.map='Tab';
 }
 }
 }catch{}return result;}
export const keyLabel=(code:string)=>code.replace('Key','').replace('Digit','').replace('Left',' left').replace('Right',' right').replace(/^Arrow(?=[A-Z])/, 'Arrow ');
