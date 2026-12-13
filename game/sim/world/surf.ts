// The shore sound follows the sea's long swell. Short ripples vary locally.
export const SURF_RATE=1.36; // radians/s
export const CROSS_SWELL={x:.13,z:-.09,rate:.39,depth:.67,variation:.83} as const;

/** Crest strength at the wet edge. Average the ripples over each audible stretch of beach. */
export function surfAtWaterline(x:number,z:number,elapsed:number) {
  const c=CROSS_SWELL;
  return .5+.5*Math.sin(elapsed*SURF_RATE+c.depth*Math.sin(x*c.x+z*c.z+elapsed*c.rate)+c.variation*.5);
}
