import { canCallRescue, carries, drained, firstEmptySlot, generatorHours, hasPack, hasRoomFor, insertedFuses, padReady, PAD_RESERVE, STARTER_PULLS, watchUntil, type Exit, type Item, type ItemKind, type ObjectiveState } from './objectives';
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
  locate: (id: string) => Point | undefined;
};

/** Both prints describe the same choices. Nothing here depends on which
 * places on this island happen to hold the parts. */
export const ESCAPE_PLANS = {
  boat: { title: 'Repair the boat', choice: 'Repair the hull and engine on the north shore.',
    summary: 'The crew packed a hull patch and a starter cord in red tool cases.' },
  mine: { title: 'Open the mine exit', choice: 'Restore the pump and drain the flooded gallery.',
    summary: 'The pump house belt and the mine gate’s valve wheel are packed in red tool cases.' },
  helicopter: { title: 'Call for rescue', choice: 'Power the radio and landing lights for a dawn pickup.',
    summary: 'The relay hut and landing pad both need power. Loose gear is scattered around buildings and camps.' },
} as const;

/** Only completed work changes the goal. Clues and finds stay on the map. */
export function planStatus(s: ObjectiveState, route?: Exit): Goal {
  if (s.phase === 'escaped') return { title: 'Off the island', detail: '' };
  if (!route) return { title: 'Choose your escape', detail: 'Three plans on the map or the cabin notice board' };
  const title = ESCAPE_PLANS[route].title, r = s.repairs;
  if (route === 'boat') {
    const parts = [!r.patch && GEAR.patch, !r.cord && GEAR.cord].filter(Boolean);
    if (parts.length) return { title, detail: parts.join('  ·  ') };
    return { title: 'Boat repaired', detail: r.pulls >= STARTER_PULLS ? 'Engine running' : 'Outboard  ·  ' + r.pulls + '/' + STARTER_PULLS + ' pulls' };
  }
  if (route === 'mine') {
    const parts = [!r.belt && GEAR.belt, !r.wheel && GEAR.wheel].filter(Boolean);
    const water = drained(s) ? 'Gallery drained' : r.drainedAt !== null ? 'Pumping' : 'Gallery flooded';
    return { title: !parts.length && drained(s) ? 'Mine exit ready' : title, detail: parts.join('  ·  ') || water };
  }
  if (s.signalBy === null && !canCallRescue(s.clock)) return { title: 'No more rescue flights', detail: 'Boat and mine still available' };
  if (s.signalBy !== null) return { title: 'Dawn pickup', detail: '06:00  ·  ' + (s.pad.lit ? 'Lights on' : padReady(s) ? 'Pad ready' : 'Pad needs repairs') };
  const needs = ['Fuses ' + insertedFuses(s) + '/3', (!generatorHours(s) || s.pad.fuel < PAD_RESERVE) && 'Fuel',
    !s.pad.bulbs && GEAR.bulbs, !s.pad.cable && GEAR.cable];
  return { title, detail: needs.filter(Boolean).join('  ·  ') };
}

/** Keep a useful lead on the current page until someone opens the right case. */
export function routeClue(s: ObjectiveState, route: Exit) {
  for (const slip of Object.values(s.slips ?? {}).reverse()) {
    const piece = s.items[slip.item];
    if (piece?.status === 'world' && routeOf(piece.kind) === route && inClosedCase(piece, s.searched)) return slip.text;
  }
}

export type ProgressRow = { label: string; state: string; done: boolean };

/** A checked line means the work is finished. A find still has to be collected
 * and carried to the right station, even if a friend has already opened its case. */
