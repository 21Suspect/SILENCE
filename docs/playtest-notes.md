# SILENCE desktop playtest

The [design checklist](silence-overhaul.md) covers the intended player experience. These measurements describe this build on a single Windows PC. Internet delivery and two people finding their own way around the island still need a live session.

## First trip and endings

- On island 7741 the player started at the bed and reached a first packing slip in about one minute. Movement and interactions used the normal keyboard controls. The test aimed the camera programmatically. Checking a case revealed a work assignment on the paper map. Switching between all three plans left the repairs alone. The paper map was also checked at 1152 × 720, 1366 × 768, 1440 × 900 and 1920 × 1080.
- The browser checks staged travel between interaction sites. The launch left after a muffled cord pickup, the two repairs, three pulls and a separate cast-off. The pump ran for 105 seconds before the gallery unlocked. A boarding check followed the helicopter through touchdown and the door prompt into the departing aircraft.
- In the movement simulation, scouts walked to actual prompts with hearing, pursuit, inventory and the five-day clock active. They sprinted until a catch and walked after waking. The boat and mine scouts knew case positions and discovered the contents on opening them. The airlift scout knew the placements and had the worst generator luck. These timings are lower bounds for exploring players.

| Route | Completed | Runs with a catch | Time spent playing |
| --- | ---: | ---: | ---: |
| Boat | 9 of 9 | 1 | 2–6 min |
| Mine | 7 of 7 | 4 | 8–28 min |
| Helicopter | 3 of 3 | 3 | 23–31 min |

On island 2, sprinting past the den every day used up all five lives. Switching to walking after the first capture let the scout finish. After the helicopter touches down there are about 28 seconds for boarding. Missed flights, low fuel and retrieving dropped or stored gear also have automated coverage.

## The Listener and co-op

In ten controlled encounters with a stationary player, breathing normally led to ten catches. Stopping the breath on the warning or keeping the torch on the face prevented a catch in that observation window. Overholding until a gasp caused seven catches. These are isolated fixtures. A fresh footfall, a blocked beam or a late reaction changes the outcome.

The rig was also exercised on 144 paths covering about 2.14 km. The pass with adjusted turning and planted feet had 38 overlapping limb samples across eight paths, down from 186 samples across 36 paths. Extreme pivots near trees can still clip.

Two desktop browser contexts used the real relay, including a join, separate bicycles, a shared door, a mark, a disconnect and gear recovery. Each player served as rescuer in a separate test. We checked the shared strike, collision and landing, passenger mouse control, setting down, a first-aid hold, a crew wipe, the next dawn and both players leaving by boat. The live test uses staged locations. Four-client room tests and simulated latency cover the protocol. Public hosting is a separate step, described in the [IONOS handoff](ionos.md).

Stereo recordings from the game were reviewed with the corresponding camera frames. The encounter uses the creature's voice. A fast wall contact and ground impact merge into one thump when closer than 180 ms. Two capture-and-rescue recordings peaked at −4.26 and −3.26 dBFS, without clipped samples.

## Browser measurements

Chrome using D3D11 on an RTX 5070 Ti, island 7741, comparing revision `add39c6` with the overhaul. The frame probe used native 1920 × 1080, the high preset and the in-game limiter disabled. The browser topped out around 165 Hz. The default game cap is still 60 FPS. Each row gives the median of three warm 360-frame samples, with the creature parked. The walking sample holds forward for the same number of frames, so the distance varies with FPS.

| View | Original FPS | Overhaul FPS | Original p95 frame time | Overhaul p95 |
| --- | ---: | ---: | ---: | ---: |
| Cabin exterior | 164 | 165 | 6.2 ms | 6.2 ms |
| Day trail | 134 | 165 | 12.2 ms | 6.2 ms |
| Woods | 165 | 165 | 6.2 ms | 6.2 ms |
| Night with flashlight | 123 | 165 | 12.2 ms | 6.2 ms |
| Walking | 135 | 165 | 12.2 ms | 6.2 ms |

The trail submitted about 3.39 million triangles per frame, down from 6.42 million. Estimates for the uploaded scene textures fell from 4,312 to about 3,040 MiB. This count excludes render targets and driver overhead. The monitor cap hides some differences in light views.

A warm local development load took about 64 seconds to settle on the original revision. The new development builds settled in roughly 10–16 seconds in repeated warm checks. The time to a usable start button and the time when every nearby job finishes are different measurements. The production build over loopback took 18.2 seconds to the enabled start button in a fresh Chrome profile and 12.5 seconds on repeat. Resource Timing in the main page reported 223.93 MB transferred on the first load and 0.08 MB on repeat. Worker traffic is separate. A slower connection can take considerably longer on a first visit.

We compared matching camera positions and daylight at the mine, shoreline, road, mountains, cabin, launch and landing pad. A separate flight checked the distant chapel and helipad materials on approach, retreat and re-entry. Full textures returned without a second network download. The GPU samples of the small landing pad texture differed from the corresponding full mip by at most one 8-bit channel value.

## Repeating the checks

Use the [repository commands](../AGENTS.md). For individual pressure walks, use a single worker and run one of these from the root.

```sh
node --experimental-strip-types --no-warnings tools/playtest/escape.mjs --seed 7741 --route boat --pace adapt --search --creature --trace
node --experimental-strip-types --no-warnings tools/playtest/escape.mjs --seed 2 --route mine --pace adapt --search --creature --trace
node --experimental-strip-types --no-warnings tools/playtest/escape.mjs --seed 7741 --route helicopter --pace adapt --creature --luck worst --trace
```

For a new playtest, record when the player first recognizes a useful lead, how far they walk between decisions, and which actions they believe drew the Listener. The [island survey](island-survey.md) explains the pacing log and optional developer atlas.
