import { carries, drained, STARTER_PULLS, STARTER_SECONDS, type ObjectiveAction, type ObjectiveState, type RepairPart } from './objectives';

export type Station = 'stern' | 'pump' | 'gallery';
export type Work = { verb: string; seconds: number; action: ObjectiveAction };
export type StationStep = { label: string; work?: Work };

export function stationStep(s: ObjectiveState, station: Station, player: string): StationStep {
  const r = s.repairs;
  const job = (verb: string, seconds: number, action: ObjectiveAction) => ({ label: verb, work: { verb, seconds, action } });
  const fit = (part: RepairPart, verb: string, seconds: number) => job(verb, seconds, { type: 'fit', player, part });
  if (s.phase === 'escaped') return { label: '' };
  if (station === 'pump') {
    if (!r.belt) return carries(s, player, 'belt') ? fit('belt', 'tension the belt', 1.65) : { label: 'Missing a pump belt' };
    if (r.drainedAt === null) return job('start the pump · very loud', 1.4, { type: 'start-pump', player });
    return { label: drained(s) ? 'Gallery drained' : 'Pumping · head to the mine' };
  }
  if (station === 'gallery') {
    if (!r.wheel) return carries(s, player, 'wheel') ? fit('wheel', 'attach the valve wheel', 1.25) : { label: 'Missing a valve wheel' };
    if (r.drainedAt === null) return { label: 'Flooded · start the pump at the pump house' };
    if (!drained(s)) return { label: `Water receding · ${Math.ceil(60 * (r.drainedAt - s.clock))}s` };
    return job('turn the wheel and slip through', 3, { type: 'leave-mine', player });
  }
  if (!r.patch && carries(s, player, 'patch')) return fit('patch', 'rivet the hull patch · loud', 2);
  if (!r.cord && carries(s, player, 'cord')) return fit('cord', 'thread the starter cord', 1.2);
  if (!r.patch || !r.cord) return { label: !r.patch ? 'Hull breached · find a hull patch' : 'Find a starter cord' };
  if (r.pulls >= STARTER_PULLS) return job('cast off', 2.2, { type: 'cast-off', player });
  if (r.lastPull !== null && (s.clock - r.lastPull) * 60 < STARTER_SECONDS) return { label: 'Starter rewinding' };
  return job(`pull starter · ${r.pulls + 1} / ${STARTER_PULLS} · very loud`, .86, { type: 'pull-outboard', player });
}
