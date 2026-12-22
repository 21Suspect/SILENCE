# SILENCE: the art standard

One look for everything the player can see: a real, damp Baltic island in autumn, filmed on a camcorder. Nothing clean, nothing
cartoon, nothing that gives away that it is a game. If two things stand side by side, neither may look like it came from another game.
Every asset is measured against this page (`node tools/assets/texture-audit.mjs` prints the numbers).

## Texel density

| Surface | Texels per metre, median | Floor (5th percentile) |
| --- | ---: | ---: |
| In the hands (torch, tools, parts) | 2000 or more | 1200 |
| Anything the player can stand beside: walls, trunks, doors, furniture, machines | 1000 to 2000 | 800 |
| Rock, tunnel, tower and roof faces | 800 to 1500 | 600 |
| Ground underfoot | 700 to 1000, with relief | 600 |
| Signs and printed sheets | 1000 to 2000 | 900 |

- **No unique colour atlas on anything longer than 0.5 m.** Those surfaces use the shared library (`tools/assets/world-v2/library.py`,
  built with `Model(..., tiled=True)`): scanned colour, normal and roughness that tile, plus one small `macro` map of the prop's own for
  occlusion, moss and grime. One 4096 atlas on a chapel gave 126 texels a metre and cost 128 MiB; the library gives 2048 for nothing more.
- **Stretch** (longest over shortest texel axis) at the 95th percentile stays under 1.5 on faces wider than 3 cm. Round things are
  unwrapped round and along, never projected through. Grain runs along the timber. Bark runs up the trunk.
- **Neighbours never repeat in step.** Parts start at random offsets; big faces mix two scales or two materials.
- **Macro maps** are about 40 texels a metre: 256 for a small prop, 512 for a hut, 1024 for the largest building, never 2048 or more.

## Meshes

- Edges the player can get near are bevelled or broken; nothing meets at a perfect 90 degrees. Logs are round, boards have thickness, end
  grain and gaps, blocks are laid in mortar with real joints. Parts are fixed to each other by something you can see.
- Triangles go where the silhouette and the light need them. Budget for the full mesh: small prop 4k, machine or furniture 15k, hut 40k,
  hero building 80k. Flat faces are not subdivided. Detail finer than about 4 mm belongs in the normal map.
- **Every prop over 1500 triangles has levels of detail** (`node tools/assets/prop-lod.mjs <prop>`), each with its error in metres; the game
  picks the coarsest whose error is under half a pixel. The coarsest level should be under 5 % of the full mesh.
- `SUPPORT ... 0 FLOATING`, no z-fighting, no interpenetrating faces that show, no open backs where a player can stand.

## Colour and surface

- Albedo in linear light: weathered wood .10 to .25, bark .05 to .15, wet soil .04 to .10, rock .12 to .30, concrete .18 to .30, old white
  paint .45 to .62. Nothing under .02 or over .70. Saturated paint only on things people painted to be seen, and it is faded, chipped and dirty.
- Roughness .55 to .95 outdoors. Metal is mostly rusted or painted, so mostly dielectric. Moss on the north and the top, rain streaks under
  ledges, mud at the foot, rust below fixings.

## Memory and distance

- A texture is no larger than its density needs. On the GPU colour, normal and ORM maps are block-compressed with full mip chains.
- Whole-scene budget for uploaded textures: 900 MiB (it was about 3,000). Anisotropic filtering on everything seen at a slant.
- Alpha-tested foliage keeps its coverage in every mip, so trees do not thin out or shimmer with distance.
