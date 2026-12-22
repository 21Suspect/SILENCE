/**
 * The compass strip at the top of the view: ticks and the eight points sliding past a centre mark, as in a viewfinder, and the
 * player's own pin (map-pin.ts) with how far it is. It shows north and that pin and nothing else, so it can never give away
 * anything the crew has not found. Styled in silence.css.
 */

/** North is -z and east +x, as the paper map draws it (map-shapes.ts) and the guide's words mean it. */
export const NORTH = { x: 0, z: -1 } as const;
const turn = (degrees: number) => ((degrees % 360) + 360) % 360;
/** The compass bearing of a step over the ground, degrees clockwise from north. */
export const bearingTo = (dx: number, dz: number) => turn(Math.atan2(dx * -NORTH.z + dz * NORTH.x, dx * NORTH.x + dz * NORTH.z) * 180 / Math.PI);
/** Which way the camera faces: yaw 0 looks toward -z and grows anticlockwise seen from above. */
export const headingOfYaw = (yaw: number) => bearingTo(-Math.sin(yaw), -Math.cos(yaw));
/** How far to the right (positive) or left of the heading a bearing lies, in (-180, 180]. */
export const relativeBearing = (bearing: number, heading: number) => { const d = turn(bearing - heading); return d > 180 ? d - 360 : d; };
export const rangeText = (metres: number) => metres < 8 ? 'HERE' : metres < 995 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;

/** Degrees of the horizon the strip shows. */
export const SPAN = 150;
/** The track runs a quarter turn past both ends of the circle, so there is always a full strip either side of the heading. */
const FROM = -90, TO = 450;
/** It stays this long, ms, after the walker last moved or looked about. */
const LINGER = 2500, WALKING = .35, LOOKING = 25;
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export type CompassFrame = {
  /** Milliseconds, any steady clock. */
  now: number;
  /** False while paused, loading, reading, taken or in a menu: gone at once. */
  allowed: boolean;
  x: number; z: number; yaw: number;
  pin?: { x: number; z: number };
};
export type CompassOptions = { enabled?: () => boolean; reducedMotion?: () => boolean };

export function createCompassStrip(container: HTMLElement, options: CompassOptions = {}) {
  const doc = container.ownerDocument;
  const make = (className: string, parent: HTMLElement) => { const el = doc.createElement('div'); el.className = className; parent.appendChild(el); return el; };
  const el = make('sl-compass', container), view = make('sl-compass-view', el), track = make('sl-compass-track', view);
  make('sl-compass-index', el);
  const marker = make('sl-compass-pin', el), range = make('sl-compass-range', el);
  el.setAttribute('aria-hidden', 'true');
  track.style.width = `${(TO - FROM) / SPAN * 100}%`;
  for (let degrees = FROM; degrees <= TO; degrees += 15) {
    const point = degrees % 45 === 0 ? POINTS[turn(degrees) / 45] : '';
    const tick = make(point ? point.length === 1 ? 'sl-compass-tick sl-main' : 'sl-compass-tick sl-half' : 'sl-compass-tick', track);
    tick.style.left = `${((degrees - FROM) / (TO - FROM) * 100).toFixed(4)}%`;
    if (point) tick.textContent = point;
  }

  // What the DOM holds, so a frame that changes nothing writes nothing.
  let opacity = '0', transition = '', slide = '', markerShown = false, markerAt = '', markerSide = '', rangeShown = '';
  let lastNow: number | undefined, lastX = 0, lastZ = 0, lastHeading = 0, looked = 0, stirred = -Infinity;
  marker.style.display = 'none';

  function update({ now, allowed, x, z, yaw, pin }: CompassFrame) {
    const heading = headingOfYaw(yaw);
    if (lastNow !== undefined) {
      const dt = Math.min(.25, Math.max(0, (now - lastNow) / 1000));
      if (dt > 0 && Math.hypot(x - lastX, z - lastZ) / dt > WALKING) stirred = now;
      // A deliberate look about counts too; small glances and a mouse's drift fade away.
      looked = looked * Math.exp(-dt) + Math.abs(relativeBearing(heading, lastHeading));
      if (looked > LOOKING) stirred = now;
    }
    lastNow = now; lastX = x; lastZ = z; lastHeading = heading;
    const shown = (options.enabled?.() ?? true) && allowed && (!!pin || now - stirred < LINGER);
    // Going behind a menu is immediate; so is every change when motion is to be reduced.
    const nextTransition = !allowed || options.reducedMotion?.() ? 'none' : '';
    if (nextTransition !== transition) { transition = nextTransition; el.style.transition = transition; }
    const nextOpacity = shown ? '1' : '0';
    if (nextOpacity !== opacity) { opacity = nextOpacity; el.style.opacity = opacity; }
    if (!shown) return;
    const nextSlide = `translateX(${(-(heading - FROM - SPAN / 2) / (TO - FROM) * 100).toFixed(3)}%)`;
    if (nextSlide !== slide) { slide = nextSlide; track.style.transform = slide; }
    if (!!pin !== markerShown) { markerShown = !!pin; marker.style.display = pin ? '' : 'none'; }
    let words = '';
    if (pin) {
      const distance = Math.hypot(pin.x - x, pin.z - z);
      // Standing on it there is no bearing to speak of: the mark waits in the middle.
      const off = distance < 8 ? 0 : relativeBearing(bearingTo(pin.x - x, pin.z - z), heading), edge = SPAN / 2 - 4;
      const side = off > edge ? 'sl-right' : off < -edge ? 'sl-left' : '';
      const at = `${(50 + Math.max(-edge, Math.min(edge, off)) / SPAN * 100).toFixed(1)}%`;
      if (at !== markerAt) { markerAt = at; marker.style.left = at; }
      if (side !== markerSide) { markerSide = side; marker.className = side ? `sl-compass-pin ${side}` : 'sl-compass-pin'; }
      words = rangeText(distance);
    }
    if (words !== rangeShown) { rangeShown = words; range.textContent = words; }
  }

  return { update, get shown() { return opacity === '1'; }, dispose() { el.remove(); } };
}
export type CompassStrip = ReturnType<typeof createCompassStrip>;
