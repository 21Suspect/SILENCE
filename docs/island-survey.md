# SILENCE • Island survey

The map opens on the whole island. Each player can choose an escape on the map or at the cabin notice board. A plan records parts, repairs and packing slips. The map shows your position, searched cases, gear you left behind and deliberate crew marks. Only the separate developer atlas draws a solution.

## Size and travel time

These are estimates from the paths on the survey. They assume flat travel at constant speed. They exclude searching, acceleration, turns, dismounts, detours, hiding, sprinting, stamina recovery and repairs. A player can also cut across the woods.

| Island | Seed | Previous sweep | Compact island | Walking at 1.8 m/s | Cycling at 7 m/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stillfold | 7741 | 694 m | 576 m | 5 min 20 s | 1 min 22 s |
| Kettle Holm | 1842 | 789 m | 484 m | 4 min 29 s | 1 min 9 s |
| Cairn Isle | 3903 | 685 m | 544 m | 5 min 2 s | 1 min 18 s |

The sweep starts at the porch, checks four plausible sites on the cabin side of the water, and ends at the launch. The bicycle reaches 8.4 m/s on the road and about 5.8 m/s on rough ground. A heavy load reduces the cap by a fifth. A sprint reaches 5.6 m/s for up to nine seconds. Speeds come from [bicycle.ts](../game/sim/player/bicycle.ts) and [stamina.ts](../game/sim/player/stamina.ts).

Stillfold's coastline encloses about 0.86 km², down from 1.02 km². A two-metre grid inside the coast, excluding the lake and the land beyond the mountain foot, covers about 0.52 km², down from 0.68 km². That second figure includes rivers, beaches and steep ground. The two road approaches bend inland independently before reaching a tunnel. Look at each portal from the road and from the side to check the rock behind the arch.

## Developer measurements

These distances assume the player knows the hiding places. Each trip is one plausible order. They are useful for comparing routes and do not predict how long a new player will take.

| Seed | Launch | Mine | Helicopter |
| ---: | ---: | ---: | ---: |
| 7741 | 554 m | 1,357 m | 2,874 m |
| 1842 | 356 m | 1,576 m | 2,727 m |
| 3903 | 344 m | 1,405 m | 1,924 m |

The planner joins the nearest trail for each leg, follows the shortest connected sequence of trail samples and adds the unmarked approaches. It uses direct distances on short or disconnected legs. Changing the stops changes where you enter the trail network. An extra stop can sometimes produce a shorter estimate. The boat and mine comparisons use the shorter of two pickup orders. The flight estimate visits the fuses, radio, fuel and lights in stages, with the final heavy carry last. Earlier drafts in the atlas come from this design pass.

For each of three layouts the site checker sampled 39 standing positions at each of 22 targets. These include the eight latches, four cased parts, seven helicopter items and three repair stations. On all three layouts, every target had at least one unobstructed ray through the fixed prop geometry and within interaction range. The standing surface uses the terrain and seated model colliders. The checks do not prove a player can navigate the route or see through a live scene. Trees, doors, moving hazards and runtime mesh support need first-person inspection.

## Reproduce the drawings without WebGL

The canvas package is optional and installed in ignored scratch space. There is no runtime dependency on it. Run from the repository root, one island at a time. Use a fresh tag when preserving earlier results.

```sh
npm install --prefix work/map/renderer --no-save --ignore-scripts @napi-rs/canvas@0.1.80
node --experimental-strip-types --no-warnings tools/playtest/survey.mjs 7741 review
node --experimental-strip-types --no-warnings tools/playtest/chart.mjs 7741 review
node tools/playtest/atlas.mjs review 7741
```

The output is in `work/map`. The paper PNG is the actual canvas drawing. The sites PNG and the route overlays are diagnostic. To compare two saved layouts, give `chart.mjs` the older tag as its third argument. To bundle multiple islands, draw each with the same tag and give `atlas.mjs` their seeds after the tag. The generated `silence-atlas.html` is self-contained and keeps solutions hidden until requested. The tools do not start a web server, browser, renderer or game loop.

## Live review

In a development build add `?seed=7741&pacing` to the URL. Start a fresh run or call `__SILENCE__.pace.reset()` at the porch. Read `__SILENCE__.pace.report()` after the trip. The log lives only in that tab and clears on reload. It counts active simulation seconds on foot, on a bicycle, standing still, in the map or another panel, in a hold interaction and near the Listener. A relocation or a capture breaks the trip. `longWalks` lists stretches with at least a minute of movement between recorded events. A place banner, plan change, discovery, repair or nearby threat divides the walk. Use the resulting coordinates to review those stretches. A fork in a trail or a distant sound can still matter even if the logger missed it.

- Start without the developer atlas. Try to identify which items are needed, search one empty case, use a clue and remember a find. Measure time to the first decision and the first useful discovery.
- Try both a quiet and a noisy release of the starter cord. Follow the Listener's movement and verify that the consequences match what the player hears.
- Walk and ride the same route. Dismount, drop a part, get caught, return after dawn and finish. Check that the cases are grounded and accessible and that the bell and lid never obstruct their contents.
- Split four hikers across two jobs. Check that a search on one client opens exactly one case on each screen and a simultaneous pickup awards exactly one item. Disconnect its holder, recover the item and finish together.
- Compare three islands with new players. If the area still feels too large, try bringing the distant repair stations closer to the inhabited part of the island, then compare time spent searching and time spent in transit.
