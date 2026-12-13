import { canCallRescue, carries, drained, firstEmptySlot, generatorHours, hasPack, hasRoomFor, insertedFuses, padReady, PAD_RESERVE, STARTER_PULLS, watchUntil, type Exit, type ItemKind, type ObjectiveState } from './objectives';
import { inClosedCase } from '../run/field-cases';

export const EXITS: Exit[] = ['boat', 'mine', 'helicopter'];
export const EXIT_NAME: Record<Exit, string> = { boat: 'Boat', mine: 'Mine', helicopter: 'Helicopter' };
export const GEAR: Record<ItemKind, string> = { fuse: 'Fuse', jerry: 'Jerry can', backpack: 'Backpack', bulbs: 'Bulbs', cable: 'Cable', patch: 'Hull patch', cord: 'Starter cord', wheel: 'Valve wheel', belt: 'Pump belt' };
export const routeOf = (kind: ItemKind): Exit => kind === 'patch' || kind === 'cord' ? 'boat' : kind === 'belt' || kind === 'wheel' ? 'mine' : 'helicopter';
export type Point = { x: number; z: number };
export type Goal = { title: string; detail: string };
type BotStep = Goal & { target?: Point; id?: string };
type GuideInput = {
  state: ObjectiveState; me: string; route: Exit; player: Point; torch: boolean; briefed: boolean;
  finalDay?: boolean; guest?: boolean;
  /** The rescue clock starts while the helicopter is still descending. */
  touchdown?: boolean;
  locate: (id: string) => Point | undefined;
};

/** Keep a useful lead on the current page until someone opens the right case. */
export function routeClue(s: ObjectiveState, route: Exit) {
  for (const slip of Object.values(s.slips ?? {}).reverse()) {
    const piece = s.items[slip.item];
    if (piece?.status === 'world' && routeOf(piece.kind) === route && inClosedCase(piece, s.searched)) return slip.text;
  }
}

/** Details belong on the paper map. The corner only needs the next action. */
export function routeProgress(s: ObjectiveState, me: string, route: Exit) {
  const r = s.repairs;
  const part = (kind: ItemKind, fitted: boolean) => {
    const name = GEAR[kind];
    if (fitted) return '✓ ' + name;
    if (carries(s, me, kind)) return name + ' carried';
    const item = Object.values(s.items).find(i => i.kind === kind && i.status !== 'used');
    return name + (item?.holder ? ' with crew' : item?.bank ? ' stored' : '');
  };
  if (route === 'boat') return [part('patch', r.patch), part('cord', r.cord), 'Pulls ' + r.pulls + '/' + STARTER_PULLS];
  if (route === 'mine') return [part('belt', r.belt), drained(s) ? '✓ Gallery drained' : r.drainedAt !== null ? 'Pumping' : 'Flooded', part('wheel', r.wheel)];
  if (!canCallRescue(s.clock) && s.signalBy === null) return ['No more rescue flights', 'Try the boat or the mine'];
  return ['Fuses ' + insertedFuses(s) + '/3', s.signalBy !== null ? '✓ Radio' : s.generator.fuel ? '✓ Relay fuel' : 'Relay fuel',
    part('bulbs', s.pad.bulbs), part('cable', s.pad.cable), s.pad.fuel ? Math.round(s.pad.fuel * 60) + 's of light' : 'Pad fuel'];
}

/** A pilot is waiting for the whole party. Anyone in earshot of the pad
 * should see the boarding window, even while tracking another escape.
 * The paper map keeps its chosen page. */
export function urgentPickup(s:ObjectiveState,metresToPad:number){
  if(metresToPad>35||s.phase==='escaped')return false;
  const h=s.helicopter;
  return h.status==='landed'||h.status==='circling'||
    (h.status==='inbound'&&h.arrives!==null&&h.arrives-s.clock<=.75);
}

const distance = (a: Point, b?: Point) => b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity;
export const clockText = (hours: number) => {
  // Wrapping a later dawn back to 0–24 can leave 05:20 just below the minute.
  const m = Math.floor(hours * 60 + 1e-8) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};

/** The notebook reads inventory and completed work only. In particular it receives no
 * player position or lookup for hidden supplies. Walking closer cannot disclose a cache. */
