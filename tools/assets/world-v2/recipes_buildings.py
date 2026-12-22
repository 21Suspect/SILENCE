"""Materials for the chapel, the relay hut, the lookout and the mast (tiled.py picks them up). Same fields as tiled.TILED.

Tints are chosen from the library means (public/world/materials/library.json) so albedo stays in the art standard's ranges:
timber (.15, .13, .10), mortar (.28, .23, .16), rock (.055, .047, .040), sheet (.19, .16, .09), paint (.05, .07, .03).
"""

RECIPES = dict(
    # Silver-grey weathered timber outdoors (the lookout's frame): the timber scan taken part way to grey.
    wood_grey=dict(lib="timber", tint=(1.12, 1.1, 1.05), grey=.55, moss=.3, grime=.8, vary=.24, normal=1.15),
    # The same timber's cut ends, weathered as grey as its faces.
    endgrain_grey=dict(lib="endgrain", tint=(.66, .66, .66), grey=.8, moss=.35, grime=.8, vary=.2, normal=1.0),
    # Concrete blocks and their joints: the fine pitted plaster scan greyed reads as block faces at 1024 texels a metre.
    cmu=dict(lib="mortar", tint=(.9, .9, .9), grey=.8, moss=.45, grime=1.0, vary=.24, normal=1.3),
    cmu_b=dict(lib="mortar", tint=(.78, .77, .75), grey=.76, moss=.55, grime=1.0, vary=.2, normal=1.45),
    cmu_damp=dict(lib="mortar", tint=(.6, .65, .55), grey=.55, rough=.85, moss=1.0, grime=1.0, vary=.3, normal=1.45),
    cmu_joint=dict(lib="mortar", tint=(.66, .66, .66), grey=.7, moss=.6, grime=.9, vary=.1, normal=1.0),
    # Cast concrete the player can stand beside (piers, steps, slabs), at .2; the board-marked 'concrete' scan is only 640 a metre.
    cast=dict(lib="mortar", tint=(.86, .88, .92), grey=.82, moss=.45, grime=.9, vary=.14, normal=1.15),
    # The chapel's boards above the splash: the flaking white scan a shade cleaner (.50 linear on average, against .43).
    chapel_flaked=dict(lib="painted", tint=(1.16, 1.15, 1.12), moss=.3, grime=1.0, vary=.12, normal=1.0),
    # Roofing felt, blackened and lichened.
    bitumen=dict(lib="mortar", tint=(.3, .3, .31), grey=1.0, rough=.9, moss=.7, grime=.6, vary=.16, normal=1.6),
    # Corrugated iron further gone to rust, for the sheets that were not replaced.
    tin_rusty=dict(lib="sheet", tint=(1.0, .7, .52), metal=.2, rough=1.0, moss=.4, grime=.7, vary=.2, normal=1.1),
    # Old wrought iron out in the weather (the graveyard fence): rust showing through flaked paint.
    rust_iron=dict(lib="iron", tint=(.62, .46, .38), metal=.3, rough=.95, moss=0, grime=.3, vary=.18, normal=1.1),
    # Weathered grey granite for headstones and steps (the rock scan's own albedo is .05: far too dark for stone in daylight).
    # The granite headstones and posts: the lichened slab scan (the rock scan's pale lichen read as white speckle).
    gravestone=dict(lib="slab", tint=(1.2, 1.22, 1.24), grey=.65, moss=1.0, grime=.9, vary=.35, normal=1.4),
    # The poorer stones, cast in concrete and gone dark and green.
    gravestone_cast=dict(lib="mortar", tint=(.56, .58, .58), grey=.8, moss=1.0, grime=1.0, vary=.3, normal=1.7),
    granite=dict(lib="slab", tint=(1.25, 1.28, 1.3), grey=.55, moss=.6, grime=.7, vary=.2, normal=1.2),
    # Masts are painted in bands: faded aviation red and chalky white. The galvanised sheet scan greyed gives paint's faint
    # uneven weathering; rust shows as its own parts (flanges, bolts), where rust belongs.
    mast_white=dict(lib="sheet", tint=(2.75, 2.75, 2.66), grey=1.0, metal=.1, rough=.8, moss=0, grime=.55, vary=.08, normal=.6),
    mast_red=dict(lib="sheet", tint=(1.55, .22, .15), grey=1.0, metal=.1, rough=.75, moss=0, grime=.55, vary=.1, normal=.6),
    # Painted steel boxes: a grey-green switch cabinet and a radio set's dark grey panels, chipped (the 'paint' scan).
    box_green=dict(lib="paint", tint=(2.0, 2.15, 2.0), grey=.6, metal=.15, rough=.75, moss=.05, grime=.7, vary=.08, normal=1.0),
    panel_grey=dict(lib="paint", tint=(2.3, 2.3, 2.3), grey=.92, metal=.15, rough=.7, moss=0, grime=.4, vary=.08, normal=.8),
    # Tarnished brass and bronze, mostly dielectric as tarnish is.
    brass_old=dict(lib="sheet", tint=(1.85, 1.3, .62), grey=1.0, metal=.55, rough=.55, moss=0, grime=.6, vary=.12, normal=.6),
    bronze=dict(lib="sheet", tint=(.6, .48, .3), grey=1.0, metal=.5, rough=.6, moss=.1, grime=.8, vary=.1, normal=.8),
    # Damp, yellowed paper and card.
    paper_old=dict(lib="canvas", tint=(7.6, 7.0, 5.6), grey=.3, moss=0, grime=.6, vary=.12, normal=.3),
)
