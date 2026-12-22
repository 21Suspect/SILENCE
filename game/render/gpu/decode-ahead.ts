import type * as THREE from 'three';
import { perfOn } from '../../core/perf-flags';

/**
 * Pictures that came as <img> elements (the TextureLoader's) are decoded again, on the page's thread, at the moment WebGL takes
 * them: with no premultiplying and no colour conversion, as three.js asks, the browser's own decoded copy is of no use (52 ms for
 * a 2048 x 4096 JPEG, and img.decode() beforehand changes nothing: 2.5 s of a 15 s start-up, seed 7741). createImageBitmap with
 * the same settings decodes off the thread and gives the same texels (read back byte for byte: JPEG, WebP and PNG, flipped and
 * not), so the warm-up queue decodes a few pictures ahead and hands those to WebGL instead. The texture keeps its <img>: only the
 * upload sees the bitmap, so anything that later reads or re-uploads it finds what it did before.
 */
export function createDecodeAhead(limit = 8) {
  // Chromium only, where it was checked: WebGL ignores its flip and premultiply settings for a bitmap, so the bitmap has to be made
  // exactly as the upload would have been, and browsers have differed on that.
  const usable = perfOn('decodeAhead') && typeof createImageBitmap === 'function' && typeof navigator !== 'undefined' && /Chrome\//.test(navigator.userAgent);
  type Job = { bitmap?: ImageBitmap; done: boolean };
  const jobs = new Map<THREE.Texture, Job>(), waiting = new Set<THREE.Texture>();
  const picture = (t: THREE.Texture) => {
    const image = t.image as HTMLImageElement | undefined;
    return usable && typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0 ? image : undefined;
  };
  function start(t: THREE.Texture, image: HTMLImageElement) {
    const job: Job = { done: false };
    jobs.set(t, job);
    createImageBitmap(image, { imageOrientation: t.flipY ? 'flipY' : 'from-image', premultiplyAlpha: t.premultiplyAlpha ? 'premultiply' : 'none', colorSpaceConversion: 'none' })
      .then(bitmap => { job.bitmap = bitmap; job.done = true; if (jobs.get(t) !== job) bitmap.close(); }, () => { job.done = true; });
  }
  // Only `limit` pictures are held decoded at once: 16 MB each at 2048 square.
  const pump = () => {
    for (const t of waiting) {
      if (jobs.size >= limit) return;
      waiting.delete(t);
      const image = picture(t);
      if (image && !jobs.has(t)) start(t, image);
    }
  };
  return {
    /** These are about to be uploaded, in this order: start on their pictures. */
    want(textures: Iterable<THREE.Texture>) { for (const t of textures) if (picture(t)) waiting.add(t); pump(); },
    /** False while the texture's picture is still being decoded (it is started here if nothing asked for it before). */
    ready(t: THREE.Texture) {
      const image = picture(t);
      if (!image) return true;
      const job = jobs.get(t);
      if (job) return job.done;
      waiting.delete(t); start(t, image);
      return false;
    },
    /** Runs `upload` with the texture's decoded picture in place of its <img>, if there is one, and lets the picture go. */
    upload(t: THREE.Texture, upload: () => void) {
      const job = jobs.get(t), image = t.image as unknown;
      jobs.delete(t); waiting.delete(t);
      try {
        if (job?.bitmap) t.source.data = job.bitmap;
        upload();
      } finally {
        t.source.data = image;
        job?.bitmap?.close();
        pump();
      }
    },
    /** The texture turned out to need no upload (its picture is on the GPU already): its place goes to the next one. */
    drop(t: THREE.Texture) { jobs.get(t)?.bitmap?.close(); jobs.delete(t); waiting.delete(t); pump(); },
    /** Lets every picture still held go. */
    clear() { for (const job of jobs.values()) job.bitmap?.close(); jobs.clear(); waiting.clear(); },
  };
}
export type DecodeAhead = ReturnType<typeof createDecodeAhead>;
