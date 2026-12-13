import type { Landing } from './capture-audio';
import { solidContact, type createCollisionWorld } from '../sim/world/collision';
import { surfaceAt } from '../sim/world/surface';

type World = Pick<ReturnType<typeof createCollisionWorld>, 'nearby'>;
type Point = { x: number; z: number; y?: number };

/** A tree, a boulder and masonry take the same body thud, with a small change
 * to its tail. Unknown vertical surfaces are solid, even in a grassy field. */
export function impactMaterial(tag = ''): Landing {
  if (/tree|stump|log|bark/i.test(tag)) return 'tree';
  if (/rock|stone|slab|concrete/i.test(tag)) return 'rock';
  if (/metal|steel|iron/i.test(tag)) return 'metal';
  return 'wood';
}

/** Only do this on impacts. A deck can be directly above water or trail.
 * Check the height of the actual contact before choosing its sound. */
export function landingMaterial(world: World, indoors: boolean, at: Point): Landing {
  const { x, y, z } = at;
  if (y !== undefined) {
    let best = .13, tag: string | undefined;
    for (const c of world.nearby(x,z,.1)) {
      if (!c.tag || c.tag.startsWith('creature') || solidContact(c,x,z,.1).depth<=0) continue;
      const top=c.surfaceHeight ? c.surfaceHeight(x,z) : c.maxY;
      if (top === undefined || Math.abs(y-top)>=best) continue;
      best=Math.abs(y-top);
      tag=c.tag;
    }
    if (tag) return impactMaterial(tag);
  }
  return indoors ? 'wood' : surfaceAt(x,z);
}
