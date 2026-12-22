# The forest as an ecosystem

The user on the forest, 2026-12-22: "zero coherence, trees are just cutting over with the floor, vegetation is just slapped in there with no
real care, there is zero harmony, together with the world generation it needs to feel and look like actual NATURE and not just props and
vegetation slapped onto a textured mesh."

This is the contract for the rebuild. Each part has an owner; the types and the files each owner may touch are fixed here so the parts can be
built at the same time.

## What is wrong today

- Every tree is its own dice roll on a 5.3 m grid. Species, height and girth are independent of each other, of the neighbours, of the slope and
  of the water. There are no stands, no generations, no edges.
- Nothing stands between 0.5 m and the crowns. A walk is bare poles of one age on a lawn.
- The ground shader picks moss and litter from noise that knows nothing about the trees above it. The plants read a third, separate noise.
- A trunk meets the terrain in one hard line. The ground mesh has a vertex every 67 cm, so it cannot rise to a root.
- Dead wood is strewn evenly, in every direction, with no tree it came from.

## The chain: one cause for everything

    land form -> site (water, soil, shelter, sun) -> stand (who lives here, how old, how it was last disturbed)
              -> trees, by generation -> light on the floor -> young growth, shrubs, ferns, dwarf shrubs, moss
              -> dead wood and litter from those very trees -> the ground's own material and shape

Nothing may read a noise of its own for something this chain already decides. If a fern, a moss patch and the moss in the ground shader stand in
the same hollow, it is because they read the same `wet`.

## 1. Site and stand (owner W: `game/sim/world/`)

`site.ts`, pure, from `landform()` (never `heightAt`: the far forest bakes on another height grid and must get the same trees), on an 8 m
raster in cached tiles, read bilinearly:

```ts
export type Site = {
  slope: number;      // rise over run
  south: number;      // -1 north-facing .. 1 south-facing, scaled by the slope
  height: number;     // -1 hollow or valley floor .. 0 mid-slope .. 1 ridge or knoll (landform against its means at 24 and 70 m)
  wet: number;        // 0 dry .. 1 waterlogged: hollows, flat ground low over the river and lake; less on slopes and ridges
  soil: number;       // 0 bare rock .. 1 deep (rockMask, slope, ridges)
  exposed: number;    // 0 sheltered .. 1 open to the sea wind (coast distance, height, ridge)
};
export function siteAt(x: number, z: number): Site;
```

`stands.ts`, on the site:

| stand | where | canopy | floor |
|---|---|---|---|
| `pine` | ridges, knolls, thin soil, the coast | open Scots pine, 11-16 m apart, crooked near the sea, some old giants | heather, bilberry, lichen, bare rock, needles |
| `spruce` | the default: mid and north slopes | closed spruce, 4-8 m apart in tight groups, dark, dead lower limbs | carpets of feather moss with needles between; bilberry and fern in half of it, small herbs; young spruce crowding the gaps |
| `wet` | hollows, streamsides, lake shore | birch in clumps of 2-4 stems, thin spruce, snags | tall fern, sedge tussocks, deep moss |
| `oak` | sheltered south slopes with deep soil | wide oaks 12-18 m apart, birch between | leaf litter, bramble and hazel, fern, spring flowers |
| `young` | a windthrow, burn or felling 10-30 years ago | few survivors, dense birch and spruce 1.5-8 m | grass, bilberry, logs lying one way |
| `heath` | wind-cut coast and high ground | scattered low pine and birch | heather, grass |

```ts
export type StandKind = 'pine' | 'spruce' | 'wet' | 'oak' | 'young' | 'heath';
export type Stand = Record<StandKind, number> & {   // weights, sum 1
  kind: StandKind;        // the leading one
  age: number;            // 0 just disturbed .. 1 old growth; patches 40-90 m across
  gap: number;            // 0 closed .. 1 the middle of an opening where a giant fell (6-14 m across, more in old stands)
  storm: number;          // direction the wind threw the trees here (radians); one prevailing wind, turned a little by the land
};
export function standAt(x: number, z: number): Stand;
/** What the ground is made of here, 0..1 each: the terrain bakes it per vertex and the plants read it too. */
export type Floor = { needles: number; leaves: number; moss: number; heather: number; shade: number };
export function floorAt(x: number, z: number): Floor;
```

