import { LIGHT_TUNING, lightTuningVersion } from '../../core/light-tuning';
import * as THREE from 'three';
import { createAtlasStream, type AtlasApp, type AtlasBinding, type AtlasStream } from './prop-textures';
import { patchRock, type RockMaterial } from './prop-rock';

/**
 * The shared material library for buildings (tools/assets/world-v2/library.py and tiled.py). A tiled prop's GLB carries
 * plain materials that name a library entry in their extras (`lib`), metric tiling UVs on TEXCOORD_0 and its own small
 * macro map on TEXCOORD_1 in the occlusion slot: R ambient occlusion, G moss, B grime, A tone variation; a prop with lamps
 * also carries their baked light in the emissive slot (TEXCOORD_1). Here every such material gets the entry's colour, normal
 * and ORM maps (one GPU copy for all props) and a patch that reads the macro and lamp maps. Two materials' extras change the
 * reading: `tri` (sculpted rock, laid from three axes: prop-rock.ts) and `stain` (the tunnel's concrete, whose A is rust).
 *
 * Why: one unique atlas per building gave the cabin 123 texels per metre (work/gfx/research/texture-audit.md); the
 * library scans tile at 900 to 2000.
 */
const ROOT = '/world/materials/';
// Only the helipad uses this tile. The ten cabin sets are needed at full
// resolution from the first frame and stay on the normal library path.
const slabMips = {
  color: new URL('../../../assets/world-v2/previews/slab_color.webp', import.meta.url).href,
  normal: new URL('../../../assets/world-v2/previews/slab_normal.webp', import.meta.url).href,
  orm: new URL('../../../assets/world-v2/previews/slab_orm.webp', import.meta.url).href,
};
type Entry = { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture; ready: Promise<void> };
const entries = new Map<string, Entry>();
const loader = new THREE.TextureLoader();

/** A lazily loaded library entry. Textures follow glTF's conventions (no flip), since they go on glTF UVs. */
function entry(id: string, distantSlab: boolean): Entry {
  const key = distantSlab ? 'slab-256' : id;
  let e = entries.get(key);
  if (e) return e;
  const load = (name: keyof typeof slabMips, srgb: boolean) => {
    const t = new THREE.Texture();
    t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.name = `${id} ${name}`;
    // A map that cannot load (offline, or the world built under node for tests and the playtest bot, where there is no document to
    // decode an image into) leaves the material on its plain colour: never an unhandled rejection from inside a prop's load.
    const url = `${ROOT}${id}/${name}.jpg`;
    const request = distantSlab ? loader.loadAsync(slabMips[name]).catch(() => loader.loadAsync(url)) : loader.loadAsync(url);
    const ready = request.then(image => {
      t.image = image.image; t.needsUpdate = true; image.dispose();
      if (distantSlab && t.image.width === 256) t.userData.detailUrl = url;
    },
      error => { if (typeof document !== 'undefined') console.warn(`SILENCE: library map ${id}/${name} could not load.`, error); });
    return { t, ready };
  };
  const c = load('color', true), n = load('normal', false), o = load('orm', false);
  e = { map: c.t, normalMap: n.t, orm: o.t, ready: Promise.all([c.ready, n.ready, o.ready]).then(() => undefined) };
  entries.set(key, e);
  return e;
}

/** Moss in linear light: the yellow-green of the ground's moss layer, a little paler where it dries on wood. */
const MOSS = new THREE.Color(.075, .095, .03);

/**
 * The lamps baked into tiled props (tiled.py bake_lamps): their light is a map of irradiance per candela on the prop's own atlas,
 * turned into light here as `map x candela x colour x albedo / pi`, so one number sets how bright every baked lamp is. Kerosene
 * flame, about 1900 K. In the game's units (the sun is 1.62, the moon 1/50 of it, the torch 8.4, a street lamp 10).
 */
