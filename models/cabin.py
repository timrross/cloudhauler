"""
The inside of the cabin: what the pilot sits in and looks at. Run by build.mjs.

Everything is measured from the pilot's eye, as it is in scene/cockpit.js, and
an angle round the cabin is positive to the LEFT. The places that matter to
the game (where each dial, lamp and bench is, how thick the window frames are)
come from COCKPIT in src/data.js, and nothing here may stand higher in front
of her than the dials do, because over them is where she has to see.

It is built four times life size and drawn at a quarter, because the kit's
notion of what is near and what is small was made for a whole ship. All the
numbers below are life size. `put` does the rest.

What moves or lights is a node of its own and is put in its place by
cockpit.js. The dial faces are drawn there too.
"""
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import kit  # noqa: E402
from kit import *  # noqa: E402,F403

facts_path, out_dir = sys.argv[sys.argv.index('--') + 1:][:2]
C = json.load(open(facts_path))['COCKPIT']
B, BN, DM = C['board'], C['benches'], C['damage']
R, G = C['capsuleRadius'], C['glazing']
DEG = math.pi / 180
LARGE = C['modelScale']
BIG = Matrix.Diagonal((LARGE, LARGE, LARGE, 1))
kit.GRAINED.update({'brass', 'wood', 'leather'})

# Held apart on purpose. The light in here is amber, and three browns that are
# close to each other in the script come out as one brown on the screen.
BRASS, BRASS_D, COPPER = rgb(0xc8a868), rgb(0x8c7448), rgb(0xb4866a)
# Bluer than it is meant to look. The amber takes the blue out, and paint mixed
# to be teal in daylight is plain green in here.
ENAMEL, ENAMEL_D, GRIME = rgb(0x1a6e8a), rgb(0x114c61), rgb(0x1a1712)
WOOD, WOOD_D, PINE = rgb(0x6a4a32), rgb(0x3c2a1e), rgb(0x8a6c4c)
HIDE, HIDE_D, LINING = rgb(0x5e2f22), rgb(0x3a1c14), rgb(0x9a7f5c)
IRON, IRON_L, BLACK, BONE = rgb(0x33363a), rgb(0x5b6066), rgb(0x0c0d0e), rgb(0xe6dcc0)
WORN, RUBBED, GREASE = rgb(0xf3e0b0), rgb(0xa58a68), rgb(0x1d1410)
PALE = (1, 1, 1)

M = Model('cabin', 11)


# ---------------------------------------------------------------- the grain
# Every shape knows which way it was worked, so nothing has to be told twice:
# turned parts are marked round their own axis, pipe is drawn along its length,
# and a plank runs the long way. Whatever is skinned by hand has to say.

class Worked(tuple):
    """A shape, and a function giving how far (along, across) its grain a point is, in metres."""
    grain = None


def worked(shape, grain):
    out = Worked(shape)
    out.grain = grain
    return out


def near(a, b):
    """The angle `a`, given the way round that is closest to `b`, or the face over the join smears."""
    return a - TAU * round((a - b) / TAU)


def tape(P, close=False):
    """How far along a line the nearest place to a point is. A line that joins up needs a face to say which way round."""
    P = [Vector(p) for p in P] + ([Vector(P[0])] if close else [])
    runs, total = [], 0
    for a, b in zip(P, P[1:]):
        runs.append((a, b - a, total))
        total += (b - a).length

    def reach(q):
        best = None
        for a, d, s in runs:
            k = min(1, max(0, (q - a).dot(d) / max(1e-12, d.length_squared)))
            off = (q - a - d * k).length_squared
            if best is None or off < best[0] - 1e-12:
                best = (off, s + d.length * k, a + d * k)
        return best[1], best[2]

    def measure(q, c):
        s = reach(q)[0]
        return s - total * round((s - reach(c)[0]) / total) if close else s
    return measure, reach


def lathe(profile, seg=16, squash=1.0, loop=False, wooden=False):
    """Marked round and round, or down its length if it is a wooden handle. A whole number of times round, so it meets itself."""
    shape = kit.lathe(profile, seg, squash, loop)
    measure, _ = tape([V(z, r, 0) for z, r in profile], loop)
    times = max(1, round(TAU * max(r for _, r in profile) * FINE[0]))

    def grain(q, c):
        side = measure(V(q.z, math.hypot(q.x, q.y), 0), V(c.z, math.hypot(c.x, c.y), 0))
        round_ = near(math.atan2(q.y, q.x), math.atan2(c.y, c.x)) / TAU
        return (side, round_ / FINE[1]) if wooden and not loop else (round_ * times / FINE[0], side)
    return worked(shape, grain)


def ball(r, seg=12, rings=8, squash=(1, 1, 1), cut=1.0):
    return worked(kit.ball(r, seg, rings, squash, cut), lambda q, c: (near(math.atan2(q.y, q.x), math.atan2(c.y, c.x)) * r, q.z))


def tube(path, r, seg=6, close=False, flat=1.0, caps=None):
    path = [Vector(p) for p in path]
    measure, reach = tape(path, close)
    up = V(1, 0, 0) if abs((path[-1] - path[0]).normalized().y) > 0.9 else V(0, 1, 0)

    def angle(q):
        off = q - reach(q)[1]
        t = (path[-1] - path[0]).normalized()
        return math.atan2(off.dot(up), off.dot(up.cross(t)))
    return worked(kit.tube(path, r, seg, close, flat, caps), lambda q, c: (measure(q, c), near(angle(q), angle(c)) / TAU / FINE[1]))


def box(sx, sy, sz, bevel=0.0, worn=False):
    return worked(kit.box(sx, sy, sz, bevel, worn), straight(max(range(3), key=lambda i: (sx, sy, sz)[i])))


def straight(i):
    """Along one of the shape's own axes."""
    return lambda q, c: (q[i], q[(i + 1) % 3] + q[(i + 2) % 3])


def about(q, c):
    """Round the cabin, as the board runs."""
    return near(math.atan2(q.x, -q.z), math.atan2(c.x, -c.z)) * 0.5, q.y + math.hypot(q.x, q.z)


def edged(outline, middle):
    """A board that stands out from the middle of the cabin: up and down its sides, and along its edge, which has another strip on it."""
    measure, _ = tape([V(r, y, 0) for r, y in outline], True)

    def grain(q, c):
        a = math.atan2(-q.x, -q.z)
        flat = V(math.hypot(q.x, q.z), q.y, 0), V(math.hypot(c.x, c.z), c.y, 0)
        if abs(math.atan2(-c.x, -c.z) - middle * DEG) < 0.3 * DEG:
            return measure(*flat), a * 0.5
        return q.y, flat[0].x
    return grain


def meridian(yaw):
    """Up the glass, as a window frame runs."""
    side = V(math.cos(yaw * DEG), 0, -math.sin(yaw * DEG))
    return lambda q, c: (math.atan2(math.hypot(q.x, q.z), q.y) * R, q.dot(side) + q.length)


# How many times over a metre the grain repeats, along it and across it.
FINE = (2.8, 5.2)
lay = random.Random(5)


def put(shape, node, mat, colour, m=None, along=None, **kw):
    """`along` is which way the grain runs, for a shape that does not know: one of the functions above."""
    fn = colour
    if callable(colour) and not kw.get('local'):
        fn = lambda q: colour(q / LARGE)  # noqa: E731
    m = BIG @ (m or Matrix())
    grain, how = along or getattr(shape, 'grain', None), None
    if mat in kit.GRAINED:
        if not grain:
            raise ValueError('which way does the grain run?')
        back = m.inverted()
        # No two pieces are cut from the same place in the plank.
        u0, v0 = lay.random(), lay.random()

        def how(q, c):
            u, v = grain(back @ q, back @ c)
            return u * FINE[0] + u0, v * FINE[1] + v0
    M.add(shape, node, mat, fn, m, uv=how, **kw)


def at(a, r, y):
    """A point `a` degrees round to the left, `r` out and `y` up."""
    return V(-math.sin(a * DEG) * r, y, -math.cos(a * DEG) * r)


