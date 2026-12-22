# SILENCE: the next level

> Done. What comes next is in [new-direction.md](new-direction.md).

What this pass changes and the contracts its parts share. Direction comes from the user's brief "Island horror game: direction
brief" (22 December 2026). `docs/game-design.md` stays the design of record; where the two differ, this page says so. The new
creature is designed elsewhere: nothing here touches the Listener's body, rig, gait or voice.

## What is wrong today (audit, seed 7741)

- Each of the 19 places is one prop on an empty lawn in a uniform wood. There is a red case to open and nothing else to do.
- Being chased has no readable answer. Standing still works, but nothing in the world says so or offers somewhere to go.
- The junction posts carry no names, and the map is the only way to know which way you are walking.
- 13:00 is lit like dusk: one blue murk, no contrast between sun and shade, so night has nothing to be worse than.
- The other hikers are flat-coloured toy figures.
- 20 s to the first playable frame with 1.4 s of CPU work in it; 7 ms of CPU and GPU a frame at 3440 x 1440 on an RTX 5070 Ti.

## Decisions

| Question in the brief | Decision for this pass | Why |
| --- | --- | --- |
| Blind, or weak sight? | Stays blind | Every rule and hint is built on it, and it is the user's call. Hides work with a blind creature |
| Keep the island or rebuild it? | Keep the shape and the seeds; fill it | It was compacted on 15 December |
| Pickups or tasks? | Keep the three escapes; give places a job of their own | Each is loud, takes time and is a choice |

## 1. Hides

A hide is a closed place its legs cannot reach into. Five kinds, 10 to 14 on an island, never more than about 90 m of path apart
near the places the run sends you to. All dimensions are metres in the prop's own frame (y up, +z is the front).

| Asset | What | Stands at (`enter`) | Eye (`eye`) | Looks at (`look`) | Look limits yaw, pitch |
| --- | --- | --- | --- | --- | --- |
| `hide_log` | A hollow fallen oak, 4.2 long along x, open at +x | 2.6, 0, 0 | .9, .55, 0 | 3, .6, 0 | 35, 15 degrees |
| `hide_boat` | A rowing boat upturned on trestles, 4.2 along x, open under +z | 0, 0, 1.5 | 0, .36, .1 | 0, .36, 3 | 55, 12 |
| `hide_locker` | A steel tool locker, 1.1 x .62 x 2.0, louvred doors | 0, 0, .95 | 0, 1.56, 0 | 0, 1.5, 3 | 28, 14 |
| `hide_cellar` | A root cellar: turf mound, stone face, plank door, 3.2 wide, 3.6 deep | 0, 0, 2.3 | 0, 1.25, .6 | 0, 1.2, 4 | 26, 14 |
| `hide_culvert` | A concrete drain under a bank, bore 1.1, 3 long along z | 0, 0, 2.2 | 0, .55, .5 | 0, .5, 4 | 32, 14 |

- **Getting in:** hold E 0.5 s, heard at 18 m. Crouched: 1.4 s, heard at 5 m. Getting out is the same.
- **Inside:** no footsteps, no torch, no throwing, hands away. The view is limited as above. Turning faster than 100 degrees a second
  creaks (heard at 6 m, at most one every 1.2 s): *look slowly*.
- **Safe unless it knows.** It cannot catch a hidden hiker it did not hear go in. If it heard them (within 1.5 s) from closer than 14 m
  as they got in, or hears a creak from closer than 6 m, the hide is **compromised**: it comes, puts its claws on it (2.5 s of warning),
  and takes them if they are still there. A creak-compromised hide is forgiven if they keep still for 6 s.
- **It learns.** A search visits the nearest hide within 12 m of the sound, stops and listens there. A hide used twice while it was
  hunting that night is checked first the next time. So a hide buys a hunt, not a night.
- One hiker to a hide; the host decides who got in. Dying, dawn, leaving and disconnecting all empty it.

## 2. Places with a job

Each works once a day (until the next dawn), is a hold, and is decided by the host.

| Place | Job | What it buys | What it costs |
| --- | --- | --- | --- |
| Chapel | Ring the bell (hold 1.4 s) | Five tolls, heard by the whole island: at night it runs there and searches | You are standing at the chapel |
| Water tower | Wind the siren (hold 3 s); it starts 12 s later and wails 25 s | A running source it goes to and stays at. The delay is your head start | The loud ratchet while you wind (45 m) |
| Lookout | Sight along the fire finder at the top (hold 4 s) | Rings up to three unopened cases within 320 m on the map. At night also says roughly where it is walking | The climb, and being up there |

## 3. Flares

Rule 3 of the design ("light holds it") in the hand. Carried like pebbles, two at most, five on an island. **G** strikes one and
throws it about 4 m. It burns 28 s. While it burns the Listener will not cross a ring 7 m round it and cannot take anyone inside; it
circles at the edge. It is loud to strike (25 m), so it tells it where you are. Seen by the whole crew.

## 4. Finding your way

- Every trail junction gets a finger post: one arm per way out, pointing along the path as it leaves, with the name of the next place
  that way and the distance along the path.
- Click the paper map to pin a spot. A thin compass strip at the top of the view shows north and, if there is one, the pin's bearing.
  It never points at anything the crew has not found. A setting hides it.

## 5. The island, its light and its people

Modelled in Blender through `tools/assets/world-v2`: the five hides, and wayside sites that make a stretch of trail somewhere. The day
gets real sun and real shade; night stays the clear blue the user chose and the exposure stays fixed. The hikers become dressed people
on the same joints, so every pose and animation keeps working.

## Rules for the code

- `game/sim` stays free of three.js and the DOM. Rules are pure modules with tests; the drawing and the prompts live in `game/render`.
- Co-op: the host owns shared state. Follow how pebbles do it (`game/sim/player/pebble-pocket.ts`, `game/core/party-game.ts`).
- `game/core/engine.ts` gets wiring only, in as few lines as possible: several of these land in it at once.
- Keyboard, touch, reduced motion and rebinding work for anything new, and prompts go through `game/render/props/interaction.ts`.
