import type * as THREE from 'three';
import { onContextLoss } from './context-loss';

/**
 * GPU time by EXT_disjoint_timer_query_webgl2, for the performance overlay and the automatic quality (core/auto-quality.ts).
 * WebGL allows one TIME_ELAPSED query open at a time, so this asks first and stands aside for anyone else's (dev/perf-probe.ts,
 * atmosphere.ts measure). Results are polled, never waited for: they arrive a few frames late. Without the extension (Safari,
 * Firefox) it does nothing and `available` is false.
 */
type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

export function createGpuTimer(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const find = () => gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  let ext = find(), active: WebGLQuery | undefined;
  const pending: WebGLQuery[] = [], spare: WebGLQuery[] = [];
  // Queries belong to the context they were made in, and an extension has to be asked for again on the new one.
  const unhook = onContextLoss(renderer, {
    lost: () => { active = undefined; pending.length = spare.length = 0; },
    restored: () => { ext = find(); },
  });
  const end = () => {
    if (!active || !ext) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(active); active = undefined;
  };
  return {
    get available() { return !!ext; },
    /** Just before the frame's drawing. */
    begin() {
      if (!ext || active || pending.length > 8 || gl.isContextLost() || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return;
      active = spare.pop() ?? gl.createQuery() ?? undefined;
      if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    },
    /** Just after it; nothing if `begin` opened none. */
    end,
    /** Hands over, in milliseconds, whatever has come back since the last call. */
    poll(result: (ms: number) => void) {
      while (ext && pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const query = pending.shift()!;
        // Disjoint: the clock jumped (a power state change), and the number means nothing.
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) result(Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6);
        spare.push(query);
      }
    },
    dispose() {
      unhook(); end();
      for (const query of [...pending.splice(0), ...spare.splice(0)]) gl.deleteQuery(query);
    },
  };
}
export type GpuTimer = ReturnType<typeof createGpuTimer>;
