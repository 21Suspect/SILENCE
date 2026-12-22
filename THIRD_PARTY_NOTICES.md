# License and asset notices

The root MIT license applies to original SILENCE code, procedural geometry, original
creature model/materials, original sky assets, and original audio synthesis.
Third-party content retains its own license; the MIT license does not replace it.

- Poly Haven scanned textures and botanical assets: CC0-1.0. Source URLs and attribution
  are recorded in `public/textures/texture-attribution.json`,
  `public/plantassets/attribution.json`,
  `public/plantassets/forest-variety/attribution.json`,
  `public/torch/attribution.json`, and `assets/world-v2/scans/attribution.json`.
  Fourteen prop atlases include baked derivatives of the additional scans.
- Original creature and sky provenance: `public/creature/attribution.json` and
  `public/sky/attribution.json`.
- The moon's face (`public/sky/moon.webp`) is not an original sky asset: it is baked from
  NASA's CGI Moon Kit (credit: NASA's Scientific Visualization Studio, from Lunar
  Reconnaissance Orbiter camera data). Source and checksum are in `public/sky/attribution.json`.
- npm dependencies retain the licenses distributed in their respective packages.
- The compact models use meshoptimizer by Arseny Kapoulkine. The build uses
  the meshoptimizer encoder and the browser loads the WebAssembly decoder
  distributed with Three.js. Its [MIT notice](public/meshoptimizer-LICENSE.txt)
  also ships at `/meshoptimizer-LICENSE.txt` in the built game.

The recording `public/audio/scary sound.mp3` was supplied by Fabian Vinke, who
confirmed permission to redistribute it with this project on November 10, 2026.
It is third-party audio and is not relicensed under the project's MIT license.
No separate license grant for reuse outside this project has been supplied.
Reference images and local hosting/account configuration are not included.

## Forest ambience recordings

The files in `public/audio/ambience/` are field recordings by Joseph Sardin from
[bigsoundbank.com](https://bigsoundbank.com) (sounds 2749, 1348, 0110, 0555, 0904 and 0429), released under
CC0 1.0 (public domain). They were trimmed, levelled and looped for the game by
`tools/assets/audio/ambience.py`. Details are in `public/audio/attribution.json`.

## Terrain erosion filter (MPL-2.0)

`game/sim/world/erosion-filter.ts` is a TypeScript port of Rune Skovbo Johansen's Advanced Terrain Erosion Filter ("Fast and
Gorgeous Erosion Filter", blog.runevision.com; Shadertoy wXcfWn; copyright 2025 Rune Skovbo Johansen), made from the Rust CPU
mirror in bevy_erosion_filter 0.1.1 (src/cpu.rs). Both are under the Mozilla Public License 2.0, and so is that file (file-level
copyleft: https://mozilla.org/MPL/2.0/). The gradient noise it carries (Inigo Quilez's `noised`) is MIT. The rest of SILENCE stays
under its MIT license.

## Mountain rock scans

`public/textures/mountain/` packs CC0-1.0 Poly Haven scans (two textures and two scanned rock models rendered flat); sources,
authors and how each was made are in `public/textures/mountain/attribution.json`.

## Creature skin layers

`public/creature/layers/` holds the scans the game lays over the Listener's baked atlas (game/render/creature/creature-skin.ts),
packed grey by `tools/assets/creature-v2/layers.py`; sources, authors and the packing are in
`public/creature/layers/attribution.json`. The tissue, hide and bone layers are CC0-1.0 Poly Haven scans (leather_red_02,
mud_cracked_dry_03, worn_cracked_plaster). The skin layer is packed from Quixel Megascans' "Animal Flesh" (rkqos3p0), which is
not CC0 and is not covered by the MIT license: it is used under the Megascans/Fab license of the person who downloaded it, which
does not allow redistributing it as a standalone texture. `layers.py pack` without `--skin` packs the CC0 Poly Haven
brown_leather in its place.
