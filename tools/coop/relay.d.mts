import type { Server } from 'node:net';
export function attachRelay(server: Server, options?: { origin?: string; maxRooms?: number }): { dispose(): void; readonly roomCount: number };