/** Luminance of a lamp's lit globe per candela of the lamp (its glass is about 0.015 m2 seen from the side). */
const GLOW_PER_CANDELA = 60;
const glows = new Set<THREE.MeshStandardMaterial>();
// The uniform reads its value as it is uploaded, so the developer tab's lamp knob (core/light-tuning.ts) applies at once; the
// globes' glow follows it the first frame they are drawn after a change.
// 1.4 (it was 2.5): against moonlight the lantern-lit room was the brightest thing in the night by far and its open door a glare.
// .7: the exposure no longer drops a stop indoors at night (final-image.ts exposureOf), so the lamp gives up that stop itself.
let lampCandela = .7, glowVersion = -1;
export const PROP_LAMP = {
  candela: { get value() {
    if (glowVersion !== lightTuningVersion) { glowVersion = lightTuningVersion; for (const m of glows) m.emissiveIntensity = lampCandela * LIGHT_TUNING.lamps * GLOW_PER_CANDELA; }
    return lampCandela * LIGHT_TUNING.lamps;
  }, set value(candela: number) { lampCandela = candela; glowVersion = -1; } },
  colour: { value: new THREE.Color(1, .6, .28) },
};
/** Set every baked lamp's brightness (and its globe's glow) at once. */
export function setPropLamp(candela: number) {
  PROP_LAMP.candela.value = candela;
  for (const m of glows) m.emissiveIntensity = candela * LIGHT_TUNING.lamps * GLOW_PER_CANDELA;
}

/**
 * A room of a tiled prop (the cabin): its box in the prop's own frame and its lamp. The prop's own surfaces know they are
 * indoors (the macro map's sky openness and the baked lamp); loose things that come and go inside it (pickups, a door leaf)
 * do not, and without this a backpack on the bed took the full blue sky's light and glowed pale in a dim room. In the room's
 * box they take the same share of the sky as a closed room (tiled.py INDOOR_AMBIENT) and the lamp's light as a plain
 * point (they are near it, and nothing in the room shadows it much). One room for now: the cabin's.
 *
 * The fill: the exposure is one for indoors and out (final-image.ts exposureOf), and a room that takes .16 of the sky reads 2.6
 * stops darker than the clearing outside it. The eye used to be lifted 2.4 stops indoors by day for that, which made the window
 * glare and the step outside go dark; now the room's sky light itself is lifted by day instead (2 ** (2.4 x daylight)), on its
 * own surfaces too (`own`, a prop with the room's sky baked in), so the window and the door show the day as it is outside.
 */
export const PROP_ROOM = {
  toLocal: { value: new THREE.Matrix4() }, min: { value: new THREE.Vector3() }, max: { value: new THREE.Vector3() },
  lamp: { value: new THREE.Vector3() }, on: { value: 0 }, fill: { value: 1 },
};
const INDOOR_AMBIENT = .16, ROOM_FILL_STOPS = 2.4;
/** The room's daylight fill (see PROP_ROOM), 0 at night to 1 by day. */
export function setRoomFill(daylight: number) { PROP_ROOM.fill.value = 2 ** (ROOM_FILL_STOPS * Math.min(1, Math.max(0, daylight))); }
/** Set the room: `toLocal` takes world positions into the prop's frame, where it spans `min` to `max`; `lamp` is in world metres. */
export function setPropRoom(toLocal: THREE.Matrix4, min: readonly number[], max: readonly number[], lamp?: THREE.Vector3) {
  PROP_ROOM.toLocal.value.copy(toLocal); PROP_ROOM.min.value.fromArray(min); PROP_ROOM.max.value.fromArray(max);
  if (lamp) PROP_ROOM.lamp.value.copy(lamp);
  PROP_ROOM.on.value = 1;
}
const ROOM_VERTEX = `
  vLeafSide = objectNormal.z;
  vec4 propWorld = vec4( transformed, 1. );
  #ifdef USE_INSTANCING
    propWorld = instanceMatrix * propWorld;
  #endif
  vPropWorld = ( modelMatrix * propWorld ).xyz;`;
