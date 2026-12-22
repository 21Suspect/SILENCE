import type { Ford, GroundPad, Junction, PoiPlacement, TrailMeta } from './world-layout';

/** The immutable results of placing the island. Tile height caches and live run state stay local. */
export type LayoutPacket = {
  seed: number;
  places: PoiPlacement[];
  ground: GroundPad[];
  pad: { x: number; z: number; yaw: number };
  routes: { lines: [number, number][][]; meta: TrailMeta[]; junctions: Junction[] };
  fords: Ford[];
  hole: { before: number; at: [number, number] };
  failed: string[];
  scatter: PoiPlacement[];
  hides: PoiPlacement[];
};

// Only a worker calls installLayout, before importing any module that can reach world-layout.
// Consume the packet once so a reload or a change of seed can never inherit a previous island.
let incoming: LayoutPacket | undefined;
export function installLayout(packet: LayoutPacket | undefined) { incoming = packet; }
export function takeLayout(seed: number) {
  const packet = incoming;
  incoming = undefined;
  return packet?.seed === seed ? packet : undefined;
}
