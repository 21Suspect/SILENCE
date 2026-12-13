import { branchPresence, branchX, BRANCHES, riverX, type RiverBranch } from '../sim/world/world-noise';
import { riverPresence } from '../sim/world/world';
import { WORLD_V2 } from '../sim/world/world-flags';

/** The nearest flowing channel. Use the same centre lines, narrow braids and dry
 * tributary heads as the terrain. The closest part of a bend can be well upriver. */
export function streamPoint(x: number, z: number, branches: RiverBranch[] = WORLD_V2 ? BRANCHES : []) {
  let bestX = riverX(z), bestZ = z, distance = Infinity, gain = 0;
  function consider(branch?: RiverBranch) {
    const center = branch ? (t: number) => branchX(branch,t) : riverX;
    let q = branch ? Math.max(branch.z0,Math.min(branch.z1,z)) : z;
    if (Math.abs(q-z)>70 || Math.abs(center(q)-x)>175) return;
    for (let i=0; i<3; i++) {
      const slope = (center(q+.1)-center(q-.1))/.2;
      const along = ((center(q)-x)*slope+q-z)/(1+slope*slope);
      q -= Math.max(-12,Math.min(12,along));
      if (branch) q = Math.max(branch.z0,Math.min(branch.z1,q));
    }
    const presence = riverPresence(q)*(branch ? branchPresence(branch,q) : 1);
    const px = center(q), d = Math.hypot(px-x,q-z);
    const level = Math.exp(-d/11)*presence*(branch ? .81 : 1);
    if (level > gain) { gain = level; bestX = px; bestZ = q; distance = d; }
  }
  consider();
  for (const branch of branches) consider(branch);
  return {x:bestX,z:bestZ,distance,gain};
}
