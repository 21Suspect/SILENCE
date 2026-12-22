"""blender --background --factory-startup --python build.py -- [asset ...]"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import kit  # noqa: E402
import models_cabin  # noqa: E402

ASSETS = {"cabin": (models_cabin.cabin, models_cabin.SHOTS)}
for mod in ("models_relay", "models_lookout", "models_small", "models_clutter", "models_bridge", "models_truck", "models_mine", "models_camp", "models_chapel", "models_rocks", "models_poi2", "models_tunnel", "models_bicycle", "models_pad", "models_heli", "models_hides", "models_wayside"):
    try:
        m = __import__(mod)
    except ModuleNotFoundError:
        continue
    ASSETS.update(m.ASSETS)

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
# Parked until it is good enough to go back in the world; name it explicitly to build it.
PARKED = {"pickup"}
chosen = argv or [name for name in ASSETS if name not in PARKED]
path = os.path.join(kit.ROOT, "game/data/world-assets.json")
table = json.load(open(path)) if os.path.exists(path) else {}
for name in chosen:
    fn, shots = ASSETS[name]
    made = fn()
    if isinstance(made, dict):
        table[name] = made
    elif getattr(made, "tiled", False):
        import tiled
        table[name] = tiled.build(made, shots)
    else:
        table[name] = kit.build(made, shots)
    # Read it again just before writing and change only this asset: two builds run side by side (two people, or two agents on
    # different props) would otherwise each write back the table as it was when they started, losing the other's entry.
    fresh = json.load(open(path)) if os.path.exists(path) else {}
    fresh[name] = table[name]
    with open(path + ".tmp", "w") as f:
        json.dump(fresh, f, indent=1)
    os.replace(path + ".tmp", path)
kit.log("WORLD_V2_DONE", chosen)
