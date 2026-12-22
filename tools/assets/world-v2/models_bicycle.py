"""The bicycle: an old steel Dutch roadster, the island's quiet way across (docs/game-design.md, "getting across it").

Proportions from a traditional opafiets (Wikimedia Commons, "Dutch bicycle.jpg"): 28-inch wheels 1.12 m apart, the bottom
bracket 30 cm up, a long head tube at 72 degrees with a curved fork, swept-back bars whose grips sit about 5 cm above the
sprung saddle, a double top tube, a rack over the rear wheel, full mudguards, a chain case and a lamp on the head tube. Coaster
brake, so no levers.

Four assets, because three of its parts move in the game: the frame (with the saddle, rack, rear mudguard, chain case, lamp and
stand), the steering fork (with the stem, bars, bell and front mudguard), a wheel (used front and back) and the cranks.
Everything but the wheel and the cranks is authored in the frame's coordinates (metres, y up, the bike pointing to +z, its
wheels on the ground at y=0); the wheel and the cranks are authored about their own axle (along x, through the origin). The
frame's hooks say where each moving part goes: the axles, the steering axis (the fork turns about steer_bottom -> steer_top),
the bottom bracket, the saddle and the bars (where the rider's body and hands go) and the rack (where a heavy part is strapped).

Every tube ends inside the tube or plate it is brazed or bolted to: the ends are computed from the named joints below, never
placed by eye.
"""
import math

import numpy as np

import parts_hq as hq
import parts_small as ps
from kit import Model, frame_along, norm

# --- Geometry, in the frame's coordinates ---------------------------------------------------------------------------------
AXLE_Y = .355
REAR = np.array((0, AXLE_Y, -.56))
FRONT = np.array((0, AXLE_Y, .56))
DROP_X = .065                            # rear dropouts either side of a 13 cm hub
BB = np.array((0, .30, -.08))
SEAT = np.array((0, .83, -.285))         # top of the seat tube: the seat lug
SEAT_DIR = norm(SEAT - BB)               # 69 degrees
HEAD_TOP = np.array((0, .90, .315))
HEAD_BOTTOM = np.array((0, .72, .375))
STEER = norm(HEAD_TOP - HEAD_BOTTOM)     # the steering axis, up and back: 72 degrees, the fork's rake is 6 cm
TYRE_R, TYRE_T = .333, .022              # wheel: tyre centre radius and section radius (outside .355)
GUARD_R = TYRE_R + TYRE_T + .013         # mudguards ride 1.3 cm over the tyre
T = .0145                                # main tube radius (1 1/8 inch)
RACK_Y = .79
RACK_FRONT, RACK_BACK = -.305, -.85
POST_TOP = SEAT + SEAT_DIR * .11          # 11 cm of seat post shows
SADDLE_TOP = .985                        # the saddle's crown; the grips are at about 1.03


def on_tube(a, b, y):
    """The point on the straight tube a->b at height y (for joints part way along a tube)."""
    t = (y - a[1]) / (b[1] - a[1])
    return a + (b - a) * t


def _mudguard(m, centre, a0, a1, width=.056):
    """A rolled steel mudguard over a wheel: a crowned channel with a wired edge either side, knocked about a little;
    angles in degrees from straight ahead (+z) round through up."""
    a0, a1 = math.radians(a0), math.radians(a1)
    rng = m.rng
    dents = [(rng.uniform(0, 1), rng.uniform(.02, .06), rng.uniform(.0015, .0035)) for _ in range(4)]

    def point(u, t, inner=0.0):
        a = a0 + (a1 - a0) * u
        x = t * width / 2
        rr = GUARD_R + .011 * (1 - t * t) - inner - sum(d * math.exp(-((u - c) / w) ** 2) * (1 - t * t) for c, w, d in dents)
        return np.array((x, centre[1] + math.sin(a) * rr, centre[2] + math.cos(a) * rr))
    us, ts = np.linspace(0, 1, 46), np.linspace(-1, 1, 9)
    for inner, density in ((0.0, 1.0), (.0012, .4)):
        grid = np.array([[point(u, t, inner) for u in us] for t in ts])
        n = hq._grid_normals(grid)
        out = grid - centre
        out[..., 0] = 0
        flip = float((n * out).sum()) < 0
        if inner:
            flip = not flip
        ps.grid_part(m, "bike_green", grid, flip=flip, normals=n, density=density)
    for t in (-1.0, 1.0):
        ps.tube(m, "bike_green", [point(u, t, .0006) for u in us], .0026, 5)
    for u in (0.0, 1.0):
        ps.tube(m, "bike_green", [point(u, t, .0006) for t in ts], .002, 4)


def guard_point(centre, angle_deg, x=0.0, lift=0.0):
    a = math.radians(angle_deg)
    return np.array((x, centre[1] + math.sin(a) * (GUARD_R + lift), centre[2] + math.cos(a) * (GUARD_R + lift)))