// A part that repeats along the world (every length of guard rail is the same model) starts somewhere else in its scan at each
// placed copy, by a hash of where the copy stands: the rust bloom on one length never repeats on the next.
const SHIFT_VERTEX = `
  if ( uPropShift > 0. ) {
    vec4 propOrigin = vec4( 0., 0., 0., 1. );
    #ifdef USE_INSTANCING
      propOrigin = instanceMatrix * propOrigin;
    #endif
    vec2 propCell = floor( ( modelMatrix * propOrigin ).xz * 2. );
    vec2 propShift = fract( sin( vec2( dot( propCell, vec2( 127.1, 311.7 ) ), dot( propCell, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 ) * 7.;
    #ifdef USE_MAP
      vMapUv += propShift;
    #endif
    #ifdef USE_NORMALMAP
      vNormalMapUv += propShift;
    #endif
    #ifdef USE_ROUGHNESSMAP
      vRoughnessMapUv += propShift;
    #endif
    #ifdef USE_METALNESSMAP
      vMetalnessMapUv += propShift;
    #endif
  }`;
const ROOM_FRAGMENT = `
  {
    // Inside the room's box (soft over its last 15 cm), the sky is mostly shut out and the lamp lights it. The room's own
    // surfaces lie on the box (its walls' inner faces, its floor): for them the box reaches 20 cm further, short of the walls'
    // outer faces (a log, 24 cm, further out), and an upward face above the wall plate is the roof's outside, not the room.
    vec3 local = ( uRoomToLocal * vec4( vPropWorld, 1. ) ).xyz;
    vec3 roomLo = uRoomMin - .2 * uRoomOwn, roomHi = uRoomMax + .2 * uRoomOwn;
    vec3 box = smoothstep( roomLo, roomLo + .15, local ) * ( 1. - smoothstep( roomHi - .15, roomHi, local ) );
    float inside = box.x * box.y * box.z * uRoomOn;
    inside *= 1. - uRoomOwn * smoothstep( .2, .5, inverseTransformDirection( normal, viewMatrix ).y ) * smoothstep( 2.5, 2.6, local.y - uRoomMin.y );
    // A door leaf's face that looks into its building (see doorLeafMaterial): indoors wherever the leaf stands, shut in the
    // doorway (outside the room's box) or swung in. Its edges and the outer face keep the open sky.
    float leafIn = smoothstep( .3, .7, vLeafSide * uLeafSide );
    float lampLit = max( inside, leafIn * uLeafLamp );
    inside = max( inside, leafIn );
    // Its own surfaces have the room's share of the sky baked in (tiled.py INDOOR_AMBIENT) and its lamp too: only the fill.
    float roomSky = mix( ${INDOOR_AMBIENT.toFixed(2)}, 1., uRoomOwn ) * uRoomFill;
    reflectedLight.indirectDiffuse *= mix( 1., roomSky, inside );
    reflectedLight.indirectSpecular *= mix( 1., roomSky, inside );
    lampLit *= 1. - uRoomOwn;
    vec3 toLamp = uRoomLamp - vPropWorld;
    float lampDistance = max( dot( toLamp, toLamp ), .04 );
    vec3 lampDirection = normalize( ( viewMatrix * vec4( toLamp, 0. ) ).xyz );
    reflectedLight.directDiffuse += lampLit * saturate( dot( normal, lampDirection ) ) * uLampCandela / lampDistance * uLampColour * BRDF_Lambert( material.diffuseColor );
  }`;
