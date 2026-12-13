import { coastDistance, lakeDistance } from '../../sim/world/coastal-geography';

const COAST_GUARD=Math.hypot(1,2.5)*(12+8+8+1);

// Near, the sea has 26 x 21 m cells. Further out the same grid spans 32 km.
export function seaCoordinate(t:number) {
  const offset=t*2-1,q=Math.abs(offset);
  return Math.sign(offset)*(q<.8?q/.8*850:850+15150*((q-.8)/.2)**2);
}

/** Reject projected water under the island before either the opaque-depth lookup
 * or the visibility query. Keep a wide guard round every mouth and shore.
 * See coastal-geography.ts for the slopes and the joins used in these bounds. */
export function dryWaterCell(sea:boolean,x0:number,z0:number,x1:number,z1:number) {
  const dx=(x1-x0)*.5,dz=(z1-z0)*.5,x=x0+dx,z=z0+dz;
  if(!sea){
    // Each ellipse has gradient at most 1.11, the two ripples add <.5, and
    // the joins interpolate the gradients. The river can affect the last 14 m.
    return lakeDistance(x,z)>15+2*Math.hypot(dx,dz);
  }
  if(dx>15||dz>15)return false;
  // Each shore curve's absolute slope is below 2.5. Its unscaled distance
  // can decrease by at most 2.5 * max(dx,dz) + max(dx,dz) from centre to
  // corner. Divide by the largest normal length, allow two 8 m fillets and
  // keep every point up to 12 m inland (the sea fragment shader's margin).
  return coastDistance(x,z)>3.5*Math.max(dx,dz)+COAST_GUARD;
}