def frame():
    m = Model("bicycle", tex=512, seed=401, tiled=True)
    # --- The main frame, brazed into lugs. The joints are on the tubes' axes, so every end sits inside the tube it meets.
    head_top_tube = HEAD_TOP - STEER * .028
    head_low_tube = HEAD_TOP - STEER * .085
    head_down = HEAD_BOTTOM + STEER * .03
    seat_top_tube = SEAT - SEAT_DIR * .03
    seat_low_tube = SEAT - SEAT_DIR * .09
    m.tube([head_top_tube, seat_top_tube], T, "bike_green", 16)                  # top tube
    m.tube([head_low_tube, seat_low_tube], T * .8, "bike_green", 14)             # the second top tube of a Dutch frame
    m.tube([head_down, BB + np.array((0, .006, .012))], T * 1.12, "bike_green", 16)   # down tube
    m.tube([BB, SEAT + SEAT_DIR * .012], T, "bike_green", 16)                     # seat tube
    ps.lathe(m, "bike_green", [(T * 1.3, 0), (T * 1.3, 1)], HEAD_BOTTOM - STEER * .01, HEAD_TOP + STEER * .01, 20)   # head tube
    # The brazed lugs: sleeves with their points running out along each tube.
    for p, d, r in ((HEAD_TOP, STEER, .0212), (HEAD_BOTTOM, STEER, .0222), (SEAT, SEAT_DIR, .0188)):
        ps.lathe(m, "bike_green", [(r * .88, 0), (r, .1), (r * 1.04, .5), (r, .9), (r * .88, 1)], p - d * .022, p + d * .022, 20)
        for q in (-1, 1):
            ps.lathe(m, "chrome_old", [(r * 1.02, 0), (r * 1.06, .5), (r * 1.02, 1)], p + d * (q * .016 - .0015), p + d * (q * .016 + .0015), 20)
    for p, towards, r in ((head_top_tube, seat_top_tube, T), (head_low_tube, seat_low_tube, T * .8), (head_down, BB, T * 1.12),
                          (seat_top_tube, head_top_tube, T), (seat_low_tube, head_low_tube, T * .8), (BB, head_down, T * 1.12), (BB, SEAT, T)):
        d = norm(towards - p)
        ps.lathe(m, "bike_green", [(r * 1.22, 0), (r * 1.2, .45), (r * 1.02, 1)], p + d * .008, p + d * .048, 16)
    # A maker's badge on the head tube and the frame number stamped under it.
    badge = HEAD_BOTTOM + (HEAD_TOP - HEAD_BOTTOM) * .55 + np.array((0, 0, T * 1.3))
    ps.lathe(m, "chrome_old", [(.0, 0), (.011, 0), (.0095, .6), (0, 1)], badge - (0, 0, .003), badge + (0, .001, .003), 14)
    ps.lathe(m, "bike_green", [(.021, 0), (.022, .1), (.022, .9), (.021, 1)], BB + np.array((-.04, 0, 0)), BB + np.array((.04, 0, 0)), 20)   # bottom bracket shell
    # Rear triangle: the stays leave the seat lug and the bottom bracket either side and end in the dropout plates.
    stay_top = SEAT - SEAT_DIR * .022
    for s in (-1, 1):
        drop = REAR + np.array((s * DROP_X, 0, 0))
        m.box(drop + np.array((0, .012, .012)), (.008, .06, .06), "iron_old", chamfer=.003)           # dropout plate
        m.bolt(drop + np.array((s * .006, 0, 0)), (s, 0, 0), .009, "chrome_old")                       # axle nut
        m.tube([stay_top + np.array((s * .02, 0, 0)), drop + np.array((0, .03, .018))], .0085, "bike_green", 10)      # seat stay
        m.tube([BB + np.array((s * .028, 0, -.012)), BB + np.array((s * .045, .006, -.13)), drop + np.array((0, .004, .03))], .0095, "bike_green", 10)   # chainstay
    bridge = on_tube(stay_top, REAR + np.array((0, .03, .018)), .74)
    m.tube([bridge + np.array((-.022, 0, 0)), bridge + np.array((.022, 0, 0))], .0065, "bike_green", 8)   # seat stay bridge
    m.cyl(REAR + np.array((-DROP_X - .006, 0, 0)), REAR + np.array((DROP_X + .006, 0, 0)), .0065, "steel_worn", 10)   # axle
    # --- Seat post and a sprung leather saddle. The springs stand between the rails and the saddle's frame, under the leather.
    m.cyl(SEAT, POST_TOP, .0125, "chrome_old", 16)
    ps.lathe(m, "bike_green", [(.0165, 0), (.0175, .2), (.0175, .8), (.0165, 1)], SEAT - SEAT_DIR * .006, SEAT + SEAT_DIR * .026, 18)   # seat lug's binder
    m.bolt(SEAT + SEAT_DIR * .01 + np.array((.017, 0, -.008)), (1, 0, 0), .0065, "steel_worn")
    clamp = POST_TOP + np.array((0, .008, 0))
    m.box(clamp, (.03, .022, .04), "iron_old", chamfer=.004)                               # rail clamp on the post
    rail_y = clamp[1] + .006
    nose = np.array((0, SADDLE_TOP - .022, POST_TOP[2] + .135))
    back = POST_TOP[2] - .062   # the springs stand under the saddle's back, inside its outline
    spring_base, spring_top = rail_y + .002, SADDLE_TOP - .03
    for s in (-1, 1):
        # The rails run from the nose bolt, through the clamp, out to the spring seats at the back.
        m.tube([nose + np.array((s * .008, -.004, -.01)), np.array((s * .022, rail_y, POST_TOP[2] + .03)), np.array((s * .042, rail_y, back + .015)), np.array((s * .05, spring_base, back))], .0038, "steel_worn", 8)
        ps.tube(m, "steel_worn", [(s * .05 + .011 * math.cos(t), spring_base + (spring_top - spring_base) * t / (12 * math.pi), back + .011 * math.sin(t))
                                  for t in np.linspace(0, 12 * math.pi, 85)], .0024, 5)
        for y in (spring_base, spring_top):
            ps.lathe(m, "iron_old", [(.0, 0), (.014, .2), (.014, .8), (0, 1)], (s * .05, y - .003, back), (s * .05, y + .003, back), 14)
    m.tube([np.array((-.058, spring_top + .002, back)), np.array((0, spring_top + .006, back - .012)), np.array((.058, spring_top + .002, back))], .0042, "steel_worn", 8)   # cantle plate's wire
    m.tube([nose + np.array((0, -.004, -.004)), nose + np.array((0, -.002, -.06))], .0042, "steel_worn", 8)   # nose bolt

    def outline(th):
        # The saddle's plan: a nose in front (+z), wide and rounded at the back.
        along = math.cos(th)
        half = .022 + .084 * ((1 - along) / 2) ** .9
        return math.sin(th) * half, POST_TOP[2] + .015 + along * (.12 if along > 0 else .115)

    def leather(u, v):
        # u round the rim, v from the rim (0) to the crown's centre (1): a domed top that closes over itself, the nose a little lower.
        th = u * 2 * math.pi
        x, z = outline(th)
        k = 1 - v
        cz = POST_TOP[2] + .01
        rim_y = SADDLE_TOP - .026 - .006 * max(0.0, (z - cz) / .12)
        return np.array((x * k ** .5, rim_y + .026 * (1 - k ** 2.2), cz + (z - cz) * k ** .5))

    def skirt(u, v):
        th = u * 2 * math.pi
        x, z = outline(th)
        cz = POST_TOP[2] + .01
        rim_y = SADDLE_TOP - .026 - .006 * max(0.0, (z - cz) / .12)
        return np.array((x * (1 - .05 * v), rim_y - .02 * v, cz + (z - cz) * (1 - .03 * v)))

    crown = np.array([[leather(i / 48, v) for i in range(49)] for v in (0, .1, .2, .32, .45, .58, .7, .8, .88, .94, .98)])
    ps.grid_part(m, "saddle_leather", crown, wrap=True, flip=True)
    # The crown closed by a small flat patch, so its middle does not pinch into a point.
    top = [crown[-1, i] for i in range(48)]
    centre = np.mean(top, axis=0) + (0, .0002, 0)
    faces = [(0, 1 + i, 1 + (i + 1) % 48) for i in range(48)]
    if np.cross(top[0] - centre, top[1] - centre)[1] < 0:
        faces = [f[::-1] for f in faces]
    m.add("saddle_leather", [centre] + top, [(0, 1, 0)] * 49, [(p[0], p[2]) for p in [centre] + top], faces, metres_per_uv=1)
    side = np.array([[skirt(i / 48, j / 2) for i in range(49)] for j in range(3)])
    n = hq._grid_normals(side, wrap_u=True)
    ps.grid_part(m, "saddle_leather", side, wrap=True, flip=float(((side - side.reshape(-1, 3).mean(axis=0)) * n).sum()) < 0, normals=n)
    ps.tube(m, "saddle_leather", [leather(i / 48, .012) for i in range(49)], .0022, 4)   # the welt round its edge
    ps.heads(m, "chrome_old", [leather(u, .09) + (0, .0005, 0) for u in (.43, .47, .5, .53, .57)], [(0, 1, -.6)] * 5, r=.0042, height=.5)
    # --- Rear rack: a deck over the wheel, its front on the seat stays, two pairs of stays down to the dropouts.
    for s in (-1, 1):
        m.tube([(s * .07, RACK_Y, RACK_FRONT), (s * .07, RACK_Y, RACK_BACK), (s * .035, RACK_Y - .01, RACK_BACK - .018)], .0055, "bike_black", 8)
        eye = REAR + np.array((s * (DROP_X + .006), .022, -.01))
        m.tube([(s * .07, RACK_Y - .004, RACK_BACK + .03), eye], .0052, "bike_black", 8)
        m.tube([(s * .07, RACK_Y - .004, -.6), eye + np.array((0, .006, .014))], .0048, "bike_black", 8)
        m.bolt(eye + np.array((s * .006, 0, 0)), (s, 0, 0), .0065, "steel_worn")
    m.tube([(-.035, RACK_Y - .01, RACK_BACK - .018), (.035, RACK_Y - .01, RACK_BACK - .018)], .0055, "bike_black", 8)
    front_bar = on_tube(stay_top, REAR + np.array((0, .03, .018)), RACK_Y - .004)
    m.tube([(-.07, RACK_Y, RACK_FRONT), (.07, RACK_Y, RACK_FRONT)], .0055, "bike_black", 8)
    for s in (-1, 1):   # the front of the deck bolted to the seat stays
        m.box(np.array((s * .045, (RACK_Y + front_bar[1]) / 2, (RACK_FRONT + front_bar[2]) / 2)), (.05, .012, .03), "bike_black", chamfer=.003)
        m.bolt((s * .045, max(RACK_Y, front_bar[1]) + .004, (RACK_FRONT + front_bar[2]) / 2), (0, 1, 0), .006, "steel_worn")
    for z in np.linspace(RACK_FRONT - .07, RACK_BACK + .03, 6):
        m.tube([(-.07, RACK_Y + .004, z), (.07, RACK_Y + .004, z)], .0042, "bike_black", 8)
    # A rubber strap left hooped round the deck.
    strap = [(.072, RACK_Y - .008, -.5), (.076, RACK_Y + .006, -.52), (.02, RACK_Y + .016, -.55), (-.03, RACK_Y + .012, -.585), (-.076, RACK_Y + .004, -.6), (-.072, RACK_Y - .012, -.61)]
    ps.ribbon(m, "rubber_s", [np.array(q) for q in strap], [(0, 1, 0)] * len(strap), .022)
    # --- Rear mudguard over the top and back of the wheel, held by the bridge and two stays; a red reflector on its tail.
    _mudguard(m, REAR, 62, 205)
    top_of_guard = guard_point(REAR, 104)
    m.tube([bridge, top_of_guard + np.array((0, .008, 0))], .005, "bike_black", 8)
    for s in (-1, 1):
        m.tube([REAR + np.array((s * (DROP_X + .006), -.008, -.012)), guard_point(REAR, 168, s * .03, -.001)], .0028, "steel_worn", 6)
    tail = guard_point(REAR, 172, 0, .006)
    out = norm(tail - REAR)
    ps.lathe(m, "chrome_old", [(.026, 0), (.028, .7), (.025, 1)], tail, tail + out * .012, 20)
    ps.lathe(m, "reflector", [(.0245, 0), (.022, .5), (.012, .85), (0, 1)], tail + out * .01, tail + out * .02, 20)
    # --- Chain: from the chainring (radius .095) to the sprocket (.04), on the right; a chain case over its top run and the ring.
    cx = .057
    low = [np.array((cx, BB[1] - .097, BB[2])), np.array((cx, REAR[1] - .042, REAR[2]))]
    wrap = [np.array((cx, REAR[1] + math.sin(a) * .042, REAR[2] + math.cos(a) * .042)) for a in np.linspace(3 * math.pi / 2, math.pi / 2, 9)]
    _chain(m, low[:1] + wrap + [np.array((cx, REAR[1] + .044, REAR[2] + .03))])
    sprocket = []
    for k in range(18):
        a = k / 18 * 2 * math.pi
        for da, rr in ((0, .037), (.09, .045), (.17, .045), (.26, .037)):
            sprocket.append((math.cos(a + da) * rr, math.sin(a + da) * rr))
    close = m.at(REAR + np.array((cx - .0015, 0, 0)))
    hq.prism(m, sprocket, (0, 0, 1), (0, 1, 0), (1, 0, 0), .003, mat="iron_old")
    close()

    def case(u, v):
        # A half chain case seen from the side: a long rounded shape round the ring (r .125) and the sprocket (r .065), its
        # outer face at x = cx + .025, rolled in over the chain at the top. u runs round the outline, v from the face (0) in.
        th = u * 2 * math.pi
        if math.cos(th) >= 0:   # front half: round the chainring
            c, r = BB, .125
        else:
            c, r = REAR, .065
        p = np.array((cx + .025 - .022 * v, c[1] + math.sin(th) * r, c[2] + math.cos(th) * r))
        if abs(math.cos(th)) < .2:   # the straight runs between the two ends
            t = (math.cos(th) + .2) / .4
            y_top = REAR[1] + .065 + (BB[1] + .125 - REAR[1] - .065) * t
            y_bot = REAR[1] - .065 + (BB[1] - .125 - REAR[1] + .065) * t
            z = REAR[2] + (BB[2] - REAR[2]) * t
            p = np.array((p[0], y_top if math.sin(th) > 0 else y_bot, z))
        return p

    # Black enamel, as such cases were. The weathered metal recipes age a plate this size into a brown board (tried olive and
    # steel); the flat matte black reads as old enamel.
    # Metric unwraps, both: along the outline for the rolled-in rim, flat on for the face (nothing stretched).
    rim = np.array([[case(i / 60, j / 3) for i in range(61)] for j in range(4)])
    run = np.concatenate(([0.0], np.cumsum(np.linalg.norm(np.diff(rim[0], axis=0), axis=1))))
    ps.grid_part(m, "bike_black", rim, uv=np.stack(np.broadcast_arrays(run[None, :], np.linspace(0, .022, 4)[:, None]), -1))
    mid_y = (BB[1] + REAR[1]) / 2

    def face(u, v):
        # The flat outer face: each rim point drawn straight up or down to the case's middle line.
        p = case(u, 0)
        return np.array((p[0], p[1] + (mid_y - p[1]) * v, p[2]))

    flat = np.array([[face(i / 60, j / 4) for i in range(61)] for j in range(5)])
    ps.grid_part(m, "bike_black", flat, uv=flat[..., (2, 1)])
    ps.grid_part(m, "bike_black", flat, flip=True, uv=flat[..., (2, 1)], density=.3)
    ps.tube(m, "bike_black", [case(i / 80, 0) + (.001, 0, 0) for i in range(81)], .0038, 6)   # the rolled edge of the face
    ps.tube(m, "chrome_old", [face(i / 80, .22) + (.0012, 0, 0) for i in range(81)], .0016, 4)   # a pressed bead inside it
    ps.lathe(m, "chrome_old", [(.031, 0), (.031, .5), (.024, .75), (.018, 1), (0, 1)], BB + np.array((.074, 0, 0)), BB + np.array((.086, 0, 0)), 24)   # the case's ring round the spindle
    m.cyl(BB + np.array((.04, 0, 0)), BB + np.array((.075, 0, 0)), .016, "steel_worn", 16)   # bearing cup out to the case
    for p in (BB + np.array((.032, .02, -.12)), REAR + np.array((.07, .03, .06))):
        m.tube([p, p + np.array((.031, 0, 0))], .004, "steel_worn", 6)   # the case's two brackets
    # --- Lamp on a bracket off the front of the head tube, well above the mudguard; a stand on the left chainstay.
    on_head = HEAD_TOP - STEER * .05
    lamp = on_head + np.array((0, .005, .078))
    m.box(on_head + np.array((0, .0, .028)), (.018, .02, .05), "bike_black", chamfer=.003)
    ps.lathe(m, "chrome_old", [(.0, 0), (.014, .03), (.026, .16), (.033, .42), (.037, .9), (.041, .92), (.041, .98), (.035, 1.0), (.033, .96)],
             lamp + np.array((0, 0, -.042)), lamp + np.array((0, 0, .037)), 30, sharp=50)
    ps.lathe(m, "glass", [(.034, 0), (.03, .5), (.02, .85), (0, 1)], lamp + np.array((0, 0, .033)), lamp + np.array((0, 0, .044)), 24)
    ps.disc(m, "chrome_old", lamp + np.array((0, 0, .031)), (0, 0, 1), .033, 24, density=.3)
    stand_top = BB + np.array((-.045, .004, -.13))
    m.tube([stand_top, np.array((-.15, .014, -.27))], .008, "bike_black", 10)
    ps.lathe(m, "rubber_s", [(.0, 0), (.02, .0), (.022, .3), (.012, 1), (0, 1)], (-.152, .0, -.276), (-.149, .022, -.27), 14)
    m.box(stand_top + np.array((-.006, 0, 0)), (.016, .03, .04), "iron_old", chamfer=.003)
    ps.tube(m, "steel_worn", [stand_top + np.array((-.012, .004, .0)) + (stand_top * 0), stand_top + np.array((-.045, -.085, -.05))], .0022, 5)
    # --- Hooks for the moving parts and the rider.
    m.hook("rear_axle", REAR)
    m.hook("front_axle", FRONT)
    m.hook("steer_top", HEAD_TOP)
    m.hook("steer_bottom", HEAD_BOTTOM)
    m.hook("crank", BB)
    m.hook("saddle", (0, SADDLE_TOP + .005, POST_TOP[2] - .01))
    m.hook("bars", (0, 1.03, .06))
    m.hook("rack", (0, RACK_Y + .01, (RACK_FRONT + RACK_BACK) / 2))
    m.hook("lamp", lamp + np.array((0, 0, .04)))
    m.radius = 1.2
    return m