// A GLB may reuse a material across multiple primitives. Library materials also receive
// the room code when dressed. Installing that code twice redeclares varyings in GLSL.
// A clone needs its own patch, so the marker cannot live in the copied userData.
const roomMaterials = new WeakSet<THREE.Material>();
/** Give a standard material the room's light (see PROP_ROOM); chains any patch it already has. */
export function patchInterior(material: THREE.MeshStandardMaterial) {
  if (roomMaterials.has(material)) return;
  roomMaterials.add(material);
  const before = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    interior(shader, material);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|silence-room-v4`;
  material.needsUpdate = true;
}
function interior(shader: THREE.WebGLProgramParametersWithUniforms, material: THREE.Material, own = 0) {
  shader.uniforms.uRoomOwn = { value: own }; shader.uniforms.uRoomFill = PROP_ROOM.fill;
  const leaf = material.userData.leaf as { side: number; lamp: number } | undefined;
  shader.uniforms.uLeafSide = { value: leaf?.side ?? 0 }; shader.uniforms.uLeafLamp = { value: leaf?.lamp ?? 0 };
  shader.uniforms.uRoomToLocal = PROP_ROOM.toLocal; shader.uniforms.uRoomMin = PROP_ROOM.min; shader.uniforms.uRoomMax = PROP_ROOM.max;
  shader.uniforms.uRoomLamp = PROP_ROOM.lamp; shader.uniforms.uRoomOn = PROP_ROOM.on;
  shader.uniforms.uLampCandela ??= PROP_LAMP.candela; shader.uniforms.uLampColour ??= PROP_LAMP.colour;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPropWorld;\nvarying float vLeafSide;')
    .replace('#include <project_vertex>', `#include <project_vertex>${ROOM_VERTEX}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vPropWorld;
varying float vLeafSide;
uniform float uLeafSide,uLeafLamp;
uniform mat4 uRoomToLocal;
uniform vec3 uRoomMin,uRoomMax,uRoomLamp;
uniform float uRoomOn,uRoomOwn,uRoomFill;
${shader.fragmentShader.includes('uLampCandela;') ? '' : 'uniform float uLampCandela;\nuniform vec3 uLampColour;'}`)
    // After the lights, not at the occlusion chunk: a library material's own patch expands that chunk first, and the room's
    // light then never reached a library-textured leaf (the cabin's door kept the open sky and ignored the lantern).
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${ROOM_FRAGMENT}`);
}

/**
 * Library materials that differ only in numbers (tint, roughness, metalness, relief, tone variation, greyness) on the same maps
 * become one material, the numbers looked up per vertex (merge-parts.ts): the props' 651 primitives share 397 such sets, and
 * three.js spends about 6 us of the CPU on every draw it sets up.
 */
export const MERGE_PARTS = 16;
/** What two library materials must share to become one, or undefined if `material` is never merged (glass, a lamp's globe or lit
 *  window, sculpted rock, a door leaf, a map that is streamed finer later). */
