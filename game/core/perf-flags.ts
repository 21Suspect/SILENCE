/**
 * Dev-only A/B switches for the performance pass. Every optimisation that can be toggled at run time asks `perfOn(name)`
 * at the point where it decides. `?perf-baseline` turns them all off (the behaviour from before the pass) and
 * `__SILENCE__.perf.disable(name)` / `.enable(name)` flip one at a time, so before and after can be measured in the same
 * build, in the same session, on the same tree. In a production build `import.meta.env.DEV` is false and every call is
 * a constant `true`: the switches cost nothing and cannot be reached.
 */
const dev = typeof import.meta !== 'undefined' && !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
/** True in the dev server and false in a production build (the same test the switches use). */
export const devBuild = dev;
const search = dev && typeof location !== 'undefined' ? new URLSearchParams(location.search) : undefined;
const baseline = !!search?.has('perf-baseline');
/** `?perf-off=a,b` starts with just those switched off: for switches read once while the world is built, which flipping later cannot reach. */
const off = new Set<string>(search?.get('perf-off')?.split(',').filter(Boolean) ?? []);

export const perfOn = (name: string) => !dev || (!baseline && !off.has(name));
export const perfSwitches = {
  /** Names that have been asked about so far, with whether each is on. */
  list: () => ({ baseline, off: [...off] }),
  disable: (name: string) => { off.add(name); },
  enable: (name: string) => { off.delete(name); },
  enableAll: () => { off.clear(); },
};
