"""Rock, the mine's steel and ore, and the tunnel's concrete (tiled.py reads every recipes_*.py; same fields as TILED).

`extras` are copied onto the exported material for the game (game/render/props/prop-materials.ts): `tri` lays the scan from three
axes in world metres (prop-rock.ts; a sculpted surface has no unwrap without seams), with lichen from the `rock` scan in the
patches the macro map's A marks; `stain` multiplies the albedo where the macro map's A is set (rust running down concrete)."""
import library

# The concrete scan is laid at 2.5 m a repeat on the portal (about 820 texels a metre; the entry's own 3.2 m gives 640).
PORTAL_REPEAT = 2.5


def _crag(tint, lichen=(2.5, 2.65, 2.55), moss=1.0, soil=1.0, lichen_amount=1.0, strata=.42):
    return dict(lib="cliff", tint=tint, moss=moss, grime=.6, vary=.1, normal=1.0,
                extras=dict(tri=1, metres=library.metres("cliff"), lichen="rock", lichenMetres=library.metres("rock"),
                            lichenTint=list(lichen), lichenAmount=lichen_amount, soil=soil, strata=strata))


def _concrete(tint, moss=.3, grime=1.0, normal=1.0):
    # vary 0: the A channel carries the rust stains instead of a tone (models_tunnel.py finish_macro).
    return dict(lib="concrete", tint=tint, moss=moss, grime=grime, vary=0, normal=normal, metres=PORTAL_REPEAT,
                extras=dict(stain=[.78, .5, .3]))


RECIPES = {
    # Outcrops and the hill faces: the island's crag scan (linear mean .11/.096/.077) taken to about .15, the range's own stone.
    # `strata` turns the scan on upright faces so its bedding runs with the sculpted beds (the scan's own dips steeply).
    "crag": _crag((1.45, 1.43, 1.38)),
    # Freshly broken: the mine's and the tunnel's fallen blocks and spoil, paler and barely lichened.
    "crag_broken": _crag((1.65, 1.58, 1.47), moss=.4, soil=.6, lichen_amount=.25, strata=1.3),
    "ore": _crag((.95, .72, .55), moss=0, soil=0, lichen_amount=0),
    # Dressed granite round the tunnel arch, bush-hammered and weathered grey (about .14): the pitted slab scan, greyed (the
    # lichened granite's white patches read as paint on a cut face).
    "granite_dressed": dict(lib="slab", tint=(.86, .9, .92), grey=.9, moss=.55, grime=.8, vary=.16, normal=1.7),
    # 1930s concrete, weathered grey-buff: about .21 linear.
    "portal": _concrete((1.3, 1.33, 1.42)),
    "portal_coping": _concrete((1.38, 1.42, 1.5), moss=.8),
    # The broken core: brown-grey aggregate, rough (the granite scan reads as gravel in the mix).
    "portal_spall": dict(lib="rock", tint=(1.75, 1.52, 1.28), grey=.6, moss=.1, grime=.6, vary=0, normal=1.8, extras=dict(stain=[.78, .5, .3])),
    "portal_lining": _concrete((.95, .97, 1.02), moss=.05),
    "tunnel_road": dict(lib="concrete", tint=(.3, .3, .31), grey=.85, moss=.2, grime=.8, vary=.05, normal=1.2, rough=.9, metres=2.2),
    # The adit's timber: grey-brown, wet and green-stained; its end grain and the split boards darker still.
    "mine_timber": dict(lib="timber", tint=(1.02, .87, .68), moss=.3, grime=1.0, vary=.22, normal=1.35),
    "mine_lagging": dict(lib="timber", tint=(.8, .7, .57), moss=.2, grime=.9, vary=.24, normal=1.2),
    "mine_endgrain": dict(lib="endgrain", tint=(.66, .57, .46), moss=.1, grime=.8, vary=.2, normal=1.0),
    # Rails: rusted web and foot, the head rubbed back towards steel.
    "rail_rust": dict(lib="iron", tint=(1.5, .86, .55), metal=.2, moss=0, grime=.5, vary=.1, normal=1.2),
    "rail_head": dict(lib="iron", tint=(1.7, 1.62, 1.55), grey=.92, metal=.55, rough=.62, moss=0, grime=.35, vary=.05, normal=.45),
    "rebar": dict(lib="iron", tint=(1.6, .82, .5), metal=.25, moss=0, grime=.4, vary=.1, normal=1.4),
    # The ore tub: pressed plate gone dull brown-grey, and its rusted lower half and rivets.
    # `shift`: each plate starts somewhere else in the scan, so its rust bloom never sits in the same place twice.
    "tub": dict(lib="sheet", tint=(.6, .55, .5), grey=.72, metal=.22, rough=.82, moss=0, grime=.8, vary=.12, normal=1.0, shift=True),
    "tub_rust": dict(lib="sheet", tint=(.82, .5, .34), grey=.25, metal=.18, rough=.95, moss=0, grime=.7, vary=.14, normal=1.2, shift=True),
}