export function partKey(material: THREE.Material): string | undefined {
  if (!(material instanceof THREE.MeshStandardMaterial)) return;
  const u = material.userData;
  if (typeof u.lib !== 'string' || u.tri || u.glow || u.leaf || u.parts || material.transparent || /glow|glass/i.test(material.name) || material.map?.userData.detailUrl) return;
  const texture = (t: THREE.Texture | null) => t ? `${t.source.uuid}:${t.channel}` : '';
  return [u.lib, texture(material.map), texture(material.normalMap), texture(material.roughnessMap), texture(material.metalnessMap), texture(material.aoMap),
    texture(material.emissiveMap), texture(material.alphaMap), material.side, material.alphaTest, material.depthWrite, material.polygonOffset, material.vertexColors, material.flatShading, material.aoMapIntensity,
    material.envMapIntensity, material.emissive.getHex(), material.emissiveIntensity, u.lampMax ?? 0, u.shift ?? 0, String(u.stain ?? '')].join('|');
}
/** One material for `materials` (which share a partKey): vertex attribute `propPart` says which's numbers a vertex takes. */
export function mergedLibraryMaterial(materials: readonly THREE.MeshStandardMaterial[]): THREE.MeshStandardMaterial {
  const first = materials[0], merged = first.clone();
  merged.name = materials.map(m => m.name).join(' + ');
  merged.color.setRGB(1, 1, 1);
  merged.userData.parts = materials.map(m => [m.color.r, m.color.g, m.color.b, m.roughness, m.metalness, m.normalScale.x, Number(m.userData.vary ?? .15), Number(m.userData.grey ?? 0)]);
  patch(merged, Number(first.userData.vary ?? .15), Number(first.userData.lampMax ?? 0), Number(first.userData.grey ?? 0), Number(first.userData.shift ?? 0));
  return merged;
}
/** The library shader reading its numbers per part instead of from the material. */
function perPart(shader: THREE.WebGLProgramParametersWithUniforms, parts: readonly number[][]) {
  const vectors = (from: number) => Array.from({ length: MERGE_PARTS }, (_, i) => new THREE.Vector4().fromArray(parts[i] ?? parts[0], from));
  shader.uniforms.uPartA = { value: vectors(0) };
  shader.uniforms.uPartB = { value: vectors(4) };
  const swap = (chunk: keyof typeof THREE.ShaderChunk, from: string, to: string) => {
    shader.fragmentShader = shader.fragmentShader.replace(`#include <${chunk}>`, THREE.ShaderChunk[chunk].replace(from, to));
  };
  shader.vertexShader = `attribute float propPart;\nvarying float vPropPart;\n${shader.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vPropPart = propPart;');
  // partA: tint and roughness; partB: metalness, relief strength, tone variation, greyness.
  shader.fragmentShader = `uniform vec4 uPartA[${MERGE_PARTS}], uPartB[${MERGE_PARTS}];\nvarying float vPropPart;\n${shader.fragmentShader}`
    .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `int propPartIndex = int( vPropPart + .5 );
  vec4 partA = uPartA[ propPartIndex ], partB = uPartB[ propPartIndex ];
  vec4 diffuseColor = vec4( diffuse * partA.rgb, opacity );`)
    .replace('uniform float uPropVary,uPropGrey,uLampMax,uLampCandela;', 'uniform float uPropVary,uPropGrey,uLampMax,uLampCandela;\n#define uPropVary partB.z\n#define uPropGrey partB.w');
  swap('roughnessmap_fragment', 'float roughnessFactor = roughness;', 'float roughnessFactor = partA.a;');
  swap('metalnessmap_fragment', 'float metalnessFactor = metalness;', 'float metalnessFactor = partB.x;');
  swap('normal_fragment_maps', 'mapN.xy *= normalScale;', 'mapN.xy *= vec2( partB.y, - partB.y );');
}

function patch(material: THREE.MeshStandardMaterial, vary: number, lampMax: number, grey = 0, shift = 0) {
  roomMaterials.add(material);
  const parts = material.userData.parts as number[][] | undefined;
  // `stain`: what the albedo is multiplied by where the macro map's A is set (rust running down concrete).
  const stain = Array.isArray(material.userData.stain) ? material.userData.stain.map(Number) : [1, 1, 1];
  material.onBeforeCompile = shader => {
    shader.uniforms.uPropStain = { value: new THREE.Vector3(stain[0], stain[1], stain[2]) };
    shader.uniforms.uPropVary = { value: vary };
    shader.uniforms.uPropGrey = { value: grey };
    shader.uniforms.uPropShift = { value: shift };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPropShift;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>${SHIFT_VERTEX}`);
    shader.uniforms.uPropMoss = { value: MOSS };
    shader.uniforms.uLampMax = { value: lampMax };
    shader.uniforms.uLampCandela = PROP_LAMP.candela;
    shader.uniforms.uLampColour = PROP_LAMP.colour;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPropVary,uPropGrey,uLampMax,uLampCandela;\nuniform vec3 uPropMoss,uLampColour,uPropStain;')
      // The emissive slot carries the baked lamp light (sRGB-encoded irradiance per candela over uLampMax), not a glow.
      .replace('#include <emissivemap_fragment>', `
  #ifdef USE_EMISSIVEMAP
    totalEmissiveRadiance += texture2D( emissiveMap, vEmissiveMapUv ).r * uLampMax * uLampCandela * uLampColour * diffuseColor.rgb * RECIPROCAL_PI;
  #endif`)
      // `grey` takes the scan towards its own luminance before the tint, so a strong tint recolours it without amplifying its hues.
      .replace('#include <map_fragment>', `${THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',
        'sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( dot( sampledDiffuseColor.rgb, vec3( .2126, .7152, .0722 ) ) ), uPropGrey );\n\tdiffuseColor *= sampledDiffuseColor;')}
  #ifdef USE_AOMAP
    vec4 propMacro = texture2D( aoMap, vAoMapUv );
  #else
    vec4 propMacro = vec4( 1., 0., 0., .5 );
  #endif
  float propMoss = 0.;
  #ifdef USE_MAP
  {
    // The texel against the scan's own mean (its last mip): dark texels are its cracks and joints.
    float lum = dot( sampledDiffuseColor.rgb, vec3( .2126, .7152, .0722 ) );
    float mean = max( dot( textureLod( map, vMapUv, 12. ).rgb, vec3( .2126, .7152, .0722 ) ), .01 );
    float rel = lum / mean;
    diffuseColor.rgb *= 1. + uPropVary * ( propMacro.a - .5 ) * 2.;
    // Grime darkens, more in the cracks it runs into.
    diffuseColor.rgb *= 1. - propMacro.b * ( .32 + .2 * saturate( 1. - rel ) );
    // Moss takes the cracks first, so its edge follows the scan instead of a soft stain.
    propMoss = smoothstep( .25, .6, propMacro.g + ( 1. - rel ) * .35 * propMacro.g );
    diffuseColor.rgb = mix( diffuseColor.rgb, uPropMoss * ( .55 + .6 * rel ), propMoss );
    diffuseColor.rgb *= mix( vec3( 1. ), uPropStain, propMacro.a );
  }
  #endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix( min( 1., roughnessFactor + .08 * propMacro.b ), .95, propMoss );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  normal = normalize( mix( normal, nonPerturbedNormal, propMoss * .55 ) );`)
      // The scan's own cavity occlusion (ORM red) deepens the baked macro occlusion.
      .replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r',
        'propMacro.r * mix( 1., texture2D( roughnessMap, vRoughnessMapUv ).r, .8 )'));
  };
  // Loose library-textured things (a door leaf) take the room's light; a prop with its own baked lamp (the cabin) already has it
  // and takes only the room's daylight fill (see PROP_ROOM).
  const own = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => { own.call(material, shader, renderer); if (parts) perPart(shader, parts); interior(shader, material, lampMax ? 1 : 0); };
  material.customProgramCacheKey = () => `silence-prop-library-v7-${lampMax ? 'lit' : 'room'}${parts ? '-parts' : ''}`;
}