def sweep(profile, a0, a1, n, cap=True):
    """Run a closed outline of (r, y) round the cabin."""
    rows = [[at(lerp(a0, a1, i / n), r, y) for r, y in profile] for i in range(n + 1)]
    return solid(rows) if cap else grid(rows, close=True)


def screw(p, n, r=0.0032, node='cab', mat='brass', colour=BRASS):
    """A round head with a slot across it."""
    m = aim(p, n) @ Matrix.Rotation(M.rng.random() * 3.1, 4, 'Z')
    put(lathe([(0, r), (r * 0.5, r * 0.8), (r * 0.6, 0)], 8), node, mat, colour, m, closed=False)
    put(box(r * 1.5, r * 0.28, r * 0.2), node, 'iron', BLACK, m @ place(z=r * 0.6), closed=False, flat=True)


def rivet(p, n, r=0.0035, mat='brass', colour=BRASS, seg=6, far=False):
    """`far` is one that is only ever a dot: a cone, which costs a third as much."""
    put(lathe([(0, r), (r * 0.6, 0)] if far else [(0, r), (r * 0.6, r * 0.6), (r * 0.6, 0)], seg), 'cab', mat, colour, aim(p, n), closed=False)


def flush(p, r, colour=IRON):
    """The head of a screw let in level with the deck."""
    put(([V(math.cos(k / 6 * TAU) * r, math.sin(k / 6 * TAU) * r, 0) for k in range(6)], [tuple(range(6))]), 'cab', 'iron', colour, aim(p, V(0, 1, 0)), closed=False, flat=True)


# ================================================================ THE BOARD
# A slice through it, (out from the eye, up). The fascia leans back and faces
# her, the shelf is under her hands, and the roll along the top is padded.
(tr, ty), (fr, fy), (er, ey) = B['top'], B['foot'], B['edge']
SW = B['sweepDeg']


def fascia(a, t, out=0.0):
    """A place on the fascia, `t` of the way down it, and the way it faces."""
    d = Vector((fr - tr, fy - ty)).normalized()
    n = Vector((d.y, -d.x))          # in and up, toward her
    p = at(a, lerp(tr, fr, t) + n.x * out, lerp(ty, fy, t) + n.y * out)
    face = at(a, n.x, 0) + V(0, n.y, 0)
    return p, face.normalized()


def down(y):
    """How far down the fascia a height is."""
    return (y - ty) / (fy - ty)


def on_board(a, t, out=0.0):
    """Stand something on the fascia: +z out of it, +y up it."""
    p, n = fascia(a, t, out)
    side = V(-math.cos(a * DEG), 0, math.sin(a * DEG))      # to the left as she sees it
    up = n.cross(-side).normalized()
    if up.y < 0:
        up = -up
    x = up.cross(n)
    m = Matrix((x, up, n)).transposed().to_4x4()
    m.translation = p
    return m


END = SW + 0.4      # everything runs a little way into the cheek at each end


def slice_of(t, out=0.0):
    """Where a place on the fascia is in the slice through it, (out from the eye, up)."""
    p, _ = fascia(0, t, out)
    return -p.z, p.y


def enamel(q):
    """Sprayed steel: faded along the top by the sun, filthy along the foot, where nobody can get a rag in."""
    t = down(q.y)
    a = math.atan2(-q.x, -q.z) / DEG
    c = mix(ENAMEL, ENAMEL_D, 0.55 * ramp(t, 0.1, 0.9) + 0.25 * noise.noise(V(a * 0.13, t * 2, 4)))
    # The dials stand well off it, so what they keep the light from is painted in.
    for da, dt, size in ((21, 0.42, 1), (40.3, 0.12, 0.8)):
        c = shade(c, 1 - 0.55 * ramp(math.hypot((abs(a) - da) / 9.5, (t - dt) / 0.62) / size, 1.25, 0.55))
    c = mix(c, GRIME, 0.35 * ramp(min(abs(abs(a) - e) for e in (10.5, 31.5, 52)), 2.2, 0.3))
    return mix(c, GRIME, 0.75 * ramp(t, 0.86, 1.0) * (0.75 + 0.5 * noise.noise(V(a * 0.31, 0, 9))))


# The face of it has points all over, or there is nowhere for the shade behind
# the dials to be kept. The back is only seen through the glass from outside.
face = [slice_of(t) for t in (0, 0.07, 0.34, 0.64, 0.91, 1)]
put(grid([[at(lerp(-END, END, i / 60), r, y) for r, y in face] for i in range(61)], flip=True), 'cab', 'enamel', enamel, closed=False)
put(grid([[at(lerp(-END, END, i / 18), r, y) for r, y in ((fr, fy), (fr + 0.03, fy - 0.005), (0.565, fy - 0.02), (0.568, ty + 0.004), (tr, ty))] for i in range(19)], flip=True),
    'cab', 'enamel', ENAMEL_D, closed=False)
# The knee board under the shelf, down to the deck.
top_k, foot_k = Vector((er + 0.012, ey - 0.006)), Vector((0.452, -0.330))
put(sweep([tuple(top_k), tuple(foot_k), (0.505, C['deckY'] + 0.004), (0.53, C['deckY'] + 0.004), (0.50, -0.30), (fr + 0.02, fy - 0.004)], -END, END, 24),
    'cab', 'wood', lambda q: mix(WOOD_D, WOOD, ramp(q.y, -0.375, -0.31)), along=about)
# Two pipes along under it, clipped up, and clear of it by more than a hair.
knee_out = Vector((foot_k.y - top_k.y, top_k.x - foot_k.x)).normalized()
for k, rad, c in ((0.30, 0.0055, COPPER), (0.78, 0.0046, BRASS_D)):
    r, y = top_k.lerp(foot_k, k) + knee_out * (rad + 0.002)
    put(tube([at(lerp(-END, END, i / 20), r, y) for i in range(21)], rad, 6), 'cab', 'brass', c)
r, y = top_k.lerp(foot_k, 0.55) + knee_out * 0.0135
for a in (-40, -24, 24, 40):
    put(kit.box(0.010, 0.026, 0.003, 0.0008), 'cab', 'iron', IRON, place(*at(a, r, y), ry=a * DEG) @ place(rx=-math.atan2(foot_k.x - top_k.x, top_k.y - foot_k.y)))


def shelf_wood(q):
    """Dark varnish, gone from the front edge where her wrists lie."""
    a, r = math.atan2(-q.x, -q.z) / DEG, math.hypot(q.x, q.z)
    c = mix(WOOD, WOOD_D, 0.5 + 0.5 * noise.noise(V(a * 0.05, q.y * 40, r * 60)))
    return mix(c, RUBBED, 0.85 * ramp(r, er + 0.010, er + 0.001) * (0.45 + 0.55 * ramp(abs(abs(a) - 17), 16, 6)) * ramp(q.y, ey - 0.008, ey))


# The shelf: a plank with a turned front edge, and a brass rail along it.
put(sweep([(fr + 0.006, fy + 0.002), (lerp(fr, er, 0.45), lerp(fy + 0.002, ey + 0.007, 0.45)), (er + 0.008, ey + 0.007), (er, ey + 0.003), (er - 0.002, ey - 0.003), (er + 0.004, ey - 0.010), (fr + 0.006, fy - 0.012)],
          -END, END, 36), 'cab', 'wood', shelf_wood, along=about)
rail = [at(lerp(-END, END, i / 36), er - 0.013, ey + 0.004) for i in range(37)]
# Hands go to it either side of the wheel, and it is bright there.
put(tube(rail, 0.0042, 8), 'cab', 'brass', lambda q: mix(mix(BRASS_D, BRASS, 0.5), WORN, ramp(abs(abs(math.atan2(q.x, -q.z) / DEG) - 19), 13, 4)))
for i in range(9):
    a = lerp(-SW + 4, SW - 4, i / 8)
    if abs(a) < 3:
        continue
    p = at(a, er - 0.013, ey + 0.004)
    put(tube([at(a, er + 0.004, ey - 0.002), p], 0.0032, 6), 'cab', 'brass', BRASS_D)
    # A turned collar that the rail runs through.
    put(lathe([(-0.0075, 0.0044), (-0.0050, 0.0064), (0.0050, 0.0064), (0.0075, 0.0044)], 10), 'cab', 'brass', BRASS_D,
        aim(p, V(math.cos(a * DEG), 0, -math.sin(a * DEG))), closed=False)
