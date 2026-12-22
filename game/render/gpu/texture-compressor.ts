import * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';
import { coverage, coverageScales } from './alpha-coverage';
import { onContextLoss } from './context-loss';
import { COMPARE, MODE4, MODE6, VERTEX } from './texture-encoder-glsl';

/**
 * Block-compresses image textures on the GPU after their normal upload. The scene held about 3,000 MiB of RGBA8 while the
 * files on the wire are small JPEG and WebP, so nothing changes on disk: each mip level is encoded to BC7 by a fragment
 * pass (texture-encoder-glsl.ts) into integer targets, read into a pixel buffer and copied into compressed storage, with no
 * trip through the CPU. The same THREE.Texture then samples the blocks: three.js itself allocates the compressed texture
 * (the texture is marked compressed with `dataReady` off, so three.js uploads nothing) and deletes the raw one, so shared
 * sources, disposal and its own bookkeeping stay right. One texture at a time, a piece a step, from the warm-up queue.
 *
 * Linear maps are measured before they are swapped (level 0 is decoded by the GPU and compared) and stay raw when they miss
 * the bar. Measured offline on the shipped maps: colour 40 to 55 dB; a few very noisy scanned normal maps
 * 1.6 to 2.7 degrees and the ground's and mountains' packed normal+roughness 31 to 37 dB, which 8 bits a texel cannot hold.
 *
 * GLB pictures are ImageBitmaps that stay in the renderer's memory for as long as their textures (1.7 GB of it, measured by
 * closing them). Their blocks are kept instead, a quarter of the size, as the texture's own mip data: three.js can then
 * upload it again by itself (a disposed prop coming back, a new sampler setting, a restored context), and the bitmap is closed.
 * The blocks are read back a few frames after the swap, once a fence says the GPU has them: reading at once would hold the
 * page's thread for the GPU on every texture.
 */

export type Kind = 'colour' | 'normal' | 'data';
/** The bar: PSNR in dB for colour and data, mean angle in degrees for normals. At 1.5 degrees the scanned bark, stone, turf and leaf litter
 *  stayed raw (1.6 to 2.7: grain a texel wide), 260 MB of them; next to their raw selves an arm's length away the stills are the same. */
export const QUALITY = { psnr: 38, angle: 2.8 };
const MIN_SIZE = 256;
/** Blocks a side of the encode target: a tile is up to 1024 texels square. Its passes are the smallest piece of GPU work. */
const TILE = 256;
/** The error sums: one value per 16 by 16 texels of level 0, up to 8192 texels a side. */
const SUMS = 512;

type Picture = { width?: number; height?: number; depth?: number; complete?: boolean; src?: string; currentSrc?: string; data?: unknown };
export const textureName = (t: THREE.Texture) => t.name || (t.image as Picture | undefined)?.currentSrc || (t.image as Picture | undefined)?.src || t.uuid.slice(0, 8);

/** What a texture would be compressed as, or undefined when it stays raw (too small, not a plain 8-bit image, made on the fly). */
export function compressionKind(t: THREE.Texture): Kind | undefined {
  const flags = t as unknown as Record<string, boolean | undefined>, image = t?.image as Picture | undefined;
  if (!t?.isTexture || !image || t.userData.compress === false) return;
  for (const no of ['isRenderTargetTexture', 'isDepthTexture', 'isCubeTexture', 'isData3DTexture', 'isDataTexture', 'isCanvasTexture', 'isVideoTexture', 'isFramebufferTexture', 'isCompressedTexture'])
    if (flags[no]) return;
  // A texture array is taken only when its loader says its layers are in (texture-array.ts).
  if (flags.isDataArrayTexture) { if (t.userData.layered !== true) return; }
  else if (!(image.width! > 0) || image.complete === false || 'data' in image) return;
  if (t.format !== THREE.RGBAFormat || t.type !== THREE.UnsignedByteType || t.internalFormat !== null || t.premultiplyAlpha) return;
  const w = image.width!, h = image.height!;
  if (Math.max(w, h) < MIN_SIZE || w % 4 || h % 4) return;
  if (t.colorSpace === THREE.SRGBColorSpace) return 'colour';
  return /normal|[_-]nor([_-]|$)/i.test(textureName(t)) ? 'normal' : 'data';
}

export const mipSizes = (width: number, height: number, mipmapped: boolean): [number, number][] =>
  Array.from({ length: mipmapped ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1 }, (_, l) => [Math.max(1, width >> l), Math.max(1, height >> l)]);
const blocks = (w: number) => Math.ceil(w / 4);
export const blockBytes = (w: number, h: number) => blocks(w) * blocks(h) * 16;

