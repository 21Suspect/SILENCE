import { FUSE_SLOTS, GENERATOR_REFUEL_MAX, generatorHours, insertedFuses, padNeeds, padReady, type BankId, type Item, type ItemKind, type ObjectiveState } from './objectives';
import { placeAt, placeOf } from '../world/places';

/**
 * What the objective corner says: the next thing to do as a short title, and under it a checklist of what that step needs, each
 * with where it is ("Fuse 2: around the ruin"). `lines` has at most {@link MAX_LINES}; a done one starts with {@link TICK}.
 * `detail` is a one-off remark (the helicopter's state) and is empty in the ordinary steps.
 */
export type ObjectiveText = { title: string; detail?: string; lines?: string[] };
export type ObjectiveTextOptions = {
  /** The key that puts down what is carried, as the player knows it ("Q"). Omitted on touch, where a Drop button is on screen. */
  dropKey?: string;
  /** Whether a pickup would find room (an empty hand, or space in a backpack). Default: only when nothing is in hand. */
  room?: boolean;
};
export const MAX_LINES = 4;
export const TICK = '✓ ';

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const word = (n: number) => WORDS[n] ?? String(n);
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** A place by the asset name an item carries, as the board says it ("the chapel"); an unknown asset is still named. */
const nameOf = (asset: string) => placeOf(asset)?.name ?? `the ${asset}`;
/** Where a bank is, in a phrase after "banked". */
const BANK_AT: Record<BankId, string> = { chest: 'at the cabin', relay: 'at the relay hut', pad: 'at the landing pad' };
const bankAt = (bank: BankId | undefined) => BANK_AT[bank ?? 'chest'] ?? BANK_AT.chest;

/** Where one part is for the HUD: in hand, in the pack, banked, fitted, or around the place it lies at (a dropped one, where it was dropped). */
function whereNow(item: Item | undefined): string {
  if (!item) return 'not found';
  if (item.status === 'used') return 'fitted';
  if (item.status === 'banked') return `banked ${bankAt(item.bank)}`;
  if (item.status === 'held') return 'in hand';
  if (item.status === 'packed') return 'in your pack';
  const dropped = item.at ? placeAt(item.at.x, item.at.z) : undefined;
  return `around ${dropped?.name ?? nameOf(item.poi)}`;
}
const part = (state: ObjectiveState, id: string): Item | undefined => Object.values(state.items).find(i => i.part === id);
const hoursText = (h: number) => `${h.toFixed(1)} h`;

/** The three fuses in the order of their part ids; a run without part ids numbers the fuses it has. */
function fuseItems(state: ObjectiveState): (Item | undefined)[] {
  const fuses = Object.values(state.items).filter(i => i.kind === 'fuse').sort((a, b) => String(a.part ?? '').localeCompare(String(b.part ?? '')));
  return Array.from({ length: FUSE_SLOTS }, (_, i) => fuses[i]);
}
/** The call's checklist: the three fuses, and the generator's fuel (or, while it has none, where the can is). */
function callLines(state: ObjectiveState): string[] {
  const out = fuseItems(state).map((item, i) => `${item?.status === 'used' ? TICK : ''}Fuse ${i + 1}: ${whereNow(item)}`);
  const hours = generatorHours(state), running = state.generator.running;
  if (hours > 0) out.push(`Generator: ${hoursText(hours)} of fuel${running ? ', running' : ''}`);
  else {
    const can = part(state, 'call-fuel');
    out.push(can && can.status !== 'used' ? `Fuel: ${whereNow(can)}` : 'Generator: out of fuel');
  }
  return out;
}
/** The pad's checklist: bulbs, cable, a can for its lights, and the lights. */
function padLines(state: ObjectiveState): string[] {
  const pad = state.pad, tick = (done: boolean) => done ? TICK : '';
  const filled = !!pad && (pad.fuel > 0 || pad.lit);
  const where = (id: string) => part(state, id) ? whereNow(part(state, id)) : 'needed';
  return [
    `${tick(!!pad?.bulbs)}Bulbs: ${pad?.bulbs ? 'fitted' : where('pad-bulbs')}`,
    `${tick(!!pad?.cable)}Cable: ${pad?.cable ? 'laid' : where('pad-cable')}`,
    `${tick(filled)}Pad fuel: ${filled ? 'filled' : where('pad-fuel')}`,
    `${tick(!!pad?.lit)}Lights: ${pad?.lit ? 'on' : 'off'}`,
  ];
}