# The padded roll along the top, buttoned down every so often and creased between.
rolls = []
N = 60
for i in range(N + 1):
    a = lerp(-END, END, i / N)
    pinch = 0.80 + 0.20 * abs(math.sin(i / N * 12 * math.pi)) ** 0.45
    ring = []
    for k in range(7):
        b = (k + 0.5) / 7 * TAU
        rr, yy = 0.021 * math.cos(b), 0.0135 * math.sin(b) * pinch
        ring.append(at(a, 0.546 + rr, ty + 0.0055 + yy))
    rolls.append(ring)
crease = lambda q: mix(HIDE_D, HIDE, abs(math.sin((math.atan2(-q.x, -q.z) / DEG + END) / (2 * END) * 12 * math.pi)) ** 0.5)  # noqa: E731
pts, faces = solid(rolls)
put((pts, faces, [1] * (len(faces) - 2) + [0, 0]), 'cab', 'leather', crease, along=about)
for i in range(1, 12):
    a = lerp(-END, END, i / 12)
    put(ball(0.0042, 7, 3, cut=0.5), 'cab', 'brass', BRASS, aim(at(a, 0.533, ty + 0.0125), -at(a, 0.55, -0.6)), closed=False)
# A brass bead between the hide and the enamel.
put(tube([at(lerp(-END, END, i / 40), tr - 0.001, ty + 0.001) for i in range(41)], 0.0028, 6), 'cab', 'brass', BRASS_D)
# And one round the foot of the fascia, where it meets the shelf.
put(tube([at(lerp(-END, END, i / 40), fr - 0.002, fy + 0.004) for i in range(41)], 0.0026, 6), 'cab', 'brass', BRASS_D)


CHIPPED = rgb(0x35322e)


def chip(a, t, x, y, size):
    """A flake of paint gone, down to the steel. Laid on, because the paint has a point only every 15 mm."""
    n = 6
    turn = lay.random() * 3
    ring = [V(x + math.cos(turn + k / n * TAU) * size * (0.55 + 0.75 * lay.random()), y + math.sin(turn + k / n * TAU) * size * (0.7 + 0.9 * lay.random()), 0) for k in range(n)]
    put((ring, [tuple(range(n))]), 'cab', 'iron', CHIPPED, on_board(a, t, 0.0004), closed=False, flat=True)


# The fascia is made in five, with a strap over each join and a cheek at each end.
for a in (-31.5, -10.5, 10.5, 31.5):
    m = on_board(a, 0.5)
    L = math.hypot(tr - fr, ty - fy)
    put(box(0.008, L * 0.95, 0.004, 0.001, worn=True), 'cab', 'brass', BRASS_D, m, edge=WORN)
    for t in (0.10, 0.90):
        p, n = fascia(a, t, 0.002)
        screw(p, n, 0.0024)
    # It has chipped where the strap was pulled down on it.
    for k in range(6):
        t = (0.12, 0.88, 0.80, 0.93, 0.70, 0.30)[k] + lay.random() * 0.05
        chip(a, t, (-1 if k % 2 else 1) * 0.0044, 0, 0.0009 + lay.random() * 0.0011)
for a in (-47, -38.5, -27, -5, 6.5, 26, 33.5, 44, 50):
    chip(a + lay.random() * 2, 0.90 + lay.random() * 0.05, 0, 0, 0.0009 + lay.random() * 0.0011)
for s in (-1, 1):
    # The cheek stands proud of everything it closes, all round, and goes straight
    # to the deck. Its nose is far enough out to take the end of the rail.
    floor = C['deckY'] + 0.022
    cheek = [(tr - 0.010, ty + 0.019), (fr - 0.010, fy + 0.012), (er - 0.006, ey + 0.016), (er - 0.018, ey + 0.013), (er - 0.022, ey + 0.006), (er - 0.022, floor), (0.574, floor), (0.574, ty + 0.019)]
    mid = Vector((0.485, -0.29))
    trim = [tuple(Vector(q) + (mid - Vector(q)).normalized() * 0.0022) for q in cheek]
    rows = [[at(s * a, r, y) for r, y in ring] for a, ring in ((SW + 0.2, trim), (SW + 0.42, cheek), (SW + 1.35, cheek), (SW + 1.6, trim))]
    put(solid(rows), 'cab', 'wood', lambda q: mix(WOOD_D, WOOD, 0.35 + 0.4 * ramp(q.y, -0.36, -0.2)), along=edged(cheek, s * (SW + 0.885)))
    for r, y in ((0.545, ty - 0.02), (0.50, fy + 0.01), (0.555, -0.33), (0.42, -0.33)):
        rivet(at(s * (SW + 1.6), r, y), at(s * 142, 1, 0), 0.004)


# ---------------------------------------------------------------- the dials

def dial(scale, lift, size):
    a = C['consoleSpreadDeg'] * scale
    tilt = C['consoleTilt']
    p = at(a, C['consoleRadius'] - math.sin(tilt) * 0.045, C['consoleY'] + math.cos(tilt) * 0.045 + lift)
    m = aim(p, -p)
    rd = C['dialRadius'] * size
    # The can it lives in, back to the board, with a flange where it lands.
    put(lathe([(-0.075, rd * 0.86), (-0.030, rd * 0.86), (-0.030, rd * 0.97), (-0.004, rd * 0.99)], 20), 'cab', 'iron', IRON, m, closed=False)
    # The bezel: a step, a round shoulder, and a bevel down to the glass.
    put(lathe([(-0.012, rd + 0.011), (0.000, rd + 0.0125), (0.006, rd + 0.0115), (0.0095, rd + 0.0075), (0.0095, rd + 0.004), (0.0045, rd - 0.0015), (-0.004, rd - 0.0015)], 36),
        'cab', 'brass', BRASS, m, closed=False)
    for i in range(4):
        b = (i + 0.5) / 4 * TAU
        q = m @ V(math.cos(b) * (rd + 0.0055), math.sin(b) * (rd + 0.0055), 0.0092)
        screw(q, m.to_3x3() @ V(0, 0, 1), 0.0024)
    return a, m, rd


SD, CD = C['speedDial'], C['climbDial']
for scale, lift, size in ((1, 0, 1), (-1, 0, 1), (SD['angleScale'], SD['lift'], SD['radiusScale']), (CD['angleScale'], CD['lift'], CD['radiusScale'])):
    a, m, rd = dial(scale, lift, size)
    # A pipe from the back of each, down behind the shelf.
    side = 1 if scale > 0 else -1
    p0 = m @ V(side * rd * 0.5, -rd * 0.62, -0.035)
    p1, _ = fascia(a + side * 1.0, 0.90, 0.004)
    put(tube(curve([p0, p0.lerp(p1, 0.5) + V(0, -0.008, 0.006), p1], 7), 0.0034, 6), 'cab', 'brass', COPPER)
    put(lathe([(0, 0.0065), (0.006, 0.0065), (0.008, 0.004), (0.008, 0)], 6), 'cab', 'brass', BRASS_D, aim(p1, fascia(a, 0.9)[1]), closed=False)


# ---------------------------------------------------------------- lamps

def collar(m, r, deep=0.006):
    """What a lamp sits in."""
    put(lathe([(-0.001, r * 1.52), (deep * 0.60, r * 1.50), (deep, r * 1.32), (deep * 0.92, r * 1.08), (0, r * 0.98)], 20), 'cab', 'brass', BRASS, m, closed=False)


