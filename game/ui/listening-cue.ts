import type { CreatureCue } from '../audio/audio';

const label: Record<CreatureCue, string> = {
  branch: 'Branch snapped', clicks: 'Clicks', call: 'Call', knock_trunk: 'Knocking',
  scratch: 'Scratching', warning: 'Sharp intake', step: 'Footfalls',
  screech: 'Screech', hiss: 'Hiss', crash: 'Door splintering',
};

/** A short caption for a sound the mixer played. Remember the direction at that instant.
 * The Listener can move on silently. Neither it nor a new camera angle steers the words. */
export function createListeningCue() {
  let text = '', left = 0, feetIn = 0;
  return {
    sound(kind: CreatureCue, dx: number, dz: number, yaw: number) {
      if (kind === 'step' && (feetIn > 0 || left > 0)) return;
      const distance = Math.hypot(dx, dz);
      if (distance > (kind === 'call' ? 950 : kind === 'step' ? 22 : 38)) return;
      const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      const front = -(dx * Math.sin(yaw) + dz * Math.cos(yaw));
      const where = distance < .75 ? 'close' : front < -.6 * distance ? 'behind' :
        Math.abs(side) < .52 * distance ? 'ahead' : side < 0 ? 'left' : 'right';
      text = (kind === 'call' && distance > 100 ? 'Distant call' : label[kind]) + ' · ' + where;
      left = kind === 'step' ? .92 : 1.48;
      feetIn = 3.2;
    },
    tick(dt: number, enabled: boolean) {
      if (!enabled) left = feetIn = 0;
      left -= dt; feetIn -= dt;
      return left > 0 ? text : '';
    },
  };
}