def fork():
    """Fork, stem, swept-back bars, bell and front mudguard, in the frame's coordinates: the game turns it about the steering axis."""
    m = Model("bicycle_fork", tex=256, seed=402, tiled=True)
    crown = HEAD_BOTTOM - STEER * .022
    steer_top = HEAD_TOP + STEER * .03
    m.cyl(crown, steer_top, .0115, "chrome_old", 16)                                             # steerer, through the head tube
    ps.lathe(m, "chrome_old", [(0, 0), (.019, 0), (.02, .3), (.02, .7), (.017, 1), (0, 1)], steer_top - STEER * .012, steer_top + STEER * .006, 8, sharp=20)   # locknut
    ps.lathe(m, "chrome_old", [(0, 0), (.02, 0), (.022, .4), (.019, 1), (0, 1)], steer_top - STEER * .022, steer_top - STEER * .012, 18)
    m.box(crown - STEER * .004, (.112, .024, .036), "bike_green", chamfer=.01)                  # crown
    for s in (-1, 1):
        drop = FRONT + np.array((s * .05, 0, 0))
        blade = [crown + np.array((s * .044, -.006, 0)), crown + np.array((s * .047, 0, 0)) - STEER * .2, np.array((s * .05, .45, .5)), np.array((s * .05, .385, .545)), drop + np.array((0, .01, 0))]
        m.tube(blade, .0105, "bike_green", 12)
        ps.lathe(m, "chrome_old", [(.0125, 0), (.012, 1)], crown + np.array((s * .044, -.012, 0)), crown + np.array((s * .044, -.012, 0)) - STEER * .012, 14)
        m.box(drop, (.008, .036, .036), "iron_old", chamfer=.003)
        m.bolt(drop + np.array((s * .006, 0, 0)), (s, 0, 0), .009, "chrome_old")
    m.cyl(FRONT + np.array((-.058, 0, 0)), FRONT + np.array((.058, 0, 0)), .0065, "steel_worn", 10)   # axle
    # Quill stem: up out of the steerer, then forward to the bar clamp. The bars sweep back to grips 5 cm above the saddle.
    quill_top = steer_top + STEER * .065
    clamp = quill_top + np.array((0, .006, .045))
    m.cyl(steer_top, quill_top, .0112, "chrome_old", 16)
    m.bolt(quill_top + STEER * .004, STEER, .0075, "steel_worn")
    m.tube([quill_top - STEER * .01, quill_top + np.array((0, .004, .02)), clamp], .0115, "chrome_old", 14)
    ps.lathe(m, "chrome_old", [(.0142, 0), (.0155, .15), (.0155, .85), (.0142, 1)], clamp + np.array((-.028, 0, 0)), clamp + np.array((.028, 0, 0)), 18)
    grips = []
    for s in (-1, 1):
        bar = [clamp, clamp + np.array((s * .12, .004, .01)), clamp + np.array((s * .22, .014, -.03)), clamp + np.array((s * .265, .022, -.12)), clamp + np.array((s * .275, .025, -.2))]
        m.tube(bar, .0115, "chrome_old", 14)
        g0 = bar[-1] + np.array((s * .002, 0, .012))
        g1 = g0 + np.array((s * .004, -.002, -.115))
        # A ribbed rubber grip with a flange at the inner end.
        ribs = [(.0125, 0), (.0182, .015), (.018, .055), (.0164, .08)]
        for k in range(9):
            t = .12 + k * .085
            ribs += [(.0168, t), (.0156, t + .03), (.0168, t + .058)]
        ribs += [(.0165, .9), (.0178, .95), (.016, .985), (.0, 1)]
        ps.lathe(m, "rubber_s", ribs, g0, g1, 16, sharp=65)
        grips.append((g0 + g1) / 2)
    # Bell on the left bar, by the stem.
    bell = clamp + np.array((-.1, .012, .005))
    m.box(bell + np.array((0, -.014, 0)), (.012, .012, .03), "chrome_old", chamfer=.002)
    ps.lathe(m, "chrome_old", [(.0, 0), (.022, .0), (.028, .12), (.0275, .34), (.022, .78), (.009, .97), (0, .98)], bell + (0, -.006, 0), bell + np.array((0, .028, 0)), 24, sharp=55)
    ps.lathe(m, "steel_worn", [(.0, 0), (.0055, .2), (.0055, .8), (0, 1)], bell + (0, .0285, 0), bell + (0, .034, 0), 10)
    m.tube([bell + np.array((.004, .002, -.012)), bell + np.array((.024, .004, -.008)), bell + np.array((.03, .004, .002))], .0028, "steel_worn", 6)
    # Front mudguard from behind the wheel, over the top, to past the front; a tab to the crown and stays to the fork ends.
    _mudguard(m, FRONT, 196, 16)
    m.tube([crown - STEER * .012, guard_point(FRONT, 118, 0, .006)], .006, "bike_black", 8)
    for s in (-1, 1):
        m.tube([FRONT + np.array((s * .056, -.006, .012)), guard_point(FRONT, 26, s * .03, -.001)], .0028, "steel_worn", 6)
    m.hook("bell", bell)
    m.hook("grip_left", grips[0])
    m.hook("grip_right", grips[1])
    m.radius = .8
    return m