export type Measured = { psnr: number; alphaPsnr: number; angle: number };
/** From the sums of squared errors (colour, alpha) and of angles (radians) over `texels`. */
export function measured(sse: number, sseAlpha: number, angles: number, texels: number): Measured {
  const db = (mse: number) => mse > 0 ? 10 * Math.log10(255 * 255 / mse) : Infinity;
  return { psnr: db(sse / (texels * 3)), alphaPsnr: db(sseAlpha / texels), angle: angles / texels * 180 / Math.PI };
}
export const passesQuality = (kind: Kind, m: Measured) => m.alphaPsnr >= QUALITY.psnr && (kind === 'normal' ? m.angle <= QUALITY.angle : m.psnr >= QUALITY.psnr);

/** Every texture a material holds: its own maps and the uniforms of its compiled program (the ground's arrays are only there). */
export function materialTextures(renderer: THREE.WebGLRenderer, material: THREE.Material, visit: (t: THREE.Texture) => void) {
  const add = (v: unknown) => { if ((v as THREE.Texture | undefined)?.isTexture) visit(v as THREE.Texture); };
  for (const v of Object.values(material)) add(v);
  const uniforms = (renderer.properties.get(material) as { uniforms?: Record<string, { value?: unknown }> }).uniforms
    ?? (material as THREE.ShaderMaterial).uniforms;
  if (uniforms) for (const key of Object.keys(uniforms)) { const v = uniforms[key]?.value; if (Array.isArray(v)) v.forEach(add); else add(v); }
}

type Tile = { level: number; layer: number; x: number; y: number; w: number; h: number; offset: number; rowLength: number };
/** One compressed picture. `blocks`: its mip data kept on the CPU (only for pictures whose bitmap may be closed). */
type Shared = { data: unknown; views: Set<THREE.Texture>; kind: Kind; sizes: [number, number][]; layers: number; array: boolean; measured?: Measured; blocks?: Uint8Array[] };
type Sealed = { entry: Shared; signature: string; format: THREE.Texture['format']; generateMipmaps: boolean; mipmaps: THREE.Texture['mipmaps']; onDispose: () => void };
type Job = {
  kind: Kind; sizes: [number, number][]; layers: number; array: boolean; raw: WebGLTexture; version: number; scales?: number[];
  tiles: Tile[]; next: number; buffer: WebGLBuffer; bytes: number; keep: boolean; fence?: WebGLSync;
  gate?: { buffer: WebGLBuffer; drawn: boolean; measured?: Measured };
};
type Program = { program: WebGLProgram; shaders: WebGLShader[]; uniforms?: Map<string, WebGLUniformLocation | null> };
type Gpu = { fbo: WebGLFramebuffer; sumsFbo: WebGLFramebuffer; block: WebGLTexture; sums: WebGLTexture; depth: WebGLRenderbuffer; vao: WebGLVertexArrayObject; programs: Map<string, Program> };
type Flagged = { format: number; generateMipmaps: boolean; mipmaps: unknown; isCompressedTexture?: boolean; isCompressedArrayTexture?: boolean };