Borders between stands are 8-20 m wide and ragged (warp the coordinates), and species mix across them. A stand is 50 to 150 m across, so one walk
crosses three or four and each feels like somewhere. `biomeAt` stays, with its meaning for the other systems, but is now derived from the stands
(`grove` from oak and wet, `heath` from heath and part of pine), so audio, map and ground agree with the trees. The map's forest art must still
make sense.

## 2. Trees by generation (owner W: `placement.ts`)

In each cell, oldest first; each generation is thinned by the ones before it. Competition is by crown, not by trunk: a tree keeps others of its
own layer out of `space`, and only the root plate (`footprint`) keeps out everything.

1. **Giants** (0-2 a cell): height 1.0-1.2, width at the top of the range, `space` 8-11 m. Near a giant the canopy is thinner and a ring of
   young of its own species stands beyond its crown.
2. **Canopy**: grouped, not even. Pull candidates towards group centres 9-15 m apart so there are clusters of three to seven and lanes between.
   In a group the middle trees are tall and thin, the outer ones shorter with deeper crowns.
3. **Suppressed**: .45-.7 of the canopy's height, thin, under it. Spruce mostly.
4. **Young growth** (`young`, new list): 0.6-8 m. In gaps, at path edges, round giants, along nurse logs, and as thickets in `young` stands. In
   patches, tallest in the middle of the patch, never sprinkled.

Height and girth go together: open-grown trees are stout, crowded ones slim. The size counts of a stand must fall like a real forest's: many
small, few large.

```ts
export type LayoutTree = { x; z; y; height; width; yaw; kind; seed;     // as today
  lean?: number;        // the direction (radians) it leans or grows towards: a gap, downhill, or away from the sea wind
  old?: boolean };      // a giant
export type YoungTree = { x; z; y; tall: number /* metres */; kind: number /* 0-7 */; yaw; seed; dense: number /* 0 thin .. 1 bushy */ };
export type LayoutCell = { ...today; young: YoungTree[]; snags: LayoutScatter[] };   // snag: size = height in metres, variant = trunk radius
```

**Dead wood has a cause.** A log lies within 25 degrees of `storm`, thicker in old and wet stands, crossed only in windthrows. Its root plate or
broken stump stands at its foot. Snags stand in wet and old stands. Branches lie under crowns and round logs, not in the open. Cut stumps only
within 120 m of the logging camp, the cabin, the saw yard and the road; elsewhere a stump is a broken one.

**Boulders** come out of thin soil and slope foots in families: one large, two or three medium against it downhill, small ones round them, all
bedded a quarter to a half deep.

Limits that must hold: canopy trees on the island no more than today's 10,100 plus 5%; nothing on paths, roads, pads or in water (the existing
exclusions); the creature climbs trees of height .71 and over with a trunk radius of .44 or more, so every 40 m circle of forest keeps at
least three; paths and the creature's ways stay open (`tools/playtest/nav-probe.mjs`); a cell costs no more than 1.3 times today's.

## 3. The ground's shape and seam (owner G: `terrain*.ts`, `ground-*.ts`, new `ground-seat.ts` and `ground-blend.ts`)

Nothing may meet the ground in a line. Two halves:

- **Seats.** Round each canopy tree within about 38 m, a small mesh of soil that swells up from the terrain and onto the trunk: about 24 round by 7
  rings, out to 1.4-2.6 m, .10-.30 m high at the bark, with ridges along the model's real root arms and hollows between, uphill side built up and
  downhill side falling away to bare root. Its outer edge dips under the terrain. It is drawn by the near ground's own material in world space, so
  it is the same soil without a border. Giants get larger ones. The same maker seats boulders, logs and stumps with a lower collar of moss and
  litter, and lays a pit and mound at every root plate. Visual only: nothing in the simulation moves.
- **Blend.** Bark, stone and dead wood take the ground's own surface over their lowest 15 to 45 cm: the height above the local ground (the trees
  already carry sixteen ground heights round the foot) plus noise and the material's own relief decide where moss and needles climb, higher on
  the north side and in the roots' crotches. Sample the ground arrays in world space with the same layer weights. Fades out by 25 m.

**The ground's material** reads the floor from per-vertex data (`floorAt`, one new vec4 attribute; `shade` can share), not from its own noise. Fine
noise may only fray the borders. Needles are the brown, dry-looking bed under spruce; moss is deep on wet ground and north sides; leaves lie in
drifts in hollows and against roots; pine heath is raw humus, lichen and rock. The far ground (`far-forest-bake.ts` groundA/B) reads the same.

