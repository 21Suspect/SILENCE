import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { attachRelay } from './relay.mjs';
import { makeHandler } from './site.mjs';

const site = process.argv.includes('--site');
const directory = site ? fileURLToPath(new URL('../../dist/', import.meta.url)) : undefined;
const server = createServer(await makeHandler(directory));
server.on('upgrade', (request, socket) => { if (request.url !== '/coop') socket.destroy(); });
attachRelay(server);
server.listen(Number(process.env.PORT ?? 8787), process.env.HOST ?? '127.0.0.1', () => {
  console.log(site ? 'SILENCE site and co-op listening' : 'SILENCE co-op relay listening', server.address());
});