export function createTextureCompressor(renderer: THREE.WebGLRenderer, options: { enabled?: boolean; clock?: () => number } = {}) {
  const gl = renderer.getContext() as WebGL2RenderingContext, clock = options.clock ?? (() => performance.now());
  if (!(options.enabled ?? perfOn('textureCompression'))) return undefined;
  // BC7 (BPTC) and float render targets (the error sums): every desktop GPU under ANGLE has both. Without them, textures stay raw.
  type Bptc = { COMPRESSED_RGBA_BPTC_UNORM_EXT: number; COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT: number };
  if (!renderer.extensions.has('EXT_texture_compression_bptc') || !renderer.extensions.has('EXT_color_buffer_float')) return undefined;
  // Looked up again after a restored context: an extension object belongs to its context.
  const bptc = () => renderer.extensions.get('EXT_texture_compression_bptc') as Bptc;
  const properties = (t: THREE.Texture) => renderer.properties.get(t) as { __webglTexture?: WebGLTexture; __version?: number };
  const target = (array: boolean) => array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
  const isArray = (t: THREE.Texture) => !!(t as THREE.DataArrayTexture).isDataArrayTexture;

  let gpu: Gpu | undefined, broken = false;
  const jobs = new Map<THREE.Texture, Job>();
  const sealed = new Map<THREE.Texture, Sealed>();
  const shared = new Map<string, Shared>();
  /** Sources whose bitmap is closed: any view of them, whatever its sampler, takes the kept blocks. */
  const closed = new WeakMap<THREE.Source, Shared>();
  const release = perfOn('textureRelease');
  let closedCount = 0, closedBytes = 0;
  /** Swapped pictures whose blocks are still on the GPU, to be read once their fence has signalled. */
  let harvest: { entry: Shared; buffer: WebGLBuffer; fence: WebGLSync; bytes: number }[] = [];
  /** Textures that missed the bar, by the source version measured. */
  const kept = new WeakMap<THREE.Texture, { version: number; kind: Kind; measured: Measured }>();
  const keptList = new Set<THREE.Texture>();
  const queued = new WeakMap<THREE.Texture, number>();
  let again: THREE.Texture[] = [];

  function program(name: 'six' | 'four' | 'compare', array: boolean): Program | 'wait' | undefined {
    const key = `${name}${array ? '-array' : ''}`;
    let p = gpu!.programs.get(key);
    if (!p) {
      const source = `#version 300 es\n${array ? '#define ARRAY\n' : ''}${name === 'six' ? MODE6 : name === 'four' ? MODE4 : COMPARE}`;
      const shaders = [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source]].map(([type, text]) => {
        const shader = gl.createShader(type as number)!; gl.shaderSource(shader, text as string); gl.compileShader(shader); return shader;
      });
      const made = gl.createProgram()!;
      for (const s of shaders) gl.attachShader(made, s);
      gl.linkProgram(made);
      gpu!.programs.set(key, p = { program: made, shaders });
    }
    if (p.uniforms) return p;
    // Direct3D compiles off the page's thread; asking for the link's result before it is done would wait for it.
    const parallel = renderer.extensions.get('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    if (parallel && !gl.getProgramParameter(p.program, parallel.COMPLETION_STATUS_KHR)) return 'wait';
    if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) { broken = true; console.warn('SILENCE: the texture encoder did not build; textures stay uncompressed.', gl.getProgramInfoLog(p.program), ...p.shaders.map(s => gl.getShaderInfoLog(s))); }
      return undefined;
    }
    const uniforms = new Map<string, WebGLUniformLocation | null>();
    for (const u of ['uSource', 'uDecoded', 'uLevel', 'uLayer', 'uOrigin', 'uSize', 'uSrgb', 'uNormal', 'uScale', 'uWeights', 'uRotation', 'uSelect']) uniforms.set(u, gl.getUniformLocation(p.program, u));
    p.uniforms = uniforms;
    return p;
  }

  function resources(): Gpu {
    if (gpu) return gpu;
    const texture = (format: number, size: number) => {
      const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, format, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    const block = texture(gl.RGBA32UI, TILE), sums = texture(gl.RGBA32F, SUMS);
    const depth = gl.createRenderbuffer()!; gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, TILE, TILE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    const fbo = gl.createFramebuffer()!, sumsFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, block, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sumsFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sums, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return gpu = { fbo, sumsFbo, block, sums, depth, vao: gl.createVertexArray()!, programs: new Map() };
  }

  /** The share of the full map that passes the cutoff, and each level's scale that keeps it (alpha-coverage.ts). */
  function cutoutScales(t: THREE.Texture, levels: number): number[] | undefined {
    const cutoff = t.userData.cutout as number | undefined;
    if (!cutoff || levels < 2 || !perfOn('alphaCoverage') || typeof OffscreenCanvas === 'undefined') return;
    const image = t.image as CanvasImageSource & { width: number; height: number };
    const width = image.width >> 1, height = image.height >> 1;
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (!context) return;
    const read = (smooth: boolean) => {
      context.imageSmoothingEnabled = smooth; context.imageSmoothingQuality = 'low';
      context.clearRect(0, 0, width, height); context.drawImage(image, 0, 0, width, height);
      const rgba = context.getImageData(0, 0, width, height).data, green = new Uint8Array(width * height);
      for (let i = 0; i < green.length; i++) green[i] = rgba[i * 4 + 1];
      return green;
    };
    // Every second texel of the full map for its coverage; then the 2 by 2 average, which is its first mip.
    const share = coverage(read(false), cutoff);
    return coverageScales({ values: read(true), width, height }, share, cutoff, levels);
  }

  const signature = (t: THREE.Texture) => [t.source.uuid, t.wrapS, t.wrapT, (t as unknown as { wrapR?: number }).wrapR ?? 0, t.magFilter, t.minFilter, t.anisotropy, t.colorSpace, t.flipY].join();

  /** Sampler settings straight onto the compressed texture: it cannot be uploaded again through three.js. */
  function sampler(t: THREE.Texture) {
    const texture = properties(t).__webglTexture, record = sealed.get(t);
    if (!texture || !record || gl.isContextLost()) return;
    const to = target(record.entry.array);
    const wrap = (w: THREE.Wrapping) => w === THREE.RepeatWrapping ? gl.REPEAT : w === THREE.MirroredRepeatWrapping ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
    renderer.state.bindTexture(to, texture);
    gl.texParameteri(to, gl.TEXTURE_WRAP_S, wrap(t.wrapS)); gl.texParameteri(to, gl.TEXTURE_WRAP_T, wrap(t.wrapT));
    const filter = renderer.extensions.get('EXT_texture_filter_anisotropic') as { TEXTURE_MAX_ANISOTROPY_EXT: number } | null;
    if (filter) gl.texParameterf(to, filter.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(renderer.capabilities.getMaxAnisotropy(), Math.max(...[...record.entry.views].map(v => v.anisotropy))));
    renderer.state.unbindTexture();
  }

  /** The texture's flags and fields as a compressed one, and the hooks that keep it so. */
  function mark(t: THREE.Texture, key: string, entry: Shared, raw: Pick<Sealed, 'format' | 'generateMipmaps' | 'mipmaps'>) {
    const view = t as unknown as Flagged;
    const record: Sealed = { entry, signature: key, ...raw, onDispose: () => forget(t) };
    view.format = THREE.RGBA_BPTC_Format; view.generateMipmaps = false;
    view.mipmaps = entry.sizes.map(([width, height], level) => ({ width, height, data: entry.blocks?.[level] ?? new Uint8Array(0) }));
    view.isCompressedTexture = true; if (entry.array) view.isCompressedArrayTexture = true;
    // A new version must not reach three.js for a texture whose storage was filled from a pixel buffer (it would allocate it
    // empty): sampler changes go straight to the GPU. With the blocks kept, three.js uploads them again itself. A replaced
    // picture goes back to raw either way.
    Object.defineProperty(t, 'needsUpdate', { configurable: true, get: () => false, set: (value: boolean) => {
      if (value !== true) return;
      if (t.source.data !== entry.data) { restore(t, record); t.needsUpdate = true; }
      else if (entry.blocks) Reflect.set(THREE.Texture.prototype, 'needsUpdate', true, t);
      else sampler(t);
    } });
    // A copy (the distant prop sets clone theirs, then give the copy a new picture) is the raw texture it was, or, once the
    // bitmap is closed, another view of the blocks.
    Object.defineProperty(t, 'clone', { configurable: true, value: () => {
      const copy = new (t.constructor as typeof THREE.Texture)().copy(t);
      copy.format = record.format; copy.generateMipmaps = record.generateMipmaps; copy.mipmaps = record.mipmaps?.slice() ?? [];
      if (entry.blocks) { mark(copy, key, entry, record); Reflect.set(THREE.Texture.prototype, 'needsUpdate', true, copy); }
      return copy;
    } });
    t.addEventListener('dispose', record.onDispose);
    sealed.set(t, record); entry.views.add(t);
  }

  /** Turn the texture compressed and have three.js allocate the storage, which the caller then fills from its pixel buffer. */
  function seal(t: THREE.Texture, key: string, entry: Shared) {
    mark(t, key, entry, { format: t.format, generateMipmaps: t.generateMipmaps, mipmaps: t.mipmaps });
    const source = t.source, ready = source.dataReady;
    source.dataReady = false; Reflect.set(THREE.Texture.prototype, 'needsUpdate', true, t); renderer.initTexture(t); source.dataReady = ready;
  }

  /** Stop tracking a disposed or restored texture. */
  function forget(t: THREE.Texture) {
    const record = sealed.get(t);
    if (!record) return;
    // With its blocks kept it stays a whole compressed texture: drawn again, three.js uploads it.
    if (!record.entry.blocks) { restore(t, record); return; }
    sealed.delete(t); record.entry.views.delete(t); t.removeEventListener('dispose', record.onDispose);
    if (!record.entry.views.size && shared.get(record.signature) === record.entry) shared.delete(record.signature);
  }

  /** Give the texture back its raw self (no GPU calls: used after a dispose and when the context is lost). */
  function restore(t: THREE.Texture, record: Sealed) {
    sealed.delete(t);
    record.entry.views.delete(t);
    if (!record.entry.views.size && shared.get(record.signature) === record.entry) shared.delete(record.signature);
    const view = t as unknown as Record<string, unknown>;
    delete view.needsUpdate; delete view.clone;
    t.removeEventListener('dispose', record.onDispose);
    t.format = record.format; t.generateMipmaps = record.generateMipmaps; t.mipmaps = record.mipmaps;
    delete view.isCompressedTexture; delete view.isCompressedArrayTexture;
  }

  /** Seal without encoding: another view of the same picture and sampler already is, or the picture is kept only as blocks. */
  function claim(t: THREE.Texture): boolean {
    if (sealed.has(t)) return true;
    if (gl.isContextLost()) return false;
    const blocksOnly = closed.get(t.source);
    if (!blocksOnly && !shared.size) return false;
    const key = signature(t), entry = blocksOnly && blocksOnly.data === t.source.data ? blocksOnly : shared.get(key);
    if (!entry || entry.data !== t.source.data || (!entry.blocks && !entry.views.size)) return false;
    if (!entry.blocks) { seal(t, key, entry); return true; }
    mark(t, key, entry, { format: THREE.RGBAFormat, generateMipmaps: entry.sizes.length > 1, mipmaps: [] });
    Reflect.set(THREE.Texture.prototype, 'needsUpdate', true, t); renderer.initTexture(t);
    return true;
  }

  function free(job: Job) {
    gl.deleteBuffer(job.buffer);
    if (job.gate) gl.deleteBuffer(job.gate.buffer);
    if (job.fence) gl.deleteSync(job.fence);
  }

  function start(t: THREE.Texture, kind: Kind, raw: WebGLTexture): Job {
    const image = t.image as Picture, array = isArray(t);
    const sizes = mipSizes(image.width!, image.height!, t.generateMipmaps), layers = array ? image.depth ?? 1 : 1;
    const tiles: Tile[] = [];
    let offset = 0;
    sizes.forEach(([w, h], level) => {
      const bw = blocks(w), bh = blocks(h);
      for (let layer = 0; layer < layers; layer++) {
        for (let y = 0; y < bh; y += TILE) for (let x = 0; x < bw; x += TILE) tiles.push({ level, layer, x, y, w: Math.min(TILE, bw - x), h: Math.min(TILE, bh - y), offset, rowLength: bw });
        offset += blockBytes(w, h);
      }
    });
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, offset, gl.STREAM_COPY);
    const keep = release && !array && typeof ImageBitmap !== 'undefined' && t.source.data instanceof ImageBitmap;
    const job: Job = { kind, sizes, layers, array, raw, version: t.version, scales: cutoutScales(t, sizes.length), tiles, next: 0, buffer, bytes: offset, keep };
    if (kind !== 'colour') {
      const sums = gl.createBuffer()!, [w, h] = sizes[0];
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, sums); gl.bufferData(gl.PIXEL_PACK_BUFFER, Math.ceil(w / 16) * Math.ceil(h / 16) * layers * 16, gl.STREAM_READ);
      job.gate = { buffer: sums, drawn: false };
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return job;
  }

  /** Channel error weights: a normal's Z is rebuilt by normalising, so its error barely turns the normal. */
  const WEIGHTS: Record<Kind, [number, number, number, number]> = { colour: [1, 1, 1, 1], normal: [1, 1, .15, 1], data: [1, 1, 1, 1] };
  /** Mode 4 tries, after mode 6, as [channel moved into alpha, colour gets the 3-bit indices]. */
  const SPLITS: Record<Kind, [number, number][]> = {
    colour: [], normal: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]],
    data: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1]],
  };

  function encode(t: THREE.Texture, job: Job, tile: Tile, six: Program, four: Program | undefined) {
    const g = gpu!, [width, height] = job.sizes[tile.level];
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
    gl.viewport(0, 0, tile.w, tile.h);
    for (const off of [gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(off);
    gl.colorMask(true, true, true, true);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(target(job.array), job.raw);
    gl.bindVertexArray(g.vao);
    const scale = job.scales?.[tile.level] ?? 1;
    const use = (p: Program) => {
      const u = p.uniforms!;
      gl.useProgram(p.program);
      gl.uniform1i(u.get('uSource')!, 0); gl.uniform1i(u.get('uLevel')!, tile.level); gl.uniform1i(u.get('uLayer')!, tile.layer);
      gl.uniform2i(u.get('uOrigin')!, tile.x, tile.y); gl.uniform2i(u.get('uSize')!, width, height);
      gl.uniform1i(u.get('uSrgb')!, t.colorSpace === THREE.SRGBColorSpace ? 1 : 0);
      gl.uniform4f(u.get('uScale')!, scale, scale, scale, 1); gl.uniform4f(u.get('uWeights')!, ...WEIGHTS[job.kind]);
    };
    const splits = SPLITS[job.kind];
    // The block with the smallest error so far stays: each pass's depth is its error.
    if (splits.length) { gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearBufferfv(gl.DEPTH, 0, [1]); gl.depthFunc(gl.ALWAYS); } else gl.disable(gl.DEPTH_TEST);
    use(six); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (splits.length) {
      gl.depthFunc(gl.LESS); use(four!);
      for (const [rotation, select] of splits) { gl.uniform1i(four!.uniforms!.get('uRotation')!, rotation); gl.uniform1i(four!.uniforms!.get('uSelect')!, select); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    }
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.buffer);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, tile.rowLength); gl.pixelStorei(gl.PACK_SKIP_PIXELS, tile.x); gl.pixelStorei(gl.PACK_SKIP_ROWS, tile.y);
    gl.readPixels(0, 0, tile.w, tile.h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, tile.offset);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0); gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.PACK_SKIP_ROWS, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  /** The gate's sums: level 0 as BC7 in a temporary texture, so the GPU's own decoder is what is measured. */
  function compare(job: Job, program: Program) {
    const g = gpu!, gate = job.gate!, [w, h] = job.sizes[0], size = blockBytes(w, h), sw = Math.ceil(w / 16), sh = Math.ceil(h / 16), u = program.uniforms!;
    const format = bptc().COMPRESSED_RGBA_BPTC_UNORM_EXT;
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.sumsFbo); gl.viewport(0, 0, sw, sh); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(g.vao); gl.useProgram(program.program);
    gl.uniform1i(u.get('uSource')!, 0); gl.uniform1i(u.get('uDecoded')!, 1); gl.uniform2i(u.get('uSize')!, w, h); gl.uniform1i(u.get('uNormal')!, job.kind === 'normal' ? 1 : 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (let layer = 0; layer < job.layers; layer++) {
      gl.activeTexture(gl.TEXTURE1);
      const decoded = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, decoded); gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, job.buffer); gl.compressedTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, size, layer * size); gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(target(job.array), job.raw);
      gl.uniform1i(u.get('uLayer')!, layer);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, gate.buffer); gl.readPixels(0, 0, sw, sh, gl.RGBA, gl.FLOAT, layer * sw * sh * 16); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.deleteTexture(decoded);
      gl.activeTexture(gl.TEXTURE0);
    }
    gate.drawn = true;
  }

  /** Copy the blocks from the pixel buffer into the storage three.js allocated: all levels in this one call. */
  function swap(t: THREE.Texture, job: Job) {
    const key = signature(t);
    const entry: Shared = { data: t.source.data, views: new Set(), kind: job.kind, sizes: job.sizes, layers: job.layers, array: job.array, measured: job.gate?.measured };
    seal(t, key, entry);
    const texture = properties(t).__webglTexture!;
    shared.set(key, entry);
    const formats = bptc(), format = t.colorSpace === THREE.SRGBColorSpace ? formats.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT : formats.COMPRESSED_RGBA_BPTC_UNORM_EXT;
    const to = target(job.array);
    renderer.state.bindTexture(to, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, job.buffer);
    let offset = 0;
    job.sizes.forEach(([w, h], level) => {
      const size = blockBytes(w, h);
      for (let layer = 0; layer < job.layers; layer++, offset += size) {
        if (job.array) gl.compressedTexSubImage3D(to, level, 0, 0, layer, w, h, 1, format, size, offset);
        else gl.compressedTexSubImage2D(to, level, 0, 0, w, h, format, size, offset);
      }
    });
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    renderer.state.unbindTexture();
    sampler(t);
    if (!job.keep) { free(job); return; }
    // The pixel buffer lives on until its blocks are read back (collect).
    if (job.gate) gl.deleteBuffer(job.gate.buffer);
    if (job.fence) gl.deleteSync(job.fence);
    harvest.push({ entry, buffer: job.buffer, fence: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, bytes: job.bytes });
    gl.flush();
  }

  /** Reads back the blocks whose copy has finished, and gives them to every view as its mip data. */
  function collect() {
    if (!harvest.length || gl.isContextLost()) return;
    harvest = harvest.filter(({ entry, buffer, fence, bytes }) => {
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return true;
      const all = new Uint8Array(bytes);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, all); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(buffer); gl.deleteSync(fence);
      let at = 0;
      entry.blocks = entry.sizes.map(([w, h]) => all.subarray(at, at += blockBytes(w, h)));
      for (const view of entry.views) view.mipmaps = entry.sizes.map(([width, height], level) => ({ width, height, data: entry.blocks![level] })) as unknown as THREE.Texture['mipmaps'];
      return false;
    });
  }

  function drop(t: THREE.Texture) { const job = jobs.get(t); if (job) { free(job); jobs.delete(t); } }

  /** One piece of work on `t`. `sync`: its error sums may be waited for (behind the loading veil). */
  function step(t: THREE.Texture, urgent = false, sync = false): 'done' | 'more' | 'wait' {
    const finish = () => { queued.delete(t); return 'done' as const; };
    collect();
    if (sealed.has(t) || broken) return finish();
    if (gl.isContextLost()) return 'wait';
    const kind = compressionKind(t);
    let job = jobs.get(t);
    if (!job) {
      if (isArray(t) && t.userData.layered === false) return 'wait';
      if (!kind || kept.get(t)?.version === t.source.version) return finish();
      if (claim(t)) return finish();
      let raw = properties(t);
      if (!raw.__webglTexture || raw.__version !== t.version) { renderer.initTexture(t); raw = properties(t); if (!raw.__webglTexture || raw.__version !== t.version) return finish(); }
    }
    const give = (status: 'done' | 'more' | 'wait') => { renderer.resetState(); return status === 'done' ? finish() : status; };
    try {
      resources();
      const array = job ? job.array : isArray(t), of = job?.kind ?? kind!;
      const six = program('six', array), four = of === 'colour' ? undefined : program('four', array), check = of === 'colour' ? undefined : program('compare', array);
      if (six === 'wait' || four === 'wait' || check === 'wait') return give('wait');
      if (!six || (of !== 'colour' && (!four || !check))) return give('done');
      // Uploaded again underneath the job (a new image, another filter): start over on what is there now.
      if (job && (job.version !== t.version || properties(t).__webglTexture !== job.raw)) { drop(t); return give('more'); }
      if (!job) jobs.set(t, job = start(t, of, properties(t).__webglTexture!));
      if (job.next < job.tiles.length) {
        // Texels encoded a step: in play little enough to hide in a frame, more when a prop is waiting, most behind the veil.
        const budget = (sync ? 8 : urgent ? 4 : 2) * 1048576;
        let texels = 0;
        do { const tile = job.tiles[job.next++]; encode(t, job, tile, six, four as Program | undefined); texels += tile.w * tile.h * 16; }
        while (job.next < job.tiles.length && texels + job.tiles[job.next].w * job.tiles[job.next].h * 16 <= budget);
        if (job.next < job.tiles.length) return give('more');
      }
      if (job.gate && !job.gate.drawn) compare(job, check as Program);
      // The gate's sums are read on the CPU before the swap: waited for without stalling in play.
      if (job.gate && !job.gate.measured) {
        if (!job.fence) { job.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!; gl.flush(); if (!sync) return give('more'); }
        if (!sync && gl.clientWaitSync(job.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return give('wait');
      }
      if (job.gate && !job.gate.measured) {
        const [w, h] = job.sizes[0], sums = new Float32Array(Math.ceil(w / 16) * Math.ceil(h / 16) * job.layers * 4);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.gate.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, sums); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        let sse = 0, alpha = 0, angle = 0;
        for (let i = 0; i < sums.length; i += 4) { sse += sums[i]; alpha += sums[i + 1]; angle += sums[i + 2]; }
        job.gate.measured = measured(sse, alpha, angle, w * h * job.layers);
        if (!passesQuality(job.kind, job.gate.measured)) {
          kept.set(t, { version: t.source.version, kind: job.kind, measured: job.gate.measured }); keptList.add(t);
          drop(t); return give('done');
        }
      }
      jobs.delete(t);
      renderer.resetState();
      swap(t, job);
      return finish();
    } catch (error) {
      console.warn('SILENCE: texture compression failed for ' + textureName(t) + '; it stays as it is.', error);
      drop(t); kept.set(t, { version: t.source.version, kind: kind ?? 'data', measured: { psnr: 0, alphaPsnr: 0, angle: 180 } });
      return give('done');
    }
  }

  /**
   * The textures under `root` still to be compressed (and not already handed out in the last minute). `quiet` (nothing
   * waiting in the warm-up queue) also closes the bitmaps of pictures whose every view here is compressed with blocks kept.
   */
  function pending(root: THREE.Object3D, quiet = false): THREE.Texture[] {
    const walk = scan(root, () => quiet);
    for (;;) { const next = walk.next(); if (next.done) return next.value; }
  }

  /** The same a slice at a time (core/time-slice.ts), for play: the walk through the whole scene took 10 ms in one frame. `each` is shown
   *  every texture on the way, with the material it was found on; `quiet` is asked at the end, when the bitmaps would be closed. */
  function* scan(root: THREE.Object3D, quiet: () => boolean, over: () => boolean = () => false, each?: (t: THREE.Texture, material: THREE.Material) => void): Generator<void, THREE.Texture[], void> {
    const found = new Set<THREE.Texture>(), seen = new Set<THREE.Material>(), images = new Map<unknown, Set<THREE.Texture>>(), now = clock();
    let of!: THREE.Material;
    const visit = (t: THREE.Texture) => {
      each?.(t, of);
      const views = images.get(t.source.data);
      if (views) views.add(t); else images.set(t.source.data, new Set([t]));
      if (broken || found.has(t) || sealed.has(t) || jobs.has(t) || now - (queued.get(t) ?? -Infinity) < 60000) return;
      if (!compressionKind(t) || kept.get(t)?.version === t.source.version) return;
      found.add(t); queued.set(t, now);
    };
    // A stack of its own instead of traverse(): it can stop anywhere, and what joins or leaves the scene meanwhile does it no harm.
    const stack = [root]; let step = 0;
    for (let o = stack.pop(); o; o = stack.pop()) {
      const mesh = o as THREE.Mesh, own = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      for (const m of mesh.customDepthMaterial ? [...own, mesh.customDepthMaterial] : own) if (!seen.has(m)) { seen.add(m); of = m; materialTextures(renderer, m, visit); }
      for (const child of o.children) stack.push(child);
      if ((++step & 15) === 0 && over()) yield;
    }
    collect();
    if (quiet() && !jobs.size) yield* close(images, over);
    return [...found];
  }

  /** By picture, not by source: two sources can hold one bitmap, and each must have blocks before it goes. One picture a step: freeing
   *  a 2048 bitmap takes the page's thread a good part of a millisecond, and a hundred at once were one 26 ms frame after every load. */
  function* close(images: Map<unknown, Set<THREE.Texture>>, over: () => boolean): Generator<void, void, void> {
    if (typeof ImageBitmap === 'undefined') return;
    for (const [bitmap, views] of images) {
      if (!(bitmap instanceof ImageBitmap) || ![...views].every(v => sealed.get(v)?.entry.blocks)) continue;
      const size = { width: bitmap.width, height: bitmap.height };
      // Every record of this picture (views out of the scene included) now stands for the blocks, not the bitmap.
      for (const [t, record] of sealed) if (record.entry.data === bitmap) views.add(t);
      for (const v of views) {
        const entry = sealed.get(v)!.entry;
        entry.data = size; v.source.data = size; closed.set(v.source, entry);
      }
      closedCount++; closedBytes += size.width * size.height * 4;
      bitmap.close();
      if (over()) yield;
    }
  }

  /** The context is gone: every GPU object here belonged to it, and every compressed texture must come back as its raw self. */
  function reset() {
    // Textures with their blocks kept need nothing: three.js uploads them again. The rest go back to their pictures.
    const lost = [...sealed].filter(([, record]) => !record.entry.blocks);
    again = [...new Set([...again, ...lost.map(([t]) => t), ...jobs.keys()])];
    for (const [t, record] of lost) {
      restore(t, record);
      // Images are kept, so three.js can upload them again. Texture arrays fill their own layers (texture-array.ts).
      if (!isArray(t)) t.source.dataReady = true;
      t.needsUpdate = true;
    }
    jobs.clear(); shared.clear(); harvest = []; gpu = undefined; broken = false;
    for (const [, record] of sealed) shared.set(record.signature, record.entry);
    for (const t of again) queued.delete(t);
  }
  const unhook = onContextLoss(renderer, { lost: reset });

  return {
    step, claim, pending, scan, reset,
    sealed: (t: THREE.Texture) => sealed.has(t),
    /** A job on `t` is under way (its raw upload is done: do not upload it again). */
    busy: (t: THREE.Texture) => jobs.has(t),
    /** The textures that had been compressed, or were being, when the context was lost: hand them to the warm-up queue again. */
    lost(): THREE.Texture[] { const list = again; again = []; return list; },
    /**
     * Compiles the encoders ahead, all at once: Direct3D takes 0.3 s for mode 6 and seconds for mode 4, each for flat
     * textures and for arrays, and side by side off the page's thread they are done while the island still loads.
     */
    prime() {
      if (broken || gl.isContextLost()) return;
      resources();
      for (const array of [false, true]) { program('six', array); program('four', array); program('compare', array); }
      renderer.resetState();
    },
    /** For the dev check and the report: what is compressed, and what missed the bar and stayed raw. */
    report() {
      const seen = new Set<Shared>(), compressed: { texture: THREE.Texture; name: string; kind: Kind; width: number; height: number; layers: number; levels: number; raw: number; bytes: number; measured?: Measured; blocks: boolean }[] = [];
      for (const [t, { entry }] of sealed) {
        if (seen.has(entry)) continue; seen.add(entry);
        const texels = entry.sizes.reduce((s, [w, h]) => s + w * h, 0) * entry.layers, bytes = entry.sizes.reduce((s, [w, h]) => s + blockBytes(w, h), 0) * entry.layers;
        compressed.push({ texture: t, name: textureName(t), kind: entry.kind, width: entry.sizes[0][0], height: entry.sizes[0][1], layers: entry.layers, levels: entry.sizes.length, raw: texels * 4, bytes, measured: entry.measured, blocks: !!entry.blocks });
      }
      const raw = [...keptList].map(t => ({ texture: t, name: textureName(t), ...kept.get(t)! }));
      return { compressed, raw, closed: { pictures: closedCount, bytes: closedBytes } };
    },
    dispose() {
      unhook();
      for (const t of [...jobs.keys()]) drop(t);
      for (const h of harvest) { gl.deleteBuffer(h.buffer); gl.deleteSync(h.fence); }
      harvest = [];
      for (const [t, record] of [...sealed]) if (!record.entry.blocks) restore(t, record);
      sealed.clear(); shared.clear();
      if (!gpu) return;
      for (const t of [gpu.block, gpu.sums]) gl.deleteTexture(t);
      gl.deleteRenderbuffer(gpu.depth); gl.deleteFramebuffer(gpu.fbo); gl.deleteFramebuffer(gpu.sumsFbo); gl.deleteVertexArray(gpu.vao);
      for (const p of gpu.programs.values()) { gl.deleteProgram(p.program); for (const s of p.shaders) gl.deleteShader(s); }
      gpu = undefined;
    },
  };
}
export type TextureCompressor = NonNullable<ReturnType<typeof createTextureCompressor>>;