# The warning bank: a brass tray let into the top of the fascia.
half = DM['lampSpreadDeg'] / 2
tray = DM['lampY']
put(sweep([
    (lerp(tr, fr, down(tray + 0.013)) - 0.006, tray + 0.013), (lerp(tr, fr, down(tray - 0.0125)) - 0.006, tray - 0.0125),
    (lerp(tr, fr, down(tray - 0.0132)) + 0.004, tray - 0.0132), (lerp(tr, fr, down(tray + 0.015)) + 0.004, tray + 0.015)], -half - 2.6, half + 2.6, 10), 'cab', 'iron', IRON, along=about)
for i in range(DM['lampCount']):
    a = lerp(-half, half, i / (DM['lampCount'] - 1))
    collar(on_board(a, down(tray), 0.007), DM['lampSize'])
for s in (-1, 1):
    p, n = fascia(s * (half + 1.7), down(tray), 0.0065)
    screw(p, n, 0.0022)
# One for each ore, and the glass tube that says how far there is to go.
for i in (-1, 0, 1):
    collar(on_board(i * C['oreLampSpreadDeg'], down(B['oreY']), 0.0), B['oreLamp'])
bar_z = -(lerp(tr, fr, down(B['barY'])) - 0.012)
w = B['barWidth'] / 2


def inlay(half, y0, y1, out, mat, colour, n=10):
    """A strip let into the fascia, and bent to it, from height `y0` down to `y1`."""
    put(sweep([slice_of(down(y0), -0.003), slice_of(down(y1), -0.003), slice_of(down(y1), out), slice_of(down(y0), out)], -half, half, n), 'cab', mat, colour, along=about)


inlay(9.62, B['barY'] + 0.0155, B['barY'] - 0.0095, 0.0010, 'brass', BRASS_D)
inlay(9.50, B['barY'] + 0.0145, B['barY'] - 0.0085, 0.0016, 'iron', BLACK)
for s in (-1, 1):
    put(lathe([(-0.006, 0), (-0.006, 0.0070), (-0.0045, 0.0085), (0.004, 0.0085), (0.006, 0.0070), (0.006, 0)], 14), 'cab', 'brass', BRASS, place(s * w, B['barY'], bar_z, ry=-s * math.pi / 2))
for i in range(1, 8):
    # Marks along it, so a glance says how much of the way.
    a = -math.atan2(lerp(-w, w, i / 8), -bar_z) / DEG
    put(box(0.0012, 0.0042 if i % 4 else 0.007, 0.0006), 'cab', 'iron', BONE, on_board(a, down(B['barY'] + 0.0105), 0.0018), closed=False, flat=True)
# The hull's red lamp and the hold's amber one, each under its own pair of dials.
for s in (-1, 1):
    collar(on_board(s * B['sideLampDeg'], down(B['sideLampY']), 0.0), B['sideLamp'], 0.008)


# ---------------------------------------------------------------- switches

def shelf(a, t):
    """A place on the shelf, `t` from the back of it to the front, and square to it."""
    p = at(a, lerp(fr, er + 0.008, t), lerp(fy + 0.002, ey + 0.007, t))
    slope = math.atan2((ey + 0.007) - (fy + 0.002), fr - er - 0.008)
    n = (at(a, math.sin(slope), 0) + V(0, math.cos(slope), 0)).normalized()
    x = V(math.cos(a * DEG), 0, -math.sin(a * DEG))
    m = Matrix((x, n, x.cross(n))).transposed().to_4x4()
    m.translation = p
    return m


for s in (-1, 1):
    # Four toggles on a plate, some up and some down, each with a guard.
    put(box(0.082, 0.003, 0.021, 0.001, worn=True), 'cab', 'brass', BRASS_D, shelf(s * 20.5, 0.68) @ place(y=0.002), edge=WORN)
    for i in range(4):
        m = shelf(s * 20.5, 0.68) @ place((i - 1.5) * 0.019, 0.0035, 0, rx=-math.pi / 2)
        put(lathe([(0, 0.0052), (0.0025, 0.0052), (0.0045, 0.0032), (0.0045, 0)], 8), 'cab', 'brass', BRASS, m, closed=False)
        throw = 0.45 if M.rng.random() < 0.6 else -0.45
        put(lathe([(0, 0.0014), (0.006, 0.0019), (0.0088, 0.0026), (0.0110, 0.0016), (0.0116, 0)], 7), 'cab', 'iron', BONE if i == 0 else IRON_L, m @ place(z=0.003, rx=throw), closed=False)
    # Two knobs, fluted, with a white line on each.
    for a, r in ((31.0, 0.0105), (36.2, 0.0085)):
        m = shelf(s * a, 0.5) @ place(y=0.002, rx=-math.pi / 2) @ Matrix.Rotation(M.rng.random() * 4, 4, 'Z')
        put(lathe([(0, r * 1.5), (0.002, r * 1.5), (0.003, r * 1.1)], 16), 'cab', 'brass', BRASS_D, m, closed=False)
        rows = [[V(math.cos(k / 20 * TAU) * q * (0.90 if k % 2 else 1.0), math.sin(k / 20 * TAU) * q * (0.90 if k % 2 else 1.0), z) for k in range(20)] for z, q in ((0.002, r), (0.010, r * 0.94), (0.012, r * 0.78))]
        put(solid(rows), 'cab', 'iron', IRON, m)
        put(box(r * 0.16, r * 0.8, 0.0006), 'cab', 'iron', BONE, m @ place(y=r * 0.36, z=0.0122), closed=False, flat=True)
# The speaking tube, to port: a flared mouth on a bent pipe, black down the throat.
m = shelf(45.5, 0.45)
neck = curve([m @ V(0, -0.004, 0), m @ V(0, 0.022, -0.002), m @ V(-0.002, 0.036, 0.006), m @ V(-0.006, 0.042, 0.020)], 9)
put(tube(neck, 0.0062, 9), 'cab', 'brass', BRASS)
put(lathe([(0, 0.011), (0.003, 0.011), (0.005, 0.007)], 12), 'cab', 'brass', BRASS_D, m @ place(rx=-math.pi / 2), closed=False)
put(lathe([(-0.004, 0.0062), (0.006, 0.0085), (0.013, 0.0150), (0.015, 0.0158), (0.0155, 0.0148)], 18), 'cab', 'brass', BRASS, aim(neck[-1], neck[-1] - neck[-3]), closed=False)
put(lathe([(0.0155, 0.0148), (0.012, 0.0112), (0.004, 0.006), (0.004, 0)], 18), 'cab', 'iron', lambda p: BRASS_D if p.z > 0.015 else BLACK, aim(neck[-1], neck[-1] - neck[-3]), closed=False, local=True)
# The throttle, to starboard: a slotted quadrant. Its lever moves, so it is apart.
m = shelf(-45.5, 0.5)
for x in (-0.009, 0.009):
    rows = [[V(x + dx, 0.017 * math.sin(k / 10 * math.pi) * q, -0.017 * math.cos(k / 10 * math.pi) * q) for k in range(11)] for dx, q in ((-0.002, 1), (0.002, 1))]
    fan = [V(x - 0.002, 0, 0)] + rows[0] + [V(x + 0.002, 0, 0)] + rows[1]
    f = [(0, i + 1, i + 2) for i in range(10)] + [(12, 13 + i + 1, 13 + i) for i in range(10)] + [(1 + i, 13 + i, 14 + i, 2 + i) for i in range(10)]
    put((fan, f), 'cab', 'brass', BRASS_D, m, along=straight(2))
put(box(0.034, 0.004, 0.038, 0.0012, worn=True), 'cab', 'brass', BRASS, m @ place(y=0.002), edge=WORN)

# Points all the way up, and the same for the wheel's column below. The shade is
# baked at the points, and with only two, both buried, the whole of it was black.
put(tube([(0, y, 0) for y in (0, 0.0075, 0.016, 0.026, 0.036, 0.042)], 0.0028, 7), 'lever', 'brass', BRASS)
put(lathe([(-0.013, 0), (-0.013, 0.0045), (-0.010, 0.0062), (0.010, 0.0062), (0.013, 0.0045), (0.013, 0)], 10, wooden=True), 'lever', 'wood', rgb(0xa02c20), place(0, 0.045, 0, ry=math.pi / 2))
put(lathe([(-0.013, 0), (-0.013, 0.006), (0.013, 0.006), (0.013, 0)], 8), 'lever', 'brass', BRASS_D, place(ry=math.pi / 2))

