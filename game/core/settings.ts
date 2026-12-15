import {RESOLUTIONS,DEFAULT_RESOLUTION} from './quality';
export const defaultBindings={forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD',sprint:'ShiftLeft',crouch:'ControlLeft',interact:'KeyE',fullscreen:'KeyF',rise:'Space',drop:'KeyQ',breath:'KeyC',bell:'KeyZ',map:'Tab',pack:'KeyI',hints:'KeyO',lure:'KeyR',ping:'KeyT'};
export type Action=keyof typeof defaultBindings;
export type Settings={/** 2 since the resolution gained Auto, 3 since holding the breath moved from B to C and the map from M to Tab (both in readSettings). */settingsVersion:number;quality:'low'|'medium'|'high'|'custom';/** Rows to render (720, 1080, 1440), 0 for the screen's own pixels, or -1 for Auto (game/core/quality.ts). */resolution:number;shadows:number;shadowRate:number;waterDetail:number;fog:number;/** Screen-space ambient occlusion: 0 off, 1 medium, 2 high (game/render/post/ambient-occlusion.ts). */ambientOcclusion:number;reflections:number;aa:number;anisotropy:number;/** Most frames a second to draw; 0 draws one for every refresh of the screen. */frameCap:number;fov:number;sensitivity:number;masterVolume:number;ambienceVolume:number;creatureVolume:number;objectiveHints:boolean;reducedMotion:boolean;/** The frame-time corner (game/ui/perf-overlay.ts). */perfOverlay:boolean;bindings:Record<Action,string>};
/** The three sound sliders, in percent. 100 is the game's own mix; the slider sets how far below it you want it. */
export const volumeKeys=['masterVolume','ambienceVolume','creatureVolume'] as const;
export type VolumeKey=typeof volumeKeys[number];
/** Slider percent to gain. Squared, so the steps feel even to the ear: 50% is a quarter of the power, and 100% leaves the mix untouched. */
export const volumeGain=(percent:number)=>{const v=Math.max(0,Math.min(100,percent))/100;return v*v;};
export const defaults=():Settings=>({settingsVersion:3,quality:'high',resolution:DEFAULT_RESOLUTION,shadows:4096,shadowRate:0,waterDetail:2,fog:1,ambientOcclusion:2,reflections:768,aa:4,anisotropy:16,frameCap:0,fov:69,sensitivity:1,masterVolume:100,ambienceVolume:100,creatureVolume:100,objectiveHints:true,reducedMotion:typeof matchMedia!=='undefined'&&matchMedia('(prefers-reduced-motion: reduce)').matches,perfOverlay:false,bindings:{...defaultBindings}});
export function validKey(code:string){return /^(Key[A-Z]|Digit[0-9]|Tab|ShiftLeft|ShiftRight|ControlLeft|ControlRight|Space|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(code);}
export function bindKey(settings:Settings,action:Action,code:string){
 if(!validKey(code))return false;
 const other=(Object.keys(settings.bindings) as Action[]).find(a=>a!==action&&settings.bindings[a]===code);
 if(other)settings.bindings[other]=settings.bindings[action];settings.bindings[action]=code;return true;
}
export function readSettings(value:string|null){const result=defaults();try{const data=JSON.parse(value??'null');if(!data)return result;
 if(['low','medium','high','custom'].includes(data.quality))result.quality=data.quality;
 // "Automatic" was the High settings plus a scaler that lowered the resolution by itself; the scaler is gone, the settings stay.
 if(data.quality==='auto')result.quality='high';
 // Before Auto existed every save held 1080 whether or not the player chose it (it was the default), so a save without the
 // version keeps Auto unless it holds another choice. Saves from now on carry the version, and a picked 1080p stays.
 if((RESOLUTIONS as readonly number[]).includes(data.resolution)&&(data.settingsVersion>=2||data.resolution!==1080))result.resolution=data.resolution;
 if(Number.isFinite(data.sensitivity))result.sensitivity=Math.max(.25,Math.min(2.5,data.sensitivity));
 for(const [key,values] of Object.entries({shadows:[1024,2048,4096],shadowRate:[0,30],waterDetail:[0,1,2],fog:[.5,.75,1],ambientOcclusion:[0,1,2],reflections:[256,512,768],aa:[0,1,2,4],anisotropy:[1,2,4,8,16]}))if(values.includes(data[key]))(result as unknown as Record<string,unknown>)[key]=data[key];
 if([0,60,120].includes(data.frameCap))result.frameCap=data.frameCap;
 if(Number.isFinite(data.fov))result.fov=Math.max(55,Math.min(95,data.fov));
 for(const key of volumeKeys)if(Number.isFinite(data[key]))result[key]=Math.round(Math.max(0,Math.min(100,data[key])));
 /** The objective corner: on unless the player turned it off. Anything but a real boolean keeps the default. */
 if(typeof data.objectiveHints==='boolean')result.objectiveHints=data.objectiveHints;
 if(typeof data.reducedMotion==='boolean')result.reducedMotion=data.reducedMotion;
 if(typeof data.perfOverlay==='boolean')result.perfOverlay=data.perfOverlay;
 if(data.bindings){
 const actions=Object.keys(defaultBindings) as Action[],codes=new Set<string>();
 // Old saves have no drop action. Preserve all valid existing assignments, then
 // choose an unused key for newly introduced actions instead of resetting them.
 const provided=actions.filter(a=>Object.hasOwn(data.bindings,a));
 if(provided.length&&provided.every(a=>{const c=data.bindings[a];if(!validKey(c)||codes.has(c))return false;codes.add(c);return true;})){
  for(const a of provided)result.bindings[a]=data.bindings[a];
  for(const a of actions.filter(a=>!provided.includes(a))){const code=[defaultBindings[a],'KeyQ','KeyG','KeyR',...Array.from({length:26},(_,i)=>'Key'+String.fromCharCode(65+i))].find(c=>!codes.has(c))!;result.bindings[a]=code;codes.add(code);}
 }
 // Holding the breath used to default to B and the map to M, both out of reach of a hand on the movement keys. A save from before
 // they moved, still on the old defaults, follows them to C and Tab, unless the new key has since been given to another action.
 // A later choice of B or M is kept: the save is written back at the new version.
 if(!(data.settingsVersion>=3)){
  const free=(code:string)=>!Object.values(result.bindings).includes(code);
  if(result.bindings.breath==='KeyB'&&free('KeyC'))result.bindings.breath='KeyC';
  if(result.bindings.map==='KeyM'&&free('Tab'))result.bindings.map='Tab';
 }
 }
 }catch{}return result;}
export const keyLabel=(code:string)=>code.replace('Key','').replace('Digit','').replace('Left',' left').replace('Right',' right').replace(/^Arrow(?=[A-Z])/, 'Arrow ');