export function notebook({ state: s, me, route, torch, briefed, finalDay, guest, touchdown }: Omit<GuideInput, 'player' | 'locate'>): Goal {
  const say = (title: string, detail = '') => ({ title, detail });
  const have = (kind: ItemKind) => carries(s, me, kind);
  const r = s.repairs, hours = s.clock;
  if (s.phase === 'escaped') return say('Off the island');
  if (!briefed) {
    if (!hasPack(s, me) && s.items['backpack-cabin']?.status === 'world') return say('Find your backpack', 'Search the cabin');
    if (!torch) return say('Find a flashlight', 'Check the cabin and porch');
    if (!s.boardRead) return say('Read the crew’s note', 'Look for a notice board');
  }
  const need = (kind: ItemKind) => {
    const item = Object.values(s.items).find(i => i.kind === kind && i.status !== 'used');
    const name = GEAR[kind];
    return name + (item?.holder ? ' with crew' : item?.bank ? ' stored' : '');
  };
  if (route === 'boat') {
    const missing = (['cord', 'patch'] as const).filter(k => !r[k] && !have(k));
    if (missing.length) {
      if (!hasPack(s, me) && (have('cord') || have('patch'))) return say('Repair the boat', 'Fit what you’re holding to free your hands');
      return say('Repair the boat', missing.map(need).join('   ·   '));
    }
    if (!r.patch || !r.cord) return say('Repair the boat', 'Fit the parts at the stern');
    return r.pulls < STARTER_PULLS ? say('Start the outboard', r.pulls + ' / ' + STARTER_PULLS + ' pulls · very loud') : say('Cast off');
  }
  if (route === 'mine') {
    if (!r.belt && !have('belt')) return say('Drain the mine', [need('belt'), ...(!r.wheel && !have('wheel') ? [need('wheel')] : [])].join('   ·   '));
    if (!r.belt) return say('Repair the pump', 'Fit the drive belt');
    if (r.drainedAt === null) return say('Start the pump', 'The motor will draw it away');
    if (!r.wheel && !have('wheel')) return say('Open the floodgate', need('wheel'));
    if (!r.wheel) return say('Fit the valve wheel', 'Lower gallery');
    return drained(s) ? say('Open the floodgate') : say('Water receding', Math.ceil((r.drainedAt - hours) * 60) + 's');
  }
  const h = s.helicopter, pad = s.pad;
  const seconds = (until: number | null) => Math.max(0, Math.ceil(((until ?? hours) - hours) * 60 - 1e-8)) + 's';
  if (h.status === 'landed' && touchdown === false) return say('Helicopter descending', 'Stay inside the lit ring · keep the centre clear');
  if (h.status === 'landed') return say('Board the helicopter', seconds(Math.min(h.until ?? Infinity, hours + pad.fuel)) + ' left');
  if (h.status === 'circling') return say(padReady(s) ? 'Turn on the pad lights' : 'Get the pad lights working', seconds(h.until) + ' left');
  if ((finalDay || !canCallRescue(hours)) && h.status !== 'inbound') return say('No more rescue flights', 'Try the boat or the mine');
  if (s.signalBy === null) {
    const fitted = insertedFuses(s);
    const held = Object.values(s.items).filter(i => i.kind === 'fuse' && i.holder && i.status !== 'used').length;
    if (fitted < 3) return say(fitted + held < 3 ? 'Find the relay fuses' : 'Fit the relay fuses',
      fitted + ' fitted · ' + held + ' carried · ' + Math.max(0, 3 - fitted - held) + ' missing');
    if (!generatorHours(s)) return say('Fuel the generator', have('jerry') ? 'Pour in the fuel' : 'Need a jerry can');
    if (!s.generator.running) return say('Start the generator', 'Pull the cord');
    return say('Radio for rescue', 'Pickup at dawn');
  }
  if (s.generator.running) return say('Stop the generator', 'Save the remaining fuel');
  if (pad.lit && pad.fuel < PAD_RESERVE) return say('Turn off the pad lights', 'Refuel before touchdown');
  if (!padReady(s) || pad.fuel < PAD_RESERVE) {
    const missing: string[] = [];
    if (!pad.bulbs) missing.push(have('bulbs') ? 'Fit bulbs' : need('bulbs'));
    if (!pad.cable) missing.push(have('cable') ? 'Fit cable' : need('cable'));
    if (pad.fuel < PAD_RESERVE) missing.push(have('jerry') ? 'Refuel' : 'Fuel');
    return say('Prepare the landing pad', missing.join('   ·   '));
  }
  if (watchUntil(s) !== undefined) return say('Keep watch at the pad', guest ? 'Gather with your host' : 'Wait until first light with lamps off');
  const ready = (h.arrives ?? 0) - hours <= pad.fuel - PAD_RESERVE;
  return say(pad.lit ? ready ? 'Stay inside the lit ring' : 'Turn off the lights' : ready ? 'Light the pad' : 'Keep the pad dark',
    'Rescue in ' + seconds(h.arrives) + ' · ' + Math.floor(pad.fuel * 60) + 's of light');
}

