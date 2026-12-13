import { rawHeight } from '../../sim/world/world';
import { gridHeights, horizonAngles } from './terrain-horizon';

export type HorizonGrid = {
  heights: Float32Array; n: number; step: number; x0: number;
  a: Uint8Array; b: Uint8Array;
};

/** PlaneGeometry rotated onto XZ runs from the south-west corner, one row at a
 * time. Round heights to vertex precision before any sky or shadow calculation. */
export function buildHorizonGrid(n: number, step: number, x0: number, sample = rawHeight): HorizonGrid {
  const count = n * n, heights = new Float32Array(count), positions = new Float32Array(count * 3);
  for (let row = 0, i = 0; row < n; row++) for (let col = 0; col < n; col++, i++) {
    const x = Math.fround(x0 + col * step), z = Math.fround(x0 + row * step);
    positions[i * 3] = x;
    positions[i * 3 + 1] = heights[i] = sample(x, z);
    positions[i * 3 + 2] = z;
  }
  const angles = horizonAngles(positions, count, gridHeights(heights, n, step, x0, x0), step, 480);
  const a = new Uint8Array(count * 4), b = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) for (let k = 0; k < 4; k++) {
    a[i * 4 + k] = angles[i * 8 + k];
    b[i * 4 + k] = angles[i * 8 + 4 + k];
  }
  return { heights, n, step, x0, a, b };
}

/** Hold the loading manager's item until the data has reached every consumer.
 * The worker may be blocked by the browser or fail during import. Fall back to
 * the same builder in that case, and ignore messages queued before disposal. */
export function requestHorizonGrid(n: number, step: number, x0: number, start: () => Worker | undefined,
  apply: (data: HorizonGrid) => void, finish: () => void) {
  let worker: Worker | undefined, closed = false, timeout: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    worker?.terminate();
    worker = undefined;
    finish();
  };
  const receive = (grid?: HorizonGrid) => {
    if (closed) return;
    try { apply(grid ?? buildHorizonGrid(n, step, x0)); }
    finally { cancel(); }
  };
  try {
    worker = start();
    if (worker) {
      worker.onmessage = ({ data }: MessageEvent<HorizonGrid>) => {
        const valid = data?.n === n && data.x0 === x0 && data.step === step && data.heights?.length === n * n
          && data.a?.length === n * n * 4 && data.b?.length === n * n * 4;
        receive(valid ? data : undefined);
      };
      worker.onerror = event => { event.preventDefault(); receive(); };
      worker.onmessageerror = () => receive();
      timeout = setTimeout(() => receive(), 60000);
      worker.postMessage({ kind: 'horizon', n, step, x0 });
      return cancel;
    }
  } catch { /* The same local path also serves browsers without workers. */ }
  receive();
  return cancel;
}
