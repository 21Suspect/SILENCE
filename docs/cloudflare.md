# SILENCE on Cloudflare

The Worker serves the game at the site root and accepts same-origin WebSocket connections at `/coop`.
The host runs the simulation. One SQLite-backed Durable Object per origin coordinates the live rooms.
The game does not write saves or player data to a database. When the lobby hibernates, Cloudflare
retains a small attachment for each open socket so the player keeps their slot and can reconnect.

## Play with friends

Choose **Host co-op** and send the generated invite privately. A friend opens it and selects **Join friends**.
Choose **Begin together** and keep the host tab open. The room holds up to four people, including the host.
An invite works for anyone with the link while the host is online. The code follows the URL fragment
marker, so the browser leaves it out of the web request. A new deployment may interrupt an active room.
For a new playtest, refresh the game and send a fresh invitation.

## Connect the existing Worker to GitHub

1. The repository owner installs [Cloudflare Workers and Pages](https://github.com/apps/cloudflare-workers-and-pages)
   for **Only select repositories → SILENCE**.
2. In Cloudflare, select the existing **silence** Worker and open **Settings → Builds → Connect**.
   Authorize your own GitHub login, then select **21Suspect/SILENCE**.
3. Select `main` for production and the repository root. Use Node 24, leave the build command empty
   and use `npx wrangler deploy` as the deploy command. Wrangler runs `npm run build:cloudflare`
   before uploading. Disable builds for other branches and keep preview URLs off.
4. Use the build credential managed by Cloudflare. Keep API keys, account credentials and secrets
   out of Git, the browser bundle and all `VITE_*` variables. Leave `VITE_COOP_URL` unset.
5. Check the first deployment under **Builds**. Each successful push to the production branch should
   update the same URL. Check both the new build and a room with the commands below.

## Local verification and release

Run `npm ci` with Node 24. Use `npm run dev:cloudflare` to build and exercise the Worker on
loopback with the local Durable Objects runtime. Ordinary `npm run dev` still uses the Node relay.
For a manual release, sign in to the intended account with `npx wrangler login` and run
`npm run deploy:cloudflare`. This replaces the existing deployment for that account.
After the build, substitute the actual site origin for the example.

```sh
node tools/coop/cloudflare/check-site.mjs https://silence.example.workers.dev
node tools/coop/check.mjs https://silence.example.workers.dev
```

The first check compares the served JavaScript entry with the local build and checks response headers
and exclusions. The second creates an ephemeral room, joins a guest, exchanges messages and disconnects.

## Publication boundary

Only the built client files under `dist/` are static assets. The release check rejects unexpected files,
oversized assets and known credential patterns without printing matched values. Always review additions
to `public/` since pattern matching cannot detect every possible secret. Source maps, local files and
preview URLs are excluded. The site requests no indexing. This is a public site, so everyone with its
address can download the browser code and game assets. The project keeps Worker log collection off.
The hosting provider still processes normal network metadata and may retain operational records.