def wheel():
    """One wheel about its own axle (x): a treaded tyre with ribbed sidewalls, a chromed steel rim, 32 spokes crossing
    three with their nipples, the hub and the valve. Used front and back."""
    m = Model("bicycle_wheel", tex=256, seed=403, tiled=True)
    around, across = 144, 18

    def tyre(i, j):
        th = i / around * 2 * math.pi
        ph = (j / across * 2 - 1) * math.pi * .86          # 0 at the crown, the ends tucked into the rim
        # Section: a little wider than tall, the sidewall bulging over the rim.
        side, up = math.sin(ph), math.cos(ph)
        r = TYRE_R + TYRE_T * up * .95
        x = TYRE_T * .86 * side
        if abs(ph) < .9:
            # Tread: two circumferential grooves and chevrons between the shoulder blocks.
            groove = math.exp(-((abs(ph) - .3) / .07) ** 2)
            chevron = 1.0 if ((i + int(abs(ph) * 7)) % 4 == 0 and abs(ph) > .34) else 0.0
            r -= .0026 * max(groove, chevron)
            r += .0008 * math.exp(-(ph / .12) ** 2)
        else:
            r += up * .0 + .0009 * math.exp(-((abs(ph) - 1.25) / .07) ** 2)
            x += math.copysign(.0008 * math.exp(-((abs(ph) - 1.25) / .07) ** 2) + .0006 * math.exp(-((abs(ph) - 1.75) / .08) ** 2), side)
        return np.array((x, math.sin(th) * r, math.cos(th) * r))
    grid = np.array([[tyre(i, j) for i in range(around + 1)] for j in range(across + 1)])
    n = hq._grid_normals(grid, wrap_u=True)
    ring = np.stack((np.zeros(around + 1), np.sin(np.linspace(0, 2 * math.pi, around + 1)), np.cos(np.linspace(0, 2 * math.pi, around + 1))), -1) * TYRE_R
    flip = float(((grid - ring[None]) * n).sum()) < 0
    ps.grid_part(m, "rubber_s", grid, flip=flip, normals=n, wrap=True)
    rim_r = TYRE_R - TYRE_T * .75
    # The rim: a channel, its braking faces either side, the well the spokes come through.
    section = [(-.0145, rim_r + .004), (-.0165, rim_r - .001), (-.0165, rim_r - .011), (-.012, rim_r - .0155), (-.005, rim_r - .018), (.005, rim_r - .018),
               (.012, rim_r - .0155), (.0165, rim_r - .011), (.0165, rim_r - .001), (.0145, rim_r + .004), (.01, rim_r - .002), (-.01, rim_r - .002), (-.0145, rim_r + .004)]
    ths = np.linspace(0, 2 * math.pi, 73)
    for a, b in zip(section, section[1:]):
        band = np.array([[(x, math.sin(t) * r, math.cos(t) * r) for t in ths] for x, r in (a, b)])
        dx, dr = b[0] - a[0], b[1] - a[1]
        nrm = norm(np.array((dr, -dx)))            # outward of a section traced under then over
        normals = np.array([[(-nrm[0], -math.sin(t) * nrm[1], -math.cos(t) * nrm[1]) for t in ths] for _ in (0, 1)])
        normals = -normals
        probe = hq._grid_normals(band, wrap_u=True)
        ps.grid_part(m, "chrome_old", band, flip=float((probe * normals).sum()) < 0, normals=probe, wrap=True)
    ps.lathe(m, "chrome_old", [(.0, 0), (.009, .02), (.016, .05), (.027, .07), (.027, .14), (.015, .17), (.013, .3), (.015, .5), (.013, .7), (.015, .83), (.027, .86),
                               (.027, .93), (.016, .95), (.009, .98), (0, 1)], (-.055, 0, 0), (.055, 0, 0), 24, sharp=45)
    for i in range(32):
        side = 1 if i % 2 else -1
        a_hub = i * 2 * math.pi / 32
        a_rim = a_hub + side * (3 * 2 * math.pi / 16) * (1 if i % 4 < 2 else -1) * .5
        hub = np.array((side * .044, math.sin(a_hub) * .022, math.cos(a_hub) * .022))
        tip = np.array((side * .004, math.sin(a_rim) * (rim_r - .017), math.cos(a_rim) * (rim_r - .017)))
        ps.tube(m, "steel_worn", [hub, tip], .0012, 4)
        d = norm(tip - hub)
        ps.tube(m, "iron_old", [tip - d * .016, tip + d * .002], .0024, 5)
    valve = np.array((0, math.sin(.4) * (rim_r - .016), math.cos(.4) * (rim_r - .016)))
    m.cyl(valve, valve * (1 - .042 / np.linalg.norm(valve)), .0035, "chrome_old", 8)
    ps.lathe(m, "rubber_s", [(.0, 0), (.0048, .1), (.0048, .8), (0, 1)], valve * (1 - .038 / np.linalg.norm(valve)), valve * (1 - .052 / np.linalg.norm(valve)), 10)
    m.radius = .4
    return m


