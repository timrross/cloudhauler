"""
The dock at the end of a run: a company freight wharf hung in the sky under two
gas bags. Run by build.mjs, which says how.

IT IS READ FROM ONE SIDE FIRST. A ship comes in along plus z, level with the
ring or a little below it, so what stands against the sky from there was drawn
first: two fat bags with a mast up between them, one long level line of girder,
a crane at either end of it and a tower hung through the middle. The rest is
inside that outline, for whoever comes closer.

A docker stands 0.85 high. Doors, rails, stairs and crates are cut to suit, and
they are what tells the eye how big all of it is.

Angles are in degrees round from starboard, so 90 is the side she arrives on.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from kit import *  # noqa: E402,F403

facts_path, out_dir = sys.argv[sys.argv.index('--') + 1:][:2]
FACTS = json.load(open(facts_path))
D, ORE = FACTS['DOCK'], FACTS['ORE']

STEEL, STEEL_L, DARK, BLACK = rgb(0x586a70), rgb(0x84979b), rgb(0x2b3438), rgb(0x0b0c0d)
OXBLOOD, CREAM, COPPER, BRASS = rgb(0x98382a), rgb(0xe4d3a8), rgb(0x5d8f7e), rgb(0xd8ab3c)
CLOTH, CLOTH2, ROPE = rgb(0xc29650), rgb(0xe6d7b0), rgb(0x8d7b58)
WOOD, WOOD_D, RUST, SOOT, DUST = rgb(0x8a6238), rgb(0x523721), rgb(0x7a3c1c), rgb(0x171310), rgb(0xb99a6b)
LAMP, LAMP_HOT, AMBER = rgb(0xffb14a), rgb(0xffe3a6), rgb(0xe8802a)
GOODS = [mix(shade(rgb(ORE[k]['col']), 1.5), (1, 1, 1), 0.06) for k in ('ferrite', 'cobalt', 'aetherite')]
UP = V(0, 1, 0)

R, DECK = D['ringRadius'], D['deckY']
R_IN, R_OUT = R - 1.8, R + 1.8
RAIL = 0.62

M = Model('station', 11)
dice = random.Random(5)

# Which part of the dock is being built. Each comes out as a piece of its own,
# because the seven stations are put together from these: see STATION_LOOKS in
# src/data.js, which names them, and src/scene/yard.js, which does it.
PART = 'ring'


def part(name):
    global PART
    PART = name


def put(shape, mat, colour, m=None, node=None, **how):
    """
    What is painted goes on as 'coat', a name the kit does not know, so it is
    given no coordinates for a grain. Half of the dock is painted, and on
    something this big the game can work them out from where each corner is.
    """
    M.add(shape, node or PART, mat, colour, m, **how)


def polar(r, deg, y=0.0):
    a = math.radians(deg)
    return V(math.cos(a) * r, y, math.sin(a) * r)


def at(r, deg, y=0.0, turn=0.0):
    """Stand something at a bearing: its z points out from the middle, its x runs along the ring."""
    return Matrix.Translation(polar(r, deg, y)) @ Matrix.Rotation(math.radians(90 - deg + turn), 4, 'Y')


UPRIGHT = Matrix.Rotation(-math.pi / 2, 4, 'X')     # what was spun about z, stood on end


def bar(a, b, r=0.09, mat='iron', colour=STEEL, seg=None, m=None, node=None):
    """One member of a frame. Open ended, because its ends are always in something."""
    put(tube([a, b], r, seg or (3 if r < 0.1 else 4), caps=False), mat, colour, m, node)


def wire(a, b, r=0.05, sag=0.0, colour=ROPE, mat='iron', n=None, m=None):
    a, b = Vector(a), Vector(b)
    n = n or (6 if sag else 1)
    path = [a.lerp(b, i / n) - UP * (sag * 4 * (i / n) * (1 - i / n)) for i in range(n + 1)]
    put(tube(path, r, 3, caps=False), mat, colour, m)


def quad(a, b, c, d):
    return [Vector(p) for p in (a, b, c, d)], [(0, 1, 2, 3)]


def rail(path, posts, close=False, h=RAIL, colour=BRASS, mat='brass', rows=(1.0, 0.52)):
    """Two rails along a path and a post wherever `posts` says."""
    for k in rows:
        put(tube([p + UP * h * k for p in path], 0.045 if k == 1 else 0.032, 3, close=close, caps=False), mat, colour)
    for p in posts:
        put(tube([p, p + UP * h], 0.042, 3, caps=False), mat, colour)


def planks(a, b, width, n, y, thick=0.12):
    """Boards laid across a walk that runs from a to b."""
    along = (b - a) / n
    turn = math.atan2(along.x, along.z)
    for i in range(n):
        p = a + along * (i + 0.5)
        put(box(width + dice.uniform(-0.08, 0.1), thick, along.length * 0.94), 'coat', mix(WOOD, WOOD_D, dice.random() * 0.75),
            place(p.x, y - thick / 2 + dice.uniform(-0.012, 0.012), p.z, ry=turn))


def window(m, w, h, lit=True, cols=2, rows=2, sill=True, frame=OXBLOOD, shutters=False):
    """
    A window in a wall that faces +z. The light in it is uneven, as a room is:
    brightest where the lamp hangs, and somebody's shelf across the bottom.
    """
    if lit:
        hang = dice.uniform(-0.3, 0.3) * w
        nx, ny = 2, 2
        cells = [[V(lerp(-w / 2, w / 2, i / nx), lerp(-h / 2, h / 2, j / ny), 0.03) for i in range(nx + 1)] for j in range(ny + 1)]
        put(grid(cells), 'glow', lambda p: mix(LAMP_HOT, AMBER, ramp(math.hypot((p.x - hang) / w, (p.y - h * 0.2) / h), 0.1, 0.75)), m, closed=False, local=True)
    else:
        put(quad((-w / 2, -h / 2, 0.03), (w / 2, -h / 2, 0.03), (w / 2, h / 2, 0.03), (-w / 2, h / 2, 0.03)), 'iron', rgb(0x2a3436), m, closed=False)
    ring = []
    for k, z in ((0.13, 0.0), (0.13, 0.14), (0.0, 0.14)):
        ring.append([V(sx * (w / 2 + k), sy * (h / 2 + k), z) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    put(grid(ring, close=True), 'coat', frame, m, closed=False)
    for i in range(1, cols):
        x = lerp(-w / 2, w / 2, i / cols)
        put(quad((x - 0.03, -h / 2, 0.07), (x + 0.03, -h / 2, 0.07), (x + 0.03, h / 2, 0.07), (x - 0.03, h / 2, 0.07)), 'coat', shade(frame, 0.7), m, closed=False)
    for i in range(1, rows):
        y = lerp(-h / 2, h / 2, i / rows)
        put(quad((-w / 2, y - 0.03, 0.065), (w / 2, y - 0.03, 0.065), (w / 2, y + 0.03, 0.065), (-w / 2, y + 0.03, 0.065)), 'coat', shade(frame, 0.7), m, closed=False)
    if shutters:
        for s in (-1, 1):
            x0, x1 = sorted((s * (w / 2 + 0.16), s * (w / 2 + 0.52)))
            put(quad((x0, -h / 2, 0.06), (x1, -h / 2, 0.06), (x1, h / 2, 0.06), (x0, h / 2, 0.06)), 'coat', shade(COPPER, dice.uniform(0.75, 1.1)), m, closed=False)
    if sill:
        y, x = -h / 2 - 0.13, w / 2 + 0.22
        put(grid([[V(q, y + dy, z) for q in (-x, x)] for dy, z in ((-0.12, 0.0), (-0.12, 0.26), (0.0, 0.26), (0.0, 0.0))], flip=False), 'coat', CREAM, m, closed=False)


def door(m, w=0.8, h=1.3, colour=COPPER):
    """Standing on the ground at m, facing +z, with a lamp over it."""
    put(box(w + 0.24, h + 0.14, 0.16), 'coat', WOOD_D, m @ place(0, h / 2 + 0.07, 0.04))
    put(box(w, h, 0.1), 'coat', colour, m @ place(0, h / 2, 0.12))
    put(quad((-w * 0.3, h * 0.56, 0.18), (w * 0.3, h * 0.56, 0.18), (w * 0.3, h * 0.86, 0.18), (-w * 0.3, h * 0.86, 0.18)), 'glow', LAMP, m, closed=False)
    lantern(m @ place(0, h + 0.55, 0.42), 0.13)
    bar(V(0, h + 0.8, 0), V(0, h + 0.8, 0.42), 0.03, 'brass', BRASS, 3, m)


def lantern(m, r, node=None, colour=LAMP_HOT, rim=LAMP):
    """A caged lamp hanging at m: the glass, a brass hat, a foot, and four wires."""
    put(ball(r, *((7, 4) if r > 0.25 else (6, 3)), (1, 1.15, 1)), 'glow', lambda p: mix(colour, rim, ramp(abs(p.y), 0, r * 1.2)), m, node=node, local=True)
    put(lathe([(r * 0.8, r * 1.25), (r * 1.15, r * 0.75), (r * 2.0, 0.0)], 7), 'brass', BRASS, m @ UPRIGHT)
    put(lathe([(-r * 1.35, 0.0), (-r * 1.3, r * 0.45), (-r * 0.95, r * 0.6)], 6), 'brass', BRASS, m @ UPRIGHT)
    for k in range(3 if r > 0.15 else 0):
        a = k / 3 * TAU + 0.4
        put(tube([V(math.cos(a) * r * q, r * y, math.sin(a) * r * q) for q, y in ((1.15, 0.85), (1.22, 0), (0.6, -1.0))], r * 0.07, 3, caps=False), 'brass', BRASS, m)


ALL_ROUND = 'fblrt'


def crate(m, sx, sy, sz, colour, shown=ALL_ROUND):
    """
    Goods, boxed: a painted panel let in to a frame of battens on every side
    that is `shown`, front, back, left, right, top or under. The rest are plain
    board, because they are hard up against the next crate and only their
    edges are ever seen.
    """
    wood = mix(WOOD, WOOD_D, dice.uniform(0.0, 0.45))
    colour = shade(colour, dice.uniform(0.8, 1.1))
    for key, rx, ry in (('f', 0, 0), ('r', 0, 90), ('b', 0, 180), ('l', 0, 270), ('t', -90, 0), ('u', 90, 0)):
        w, h, d = (sx, sz, sy) if rx else (sx if ry % 180 == 0 else sz, sy, sz if ry % 180 == 0 else sx)
        f = m @ Matrix.Translation((0, sy / 2, 0)) @ Matrix.Rotation(math.radians(ry), 4, 'Y') @ Matrix.Rotation(math.radians(rx), 4, 'X') @ Matrix.Translation((0, 0, d / 2))
        b = 0.13
        outer = [V(x * w / 2, y * h / 2, 0) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        if key not in shown:
            if key not in 'tu':
                put(quad(*outer), 'coat', shade(wood, 0.8), f, closed=False)
            continue
        inner = [V(x * (w / 2 - b), y * (h / 2 - b), 0) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        put(grid([outer, inner], close=True), 'coat', wood, f, closed=False)
        # The panel runs in behind its frame, or there is daylight round it.
        put(quad(*[V(math.copysign(w / 2 - 0.05, p.x), math.copysign(h / 2 - 0.05, p.y), -0.05) for p in inner]), 'coat', colour, f, closed=False)
        if key in 'fb':
            # One batten corner to corner, so it is a crate and not a dice.
            n = V(inner[2].y - inner[0].y, inner[0].x - inner[2].x, 0).normalized() * 0.055
            put(quad(inner[0] - n, inner[0] + n, inner[2] + n, inner[2] - n), 'coat', wood, f @ Matrix.Translation((0, 0, -0.012)), closed=False)


def barrel(m, colour, r=0.42, h=1.05):
    rows = [(0, r * 0.84), (h * 0.24, r), (h * 0.76, r), (h, r * 0.84), (h - 0.05, r * 0.74), (h - 0.05, 0)]
    put(lathe(rows, 8), 'coat', lambda p: mix(colour, DARK, 0.6) if p.z < 0.1 or p.z > h * 0.9 else colour, m @ UPRIGHT, closed=False, local=True)


def docker(m, coat, reach=0.0, cap=OXBLOOD):
    """Somebody at work. Seen at sixty units, so a coat, a head, a cap and two arms."""
    for s in (-1, 1):
        put(tube([V(s * 0.07, 0, 0.02 * s), V(s * 0.06, 0.38, 0)], [0.065, 0.085], 3, caps=False), 'coat', DARK, m)
        put(tube([V(s * 0.13, 0.64, 0), V(s * 0.2, 0.5 + reach * 0.1, 0.05 + reach * 0.1), V(s * 0.14, 0.42 + reach * 0.3, 0.12 + reach * 0.16)], 0.05, 3, caps=False), 'coat', shade(coat, 0.85), m)
    put(lathe([(0.3, 0.17), (0.48, 0.12), (0.64, 0.145), (0.72, 0.03)], 6, 0.75), 'coat', coat, m @ UPRIGHT)
    put(ball(0.09, 5, 3), 'coat', rgb(0xb98762), m @ place(0, 0.79, 0))
    put(lathe([(0.81, 0.125), (0.89, 0.085), (0.92, 0)], 6), 'coat', cap, m @ UPRIGHT)


# ================================================================ THE RING
# A box girder of welded tube, thirty six bays round, with a plank walk on it.
BAYS = 36
STEP = 360 / BAYS
nodes = [i * STEP for i in range(BAYS)]
TOP, FOOT = DECK - 0.3, -D['ringTube']
CHORDS = ((R_OUT, TOP, 0.17), (R_IN, TOP, 0.15), (R_OUT - 0.5, FOOT, 0.2), (R_IN + 0.5, FOOT, 0.17))
for r, y, thick in CHORDS:
    put(tube([polar(r, a, y) for a in nodes], thick, 5 if thick > 0.16 else 4, close=True), 'iron', STEEL)
for i, a in enumerate(nodes):
    b = a + STEP
    oT, iT, oB, iB = (polar(r, a, y) for r, y, _ in CHORDS)
    oT2, iT2, oB2, iB2 = (polar(r, b, y) for r, y, _ in CHORDS)
    bar(oT, oB, 0.11)
    bar(iT, iB, 0.09)
    bar(oB, iB, 0.08)
    # A joist under the boards, deep enough to be seen from below.
    put(box(0.14, 0.26, R_OUT - R_IN + 0.3), 'iron', STEEL, at(R, a, TOP + 0.05))
    # The outside is crossed both ways, in the company's red. It is the side
    # that gets hit.
    bar(oT, oB2, 0.075, colour=OXBLOOD, mat='coat')
    bar(oB, oT2, 0.075, colour=OXBLOOD, mat='coat')
    bar(*((iT, iB2) if i % 2 else (iB, iT2)), 0.065)
    bar(*((oB, iB2) if i % 2 else (iB, oB2)), 0.06)
    # Plates where the members meet.
    for r, y, _ in CHORDS[::2]:
        put(quad((-0.34, -0.26, 0), (0.34, -0.26, 0), (0.34, 0.26, 0), (-0.34, 0.26, 0)), 'iron', STEEL_L, at(r + 0.2, a, y), closed=False)
    # Boards, four to a bay, cut to the curve. The gaps are too thin to see down.
    for k in range(4):
        p0, p1 = a + (k + 0.015) * STEP / 4, a + (k + 0.985) * STEP / 4
        lift, over = dice.uniform(-0.015, 0.015), dice.uniform(-0.05, 0.12)
        rows = [[polar(R_IN - over, p, y + lift), polar(R_OUT + 0.12 + over, p, y + lift)] for p, y in ((p0, DECK - 0.12), (p0, DECK), (p1, DECK), (p1, DECK - 0.12))]
        put(([p for row in rows for p in row], [(2, 3, 5, 4), (6, 7, 1, 0), (0, 2, 4, 6), (1, 7, 5, 3)]), 'coat', mix(WOOD, WOOD_D, dice.random() * 0.75))

# A kerb round the outside, red, with the company's cream bars where a ship
# comes alongside. It is the line that holds the whole outline together.
KERB = [(DECK - 0.42, R_OUT + 0.20), (DECK - 0.42, R_OUT + 0.30), (DECK + 0.10, R_OUT + 0.30), (DECK + 0.10, R_OUT + 0.18), (DECK - 0.02, R_OUT + 0.18)]
for i in range(BAYS * 2):
    a0, a1 = i * STEP / 2, (i + 1) * STEP / 2
    front = 55 <= a0 < 125
    put(grid([[polar(r, a, y) for y, r in KERB] for a in (a0, a1)]), 'coat', CREAM if front and i % 2 else OXBLOOD, closed=False)


def ring_rail(r, runs, every, rows=(1.0, 0.52)):
    for a0, a1 in runs:
        n = max(1, round((a1 - a0) / every))
        path = [polar(r, lerp(a0, a1, i / n), DECK) for i in range(n + 1)]
        rail(path, path, rows=rows)


# Gaps in the rail where goods and gangways go over the side, and on the inside
# where the four bridges come in.
ring_rail(R_OUT + 0.02, ((72.5, 80), (100, 107.5), (117, 163), (172, 208), (222, 272), (284, 330), (340, 351), (20, 63)), 7.5)
ring_rail(R_IN + 0.05, tuple((45 + q * 90 + 3.2, 135 + q * 90 - 3.2) for q in range(4)), 7.5, (1.0,))

# The gas main: a brass pipe hung inside the ring from the four bridges.
part('pipe')
PIPE_R, PIPE_Y = R * 0.72, -0.75
put(tube([polar(PIPE_R, i / 40 * 360, PIPE_Y) for i in range(40)], 0.36, 7, close=True), 'brass', BRASS)
for i in range(12):
    a = (i + 0.5) / 12 * 360
    put(lathe([(-0.16, 0.36), (-0.14, 0.52), (0.14, 0.52), (0.16, 0.36)], 8), 'iron', STEEL_L, at(PIPE_R, a, PIPE_Y, 90), closed=False)

# ---------------------------------------------------------------- bridges
part('bridges')
HOUSE_R = D['drumRadius']            # to the corners of the tower house
YARD_R = HOUSE_R + 2.6
for q in range(4):
    a = 45 + q * 90
    side = at(0, a) @ V(1, 0, 0) * 1.25
    p0, p1 = polar(YARD_R - 0.35, a), polar(R_IN + 0.1, a)
    planks(p0, p1, 2.55, 18, DECK - 0.02)
    n = 5
    for s in (-1, 1):
        low0, low1 = p0 + side * s * 0.7 + UP * (DECK - 2.1), p1 + side * s * 0.7 + UP * (DECK - 2.1)
        top0, top1 = p0 + side * s + UP * (DECK - 0.24), p1 + side * s + UP * (DECK - 0.24)
        bar(top0, top1, 0.15)
        bar(low0, low1, 0.13)
        for i in range(n):
            bar(top0.lerp(top1, i / n), low0.lerp(low1, (i + 0.5) / n), 0.075, colour=OXBLOOD, mat='coat')
            bar(low0.lerp(low1, (i + 0.5) / n), top0.lerp(top1, (i + 1) / n), 0.075, colour=OXBLOOD, mat='coat')
        path = [p0.lerp(p1, i / 6) + side * s * 0.98 + UP * DECK for i in range(7)]
        rail([path[0], path[-1]], path)
    for i in range(n + 1):
        t = min(1, (i + 0.0) / n)
        bar(p0.lerp(p1, t) + side * 0.7 + UP * (DECK - 2.1), p0.lerp(p1, t) - side * 0.7 + UP * (DECK - 2.1), 0.07)
    # Slings from the bridge down round the gas main.
    c = polar(PIPE_R, a, PIPE_Y)
    for s in (-1, 1):
        bar(c + side * s * 0.6 + UP * 0.9, c + side * s * 0.6 - UP * 0.45, 0.06, colour=DARK)

# ================================================================ THE TOWER
FACES = 12
FACE = 360 / FACES
# Corners either side of dead ahead, so a flat wall faces the ship.
walls = [90 + i * FACE for i in range(FACES)]
APO = math.cos(math.pi / FACES)


def ngon(r, y, n=FACES, off=0.5):
    return [polar(r, 90 + (i + off) * 360 / n, y) for i in range(n)]


def storey(r0, r1, y0, y1, colour, n=FACES, mat='coat', cut=3, tall=4):
    """A ring of flat walls, cut up enough to hold the dirt that runs down them."""
    lo, hi = ngon(r0, y0, n), ngon(r1, y1, n)
    for i in range(n):
        a, b, c, d = lo[i - 1], lo[i], hi[i], hi[i - 1]
        put(grid([[a.lerp(b, k / cut).lerp(d.lerp(c, k / cut), j / tall) for k in range(cut + 1)] for j in range(tall + 1)], flip=True), mat, colour, closed=False)


def belt(r, y, h, d, colour, mat='coat', n=FACES):
    """A moulding round the tower: out, down and back."""
    rows = [ngon(r, y + h / 2, n), ngon(r + d, y + h / 2, n), ngon(r + d, y - h / 2, n), ngon(r, y - h / 2, n)]
    put(grid(rows, close=True), mat, colour)


def wall_at(r, i, y, x=0.0, n=FACES):
    """The middle of a wall, facing out of it."""
    return at(r * math.cos(math.pi / n), 90 + i * 360 / n, y) @ Matrix.Translation((x, 0, 0))


# --- under the deck: the engine room, a riveted drum, and the ballast hopper.
part('engine')
LOW_R, LOW_Y = HOUSE_R * 0.86, -9.4
prof = [(LOW_Y, LOW_R * 0.93), (LOW_Y + 0.5, LOW_R)] + [(lerp(LOW_Y + 0.5, DECK - 0.1, i / 5), LOW_R) for i in range(1, 6)]
put(lathe(prof, 28), 'coat', lambda p: mix(shade(STEEL, 0.95), shade(OXBLOOD, 0.8), 1 if p.y < -7.2 else 0), UPRIGHT, closed=False)
for y in (-9.0, -7.2, -4.7, -2.2):
    put(lathe([(y - 0.2, LOW_R - 0.02), (y - 0.16, LOW_R + 0.12), (y + 0.16, LOW_R + 0.12), (y + 0.2, LOW_R - 0.02)], 28), 'iron', STEEL_L, UPRIGHT, closed=False)
for i in range(12):
    a = 90 + (i + 0.5) * 30
    put(box(0.3, 6.9, 0.26), 'iron', STEEL, at(LOW_R + 0.1, a, -5.6))
    # The deck is carried on brackets off the same ribs.
    bar(polar(LOW_R + 0.1, a, -4.3), polar(YARD_R - 0.5, a, DECK - 0.5), 0.15)
    bar(polar(LOW_R, a, DECK - 0.5), polar(YARD_R + 0.1, a, DECK - 0.5), 0.13)
    m = at(LOW_R, a + 15, -3.5)
    put(lathe([(0.0, 0.62), (0.16, 0.6), (0.2, 0.5), (0.1, 0.44)], 10), 'brass', BRASS, m, closed=False)
    lit = i not in (2, 7)
    put(lathe([(0.09, 0.45), (0.1, 0.0)], 10), 'glow' if lit else 'iron', (lambda p: mix(LAMP_HOT, AMBER, ramp(math.hypot(p.x, p.y), 0.05, 0.46))) if lit else rgb(0x2a3436), m, closed=False, local=True)
# The hopper, and its spout.
part('hopper')
put(lathe([(-14.4, 0.0), (-14.4, 0.62), (-13.3, 0.7), (-13.2, 1.0), (LOW_Y - 0.1, LOW_R * 0.88), (LOW_Y + 0.05, LOW_R * 0.93)], 24), 'coat',
    lambda p: mix(STEEL, RUST, 0.5 * ramp(p.y, -11.5, -13.4)), UPRIGHT)
for k in range(8):
    a = k * 45 + 22.5
    bar(polar(1.05, a, -13.1), polar(LOW_R * 0.9, a, LOW_Y - 0.15), 0.1, colour=STEEL_L)
for y, r in ((-13.25, 1.08), (-11.4, 3.55)):
    put(lathe([(y - 0.14, r - 0.1), (y - 0.1, r + 0.14), (y + 0.1, r + 0.2), (y + 0.14, r)], 24), 'iron', STEEL_L, UPRIGHT, closed=False)
# Exhausts, led down and away. There is gas overhead, so nothing burns above
# the deck and no smoke goes up past the bags.
part('flues')
for a in (20, 160, 250, 290):
    e = curve([polar(LOW_R - 0.2, a, -6.0), polar(LOW_R + 1.3, a, -6.1), polar(LOW_R + 1.75, a, -7.2), polar(LOW_R + 1.75, a, -10.2)], 7)
    put(tube(e, 0.42, 8), 'iron', lambda p: mix(rgb(0x5a4030), SOOT, ramp(p.y, -8.0, -10.0)))
    for p, d in ((e[0].lerp(e[1], 0.6), e[1] - e[0]), (e[5], UP)):
        put(lathe([(-0.12, 0.42), (-0.1, 0.52), (0.1, 0.52), (0.12, 0.42)], 8), 'brass', BRASS, aim(p, d), closed=False)
# A caged ladder down the back of it, for whoever oils the thing.
part('engine')
for s in (-0.28, 0.28):
    m = at(LOW_R + 0.45, 262)
    bar(m @ V(s, DECK - 0.2, 0), m @ V(s, LOW_Y, 0), 0.05, colour=DARK, seg=3)
for k in range(16):
    y = lerp(LOW_Y + 0.2, DECK - 0.7, k / 15)
    bar(m @ V(-0.28, y, 0), m @ V(0.28, y, 0), 0.03, colour=DARK, seg=3)

# --- the yard: a round deck about the foot of the house.
part('yard')
for i in range(48):
    a0, a1 = i * 7.5 + 0.06, (i + 1) * 7.5 - 0.06
    r0, r1 = LOW_R - 0.15, YARD_R + dice.uniform(-0.04, 0.08)
    rows = [[polar(r0, p, y), polar(r1, p, y)] for p, y in ((a0, DECK - 0.14), (a0, DECK), (a1, DECK), (a1, DECK - 0.14))]
    put(([p for row in rows for p in row], [(2, 3, 5, 4), (6, 7, 1, 0), (1, 7, 5, 3)]), 'coat', mix(WOOD, WOOD_D, dice.random() * 0.75))
put(tube([polar(YARD_R - 0.1, i * 10, DECK - 0.34) for i in range(36)], 0.2, 6, close=True), 'iron', STEEL)
for a0, a1 in ((52, 128), (232, 308)):
    n = round((a1 - a0) / 7.5)
    path = [polar(YARD_R - 0.1, lerp(a0, a1, i / n), DECK) for i in range(n + 1)]
    rail(path, path)

# --- the house.
part('house')
Y1, Y2, Y3 = DECK, 10.2, 13.4
storey(HOUSE_R, HOUSE_R, Y1, 3.3, OXBLOOD, tall=2)
storey(HOUSE_R, HOUSE_R * 0.985, 3.3, Y2, CREAM, tall=6)
belt(HOUSE_R - 0.05, 3.3, 0.26, 0.2, WOOD_D)
belt(HOUSE_R - 0.1, 6.65, 0.2, 0.2, OXBLOOD)
for i in range(FACES):
    p, t = polar(HOUSE_R + 0.03, walls[i] + 15, Y1), polar(HOUSE_R * 0.985 + 0.03, walls[i] + 15, Y2)
    bar(p, t, 0.24, 'coat', OXBLOOD)
for i in range(FACES):
    if i in (0, 1, 11):
        continue                    # behind the name board
    for y in (4.95, 8.35):
        for x in (-1.0, 1.0):
            window(wall_at(HOUSE_R + 0.01, i, y, x), 0.86, 1.5, dice.random() < 0.78, shutters=True)
# A door onto each bridge. The bridges come in between two walls, so the door
# stands in a lobby built out from the corner.
for q in range(4):
    a = 45 + q * 90
    m = at(HOUSE_R - 0.2, a, DECK)
    put(box(2.0, 2.0, 1.5), 'coat', OXBLOOD, m @ place(0, 1.0, 0))
    put(box(2.4, 0.14, 2.0), 'coat', COPPER, m @ place(0, 2.08, 0.1, rx=0.09))
    door(m @ place(0, 0, 0.75), 0.9, 1.35)

# The gallery round the second floor, on its brackets.
GAL_R = HOUSE_R + 1.35
put(grid([ngon(HOUSE_R * 0.8, Y2 + 0.16), ngon(GAL_R, Y2 + 0.16), ngon(GAL_R, Y2 - 0.04), ngon(HOUSE_R * 0.8, Y2 - 0.04)], close=True), 'coat', lambda p: mix(WOOD, WOOD_D, 0.3))
belt(GAL_R - 0.05, Y2 + 0.02, 0.36, 0.1, OXBLOOD)
corners = ngon(GAL_R - 0.08, Y2 + 0.16)
rail(corners, [p for i in range(FACES) for p in (corners[i], corners[i - 1].lerp(corners[i], 1 / 3), corners[i - 1].lerp(corners[i], 2 / 3))], close=True)
for i in range(FACES):
    a = walls[i] + 15
    put(tube(curve([polar(HOUSE_R + 0.1, a, Y2 - 1.7), polar(HOUSE_R + 0.45, a, Y2 - 0.7), polar(GAL_R - 0.1, a, Y2 - 0.1)], 4), 0.09, 4, caps=False), 'brass', BRASS)

# --- the drawing office on top of that, all windows, under a copper roof.
part('office')
OFF_R = 6.7
storey(OFF_R, OFF_R, Y2, Y3, CREAM, tall=2)
for i in range(FACES):
    window(wall_at(OFF_R, i, Y2 + 1.95), 2.5, 1.35, i not in (4, 9), cols=4, rows=2)
    bar(polar(OFF_R + 0.03, walls[i] + 15, Y2), polar(OFF_R + 0.03, walls[i] + 15, Y3), 0.17, 'coat', OXBLOOD)
ROOF = [(Y3 - 0.12, OFF_R - 0.3), (Y3 - 0.12, OFF_R + 0.95), (Y3 + 0.06, OFF_R + 1.0), (Y3 + 0.95, 3.6), (Y3 + 1.1, 2.75)]
for (y0, r0), (y1, r1) in zip(ROOF, ROOF[1:]):
    lo, hi = ngon(r0, y0), ngon(r1, y1)
    for i in range(FACES):
        a, b, c, d = lo[i - 1], lo[i], hi[i], hi[i - 1]
        put(grid([[a.lerp(b, k / 2).lerp(d.lerp(c, k / 2), j / 2) for k in range(3)] for j in range(3)], flip=True), 'coat', shade(COPPER, 0.92 + 0.16 * (i % 2)), closed=False)
for i in range(FACES):
    a = walls[i] + 15
    bar(polar(OFF_R + 1.0, a, Y3 + 0.09), polar(3.6, a, Y3 + 0.98), 0.09, 'coat', shade(COPPER, 0.7))

# --- the control cabin, eight sided and all glass, where they watch the sky.
part('cabin')
CAB_R, C0, C1 = 3.1, Y3 + 0.7, Y3 + 3.3
storey(CAB_R, CAB_R, C0, C0 + 0.95, OXBLOOD, 8, cut=2, tall=1)
belt(CAB_R - 0.05, C0 + 0.95, 0.16, 0.2, BRASS, 'brass', 8)
for p, q in zip(ngon(CAB_R - 0.02, C0 + 0.95, 8), ngon(CAB_R - 0.02, C0 + 2.35, 8)):
    bar(p, q, 0.13, 'brass', BRASS)
for i in range(8):
    m = wall_at(CAB_R + 0.12, i, C0 + 1.72, n=8)
    window(m, 2.05, 1.3, True, cols=3, rows=1, sill=False, frame=BRASS)
storey(CAB_R, CAB_R, C0 + 2.35, C1, OXBLOOD, 8, cut=1, tall=1)
put(grid([ngon(r, y, 8) for r, y in ((CAB_R - 0.2, C1 - 0.08), (CAB_R + 0.75, C1 - 0.12), (CAB_R + 0.8, C1 + 0.06), (CAB_R * 0.72, C1 + 0.85), (0.8, C1 + 1.25), (0.4, C1 + 1.3))], close=True, flip=True), 'coat', COPPER, closed=False)
rail([p for p in ngon(CAB_R + 0.68, C1 + 0.05, 8)], ngon(CAB_R + 0.68, C1 + 0.05, 8), close=True, h=0.4)
# Its speaking trumpet and searchlight, on the roof edge toward the berth.
for s in (-1, 1):
    m = place(s * 2.1, C1 + 0.75, 2.6)
    bar(V(0, -0.7, 0), V(0, 0, 0), 0.07, 'brass', BRASS, 4, m)
    if s < 0:
        put(lathe([(-0.5, 0.0), (-0.5, 0.09), (0.0, 0.12), (0.45, 0.3), (0.62, 0.5), (0.6, 0.46), (0.3, 0.16), (0.1, 0.0)], 10), 'brass', BRASS, m @ place(0, 0.1, 0, rx=0.1))
    else:
        put(lathe([(-0.42, 0.0), (-0.4, 0.28), (-0.1, 0.44), (0.3, 0.46), (0.33, 0.4)], 12), 'iron', STEEL_L, m @ place(0, 0.2, 0, rx=0.12), closed=False)
        put(lathe([(0.3, 0.41), (0.34, 0.0)], 12), 'glow', lambda p: mix(LAMP_HOT, LAMP, ramp(math.hypot(p.x, p.y), 0.1, 0.4)), m @ place(0, 0.2, 0, rx=0.12), closed=False, local=True)

# --- the mast, up between the bags to the beacon.
part('mast')
BEACON = D['beaconY']
M0 = C1 + 1.0
legs = [(math.cos(k * TAU / 3 + 0.5), math.sin(k * TAU / 3 + 0.5)) for k in range(3)]


def leg(k, y):
    r = lerp(0.62, 0.28, (y - M0) / (BEACON - 1.2 - M0))
    return V(legs[k % 3][0] * r, y, legs[k % 3][1] * r)


top = BEACON - 1.2
steps = [lerp(M0, top, i / 7) for i in range(8)]
for k in range(3):
    bar(leg(k, M0), leg(k, top), 0.09)
    for i, (a, b) in enumerate(zip(steps, steps[1:])):
        bar(leg(k + i % 2, a), leg(k + 1 - i % 2, b), 0.05, colour=OXBLOOD, mat='coat', seg=3)
put(lathe([(top - 0.1, 0.3), (top, 1.0), (top + 0.12, 1.0), (top + 0.12, 0.0)], 10), 'iron', STEEL, UPRIGHT)
rail([V(math.cos(k / 8 * TAU) * 0.95, top + 0.12, math.sin(k / 8 * TAU) * 0.95) for k in range(8)], [V(math.cos(k / 4 * TAU) * 0.95, top + 0.12, math.sin(k / 4 * TAU) * 0.95) for k in range(4)], close=True, h=0.45)
# The beacon's house: a lamp in a cage under a copper hat. The beam is drawn in game.
put(ball(0.55, 10, 6, (1, 1.2, 1)), 'glow', rgb(0xc8ffe2), place(0, BEACON, 0))
put(lathe([(BEACON - 1.05, 0.5), (BEACON - 0.7, 0.62), (BEACON - 0.6, 0.5)], 10), 'brass', BRASS, UPRIGHT, closed=False)
put(lathe([(BEACON + 0.62, 0.86), (BEACON + 0.72, 0.86), (BEACON + 1.1, 0.4), (BEACON + 1.3, 0.12), (BEACON + 2.0, 0.03), (BEACON + 2.02, 0)], 10), 'coat', COPPER, UPRIGHT)
for k in range(6):
    a = k / 6 * TAU
    bar(V(math.cos(a) * 0.68, BEACON - 0.7, math.sin(a) * 0.68), V(math.cos(a) * 0.7, BEACON + 0.66, math.sin(a) * 0.7), 0.035, 'brass', BRASS, 3)


def flag(m, w, h, bands, blow=1.0):
    """Cloth on a hoist up y, blown along +x. Both sides, because both are seen."""
    n = 7
    for (y0, y1, c) in bands:
        rows = []
        for j in range(3):
            v = lerp(y0, y1, j / 2)
            rows.append([V(i / n * w, (v - 0.5) * h - (i / n) ** 2 * 0.18 * h, math.sin(i / n * 7.5 + v * 1.2) * 0.13 * w * (i / n) ** 0.7 * blow) for i in range(n + 1)])
        for flip in (False, True):
            put(grid(rows, flip=flip), 'canvas', c, m, closed=False, flat=True)


# The company's colours at the yard, and the signal that says the berth is free.
part('spar')
YARD_Y = lerp(M0, top, 0.36)
bar(V(-2.3, YARD_Y, 0), V(2.3, YARD_Y, 0), 0.06, 'coat', WOOD)
wind = math.atan2(-0.57, 0.82)
for x, y, w, h, bands in ((-2.2, YARD_Y - 0.62, 1.5, 0.95, ((0, 0.34, OXBLOOD), (0.34, 0.66, CLOTH2), (0.66, 1, OXBLOOD))),
                          (2.2, YARD_Y - 0.55, 1.2, 0.85, ((0, 0.5, COPPER), (0.5, 1, CLOTH2)))):
    part('flagP' if x < 0 else 'flagS')
    flag(place(x, y, 0, ry=wind), w, h, bands)
part('spar')
wire(V(-2.2, YARD_Y, 0), V(-2.0, C1 + 0.4, 0.8), 0.02)
wire(V(2.2, YARD_Y, 0), V(2.0, C1 + 0.4, 0.8), 0.02)

# ---------------------------------------------------------- the name board
part('board')
BW, BH, BY, BZ = D['boardWidth'], D['boardHeight'], D['boardY'], D['boardZ']
put(box(BW + 0.5, BH + 0.5, 0.2), 'coat', WOOD_D, place(0, BY, BZ - 0.14))
m = place(0, BY, BZ)
edge = []
for k, z in ((0.0, -0.02), (0.02, 0.2), (0.34, 0.24), (0.4, -0.24)):
    edge.append([V(sx * (BW / 2 + k), sy * (BH / 2 + k), z) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
put(grid(edge, close=True, flip=True), 'brass', BRASS, m, closed=False)
for i in range(6):
    x = lerp(-BW / 2 + 0.8, BW / 2 - 0.8, i / 5)
    # Stood off the wall on a frame, and stayed back to it.
    bar(V(x, BY - BH / 2, BZ - 0.32), V(x, BY + BH / 2, BZ - 0.32), 0.1)
    if abs(x) < 7:
        for y in (BY - BH * 0.35, BY + BH * 0.35):
            bar(V(x, y, BZ - 0.3), V(x * 0.9, y - 0.3, HOUSE_R * 0.9), 0.08)
    else:
        bar(V(x, BY + BH * 0.35, BZ - 0.3), V(x * 0.66, BY + BH * 0.3, 6.0), 0.08)
        bar(V(x, BY - BH * 0.35, BZ - 0.3), V(x * 0.66, BY - BH * 0.4, 6.0), 0.08)
for i in range(5):
    x = lerp(-BW / 2 + 1.6, BW / 2 - 1.6, i / 4)
    neck = curve([V(x, BY + BH / 2 + 0.2, BZ - 0.1), V(x, BY + BH / 2 + 0.75, BZ + 0.35), V(x, BY + BH / 2 + 0.62, BZ + 1.0)], 5)
    put(tube(neck, 0.05, 4), 'brass', BRASS)
    g = aim(neck[-1], (0, -0.86, -0.5))
    put(lathe([(-0.16, 0.0), (-0.14, 0.1), (0.02, 0.14), (0.16, 0.46), (0.14, 0.44), (0.02, 0.1)], 9), 'coat', COPPER, g, closed=False)
    put(ball(0.13, 6, 4), 'glow', LAMP_HOT, g @ place(0, 0, 0.12))

# --------------------------------------------- the wings: a shed and the tanks
for s in (-1, 1):
    part('wingS' if s > 0 else 'wingP')
    # A platform out over the side, and what carries it.
    x0, x1, zz = s * (YARD_R - 0.9), s * 16.4, 5.2
    n = 14
    for i in range(n):
        z = lerp(-zz, zz, (i + 0.5) / n)
        put(box(abs(x1 - x0) + dice.uniform(0, 0.15), 0.12, 2 * zz / n * 0.95), 'coat', mix(WOOD, WOOD_D, dice.random() * 0.75), place((x0 + x1) / 2, DECK - 0.06, z))
    for z in (-zz, -zz / 3, zz / 3, zz):
        bar(V(s * (LOW_R - 0.3), DECK - 0.34, z), V(x1, DECK - 0.34, z), 0.16)
        bar(V(s * math.sqrt(max(4, LOW_R ** 2 - z * z)), -4.8, z), V(x1 - s * 0.6, DECK - 0.4, z), 0.14)
    bar(V(x1, DECK - 0.34, -zz), V(x1, DECK - 0.34, zz), 0.16)
    path = [V(s * 10.2, DECK, zz), V(s * 12.2, DECK, zz), V(s * 14.3, DECK, zz), V(x1, DECK, zz)] + [V(x1, DECK, lerp(zz, -zz, i / 5)) for i in range(1, 6)] + [V(s * 14.3, DECK, -zz), V(s * 12.2, DECK, -zz), V(s * 10.2, DECK, -zz)]
    rail([path[0], path[3], path[8], path[-1]], path)

# To port, the goods shed: tarred boards, a tin roof, and a lamp in the window.
part('shed')
sx0, sx1, sz, eave, ridge = -8.9, -15.4, 4.3, DECK + 3.0, DECK + 4.7
mid = (sx0 + sx1) / 2
for z, d in ((sz, 1), (-sz, -1)):
    n = 10
    for i in range(n):
        xa, xb = lerp(sx1, sx0, i / n), lerp(sx1, sx0, (i + 1) / n)
        ya, yb = (lerp(eave, ridge, 1 - abs(x - mid) / abs(sx0 - mid)) for x in (xa, xb))
        z1 = z + d * 0.05 * (i % 2)
        pts = (V(xa, DECK, z1), V(xb, DECK, z1), V(xb, yb, z1), V(xa, ya, z1))
        put(quad(*(pts if d > 0 else pts[::-1])), 'coat', shade(mix(OXBLOOD, WOOD_D, 0.35), dice.uniform(0.75, 1.1)), closed=False)
for z, d in ((sz, 1), (-sz, -1)):
    # Tar paper behind the boards, which do not quite meet.
    pts = [V(sx1, DECK, z - d * 0.03), V(sx0, DECK, z - d * 0.03), V(sx0, eave, z - d * 0.03), V(mid, ridge, z - d * 0.03), V(sx1, eave, z - d * 0.03)]
    put((pts, [(0, 1, 2, 3, 4) if d > 0 else (4, 3, 2, 1, 0)]), 'coat', DARK, closed=False)
put(quad((sx1 + 0.06, DECK, -sz), (sx1 + 0.06, DECK, sz), (sx1 + 0.06, eave, sz), (sx1 + 0.06, eave, -sz)), 'coat', DARK, closed=False)
for i in range(10):
    za, zb = lerp(-sz, sz, i / 10), lerp(-sz, sz, (i + 1) / 10)
    x = sx1 - 0.05 * (i % 2)
    put(quad((x, DECK, za), (x, DECK, zb), (x, eave, zb), (x, eave, za)), 'coat', shade(mix(OXBLOOD, WOOD_D, 0.35), dice.uniform(0.75, 1.1)), closed=False)
n = 18
for side in (sx0 + 0.1, sx1 - 0.5):
    rows = []
    for k in range(3):
        t = k / 2
        rows.append([V(lerp(mid, side, t), lerp(ridge + 0.1, eave - 0.05, t) + 0.05 * (j % 2), lerp(-sz - 0.5, sz + 0.5, j / n)) for j in range(n + 1)])
    for flip in (False, True):
        put(grid([[p - UP * (0.06 if flip == (side > mid) else 0) for p in row] for row in rows], flip=flip), 'coat', lambda p: mix(COPPER, RUST, 0.55 * ramp(noise.noise(p * 0.8), 0.0, 0.45)), closed=False)
bar(V(mid, ridge + 0.14, -sz - 0.55), V(mid, ridge + 0.14, sz + 0.55), 0.13, 'coat', shade(COPPER, 0.7))
window(place(sx1 + 1.35, DECK + 1.75, sz + 0.06), 1.2, 1.1)
window(place(mid + 0.0, eave + 0.55, sz + 0.06), 0.8, 0.7, cols=2, rows=1, sill=False)
window(place(sx1 - 0.06, DECK + 1.75, -2.2, ry=-math.pi / 2), 1.3, 1.1)
window(place(sx1 - 0.06, DECK + 1.75, 2.2, ry=-math.pi / 2), 1.3, 1.1)
for z, ry in ((sz + 0.05, 0), (-sz - 0.05, math.pi)):
    # A sliding door, half open on the light inside.
    m = place(mid + (1.3 if z > 0 else 0), DECK, z, ry=ry)
    put(quad((-0.9, 0, 0.03), (0.9, 0, 0.03), (0.9, 2.1, 0.03), (-0.9, 2.1, 0.03)), 'glow', lambda p: mix(LAMP, rgb(0x5a2a0c), ramp(p.y - DECK, 1.7, 0.1)), m, closed=False)
    put(box(1.5, 2.2, 0.12), 'coat', shade(COPPER, 0.8), m @ place(-0.55, 1.1, 0.13))
    bar(V(-1.9, 2.28, 0.14), V(1.5, 2.28, 0.14), 0.05, 'iron', DARK, 4, m)

# To starboard, two gas tanks in cradles, and the valves that feed the bags.
part('tanks')
for k, (x, z0, z1, r, c) in enumerate(((11.6, -4.2, 4.2, 1.35, CREAM), (14.6, -4.2, 4.2, 1.35, CREAM))):
    y = DECK + r + 0.45
    prof = [(z0 - 0.75, 0.0), (z0 - 0.68, r * 0.42), (z0 - 0.42, r * 0.78), (z0, r)] + [(lerp(z0, z1, i / 5), r) for i in range(1, 5)] + [(z1, r), (z1 + 0.42, r * 0.78), (z1 + 0.68, r * 0.42), (z1 + 0.75, 0.0)]
    put(lathe(prof, 16), 'coat', c, place(x, y, 0))
    for z in (z0 + 0.1, 0.0, z1 - 0.1):
        put(lathe([(z - 0.16, r - 0.02), (z - 0.14, r + 0.06), (z + 0.14, r + 0.06), (z + 0.16, r - 0.02)], 16), 'coat', OXBLOOD, place(x, y, 0), closed=False)
    for z in (-3.0, 0, 3.0):
        put(box(2.2, 0.9, 0.35), 'iron', STEEL, place(x, DECK + 0.45, z))
    put(lathe([(0, 0.34), (0.14, 0.34), (0.16, 0.2), (0.4, 0.2), (0.42, 0.0)], 9), 'brass', BRASS, aim(V(x, y + r - 0.06, 1.0), UP), closed=False)
    feed = curve([V(x, y + r + 0.25, 1.0), V(x - 0.2, y + r + 1.0, 1.0), V(x - 1.6, y + r + 1.3, 1.0), V(8.6, y + r + 1.5, 1.6)], 10)
    put(tube(feed, 0.13, 6), 'brass', BRASS)
    # A gauge on the end she can see.
    put(lathe([(z1 + 0.72, 0.4), (z1 + 0.84, 0.38), (z1 + 0.84, 0.3)], 12), 'brass', BRASS, place(x, y + 0.1, 0), closed=False)
    put(lathe([(z1 + 0.8, 0.3), (z1 + 0.81, 0.0)], 12), 'glow', rgb(0xe8d8a8), place(x, y + 0.1, 0), closed=False)

# ---------------------------------------------------------------- stairs, up the back
part('stairs')
for x0, x1, y0, y1, z in ((-3.4, 3.0, DECK, 5.8, -9.5), (3.0, -3.0, 5.8, Y2 + 0.1, -10.3)):
    n = 14
    a, b = V(x0, y0, z), V(x1, y1, z)
    for i in range(n):
        p = a.lerp(b, (i + 0.5) / n)
        put(box(abs(x1 - x0) / n * 0.95, 0.07, 0.78), 'coat', mix(WOOD, WOOD_D, dice.random() * 0.6), Matrix.Translation(p + UP * 0.1))
    for s in (-0.42, 0.42):
        off = V(0, 0, s)
        put(box((b - a).length, 0.3, 0.07), 'coat', OXBLOOD, Matrix.Translation((a + b) / 2 + off) @ Matrix.Rotation(math.atan2(b.y - a.y, b.x - a.x), 4, 'Z'))
        path = [a.lerp(b, i / 5) + off + UP * 0.1 for i in range(6)]
        if s < 0:
            rail([path[0], path[-1]], path)
put(box(1.5, 0.12, 1.9), 'coat', WOOD, place(3.75, 5.85, -9.9))
rail([V(3.1, 5.9, -10.8), V(4.45, 5.9, -10.8), V(4.45, 5.9, -9.0)], [V(3.1, 5.9, -10.8), V(4.45, 5.9, -10.8), V(4.45, 5.9, -9.0)])
put(box(1.7, 0.12, 1.5), 'coat', WOOD, place(-3.7, Y2 + 0.1, -9.9))
for p, q in ((V(4.3, 5.8, -10.7), V(3.6, 3.4, -7.6)), (V(3.2, 5.8, -10.7), V(2.6, 3.4, -7.8)), (V(-4.4, Y2, -10.5), V(-3.8, 7.6, -7.4)), (V(-3.0, Y2, -10.5), V(-2.8, 7.6, -7.8))):
    bar(p, q, 0.08)

# ================================================================ THE BAGS
BR, BGY, BGX = D['bagRadius'], D['bagY'], D['bagSpread']
HALF, FLAT = BR * 1.7, 0.72
GORES, FINE = 18, 3
AROUND = GORES * FINE
KEEL_Y = BGY - BR * FLAT - 1.15


def girth(u):
    return BR * max(0, 1 - abs(2 * u - 1) ** 2.35) ** 0.5


def skin(s, u, a, proud=0.0):
    r = girth(u) + proud
    return V(s * BGX + math.cos(a) * r, BGY + math.sin(a) * r * FLAT, (0.5 - u) * 2 * HALF)


cloths = {}


def on_cloth(s, z, a, proud=0.0):
    """A spot on a bag at a bearing round it, 0 being to starboard, and which way is out from there."""
    axis, way = V(s * BGX, BGY, z), V(math.cos(a), math.sin(a) * FLAT, 0).normalized()
    hit, n, _, _ = cloths[s].ray_cast(axis, way)
    n = n if n.dot(way) > 0 else -n
    return hit + n * proud, n


# None at the middle, where the letters go.
HOOPS = (0.28, 0.72)
# Paler than the ship's own bag: the front of them is always in its own shade.
NOSE = mix(CLOTH, CLOTH2, 0.28)
SEWN = [(0.0, 0.09, NOSE, 4, 0), (0.09, 0.19, NOSE, 2, 1), (0.19, 0.28, NOSE, 2, 1), (0.28, 0.312, OXBLOOD, 1, 0),
        (0.312, 0.41, CLOTH2, 2, 1), (0.41, 0.5, CLOTH2, 2, 1)]
SEWN += [(1 - b, 1 - a, c, n, w) for a, b, c, n, w in SEWN[::-1]]
for s in (-1, 1):
    part('bagS' if s > 0 else 'bagP')
    runs = []
    for u0, u1, colour, n, swell in SEWN:
        rows = []
        for i in range(n + 1):
            t = i / n
            if u0 == 0:
                t = t * t
            elif u1 == 1:
                t = 1 - (1 - t) ** 2
            u = lerp(u0, u1, t)
            puff = math.sin(i / n * math.pi) ** 0.6 if swell else 0.0
            row = []
            for j in range(AROUND):
                a = j / AROUND * TAU
                fat = 1 + (0.030 * math.sin(j % FINE / FINE * math.pi) * (0.35 + 0.65 * puff)) + 0.012 * puff
                c = V(s * BGX, BGY, (0.5 - u) * 2 * HALF)
                row.append(c + (skin(s, u, a) - c) * fat)
            rows.append(row)
        if runs and runs[-1][0] is colour:
            runs[-1][1].extend(rows[1:])
        else:
            runs.append((colour, rows))
    # Where the cloth really is, folds and all, for whatever is sewn to it.
    skins = [grid(rows, close=True) for _, rows in runs]
    P, F = [], []
    for pts, faces in skins:
        F += [tuple(i + len(P) for i in f) for f in faces]
        P += pts
    cloths[s] = BVHTree.FromPolygons(P, F)
    for colour, rows in runs:
        def sewn(p, colour=colour, s=s):
            g = (math.atan2((p.y - BGY) / FLAT, p.x - s * BGX) / TAU * GORES) % 1
            u = 0.5 - p.z / 2 / HALF
            k = 0.6 if min(g, 1 - g) < 0.1 else 1.0
            if min(abs(u - q) for q in (0.19, 0.41, 0.59, 0.81)) < 0.004:
                k = min(k, 0.72)
            # Two bolts of cloth, sewn turn about, and one bag a good deal older.
            if int((math.atan2((p.y - BGY) / FLAT, p.x - s * BGX) / TAU * GORES) % GORES) % 2:
                k *= 0.84
            return shade(mix(colour, rgb(0x9a8d74), 0.4 if s < 0 else 0), k)
        put(grid(rows, close=True, flip=True), 'canvas', sewn, closed=False,
            uv=lambda co, mid, s=s: ((math.atan2(co.y - BGY, co.x - s * BGX) if mid.x - s * BGX > 0 or abs(co.y - BGY) > 0.02 else math.copysign(math.pi, mid.y - BGY)) * 2.2, co.z * 0.3))
    # Straps over the cloth at every frame, and a cap at each end.
    for u in HOOPS:
        w = 0.55
        prof = []
        for dz, h in ((-w / 2, 0.0), (-w * 0.42, 0.27), (w * 0.42, 0.27), (w / 2, 0.0)):
            prof.append((-(u - 0.5) * 2 * HALF + dz, girth(u - dz / 2 / HALF) + h))
        put(lathe(prof, AROUND, FLAT), 'coat', mix(WOOD_D, WOOD, 0.35), place(s * BGX, BGY, 0), closed=False)
    for d in (-1, 1):
        # Two round bags side by side over a name board are a pair of eyes the
        # moment there is anything round on the front of them. They had a dark
        # hoop, battens and a brown cap: an iris, its spokes and a pupil. So the
        # nose is plain cloth and its seams, and the cap is small and cloth too.
        us = [0.0002, 0.001, 0.0022]
        cap = [(HALF + 0.6, 0.0), (HALF + 0.56, 0.11), (HALF + 0.12, 0.17)] + [((0.5 - u) * 2 * HALF + 0.12, girth(u) + 0.1) for u in us] + [((0.5 - 0.0025) * 2 * HALF, girth(0.0025) - 0.02)]
        put(lathe([(z * d, r) for z, r in cap], 16, FLAT), 'iron', shade(NOSE, 0.72), place(s * BGX, BGY, 0))
    # Gas valves along the top, and a hand line between them.
    for u in (0.3, 0.7):
        put(lathe([(-0.3, 0.8), (0.1, 0.8), (0.2, 0.66), (0.2, 0.34), (0.42, 0.5), (0.65, 0.0)], 10), 'brass', BRASS, aim(skin(s, u, math.pi / 2), UP), closed=False)
    line = [skin(s, u, math.pi / 2, 0.75) for u in (0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88)]
    put(tube(line, 0.04, 3, caps=False), 'iron', ROPE)
    for p in line:
        bar(p - UP * 0.8, p, 0.04, 'brass', BRASS, 3)

    # THE RIGGING. A band sewn along each bag below the widest part, and
    # every line made off to it, low enough that none cuts through the bulge. The lines come down to a keel, the keel is stayed to
    # the tower, and the ring hangs from the keel's four corners.
    kx = s * BGX
    kz = [lerp(-10.5, 10.5, i / 10) for i in range(11)]
    BAND = shade(CLOTH, 0.68)
    for q in (-1, 1):
        rows = []
        for i in range(25):
            z = lerp(-10.95, 10.95, i / 24)
            row = []
            thin = min(1, 0.2 + 0.4 * min(i, 24 - i))
            for da, lift in ((-0.05, -0.03), (-0.045, 0.07), (0.045, 0.07), (0.05, -0.03)):
                p, n = on_cloth(s, z, -math.pi / 2 + q * 0.5 + da * thin, lift)
                row.append(p)
            rows.append(row)
        put(grid(rows), 'canvas', BAND, closed=False, flat=True)
    for z in kz:
        for q in (-1, 1):
            a = -math.pi / 2 + q * 0.5
            p, n = on_cloth(s, z, a)
            wire(p + n * 0.1, V(kx + q * 0.7, KEEL_Y + 0.35, z), 0.045)
    for q in (-1, 1):
        bar(V(kx + q * 0.7, KEEL_Y + 0.35, -11.2), V(kx + q * 0.7, KEEL_Y + 0.35, 11.2), 0.14)
        for i in range(10):
            a, b = V(kx + q * 0.7, KEEL_Y + 0.35, kz[i]), V(kx, KEEL_Y - 0.65, kz[i + 1])
            if i % 2:
                a, b = V(kx, KEEL_Y - 0.65, kz[i]), V(kx + q * 0.7, KEEL_Y + 0.35, kz[i + 1])
            bar(a, b, 0.07, 'coat', OXBLOOD)
    bar(V(kx, KEEL_Y - 0.65, -11.2), V(kx, KEEL_Y - 0.65, 11.2), 0.16)
    for z in kz[::2]:
        bar(V(kx - 0.7, KEEL_Y + 0.35, z), V(kx + 0.7, KEEL_Y + 0.35, z), 0.07)
    for z in (-11.2, 11.2):
        # The end frame, a flat triangle with the stays made off to its foot.
        tri = [V(kx + 0.95, KEEL_Y + 0.58, z), V(kx, KEEL_Y - 1.0, z), V(kx - 0.95, KEEL_Y + 0.58, z)]
        put(solid([[p + V(0, 0, d) for p in tri] for d in (-0.09, 0.09)]), 'coat', OXBLOOD)
        put(lathe([(-0.16, 0.0), (-0.16, 0.2), (0.16, 0.2), (0.16, 0.0)], 8), 'brass', BRASS, place(kx, KEEL_Y + 0.05, z))
        # What ties it to the ring and to the tower, where a bag of its own has neither.
        part('stayS' if s > 0 else 'stayP')
        for reach, r in ((56, 0.10), (34, 0.10)):
            foot = polar(R, reach, DECK)
            foot = V(s * foot.x, foot.y, math.copysign(foot.z, z))
            wire(V(kx, KEEL_Y - 0.6, z), foot + UP * 0.5, r, colour=STEEL_L)
            put(lathe([(0, 0.3), (0.12, 0.3), (0.2, 0.16), (0.95, 0.12), (1.0, 0.0)], 7), 'iron', STEEL_L, aim(foot, V(kx, KEEL_Y, z) - foot), closed=False)
        part('bagS' if s > 0 else 'bagP')
    part('stayS' if s > 0 else 'stayP')
    # Struts in to the tower, so the bags pull straight up and not together.
    for z in (-3.4, 3.4):
        for y in (Y2 + 0.4, Y3 - 0.2):
            bar(V(kx - s * 0.6, KEEL_Y - 0.3, z * 1.6), V(s * 5.6, y, z), 0.16 if y > Y2 + 1 else 0.12)
    bar(V(kx - s * 0.6, KEEL_Y - 0.3, 0), V(s * 6.3, Y3 - 0.1, 0), 0.16)

def lettering(text, high):
    """Letters as flat shapes about the origin, cut up small enough to lie on a curve."""
    curve_ = bpy.data.curves.new('sign', 'FONT')
    curve_.body, curve_.size, curve_.align_x, curve_.align_y, curve_.resolution_u = text, high * 1.4, 'CENTER', 'CENTER', 3
    curve_.offset = 0.07
    ob = bpy.data.objects.new('sign', curve_)
    bpy.context.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me)
    for k in range(-2, 3):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, k * high * 0.2, 0), plane_no=(0, 1, 0))
    for k in range(-5, 6):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(k * high * 0.32, 0, 0), plane_no=(1, 0, 0))
    return drain(bm)


# Whose it is, along the outside of either bag.
for s in (-1, 1):
    part('lettersS' if s > 0 else 'lettersP')
    pts, faces = lettering('ODF', 3.6)
    laid = [on_cloth(s, -s * p.x, (0 if s > 0 else math.pi) + s * (p.y + 0.4) / (BR * 0.86), 0.13)[0] for p in pts]
    put((laid, faces), 'canvas', OXBLOOD, closed=False, flat=True)

# ================================================================ ON THE RING

def crane(m, luff, length, load):
    """
    A slewing crane: a post, a cabin that turns on it, and a lattice jib along
    +z raised by `luff` degrees. `load` is how far down the hook hangs.
    """
    put(lathe([(0, 1.35), (0.22, 1.35), (0.3, 0.95), (1.5, 0.8), (1.6, 1.15), (1.85, 1.15), (1.85, 0)], 14), 'iron', STEEL, m @ UPRIGHT, closed=False)
    top = m @ Matrix.Translation((0, 1.85, 0))
    put(box(2.0, 0.25, 3.4), 'iron', STEEL, top @ place(0, 0.12, -0.3))
    put(box(1.25, 1.75, 1.6), 'coat', OXBLOOD, top @ place(0.34, 1.12, 0.35))
    put(box(1.5, 0.14, 1.95), 'coat', COPPER, top @ place(0.34, 2.07, 0.4, rx=0.06))
    window(top @ place(0.34, 1.35, 1.16), 0.9, 0.85, cols=2, rows=1, sill=False)
    window(top @ place(0.98, 1.35, 0.4, ry=math.pi / 2), 0.9, 0.85, cols=2, rows=1, sill=False)
    window(top @ place(-0.3, 1.35, 0.4, ry=-math.pi / 2), 0.9, 0.85, cols=2, rows=1, sill=False)
    # The winch and the weight that balances the jib.
    put(lathe([(-0.55, 0.0), (-0.55, 0.5), (-0.45, 0.5), (-0.44, 0.34), (0.44, 0.34), (0.45, 0.5), (0.55, 0.5), (0.55, 0.0)], 10), 'iron', ROPE, top @ place(0, 0.75, -1.05, ry=math.pi / 2))
    put(box(2.1, 1.1, 0.8), 'coat', DARK, top @ place(0, 0.7, -2.1))
    e = math.radians(luff)
    foot, tip = V(-0.55, 0.45, 1.0), V(0, 0.45 + math.sin(e) * length, 1.0 + math.cos(e) * length)
    out = (tip - V(0, 0.45, 1.0)).normalized()
    lift = V(1, 0, 0).cross(out) * -1
    n = 7

    def chord(k, t):
        w = 0.55 * min(1, (1 - t) * 1.5 + 0.12)
        h = 0.95 * math.sin(math.pi * min(1, 0.12 + t * 0.95)) ** 0.6 if t < 1 else 0.05
        p = V(0, 0.45, 1.0).lerp(tip, t)
        return p + (V(-w, 0, 0) if k == 0 else V(w, 0, 0) if k == 1 else lift * h)
    for k in range(3):
        put(tube([chord(k, i / n) for i in range(n + 1)], 0.085, 4, caps=False), 'coat', CREAM if k < 2 else OXBLOOD, top)
    for i in range(n):
        a, b = i / n, (i + 1) / n
        for p, q in ((chord(0, a), chord(2, b)), (chord(1, a), chord(2, b)), (chord(0, a), chord(1, b)), (chord(2, a), chord(0, a)), (chord(2, a), chord(1, a))):
            bar(p, q, 0.045, 'coat', CREAM, 3, top)
    # An A frame behind the cabin that the jib is held up from.
    head = V(0, 3.9, -1.5)
    for s in (-1, 1):
        bar(V(s * 0.85, 0.2, -0.4), head, 0.1, m=top)
        bar(V(s * 0.85, 0.2, -2.1), head, 0.08, m=top)
        wire(head, chord(2, 0.97) + V(s * 0.05, 0, 0), 0.035, colour=DARK, m=top)
    put(lathe([(-0.09, 0.3), (-0.03, 0.24), (0.03, 0.24), (0.09, 0.3)], 9, loop=False), 'brass', BRASS, top @ Matrix.Translation(tip) @ Matrix.Rotation(math.pi / 2, 4, 'Y'), closed=False)
    hook = tip - UP * load + V(0, 0, 0.25)
    wire(tip + V(0, 0, 0.25), hook, 0.035, colour=DARK, m=top)
    put(box(0.34, 0.5, 0.26), 'iron', DARK, top @ Matrix.Translation(hook))
    return top @ Matrix.Translation(hook)


# Starboard, swung out over the side with a crate in its slings.
part('craneS')
C1M = at(R, 4, DECK, 18)
hang = crane(C1M, 38, 11.5, 5.6)
crate(hang @ place(0, -2.6, 0, ry=0.5), 1.7, 1.3, 1.7, GOODS[1], ALL_ROUND + 'u')
for x in (-0.8, 0.8):
    for z in (-0.8, 0.8):
        q = Matrix.Rotation(0.5, 4, 'Y') @ V(x, 0, z)
        wire(hang @ V(0, -0.2, 0), hang @ (q + V(0, -1.3, 0)), 0.03, colour=ROPE)
# Port and aft, its jib stowed high.
part('craneP')
crane(at(R, 197, DECK, -62), 58, 11.0, 4.2)

# The dockmaster's hut, by the berth, and a store on the far side.
part('huts')
for a, turn, c in ((131, -20, CREAM), (312, 0, OXBLOOD)):
    m = at(R - 0.35, a, DECK, turn)
    put(box(2.5, 2.0, 1.9), 'coat', c, m @ place(0, 1.0, 0))
    for s in (-1, 1):
        put(box(2.9, 0.1, 1.35), 'coat', COPPER, m @ place(0, 2.27, s * 0.56, rx=s * 0.45))
        put(([V(s * 1.25, 2.0, -0.95), V(s * 1.25, 2.0, 0.95), V(s * 1.25, 2.5, 0)], [(0, 1, 2) if s < 0 else (0, 2, 1)]), 'coat', c, m, closed=False)
    window(m @ place(0.45, 1.2, 0.96), 1.0, 0.85)
    window(m @ place(1.26, 1.2, 0, ry=math.pi / 2), 0.9, 0.85)
    window(m @ place(-0.2, 1.2, -0.96, ry=math.pi), 0.9, 0.85, a > 200)
    door(m @ place(-1.25, 0, 0, ry=-math.pi / 2), 0.7, 1.3)

part('berth')
# The berth: a winch, bollards and a coil of line either side of the gangway.
for s in (-1, 1):
    a = 90 - s * math.degrees(math.asin(D['mooringFrom']['x'] / R_OUT))
    m = at(R + 0.75, a, DECK)
    for x in (-0.75, 0.75):
        put(box(0.16, 1.0, 1.1), 'iron', STEEL_L, m @ place(x, 0.5, 0))
    put(lathe([(-0.68, 0.0), (-0.68, 0.52), (-0.58, 0.52), (-0.56, 0.36), (0.56, 0.36), (0.58, 0.52), (0.68, 0.52), (0.68, 0.0)], 12), 'iron', lambda p: ROPE if abs((m.inverted() @ p).x) < 0.55 else STEEL, m @ place(0, 0.62, 0, ry=math.pi / 2))
    put(lathe([(-0.06, 0.42), (-0.06, 0.52), (0.06, 0.52), (0.06, 0.42)], 12, loop=True), 'brass', BRASS, m @ place(1.05, 0.62, 0, ry=math.pi / 2))
    for k in range(3):
        put(tube([V(1.05, 0.62, 0) + V(0, math.cos(k * TAU / 6) * q * 0.46, math.sin(k * TAU / 6) * q * 0.46) for q in (-1, 1)], 0.035, 3, caps=False), 'brass', BRASS, m)
    # The lead it pays out through, on the kerb.
    put(box(0.9, 0.35, 0.4), 'iron', STEEL_L, at(R_OUT + 0.15, a, DECK + 0.17))
for a in (66, 71, 97, 109, 114, 178, 230, 262, 345):
    m = at(R_OUT - 0.55, a, DECK)
    put(box(1.1, 0.1, 0.5), 'iron', DARK, m @ place(0, 0.05, 0))
    for x in (-0.3, 0.3):
        put(lathe([(0.05, 0.14), (0.42, 0.12), (0.46, 0.21), (0.6, 0.0)], 6), 'iron', STEEL_L, m @ place(x, 0, 0) @ UPRIGHT, closed=False)
for a, r in ((83.5, 0.45), (69, 0.38), (111.5, 0.42), (240, 0.45)):
    for k in range(1 if r < 0.44 else 2):
        put(tube([polar(R - 0.5, a, DECK + 0.09 + k * 0.16) + V(math.cos(t) * r, 0, math.sin(t) * r) for t in (i / 10 * TAU for i in range(10))], 0.1, 4, close=True), 'canvas', ROPE)
part('fenders')
# Fenders down the outside: old rope wound on a spar, hung on chains.
for a in (60, 75, 90, 105, 120, 142, 165, 192, 218, 245, 272, 300, 332, 355, 20, 42):
    m = at(R_OUT + 0.62, a, -0.55)
    put(lathe([(-1.25, 0.0), (-1.18, 0.26), (-0.8, 0.41), (0.8, 0.41), (1.18, 0.26), (1.25, 0.0)], 6), 'canvas', lambda p: mix(ROPE, DARK, 0.45 + 0.3 * noise.noise(p * 3)), m @ UPRIGHT)
    wire(m @ V(0, 1.15, 0), m @ V(0, 1.75, -0.4), 0.05, colour=DARK)

part('goods')
# Goods, stacked where there is a crane to lift them and nothing to hit.
# Big cases below and small ones on top, one trade's colour to a stack.
for a0, a1, high in ((137, 161, 3), (323, 349, 3), (208, 226, 2), (23, 43, 2), (246, 261, 2)):
    a, kind = a0, dice.randrange(3)
    while a < a1:
        if dice.random() < 0.45:
            kind = (kind + 1) % 3
        long = dice.choice((1.5, 1.5, 2.5))
        wide = math.degrees(long / R) + 0.25
        for r in (R - 0.9, R + 0.65):
            y, across = DECK, 1.42
            count = dice.choice((1, high, high))
            for k in range(count):
                h = dice.choice((1.15, 1.35))
                size = long * (1 if k < 2 else 0.8)
                crate(at(r + dice.uniform(-0.05, 0.05), a + wide / 2, y, dice.uniform(-3, 3)), size, h, across, GOODS[kind if dice.random() < 0.85 else dice.randrange(3)],
                      ('b' if r < R else 'f') + ('r' if a == a0 else '') + ('l' if a + wide >= a1 else '') + ('t' if k == count - 1 else ''))
                y += h
        a += wide
for a, r, c in ((57, 26.2, OXBLOOD), (58.5, 27.0, OXBLOOD), (56.6, 27.3, COPPER), (121, 26.2, COPPER), (122.6, 26.9, OXBLOOD), (120.9, 27.2, COPPER), (186, 26.1, COPPER), (274, 27.6, OXBLOOD), (275.8, 26.8, OXBLOOD), (277, 27.7, COPPER)):
    barrel(at(r, a, DECK), shade(c, dice.uniform(0.8, 1.1)))
part('waiting')
# A few on the yard and the platforms, waiting to go in.
for x, z, k in ((-10.4, 4.75, 0), (12.9, 4.6, 2), (-15.7, 4.7, 2), (13.2, -4.6, 1), (-12.6, -4.75, 1)):
    crate(place(x, DECK, z, ry=dice.uniform(-0.2, 0.2)), 0.85, 0.85, 0.85, GOODS[k])

part('posts')
# Lamp posts round the walk, and the ring's own lamps hung under its edge.
for a in (62, 118, 168, 203, 236, 281, 328, 19):
    m = at(R_IN + 0.35, a, DECK)
    put(tube([V(0, 0, 0), V(0, 2.5, 0), V(0, 2.75, 0.2), V(0, 2.75, 0.5)], [0.075, 0.05, 0.05, 0.04], 5, caps=False), 'iron', DARK, m)
    lantern(m @ place(0, 2.35, 0.5), 0.2)
part('lamps')
L, LS = D['lampCount'], D['lampSize']
for i in range(L):
    a = i / L * 360
    p = polar(R_OUT + 0.25, a, D['lampY'])
    lantern(Matrix.Translation(p), LS)
    m = at(R_OUT, a)
    put(tube([m @ V(0, FOOT + 0.1, -0.5), m @ V(0, FOOT - 0.05, 0.25), p + UP * LS * 1.9], 0.07, 4, caps=False), 'iron', DARK)
# The signals: one at each crane's head, and one on a post either side of the berth.
for q in D['signals']:
    # Those on the cranes go wherever the cranes do.
    part('berthLights' if q.get('post') else 'craneLightS' if q['x'] > 0 else 'craneLightP')
    c = rgb(q['col'])
    lantern(place(q['x'], q['y'], q['z']), 0.3, None, mix(c, (1, 1, 1), 0.2), c)
    if q.get('post'):
        bar(V(q['x'], DECK, q['z']), V(q['x'], q['y'] - 0.3, q['z']), 0.06, colour=DARK)

part('ring')
# Hoses and a net slung under the ring, where there is room for them.
for a0, a1, drop in ((40, 52, 1.3), (128, 141, 1.5), (188, 202, 1.2), (246, 259, 1.4), (300, 314, 1.3)):
    p, q = polar(R, a0, FOOT), polar(R, a1, FOOT)
    put(tube([p.lerp(q, i / 9) - UP * drop * 4 * (i / 9) * (1 - i / 9) for i in range(10)], 0.1, 5, caps=False), 'iron', DARK)

part('folk')
# Everybody.
for m, coat, reach in ((at(R + 0.3, 86, DECK, 10), rgb(0x3c5560), 1.6), (at(R + 0.1, 94.5, DECK, -30), rgb(0xa8743a), 0.3), (at(R + 0.6, 104, DECK, 40), rgb(0x3c5560), 0.0),
                       (at(R - 0.2, 127, DECK, 60), rgb(0x6e2c22), 0.2), (at(R + 0.2, 48, DECK, 150), rgb(0xa8743a), 1.0), (at(R, 12.5, DECK, 70), rgb(0x3c5560), 1.8),
                       (at(R, 268, DECK, 0), rgb(0x6e2c22), 0.3), (at(R - 0.3, 173, DECK, 90), rgb(0x3c5560), 0.8), (at(18, 45.8, DECK, 0), rgb(0x6e2c22), 0.4),
                       (at(20.5, 133.6, DECK, 180), rgb(0xa8743a), 1.2), (at(GAL_R - 0.45, 62, Y2 + 0.16), rgb(0x3c5560), 0.6), (at(GAL_R - 0.45, 119, Y2 + 0.16), rgb(0x3a3a3a), 1.0),
                       (at(GAL_R - 0.45, 250, Y2 + 0.16), rgb(0xa8743a), 0.3), (place(-12.2, DECK, 4.75, ry=0.5), rgb(0x6e2c22), 0.7)):
    # One of them stands on the port platform, and is only there if it is.
    part('wingP' if m.translation.x == V(-12.2, 0, 0).x else 'folk' if m.translation.y < Y2 else 'folkUp')
    docker(m, coat, reach)

# ================================================================ WEATHER
# The key light never moves about the dock, so what the bags and the tower keep
# it off is worked out here and laid into the paint. In game that costs nothing.
SUN = V(-30, 40, 25).normalized()
P, F = [], []
for (node, mat), bit in M.bits.items():
    b = len(P)
    P += [Vector(p) for p in bit['p']]
    F += [tuple(i + b for i in f) for f, made in zip(bit['f'], bit['from']) if made not in M.flat]
world = BVHTree.FromPolygons(P, F)
side = SUN.cross(UP).normalized()
over = side.cross(SUN).normalized()
RAYS = [(SUN + side * math.cos(k * 2.4) * 0.045 * math.sqrt(k + 0.5) + over * math.sin(k * 2.4) * 0.045 * math.sqrt(k + 0.5)).normalized() for k in range(7)]


def weather(c, p, n, sky, node, mat):
    rough = noise.noise(p * 0.55) * 0.55 + noise.noise(p * 1.9) * 0.45
    if n.dot(SUN) > 0.02:
        dark = sum(world.ray_cast(p + n * 0.05, d, 70)[0] is not None for d in RAYS) / len(RAYS)
        c = shade(c, 1 - 0.4 * dark)
    if mat == 'canvas':
        # Bleached on top, and grey underneath where it never dries.
        c = mix(c, DUST, 0.30 * ramp(n.y + rough * 0.3, 0.3, 1.0))
        return shade(c, 1 + rough * 0.24 - 0.11 * ramp(n.y, -0.2, -0.95))
    if mat != 'canvas' and mat != 'brass':
        c = mix(c, RUST if mat == 'iron' else SOOT, 0.3 * ramp(sky + rough * 0.25, 0.6, 0.22))
        # Dust lies on what faces up, and rust weeps from what is under a deck.
        c = mix(c, DUST, 0.22 * ramp(n.y + rough * 0.4, 0.6, 1.1))
        if p.y < DECK:
            c = mix(c, RUST, 0.45 * ramp(rough, 0.12, 0.5))
    return shade(c, 1 + rough * 0.2)


M.finish(os.path.join(out_dir, 'station.glb'), ao_reach=3.2, ao_strength=0.7, rays=48, grime=0.08, weather=weather)
