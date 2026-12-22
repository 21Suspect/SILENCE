/**
 * Keeping the browser from getting between the player and the game: the raw mouse lock, and two guards against Ctrl+W
 * (Control also crouches, and with the forward key it closes the tab, which ends a run). Everything it touches is passed
 * in, so it is tested without a browser.
 */
import type { Action } from './settings';

type Lockable = { requestPointerLock(options?: { unadjustedMovement?: boolean }): unknown };

/**
 * Lock the pointer: without the system's pointer acceleration when `raw`, and plainly where the browser refuses that.
 * Older browsers return no promise (they ignore the option and report through pointerlockerror).
 */
export function requestLook(target: Lockable, raw: boolean): Promise<unknown> | undefined {
  const ask = (options?: { unadjustedMovement: boolean }) => {
    const result = options ? target.requestPointerLock(options) : target.requestPointerLock();
    return result instanceof Promise ? result : undefined;
  };
  if (!raw) return ask();
  // Only the refusal of the option is worth a second request; the others (Escape just pressed) must stand.
  const plain = (error: unknown) => { if ((error as { name?: string } | null)?.name !== 'NotSupportedError') throw error; return ask(); };
  try { return ask({ unadjustedMovement: true })?.catch(plain); } catch (error) { return plain(error); }
}

/** The keys to hold back from the browser in fullscreen: those that move the player, Control, and the W its shortcut wants. */
export function movementKeys(bindings: Record<Action, string>): string[] {
  const moving = (['forward', 'back', 'left', 'right', 'sprint', 'crouch', 'rise'] as const).map(a => bindings[a]);
  return [...new Set([...moving, 'KeyW', 'ControlLeft', 'ControlRight'])];
}

type GuardWindow = {
  addEventListener(type: 'beforeunload', listener: (e: BeforeUnloadEvent) => void): void;
  removeEventListener(type: 'beforeunload', listener: (e: BeforeUnloadEvent) => void): void;
};
/** navigator.keyboard, where the browser has it. */
export type KeyboardLock = { lock(codes: string[]): Promise<unknown>; unlock(): void };

export function createTabGuard(window: GuardWindow, keyboard?: KeyboardLock) {
  let asking = false, locked = '';
  const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
  const set = (leaving: boolean, codes: string[]) => {
    if (leaving !== asking) {
      asking = leaving;
      if (leaving) window.addEventListener('beforeunload', ask); else window.removeEventListener('beforeunload', ask);
    }
    const wanted = codes.join();
    if (wanted === locked) return;
    locked = wanted;
    // A refused lock costs nothing but the shortcut, so it is not reported and not retried until it is wanted afresh.
    try { if (wanted) void keyboard?.lock(codes).catch(() => {}); else keyboard?.unlock(); } catch { /* no lock here */ }
  };
  return {
    /** Cheap enough for every frame: nothing happens unless what is wanted has changed. */
    update(s: { running: boolean; pointerLocked: boolean; fullscreen: boolean; keys: string[] }) {
      set(s.running && s.pointerLocked, s.running && s.fullscreen ? s.keys : []);
    },
    /** Before the game itself leaves the page, and on disposal. */
    release() { set(false, []); },
  };
}
