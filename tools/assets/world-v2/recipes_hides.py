"""Materials of the hiding places and the sites along the trails (models_hides.py, models_wayside.py)."""
RECIPES = dict(
    turf=dict(lib="turf", tint=(1.0, 1.0, 1.0), moss=.5, grime=.2, vary=.12, normal=1.0),
    leaves=dict(lib="leaves", tint=(.95, .92, .88), moss=.15, grime=.3, vary=.1, normal=1.0),
    # A hollow oak's inside: years of brown rot, matt and dark, its fibres still running up the trunk.
    rotwood=dict(lib="timber", tint=(.78, .56, .38), moss=.1, grime=.8, vary=.1, normal=1.4),
    wood_split=dict(lib="timber", tint=(1.5, 1.24, .92), moss=.2, grime=.8, vary=.1, normal=1.6),
    oakbark=dict(lib="bark", tint=(.78, .84, .80), grey=.45, moss=1.0, grime=.4, vary=.12, normal=1.5),
    # Boat paint gone chalky: bottle green outside, and the same on the locker as a workshop's enamel.
    boat_green=dict(lib="painted", tint=(.105, .175, .145), moss=.45, grime=.9, vary=.1, normal=1.0),
    boat_white=dict(lib="painted", tint=(.86, .86, .82), moss=.3, grime=1.0, vary=.1, normal=1.0),
    locker=dict(lib="paint", tint=(.50, .58, .56), grey=.85, metal=.1, rough=.85, moss=.05, grime=.9, vary=.05, normal=.7),
    locker_in=dict(lib="paint", tint=(.34, .38, .37), grey=.85, metal=.1, rough=.9, moss=0, grime=.9, vary=.05, normal=.6),
    rope=dict(lib="canvas", tint=(1.7, 1.45, 1.0), moss=.1, grime=.6, vary=.1, normal=1.2),
    crock=dict(lib="mortar", tint=(.42, .30, .20), rough=.45, moss=0, grime=.7, vary=.2, normal=.5),
    # Standing stones: the island's own rock, bald on the weather side, moss and lichen on the other.
    monolith=dict(lib="cliff", tint=(1.35, 1.36, 1.34), moss=.75, grime=.4, vary=.2, normal=.8),
    ash=dict(lib="mortar", tint=(.30, .29, .28), rough=1.0, moss=0, grime=.9, vary=.05, normal=1.0),
    candle=dict(lib="mortar", tint=(1.1, 1.0, .8), rough=.55, moss=0, grime=.5, vary=.05, normal=.3),
    bedroll=dict(lib="nylon", tint=(.05, .085, .15), rough=.9, moss=.05, grime=1.0, vary=.06, normal=.5),
    sprucebark=dict(lib="bark", tint=(.86, .84, .80), grey=.35, moss=.7, grime=.4, vary=.12, normal=1.3),
    tentfly=dict(lib="nylon", tint=(.62, .15, .02), rough=.8, moss=.12, grime=1.0, vary=.05, normal=.22),
    hive_white=dict(lib="painted", tint=(.95, .94, .9), moss=.35, grime=1.0, vary=.1, normal=1.0),
    hive_blue=dict(lib="painted", tint=(.44, .60, .70), moss=.35, grime=1.0, vary=.1, normal=1.0),
    hive_ochre=dict(lib="painted", tint=(.88, .66, .30), moss=.35, grime=1.0, vary=.1, normal=1.0),
    hive_green=dict(lib="painted", tint=(.42, .58, .42), moss=.35, grime=1.0, vary=.1, normal=1.0),
    comb=dict(lib="leaves", tint=(1.5, 1.05, .55), moss=0, grime=.5, vary=.1, normal=.8),
    sawdust=dict(lib="mortar", tint=(1.05, .78, .48), rough=1.0, moss=.1, grime=.5, vary=.05, normal=1.2),
    machine=dict(lib="paint", tint=(.95, .42, .22), grey=.9, metal=.1, rough=.8, moss=.1, grime=.9, vary=.05, normal=.8),
    cork=dict(lib="bark", tint=(1.7, 1.35, 1.0), moss=.1, grime=.6, vary=.2, normal=.6),
    rustplate=dict(lib="sheet", tint=(.85, .62, .5), metal=.1, rough=1.0, moss=.05, grime=.9, vary=.1, normal=1.0),
)
