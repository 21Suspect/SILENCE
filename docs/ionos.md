# Running SILENCE on IONOS

The browser loads the game from the root of a site. Rooms also use a small WebSocket relay. Check the actual IONOS product and the existing domain configuration first. A dedicated HTTPS subdomain such as `play.example.org` lets the existing website keep its routes and files. Replace the sample names below with the real ones.

## Choose a host

| Available service | Where the game goes | Where the relay goes |
| --- | --- | --- |
| VPS or server that runs persistent Node.js processes | The included Node server, behind the site's HTTPS proxy | Same process, same origin at `/coop` |
| Static web space or PHP hosting | Contents of `dist/` in a dedicated document root | A separate persistent Node.js service reachable over WSS |
| IONOS Deploy Now | Static project with `dist/` as the output | A separate persistent Node.js service reachable over WSS |

[IONOS Deploy Now's runtime FAQ](https://docs.ionos.space/docs/faq/) explains the distinction between Node.js at build time and the available hosting runtimes. If only static hosting is available, solo works immediately. A browser cannot create a room until its relay is running.

## One server

1. Check out the agreed revision of `main` on a machine with Node.js 22.13 or newer. Node 24 was used for the desktop checks. Install build dependencies with `npm ci`.
2. Run `npm run build` and `npm run precompress`. Keep the checkout and process configuration outside any public document root.
3. Start `npm start` as a supervised service with the repository as its working directory. By default it listens on `127.0.0.1:8787`. Keep it on loopback when the proxy is on the same host. Set `SILENCE_ORIGIN=https://play.example.org` to match the browser's exact origin, with no trailing slash.
4. Forward the game subdomain over HTTPS to that process. Pass the original Host and WebSocket upgrade headers. See the [Nginx example](../README.md#serving-an-online-room). Use one relay instance per set of rooms. Active rooms are in memory and close when the service restarts.
5. The site indexes the build on startup. Restart the service after replacing the build, between sessions.

## Separate site and relay

1. On the relay host run `npm ci --omit=dev`. Run `npm run relay` with `SILENCE_ORIGIN=https://play.example.org` under the service manager. Use the **game** origin here. Expose `/coop` via WSS and `/health` via HTTPS on the relay domain. Forward the upgrade and preserve the path.
2. On the build machine run `npm ci`. Set `VITE_COOP_URL=wss://rooms.example.org/coop` in the build environment **before** `npm run build`. This is a public address embedded in the browser bundle. Rebuild if it changes.
3. Publish only the contents of `dist/`, preserving names, case and folders. Use binary transfers. Serve JavaScript modules with a JavaScript MIME type. Keep missing assets as 404s so the game can detect a failed download. If a site policy restricts `connect-src`, allow the configured relay. No public SSH, editor, dev server or game repository is needed.
4. If the site can already proxy `/coop` to the relay, omit `VITE_COOP_URL` and use the same-origin check below.

## Verify the deployed revision

From a checkout with dependencies installed, run the matching check. It fetches the game page, opens one temporary room, joins a guest, exchanges a message in each direction and closes both sockets.

```sh
node tools/coop/check.mjs https://play.example.org
node tools/coop/check.mjs https://play.example.org wss://rooms.example.org/coop
```

Open the game in two desktop browsers. Select **Host co-op**, copy the complete invitation including `#room=`, open it on the other computer and choose **Join friends**. The host chooses **Begin together**. Verify that both coat colours are visible, press T to mark a spot and check the other player's map with M. The host tab keeps time for everyone. Keep it open and in the foreground.

If the title appears but the room fails, check `/health` on the relay and a status 101 for `/coop` in the browser's Network tab. Verify the exact scheme, port and host of `SILENCE_ORIGIN`. A 200 response containing the site HTML at `/coop` usually means a rewrite intercepted the upgrade. A room code expires when the host leaves. An invite containing `localhost` only works on that computer.