def crank():
    """Chainring, cranks and pedals about the bottom bracket's axle (x). The spindle runs through the bracket shell and out
    through the chain case on the right, so both cranks sit outside everything: the right one outside the case (its face is
    at x = .082), the left one outside the shell. Each pedal turns on its own axle out of the crank's eye. Turned in the game
    with the rear wheel through the gearing (a 46-tooth ring, an 18-tooth sprocket: the cranks turn once for every 2.56 turns
    of the wheel)."""
    m = Model("bicycle_crank", tex=256, seed=404, tiled=True)
    cx = .057
    right_x, left_x = .104, -.06
    m.cyl((left_x - .01, 0, 0), (right_x + .01, 0, 0), .0105, "steel_worn", 16)                    # spindle, end to end
    for x in (left_x - .012, right_x + .012):
        ps.lathe(m, "chrome_old", [(.0, 0), (.009, .0), (.0095, .7), (.005, 1), (0, 1)], (x - .004 * np.sign(x), 0, 0), (x + .004 * np.sign(x), 0, 0), 6, sharp=20)
    # The chainring: 46 teeth, five arms to the boss.
    teeth = []
    for k in range(46):
        a = k / 46 * 2 * math.pi
        for da, rr in ((0, .0985), (.035, .1028), (.066, .1028), (.1, .0985)):
            teeth.append((math.cos(a + da) * rr, math.sin(a + da) * rr))
    ths = np.array([math.atan2(y, x) for x, y in teeth])
    for face, x in ((-1, cx), (1, cx + .0035)):
        inner = [(math.cos(t) * .082, math.sin(t) * .082) for t in ths]
        band = np.array([[(x, q, p) for p, q in inner + inner[:1]], [(x, q, p) for p, q in teeth + teeth[:1]]])
        n = hq._grid_normals(band, wrap_u=True)
        ps.grid_part(m, "steel_worn", band, flip=float(n[..., 0].sum()) * face < 0, normals=n)
    rim = np.array([[(x, q, p) for p, q in teeth + teeth[:1]] for x in (cx, cx + .0035)])
    n = hq._grid_normals(rim)
    ps.grid_part(m, "steel_worn", rim, flip=float((n * rim * (0, 1, 1)).sum()) < 0, normals=n)
    bore = np.array([[(x, math.sin(t) * .082, math.cos(t) * .082) for t in np.linspace(0, 2 * math.pi, 49)] for x in (cx, cx + .0035)])
    n = hq._grid_normals(bore, wrap_u=True)
    ps.grid_part(m, "steel_worn", bore, flip=float((n * bore * (0, 1, 1)).sum()) > 0, normals=n, density=.4)
    ps.lathe(m, "steel_worn", [(.0, 0), (.024, 0), (.022, .8), (.012, 1), (0, 1)], (cx - .004, 0, 0), (cx + .008, 0, 0), 20)       # the ring's boss on the spindle
    for i in range(5):
        a = i * 2 * math.pi / 5
        m.beam((cx + .0015, 0, 0), (cx + .0015, math.sin(a) * .086, math.cos(a) * .086), .015, .0055, "steel_worn", up=(1, 0, 0), chamfer=.002)
        m.bolt((cx + .0038, math.sin(a) * .088, math.cos(a) * .088), (1, 0, 0), .0042, "chrome_old")
    for s, a, x in ((1, -math.pi / 2, right_x), (-1, math.pi / 2, left_x)):
        eye = np.array((x, math.sin(a) * .17, math.cos(a) * .17))
        ps.lathe(m, "chrome_old", [(.0, 0), (.019, 0), (.021, .25), (.021, .75), (.019, 1), (0, 1)], (x - .009, 0, 0), (x + .009, 0, 0), 20)   # the crank's boss, round the spindle
        m.beam((x, 0, 0), eye, .022, .014, "chrome_old", up=(1, 0, 0), chamfer=.0055)
        ps.lathe(m, "chrome_old", [(.0, 0), (.012, 0), (.014, .3), (.014, .7), (.012, 1), (0, 1)], eye - (.009, 0, 0), eye + np.array((.009, 0, 0)), 16)   # the eye the pedal screws into
        axle_end = eye + np.array((s * .1, 0, 0))
        m.cyl(eye, axle_end, .0065, "steel_worn", 10)                                            # pedal axle
        pedal = eye + np.array((s * .058, 0, 0))
        for z in (-.026, .026):
            m.box(pedal + np.array((0, 0, z)), (.084, .012, .013), "rubber_s", chamfer=.004)        # the two rubber blocks
            for k in range(5):
                for dy in (-.0065, .0065):
                    m.box(pedal + np.array((-.032 + k * .016, dy, z)), (.008, .0035, .012), "rubber_s", chamfer=.001)
        for x_ in (-.0445, .0445):
            m.box(pedal + np.array((x_, 0, 0)), (.0055, .018, .068), "steel_worn", chamfer=.002)       # the cage's end plates
            for z in (-.026, .026):
                m.bolt(pedal + np.array((x_ + .003 * np.sign(x_), 0, z)), (np.sign(x_), 0, 0), .0036, "iron_old")
        m.cyl(pedal - np.array((.045, 0, 0)), pedal + np.array((.045, 0, 0)), .01, "bike_black", 14)   # the pedal's body round its axle
    m.radius = .3
    return m


