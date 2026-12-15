type Position = { x: number; y: number; z: number };
export const PEBBLE_CAPACITY = 3;
export const PEBBLE_COOLDOWN = .65;

/** The impact is a single sound at the point of contact. Substeps keep it on this side of a closed door. */
export function createPebble(solid: (p: Position) => boolean) {
  const pos = { x: 0, y: 0, z: 0 }, velocity = { ...pos };
  let cooling = 0, flying = false, age = 0;
  return {
    get pos() { return pos; },
    get cooling() { return cooling; },
    get flying() { return flying; },
    toss(eye: Position, direction: Position) {
      if (cooling > 0 || flying) return false;
      pos.x = eye.x; pos.y = eye.y - .12; pos.z = eye.z;
      velocity.x = 13 * direction.x; velocity.y = 13 * direction.y + 4; velocity.z = 13 * direction.z;
      age = 0; flying = true;
      return true;
    },
    update(dt: number) {
      cooling = Math.max(0, cooling - dt);
      if (!flying || dt <= 0) return;
      const n = Math.ceil(dt * 220), step = dt / n;
      for (let i = 0; i < n; i++) {
        const { x, y, z } = pos;
        pos.x += velocity.x * step; pos.y += (velocity.y - 4.905 * step) * step; pos.z += velocity.z * step;
        velocity.y -= 9.81 * step; age += step;
        if (solid(pos) || age >= 4) {
          flying = false; cooling = PEBBLE_COOLDOWN; pos.x = x; pos.y = y; pos.z = z;
          return { ...pos };
        }
      }
    },
    reset() { cooling = 0; flying = false; },
  };
}