**Harmony.** One palette, measured on screen at noon in shade: every green within hue 62-105 degrees and saturation under .5; no plant greener
or more saturated than the moss it stands in; dead matter hue 20-42. Today's blue-green grass on teal ground is out.

## 4. Trees and young trees as models (owner T: `conifer.ts`, `broadleaf.ts`, `tree-parts.ts`, new `young-trees.ts`, `forest.ts`)

- Canopy spruce: dead lower limbs with fine twigs from 1.5 m to the live crown, hung with lichen; live crown lower on the group's outer trees.
- Trunks taper and are straight, or bent for a reason (`lean`). No S-curves as a rule.
- A real foot: three to six root arms that leave the trunk at .3-.8 m, run out 1-2.5 m, fork, and dive. Export the arms' directions so the seats
  follow them.
- Birch in clumps from one foot. Giants with broken tops, heavy limbs and burls. Snags: bare, bark peeling, woodpecker holes, a broken top.
- **Young trees**, the biggest change at eye level: spruce 1-7 m, branched to the ground, whorls visible; pine; birch whips and small crowns;
  oak and hazel bushes. Under 1,500 triangles near, 200 beyond 25 m, impostor or fade beyond 70 m. They cast shadows and move in the wind.

## 5. The floor's plants (owner U: `undergrowth.ts`, `ecology.ts`)

Drifts, not singles. A layer covers its ground (bilberry 70-95% inside a patch, 4-15 m across) and ends in a frayed edge, with the next one
beginning in it. Each stand has its own two or three dominant plants, as in the table; no stand has all of them. Grass needs light: gaps, path
margins, heath, young stands, never a lawn under closed spruce. Plants stand *in* moss and litter: their lowest centimetres darken and take the
ground's colour, and they thin out on trodden earth. Ferns arch over logs and hug the wet foot of slopes. New plants: bilberry, heather, bracken,
sedge, bramble (models and atlas from the art side: `public/plantassets/floor/`).

## 6. Budgets

Measured at 3440 x 1440 against the state before: day in the woods at least 90% of the frame rate, night with torch the same; streaming
rebuilds stay in their slices; no frame over 25 ms while walking; no pops; the forest's added GPU memory under 120 MiB.

## 7. How it is judged

Stills at fixed places, one portrait for each stand at 07:20, 13:00 and by torch, eye height 1.69 m, plus a close look down at a trunk's foot, a
boulder's and a log's. The questions: could this be a photograph's composition? Can you tell which stand you are in with the tree crowns covered?
Is there one line anywhere where an object meets the ground? Does anything look placed?

In numbers (tests): the site decides the stand (wet stands lie lower than pine stands); sizes fall as in section 2; trees cluster at 5-15 m and
keep apart at under 2 m; logs share a direction; every young tree stands in light or in a thicket; the near and the far layout give the same trees.

## 8. Walking through it (`sim/world/stem-sway.ts`, `tread.ts`, `render/world/walk-bend.ts`)

The wood must not be a cage of sticks. The user, 2026-12-22: smaller thin trees should be "partially pushed aside by players as they walk",
cleanly, "not some weird fake bending as soon as a player touches a branch", mostly "from walking into the main stem/trunk".

- **Young trees** have no colliders. Meeting the stem between knee and chest leans it out of the body's way (a whippy one clear of the
  whole capsule, a stiff one as if a shoulder turned), held while the body is there; released it swings back past upright once or twice.
  A 1.5 m sapling is quick (1.8 Hz), a 7 m tree slow (.6 Hz). Passing through the crown only stirs it, a fifth as much, and not at all
  standing still.
- **Thin standing trees** (bark radius at hip height under 7 cm, which a person can shoulder aside; hardly any grown tree is that thin) no longer stop a
  hiker on foot, who slows by a fifth at most. Their colliders stay in the lists, marked `yields`, so the creature, bikes, thrown stones
  and sight see them as before. Thicker trees block as they did.
- **Low plants** stay down where a hiker has just stepped and rise again over about two seconds.
- All hikers of the crew do it. No noise is made for the Listener. `perfOn('stemBend')` switches the whole of it off; reduced motion keeps
  the push and drops the bounce and lag.
- At most 16 stems bend at once (the largest and nearest). The shaders find a bent instance by where its foot stands, so nothing is
  written to instance buffers and a bend carries across a batch rebuild and both levels of detail.
