import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { perfOn } from '../../core/perf-flags';
import previewCatalog from '../../data/prop-previews.json';
import type { GpuWarmup } from '../gpu/gpu-warmup';

// These buildings carry one square, baked WebP set each. A full-size set is 128 MiB
// with mipmaps. Do not downsample posters, decals, authored library maps or pickups.
// None is left since every building went over to the shared, tiled library (2026-12-22); a new prop with its own large bake goes in here.
const atlasProps = new Set<string>([]);
const PREVIEW = 1024;
type Preview = { url: string; source: string };
const previews: Record<string, Preview> = previewCatalog;
/** Which props stream and where their previews are. A test hands in its own, because no shipped prop has a large bake to stand for them. */
type Catalog = { props: ReadonlySet<string>; previews: Record<string, Preview> };
type Spans = Record<string, [number, number]>;
type Decode = (name: string, signal: AbortSignal) => Promise<ImageBitmap>;
export type AtlasBinding = { material: THREE.MeshStandardMaterial; slot: Slot; preview: THREE.Texture; full?: THREE.Texture };
const slots = ['map','normalMap','metalnessMap','roughnessMap','aoMap'] as const;
type Slot = typeof slots[number];
export type AtlasApp = { gpuWarmup: GpuWarmup; limitLod: (t: THREE.Texture, level: number) => void };

export const canStreamAtlas = (asset: string, props: ReadonlySet<string> = atlasProps) => props.has(asset);
export const atlasDistance = (d: number, alreadyNear: boolean) => d < (alreadyNear ? 160 : 107);

function release(textures: Iterable<THREE.Texture>) {
  const sources = new Set<ImageBitmap>();
  for (const t of textures) { t.dispose(); sources.add(t.image); }
  for (const image of sources) image.close?.();
}

/** Ease from the preview's finest mip to the full photograph without swapping shader
 * programs. The lod clamp only changes the closest surfaces, distant pixels use the
 * same derivatives throughout. The original sampler is restored on completion. */
export function limitLod(renderer: THREE.WebGLRenderer, texture: THREE.Texture, min: number) {
  const id = (renderer.properties.get(texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (!id) return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  renderer.state.bindTexture(gl.TEXTURE_2D, id);
  gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MIN_LOD, min);
  renderer.state.unbindTexture();
}

export function createAtlasStream(label: string, app: AtlasApp, bindings: AtlasBinding[], decode: Decode) {
  const full = new Map<THREE.Texture, THREE.Texture>();
  let near = false, disposed = false, loading = false, ready = false, failed = false, level = 0, last = 0, range = Infinity;
  let reading: AbortController | undefined;
  const fade = (fraction: number) => {
    // The slab tile starts at 256 px and the unique atlases at 1024 px.
    // Matching the actual mip keeps the first high-resolution frame steady.
    for (const [low, high] of full) app.limitLod(high, fraction * Math.max(0, Math.log2(high.image.width / low.image.width)));
  };
  const discard = () => {
    for (const b of bindings) { b.material[b.slot] = b.preview; b.full = undefined; }
    release(full.values()); full.clear(); ready = false; level = 0;
  };
  const prepare = async () => {
    loading = true;
    const request = reading = new AbortController();
    try {
      // Decode one photo at a time. Retire a cancelled job before allocating another map.
      const sources = new Map<THREE.Source, THREE.Source>();
      for (const b of bindings) {
        const t = b.preview;
        if (!full.has(t)) {
          let source = sources.get(t.source);
          if (!source) {
            const image = await decode(t.name, request.signal);
            if (!near || disposed || request.signal.aborted) { image.close?.(); discard(); loading = false; return; }
            sources.set(t.source, source = new THREE.Source(image));
          }
          const high = t.clone();
          high.source = source; high.needsUpdate = true;
          full.set(t, high);
        }
        b.full = full.get(t);
      }
      app.gpuWarmup.add({ label: label + ' detail', textures: [...full.values()], urgent: () => range < 30,
        cancelled: () => disposed || !near,
        onDone: () => {
          loading = false;
          if (!near || disposed) { discard(); return; }
          fade(1);
          for (const b of bindings) b.material[b.slot] = b.full!;
          ready = true; last = performance.now();
        } });
    } catch (error) {
      loading = false; discard();
      if (disposed || request.signal.aborted) return;
      failed = true;
      console.warn('SILENCE: using the distant texture set for ' + label, error);
    } finally { reading = undefined; }
  };
  return {
    update(distance: number, now: number) {
      if (disposed) return;
      range = distance; near = atlasDistance(distance, near);
      if (!near) { reading?.abort(); failed = false; }
      if (failed) return;
      if (near && !loading && !ready) void prepare();
      if (!ready || (near && level >= 1)) return;
      level = THREE.MathUtils.clamp(level + (near ? 1 : -1) * Math.max(0, Math.min(50, now - last)) / 500, 0, 1);
      last = now;
      if (!near && level <= 0) { discard(); return; }
      fade(1 - level);
    },
    get busy() { return loading || (ready && (!near || level < 1)); },
    dispose() { disposed = true; reading?.abort(); if (!loading) discard(); },
  };
}

export type AtlasStream = ReturnType<typeof createAtlasStream>;

/** Fetch one original GLB only when the player approaches. The preview carries
 * the absolute byte spans of its three full WebPs. SRI pins those offsets to
 * the matching source even across a deployment. No second geometry parse. */
function originalPictures(url: string, integrity: string, spans: Spans) {
  let original: Blob | undefined;
  return async (name: string, signal: AbortSignal) => {
    if (!original) {
      const response = await fetch(url, { integrity, signal });
      if (!response.ok) throw Error('Could not load ' + url + ' (' + response.status + ')');
      original = await response.blob();
    }
    const [start, length] = spans[name];
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length <= 0 ||
        start + length > original.size) throw Error('Invalid original atlas span: ' + name);
    return original.slice(start, start + length, 'image/webp');
  };
}

