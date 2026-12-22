# How the island is lit

One rule: **each kind of light is worked out in one place, and shade belongs to the light it shuts out.** Nothing paints darkness into a
colour, and nothing darkens the finished picture.

## The three lights

1. **The key light**, sun or moon (`render/world/sky.ts`): the forward pass, with its own shadow map near the eye and the island's map
   past it (`far-shadow.ts`). Shadow is the only thing that takes it away.
2. **The ambient light**, everything that does not come straight from the sun (`render/post/ambient-light.ts`).
3. **Made light**, torch, lamps, flares, fire: the forward pass, with their own shadows. Nothing else touches them.

## The ambient light

The materials are lit with one even sky light, because that is all a hemisphere light and a sky image can give. The resolve pass
(`atmosphere.ts`) takes it out again and puts the right one in, once per opaque pixel:

    new colour = old colour x (right ambient + key) / (even ambient + key)

A matt surface sends back its own colour times the light on it, so this is exact whatever the colour, and sunlight cannot be darkened by
it. What a pixel shines above the brightest matt surface was a torch, a lamp or a lit leaf, and is left alone (of a lamplit surface only a
small part is taken for ambient, `LAMPLIT_SHARE`). The right ambient is

| part | how much | where from |
| --- | --- | --- |
| open sky | the share of the sky the spot sees through the trees | `sky-field.ts`, a 2 m map of the island, three heights |
| light through the canopy | the rest, a dim green-gold | `AMBIENT.leafNoon`, `leafLow`, `leafNight` in `sky.ts` |
| light off the ground | on what faces down, strongest in a glade | `GROUND_ALBEDO` |
| creases | closes all three off | `ambient-occlusion.ts`, the nearest two metres |

The mist takes its brightness from the same sky map. The amounts for a low and a high sun are `AMBIENT` in `sky.ts`; in a development
build `window.__AMBIENT__` changes them live.

## Fine occlusion

Each direction keeps 32 sectors, and a thing in the depth buffer shuts only the ones between its front and `AO_THICK` behind it, so light
passes behind a blade or a twig. The older kind took everything under the highest point for solid, and each fern wore a dark halo.

## Rules for materials and models

- Baked occlusion goes to the occlusion term (`aoMap` or what the shader does with it), never into colour or vertex colour.
- No dark plant bases, trunk feet, contact blobs or darkened edges. If something looks unseated, its geometry or its ground is wrong.
- Loose ground (moss, needles, litter, dry soil, leaves) is never a mirror at a grazing angle: scale `specularColor` and `specularF90` down
  (`LOOSE_SHEEN` in `terrain.ts`). At full strength it turned moonlit moss white as snow and laid a grey veil over the floor by day.
- Colour maps are the surface's own colour in even light, between .02 and .55.

## Exposure and film

Exposure is fixed for each hour, the same indoors and out (`post/grade.ts`), never metered. Noon goes through AgX, low sun and night
through ACES (`Grade.film`): under a real canopy a sun patch is several times as bright as the shade beside it, and ACES turned those
patches orange and burned them.

## Comparing

`?perf-off=ambientLight` leaves the even light in, `?perf-off=ambientOcclusion` the creases open; both also through
`__SILENCE__.perf.switches`.
