import * as THREE from 'three';
import { materialTextures, textureName, QUALITY, type TextureCompressor } from '../render/gpu/texture-compressor';
import { VERTEX } from '../render/gpu/texture-encoder-glsl';

/**
 * Dev only (`await __SILENCE__.perf.textureCheck()`): samples every compressed texture through the GPU's own BC7 decoder and
 * compares level 0 with its image, uploaded raw again for the comparison and deleted at once (texture arrays re-fetch their
 * layers; a picture whose bitmap is closed cannot be compared, so run with `?perf-off=textureRelease` to check them all). Cutouts also get the share of texels passing their cutoff at each mip level. The memory totals count every
 * texture the scene's materials and shader uniforms hold, once per GPU object.
 */
const COMPARE = (array: boolean) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D uReference;
uniform ${array ? 'sampler2DArray' : 'sampler2D'} uDecoded;
uniform ivec2 uSize;
uniform int uLayer;
uniform bool uSrgb;
out vec4 o;
vec3 stored(vec3 c){ return uSrgb ? mix(c * 12.92, 1.055 * pow(c, vec3(.41666667)) - .055, step(vec3(.0031308), c)) : c; }
void main(){
  ivec2 base = ivec2(gl_FragCoord.xy) * 16;
  vec4 sum = vec4(0.);
  for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) {
    ivec2 p = base + ivec2(x, y);
    if (p.x >= uSize.x || p.y >= uSize.y) continue;
    vec4 a = texelFetch(uReference, p, 0), b = texelFetch(uDecoded, ${array ? 'ivec3(p, uLayer)' : 'p'}, 0);
    a.rgb = stored(a.rgb) * 255.; b.rgb = stored(b.rgb) * 255.; a.a *= 255.; b.a *= 255.;
    vec3 d = a.rgb - b.rgb;
    float angle = acos(clamp(dot(normalize(a.rgb / 127.5 - 1.), normalize(b.rgb / 127.5 - 1.)), -1., 1.));
    sum += vec4(dot(d, d), (a.a - b.a) * (a.a - b.a), angle, 1.);
  }
  o = sum;
}`;
/** One level of a texture drawn texel for texel, for counting on the CPU. */
const COPY = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform int uLevel;
out vec4 o;
void main(){ o = texelFetch(uSource, ivec2(gl_FragCoord.xy), uLevel); }`;

type Row = {
  name: string; kind: string; size: string; rawMiB: number; MiB: number;
  psnr?: number; alphaPsnr?: number; angle?: number; pass?: boolean; coverage?: number[]; stayedRaw?: boolean; closed?: boolean;
};
const MIB = 1048576;
const round = (v: number, d = 2) => Number.isFinite(v) ? +v.toFixed(d) : v;