# ================================================================ HER WHEEL
# Flat in its own frame, the side she sees at minus z.
put(lathe([(math.cos(k / 8 * TAU) * 0.0062, 0.050 + math.sin(k / 8 * TAU) * 0.0068) for k in range(8)], 32, loop=True, wooden=True), 'yoke', 'wood',
    lambda q: mix(WOOD, WOOD_D, 0.5 + 0.5 * noise.noise(q * 60)))
for z in (-0.0066,):
    put(lathe([(z - 0.0006, 0.0475), (z - 0.0010, 0.0525), (z + 0.002, 0.0530), (z + 0.002, 0.0470)], 32, loop=True), 'yoke', 'brass', BRASS)
put(lathe([(-0.013, 0), (-0.013, 0.006), (-0.009, 0.0105), (0.004, 0.0125), (0.010, 0.0105), (0.010, 0)], 16), 'yoke', 'brass', BRASS)
for i in range(6):
    b = i / 6 * TAU
    d = V(math.cos(b), math.sin(b), 0)
    put(lathe([(0.008, 0.0036), (0.020, 0.0026), (0.030, 0.0038), (0.034, 0.0026), (0.046, 0.0030)], 8), 'yoke', 'brass', BRASS if i else COPPER, aim((0, 0, 0), d), closed=False)
    put(lathe([(0.055, 0.0030), (0.058, 0.0036), (0.062, 0.0030), (0.069, 0.0046), (0.075, 0.0036), (0.077, 0)], 8, wooden=True), 'yoke', 'wood',
        lambda p: mix(WOOD, GREASE, 0.9 * ramp(p.z, 0.058, 0.068)), aim((0, 0, 0), d), closed=False, local=True)      # black with her hands
# The column it stands on, with a leather boot at the deck.
dy = C['deckY']
deck = dy + 0.0235       # the top of the planks
foot, head = V(0, deck, -0.325), V(0, dy + 0.172, -0.346)
put(tube([foot.lerp(head, i / 8) for i in range(9)], [lerp(0.0135, 0.0105, i / 8) for i in range(9)], 14), 'cab', 'brass', BRASS)
boot = [(-0.006, 0.036)]
for i in range(5):
    r0 = lerp(0.032, 0.018, i / 4)
    boot += [(0.007 + i * 0.010, r0 + 0.004), (0.012 + i * 0.010, r0 - 0.003)]
put(lathe(boot + [(0.061, 0.0145)], 18), 'cab', 'leather', HIDE_D, aim(foot, head - foot), closed=False)
# Held down by a ring that lies flat on the planks, though the column leans.
put(lathe([(0, 0.0475), (0.0025, 0.0475), (0.0040, 0.0460), (0.0040, 0.0345)], 20), 'cab', 'brass', BRASS_D, aim(foot, V(0, 1, 0)), closed=False)
put(lathe([(0, 0.0165), (0.010, 0.0165), (0.012, 0.012)], 14), 'cab', 'brass', BRASS, aim(foot + (head - foot) * 0.40, head - foot), closed=False)
put(lathe([(0, 0.014), (0.012, 0.016), (0.018, 0.012)], 14), 'cab', 'brass', BRASS, aim(foot + (head - foot) * 0.90, head - foot), closed=False)
for i in range(6):
    b = i / 6 * TAU
    screw(foot + V(math.cos(b) * 0.0425, 0.004, math.sin(b) * 0.0425), V(0, 1, 0), 0.003)
# Rudder pedals either side.
for s in (-1, 1):
    m = place(s * 0.082, deck + 0.026, -0.405, rx=0.95)
    put(box(0.052, 0.006, 0.066, 0.0018, worn=True), 'cab', 'iron', IRON, m, edge=IRON_L)
    for i in range(5):
        put(box(0.044, 0.004, 0.005, 0.0012), 'cab', 'brass', BRASS_D, m @ place(y=0.004, z=(i - 2) * 0.012), closed=False)
    put(tube([V(s * 0.082, deck - 0.002, -0.418), m @ V(0, -0.004, -0.012)], 0.0052, 7), 'cab', 'brass', BRASS_D)

# ================================================================ THE DECK
put(lathe([(-0.02, 0), (-0.02, R * 0.905), (0.010, R * 0.905), (0.010, 0)], 40), 'cab', 'iron', BLACK, place(0, dy + 0.004, 0, rx=-math.pi / 2))
WIDE_B, edge_r = 0.070, R * 0.90 - 0.002


def trodden(q, c):
    """Bare and pale where her heels go, black round the boot and out by the rim, where nobody treads."""
    c = shade(c, 0.90 + 0.30 * noise.noise(V(q.x * 90, 1, q.z * 5)))
    feet = min(math.hypot((abs(q.x) - 0.085) / 0.075, (q.z + 0.30) / 0.17), math.hypot(q.x / 0.20, (q.z + 0.10) / 0.13))
    c = mix(c, RUBBED, 0.85 * ramp(feet + 0.35 * noise.noise(V(q.x * 14, 3, q.z * 9)), 1.15, 0.35))
    return mix(c, GRIME, 0.55 * ramp(math.hypot(q.x, q.z), 0.58, 0.70) + 0.5 * ramp(math.hypot(q.x, q.z + 0.325), 0.075, 0.045))


for i in range(-11, 11):
    near_x, far_x = (abs(i + (0 if i >= 0 else 1)) * WIDE_B + 0.0012), (abs(i + (1 if i >= 0 else 0)) * WIDE_B - 0.0012)
    hand = 1 if i >= 0 else -1
    if near_x > edge_r - 0.006:
        continue
    # Out to the rim and cut to it, the last board as well: rows across it, closer
    # together where its end is cut on the curve.
    a0, a1 = math.asin(near_x / edge_r), math.asin(min(1, far_x / edge_r))
    n = max(1, math.ceil((a1 - a0) / 0.13))
    cut = [edge_r * math.cos(lerp(a0, a1, k / n)) for k in range(n + 1)]     # longest first
    # Each plank is in two lengths, butted somewhere different.
    joint = (0.30 if i % 2 else 0.02) + M.rng.random() * 0.1
    lengths = [(-cut[0], joint - 0.0012), (joint + 0.0012, cut[0])] if joint + 0.05 < cut[-1] else [(-cut[0], cut[0])]
    for za, zb in lengths:
        c = mix(PINE, WOOD, M.rng.random() * 0.75)
        stops = {za, zb} | {z for k in cut for z in (-k, k) if za < z < zb}
        # Points every so often where the wear is, and none where it is not.
        if near_x < 0.30:
            stops |= {z for z in (-0.50, -0.42, -0.36, -0.30, -0.24, -0.18, -0.12, -0.04) if za + 0.03 < z < zb - 0.03 and all(abs(z - k) > 0.03 for k in stops)}
        stops = sorted(stops)
        rows = []
        for k, z in enumerate(stops):
            far = max(near_x + 0.0005, min(far_x, math.sqrt(max(0, edge_r ** 2 - z * z))))
            e = min(0.0020, (far - near_x) * 0.3)
            rows.append([V(hand * x, y, z) for x, y in ((near_x, deck - 0.008), (near_x + e, deck), (far - e, deck), (far, deck - 0.008))])
        pts, faces = grid(rows, flip=hand > 0)
        put((pts, faces), 'cab', 'wood', lambda q, c=c: trodden(q, c), along=straight(2), closed=False)
        if near_x < 0.62:
            for z in (za + 0.016 if za > -0.2 else -cut[-1] + 0.016, zb - 0.016 if zb < 0.45 else cut[-1] - 0.016):
                for x in (near_x + 0.014, min(far_x, edge_r - 0.03) - 0.014):
                    flush(V(hand * x, deck + 0.0004, z), 0.0036)