/**
 * A door leaf swings, so it cannot carry its building's baked light: shut, it stands in the doorway, outside the room's box,
 * and its inner face took the full open sky (the cabin's door read pale blue-grey beside the lantern-lit brown walls; the
 * other buildings' doors had no indoor light at all). Its copy of each material knows which face looks into the building,
 * `side` (+1 or -1, the leaf's local z), and whether that building has the lamp (`lamp`): that face takes the room's dim sky
 * and the lamp, as the walls round it do. One copy per material, side and lamp, shared by every leaf that matches.
 */
const leafCopies = new Map<string, THREE.Material>();
export function doorLeafMaterial(material: THREE.Material, side: number, lamp: boolean): THREE.Material {
  if (!(material instanceof THREE.MeshStandardMaterial)) return material;
  const key = `${material.uuid}|${side}|${lamp ? 1 : 0}`;
  let copy = leafCopies.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!copy) {
    copy = material.clone();
    copy.userData.leaf = { side, lamp: lamp ? 1 : 0 };
    // A clone keeps the maps but not the shader patches: dress it again.
    if (typeof copy.userData.lib === 'string') patch(copy, Number(copy.userData.vary ?? .15), Number(copy.userData.lampMax ?? 0), Number(copy.userData.grey ?? 0), Number(copy.userData.shift ?? 0));
    else patchInterior(copy);
    leafCopies.set(key, copy);
  }
  return copy;
}

