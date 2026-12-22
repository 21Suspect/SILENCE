"""Library materials for the places of models_poi2.py (see tiled.py TILED). Each tint was set against the entry's mean in
public/world/materials/library.json, with `grey` taking the scan towards its own luminance first, so the linear albedo lands in
the art standard's ranges (docs/art-standard.md): concrete .18-.22, rock .12-.16, weathered wood .11-.16, old white paint .5."""

# Concrete: the trowelled, stained slab scan (the 'concrete' scan is board-marked, and its boards read as planks on a block).
_CONCRETE = dict(lib="slab", normal=1.0)
# Cloth and rope: the woven cotton is near black (mean .047), so these tints are large.
_CLOTH = dict(lib="canvas", moss=0, grime=.6, vary=.14, normal=1.1, grey=1.0)

RECIPES = dict(
    # Block and cast concrete take the plaster scan's soft mottle and fine grain: the trowelled slab's sharp speckle read as
    # granite on a block face.
    conc_block=dict(lib="mortar", tint=(.86, .92, 1.16), grey=.55, rough=.95, moss=.25, grime=1.0, vary=.26, normal=1.3),
    conc_old=dict(lib="mortar", tint=(.84, .9, 1.12), grey=.5, rough=.95, moss=.4, grime=.95, vary=.18, normal=1.4),
    conc_floor=dict(lib="slab", tint=(.98, 1.05, 1.2), grey=.55, moss=.36, grime=.95, vary=.2, normal=.8),
    conc_joint=dict(lib="mortar", tint=(.95, 1.0, 1.24), grey=.6, moss=.5, grime=1.0, vary=.12, normal=1.5),
    # Dry and hearth stones, one glacial stone each: the trowelled slab scan's mottle reads as weathered granite on a
    # rounded stone (the crag and lichen scans streaked and speckled, like wet slate or snow). A fifth are darker lichened ones.
    fieldrock=dict(lib="slab", tint=(.86, .87, .92), grey=.55, rough=.95, moss=.62, grime=.7, vary=.42, normal=1.5),
    fieldrock_dark=dict(lib="rock", tint=(1.75, 1.86, 2.0), grey=.6, moss=.9, grime=.55, vary=.25, normal=.9),
    flagstone=dict(lib="slab", tint=(.9, .91, .95), grey=.6, moss=.45, grime=.7, vary=.3, normal=1.3),
    # The mortar between laid stones: dirty lime, set well back.
    stone_mortar=dict(lib="mortar", tint=(.34, .36, .4), grey=.5, moss=.75, grime=1.0, vary=.25, normal=1.6),
    soot_rock=dict(lib="rock", tint=(.75, .72, .7), grey=.6, rough=.95, moss=0, grime=.9, vary=.12, normal=1.0),
    # The standing stones and the headstone are the same speckled scan as the fieldstones, one darker, one paler.
    menhir=dict(lib="slab", tint=(.74, .76, .8), grey=.6, rough=.95, moss=.85, grime=.75, vary=.42, normal=1.8),
    granite=dict(lib="slab", tint=(1.06, 1.08, 1.14), grey=.7, rough=.9, moss=.55, grime=.85, vary=.3, normal=1.0),
    gravel=dict(lib="slab", tint=(.8, .79, .8), grey=.4, rough=.95, moss=.12, grime=.8, vary=.5, normal=1.2),
    # Timber left standing in the weather for decades: silvered, the warm brown gone grey.
    weathered=dict(lib="timber", tint=(1.04, 1.01, .97), grey=.45, moss=.4, grime=.9, vary=.28, normal=1.25),
    # Staves of an open-weathered tank: wet, dark timber, streaked from the rim.
    stave=dict(lib="timber", tint=(.86, .9, .96), grey=.2, moss=.4, grime=1.0, vary=.3, normal=1.25),
    char_wood=dict(lib="bark", tint=(.27, .26, .25), grey=.9, rough=.82, moss=0, grime=.3, vary=.18, normal=1.8),
    hoop_iron=dict(lib="iron", tint=(.62, .56, .52), grey=.2, metal=.4, rough=.95, moss=.1, grime=.6, vary=.12, normal=1.0),
    pipe_rust=dict(lib="iron", tint=(.92, .8, .72), metal=.35, rough=.95, moss=.1, grime=.55, vary=.1, normal=1.0),
    tin_burnt=dict(lib="sheet", tint=(.6, .46, .38), grey=.35, metal=.2, rough=.9, moss=.15, grime=.8, vary=.2, normal=1.0),
    rope_hemp=dict(_CLOTH, tint=(3.5, 2.9, 2.1), vary=.1),
    rag_red=dict(_CLOTH, tint=(3.2, 1.3, .85)),
    rag_pale=dict(_CLOTH, tint=(3.0, 2.85, 2.4)),
    felt=dict(_CLOTH, tint=(2.1, 1.75, 1.3)),
    bone=dict(lib="mortar", tint=(1.66, 1.64, 1.48), grey=.6, rough=.62, moss=.2, grime=.8, vary=.14, normal=.6),
    candle=dict(lib="mortar", tint=(2.05, 1.96, 1.6), grey=.8, rough=.45, moss=0, grime=.5, vary=.08, normal=.35),
    ashes=dict(lib="mortar", tint=(.55, .56, .58), grey=.9, rough=1.0, moss=0, grime=1.0, vary=.45, normal=2.2),
    # Painted steel: the chipped green enamel, faded. Door, pump, valve body.
    paint_green=dict(lib="paint", tint=(1.75, 1.55, 1.75), grey=.2, metal=.1, rough=.8, moss=.05, grime=.6, vary=.1, normal=1.0),
    paint_white=dict(lib="sheet", tint=(3.05, 3.05, 2.95), grey=.85, metal=.05, rough=.6, moss=.15, grime=.85, vary=.08, normal=.7),
    brass_old=dict(lib="sheet", tint=(2.1, 1.55, .66), grey=.9, metal=.65, rough=.5, moss=0, grime=.5, vary=.1, normal=.5),
    leather=dict(lib="mortar", tint=(.58, .29, .14), grey=1.0, rough=.55, moss=0, grime=.6, vary=.12, normal=1.3),
    bottle_glass=dict(lib="iron", tint=(.42, .92, .48), grey=1.0, metal=0, rough=.15, moss=0, grime=.5, vary=.08, normal=.2),
    # Faded paint on a shelter's boards: a green that has gone nearly grey.
    painted_shed=dict(lib="painted", tint=(.6, .72, .66), moss=.35, grime=1.0, vary=.14, normal=1.0),
)
