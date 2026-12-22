# Architecture

SILENCE is a first-person horror game built with TypeScript, three.js r180 and Vite. The browser streams a seeded coastal
island about 900 metres across. The blind Listener hunts by sound. The game runs solo on a static host. Online rooms add a
WebSocket relay. See [hosting](README.md#serving-an-online-room).

## Layout

```
index.html            page shell; loads game/main.ts
game/                 all game code
  main.ts             entry point: starts the game in <main id="game">
  core/               engine.ts (main loop, input, camera, frame order, dev hooks), settings, resolution (quality.ts),
                      quality levels (quality-levels.ts) and the automatic choice among them (auto-quality.ts),
                      perf switches (perf-flags.ts), time slicing (time-slice.ts), tap detection, the device and its
                      per-device policies (device.ts), launch and frame pacing (frame-limit.ts), co-op transport (coop.ts)
                      and the bridges from messages to game state (party-game.ts and field-rescue.ts)
  sim/                rules and simulation in plain TypeScript: no three.js, no DOM
    creature/         the Listener's mind: brain (behaviours, CREATURE_TUNING), navigation, sighting, the den descent, first crossing,
                      visibility, surface climbing, articulation and developer encounter scripts
    player/           locomotion (how the player moves on foot, shared with the playtest bots), stamina, ladders, bicycle, breathing, pebbles, flares, hides (hide.ts), capture timing
    run/              day and dawn rules, noise history, seeded gear and salvage, places with a job (place-jobs.ts: bell, siren,
                      fire finder), party validation, first aid and rescue
    world/            heights and geography (world.ts), noise, landform, coast, seeded layout of POIs (world-layout.ts),
                      wayside sites and hides beside the trails (wayside-sites.ts, hide-sites.ts), finger posts (signposts.ts), the
                      forest from the ground up (site.ts -> stands.ts -> placement.ts: docs/forest.md), roads, water depth, the
                      collision world (collision.ts), thin growth giving way to hikers (stem-sway.ts) and the trodden trail (tread.ts)
    objectives/       shared gear, repair and rescue reducer, station actions, board text and per-player route guidance
  render/             everything drawn with three.js
    world/            terrain (+ terrain-worker), forest, undergrowth, vegetation batches, river, sky, atmosphere (fog and
                      post chain), sun shadows, street lights, power lines, materials (texture-variation.ts patches;
                      bark-relief.ts gives trunks parallax, sun self-shadow and cavity; relief-math.ts mirrors the ground's
                      relief march and patch height blend), walk-bend.ts (young and thin trees and plants give way to hikers),
                      windfall.ts (how fallen trunks end: sawn, snapped or tipped over with their roots; which is which is
                      sim/world/windfall-kind.ts), ambient life; the far levels of detail: impostors.ts (the world's own models
                      photographed into atlases), far-forest / far-scatter / far-plants (the same
                      layout and ecology over the whole island, far-forest-bake and far-plants-worker off the main
                      thread), far-shadow.ts (the island-wide sun shadow), lod-dither.ts (the shared hand-over dither);
                      sky-field.ts (how much sky each spot sees through the trees); the near forest: tree-range.ts (where a tree
                      hands over to its photograph), tree-roots.ts with root-system.ts (how roots grow) and root-mesh.ts (their
                      skin), stem-skin.ts (bark on trunks and boughs without a seam); the floor: ground-floor.ts (which scan lies
                      where), floor-cards.ts and floor-textures.ts (the low plants), noise-lattice.ts (the shaders' noise from one
                      texture); the sky: cloud-map.ts / cloud-noise.ts / cloud-map-math.ts (volumetric clouds and their shadows),
                      sun-moon.ts and sun-moon-math.ts (the discs, the moon's phase and map)
    post/             the light that is not the sun (ambient-light.ts) and the creases it does not reach (ambient-occlusion.ts),
                      sun-flare.ts (what sunglasses make of the sun and moon), the grade by hour and the final image: how it all
                      adds up is docs/lighting.md
    props/            POIs (streamed GLB props, mesh levels of detail from tools/assets/prop-lod.mjs; merge-parts.ts joins a
                      prop's parts into fewer draws, scatter-batches.ts culls the scattered ones in groups), doors, the rebuilt world's assembly (world-v2.ts), story props,
                      interaction prompts and work, escape stations, crew, body camera, first aid, hiker physics and flashlight;
                      the hikers' joints (hiker-model.ts) and the clothed body worn over them (hiker-skin.ts, built by
                      tools/assets/hiker, with its own levels of detail), hides, flares, finger posts and the places' jobs
    creature/         encounters.ts (hosts the brain in the scene), the Listener's model, rig and gait, tree crawl, its
                      layered skin (creature-skin.ts), jaw, attack pose, contact effects and the dislodged camera
    gpu/              warm-up queue, tiled texture uploads, BC7 compression of image textures on the GPU (texture-compressor.ts),
                      texture filtering by use (filter-policy.ts), context-loss hooks, shadow programs and reads of their depths
                      (shadow-depth.ts), unlit-light guards, sky light at one read (even-sky.ts), the GPU timer (gpu-timer.ts)
  audio/              Web Audio for ambience, creature sounds, hearing cues, movement, machines and contact effects
  ui/                 arrival, pause menu (admin.ts), paper map and route tabs, field, objective and stamina HUD, performance overlay and its statistics, the loading
                      corner on the black veil (loading-hud.ts; loading-progress.ts works out its words and bar)
  dev/                development only: perf probe, spider lab (?spider-lab), door test (?door-test), telemetry, WebGL
                      stall trace (?gl-trace)
  data/               world-assets.json (props: URLs, colliders, doors, ladders) and spider-rig.json, both written by
                      tools/assets
tests/                node:test suites in the same folders as the code; tests/helpers lets Node load extensionless imports
tools/
  assets/             Blender pipeline: world-v2 props (build.py, kit.py, review.py), creature-v2, coastal textures, audio
  coop/               shared room protocol, Node and Vite relay, Cloudflare Worker and deployment checks
  ghosting/           the ground's texture-ghosting diagnostic: in-page runner, receiver, metrics, report (see AGENTS.md)
  playtest/           headless playtest bot, night runner and report, creature and navigation probes, map renderer
  sounds/             dev soundboard page (/tools/sounds/ under npm run dev)
  world-map.mjs       top-down maps of generated worlds
public/               served as is: GLB models, textures, audio, sky
assets/               editable sources: .blend files, art, review captures (not served)
docs/                 design notes (new-direction.md leads)
```

## Rules

- **sim/ imports nothing from render/, ui/, audio/, core/ or three.js, and touches no DOM** (world-flags.ts reads the URL's
  ?seed and ?classic-world when there is one). It is the part a port to Unity or another engine can translate one file at a
  time, and it runs headless in Node (tests, the playtest bot).
- **render/, ui/ and audio/ read sim/, never the reverse.** core/engine.ts wires them together.
- **Tuning and layout are data where they can be:** props in game/data/world-assets.json (written by the pipeline, never by
  hand), POI placements and the creature's numbers in named constants (world-layout.ts, CREATURE_TUNING in creature-brain.ts).
- **No frame does a big job at once.** Long CPU work is a generator run a slice per frame (time-slice.ts) into a hidden
  double buffer that swaps when whole (forest, undergrowth); GPU work (texture tiles, shader programs, shadow programs) goes
  through the warm-up queue (render/gpu) before anything that needs it is shown. Terrain chunks are built in a worker.
- **Nothing pops.** Level-of-detail changes are dithered fades in the shaders, by distance from the eye.

## A frame (core/engine.ts, animate)

Input and the frame rate limit → sky and sun → player movement and collision → terrain streaming → forest and undergrowth
slices → world props, doors, objectives → the creature (encounters.ts runs the brain from sim/creature) → shadow map
cadence → audio → draw (atmosphere.ts: shadows, scene, water, fog, resolve, anti-aliasing) → one GPU warm-up step →
performance overlay. The render size is the player's resolution choice (core/quality.ts); nothing scales it on its own. Its
default, Auto, is the one per-device choice: 1080 rows on a high-density screen, native on an ordinary one (core/device.ts).

What is drawn at that size is a quality level (core/quality-levels.ts). The engine computes it from the settings and hands it to
the renderers through `scene.userData.graphics*` in resize(). On Automatic, core/auto-quality.ts picks Low, Medium or High: by
the GPU's name or what it ran last, settled from frames timed behind the loading veil (drawn from outside the cabin door), then
one level down if the GPU keeps falling behind in play, a costly thing at a time. `__SILENCE__.perf.quality()` shows what runs
and why, `quality('low')` holds a level, `quality({ gpuLoad: 20, live: true })` makes up GPU cost to watch it react.

## Preparing the island

The page computes the island once. `render/world/start-world-worker.ts` sends the seed, finished terrain pads,
landmarks, routed trails and scatter placements to the workers. `world-worker.ts` installs the packet before
importing a tile, mountain or plant handler. It drains requests made during import in order. Tile caches remain
local. A missing packet or mismatched seed causes the normal deterministic rebuild. Use `?perf-off=sharedLayout`
to measure the cost of rebuilding in each worker.

The two ends of the road turn back into the mountain range. `sim/world/road-plan.ts` gives the curve a
parameter that keeps increasing along each arm even when its east–west direction reverses. `road-grade.ts`
checks the slope and the rock behind each candidate tunnel. Use `roadLine()` to trace the whole road,
including both approaches. A lookup by world x alone is ambiguous on the bends.

The three models listed in `game/data/compact-models.json` have a second, losslessly compressed form.
`tools/assets/compact-models.mjs` serves it in development and emits it during a build. The preloads and
the renderer share `core/model-url.ts` so they agree on the file to fetch. The loader falls back to the original
model if decoding fails. Use `?perf-off=modelDelivery` for the original requests.

The prop loader can use a smaller baked texture on distant buildings and the landing pad. It stages the original
textures through the warm-up queue on approach, lowers the minimum mip level gradually and releases the full
textures after the player moves away. The 107 m approach and 160 m release distances keep a turn at the boundary
from causing a second upload. See `render/props/prop-textures.ts` and the asset workflow in [AGENTS.md](AGENTS.md).
Use `?perf-off=atlasDelivery,slabDelivery` to compare delivery at the same resolution.

## Run and room boundaries

The clock waits for entry. A local plan is advisory. Every station reads the same state and accepts valid work in any
order. Interaction progress belongs to the player looking at the station. Releasing, looking away or losing reach
cancels it. Only a completed action reaches the reducer. The first accepted escape sets the ending for everyone.

Each player starts without a selected escape. The map and board share a local choice. `planStatus()` in
`sim/objectives/guide.ts` reports the standing goal, and `routeProgress()` records finds and repairs.
`pickupAlert()` briefly takes over the corner near a live helicopter pickup. The developer walker uses
`goal()` separately to look up real interaction targets. `sim/run/field-cases.ts` defines
the tool cases and their slips. `salvage.ts` deals four repairs among them. Searching changes shared state, enables
the pickup and makes a pencil mark on the sheet. Until then the lid, prompt and glint hide what is inside.
Each work order refers to a crew with multiple sites. Loose gear earns a local pencil mark after a hiker
looks directly at its pickup prompt for 320 ms. Taking the part clears it. Dropped parts get their own square.
The [survey tools](docs/island-survey.md) can draw a solution for design review outside the game.

The first afternoon starts at 13:00. `runClockRate()` advances it at 2.5× until 16:30 while machines and starter
timers are idle. Night begins at 19:00. `sim/creature/lair-warning.ts` limits daytime replies after the seeded
grace period. The noise log still records the places worth visiting at dusk.

`sim/world/lair.ts` picks the rock face, cuts the chamber and keeps the entrance inaccessible to hikers.
`render/world/lair.ts` builds the vault with the mountain's rock textures. `sim/creature/den-crawl.ts` gives the
host a path down the cliff. The rig plants its feet on the terrain, then ordinary navigation takes over.
The supply cache in `world-layout.ts` stays with the reachable landmarks.

`sim/world/pebble-sites.ts` scatters loose pebbles. The host tracks claimed sites and three pocket slots per
hiker separately from the backpack. Guests send the site ID at pickup, throw and impact. One accepted throw
can produce one distraction at the contact point. Dawn clears projectiles and preserves the pockets.

The relay assigns a random room code, validates membership and forwards guest messages to the host. A guest simulates
movement locally and sends poses, sound, marks, door requests and actions. The host checks identifiers, prompt distance
and inventory before resolving changes. It owns time, the Listener, doors and all objective state. This is a cooperative
trust model. The relay has no world simulation, player accounts or persistent saves.

The Node relay and the Workers Durable Object share `tools/coop/rooms.mjs`. All connections from one site
meet in one lobby because the code arrives after the WebSocket opens. The Worker can hibernate. It restores
membership and coat order from the open sockets and drops a room as soon as its host leaves.

Every 80 ms the host can send poses, doors, clock, the Listener and recent sounds. A dirty state or a 450 ms interval
adds a complete objective snapshot. Replicas animate the rig and play spatial cues without ticking the brain. A wake
counter lets a joining or background tab distinguish a current attack from a missed dawn. On disconnect the host
returns the guest's carried gear to the cabin chest. The host can continue alone. A host disconnect closes the room.
Room slots fix the hikers' coats, places around the cabin table and bicycle parking. A connection restored
on the same page keeps the hiker in place.

## From a catch to a rescue

`sim/player/capture.ts` defines the clock for both perspectives. The host chooses a throw side and sends a timestamped
pose. `render/creature/attack-pose.ts` places the jacket from the Listener’s teeth, then closes the fingers on the moving
sleeves. `capture-scene.ts` drives the victim camera and the witness sound positions. `render/props/hiker-fall.ts` steps
at 120 Hz only during the throw or set-down. It records incoming normal speed and contact position separately for a
wall and the ground. Contacts within 180 ms play one thump. Rejoining players restore the host’s landed joint poses.

`sim/run/rescue.ts` owns the shared kit count, claimed cases, timed holds, carries, returns and failed rescue deadline.
The host validates distance, gaze and clear ground through `core/field-rescue.ts`. After a lift the carrier controls
motion, the passenger controls their camera, and the standing hiker keeps their gear. The map uses the carrier’s
current location. The same hiker rig drives first person, remote hikers, the throw, shoulder carry and kneeling.

## What a port would still need

These sim-like modules still use three.js math types and live under render/: the gait solvers (render/creature/spider-gait,
creature-gait), tree-crawl, objectives-runtime, and the encounters host. A port would split their maths out first.
render/creature/creature-model.ts, sim/creature/creature-articulation.ts and creature-gait.ts belong to the first creature
(public/creature/silence-creature.glb, assets/creature/) and are no longer loaded by the game; only tests use them.