# The rim it is bolted to, where the glass goes past.
put(lathe([(-0.012, R * 0.90), (-0.012, R * 0.945), (0.012, R * 0.948), (0.021, R * 0.938), (0.021, R * 0.912), (0.014, R * 0.900)], 48, loop=True), 'cab', 'brass', BRASS, place(0, dy + 0.022, 0, rx=-math.pi / 2))
for i in range(20):
    a = i * 18 + 9
    put(lathe([(0, 0.0055), (0.0030, 0.0042), (0.0046, 0)], 8), 'cab', 'brass', BRASS_D, aim(at(a, R * 0.925, dy + 0.0428), V(0, 1, 0)), closed=False)


# ================================================================ THE FRAMES
# Same lines and the same width as ever: the cracks in the glass stop short of
# them, and so does what she can see.
def frame(yaw, r, wide, deep, studs):
    """A bar up the glass from under the deck to the roof line, bevelled, on its line."""
    rows, n = [], 14 if studs else 11
    outward = lambda pol: at(yaw, math.sin(pol), math.cos(pol))  # noqa: E731
    side = V(math.cos(yaw * DEG), 0, -math.sin(yaw * DEG))
    pol = [lerp(G['roofAngle'] + 0.03, 2.10, i / n) for i in range(n + 1)]
    for p in pol:
        o = outward(p)
        edge = ((-wide, deep * 0.4), (-wide, -deep * 0.35), (-wide * 0.62, -deep * 0.62), (-wide * 0.30, -deep), (wide * 0.30, -deep), (wide * 0.62, -deep * 0.62), (wide, -deep * 0.35), (wide, deep * 0.4))
        if not studs:
            edge = [edge[k] for k in (0, 1, 3, 4, 6, 7)]
        rows.append([o * (r + d) + side * w for w, d in edge])
    # Rubbed bright down the middle and dull at the back, where the glass is let in.
    put(solid(rows), 'cab', 'brass', lambda q: mix(shade(BRASS_D, 0.65), mix(BRASS_D, BRASS, 0.3), ramp(r - q.length, -deep * 0.35, deep * 0.9)), along=meridian(yaw))
    if studs:
        for i in range(1, 15):
            p = lerp(G['roofAngle'] + 0.05, 1.98, i / 15)
            o = outward(p)
            rivet(o * (r - deep), -o, 0.0036)


n = C['meridians']
for i in range(n):
    yaw = 360 / n * (i + 0.5)
    main = i in (0, n - 1)
    frame(yaw, R, C['mullionThickness'] if main else C['ribThickness'], C['mullionThickness'] if main else C['ribThickness'] * 1.4, main)
# The header, where the glass stops and the roof starts.
hr, hy, t = R * math.sin(G['roofAngle']), R * math.cos(G['roofAngle']), C['mullionThickness'] * 1.2
# Its sides fall in step with the 24 of the plated roof outside, or the corners
# of the one come through the flats of the other.
put(lathe([(-t, hr - t * 0.3), (-t * 0.35, hr - t * 0.62), (-t * 0.25, hr - t * 0.92), (t * 0.35, hr - t * 0.98), (t * 0.55, hr - t * 0.62), (t, hr - t * 0.55), (t, hr + t * 0.3), (-t, hr + t * 0.3)], 48, loop=True),
    'cab', 'brass', shade(BRASS_D, 0.95), place(0, hy, 0, rx=-math.pi / 2))
for i in range(16):
    a = i * 22.5 + 11.25
    rivet(at(a, hr - t * 0.95, hy + t * 0.05), at(a + 180, 1, 0), 0.0042, colour=BRASS_D, far=True)

# ================================================================ OVERHEAD
top = G['roofAngle']


def dome(yaw, pol, r=R * 0.995):
    return at(yaw, math.sin(pol) * r, math.cos(pol) * r)


# Canvas stretched over the ribs, sagging a little between them.
ROWS, SEG = 8, 32
canvas = []
for i in range(ROWS + 1):
    p = lerp(0.14, top + 0.01, i / ROWS)
    canvas.append([dome(k / SEG * 360, p, R * (0.985 - 0.020 * abs(math.sin((k / SEG * 8) * math.pi)) * math.sin(i / ROWS * math.pi))) for k in range(SEG)])
pts, faces = grid(canvas, close=True)
inward = sum((((pts[f[1]] - pts[f[0]]).cross(pts[f[2]] - pts[f[0]])).dot(pts[f[0]]) for f in faces[:40])) < 0
put((pts, faces if inward else [f[::-1] for f in faces], [1] * len(faces)), 'cab', 'leather',
    lambda q: shade(LINING, 0.62 + 0.38 * abs(math.sin(math.atan2(-q.x, -q.z) * 4)) ** 0.6), closed=False, along=about)
for i in range(8):
    yaw = i * 45
    line = [dome(yaw, lerp(0.15, top - 0.01, k / 6), R * 0.972) for k in range(7)]
    side = V(math.cos(yaw * DEG), 0, -math.sin(yaw * DEG))
    rows = [[p + side * w - p.normalized() * d for w, d in ((-0.013, -0.012), (-0.013, 0.006), (-0.009, 0.010), (0.009, 0.010), (0.013, 0.006), (0.013, -0.012))] for p in line]
    put(solid(rows), 'cab', 'wood', WOOD, along=meridian(yaw))
    for k in (1, 3, 5):
        rivet(line[k] - line[k].normalized() * 0.010, -line[k], 0.0042, far=True)
# The crown they meet at, and a lamp in it.
crown = place(0, R * 0.955, 0, rx=math.pi / 2)
put(lathe([(-0.02, 0.135), (0.004, 0.135), (0.012, 0.126), (0.014, 0.085), (0.024, 0.072), (0.024, 0.052), (0.012, 0.050), (0.012, 0)], 32), 'cab', 'brass', BRASS_D, crown, closed=False)
put(ball(0.047, 16, 6, squash=(1, 1, 0.62), cut=0.5), 'cab', 'glow', lambda p: mix(rgb(0xc8691c), rgb(0xffe6b0), ramp(math.hypot(p.x, p.y), 0.047, 0.010)), crown @ place(z=0.012, rx=math.pi), closed=False, local=True)
for i in range(4):
    a = i / 4 * TAU + 0.4
    put(tube([crown @ V(math.cos(a) * 0.060 * math.cos(b), math.sin(a) * 0.060 * math.cos(b), 0.018 + 0.036 * math.sin(b)) for b in (0, 0.5, 1.0, 1.57)], 0.0024, 5), 'cab', 'brass', BRASS)
# Two grab rails fore and aft, each hung on the trunks the whole cab hangs by.
for s in (-1, 1):
    x, y = s * R * 0.44, hy - 0.022
    put(tube([V(x, y, -0.42), V(x, y, 0.42)], 0.0085, 10), 'cab', 'brass', BRASS)
    for e in (-1, 1):
        put(ball(0.0115, 10, 6), 'cab', 'brass', BRASS_D, place(x, y, e * 0.425))
        z = e * R * 0.46
        up = math.sqrt((R * 0.97) ** 2 - x * x - z * z)
        put(tube([V(x, y, z), V(x, up + 0.01, z)], 0.0155, 12), 'cab', 'iron', IRON_L)
        put(lathe([(-0.017, 0.012), (-0.015, 0.0165), (0.015, 0.0165), (0.017, 0.012)], 12), 'cab', 'brass', BRASS, place(x, y, z))
        put(lathe([(0, 0.034), (0.006, 0.034), (0.009, 0.030), (0.009, 0.0155)], 16), 'cab', 'brass', BRASS_D, place(x, up - 0.004, z, rx=math.pi / 2), closed=False)
    # A line runs along it, clipped, and forward into a gland on the header.
    lx = x - s * 0.020
    lz = -math.sqrt((hr - t * 0.8) ** 2 - lx * lx)
    line = curve([V(lx, hy - 0.004, lz), V(lx, hy - 0.006, lz + 0.05), V(x - s * 0.018, y + 0.012, -0.30), V(x - s * 0.018, y + 0.012, 0.05), V(lx, y + 0.05, 0.40)], 16)
    put(tube(line, 0.0036, 6), 'cab', 'brass', COPPER)
    put(lathe([(0, 0.0095), (0.007, 0.0095), (0.009, 0.0070), (0.016, 0.0062), (0.017, 0.0040)], 8), 'cab', 'brass', BRASS, aim(line[0], line[1] - line[0]) @ place(z=0.004), closed=False)


