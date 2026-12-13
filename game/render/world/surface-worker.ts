import type { SurfaceName } from './surface-pairs';

/** The scans are data. Avoid colour conversion and keep roughness independent
 * of the three normal channels when the browser materialises the bitmap. */
const decode = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;

async function build(name: SurfaceName) {
  const canvas = new OffscreenCanvas(1024, 1024);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw Error('Surface canvas unavailable');
  const read = async (suffix: 'normal' | 'rough') => {
    const response = await fetch(`/textures/${name}-${suffix}.jpg`);
    if (!response.ok) throw Error('Surface scan unavailable');
    const bitmap = await createImageBitmap(await response.blob(), decode);
    try {
      if (bitmap.width !== canvas.width || bitmap.height !== canvas.height) throw Error('Surface scan size changed');
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    } finally { bitmap.close(); }
  };
  const normal = await read('normal'), rough = await read('rough');
  for (let i = 0; i < normal.data.length; i += 4) normal.data[i + 3] = rough.data[i];
  return createImageBitmap(normal, { ...decode, imageOrientation: 'flipY' });
}

self.onmessage = async ({ data }: MessageEvent<SurfaceName[]>) => {
  for (const name of data) {
    try {
      const image = await build(name);
      self.postMessage({ name, image }, { transfer: [image] });
    } catch { self.postMessage({ name }); }
  }
};