/** Unpacked models and stale previews keep the previous browser-side resizing
 * path. A missing preview must not remove a building or its material patches. */
export async function loadDistantProp(url: string, name: string, app: AtlasApp, register: (stream: AtlasStream) => void,
  catalog: Catalog = { props: atlasProps, previews }) {
  const entry = perfOn('atlasDelivery') && canStreamAtlas(name, catalog.props) ? catalog.previews[name] : undefined;
  let resizing = false;
  const loader = new GLTFLoader();
  loader.register(parser => {
    if (!parser.json.asset.extras?.silenceAtlas && parser.textureLoader instanceof THREE.ImageBitmapLoader &&
        parser.json.images?.every((i: { name?: string; mimeType: string }) => i.mimeType === 'image/webp' && i.name?.startsWith('atlas_'))) {
      parser.textureLoader.setOptions({ premultiplyAlpha: 'none', resizeWidth: PREVIEW, resizeHeight: PREVIEW, resizeQuality: 'high' });
      resizing = true;
    }
    return { name: 'SILENCE_atlas' };
  });
  const result = await loader.loadAsync(entry?.url ?? url).catch(error => {
    if (!entry) throw error;
    console.warn('SILENCE: missing preview for ' + name + ', using the original GLB', error);
    resizing = false;
    return loader.loadAsync(url);
  });
  const { parser, scene } = result;
  const spans: Spans | undefined = parser.json.asset.extras?.silenceAtlas;
  if (!resizing && !spans) return result;
  const original = entry && spans ? originalPictures(url, entry.source, spans) : undefined;
  const textures = new Map<string, Blob>();
  if (!original) for (const i of parser.json.images) {
    const data = await parser.getDependency('bufferView', i.bufferView);
    textures.set(i.name, new Blob([data], { type: i.mimeType }));
  }
  const bindings: AtlasBinding[] = [], seen = new Set<THREE.Material>();
  scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) continue;
      seen.add(material);
      for (const slot of slots) {
        const preview = material[slot];
        if (preview && (spans?.[preview.name] || textures.has(preview.name))) bindings.push({ material, slot, preview });
      }
    }
  });
  if (original && new Set(bindings.map(b => b.preview.name)).size !== parser.json.images.length) {
    release(new Set(bindings.map(b => b.preview)));
    return new GLTFLoader().loadAsync(url);
  }
  if (bindings.length) register(createAtlasStream(name, app, bindings, async (key, signal) =>
    createImageBitmap(original ? await original(key,signal) : textures.get(key)!,
      { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
  return result;
}