/** Diagnostic walker only. It needs a specific interaction to test, including unknown
 * items. The browser uses notebook() and never passes these targets to the map. */
export function goal({ state: s, me, route, player, torch, briefed, locate, finalDay, guest }: GuideInput): BotStep {
  const r = s.repairs, owns = (kind: ItemKind) => carries(s, me, kind);
  const step = (title: string, detail: string, id?: string): BotStep => ({ title, detail, id, target: id ? locate(id) : undefined });
  const pack = () => step('Take the backpack', 'Inside the cabin · by the back wall', 'pickup:backpack-cabin');
  if (s.phase === 'escaped') return step('Off the island', '');
  if (!briefed) {
    if (!hasPack(s, me) && s.items['backpack-cabin']?.status === 'world') return pack();
    if (!torch) return step('Take the flashlight', 'On the porch bench', 'flashlight');
    if (!s.boardRead) return step('Read the escape plans', 'Notice board beside the porch', 'board');
  }
  function find(kinds: ItemKind[]): BotStep | undefined {
    const matches = Object.entries(s.items).filter(([, i]) => kinds.includes(i.kind) && i.status !== 'used' && !i.holder);
    const target = ([id, i]: typeof matches[number]) => i.bank ? 'bank:' + i.bank + ':take' : 'pickup:' + id;
    matches.sort((a, b) => Number(hasRoomFor(s, me, b[1].kind)) - Number(hasRoomFor(s, me, a[1].kind)) ||
      distance(player, locate(target(a))) - distance(player, locate(target(b))));
    const found = matches[0];
    if (!found) return;
    const [, item] = found, name = GEAR[item.kind].toLowerCase(), id = target(found);
    if (!hasRoomFor(s, me, item.kind)) {
      if (!hasPack(s, me) && item.kind !== 'jerry' && s.items['backpack-cabin']?.status === 'world') return pack();
      return step('Free your hands', hasPack(s, me) && s.packs[me].includes(null) ? 'Drag your item into the pack' : 'Stow or drop what you carry', id);
    }
    if (item.bank) return step('Recover the ' + name, { chest: 'Cabin chest', relay: 'Relay crate', pad: 'Landing pad crate' }[item.bank], id);
    return step('Find the ' + name, '', id);
  }
  const boat = (title: string, detail = 'Stranded boat · at the stern') => step(title, detail, 'exit:stern');
  if (route === 'boat') {
    const missing = (['patch', 'cord'] as const).filter(k => !r[k]);
    if (missing.length) {
      // Collect both on one trip with a pack. Deliver first if already at the launch or carrying by hand.
      const have = missing.find(owns);
      if (have && (!hasPack(s, me) || distance(player, locate('exit:stern')) < 12)) return boat('Fit the ' + GEAR[have].toLowerCase());
      return find(missing.filter(k => !owns(k))) ?? boat(have ? 'Repair the boat' : 'Meet your crew at the boat', have ? 'Hold to fit each part at the stern' : 'A friend has the missing gear');
    }
    return r.pulls < STARTER_PULLS ? boat('Start the outboard', `${r.pulls} / ${STARTER_PULLS} pulls · the whole island hears`) : boat('Cast off', 'Hold on at the stern');
  }
  if (route === 'mine') {
    if (!r.belt && !owns('belt') && !r.wheel && !owns('wheel') && distance(player, locate('pickup:wheel')) < 24) {
      const first = find(['wheel']); if (first) return first;
    }
    if (!r.belt && !owns('belt') && (!owns('wheel') || hasPack(s, me))) {
      const belt = find(['belt']); if (belt) return belt;
    }
    if (r.drainedAt === null && (r.belt || owns('belt'))) return step(r.belt ? 'Start the pump' : 'Fit the belt', 'Pump house · outside by the door', 'exit:pump');
    if (!r.wheel && !owns('wheel')) {
      const wheel = find(['wheel']); if (wheel) return wheel;
    }
    if (!r.wheel && owns('wheel')) return step('Fit the valve wheel', 'Mine · beyond the cart', 'exit:gallery');
    if (r.drainedAt === null) return find(['belt']) ?? step('Meet at the pump house', 'Your crew has the belt', 'exit:pump');
    if (!torch && !drained(s) && distance(player, locate('flashlight')) < 18) return step('Take the flashlight', 'Cabin porch · the gallery is dark', 'flashlight');
    return step(drained(s) ? 'Open the floodgate' : 'Reach the lower gallery',
      drained(s) ? 'Mine · turn the wheel to leave' : `Water receding · ${Math.ceil((r.drainedAt - s.clock) * 60)}s`, 'exit:gallery');
  }
  const h = s.helicopter, pad = s.pad;
  const seconds = (until: number | null) => Math.max(0, Math.ceil(((until ?? s.clock) - s.clock) * 60 - 1e-8)) + 's';
  if (h.status === 'landed') {
    const door = distance(player, locate('helicopter:left')) <= distance(player, locate('helicopter:right')) ? 'helicopter:left' : 'helicopter:right';
    return step('Board the helicopter', 'After touchdown · ' + seconds(Math.min(h.until ?? Infinity, s.clock + pad.fuel)) + ' left', door);
  }
  if (h.status === 'circling' && padReady(s)) return step('Turn on the pad lights', 'Circling · ' + seconds(h.until) + ' left', 'pad:switch');
  if ((finalDay || !canCallRescue(s.clock)) && h.status !== 'circling' && h.status !== 'inbound') return step('No more rescue flights', 'Change plans · take the boat or the mine');
  if (s.signalBy === null) {
    if (firstEmptySlot(s) >= 0) {
      if (!owns('fuse') || (hasPack(s, me) && hasRoomFor(s, me, 'fuse') && distance(player, locate('hut:fusebox')) > 12)) {
        const fuse = find(['fuse']); if (fuse) return fuse;
      }
      if (!owns('fuse')) return step('Meet at the relay hut', 'A friend has the remaining fuses', 'hut:fusebox');
      return step('Fit the fuses', 'Relay hut · ' + insertedFuses(s) + ' / 3 fitted', 'hut:fusebox');
    }
    if (!generatorHours(s) && !owns('jerry')) return find(['jerry']) ?? step('Meet at the generator', 'A friend has fuel', 'generator:cord');
    if (!s.generator.running) return step(generatorHours(s) ? 'Pull the starter cord' : 'Fuel the generator', 'Outside the relay hut', 'generator:cord');
    return step('Radio for rescue', 'Relay hut · they arrive at dawn', 'hut:radio');
  }
  if (s.generator.running) return step('Stop the generator', 'Save the remaining fuel', 'generator:cord');
  const needed: ItemKind[] = [];
  if (!pad.bulbs) needed.push('bulbs');
  if (!pad.cable) needed.push('cable');
  if (pad.fuel < PAD_RESERVE) needed.push('jerry');
  if (pad.lit && pad.fuel < PAD_RESERVE) return step('Turn off the pad lights', 'Too little fuel for touchdown · refill first', 'pad:switch');
  if (hasPack(s, me) && distance(player, locate('pad:switch')) > 16) {
    // Collect the light supplies in one sweep and finish with the heavy can. If the
    // player's hand is full, help them use the pack before sending them back to the pad.
    const loose = needed.filter(k => !owns(k));
    const more = find(loose.filter(k => k !== 'jerry' && hasRoomFor(s, me, k))) ??
      (loose.includes('jerry') && s.packs[me]?.includes(null) ? find(['jerry']) : undefined);
    if (more) return more;
  }
  if (!pad.bulbs && owns('bulbs')) return step('Fit the pad lights', 'Landing pad · lamp or junction box', 'pad:bulbs:box');
  if (!pad.cable && owns('cable')) return step('Connect the cable', 'Landing pad · junction box', 'pad:cable');
  if (pad.fuel < PAD_RESERVE && owns('jerry')) return step('Fuel the pad lights', 'Landing pad · generator', 'pad:refuel');
  if (needed.length) {
    return find(needed) ?? step('Meet at the landing pad', 'Your crew has the parts', 'pad:switch');
  }
  if (watchUntil(s) !== undefined) return step('Wait at the pad switch', guest ? 'The host can keep watch once everyone is here' : 'Hold to skip to first light · keep the pad dark', 'pad:switch');
  const ready = (h.arrives ?? 0) - s.clock <= pad.fuel - PAD_RESERVE;
  return step(pad.lit ? ready ? 'Stay inside the lit ring' : 'Save fuel · turn off the lights' : ready ? 'Light the landing pad' : 'Keep the pad dark until dawn',
    `Rescue in ${seconds(h.arrives)} · ${Math.floor(pad.fuel * 60)}s of light`, 'pad:switch');
}