def _chain(m, path, pitch=.0127, width=.0082):
    """A roller chain along `path`: inner and outer side plates turn about each roller."""
    pts = [np.asarray(p, float) for p in path]
    cum = [0.0]
    for a, b in zip(pts, pts[1:]):
        cum.append(cum[-1] + float(np.linalg.norm(b - a)))
    at = lambda s: np.array([np.interp(s, cum, [p[i] for p in pts]) for i in range(3)])
    count = int(cum[-1] / pitch)
    for k in range(count):
        a, b = at(k * pitch), at((k + 1) * pitch)
        d = norm(b - a)
        up = norm(np.cross(d, (1.0, 0, 0)))
        half = width / 2 * (1.0 if k % 2 else .72)
        outline = [(-.0035, -.002), (-.001, -.0042), (.0046, -.0026), (.0081, -.0026), (.0137, -.0042), (.0162, -.002), (.0162, .002),
                   (.0137, .0042), (.0081, .0026), (.0046, .0026), (-.001, .0042), (-.0035, .002)]
        for side in (-1, 1):
            face = [a + d * u + up * v + np.array((side * half, 0, 0)) for u, v in outline]
            m.add("iron_old", face, [(side, 0, 0)] * len(face), [(u, v) for u, v in outline], [tuple(range(len(face))) if np.cross(face[1] - face[0], face[2] - face[0])[0] * side > 0
                  else tuple(range(len(face) - 1, -1, -1))], metres_per_uv=1, density=.3)
        ps.tube(m, "steel_worn", [a - np.array((width / 2 + .0008, 0, 0)), a + np.array((width / 2 + .0008, 0, 0))], .0022, 5)


ASSETS = {"bicycle": (frame, None), "bicycle_fork": (fork, None), "bicycle_wheel": (wheel, None), "bicycle_crank": (crank, None)}
