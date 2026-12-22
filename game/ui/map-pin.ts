/**
 * The player's own pin on the paper map (island-map.ts): a click or a tap on the sheet drops it, one on the pin lifts it, and a
 * drag (the map pans) is never either. No DOM here, so the choosing is tested alone.
 */
export type Pin = { x: number; z: number };

/** A press that travels further than this, in screen pixels, is a drag. */
export const DRAG_SLOP = 6;
/** How close a press must land to the pin, in screen pixels, to lift it: a fingertip is wider than a mouse pointer. */
export const PIN_REACH = 14, PIN_TOUCH_REACH = 22;

/**
 * Follows one press from down to up. A second finger (a pinch) or a long enough travel spoils it; coming back does not mend it.
 * A primary pointer always starts afresh, so a release that was lost off the sheet cannot spoil every press after it.
 */
export function createPressTracker(slop = DRAG_SLOP) {
  let id: number | undefined, x = 0, y = 0, still = false;
  return {
    down(pointer: number, px: number, py: number, primary = true) {
      if (!primary) { still = false; return; }
      id = pointer; x = px; y = py; still = true;
    },
    move(pointer: number, px: number, py: number) { if (pointer === id && Math.hypot(px - x, py - y) > slop) still = false; },
    /** True when the press that just ended was a click. */
    up(pointer: number, px: number, py: number) {
      if (pointer !== id) return false;
      this.move(pointer, px, py); id = undefined;
      return still;
    },
    cancel() { id = undefined; still = false; },
  };
}

/** What the pin becomes after a click at `at`, `distance` screen pixels from where the pin is drawn (if there is one). */
export function placePin(pin: Pin | undefined, at: Pin, distance: number | undefined, reach = PIN_REACH): Pin | undefined {
  return pin && distance !== undefined && distance <= reach ? undefined : { x: at.x, z: at.z };
}
