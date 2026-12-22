"""Library recipes of the machines and small props (tiled.py adds every recipes_*.py): same fields as tiled.TILED.

Albedo, linear, is the scan's mean times the tint: timber .13, canvas .048, paint .063 (green), bark .096, mortar .23,
iron .077, sheet .16, endgrain .11. `grey` takes the scan to its own luminance first, so a tint sets the colour.
"""

RECIPES = dict(
    # Trunks lying in the yard since spring: moss only where the damp sits.
    yard_bark=dict(lib="bark", tint=(1.12, 1.08, 1.02), moss=.3, grime=.45, vary=.24, normal=1.3),
    yard_log=dict(lib="timber", tint=(1.5, 1.3, 1.02), moss=.18, grime=.7, vary=.24, normal=1.2),
    end_old=dict(lib="endgrain", tint=(1.2, 1.02, .82), moss=.1, grime=.55, vary=.24, normal=1.2),
    # Sawn ends in a logging yard: paler and warmer than the cabin's weathered notches.
    end_fresh=dict(lib="endgrain", tint=(1.75, 1.36, .94), moss=.1, grime=.35, vary=.22, normal=1.0),
    # Hemp and cotton cordage.
    rope=dict(lib="canvas", tint=(3.4, 2.8, 1.9), moss=.05, grime=.6, vary=.1, normal=1.2),
    # Proofed cotton duck gone olive-tan, its webbing, the shirt on the line, a down bag.
    tent_olive=dict(lib="canvas", tint=(2.55, 2.75, 1.75), moss=.1, grime=.75, vary=.08, normal=1.0),
    tent_inside=dict(lib="canvas", tint=(2.4, 2.65, 1.7), moss=0, grime=.4, vary=.08, normal=1.0),
    webbing=dict(lib="canvas", tint=(1.6, 1.25, .8), moss=0, grime=.7, vary=.1, normal=1.3),
    shirt=dict(lib="canvas", tint=(2.9, 1.25, 1.0), moss=0, grime=.5, vary=.06, normal=.8),
    sleepbag=dict(lib="canvas", tint=(1.2, 1.85, 1.35), rough=.8, moss=0, grime=.7, vary=.08, normal=.8),
    # A woven polyethylene tarp: a plastic sheen over the weave.
    tarp_blue=dict(lib="canvas", tint=(.75, 1.75, 3.6), rough=.55, moss=.05, grime=.7, vary=.06, normal=.7),
    leather=dict(lib="canvas", tint=(2.1, 1.25, .75), rough=.55, moss=0, grime=.7, vary=.1, normal=.6),
    # The fire: grey ash, charred wood and its checked ends (nothing under .02).
    ash=dict(lib="mortar", tint=(.5, .48, .46), grey=.85, rough=.98, moss=0, grime=.8, vary=.35, normal=1.8),
    fire_bark=dict(lib="bark", tint=(.8, .72, .66), moss=0, grime=.9, vary=.2, normal=1.3),
    charred=dict(lib="bark", tint=(.3, .27, .24), grey=.7, rough=.85, moss=0, grime=.2, vary=.15, normal=1.6),
    charred_end=dict(lib="endgrain", tint=(.26, .24, .22), grey=.8, rough=.9, moss=0, grime=.2, vary=.15, normal=1.4),
    # A pot black with smoke.
    soot=dict(lib="iron", tint=(.42, .39, .36), grey=.9, metal=.25, rough=.75, moss=0, grime=.3, vary=.08, normal=1.0),
    # Stone smoked by the fire.
    stone_fire=dict(lib="rock", tint=(1.05, .98, .9), moss=.15, grime=.95, vary=.4, normal=1.1),
    # White and red enamel, and faded plastics, over the pale pinholes of the painted-steel scan.
    enamel_white=dict(lib="paint", tint=(7.4, 7.3, 6.9), grey=1.0, metal=.05, rough=.4, moss=0, grime=.6, vary=.04, normal=.7),
    cooler_red=dict(lib="paint", tint=(3.8, .75, .5), grey=.95, metal=0, rough=.55, moss=.05, grime=.8, vary=.04, normal=.5),
    cooler_white=dict(lib="paint", tint=(6.8, 6.7, 6.3), grey=1.0, metal=0, rough=.55, moss=.05, grime=.9, vary=.04, normal=.5),
    # Rubber: the plaster's fine grain, near black (dielectric and matte).
    rubber_s=dict(lib="mortar", tint=(.13, .125, .12), grey=1.0, rough=.9, moss=0, grime=.35, vary=.05, normal=.8),
    # A tyre's upper face, greyed by sun and dust, and the lighter moulding of its lettering.
    rubber_dry=dict(lib="mortar", tint=(.24, .22, .19), grey=.8, rough=.96, moss=.12, grime=.9, vary=.12, normal=1.0),
    rubber_letter=dict(lib="mortar", tint=(.42, .39, .34), grey=.8, rough=.9, moss=0, grime=.8, vary=.1, normal=.6),
    # Bare and rusted steel, wire rope.
    # The high seat's timber, a fifth brighter than the shared wood so single boards can be toned down or left light by vertex
    # colour (parts_small.Tint; .85 is the old look), and the one board somebody replaced later: clean, pale, no moss yet.
    stand_board=dict(lib="timber", tint=(1.56, 1.39, 1.18), moss=.25, grime=.7, vary=.14, normal=1.0),
    stand_beam=dict(lib="timber", tint=(1.04, .885, .73), moss=.2, grime=.6, vary=.12, normal=1.0),
    stand_end=dict(lib="endgrain", tint=(1.015, .9, .755), moss=.15, grime=.5, vary=.2, normal=1.0),
    stand_new=dict(lib="timber", tint=(2.75, 2.35, 1.72), moss=.02, grime=.25, vary=.06, normal=.8),
    iron_old=dict(lib="iron", tint=(.75, .66, .6), grey=.5, metal=.45, rough=.8, moss=0, grime=.4, vary=.12, normal=1.0),
    steel_worn=dict(lib="sheet", tint=(1.15, 1.16, 1.2), grey=.85, metal=.5, rough=.55, moss=0, grime=.5, vary=.06, normal=.8),
    wire_rope=dict(lib="iron", tint=(1.25, 1.15, 1.05), grey=.85, metal=.5, rough=.6, moss=0, grime=.3, vary=.1, normal=.6),
    rust_steel=dict(lib="sheet", tint=(.78, .44, .28), grey=.25, metal=.2, rough=.9, moss=0, grime=.6, vary=.14, normal=1.3),
    # A fuel drum's oxide-red enamel over the sheet's own rust blooms, and the same gone to rust where water stands.
    drum_red=dict(lib="sheet", tint=(1.02, .3, .2), grey=.5, metal=.1, rough=.6, moss=0, grime=.75, vary=.07, normal=.8),
    drum_rust=dict(lib="sheet", tint=(.72, .4, .27), grey=.1, metal=.2, rough=.88, moss=.05, grime=.8, vary=.12, normal=1.4),
    drum_stencil=dict(lib="paint", tint=(6.2, 6.0, 5.2), grey=1.0, metal=0, rough=.6, moss=0, grime=.9, vary=.05, normal=.4),
    # Machine livery: one material, its colours in COLOR_0 (parts_small.Livery): tint 8 puts white paint (.9) at albedo .45.
    livery=dict(lib="paint", tint=(8.0, 8.0, 8.0), grey=.93, metal=.12, rough=.45, moss=0, grime=.65, vary=.02, normal=.6),
    # The roadster's paintwork: dark green enamel as the scan has it, and black.
    bike_green=dict(lib="paint", tint=(.95, .9, .95), metal=.15, rough=.5, moss=0, grime=.6, vary=.05, normal=.8),
    bike_black=dict(lib="paint", tint=(.46, .46, .48), grey=1.0, metal=.15, rough=.45, moss=0, grime=.6, vary=.05, normal=.6),
    chrome_old=dict(lib="sheet", tint=(2.3, 2.34, 2.42), grey=.9, metal=.55, rough=.3, moss=0, grime=.45, vary=.06, normal=.25),
    saddle_leather=dict(lib="canvas", tint=(1.45, .8, .5), rough=.45, moss=0, grime=.5, vary=.08, normal=.35),
    reflector=dict(lib="paint", tint=(4.2, .25, .16), grey=1.0, metal=.1, rough=.2, moss=0, grime=.3, vary=.02, normal=.2),
    # Red enamel on a toolbox, and the bare steel showing where it has chipped.
    tool_red=dict(lib="paint", tint=(4.6, .5, .34), grey=.85, metal=.1, rough=.45, moss=0, grime=.6, vary=.05, normal=.8),
)