export async function checkTextures(renderer: THREE.WebGLRenderer, scene: THREE.Scene, compressor: TextureCompressor | undefined, options: { limit?: number } = {}) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const report = compressor?.report() ?? { compressed: [], raw: [], closed: undefined };
  const programs = new Map<string, WebGLProgram>();
  const program = (name: string, fragment: string) => {
    let p = programs.get(name);
    if (!p) {
      p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(p, s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? name);
      }
      gl.linkProgram(p);
      programs.set(name, p);
    }
    return p;
  };
  const fbo = gl.createFramebuffer()!, vao = gl.createVertexArray()!;
  const target = (format: number, w: number, h: number) => {
    const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h); return t;
  };
  const prepare = (w: number, h: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h); gl.bindVertexArray(vao);
    for (const off of [gl.BLEND, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.DEPTH_TEST]) gl.disable(off);
    gl.colorMask(true, true, true, true);
  };
  /** The share of level `level`'s green channel that passes `cutoff`. */
  function share(texture: WebGLTexture, level: number, w: number, h: number, cutoff: number) {
    const out = target(gl.RGBA8, w, h);
    prepare(w, h);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
    const p = program('copy', COPY);
    gl.useProgram(p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(p, 'uSource'), 0); gl.uniform1i(gl.getUniformLocation(p, 'uLevel'), level);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.deleteTexture(out);
    let n = 0;
    for (let i = 1; i < pixels.length; i += 4) if (pixels[i] >= cutoff * 255) n++;
    return n / (w * h);
  }

  const rows: Row[] = [];
  for (const entry of report.compressed.slice(0, options.limit)) {
    const t = entry.texture, array = !!(t as THREE.DataArrayTexture).isDataArrayTexture, srgb = t.colorSpace === THREE.SRGBColorSpace;
    const decoded = (renderer.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!decoded) continue;
    const { width, height } = entry;
    if (!array && !(t.image instanceof HTMLImageElement || t.image instanceof ImageBitmap && t.image.width > 0)) {
      rows.push({ name: textureName(t), kind: entry.kind, size: `${width}x${height}`, rawMiB: round(entry.raw / MIB), MiB: round(entry.bytes / MIB), closed: true });
      continue;
    }
    const urls = t.userData.urls as string[] | undefined;
    let sse = 0, alpha = 0, angle = 0, texels = 0, coverage: number[] | undefined;
    for (let layer = 0; layer < entry.layers; layer++) {
      let image = t.image as TexImageSource, bitmap: ImageBitmap | undefined;
      if (array) {
        bitmap = await createImageBitmap(await (await fetch(urls![layer])).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        image = bitmap;
      }
      const reference = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, reference);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !array && t.flipY); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texStorage2D(gl.TEXTURE_2D, 1, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, width, height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      bitmap?.close();
      const w = Math.ceil(width / 16), h = Math.ceil(height / 16), sums = target(gl.RGBA32F, w, h);
      prepare(w, h);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sums, 0);
      const p = program(array ? 'array' : 'flat', COMPARE(array));
      gl.useProgram(p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, reference);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, decoded);
      gl.uniform1i(gl.getUniformLocation(p, 'uReference'), 0); gl.uniform1i(gl.getUniformLocation(p, 'uDecoded'), 1);
      gl.uniform2i(gl.getUniformLocation(p, 'uSize'), width, height); gl.uniform1i(gl.getUniformLocation(p, 'uLayer'), layer);
      gl.uniform1i(gl.getUniformLocation(p, 'uSrgb'), srgb ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = new Float32Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
      for (let i = 0; i < out.length; i += 4) { sse += out[i]; alpha += out[i + 1]; angle += out[i + 2]; texels += out[i + 3]; }
      gl.deleteTexture(sums);
      const cutoff = t.userData.cutout as number | undefined;
      if (cutoff && !array) coverage = [share(reference, 0, width, height, cutoff), ...Array.from({ length: Math.min(6, entry.levels - 1) }, (_, l) => share(decoded, l + 1, width >> (l + 1), height >> (l + 1), cutoff))].map(v => round(v, 3));
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); gl.activeTexture(gl.TEXTURE0);
      gl.deleteTexture(reference);
    }
    renderer.resetState();
    const db = (mse: number) => mse > 0 ? 10 * Math.log10(255 * 255 / mse) : Infinity;
    const psnr = db(sse / (texels * 3)), alphaPsnr = db(alpha / texels), degrees = angle / texels * 180 / Math.PI;
    rows.push({ name: textureName(t), kind: entry.kind, size: `${width}x${height}${array ? `x${entry.layers}` : ''}`, rawMiB: round(entry.raw / MIB), MiB: round(entry.bytes / MIB),
      psnr: round(psnr), alphaPsnr: round(alphaPsnr), ...(entry.kind === 'normal' ? { angle: round(degrees) } : {}),
      pass: entry.kind === 'normal' ? degrees <= QUALITY.angle : psnr >= QUALITY.psnr, coverage });
    await new Promise(resolve => setTimeout(resolve));
  }
  gl.deleteFramebuffer(fbo); gl.deleteVertexArray(vao);
  for (const p of programs.values()) gl.deleteProgram(p);
  renderer.resetState();
  for (const kept of report.raw) {
    const image = kept.texture.image as { width: number; height: number };
    rows.push({ name: kept.name, kind: kept.kind, size: `${image.width}x${image.height}`, rawMiB: round(image.width * image.height * 4 * 4 / 3 / MIB), MiB: round(image.width * image.height * 4 * 4 / 3 / MIB),
      psnr: round(kept.measured.psnr), alphaPsnr: round(kept.measured.alphaPsnr), angle: kept.kind === 'normal' ? round(kept.measured.angle) : undefined, stayedRaw: true });
  }
  return { rows, memory: textureMemory(renderer, scene), closed: report.closed ?? { pictures: 0, bytes: 0 } };
}

/** MiB of every texture the scene holds, once per GPU object, as it is now and as it was before compression. */
export function textureMemory(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  const materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>(), objects = new Set<unknown>();
  scene.traverse(o => { const m = (o as THREE.Mesh).material; if (m) for (const material of Array.isArray(m) ? m : [m]) materials.add(material); });
  for (const m of materials) materialTextures(renderer, m, t => textures.add(t));
  if (scene.environment) textures.add(scene.environment);
  const total = { images: 0, imagesRaw: 0, renderTargets: 0, compressed: 0, rawImages: 0 };
  for (const t of textures) {
    const object = (renderer.properties.get(t) as { __webglTexture?: unknown }).__webglTexture;
    if (!object || objects.has(object)) continue;
    objects.add(object);
    const image = t.image as { width?: number; height?: number; depth?: number } | undefined;
    if (!image?.width) continue;
    const packed = !!(t as THREE.CompressedTexture).isCompressedTexture;
    const wide = t.type === THREE.FloatType ? 16 : t.type === THREE.HalfFloatType ? 8 : t.format === THREE.RedFormat ? 1 : 4;
    const mipped = t.generateMipmaps || (packed && (t.mipmaps?.length ?? 0) > 1);
    const texels = image.width * image.height! * (image.depth || 1) * (mipped ? 4 / 3 : 1) / MIB;
    if (t.isRenderTargetTexture || (t as THREE.DepthTexture).isDepthTexture) { total.renderTargets += texels * wide; continue; }
    total.images += texels * (packed ? 1 : wide); total.imagesRaw += texels * wide;
    if (packed) total.compressed++; else total.rawImages++;
  }
  return Object.fromEntries(Object.entries(total).map(([k, v]) => [k, round(v, 1)])) as typeof total;
}