/**
 * Give every library material under `root` its shared maps and the macro patch. Resolves once the maps are loaded, so a
 * model is never shown with half its textures. Materials without a `lib` are left alone.
 */
export async function dressProp(root: THREE.Object3D, slab?: AtlasApp): Promise<AtlasStream | undefined> {
  const found = new Set<THREE.MeshStandardMaterial>();
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      if (typeof m.userData.lib === 'string') found.add(m);
      else if (m.userData.glow) {
        // A lamp's globe: its glow follows the lamp's brightness.
        const tint = m.userData.tint;
        m.emissive.copy(PROP_LAMP.colour.value);
        if (Array.isArray(tint) && tint.length === 3) m.color.setRGB(Number(tint[0]), Number(tint[1]), Number(tint[2]), THREE.LinearSRGBColorSpace);
        m.emissiveIntensity = PROP_LAMP.candela.value * GLOW_PER_CANDELA;
        glows.add(m);
      }
    }
  });
  const waits: Promise<void>[] = [];
  const bindings: AtlasBinding[] = [];
  for (const m of found) {
    const distantSlab = !!slab && m.userData.lib === 'slab';
    const e = entry(m.userData.lib as string, distantSlab), strength = Number(m.userData.normal ?? 1);
    // The tint may brighten the scan, which glTF's base colour (clamped to 1) cannot carry: it comes in the extras.
    const tint = m.userData.tint;
    if (Array.isArray(tint) && tint.length === 3) m.color.setRGB(Number(tint[0]), Number(tint[1]), Number(tint[2]), THREE.LinearSRGBColorSpace);
    m.map = e.map; m.normalMap = e.normalMap; m.roughnessMap = e.orm; m.metalnessMap = e.orm;
    if (m.userData.tri) {
      const lichen = entry(String(m.userData.lichen ?? 'rock'), false);
      m.metalnessMap = null;
      (m as RockMaterial).lichenMap = lichen.map;
      // It lies out in the open: never the room's light.
      roomMaterials.add(m);
      patchRock(m as RockMaterial);
      m.needsUpdate = true;
      waits.push(e.ready, lichen.ready);
      continue;
    }
    if (distantSlab) for (const slot of ['map','normalMap','roughnessMap','metalnessMap'] as const) {
      const preview = m[slot];
      if (preview) bindings.push({ material:m, slot, preview });
    }
    // glTF normal maps on derivative tangents: GLTFLoader flips y the same way.
    m.normalScale.set(strength, -strength);
    patch(m, Number(m.userData.vary ?? .15), Number(m.userData.lampMax ?? 0), Number(m.userData.grey ?? 0), Number(m.userData.shift ?? 0));
    m.needsUpdate = true;
    waits.push(e.ready);
  }
  await Promise.all(waits);
  if (!slab) return;
  const small = bindings.filter(b => b.preview.userData.detailUrl);
  if (!small.length) return;
  const urls = new Map(small.map(b => [b.preview.name, b.preview.userData.detailUrl as string]));
  const sources = new Map<string, Blob>();
  return createAtlasStream('helipad slab', slab, small, async (name, signal) => {
    let bytes = sources.get(name);
    if (!bytes) {
      const response = await fetch(urls.get(name)!, { signal });
      if (!response.ok) throw Error('Could not load ' + name + ' (' + response.status + ')');
      sources.set(name, bytes = await response.blob());
    }
    return createImageBitmap(bytes, { colorSpaceConversion:'none', premultiplyAlpha:'none' });
  });
}

/** Library entries loaded so far (for the texture-memory audit). */
export function propLibraryTextures(): THREE.Texture[] {
  return [...entries.values()].flatMap(e => [e.map, e.normalMap, e.orm]);
}