export function routeProgress(s: ObjectiveState, me: string, route: Exit, knownItems?: Record<string, Item>): ProgressRow[] {
  const r = s.repairs, items = Object.entries(s.items);
  const row = (label: string, state: string, done = false) => ({ label, state, done });
  const status = ([id, item]: [string, Item]) => {
    if (item.holder) return item.holder === me ? 'Carried' : 'With crew';
    if (item.bank) return { chest: 'Cabin chest', relay: 'Relay crate', pad: 'Pad crate' }[item.bank];
    if (item.at?.y !== undefined) return 'Dropped';
    if (item.inCase) return inClosedCase(item, s.searched) ? 'Missing' : 'Open case';
    return knownItems?.[id] ? 'Spotted' : 'Missing';
  };
  const part = (kind: ItemKind, fitted: boolean) => {
    const item = items.find(([, i]) => i.kind === kind && i.status !== 'used');
    return row(GEAR[kind], fitted ? 'Fitted' : item ? status(item) : 'Missing', fitted);
  };
  if (route === 'boat') return [part('patch', r.patch), part('cord', r.cord),
    row('Outboard', r.pulls >= STARTER_PULLS ? 'Started' : r.pulls ? r.pulls + '/' + STARTER_PULLS + ' pulls' : r.patch && r.cord ? 'Ready' : 'Needs repair', r.pulls >= STARTER_PULLS)];
  if (route === 'mine') return [part('belt', r.belt), row('Gallery', drained(s) ? 'Drained' : r.drainedAt !== null ? 'Pumping' : 'Flooded', drained(s)), part('wheel', r.wheel)];
  if (!canCallRescue(s.clock) && s.signalBy === null) return [row('No more flights', 'Try the boat or the mine')];
  const fitted = insertedFuses(s), called = s.signalBy !== null, relayReady = called || generatorHours(s) > 0;
  const fuses = items.filter(([, i]) => i.kind === 'fuse' && i.status !== 'used').map(status);
  const carried = fuses.filter(st => st === 'Carried').length, crew = fuses.filter(st => st === 'With crew').length;
  const remaining = carried ? carried + ' carried' : crew ? crew + ' with crew' : fuses.find(st => st !== 'Missing') ?? 'Missing';
  // The two cans are interchangeable. Count each one once, starting with the
  // generator that needs filling first.
  const cans = items.filter(([, i]) => i.kind === 'jerry' && i.status !== 'used').map(status).sort((a, b) => Number(a === 'Missing') - Number(b === 'Missing'));
  return [row('Fuses ' + fitted + '/3', fitted === 3 ? 'Fitted' : remaining, fitted === 3),
    row('Relay fuel', relayReady ? 'Ready' : cans.shift() ?? 'Missing', relayReady),
    row('Radio', called ? 'Called' : s.phase === 'powered' ? 'Ready' : 'Off', called),
    part('bulbs', s.pad.bulbs), part('cable', s.pad.cable),
    row('Pad fuel', s.pad.fuel > 0 ? Math.floor(s.pad.fuel * 60) + 's left' : cans.shift() ?? 'Missing', s.pad.fuel >= PAD_RESERVE)];
}

/** A live pickup is audible at the pad, even if a friend made the call.
 * The countdown starts during descent. Boarding opens only at touchdown. */
export function pickupAlert(s: ObjectiveState, metresToPad: number, touchdown: boolean): Goal | undefined {
  if (metresToPad > 35 || s.phase === 'escaped') return;
  const h = s.helicopter, pad = s.pad;
  const seconds = (until: number) => Math.max(0, Math.ceil((until - s.clock) * 60 - 1e-8)) + 's';
  if (h.status === 'landed') {
    if (!touchdown) return { title: 'Helicopter descending', detail: 'Keep the centre clear' };
    return { title: 'Board the helicopter', detail: seconds(Math.min(h.until ?? Infinity, s.clock + pad.fuel)) + ' left' };
  }
  const lights = pad.lit ? 'Pad lights on' : padReady(s) ? 'Pad lights off' : 'Pad needs repairs';
  if (h.status === 'circling') return { title: 'Helicopter circling', detail: lights + '  ·  ' + seconds(h.until ?? s.clock) + ' left' };
  if (h.status === 'inbound' && h.arrives !== null && h.arrives - s.clock <= .75) {
    return { title: 'Helicopter inbound', detail: lights + '  ·  ' + seconds(h.arrives) + ' to arrival' };
  }
}

const distance = (a: Point, b?: Point) => b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity;
export const clockText = (hours: number) => {
  // Wrapping a later dawn back to 0–24 can leave 05:20 just below the minute.
  const m = Math.floor(hours * 60 + 1e-8) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};

/** Diagnostic walker only. It needs a specific interaction to test, including unknown
 * items. The browser never passes these targets to the map. */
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