/**
 * The current step, read off the real state machine (game/sim/objectives/objectives.ts) and what the local player is carrying. The
 * order of play: find the three fuses (the box takes them with no power), fuel the generator, start it, send the signal from the
 * radio; then ready the landing pad and board. Plain and imperative, no lore. `held` is `guideKind(state, me)`: the useful thing
 * carried, in hand or in the backpack. (A fuse in hand no longer blocks anything the generator needs, so there is no "hands full"
 * warning: the fuse's next stop is the box.)
 */
export function objectiveText(state: ObjectiveState, held?: ItemKind, options: ObjectiveTextOptions = {}): ObjectiveText {
  void options; // kept for callers: the hands-full warning it served is gone
  const left = FUSE_SLOTS - insertedFuses(state);
  const pad = state.pad, heli = state.helicopter?.status ?? 'none';
  const withLines = (title: string, lines: string[], detail?: string): ObjectiveText => ({ title, ...(detail ? { detail } : {}), lines: lines.slice(0, MAX_LINES) });
  // Until the board by the cabin door has been read once (a state from before the flag counts as read), that is the only first step.
  if (state.boardRead === false && state.phase !== 'escaped' && state.phase !== 'signalSent') return withLines('Read the notice board outside the cabin', callLines(state));
  switch (state.phase) {
    case 'escaped':
      return { title: 'You are away', detail: 'The island is behind you' };
    case 'signalSent': {
      const lines = padLines(state);
      // The call is made: a generator left running only draws the creature, so that comes before the pad.
      if (state.generator.running && heli !== 'landed' && heli !== 'circling') return withLines('Switch the generator off: it is drawing the creature', lines);
      if (heli === 'landed') return withLines('Get to the helicopter', [], 'It waits on the lit pad');
      if (heli === 'circling') return pad?.lit ? { title: 'Get to the helicopter' } : withLines('Light the landing pad now', lines);
      if (held === 'bulbs' && !pad?.bulbs) return withLines('Take the bulbs to the landing pad', lines);
      if (held === 'cable' && !pad?.cable) return withLines('Take the cable to the landing pad', lines);
      if (held === 'jerry' && pad && pad.fuel <= 0 && !pad.lit) return withLines('Take the fuel to the landing pad', lines);
      if (pad?.lit) return withLines('The pad is lit: wait for dawn', lines);
      if (pad && padReady(state)) return withLines('Switch on the pad lights at dawn', lines);
      // Nothing useful in hand: what the pad still lacks, in the order it is fitted ("Find bulbs, cable and fuel for the pad").
      const lacks = padNeeds(state).map(k => k === 'bulbs' ? 'bulbs' : k === 'cable' ? 'cable' : 'fuel');
      return withLines(lacks.length ? `Find ${list(lacks)} for the pad` : 'Ready the landing pad before dawn', lines);
    }
    default: {
      const lines = callLines(state), running = state.generator.running;
      if (state.phase === 'powered') {
        if (heli === 'gone') return withLines("Call the helicopter again on the relay hut's radio", lines, 'The helicopter left a dark pad');
        return withLines("Call the helicopter on the relay hut's radio", lines, 'Then switch the generator off');
      }
      if (held === 'fuse' && left > 0) return withLines("Take the fuse to the relay hut's fuse box", lines);
      if (running && left > 0) return withLines(`Find ${left === 1 ? 'the last fuse' : `${word(left)} more fuses`}: the generator is running and drawing the creature`, lines);
      if (held === 'jerry') return withLines("Take the fuel to the relay hut's generator", lines);
      if (left > 0) {
        return withLines(left === FUSE_SLOTS ? `Find ${word(left)} fuses for the relay hut's fuse box`
          : left === 1 ? "Find the last fuse for the relay hut's fuse box" : `Find ${word(left)} more fuses for the relay hut's fuse box`, lines);
      }
      // All three are fitted: the generator is the whole of what is left of the call, and the radio is why.
      return withLines(generatorHours(state) > 0 ? "Start the generator: the relay hut's radio needs power" : "Find fuel for the generator: the relay hut's radio needs power", lines);
    }
  }
}

/** The generator's prompt: what a click does and how much fuel there is. `refuels`: a can is carried and would go in. */
export function generatorPrompt(state: ObjectiveState, refuels: boolean): string {
  const hours = generatorHours(state);
  if (refuels) return 'Left click to refuel the generator';
  if (state.generator.running) return `Left click to switch off the generator (${hoursText(hours)} left)`;
  if (hours <= 0) return 'Out of fuel: bring a jerry can';
  return `Left click to pull the cord (fuel ${hoursText(hours)})`;
}
/**
 * Whether the cord's click pours a carried can into the relay generator: only when it is nearly dry (under an hour). With more left
 * the click pulls the cord or switches it off as it would empty-handed; the escape bot found a player carrying the pad's can past the
 * hut would otherwise pour it into a generator with hours to spare and leave the pad without fuel. (The reducer still takes a can up
 * to GENERATOR_REFUEL_MAX.)
 */