# ================================================================ THE BENCHES

def bench(yaw):
    a = yaw
    p = at(a, BN['benchRadius'], BN['benchY'])
    m = place(p.x, p.y, p.z, ry=a * DEG)
    w, d, th, drop = BN['benchWidth'], BN['benchDepth'], BN['benchThickness'], BN['benchLegDrop']
    for i in range(3):
        put(box(w, th, d / 3 - 0.0014, 0.002), 'cab', 'wood', mix(WOOD, PINE, 0.2 + i * 0.22), m @ place(z=(i - 1) * d / 3))
    put(box(w + 0.010, 0.012, 0.005, 0.0014, worn=True), 'cab', 'brass', BRASS, m @ place(y=0.006, z=d / 2 + 0.002), edge=WORN)
    for x in (-1, 1):
        put(box(0.005, 0.012, d + 0.004, 0.0014), 'cab', 'brass', BRASS_D, m @ place(x=x * (w / 2 + 0.002), y=0.006))
        put(box(0.016, 0.020, d * 0.8, 0.002), 'cab', 'iron', IRON, m @ place(x=x * w * 0.40, y=-th / 2 - 0.010))
        for z in (-1, 1):
            # Turned legs, with a foot.
            put(lathe([(0, 0.013), (0.006, 0.013), (0.010, 0.007), (0.035, 0.0055), (0.050, 0.009), (0.056, 0.0055), (drop, 0.0075)], 7), 'cab', 'brass', BRASS_D,
                m @ place(x * w * 0.40, -th / 2 - drop - 0.004, z * d * 0.30, rx=-math.pi / 2), closed=False)
    # A shelf below, with something kept on it.
    put(box(w * 0.86, 0.008, d * 0.66, 0.0015), 'cab', 'wood', WOOD_D, m @ place(y=-th / 2 - drop * 0.62))
    return m, -th / 2 - drop * 0.62 + 0.004, th / 2


m, low, high = bench(BN['craftYaw'])
for i in range(3):
    # A dished stand for each mould. The mould itself lifts out, so it is apart.
    x = (i - 1) * BN['slotOffsetX']
    rr = BN['mouldRingRadius']
    put(lathe([(0, rr), (0.004, rr), (0.006, rr * 0.94), (0.006, rr * 0.80), (0.002, rr * 0.74), (0.002, 0)], 22), 'cab', 'brass', BRASS_D, m @ place(x, high, 0, rx=-math.pi / 2), closed=False)
    for k in range(3):
        b = k / 3 * TAU + 0.5
        put(box(0.008, 0.009, 0.005, 0.001), 'cab', 'iron', IRON_L, m @ place(x + math.cos(b) * rr * 0.86, high + 0.007, math.sin(b) * rr * 0.86, ry=-b))
for x, c in ((-0.075, PINE), (0.01, WOOD)):
    # Two crates: a lid with a line of dark under it, straps, and a rope to lift it by.
    cm = m @ place(x, low, 0, ry=x)
    put(box(0.070, 0.0245, 0.058, 0.0015), 'cab', 'wood', c, cm @ place(y=0.01225))
    put(box(0.066, 0.004, 0.054), 'cab', 'iron', BLACK, cm @ place(y=0.0250))
    put(box(0.071, 0.0080, 0.059, 0.0015), 'cab', 'wood', shade(c, 1.12), cm @ place(y=0.0300))
    for k in (-0.022, 0.022):
        put(box(0.005, 0.0350, 0.0605, 0.0008), 'cab', 'iron', IRON, cm @ place(x=k, y=0.0175))
    put(tube([cm @ V(k * 0.013, 0.018 - 0.007 * math.cos(k * math.pi / 2), 0.0295 + 0.004 * math.cos(k * math.pi / 2)) for k in (-1, -0.5, 0, 0.5, 1)], 0.0019, 5), 'cab', 'leather', LINING)
put(lathe([(0, 0), (0, 0.020), (0.030, 0.020), (0.032, 0.022), (0.035, 0.022), (0.035, 0.018), (0.028, 0.018), (0.028, 0)], 14), 'cab', 'iron', IRON_L, m @ place(0.086, low, 0, rx=-math.pi / 2))

m, low, high = bench(BN['repairYaw'])
# A hull plate in for mending: dished, holed, and half a new patch riveted over it.
pl = m @ place(-0.072, high + 0.007, 0, rz=0.04)
rows = [[V((i / 8 - 0.5) * 0.160, 0.006 * math.sin(i / 8 * 3.1) * math.sin(j / 5 * 3.1) + h, (j / 5 - 0.5) * 0.098) for j in range(6)] for h in (0,) for i in range(9)]
under = [[q - V(0, 0.005, 0) for q in row] for row in rows]
sheet = [row + low_row[::-1] for row, low_row in zip(rows, under)]
put(solid(sheet), 'cab', 'iron', lambda q: mix(IRON_L, rgb(0x7a4a30), ramp(noise.noise(q * 34), 0.0, 0.5) * 0.7), pl)
put(box(0.074, 0.004, 0.066, 0.0012, worn=True), 'cab', 'brass', COPPER, pl @ place(0.022, 0.0075, 0.004, ry=0.12), edge=WORN)
for x in range(4):
    for z in (-1, 1):
        rivet(pl @ place(0.022, 0.0095, 0.004, ry=0.12) @ V((x - 1.5) * 0.019, 0, z * 0.026), V(0, 1, 0), 0.0038)
# The hopper's stand and funnel. What is in it lights, so it is apart.
hp = m @ place(*BN['hopperAt'])
put(lathe([(-0.030, 0.007), (-0.012, 0.009), (0.014, 0.031), (0.018, 0.033), (0.018, 0.030), (0.012, 0.026), (-0.006, 0.006), (-0.006, 0)], 20), 'cab', 'brass', BRASS, hp @ place(rx=-math.pi / 2), closed=False)
for k in range(3):
    b = k / 3 * TAU + 0.3
    put(tube([hp @ V(math.cos(b) * 0.022, 0.006, math.sin(b) * 0.022), m @ V(BN['hopperAt'][0] + math.cos(b) * 0.026, high, BN['hopperAt'][2] + math.sin(b) * 0.026)], 0.0024, 6), 'cab', 'iron', IRON_L)
# And a tin under the spout, for what comes through.
put(lathe([(0, 0.0165), (0.0085, 0.0170), (0.0085, 0.0158), (0.0025, 0.0152), (0.0030, 0)], 14), 'cab', 'iron', lambda p: IRON_L if math.hypot(p.x, p.y) > 0.0155 else rgb(0x3b2f28),
    m @ place(BN['hopperAt'][0], high, BN['hopperAt'][2], rx=-math.pi / 2), closed=False, local=True)
# The valve: a pipe up from below, through the bench, with a gland on it.
vx, vy, vz = BN['valveAt']
px, pz = vx - 0.052, vz + 0.004
put(tube([m @ V(px, low, pz), m @ V(px, high + 0.002, pz)] + curve([m @ V(px, high + 0.006, pz), m @ V(px + 0.003, high + 0.0125, pz), m @ V(px + 0.012, high + 0.0145, pz), m @ V(vx, high + 0.0145, vz)], 7), 0.0048, 8), 'cab', 'brass', COPPER)
put(lathe([(0, 0.0105), (0.003, 0.0105), (0.005, 0.0062)], 10), 'cab', 'brass', BRASS_D, m @ place(px, high, pz, rx=-math.pi / 2), closed=False)
put(lathe([(0, 0.013), (0.010, 0.013), (0.0125, 0.010), (0.021, 0.010), (0.022, 0.0055), (vy - high - 0.002, 0.0055)], 12), 'cab', 'brass', BRASS_D, m @ place(vx, high, vz, rx=-math.pi / 2), closed=False)
# A coil of hose and a gas bottle under it.
for i in range(3):
    put(tube([m @ V(-0.07 + math.cos(k / 16 * TAU) * (0.034 - i * 0.004), low + 0.006 + i * 0.010, math.sin(k / 16 * TAU) * (0.034 - i * 0.004)) for k in range(16)], 0.0055, 5, close=True), 'cab', 'leather', HIDE_D)
