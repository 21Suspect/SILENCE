# SILENCE

Our boat struck rocks off a forest island. There is a bed in the cabin, a flashlight on the porch and a note on the door.

> It’s blind. When the clicking stops, stand still.

A first-person survival horror game for the browser. Escape in five days on your own or with up to three friends. The game needs WebGL2 and hardware acceleration. Headphones help with direction.

[Earlier hosted build](https://silence-forest-fabian-nov26.sebion.chatgpt.site/) · [Overhaul plan and playtest checklist](docs/silence-overhaul.md) · [Code map](ARCHITECTURE.md)

## Your first trip

Select **Play solo** or start a room. You wake at **13:00** with a pack by the bed and a flashlight on the porch. The clock waits at the title. The first afternoon passes faster until you start machinery or the clock reaches 16:30. You normally have just under four minutes until dusk. Later mornings start at 06:00.

**How will you get off the island?** Open the map with **Tab** or read the cabin notice board. Pick a plan to see its parts and repairs. You decide where to look and when to bring things back. You can explore before choosing, switch plans and work on any repair you find. The crew shares progress.

| Escape | What you need |
| --- | --- |
| **1 · Boat** | A hull patch and a starter cord for the boat on the north shore. |
| **2 · Mine** | A belt for the pump house and a valve wheel for the mine gate. The gallery must drain before the gate will open. |
| **3 · Helicopter** | Three fuses and fuel for the radio relay, plus bulbs, cable and fuel for the pad lights. Rescue comes at 06:00. The last pickup is at dawn on day five. |

Red tool cases hold boat and mine parts. An empty case can hold a packing slip from a crew that worked at several sites. The map keeps the latest useful clue for your plan. The bell is tied to the starter cord. For a quiet release, crouch with **C** and stay crouched while holding **E**.

The red cross and arrow show where you are and which way you face. A check marks a case the crew has searched. A pencil circle means you found gear and left it behind. For loose gear, look directly at the pickup prompt for a moment to note the place on your map. Squares mark dropped gear. Finger posts at the trail junctions name the places ahead and how far they are on foot. Friends appear as dots in their jacket colours and a blue diamond marks the last crew signal.

Your left hand carries gear, your right holds the flashlight. Look down to check what’s in hand. A can needs a free hand and slows you to a walk. Strap it to a bicycle, or stash things at the cabin chest, relay crate or pad crate. Your flashlight moves to your hood while you steer. If the tanks run low after a missed flight, look for replacement fuel where you found the cans.

## Survive the Listener

The Listener spends the day in a cave high on the mountainside. The first minute or so is quiet. After that, a long sprint, a bell or a noisy machine can draw a distant cry. It stays in the cave until **19:00**. No repair part is up there.

After dark it searches the day's noisy places and roams the roads and trails. The meter shows how far a footfall, splash or loud action carries. It checks where it last heard you, then searches nearby. A running generator can hold its attention. It searches longer each night.

Listen for rustling brush, claws, clicks and a sudden intake of breath. A short caption gives the direction you heard the sound from. The Listener can move on while you turn. Press **O** to hide hints.

- When it’s close, **stop moving**. Standing still is silent. Crouched footsteps carry about two metres.
- Look for pale, white-veined pebbles by the cabin steps, on trails, along road edges and on the beach. Look down and press **E** to pocket one. You can carry three. Aim away from your escape line and press **R** to draw the Listener toward the impact.
- **Hide where its legs can't follow**: a hollow oak, an upturned boat, a steel locker, a root cellar or a road drain. Hold **E** to get in, crouched if it's near. From inside you can look around slowly. A quick turn creaks: the first creak brings it over to listen, the second gives you two and a half seconds to get out. It starts to check hides you use too often.
- Strike a road flare with **G**. It burns for 28 seconds and the Listener stays seven metres clear of it. There are five on the island and you can carry two.
- Three places can help once a day. Toll the **chapel bell** or wind the **water tower's siren** to pull it to the noise. From the **lookout**, the fire finder marks nearby cases on your map.
- Keep the flashlight on its face. When it recoils, back away. It recovers sooner with repeated exposure. A steady beam during the final warning can buy you time.
- On your own, a catch costs the rest of the day. You wake by the bed with your gear. You can also bar the cabin and try to sleep through a quiet night. The sixth dawn ends the run.

## Controls

| Default | Action |
| --- | --- |
| W A S D · mouse | Move and look. Drag to look if the browser blocks mouse capture. |
| Shift · C · Space | Sprint (forwards), crouch (Control works too; it can be a toggle), jump or let go of a ladder. Use W and S to climb. |
| W S A D on the bike | Pedal, brake, steer. Hold S once you have stopped to back up slowly, for getting off a trunk or out of a corner. The bars steer the way they do in a car in reverse. |
| E | Use the prompt, operate doors, mount or dismount. Hold for repairs and release between actions. |
| Left click | Pick up an item under the cursor or toggle the flashlight when looking away. |
| R · G · Z | Toss a pebble, strike a flare, ring the bike bell. |
| Tab · 1 / 2 / 3 | Open the map. Choose a route on the map or notice board. |
| + / − · scroll | Zoom in on your location or return to the whole island. Click the map to pin a spot. The compass strip then points to it. |
| I · Q | Open the pack or drop the held item. Click a slot to equip or stow. Drag to move things between slots or out to the left to drop. |
| Q · hold E near a fallen friend | Lift or set them down with Q. Hold E for three seconds to use one first-aid kit. |
| T | Mark a spot ahead for your crew. Look down to mark a closer point. |
| O · P | Toggle objective hints or the performance overlay. |
| Esc · F | Menu or fullscreen. Settings include motion reduction, controls (the map, pack and objective keys can be rebound too), sound, picture quality, render resolution and frame cap. |
| F2 or backtick | Developer controls for the clock, movement and encounters. |

The map and backpack leave the clock running.

Picture quality is **Automatic** by default. The game picks Low, Medium or High for your GPU, times a few frames while it loads, and goes down one level if the GPU keeps falling behind. It goes back up only at the next start, or when you open the menu after a long smooth stretch. It never picks Ultra and never changes the resolution: if Low cannot keep up, the menu says so, and a lower **Resolution** helps. Changing any picture row switches to Custom.

New games follow the display refresh rate by default. Previous frame limits stay saved. To remove an old cap, open **Esc → Graphics Settings → Frame rate limit → Off**. On Apple Metal the graphics presets use FXAA. You can select 2× or 4× MSAA under Anti-aliasing for smoother edges at a higher GPU cost.

## Online co-op

Choose **Host co-op**, copy the invite and share it with friends. They open the link and choose **Join friends**. The host chooses **Begin together**. Friends can join later while the room exists. On a shared network everyone needs an address they can reach. A localhost link works only on the same computer.

The host runs one clock and one Listener. Hikers can split up, distract it, cover each other with light and work on separate repairs. Each guest arrives with a pack. A hiker escaping ends the run for everyone. Gather at the pad for the host to skip the wait. The host’s menu pauses the world. A guest’s menu leaves it running. Keep the host tab in view.

### When someone goes down

The Listener lets go and briefly retreats. You have **90 seconds**. Check the cross on the map or let the downed hiker mark their spot with T.

* **Get them clear.** Face the hiker and press Q to lift them onto your back. Walk to cover and press Q again on clear ground. Carrying takes both hands and the clock keeps running. The passenger can look around with the mouse while you steer.
* **Revive them.** With the hiker on the ground, stay close and hold E until the kit is applied. They get up on the spot with their gear and four seconds of protection. The crew starts with one shared kit. Two more pouches can turn up in tool cases.
* **If time runs out or everyone falls**, the crew loses the rest of the day together. Repairs and surviving supplies carry over to dawn.

Rooms are temporary and intended for trusted friends. Anyone with the link can join an available slot. Guests control their own movement. A departing guest's gear returns to the cabin chest. If the host leaves, the room closes. If the relay connection drops, the host can continue alone. A new run needs a fresh invite. There's no microphone access or voice chat.

## Open source

Original project content is MIT licensed. See [third-party notices](THIRD_PARTY_NOTICES.md)
and [contribution guide](CONTRIBUTING.md) for asset licenses and the collaboration workflow.
The supplied reveal recording is included as `public/audio/scary sound.mp3` with
redistribution permission confirmed by the project owner; see the third-party notices.

## Local development

Use Node.js 22.13 or newer. Install dependencies with `npm ci`, then use `npm run dev` and open [localhost:5173](http://localhost:5173). Vite development and preview both include the room relay. The default island uses `?seed=7741`. Change the number for another layout. The legacy `?classic-world` is available for comparison.

- `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` cover the main checks. See [AGENTS.md](AGENTS.md) for the asset workflow and performance tools.
- `node --experimental-strip-types --no-warnings tools/playtest/escape.mjs --route boat --seed 7741 --trace` exercises real interaction prompts. Substitute `mine` or `helicopter`.
- `node tools/coop/live.mjs --hunt --aid --close --lights --out work/coop` checks two Chrome players against a running development server. Set `SILENCE_PLAYWRIGHT` to an installed Playwright package if it’s outside the checkout. The test visits staged locations with actual controls and room messages.
- Development pages expose `window.__SILENCE__`, `window.__WORLD__`, `window.render_game_to_text()` and `window.advanceTime(ms)`. Add `?playtest` to skip the title for scripted checks.

## Serving an online room

The [Cloudflare setup](docs/cloudflare.md) serves the game and rooms together on Workers. For IONOS, see the [hosting handoff and two-client check](docs/ionos.md).

The production build in `dist/` works on a static host at the domain root for solo. Online rooms also need a reachable WebSocket service. Pick one setup.

1. **One Node process.** Run `npm run build`, optionally `npm run precompress` for smaller transfers, then `npm start` from the checkout. This serves the build, `/health` and the room endpoint `/coop` together. Restart after replacing `dist/`. The default address is [127.0.0.1:8787](http://127.0.0.1:8787). Set `HOST` and `PORT` to match the hosting platform.
2. **Existing static host.** Serve `dist/` as before. Run `npm run relay` to serve only the room endpoint and health check. Forward the site’s `/coop` path to the process, including the WebSocket upgrade. For a separate relay domain, set `VITE_COOP_URL=wss://rooms.example.org/coop` **before building** and `SILENCE_ORIGIN=https://game.example.org` **when starting the relay**. Use the actual game origin without a trailing slash.

For internet play use a public HTTPS address and WSS. The front proxy should forward the original Host or the process should have `SILENCE_ORIGIN` set. A single process keeps all rooms in memory. Restarting it closes those rooms. For example, an existing HTTPS Nginx server can forward the combined site or only the relay by putting the following directives inside its `location /` or `location = /coop` block.

```nginx
proxy_pass http://127.0.0.1:8787;
proxy_http_version 1.1;
proxy_set_header Host $http_host;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection "upgrade";
proxy_read_timeout 75s;
```

## Island and sound

Three.js streams the seeded terrain, forest, water and landmarks. The flashlight casts shadows and scatters through the fog. The Listener has a skinned model with articulated feet, head and jaw. The Web Audio mix places forest calls, water, machines and creature cues in the world and keeps breath close to the camera. The game uses local assets. The selected render resolution stays fixed through play. Use the performance overlay to inspect the actual resolution, frame times and draw counts.

## Assets

Scanned textures by Poly Haven contributors, available under CC0:

- [Forest Ground 01](https://polyhaven.com/a/forrest_ground_01)
- [Bark Brown 02](https://polyhaven.com/a/bark_brown_02)
- [CC0 license](https://polyhaven.com/license)

The backpack is "[Backpack (photogrammetry)](https://sketchfab.com/3d-models/backpack-photogrammetry-d4b6b11d41ea401e98384401df735c12)" by [Smallpoly](https://sketchfab.com/smallpoly), licensed [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/), modified (scaled and baked onto a lighter mesh; `public/world/backpack-attribution.json`).

Source URLs, original hashes, dimensions, and licenses are in `public/textures/texture-attribution.json` and `public/plantassets/attribution.json`. Botanical meshes and photographed leaf/needle maps are CC0 assets from Poly Haven, with source details in the plant attribution file. Other procedural geometry, sound synthesis, and game code were created for this project.

## Validation

See [the island survey](docs/island-survey.md) for route estimates and overhead drawing tools, the [review plan](docs/silence-overhaul.md#review-gates) for test scenarios and [playtest notes](docs/playtest-notes.md) for measurements and limitations.