export const generatorTakesCan = (state: ObjectiveState, carriesCan: boolean): boolean =>
  carriesCan && generatorHours(state) < 1 && generatorHours(state) <= GENERATOR_REFUEL_MAX;
/** The fuse box's prompt: the fuse that goes in, "(2/3)" being the second of the three. */
export const fuseBoxPrompt = (state: ObjectiveState): string => `Left click to fit the fuse (${Math.min(FUSE_SLOTS, insertedFuses(state) + 1)}/${FUSE_SLOTS})`;
/** The relay hut's radio: the call when it can be made, else why it cannot (it is shown from the start, so the player learns what it wants). */
export function radioPrompt(state: ObjectiveState): string {
  if (state.phase === 'powered') return 'Left click to call the helicopter on the radio';
  const left = FUSE_SLOTS - insertedFuses(state);
  if (left > 0) return `The radio is dead: it needs ${word(left)} more fuse${left === 1 ? '' : 's'} and the generator running`;
  return 'The radio is dead: it needs the generator running';
}

/**
 * The board's how-to: a heading, up to five short numbered steps and a note on where the parts are. The panel draws these above the
 * list of parts, and reading it is what the HUD's first title asks for.
 */
export const BOARD_HOW = {
  heading: 'How to get off the island',
  steps: [
    "Find the three fuses and fit them in the fuse box at the relay hut.",
    "Fuel the relay hut's generator and start it: pull the cord (it is loud).",
    "Use the radio in the relay hut to call the helicopter for dawn, then switch the generator off.",
    "At the landing pad fit the bulbs, lay the cable, fuel its generator and switch the lights on before dawn.",
    "Board the helicopter.",
  ],
  note: 'Bulbs, cable and fuel lie around the island like the fuses; the list below says where.',
} as const;

/** What each part is called on the board, and the order it is listed in. */
const PART_LABEL: Record<string, string> = {
  'call-fuse-1': 'Fuse 1', 'call-fuse-2': 'Fuse 2', 'call-fuse-3': 'Fuse 3', 'call-fuel': 'Fuel for the generator',
  'pad-bulbs': 'Bulbs', 'pad-cable': 'Cable', 'pad-fuel': 'Fuel for the pad lights',
};
const PART_ORDER = Object.keys(PART_LABEL);
/** A heading line on the board starts with this; the board panel draws it as a heading, not a part. */
export const BOARD_HEADING = '# ';
const BOARD_GROUPS: readonly { heading: string; parts: readonly string[] }[] = [
  { heading: 'For the call (relay hut)', parts: ['call-fuse-1', 'call-fuse-2', 'call-fuse-3', 'call-fuel'] },
  { heading: 'For the landing pad', parts: ['pad-bulbs', 'pad-cable', 'pad-fuel'] },
];
const BANK_WORDS: Record<BankId, string> = { chest: 'in the chest at the cabin', relay: 'in the crate at the relay hut', pad: 'in the crate at the landing pad' };

/** Where one part is, as the board says it: the area while it lies where the seed put it, never the exact spot. */
function boardWhere(item: Item): string {
  if (item.status === 'used') return 'fitted';
  if (item.status === 'banked') return `banked ${BANK_WORDS[item.bank ?? 'chest']}`;
  if (item.status === 'held' || item.status === 'packed') return 'carried';
  // A part a player moved still reads as the area the seed laid it in: the board is a hint written once, not a tracker.
  return `around ${nameOf(item.poi)}`;
}

/**
 * The board at the cabin: two groups, "For the call (relay hut)" and "For the landing pad", one line per helicopter part,
 * "Bulbs: around the chapel". The area only, never the exact spot; a part that is banked, carried or fitted says so instead of where
 * it lay. A heading is a line starting with {@link BOARD_HEADING}, and a group with no parts has none.
 */
export function boardLines(state: ObjectiveState): string[] {
  const out: string[] = [];
  for (const group of BOARD_GROUPS) {
    const parts = Object.values(state.items).filter(i => i.part !== undefined && group.parts.includes(i.part));
    if (!parts.length) continue;
    parts.sort((a, b) => PART_ORDER.indexOf(a.part!) - PART_ORDER.indexOf(b.part!));
    out.push(`${BOARD_HEADING}${group.heading}`, ...parts.map(item => `${PART_LABEL[item.part!]}: ${boardWhere(item)}`));
  }
  return out;
}
