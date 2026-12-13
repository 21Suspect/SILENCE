import { GROUND_ALL, GROUND_BANK, GROUND_MOUNTAIN, GROUND_ROAD } from '../../sim/world/ground-features';

export const GROUND_FAR = 8;
export const FULL_GROUND = GROUND_ALL | GROUND_FAR;

/** Each tile keeps its own material and masks. The full program already draws the
 * bridge deck and can draw every other tile with per-material uniform branches.
 * The forest floor underfoot still gets a dedicated program without those branches. */
export function groundProgram(mask: number, compact: boolean) {
  if (mask === GROUND_ALL || (compact && mask !== 0)) return FULL_GROUND;
  return mask;
}

/** Enumerate exactly what gameplay can request, in the same order as the full set.
 * FULL_GROUND is part of the ordinary scene warm-up in both modes. */
export function groundSpecializations(compact: boolean) {
  const keys = new Set<number>();
  for (let features = 0; features <= GROUND_ALL; features++) for (const far of [false, true]) {
    const key = groundProgram(far ? features | GROUND_FAR : features, compact);
    if (key !== FULL_GROUND) keys.add(key);
  }
  return keys;
}

// Each mask can be absent, evaluated as usual, or gated by a uniform. The
// compiler still removes every feature from the fast forest-floor program.
const cuts: [feature: number, from: RegExp, off: string, guarded: string][] = [
  [GROUND_ROAD, /bool roadHere=roadFrame\(p,roadA,roadS,roadT\);/,
    'roadA=0.;roadS=0.;roadT=vec2(1.,0.);bool roadHere=false;',
    'if(uGroundFeatures.x>.5)roadHere=roadFrame(p,roadA,roadS,roadT);'],
  [GROUND_BANK, /float (bank=bedWeight\(vGroundPosition\);)/,
    'float bank=0.;', 'if(uGroundFeatures.y>.5)$1'],
  [GROUND_MOUNTAIN, /mz=mountainZone\(vGroundPosition\)[^;]*;/,
    'mz=0.;', 'if(uGroundFeatures.z>.5){$&}'],
  [GROUND_FAR, /float (distantBlend=smoothstep\(max\(uNearCoverage[^;]*;)/,
    'float distantBlend=0.;', 'if(uGroundFeatures.w>.5)$1'],
];

export function specializeGround(source: string, mask: number, compact: boolean) {
  const program = groundProgram(mask, compact), dynamic = compact && program === FULL_GROUND;
  const features = dynamic ? new Float32Array(cuts.map(([bit]) => mask & bit ? 1 : 0)) : undefined;
  let text = dynamic ? 'uniform vec4 uGroundFeatures;\n' + source : source;
  for (const [bit, from, off, guarded] of cuts) {
    if (!dynamic && (program & bit)) continue;
    const cut = text.replace(from, dynamic ? off + guarded : off);
    // A changed shader stays correct, at the cost of evaluating every mask.
    if (text === cut) return { text: source, missed: from };
    text = cut;
  }
  return { text, features };
}