gas = m @ place(0.055, low + 0.019, 0, ry=-math.pi / 2 - 0.15)
put(lathe([(-0.052, 0), (-0.052, 0.014), (-0.046, 0.019), (0.034, 0.019), (0.041, 0.014), (0.045, 0.007)], 14), 'cab', 'iron', rgb(0x7a2a20), gas, closed=False)
put(lathe([(0.043, 0.0085), (0.049, 0.0085), (0.050, 0.0050), (0.062, 0.0050), (0.062, 0)], 8), 'cab', 'brass', BRASS_D, gas, closed=False)
put(lathe([(0.006, 0.0022), (0.012, 0.0022), (0.0125, 0.0080), (0.0155, 0.0080), (0.0155, 0)], 9), 'cab', 'iron', IRON_L, gas @ place(z=0.057, rx=-math.pi / 2), closed=False)

# ---------------------------------------------------------------- the parts that move and light
# Lamp lenses, all one shape: a cut dome, unit size, +z out.
put(lathe([(0, 1.0), (0.35, 0.94), (0.62, 0.76), (0.80, 0.50), (0.86, 0.24), (0.88, 0)], 16), 'lens', 'lit', PALE, closed=False)
# A pointer, unit long, up y. The spade is far enough out to ride on the coloured
# band, so all that ever crosses a word is a hair.
blade = [(-0.24, 0.055), (-0.18, 0.085), (-0.11, 0.035), (0.0, 0.035), (0.30, 0.022), (0.72, 0.014), (0.80, 0.050), (0.88, 0.045), (1.0, 0.004)]
rows = [[V(-w, y, 0), V(0, y, 0.035), V(w, y, 0), V(0, y, -0.02)] for y, w in blade]
put(solid(rows), 'needle', 'lit', PALE)
put(lathe([(-0.006, 0.0115), (0.002, 0.0115), (0.0045, 0.0085), (0.0055, 0)], 14), 'boss', 'brass', BRASS, closed=False)
# The valve wheel, flat in its own frame.
put(lathe([(math.cos(k / 8 * TAU) * 0.0045, 0.028 + math.sin(k / 8 * TAU) * 0.0048) for k in range(8)], 24, loop=True), 'valve', 'iron', rgb(0x9a2c22))
put(lathe([(-0.007, 0), (-0.007, 0.007), (0.007, 0.007), (0.007, 0)], 10), 'valve', 'brass', BRASS)
for i in range(4):
    b = i / 4 * TAU
    put(lathe([(0.005, 0.0036), (0.016, 0.0028), (0.026, 0.0036)], 6), 'valve', 'iron', rgb(0x9a2c22), aim((0, 0, 0), (math.cos(b), math.sin(b), 0)), closed=False)
# The goods, as they come out of their moulds. Standing on y = 0. What is `lit`
# takes the recipe's colour, and the rest of each is bare metal.
rr = BN['mouldRadius']
up = place(rx=-math.pi / 2)
#   a pressure valve: a painted body with two flanged ports, a stem and a handwheel
put(lathe([(0.004, rr * 0.50), (0.007, rr * 0.56), (0.016, rr * 0.54), (0.020, rr * 0.30), (0.022, rr * 0.20)], 14), 'valve0', 'lit', PALE, up, closed=False)
put(lathe([(-rr * 0.75, rr * 0.22), (rr * 0.75, rr * 0.22)], 10), 'valve0', 'lit', PALE, place(0, 0.012, 0, ry=math.pi / 2), closed=False)
put(lathe([(0, rr * 0.66), (0.003, rr * 0.66), (0.0045, rr * 0.60), (0.0045, rr * 0.40)], 14), 'valve0', 'brass', BRASS_D, up, closed=False)
for s in (-1, 1):
    put(lathe([(rr * 0.70, rr * 0.20), (rr * 0.70, rr * 0.36), (rr * 0.92, rr * 0.36), (rr * 0.92, rr * 0.24), (rr * 0.80, rr * 0.18), (rr * 0.80, 0)], 12), 'valve0', 'brass', BRASS, place(0, 0.012, 0, ry=s * math.pi / 2), closed=False)
put(lathe([(0.021, rr * 0.09), (0.028, rr * 0.09), (0.030, 0)], 6), 'valve0', 'brass', BRASS, up, closed=False)
put(lathe([(0.0262, rr * 0.33), (0.0245, rr * 0.38), (0.0262, rr * 0.43), (0.0279, rr * 0.38)], 14, loop=True), 'valve0', 'brass', BRASS_D, up)
for b in (0.4, 0.4 + math.pi / 2):
    put(box(rr * 0.74, 0.0016, 0.0026), 'valve0', 'brass', BRASS_D, place(0, 0.0262, 0, ry=b))
#   a lamp coil: wire wound on a brass bobbin
wound = [(0.0035 + k * 0.0175 / 12, rr * (0.66 if k % 2 else 0.60)) for k in range(13)]
put(lathe(wound, 14), 'coil0', 'lit', lambda p: shade(PALE, 1.0 if math.hypot(p.x, p.y) > rr * 0.63 else 0.45), up, closed=False, local=True)
for z in (0, 0.021):
    put(lathe([(z, 0), (z, rr * 0.80), (z + 0.0008, rr * 0.84), (z + 0.0022, rr * 0.84), (z + 0.003, rr * 0.80), (z + 0.003, 0)], 16), 'coil0', 'brass', BRASS, up)
put(lathe([(0.024, rr * 0.22), (0.0285, rr * 0.22), (0.030, rr * 0.14), (0.030, 0)], 8), 'coil0', 'brass', BRASS_D, up, closed=False)
#   a ballast charge: a waisted weight in an iron shoe, with a ring in the top
put(lathe([(0.004, rr * 0.84), (0.012, rr * 0.80), (0.018, rr * 0.50), (0.020, rr * 0.30)], 10), 'ballast0', 'lit', PALE, up, closed=False)
put(lathe([(0, rr * 0.88), (0.0048, rr * 0.92), (0.0058, rr * 0.86), (0.0058, rr * 0.78)], 10), 'ballast0', 'iron', IRON_L, up, closed=False)
put(lathe([(0.0185, rr * 0.50), (0.0205, rr * 0.44), (0.0225, rr * 0.24), (0.0225, 0)], 10), 'ballast0', 'iron', IRON_L, up, closed=False)
put(tube([V(math.cos(k / 10 * TAU) * 0.0065, 0.0275 + math.sin(k / 10 * TAU) * 0.0065, 0) for k in range(10)], 0.0018, 5, close=True), 'ballast0', 'iron', IRON_L)
# What is in the hopper: broken ore.
for i in range(9):
    b, q = i * 2.4, 0.0215 * math.sqrt(i / 9)
    k = 0.0065 + M.rng.random() * 0.004
    put(box(k * 1.3, k, k * 1.1, k * 0.2), 'charge', 'lit', shade(PALE, 0.7 + M.rng.random() * 0.3), place(math.cos(b) * q, 0.013 + 0.007 * (1 - i / 9), math.sin(b) * q, rx=M.rng.random() * 3, ry=M.rng.random() * 3))

loose = {node for node, _ in M.bits if node != 'cab'}
M.finish(os.path.join(out_dir, 'cabin.glb'), ao_reach=0.5, ao_strength=0.85, grime=0.10, alone=loose)
