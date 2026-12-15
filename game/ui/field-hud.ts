import type { BreathHoldState } from '../sim/player/breath-hold';
import { keyLabel, type Settings } from '../core/settings';
import { createListeningCue } from './listening-cue';

type Frame = {
  active: boolean; dt: number; now: number; breath: BreathHoldState; capacity: number;
  threat: number; phase: string; pin: number; left: number; assisting?: boolean;
  listening: boolean; heldLight: boolean; bike: boolean; bikeSpeed: number; online: boolean; pebbles: number; cooldown: number; impact: number; hint: boolean;
};

/** The two traces are deliberately separate. Holding your breath never silences your boots. */
export function createFieldHud(container: HTMLElement, settings: Settings, touch: boolean,
  actions: { map(): void; inventory(): void; menu(): void; mark(): void; jump(): void; bell(): void;
    pebble(): void; crouch(on: boolean): void; breath(on: boolean): void; leave(): void }) {
  const doc = container.ownerDocument;
  const hearing = createListeningCue();
  const make = (css: string, parent: HTMLElement = container) => {
    const e = doc.createElement('div'); e.style.cssText = css; parent.appendChild(e); return e;
  };
  const mask = make('position:absolute;inset:0;pointer-events:none;z-index:2;opacity:0;background:radial-gradient(ellipse at center,transparent 28%,rgba(7,15,16,.47) 75%,rgba(3,6,6,.96) 115%)');
  const root = make('position:absolute;inset:0;pointer-events:none;z-index:3;font:500 11px/1.45 ui-monospace,Consolas,monospace;text-shadow:0 1px 3px #000,0 0 12px #000;color:#eee9da;letter-spacing:.1em;display:none');
  const center = make('position:absolute;left:50%;top:61%;transform:translateX(-50%);width:min(90%,420px);text-align:center;transition:opacity .17s', root);
  const message = make('text-transform:uppercase;white-space:pre-line', center);
  const rail = make('width:108px;height:2px;margin:9px auto 0;background:#e6ead846;box-shadow:0 1px 3px #0008', center);
  const bar = make('width:100%;height:100%;background:#dfdfce;transform-origin:left center', rail);
  center.className = 'sl-breath';
  const meter = make('position:absolute;left:max(18px,env(safe-area-inset-left));bottom:max(22px,env(safe-area-inset-bottom));display:flex;align-items:center;gap:8px;transition:opacity .22s;font-size:10px', root);
  const slots = make('display:flex;align-items:center;gap:2px;height:15px;filter:drop-shadow(0 1px 2px #000)', meter);
  const ticks = Array.from({ length: 11 }, (_, i) => make(`height:${4 + i}px;width:2px;background:#d6d5bd`, slots));
  const sound = make('', meter);
  const cue = make('position:absolute;bottom:max(25%,calc(17% + 62px));left:50%;transform:translateX(-50%);text-align:center;font-size:12px;width:86%;color:#f5efdf;text-shadow:0 1px 3px #000,0 0 5px #000,0 0 12px #000;transition:opacity .18s', root);
  let touchState: ((bike: boolean, online: boolean, pebbles: number) => void) | undefined;
  if (touch) {
    const pad = 'position:absolute;right:max(12px,env(safe-area-inset-right));display:grid;grid-template-columns:repeat(2,auto);gap:6px';
    const menu = make(pad + ';top:max(12px,env(safe-area-inset-top))', root);
    const controls = make(pad + ';bottom:max(22px,env(safe-area-inset-bottom))', root);
    const button = (parent: HTMLElement, text: string, fn: (held: boolean) => void) => {
      const b = doc.createElement('button'); b.textContent = text;
      b.style.cssText = 'background:#10171585;color:inherit;pointer-events:auto;font:inherit;min-height:40px;padding:8px 11px;border:1px solid #e8e4d357;border-radius:4px;touch-action:none';
      b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); fn(true); };
      b.onlostpointercapture = () => fn(false); parent.appendChild(b); return b;
    };
    const tap = (parent: HTMLElement, text: string, run: () => void) => button(parent, text, down => { if (down) run(); });
    tap(menu, 'Map', actions.map); tap(menu, 'Pack', actions.inventory);
    const mark = tap(menu, 'Mark', actions.mark); tap(menu, 'Menu', actions.menu);
    const pebble = tap(controls, 'Pebble · 0', actions.pebble), jump = tap(controls, 'Jump', actions.jump);
    const bell = tap(controls, 'Bell', actions.bell), leave = tap(controls, 'Dismount', actions.leave);
    const crouch = button(controls, 'Crouch', actions.crouch); button(controls, 'Breath', actions.breath);
    touchState = (bike, online, pebbles) => {
      write(pebble, 'Pebble · ' + pebbles);
      if (mark.hidden === online) mark.hidden = !online;
      if (bell.hidden === bike) {
        bell.hidden = leave.hidden = !bike;
        crouch.hidden = pebble.hidden = jump.hidden = bike;
      }
    };
  }
  let level = 0, peak = 0, note = '', noteFor = 0, pressure = 0, count = -1, recovery = 0;
  const key = (action: keyof Settings['bindings']) => keyLabel(settings.bindings[action]);
  const write = (node: HTMLElement, words: string) => { if (node.textContent !== words) node.textContent = words; };
  return {
    noise(n: number) {
      const amplitude = Math.min(1, n / .72) ** .55;
      if (amplitude >= level) { peak = Math.round(n * 100); level = amplitude; }
    },
    note(text: string, duration = 2.8) { note = text; noteFor = duration; },
    heard: hearing.sound,
    update(f: Frame) {
      const direction = hearing.tick(f.dt, f.active && f.hint);
      const b = f.breath, low = b.held && b.left < 1.65;
      const strain = b.held ? 1 - b.left / f.capacity : 0;
      recovery = b.recovering ? Math.max(recovery, b.recovering) : 0;
      const pulse = settings.reducedMotion ? 0 : .5 + .5 * Math.sin(f.now * (.006 + .0045 * f.threat));
      const amount = f.active ? (b.held ? .34 + Math.max(0, strain) * .38 : 0) + f.threat * (.21 + pulse * .13) : 0;
      pressure += (amount - pressure) * (1 - Math.exp(-f.dt * 6));
      mask.style.opacity = String(Math.min(1, Math.max(f.impact, pressure)).toFixed(2));
      root.style.display = f.active ? 'block' : 'none';
      if (!f.active) return;
      touchState?.(f.bike, f.online, f.pebbles);
      level = Math.max(0, level - f.dt * .94); noteFor -= f.dt;
      const n = Math.round(level * ticks.length);
      if (n !== count) {
        count = n;
        ticks.forEach((t, i) => { t.style.opacity = i >= n ? '.16' : '1'; t.style.background = i > 7 ? '#ee956b' : '#d6d5bd'; });
      }
      write(sound, n ? (peak > 150 ? 'ISLAND' : peak + ' m') : b.held ? 'HELD' : 'STILL');
      meter.style.opacity = n || b.held || f.threat > .1 ? '.92' : '0';
      let label = '', fill = -1, danger = false;
      if (b.held) {
        label = low ? 'Release before you gasp' : 'Breath held'; fill = 1 - strain; danger = low;
      } else if (b.recovering > 0) {
        label = b.recovering > 2 ? 'Gasp · move away' : 'Recovering';
        fill = 1 - b.recovering / recovery; danger = b.recovering > 2;
      } else if (f.phase === 'held' || f.phase === 'slowing') {
        label = f.left > 0 && f.left < .8 ? 'It’s breaking free' : 'Pinned · back away';
        fill = f.phase === 'held' ? f.left / 3.2 : 1; danger = f.left > 0 && f.left < .8;
      } else if (f.phase === 'starting') {
        label = 'Light resisted · move'; danger = true;
      } else if (f.pin > 0) {
        label = 'Keep the beam on its face'; fill = f.pin;
      } else if (f.threat > .54 && f.hint && !f.bike && !f.assisting) {
        label = touch ? 'Hold Breath · stay still' : `Hold [${key('breath')}] · stay still`;
      } else if (f.threat > .2 && f.hint && !f.bike && !f.assisting) {
        if (f.listening && f.pebbles > 0) {
          if (f.cooldown <= 0) label = touch ? 'Tap Pebble to throw' : `[${key('lure')}] Toss a pebble away`;
        } else label = f.heldLight ? 'Aim the light at its face' : touch ? 'Crouch to quiet your steps' : `Hold [${key('crouch')}] · move quietly`;
      }
      center.style.opacity = label ? '1' : '0'; center.style.color = danger ? '#ffab7b' : '#faf7ea';
      const state = b.held ? 'held' : b.recovering ? 'recover' : f.pin > 0 || f.phase === 'held' ? 'light' : '';
      const css = 'sl-breath' + (state ? ' sl-' + state : '');
      if (center.className !== css) center.className = css;
      write(message, label);
      rail.style.display = fill >= 0 ? 'block' : 'none';
      if (fill >= 0) { bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, fill)).toFixed(3) + ')'; bar.style.background = 'currentColor'; }
      let words = direction || (noteFor > 0 ? note : '');
      if (!words && f.bike && f.hint) {
        const riding = f.bikeSpeed > .5;
        const tip = riding ? 'Ride slowly on trails to stay quiet'
          : touch ? 'Drag down and hold to reverse' : `Hold [${key('back')}] to reverse`;
        words = touch ? tip : `${tip}   ·   [${key('bell')}] Bell   ·   [${key('interact')}] Dismount`;
      }
      write(cue, words); cue.style.opacity = words ? '1' : '0';
    },
    get message() { return message.textContent; },
    dispose() { mask.remove(); root.remove(); },
  };
}
