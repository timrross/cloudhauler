"""
The docks: iron towns hung in the sky under clusters of round, patched gas
balloons. Run by build.mjs, which says how.

THIS IS A KIT. Nothing here is a whole dock. Each part is built about its own
foot, or the point it hangs from, and all of them at the same spot, one on top
of another. STATION_LOOKS in src/data.js says which parts a station has and
where each stands, and src/scene/yard.js puts it together in the game. So a
part is shaded by itself and by nothing else: see `alone` in kit.py.

What makes one of these: a cluster of balloons, each on a hoop; under that a
stepped iron hull with its windows lit; long lamplit piers out from it on
arched brackets; and the hull going on down, smaller and smaller, to a spike.

A docker stands 0.85 high. Doors, rails, stairs and crates are cut to suit, and
they are what tells the eye how big all of it is. y is up and +z is the side
she arrives on.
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

# The first ten of these are the pots a station may have its own of: POTS in src/scene/yard.js.
OXBLOOD, CREAM, COPPER, WOOD, DARK, STEEL = rgb(0x8f3128), rgb(0xdcc89c), rgb(0x54786c), rgb(0x86603a), rgb(0x2c2623), rgb(0x74604f)
BRASS, CLOTH, CLOTH2, ROPE = rgb(0xd0a044), rgb(0xe2d0a6), rgb(0xe6d7b0), rgb(0x8d7b58)
STEEL_L, STEEL_D, BLACK = rgb(0x9a846e), rgb(0x4c3d33), rgb(0x0b0c0d)
WOOD_D, RUST, SOOT, DUST = rgb(0x523721), rgb(0x8a4320), rgb(0x171310), rgb(0xb99a6b)
LAMP, LAMP_HOT, AMBER = rgb(0xffb14a), rgb(0xffe3a6), rgb(0xe8802a)
GOODS = [mix(shade(rgb(ORE[k]['col']), 1.5), (1, 1, 1), 0.06) for k in ('ferrite', 'cobalt', 'aetherite')]
UP = V(0, 1, 0)
DECK, RAIL = 0.0, 0.62
R = R_OUT = 20.0

M = Model('station', 11)
dice = random.Random(5)

PART = ''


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


def rail(path, posts, close=False, h=RAIL, colour=STEEL_L, mat='iron', rows=(1.0, 0.52)):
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


def lantern(m, r, node=None, colour=LAMP_HOT, rim=LAMP, mat='glow'):
    """A caged lamp hanging at m: the glass, a brass hat, a foot, and four wires."""
    put(ball(r, *((7, 4) if r > 0.25 else (6, 3)), (1, 1.15, 1)), mat, lambda p: mix(colour, rim, ramp(abs(p.y), 0, r * 1.2)), m, node=node, local=True)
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

# ================================================================ SHARED SHAPES
LAMPS_ON = D['lampsOn']


def lamp(m, r, hot=LAMP_HOT, rim=LAMP):
    """One of the dock's own lamps, which breathe: the glass is a stuff of its own."""
    lantern(m, r, None, hot, rim, 'lamp')


def lamps_of(name, hang=(-0.3,)):
    """The lamps a part has, by the list the game has too: on a post if above the deck, and if below, hung from the lowest of `hang` that is over it."""
    for x, y, z in LAMPS_ON[name]:
        if y > 0:
            out = -math.copysign(0.42, x) if abs(x) > 0.1 else 0
            put(tube([V(x + out, 0, z), V(x + out, y + 0.55, z), V(x + out * 0.6, y + 0.78, z), V(x, y + 0.72, z), V(x, y + 0.36, z)], [0.1, 0.07, 0.055, 0.05, 0.04], 4, caps=False), 'iron', DARK)
            put(lathe([(0, 0.2), (0.25, 0.17), (0.3, 0.1)], 6), 'iron', DARK, place(x + out, 0, z) @ UPRIGHT, closed=False)
            lamp(place(x, y, z), 0.25)
        else:
            bar(V(x, min(h for h in hang if h > y), z), V(x, y + 0.4, z), 0.05, colour=DARK)
            lamp(place(x, y, z), 0.38)


def foot(w, d, c, y=0.0):
    """The corners of an oblong with its corners cut off, going round from starboard toward the front."""
    a, b = w / 2, d / 2
    return [V(a, y, c - b), V(a, y, b - c), V(a - c, y, b), V(c - a, y, b), V(-a, y, b - c), V(-a, y, c - b), V(c - a, y, -b), V(a - c, y, -b)]


def walls(lo, hi, colour, mat='coat', cut=3, tall=3):
    """Flat walls between two rings of corners, cut up enough to hold the dirt that runs down them."""
    n = len(lo)
    for i in range(n):
        a, b, c, d = lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]
        k = max(1, round((b - a).length / cut))
        put(grid([[a.lerp(b, u / k).lerp(d.lerp(c, u / k), v / tall) for u in range(k + 1)] for v in range(tall + 1)], flip=True), mat, colour, closed=False)


def sides(lo, hi=None, t=0.0):
    """
    Each wall between two rings of corners: a frame in the middle of it that
    leans as it does, x along it, y up it and z out of it, and how long it is.
    `t` is how far up the wall that is. One ring alone is upright walls.
    """
    up = hi or [p + UP for p in lo]
    n = len(lo)
    for i in range(n):
        a, b, c, d = lo[i], lo[(i + 1) % n], up[(i + 1) % n], up[i]
        x = (a.lerp(d, t) - b.lerp(c, t))
        y = ((c + d) - (a + b)).normalized()
        z = x.normalized().cross(y).normalized()
        x_, mid = y.cross(z).normalized(), (a.lerp(d, t) + b.lerp(c, t)) / 2
        yield Matrix.Translation(mid) @ Matrix((x_, y, z)).transposed().to_4x4(), x.length


def belt(f, h, d, colour, mat='coat'):
    """A moulding round a ring of corners, `h` high and `d` proud."""
    big = [p + V(p.x, 0, p.z).normalized() * d * 1.1 for p in f]
    put(grid([[p + UP * h / 2 for p in f], [p + UP * h / 2 for p in big], [p - UP * h / 2 for p in big], [p - UP * h / 2 for p in f]], close=True), mat, colour, closed=False)


def arched(m, w, h, lit=True, frame=STEEL_L):
    """A tall window with a round head, in a wall that faces +z. m is the middle of its sill."""
    r = w / 2
    line = [V(-r, 0, 0), V(r, 0, 0), V(r, h - r, 0)] + [V(math.cos(a) * r, h - r + math.sin(a) * r, 0) for a in (math.pi * k / 4 for k in (1, 2, 3))] + [V(-r, h - r, 0)]
    if lit:
        hang = V(dice.uniform(-0.2, 0.2) * w, h * dice.uniform(0.5, 0.7), 0.03)
        rim = [p + V(0, 0, 0.03) for p in line]
        room = dice.uniform(0.55, 1.0)
        put((rim + [hang], [(i, (i + 1) % len(rim), len(rim)) for i in range(len(rim))]), 'glow', lambda p: shade(LAMP_HOT if (p - hang).length < 0.05 else AMBER, room if (p - hang).length < 0.05 else room * 0.62), m, closed=False, local=True)
    else:
        put(([p + V(0, 0, 0.03) for p in line], [tuple(range(len(line)))]), 'iron', rgb(0x1c1714), m, closed=False)
    big = [V(p.x * (1 + 0.14 / r), p.y + (0.14 if p.y > 0 else -0.12), 0) for p in line]
    put(grid([big, [p + V(0, 0, 0.13) for p in big], [p + V(0, 0, 0.13) for p in line]], close=True), 'coat', frame, m, closed=False)
    put(quad((-0.03, 0, 0.07), (0.03, 0, 0.07), (0.03, h, 0.07), (-0.03, h, 0.07)), 'coat', DARK, m, closed=False)
    put(quad((-r, h * 0.5 - 0.03, 0.065), (r, h * 0.5 - 0.03, 0.065), (r, h * 0.5 + 0.03, 0.065), (-r, h * 0.5 + 0.03, 0.065)), 'coat', DARK, m, closed=False)


def truss(a, b, deep, bays, side=None, wide=0.0, colour=STEEL, heavy=0.13, light=0.07, seg=None):
    """A lattice girder hung `deep` below the line from a to b. `side` and `wide` make a box of it."""
    drop = -UP * deep
    for q in ((-0.5, 0.5) if wide else (0,)):
        s = side * wide * q if wide else V(0, 0, 0)
        bar(a + s, b + s, heavy, colour=colour)
        bar(a + s + drop, b + s + drop, heavy, colour=colour)
        for i in range(bays):
            p, r = a.lerp(b, i / bays) + s, a.lerp(b, (i + 1) / bays) + s
            bar(p, p + drop, light, colour=colour)
            bar(*((p + drop, r) if i % 2 else (p, r + drop)), light, colour=colour)
        bar(b + s, b + s + drop, light, colour=colour)
    if wide:
        for i in range(bays + 1):
            p, s = a.lerp(b, i / bays) + drop, side * wide / 2
            bar(p - s, p + s, light, colour=colour)


def swag(a, b, drop, r=0.07, colour=DARK, n=9):
    """A hose or a rope left hanging in a loop."""
    a, b = Vector(a), Vector(b)
    put(tube([a.lerp(b, i / n) - UP * drop * 4 * (i / n) * (1 - i / n) for i in range(n + 1)], r, 4, caps=False), 'iron', colour)


def bracket(m, out, down, colour=STEEL):
    """
    What carries anything that sticks out: a curved rib up the under side of
    it, webbed to the deck. m is where the deck meets the wall, +z outward.
    """
    n = 7
    low = [V(0, -down * math.cos(i / n * math.pi / 2) ** 1.25 - 0.3, out * math.sin(i / n * math.pi / 2) ** 1.15) for i in range(n + 1)]
    for s in (-0.09, 0.09):
        put(tube([p + V(s, 0, 0) for p in low], 0.12, 4, caps=False), 'iron', colour, m)
    bar(V(0, -0.35, 0), V(0, -0.35, out), 0.14, colour=colour, m=m)
    bar(V(0, -0.3, 0.05), V(0, -down - 0.4, 0.05), 0.15, colour=colour, m=m)
    for i in range(1, n - 1):
        bar(low[i], V(0, -0.35, low[i].z), 0.07, colour=colour, m=m)
        bar(low[i], V(0, -0.35, low[i + 1].z), 0.055, colour=colour, m=m)
    put(lathe([(-0.14, 0.0), (-0.14, 0.34), (0.14, 0.34), (0.14, 0.0)], 8), 'iron', STEEL_L, m @ place(0, -down - 0.3, 0.05, ry=math.pi / 2))


def plates(f, y, across=1.5, colour=None):
    """
    A deck laid in iron plates, cut off at the corners. Each is a shade of its
    own, and none is quite level, which is what stops it being a flat brown shape.
    """
    w, d = max(p.x for p in f), max(p.z for p in f)
    c = d - max(p.z for p in f if abs(p.x - w) < 1e-3)
    n = max(2, round(2 * d / across))
    for i in range(n):
        z0, z1 = lerp(-d, d, i / n), lerp(-d, d, (i + 1) / n)
        half = lambda z: w - max(0.0, abs(z) - (d - c))
        k = max(2, round(2 * w / 2.6))
        for j in range(k):
            u0, u1 = lerp(-1, 1, j / k), lerp(-1, 1, (j + 1) / k)
            lift = dice.uniform(0, 0.03)
            pts = [V(u0 * half(z1), y + lift, z1), V(u1 * half(z1), y + lift, z1), V(u1 * half(z0), y + lift, z0), V(u0 * half(z0), y + lift, z0)]
            put(quad(*pts), 'coat', shade(colour or STEEL_D, dice.uniform(0.75, 1.25)), closed=False)


# ================================================================ THE BALLOONS
# Built about its own middle, and the hoop it hangs its load on is part of the rigging.
BR, GORES = D['bagRadius'], D['bagGores']
ROWS = [math.radians(a) for a in D['bagRows']]      # down from the crown


def girth(t):
    """How far out the cloth is at an angle down from the crown, and how high: a ball, drawn in to a neck."""
    low = max(0.0, math.cos(math.pi - t))
    return BR * math.sin(t) * (1 - 0.10 * low * low), BR * math.cos(t) * (1 + 0.10 * low)


def skin(t, a, proud=0.0):
    r, y = girth(t)
    n = V(math.sin(t) * math.cos(a), math.cos(t), math.sin(t) * math.sin(a))
    return V(r * math.cos(a), y, r * math.sin(a)) + n * proud


part('balloon')
# Every square of cloth is a piece of its own, some of them newer than others.
# How it is dyed is the game's business: this is only how light or dark each is.
TONES = [(CLOTH, 6), (shade(CLOTH, 0.86), 4), (rgb(0xcdb084), 3), (rgb(0xb8966a), 2), (rgb(0xefe4c8), 3)]
TONES = [c for c, n in TONES for _ in range(n)]
FU, FV = 3, 2
for i in range(len(ROWS) - 1):
    for g in range(GORES):
        tone = shade(dice.choice(TONES), dice.uniform(0.93, 1.05))
        rows = []
        for j in range(FV + 1):
            t = lerp(ROWS[i], ROWS[i + 1], j / FV)
            row = []
            for k in range(FU + 1):
                a = (g + k / FU) / GORES * TAU
                # Full between the seams, and pulled in at them.
                puff = 0.30 * math.sin(k / FU * math.pi) * math.sin(t)
                row.append(skin(t, a, puff))
            rows.append(row)

        def sewn(p, tone=tone, g=g, i=i):
            a = (math.atan2(p.z, p.x) / TAU * GORES) % 1
            return shade(tone, 0.72 if min(a, 1 - a) < 0.05 else 1.0)
        put(grid(rows), 'canvas', sewn, closed=False, uv=lambda co, mid, g=g: (((math.atan2(co.z, co.x) / TAU * GORES - g + 1.5) % GORES + g) * 1.35, co.y * 0.3))
# Mended: squares sewn over the top, never quite straight.
for _ in range(16):
    t0, a0, w, h, lean = math.radians(dice.uniform(34, 132)), dice.uniform(0, TAU), dice.uniform(0.8, 1.7), dice.uniform(0.8, 1.6), dice.uniform(-0.2, 0.2)
    tone = shade(dice.choice((rgb(0x9b7b52), rgb(0xb8966a), rgb(0xf4ead0), rgb(0x8a6f4e))), dice.uniform(0.85, 1.1))
    rows = []
    for j in range(4):
        row = []
        for k in range(4):
            u, v = (k / 3 - 0.5) * w, (j / 3 - 0.5) * h
            t, a = t0 + (v + u * lean) / BR, a0 + (u - v * lean) / BR / max(0.3, math.sin(t0))
            g = (a / TAU * GORES) % 1
            row.append(skin(t, a, 0.06 + 0.30 * math.sin(g * math.pi) * math.sin(t)))
        rows.append(row)
    put(grid(rows), 'canvas', tone, closed=False, flat=True)
# Cords down every seam and round every other row, tarred.
CORD = rgb(0x5a4632)
for g in range(GORES):
    a = g / GORES * TAU
    put(tube([skin(lerp(ROWS[0], ROWS[-1], j / 13), a, 0.05) for j in range(14)], 0.07, 3, caps=False), 'iron', CORD)
for i in D['bagHoops']:
    put(tube([skin(ROWS[i], k / (GORES * 4) * TAU, 0.05 + 0.30 * math.sin(k % 4 / 4 * math.pi) * math.sin(ROWS[i])) for k in range(GORES * 4)], 0.075, 3, close=True), 'iron', CORD)
# The crown valve, and the neck at the foot with its iron collar.
put(lathe([(BR - 0.35, 1.9), (BR - 0.02, 1.6), (BR + 0.12, 1.5), (BR + 0.2, 0.6), (BR + 0.5, 0.55), (BR + 0.75, 0.0)], 12), 'brass', BRASS, UPRIGHT)
NR, NY = girth(ROWS[-1])
put(lathe([(NY - 1.6, NR * 0.62), (NY - 0.7, NR * 0.72), (NY + 0.1, NR)], 12), 'canvas', shade(CLOTH, 0.6), UPRIGHT, closed=False)
put(lathe([(NY - 1.95, 0.0), (NY - 1.95, NR * 0.66), (NY - 1.5, NR * 0.74), (NY - 1.3, NR * 0.62)], 12), 'brass', shade(BRASS, 0.8), UPRIGHT, closed=False)

# A net over the shoulders, hanging down in points, which spreads the load.
part('net')
NET0, NETN = ROWS[D['bagNet']], 4
for g in range(GORES):
    wide = TAU / GORES
    for j in range(NETN):
        # Row j has one diamond fewer than the row above it.
        for k in range(NETN - j):
            top = NET0 + j * 0.10
            c = (g + (k + 0.5 + j / 2) / NETN) * wide
            half = wide / NETN / 2
            fold = lambda a: 0.12 + 0.28 * math.sin((a / wide % 1) * math.pi)
            for s in (-1, 1):
                put(tube([skin(top, c + s * half, fold(c + s * half)), skin(top + 0.10, c, fold(c))], 0.045, 3, caps=False), 'iron', CORD)
    wire(skin(NET0 + 0.4, (g + 0.5) * wide, 0.4), skin(NET0 + 0.62, (g + 0.5) * wide, 0.36), 0.05, colour=CORD)

# Or a rope in swags round the widest part.
part('swags')
for g in range(GORES):
    path = [skin(ROWS[D['bagNet']] + 0.16 * math.sin(k / 8 * math.pi), (g + k / 8) / GORES * TAU, 0.14 + 0.28 * math.sin(k / 8 * math.pi)) for k in range(9)]
    put(tube(path, 0.075, 3, caps=False), 'iron', CORD)
    put(ball(0.17, 5, 3), 'brass', BRASS, Matrix.Translation(path[0]))

# The lines down from it to a hoop, and what hangs in the hoop.
part('rig')
HOOP_R, HOOP_Y = D['hoopRadius'], -D['hoopDrop']
for g in range(GORES):
    a = (g + 0.5) / GORES * TAU
    p = skin(math.radians(118), a, 0.32)
    wire(p, V(math.cos(a) * HOOP_R, HOOP_Y + 0.1, math.sin(a) * HOOP_R), 0.05, colour=CORD)
    put(ball(0.13, 5, 3), 'iron', DARK, Matrix.Translation(p))
for y, r, thick in ((HOOP_Y, HOOP_R, 0.2), (HOOP_Y - 0.75, HOOP_R * 0.92, 0.14)):
    put(tube([V(math.cos(k / 20 * TAU) * r, y, math.sin(k / 20 * TAU) * r) for k in range(20)], thick, 5, close=True), 'iron', STEEL)
for k in range(10):
    a, b = k / 10 * TAU, (k + 1) / 10 * TAU
    bar(V(math.cos(a) * HOOP_R, HOOP_Y, math.sin(a) * HOOP_R), V(math.cos(b) * HOOP_R * 0.92, HOOP_Y - 0.75, math.sin(b) * HOOP_R * 0.92), 0.06)
    bar(V(math.cos(a) * HOOP_R, HOOP_Y, math.sin(a) * HOOP_R), V(math.cos(a) * HOOP_R * 0.92, HOOP_Y - 0.75, math.sin(a) * HOOP_R * 0.92), 0.06)
# The gas hose, down through the middle of it.
put(tube([V(0, NY - 1.9, 0), V(0.15, HOOP_Y + 1.0, 0.1), V(0, HOOP_Y - 0.5, 0)], 0.16, 5, caps=False), 'iron', DARK)

# ================================================================ THE HULL
part('hull')
# The body under the main deck, all arched windows and iron ribs. Its top is y 0.
HW, HD, HC, HH = 25.0, 19.0, 5.5, 6.4
top, low = foot(HW, HD, HC, 0), foot(HW - 1.0, HD - 1.0, HC, -HH)
walls(low, top, STEEL, tall=4)
for y, h, d in ((-0.35, 0.5, 0.25), (-HH / 2 - 0.05, 0.3, 0.2), (-HH + 0.2, 0.5, 0.3)):
    k = -y / HH
    belt([a.lerp(b, k) for a, b in zip(top, low)], h, d, STEEL_L if h < 0.4 else STEEL_D)
put((low, [tuple(range(8))]), 'coat', shade(STEEL_D, 0.6), closed=False)
for m, long in sides(low, top, 0.5):
    n = max(2, round(long / 2.3))
    for i in range(n + 1):
        x = lerp(-long / 2, long / 2, i / n)
        put(box(0.34, HH - 0.3, 0.34), 'iron', STEEL, m @ place(x, 0, 0.1))
    for i in range(n):
        x = lerp(-long / 2, long / 2, (i + 0.5) / n)
        for y in (0.45, -2.75):
            kind = dice.random()
            if kind < 0.72:
                arched(m @ place(x, y, 0.02), 1.15, 1.95, dice.random() < 0.82)
            elif kind < 0.86:
                # A vent, and the soot it leaves.
                put(lathe([(0, 0.62), (0.3, 0.62), (0.34, 0.5), (0.1, 0.42), (0.1, 0.0)], 10), 'iron', lambda p: DARK if p.z < 0.12 else STEEL_L, m @ place(x, y + 1.0, 0.05), closed=False, local=True)
            else:
                put(box(1.4, 1.9, 0.22), 'coat', shade(OXBLOOD, dice.uniform(0.7, 1.0)), m @ place(x, y + 1.0, 0.1))
                for q in (-0.5, 0.5):
                    put(box(1.5, 0.12, 0.3), 'iron', STEEL_L, m @ place(x, y + 1.0 + q, 0.12))
# A walk round the waist of it, with its own rail.
walk = [a.lerp(b, 0.5) for a, b in zip(top, low)]
edge = [p + V(p.x, 0, p.z).normalized() * 1.3 for p in walk]
put(grid([[p + UP * dy for p in ring] for ring, dy in ((walk, 0.02), (edge, 0.02), (edge, -0.16), (walk, -0.16))], close=True), 'coat', STEEL_D, closed=False)
for a, b in zip(edge, edge[1:] + edge[:1]):
    n = max(1, round((b - a).length / 1.9))
    path = [a.lerp(b, i / n) for i in range(n + 1)]
    rail(path, path[:-1])

part('pipes')
# The plumbing, led round the outside of the hull and down past the foot of it.
for s in (-1, 1):
    x, z = s * (HW / 2 + 0.75), -2.0
    run = curve([V(x - s * 2.0, 1.6, z + 5.2), V(x + s * 0.2, 1.3, z + 5.0), V(x + s * 0.5, -0.6, z + 4.6), V(x + s * 0.3, -4.0, z + 4.2), V(x, -5.4, z + 2.0), V(x - s * 0.1, -5.5, z - 3.0), V(x - s * 1.2, -6.7, z - 3.9), V(x - s * 3.2, -8.1, z - 3.2), V(x - s * 7.2, -8.4, z - 1.6)], 26)
    put(tube(run, 0.62, 9), 'brass', lambda p: mix(BRASS, shade(RUST, 0.7), 0.5 * ramp(noise.noise(p * 0.6), -0.1, 0.4)))
    for i in (3, 7, 11, 15, 18, 21):
        put(lathe([(-0.16, 0.6), (-0.14, 0.82), (0.14, 0.82), (0.16, 0.6)], 9), 'iron', STEEL_L, aim(run[i], run[i + 1] - run[i]), closed=False)
    for k, (dy, dz, r) in enumerate(((0.5, 0.0, 0.24), (1.05, 0.2, 0.18), (1.5, -0.1, 0.24))):
        path = [V(x - s * 1.0, -1.2 - dy, -7.0 + dz), V(x - s * 0.35, -1.2 - dy, -6.0 + dz), V(x - s * 0.3, -1.2 - dy, 1.6 + dz), V(x - s * 0.3, -3.4 - dy, 2.2 + dz), V(x - s * 1.2, -4.2 - dy, 2.2 + dz)]
        put(tube(path, r, 6), 'brass' if k == 1 else 'coat', BRASS if k == 1 else COPPER)
part('drum')
# A great drum slung on its side across the front corner of the hull. Its foot is the hull's own.
for s in (-1,):
    m = place(s * 8.5, -4.5, HD / 2 - 0.3, ry=math.radians(s * 45))
    put(lathe([(-2.9, 0.0), (-2.8, 0.55), (-2.4, 1.0), (-2.1, 1.1), (2.1, 1.1), (2.4, 1.0), (2.8, 0.55), (2.9, 0.0)], 14), 'brass', shade(BRASS, 0.8), m @ place(0, 0, 0, ry=math.pi / 2))
    for q in (-1.9, 0, 1.9):
        put(lathe([(q - 0.15, 1.08), (q - 0.13, 1.22), (q + 0.13, 1.22), (q + 0.15, 1.08)], 14), 'iron', STEEL_L, m @ place(0, 0, 0, ry=math.pi / 2), closed=False)
    # In two cradles, each on a bracket off the wall.
    for q in (-1.9, 1.9):
        put(box(0.32, 0.3, 3.4), 'iron', STEEL, m @ place(q, -1.25, -0.7))
        bar(V(q, -1.3, 0.9), V(q, -2.0, -1.6), 0.13, m=m)

# ---------------------------------------------------------------- a deck
part('deck')
# To be stood on, about a hull. Its top is y 0. Railed all round but where a pier meets the middle of a side.
DW, DD, DC = 32.0, 25.0, 7.5
rim = foot(DW, DD, DC)
plates(rim, 0.0)
under = foot(DW - 0.3, DD - 0.3, DC, -0.22)
put((under, [tuple(range(8))]), 'coat', shade(STEEL_D, 0.6), closed=False)
belt([p - UP * 0.18 for p in rim], 0.42, 0.14, STEEL)
belt([p - UP * 0.03 for p in rim], 0.10, 0.22, OXBLOOD)
for a, b in zip(rim, rim[1:] + rim[:1]):
    n = max(2, round((b - a).length / 1.9))
    inn = lambda p: V(p.x, 0, p.z) - V(p.x, 0, p.z).normalized() * 0.35
    for i in range(n):
        p, q = inn(a.lerp(b, i / n)), inn(a.lerp(b, (i + 1) / n))
        bar(p - UP * 0.4, p - UP * 1.45, 0.07)
        bar(*((p - UP * 1.45, q - UP * 0.4) if i % 2 else (p - UP * 0.4, q - UP * 1.45)), 0.06)
    bar(inn(a) - UP * 1.45, inn(b) - UP * 1.45, 0.13)
    path = [a.lerp(b, i / n) * 0.985 for i in range(n + 1)]
    gate = (b - a).length > 9 and abs(((a + b) / 2).dot(V(1, 0, 1))) > 1
    if gate:
        k = n // 2 if n % 2 == 0 else (n - 1) // 2
        rail(path[:k], path[:k])
        rail(path[k + 1 + n % 2:], path[k + 1 + n % 2:])
    else:
        rail(path, path[:-1])
for x in range(-7, 8):
    half = DD / 2 - max(0, abs(x * 2.1) - (DW / 2 - DC)) - 0.4
    put(box(0.18, 0.55, 2 * half), 'iron', STEEL, place(x * 2.1, -0.5, 0))
lamps_of('deck')

part('ribs')
# The curved brackets a deck stands out from the hull on.
spots = []
for (m, long) in sides(foot(HW, HD, HC)):
    n = 4 if long > 12 else 3 if long > 7.4 else 2
    for i in range(n):
        spots.append(m @ place(lerp(-long / 2, long / 2, (i + 0.5) / n), 0, 0.0))
for i, m in enumerate(spots):
    bracket(m, 3.1 if abs(m.translation.x) > abs(m.translation.z) * 1.1 else 2.8, 4.6)

part('hoses')
for a, b, drop in (((-14, -1.4, 6), (-10, -1.4, 11), 2.6), ((9, -1.4, 11.6), (14.5, -1.4, 6.5), 3.2), ((-6, -1.4, 12), (-1, -1.4, 12), 1.6), ((3, -1.4, 12), (8, -1.4, 12), 2.2),
                   ((15, -1.4, -6), (11, -1.4, -10.5), 2.8), ((-15, -1.4, -5), (-12.5, -1.4, -8.5), 3.6), ((-15.3, -1.4, 4), (-15.3, -1.4, -2), 2.0)):
    swag(a, b, drop, 0.09)
# A ladder nobody has drawn up.
for s in (-0.25, 0.25):
    bar(V(-15.6 + s, 0, 3.0), V(-15.6 + s, -7.0, 3.0), 0.045, colour=DARK, seg=3)
for k in range(13):
    bar(V(-15.85, -0.5 - k * 0.5, 3.0), V(-15.35, -0.5 - k * 0.5, 3.0), 0.03, colour=DARK, seg=3)

# ---------------------------------------------------------------- going down
part('taper')
# Hung under the hull, smaller and smaller, to a spike. Its top is y 0.
STEPS = ((19.5, 14.5, 4.2, 0.0, 17.5, 12.6, 3.4), (13.6, 10.0, 3.0, 3.4, 11.6, 8.4, 2.8), (8.4, 6.2, 1.9, 6.2, 6.6, 5.0, 2.4))
for q, (w0, d0, c0, y0, w1, d1, h) in enumerate(STEPS):
    hi, lo = foot(w0, d0, c0, -y0), foot(w1, d1, c0 * 0.9, -y0 - h)
    walls(lo, hi, shade(STEEL, 0.92 - q * 0.08), tall=3)
    put((lo, [tuple(range(8))]), 'coat', shade(STEEL_D, 0.6), closed=False)
    belt([p + UP * 0.2 for p in lo], 0.5, 0.28, STEEL_D)
    belt([p - UP * 0.25 for p in hi], 0.4, 0.22, STEEL_L)
    for p, r in zip(hi, lo):
        bar(p, r, 0.2, 'iron', STEEL)
    for m, long in sides(lo, hi, 0.5):
        n = max(1, round(long / 2.6))
        for i in range(n):
            x = lerp(-long / 2, long / 2, (i + 0.5) / n)
            if dice.random() < 0.68:
                arched(m @ place(x, -0.8, 0.02), 0.95, 1.6, dice.random() < 0.8)
            if n > 1:
                put(box(0.24, h - 0.4, 0.26), 'iron', STEEL, m @ place(x + long / n / 2, 0, 0.05))
    if q < 2:
        # A catwalk where one steps in to the next.
        ring = foot(w1 + 1.4, d1 + 1.4, c0, -y0 - h - 0.05)
        inner = foot(w1 - 3.2, d1 - 3.0, c0 * 0.7, -y0 - h - 0.05)
        put(grid([inner, ring, [p - UP * 0.16 for p in ring], [p - UP * 0.16 for p in inner]], close=True), 'coat', STEEL_D, closed=False)
        for a, b in zip(ring, ring[1:] + ring[:1]):
            n = max(1, round((b - a).length / 2.0))
            path = [a.lerp(b, i / n) for i in range(n + 1)]
            rail(path, path[:-1])
# The tip: a boiler end, a collar, and a lightning spike.
Y = -8.6
put(lathe([(Y + 0.1, 2.5), (Y - 0.4, 2.45), (Y - 1.6, 1.9), (Y - 2.3, 1.2), (Y - 2.4, 1.45), (Y - 2.8, 1.45), (Y - 2.9, 0.8), (Y - 4.0, 0.62), (Y - 4.1, 0.9), (Y - 4.4, 0.86), (Y - 5.0, 0.28), (Y - 7.6, 0.05), (Y - 7.62, 0.0)][::-1], 14), 'iron', lambda p: mix(STEEL, RUST, 0.6 * ramp(noise.noise(p * 0.9), -0.2, 0.4)), UPRIGHT, closed=False)
for y, r in ((Y - 0.4, 2.45), (Y - 1.6, 1.92)):
    put(lathe([(y - 0.14, r - 0.05), (y - 0.1, r + 0.14), (y + 0.1, r + 0.14), (y + 0.14, r - 0.05)], 14), 'brass', BRASS, UPRIGHT, closed=False)
for a, b, drop in (((-6.5, -3.6, 4.6), (-3.0, -6.5, 3.6), 2.2), ((7.0, -3.6, 3.5), (2.6, -9.0, 1.6), 2.6), ((5.5, -3.6, -5), (0.5, -6.6, -4), 1.8)):
    swag(a, b, drop, 0.09)

part('turret')
# A round house hung under the edge of a deck, coming to a point.
put(lathe([(0.3, 1.5), (0.1, 1.95), (-0.3, 1.95), (-0.4, 1.6), (-3.6, 1.6), (-3.7, 1.9), (-4.1, 1.9), (-4.2, 1.55), (-5.0, 1.1), (-5.5, 0.5), (-5.6, 0.62), (-5.85, 0.6), (-6.2, 0.2), (-7.4, 0.04), (-7.42, 0)][::-1], 14), 'coat', lambda p: STEEL_D if -0.4 < p.y < 0.2 or -4.15 < p.y < -3.65 else STEEL, UPRIGHT, closed=False)
for k in range(7):
    m = at(1.6, k / 7 * 360 + 90, -2.9)
    arched(m @ place(0, 0, -0.03), 0.7, 1.5, k != 3)
    put(box(0.16, 3.2, 0.2), 'iron', STEEL_L, at(1.62, (k + 0.5) / 7 * 360 + 90, -2.0))
put(lathe([(-1.05, 1.58), (-1.0, 1.75), (-0.8, 1.75), (-0.75, 1.58)], 14), 'brass', BRASS, UPRIGHT, closed=False)

part('hopper')
# A miner's hopper: a square funnel, banded, with a spout and a gate.
for (w0, y0), (w1, y1) in (((6.4, 0), (6.4, -2.2)), ((6.4, -2.2), (1.9, -6.2)), ((1.9, -6.2), (1.7, -7.6))):
    walls(foot(w1, w1, w1 * 0.16, y1), foot(w0, w0, w0 * 0.16, y0), lambda p: mix(STEEL, RUST, 0.7 * ramp(noise.noise(p * 0.7), -0.3, 0.3)), cut=2)
for w, y in ((6.4, -0.2), (6.4, -2.2), (4.2, -4.2), (1.95, -6.2)):
    belt(foot(w, w, w * 0.16, y), 0.34, 0.18, OXBLOOD if y > -1 else STEEL_L)
for sx, sz in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
    bar(V(sx * 2.9, -2.2, sz * 2.9), V(sx * 0.8, -6.2, sz * 0.8), 0.13)
put(box(2.6, 0.2, 2.6), 'iron', STEEL_L, place(0, -7.5, 0))

# ================================================================ PIERS
def pier(name, long, wide=3.5):
    """Out along +z from the edge of a deck. Its walk is y 0."""
    part(name)
    half, n = wide / 2, round(long / 0.62)
    for i in range(n):
        z0, z1 = long * i / n + 0.02, long * (i + 1) / n - 0.02
        lift, over = dice.uniform(-0.02, 0.02), dice.uniform(0, 0.12)
        put(box(wide + over, 0.12, z1 - z0), 'coat', mix(WOOD, WOOD_D, 0.25 + dice.random() * 0.75), place(0, -0.07 + lift, (z0 + z1) / 2))
    truss(V(0, -0.25, 0), V(0, -0.25, long), 1.25, round(long / 1.7), V(1, 0, 0), wide - 0.3, STEEL, 0.13, 0.065)
    for s in (-1, 1):
        put(box(0.12, 0.34, long), 'coat', OXBLOOD, place(s * (half + 0.06), -0.17, long / 2))
        k = round(long / 1.8)
        path = [V(s * half, 0, lerp(0.2, long - 0.1, i / k)) for i in range(k + 1)]
        rail(path, path)
        # The arch it stands on, back to the hull.
        reach = min(long * 0.62, 8.0)
        n2 = 7
        foot_y, rise = (-3.0, 1.7) if name == 'jetty' else (-4.9, 3.6)
        low = [V(s * (half - 0.25), foot_y + rise * math.sin(i / n2 * math.pi / 2), reach * (1 - math.cos(i / n2 * math.pi / 2)) - 3.8 * (1 - i / n2)) for i in range(n2 + 1)]
        put(tube(low, 0.15, 4, caps=False), 'iron', STEEL)
        for i in range(1, n2):
            bar(low[i], V(low[i].x, -1.5, low[i].z), 0.07)
            bar(low[i], V(low[i].x, -1.5, low[i + 1].z), 0.055)
        swag((s * half, -1.5, long * 0.62), (s * half, -1.5, long * 0.95), 1.5, 0.07)
    # Its end: a capped box, with fenders of old rope.
    put(box(wide + 0.3, 1.0, 0.3), 'coat', STEEL_D, place(0, -0.62, long + 0.05))
    for x in (-half + 0.5, half - 0.5):
        put(lathe([(-1.0, 0.0), (-0.95, 0.22), (-0.6, 0.34), (0.6, 0.34), (0.95, 0.22), (1.0, 0.0)], 6), 'canvas', lambda p: mix(ROPE, DARK, 0.45 + 0.3 * noise.noise(p * 3)), place(x, -0.8, long + 0.5) @ UPRIGHT)
    lamps_of(name)


pier('pier', D['pierLong'])
pier('jetty', D['jettyLong'], 3.0)

part('berth')
# The head of the pier she comes in to. y 0 is the walk, and z 0 the line of the winches.
BWD, B0, B1 = 17.4, -2.6, 0.55
for i in range(28):
    x0, x1 = lerp(-BWD / 2, BWD / 2, i / 28) + 0.02, lerp(-BWD / 2, BWD / 2, (i + 1) / 28) - 0.02
    put(box(x1 - x0, 0.12, B1 - B0 + dice.uniform(0, 0.1)), 'coat', mix(WOOD, WOOD_D, 0.25 + dice.random() * 0.75), place((x0 + x1) / 2, -0.07 + dice.uniform(-0.015, 0.015), (B0 + B1) / 2))
truss(V(-BWD / 2, -0.25, -1.0), V(BWD / 2, -0.25, -1.0), 1.25, 10, V(0, 0, 1), 2.7, STEEL, 0.13, 0.065)
for i in range(18):
    x = lerp(-BWD / 2, BWD / 2, (i + 0.5) / 18)
    put(box(BWD / 18, 0.44, 0.14), 'coat', CREAM if i % 2 else OXBLOOD, place(x, -0.17, B1 + 0.06))
for s in (-1, 1):
    put(box(0.14, 0.44, B1 - B0), 'coat', OXBLOOD, place(s * BWD / 2, -0.17, (B0 + B1) / 2))
    rail([V(s * 2.0, 0, B0), V(s * BWD / 2, 0, B0), V(s * BWD / 2, 0, B1 - 0.4)], [V(s * x, 0, B0) for x in (2.0, 3.8, 5.6, 7.4, BWD / 2)] + [V(s * BWD / 2, 0, B1 - 0.4), V(s * BWD / 2, 0, (B0 + B1) / 2)])
    bar(V(s * 7.6, -1.4, -1.6), V(s * 1.4, -1.5, -8.5), 0.16)
    bar(V(s * 7.6, -0.4, -1.6), V(s * 1.6, -0.4, -8.5), 0.13)
    for k in range(1, 5):
        a, b = V(s * 7.6, -0.4, -1.6).lerp(V(s * 1.6, -0.4, -8.5), k / 5), V(s * 7.6, -1.4, -1.6).lerp(V(s * 1.4, -1.5, -8.5), (k - 0.5) / 5)
        bar(a, b, 0.06)
    # A winch each side, and the line on it.
    m = place(s * D['mooringFrom']['x'], 0, -0.3)
    for x in (-0.75, 0.75):
        put(solid([[V(x + dx, y, z) for y, z in ((0, -0.62), (0, 0.62), (1.05, 0.2), (1.05, -0.2))] for dx in (-0.09, 0.09)]), 'iron', STEEL_L, m)
    put(lathe([(-0.68, 0.0), (-0.68, 0.62), (-0.58, 0.62), (-0.56, 0.42), (0.56, 0.42), (0.58, 0.62), (0.68, 0.62), (0.68, 0.0)], 12), 'iron', lambda p: ROPE if abs(p.z) < 0.55 else STEEL, m @ place(0, 0.75, 0, ry=math.pi / 2), local=True)
    put(lathe([(-0.06, 0.42), (-0.06, 0.52), (0.06, 0.52), (0.06, 0.42)], 12, loop=True), 'brass', BRASS, m @ place(1.05, 0.75, 0, ry=math.pi / 2))
    for x in (3.0, 4.4):
        # Brass bollards, in pairs, on an iron shoe.
        put(box(1.2, 0.12, 0.6), 'iron', DARK, place(s * x, 0.05, 0))
        for d in (-0.32, 0.32):
            put(lathe([(0.1, 0.17), (0.5, 0.15), (0.55, 0.25), (0.68, 0.22), (0.72, 0.0)], 8), 'brass', BRASS, place(s * x + d, 0, 0) @ UPRIGHT, closed=False)
    for k in range(3):
        put(tube([V(s * 5.6 + math.cos(t) * 0.5, 0.09 + k * 0.15, -1.4 + math.sin(t) * 0.5) for t in (i / 10 * TAU for i in range(10))], 0.1, 4, close=True), 'canvas', ROPE)
for x in (-8.0, -6.0, -3.6, -1.2, 1.2, 3.6, 6.0, 8.0):
    put(lathe([(-1.0, 0.0), (-0.95, 0.22), (-0.6, 0.34), (0.6, 0.34), (0.95, 0.22), (1.0, 0.0)], 6), 'canvas', lambda p: mix(ROPE, DARK, 0.45 + 0.3 * noise.noise(p * 3)), place(x, -0.85, B1 + 0.42) @ UPRIGHT)
lamps_of('berth')
for m, coat, reach in ((place(-5.2, 0, -0.9, ry=0.5), rgb(0x3c5560), 1.6), (place(1.5, 0, -0.9, ry=-0.4), rgb(0xa8743a), 0.3), (place(5.4, 0, -0.3, ry=0.3), rgb(0x6e2c22), 0.9)):
    docker(m, coat, reach)

part('berthLights')
for q in D['signals']:
    c = rgb(q['col'])
    p = V(q['x'], q['y'], q['z']) - V(*D['berthAt'])
    lamp(Matrix.Translation(p), 0.34, mix(c, (1, 1, 1), 0.2), c)
    bar(V(p.x, 0, p.z), V(p.x, p.y - 0.4, p.z), 0.08, colour=DARK)

# ================================================================ TOWERS AND GIRDERS
part('tower')
# A lattice tower, square, with a riveted block at its head that takes a load. 13 high.
TH, TW = 13.0, 1.15
for sx, sz in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
    bar(V(sx * TW, 0, sz * TW), V(sx * TW, TH, sz * TW), 0.2)
n = 8
for i in range(n):
    y0, y1 = TH * i / n, TH * (i + 1) / n
    for (ax, az), (bx, bz) in (((1, 1), (1, -1)), ((1, -1), (-1, -1)), ((-1, -1), (-1, 1)), ((-1, 1), (1, 1))):
        a, b = V(ax * TW, 0, az * TW), V(bx * TW, 0, bz * TW)
        bar(a + UP * y0, b + UP * y1, 0.08)
        bar(b + UP * y0, a + UP * y1, 0.08)
        bar(a + UP * y1, b + UP * y1, 0.09)
put(box(3.0, 0.5, 3.0), 'coat', STEEL_D, place(0, 0.25, 0))
put(box(3.0, 2.2, 3.0, 0.12), 'coat', STEEL, place(0, TH + 0.9, 0))
for y in (TH + 0.0, TH + 1.85):
    put(box(3.4, 0.32, 3.4), 'coat', STEEL_D, place(0, y, 0))
for k in range(4):
    m = Matrix.Rotation(k * math.pi / 2, 4, 'Y')
    put(box(1.5, 1.1, 0.1), 'coat', OXBLOOD, m @ place(0, TH + 0.92, 1.55))
lamps_of('tower')

part('beam')
# A box girder along x, 12 long, about its own middle.
for z in (-0.65, 0.65):
    truss(V(-6, 0.7, z), V(6, 0.7, z), 1.4, 7, heavy=0.15, light=0.08)
for i in range(8):
    x = lerp(-6, 6, i / 7)
    for y in (-0.7, 0.7):
        bar(V(x, y, -0.65), V(x, y, 0.65), 0.07)
swag((-4.5, -0.7, 0.7), (1.0, -0.7, 0.7), 1.0, 0.06)
swag((0.0, -0.7, -0.7), (5.0, -0.7, -0.7), 1.3, 0.06)

part('tripod')
# Four splayed legs from a deck up to a balloon's hoop. 8 high, its head as wide as the hoop.
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    lo, hi = V(math.cos(a) * 4.4, 0, math.sin(a) * 4.4), V(math.cos(a) * HOOP_R * 0.95, 8, math.sin(a) * HOOP_R * 0.95)
    b = a + math.pi / 2
    lo2, hi2 = V(math.cos(b) * 4.4, 0, math.sin(b) * 4.4), V(math.cos(b) * HOOP_R * 0.95, 8, math.sin(b) * HOOP_R * 0.95)
    bar(lo, hi, 0.2)
    side = (lo2 - lo).normalized() * 0.32
    for t in (0.5,):
        bar(lo.lerp(hi, t), lo2.lerp(hi2, t), 0.09)
    bar(lo.lerp(hi, 0.5), lo2.lerp(hi2, 1.0), 0.065)
    bar(lo2.lerp(hi2, 0.5), lo.lerp(hi, 1.0), 0.065)
    put(box(1.1, 0.35, 1.1), 'iron', STEEL_L, Matrix.Translation(lo + UP * 0.17))
put(tube([V(math.cos(k / 16 * TAU) * HOOP_R, 8, math.sin(k / 16 * TAU) * HOOP_R) for k in range(16)], 0.22, 5, close=True), 'iron', STEEL)

# ================================================================ WHAT STANDS ON A DECK
part('block')
# One floor of a town: arched windows, ribs, a cornice, and a flat roof to stand the next on. 4.4 high.
BWK, BDK, BCK, BHK = 19.0, 13.0, 3.6, 4.4
lo, hi = foot(BWK, BDK, BCK), foot(BWK - 0.3, BDK - 0.3, BCK, BHK)
walls(lo, hi, STEEL, tall=3)
belt([p + UP * 0.35 for p in lo], 0.7, 0.18, STEEL_D)
belt([p - UP * 0.25 for p in hi], 0.4, 0.45, STEEL_L)
belt([p - UP * 0.62 for p in hi], 0.25, 0.22, OXBLOOD)
plates(hi, BHK, 1.7, shade(STEEL_D, 0.9))
for m, long in sides(lo, hi):
    n = max(2, round(long / 2.1))
    for i in range(n + 1):
        put(box(0.3, BHK - 0.6, 0.3), 'iron', STEEL, m @ place(lerp(-long / 2, long / 2, i / n), BHK / 2 - 0.2, 0.06))
    for i in range(n):
        x = lerp(-long / 2, long / 2, (i + 0.5) / n)
        if i == n // 2 and long > 8:
            door(m @ place(x, 0.02, 0.0), 1.0, 1.7, OXBLOOD)
        else:
            arched(m @ place(x, 0.95, 0.0), 1.05, 2.05, dice.random() < 0.84)
path = [p + UP * 0.02 for p in hi]
rail(path, [a.lerp(b, i / k) for a, b in zip(path, path[1:] + path[:1]) for k in [max(1, round((b - a).length / 2))] for i in range(k)], close=True)
for x, z, r, h in ((-6.8, 3.2, 0.28, 1.5), (7.2, -2.4, 0.28, 1.2), (-5.2, -4.4, 0.4, 0.9)):
    put(lathe([(0, r), (h, r), (h + 0.05, r * 1.7), (h + 0.3, r * 1.5), (h + 0.55, 0)], 8), 'brass', shade(BRASS, 0.8), place(x, BHK, z) @ UPRIGHT, closed=False)

part('dome')
# A brass dome on a drum of windows. 4.2 across to the wall.
put(lathe([(0, 4.5), (0.35, 4.5), (0.4, 4.2), (2.0, 4.2), (2.05, 4.55), (2.45, 4.6), (2.5, 4.2)], 20), 'coat', lambda p: STEEL_D if p.y < 0.4 else STEEL, UPRIGHT, closed=False)
for k in range(12):
    arched(at(4.2, k * 30 + 90, 0.5), 0.8, 1.35, k not in (4, 9))
prof = [(2.45 + 3.3 * math.sin(t), 4.25 * math.cos(t)) for t in (math.pi / 2 * i / 7 for i in range(7))] + [(5.72, 0.9), (5.85, 1.05), (6.1, 1.05), (6.2, 0.75), (7.0, 0.75), (7.1, 1.0), (7.25, 0.9), (7.8, 0.12), (8.7, 0.03), (8.72, 0)]
put(lathe(prof, 20), 'brass', lambda p: shade(BRASS, 0.75 + 0.25 * ramp(noise.noise(p * 0.8), -0.3, 0.3)), UPRIGHT, closed=False)
for k in range(10):
    a = k * 36 + 18
    put(tube([polar(4.3 * math.cos(t), a, 2.45 + 3.36 * math.sin(t)) for t in (math.pi / 2 * i / 7 for i in range(7))], 0.12, 4, caps=False), 'brass', shade(BRASS, 0.6))
for k in range(4):
    put(quad((-0.3, 0, 0), (0.3, 0, 0), (0.3, 0.55, 0), (-0.3, 0.55, 0)), 'glow', LAMP_HOT, at(0.78, k * 90 + 45, 6.32), closed=False)

part('shed')
# A long shed with a round roof, glazed at the end. 5 wide, 8 long, along z.
W2, L2, EH = 2.6, 4.2, 2.0
arc = [V(math.cos(t) * W2, EH + math.sin(t) * W2 * 0.85, 0) for t in (math.pi * i / 10 for i in range(11))]
for s in (-1, 1):
    pts = [V(W2, 0, 0), V(W2, 0, L2 * 2)]
    put(grid([[V(s * W2, y, z) for z in ((-L2, 0, L2) if s < 0 else (L2, 0, -L2))] for y in (0, 1, EH)]), 'coat', STEEL, closed=False)
    face = [V(p.x * s, p.y, s * L2) for p in [V(-W2, 0, 0), V(W2, 0, 0)] + arc]
    put((face, [tuple(range(len(face)))]), 'coat', STEEL, closed=False)
    m = place(0, 0, s * L2, ry=0 if s > 0 else math.pi)
    arched(m @ place(0, 0.1, 0), 2.6, 3.6, True, OXBLOOD)
    for x in (-1.9, 1.9):
        arched(m @ place(x, 0.6, 0), 0.7, 1.6, True)
    for z in (-2.8, -0.9, 0.9, 2.8):
        arched(Matrix.Rotation(s * math.pi / 2, 4, 'Y') @ place(z, 0.3, W2), 0.9, 1.5, dice.random() < 0.8)
over = [V(p.x * 1.05, EH + (p.y - EH) * 1.05, 0) for p in arc]
for i in range(8):
    z0, z1 = lerp(-L2 - 0.4, L2 + 0.4, i / 8), lerp(-L2 - 0.4, L2 + 0.4, (i + 1) / 8)
    tint = shade(COPPER if dice.random() < 0.4 else STEEL_L, dice.uniform(0.7, 1.05))
    put(grid([[p + V(0, 0, z0) for p in over], [p + V(0, 0, z1) for p in over]]), 'coat', tint, closed=False)
    put(tube([V(p.x * 1.02, EH + (p.y - EH) * 1.02, z0) for p in over], 0.09, 4, caps=False), 'iron', STEEL)
put(lathe([(0, 0.45), (0.7, 0.45), (0.75, 0.75), (1.0, 0.7), (1.3, 0)], 8), 'brass', shade(BRASS, 0.8), place(0, EH + W2 * 0.88, 0) @ UPRIGHT, closed=False)

part('gable')
# A tall narrow house of boards and iron, with a steep roof and a lamp in every window. 5 by 4.4.
GW, GD, GE, GT = 2.5, 2.2, 4.4, 6.6
for s in (-1, 1):
    put(grid([[V(s * GW, y, z) for z in ((-GD, 0, GD) if s < 0 else (GD, 0, -GD))] for y in (0, 1.5, 3, GE)]), 'coat', lambda p: mix(OXBLOOD, WOOD_D, 0.5), closed=False)
    face = [V(-GW * s, 0, s * GD), V(GW * s, 0, s * GD), V(GW * s, GE, s * GD), V(0, GT, s * GD), V(-GW * s, GE, s * GD)]
    put((face, [(0, 1, 2, 3, 4)]), 'coat', mix(OXBLOOD, WOOD_D, 0.4), closed=False)
    m = place(0, 0, s * GD, ry=0 if s > 0 else math.pi)
    door(m @ place(-1.2, 0, 0), 0.9, 1.5)
    window(m @ place(0.9, 1.3, 0), 1.1, 1.1, True, frame=CREAM)
    for x in (-1.1, 1.1):
        window(m @ place(x, 3.3, 0), 1.0, 1.2, dice.random() < 0.9, frame=CREAM)
    window(m @ place(0, 5.1, 0), 0.8, 0.8, True, sill=False, frame=CREAM)
    for z in (-0.9, 0.9):
        window(Matrix.Rotation(s * math.pi / 2, 4, 'Y') @ place(z, 3.2, GW), 0.9, 1.1, True, frame=CREAM)
    for x in (-GW, -0.05, GW):
        put(box(0.2, GE if x else 0.2, 0.2), 'coat', WOOD_D, m @ place(x, GE / 2 if x else GE, 0.03))
    n = 7
    for i in range(n):
        z0, z1 = lerp(-GD - 0.5, GD + 0.5, i / n), lerp(-GD - 0.5, GD + 0.5, (i + 1) / n)
        a, b = V(0, GT + 0.12, 0), V(s * (GW + 0.55), GE - 0.35, 0)
        pts = [a + V(0, 0, z0), b + V(0, 0, z0), b + V(0, 0, z1), a + V(0, 0, z1)]
        for flip in (False, True):
            q = pts if (s < 0) != flip else pts[::-1]
            put(quad(*[p - UP * (0.08 if flip else 0) for p in q]), 'coat', shade(COPPER if dice.random() < 0.55 else STEEL_L, dice.uniform(0.6, 1.0)), closed=False)
bar(V(0, GT + 0.16, -GD - 0.55), V(0, GT + 0.16, GD + 0.55), 0.13, colour=STEEL_D)
put(box(0.8, 2.6, 0.8), 'coat', STEEL_D, place(1.3, 6.3, -0.8))
put(box(1.05, 0.25, 1.05), 'coat', STEEL_L, place(1.3, 7.6, -0.8))

part('stacks')
# Three chimneys of three heights, banded and stayed, on a firebox.
put(box(5.4, 2.2, 2.6, 0.1), 'coat', STEEL_D, place(0, 1.1, 0))
for x in (-1.6, 0, 1.6):
    put(lathe([(0, 0.62), (0.12, 0.6), (0.14, 0.45), (0.05, 0.4), (0.05, 0.0)], 10), 'glow', lambda p: AMBER, place(x, 1.0, 1.3), closed=False)
    put(lathe([(0.0, 0.74), (0.18, 0.72), (0.2, 0.58), (0.0, 0.52)], 10), 'iron', STEEL_L, place(x, 1.0, 1.3), closed=False)
for x, h in D['stackTops']:
    r = 0.66
    put(lathe([(2.0, r + 0.25), (2.5, r), (h - 0.5, r * 0.86), (h - 0.45, r * 1.14), (h, r * 1.18), (h, r * 0.9), (h - 1.0, r * 0.8), (h - 1.0, 0)], 12), 'iron', lambda p, h=h: SOOT if p.y > h - 0.9 else mix(rgb(0x6d4a36), RUST, 0.8 * ramp(noise.noise(p * 0.8), -0.3, 0.3)), place(x, 0, 0) @ UPRIGHT, closed=False)
    for y in (3.4, h * 0.62, h - 1.4):
        put(lathe([(y - 0.13, r * 0.9), (y - 0.1, r + 0.1), (y + 0.1, r + 0.1), (y + 0.13, r * 0.9)], 12), 'brass', shade(BRASS, 0.75), place(x, 0, 0) @ UPRIGHT, closed=False)
    for s in (-1, 1):
        wire(V(x, h * 0.62, 0), V(x + s * 0.5, 1.8, s * 1.3), 0.045, colour=DARK)

part('vats')
# Boilers stood on end, with round tops and a gallery between them.
for x, z, r, h, c in ((-2.4, 0.6, 1.9, 5.4, 'b'), (1.9, 1.0, 1.55, 4.2, 'c'), (0.4, -2.3, 1.7, 6.4, 'c'), (3.6, -1.7, 1.2, 4.8, 'b')):
    m = place(x, 0, z) @ UPRIGHT
    prof = [(0, r * 1.08), (0.4, r * 1.08), (0.45, r)] + [(lerp(0.45, h - r * 0.7, i / 4), r) for i in range(1, 5)] + [(h - r * 0.36, r * 0.86), (h - r * 0.1, r * 0.5), (h, r * 0.22), (h + 0.5, r * 0.2), (h + 0.55, 0)]
    put(lathe(prof, 16), 'brass' if c == 'b' else 'coat', (lambda p: shade(BRASS, 0.7 + 0.3 * ramp(noise.noise(p * 0.7), -0.3, 0.3))) if c == 'b' else COPPER, m, closed=False)
    for y in (0.9, h * 0.45, h - r * 0.75):
        put(lathe([(y - 0.13, r - 0.02), (y - 0.1, r + 0.12), (y + 0.1, r + 0.12), (y + 0.13, r - 0.02)], 16), 'iron', STEEL_L, m, closed=False)
    if z > 0:
        put(lathe([(0.0, 0.42), (0.14, 0.4), (0.16, 0.3)], 10), 'brass', BRASS, place(x, h * 0.3, z + r), closed=False)
        put(lathe([(0.1, 0.3), (0.11, 0.0)], 10), 'glow', rgb(0xffc070), place(x, h * 0.3, z + r), closed=False)
for a, b, c, d in ((V(-2.4, 5.6, 0.6), V(-2.2, 6.7, 0.2), V(-0.4, 7.2, -1.6), V(0.4, 6.6, -2.3)), (V(1.9, 4.4, 1.0), V(1.9, 5.4, 0.8), V(1.2, 6.9, -1.4), V(0.5, 6.7, -2.2)), (V(3.6, 5.0, -1.7), V(3.6, 6.0, -1.8), V(2.0, 7.1, -2.2), V(0.6, 6.7, -2.3))):
    put(tube(curve([a, b, c, d], 9), 0.22, 7, caps=False), 'brass', BRASS)

part('tank')
# One long tank on its side, in cradles, with a gauge on the end she can see. 7 long, along z.
prof = [(-3.7, 0.0), (-3.6, 0.6), (-3.3, 1.15), (-2.9, 1.4)] + [(lerp(-2.9, 2.9, i / 4), 1.4) for i in range(1, 5)] + [(3.3, 1.15), (3.6, 0.6), (3.7, 0.0)]
put(lathe(prof, 14), 'coat', CREAM, place(0, 1.85, 0))
for z in (-2.8, 0.0, 2.8):
    put(lathe([(z - 0.16, 1.38), (z - 0.14, 1.48), (z + 0.14, 1.48), (z + 0.16, 1.38)], 14), 'coat', OXBLOOD, place(0, 1.85, 0), closed=False)
for z in (-2.2, 2.2):
    put(box(2.4, 1.0, 0.4), 'iron', STEEL, place(0, 0.5, z))
put(lathe([(3.66, 0.42), (3.8, 0.4), (3.8, 0.3)], 12), 'brass', BRASS, place(0, 1.9, 0), closed=False)
put(lathe([(3.76, 0.3), (3.77, 0.0)], 12), 'glow', rgb(0xe8c890), place(0, 1.9, 0), closed=False)
put(tube(curve([V(0, 3.2, 1.0), V(0, 4.0, 1.0), V(-1.0, 4.2, 0.4), V(-1.9, 3.0, 0), V(-1.9, 0, 0)], 10), 0.16, 6, caps=False), 'brass', BRASS)

part('cabin')
# The control cabin, eight sided and all glass, where they watch the sky. Its floor is y 0.
CAB = 3.1


def eight(r, y):
    return [polar(r, 22.5 + 45 * i, y) for i in range(8)]


walls(eight(CAB, 0), eight(CAB, 0.95), OXBLOOD, cut=1.4, tall=1)
belt(eight(CAB, 0.95), 0.16, 0.2, BRASS, 'brass')
for p, q in zip(eight(CAB, 0.95), eight(CAB, 2.35)):
    bar(p, q, 0.13, 'brass', BRASS)
for m, long in sides(eight(CAB + 0.02, 1.72)):
    window(m, 2.05, 1.3, True, cols=3, rows=1, sill=False, frame=BRASS)
walls(eight(CAB, 2.35), eight(CAB, 2.6), OXBLOOD, tall=1)
put(grid([eight(r, y) for r, y in ((CAB - 0.2, 2.52), (CAB + 0.75, 2.48), (CAB + 0.8, 2.66), (CAB * 0.72, 3.45), (0.8, 3.85), (0.1, 3.95))], close=True, flip=True), 'coat', COPPER, closed=False)
for s in (-1, 1):
    m = place(s * 2.1, 3.35, 2.6)
    bar(V(0, -0.7, 0), V(0, 0, 0), 0.07, 'brass', BRASS, 4, m)
    if s < 0:
        put(lathe([(-0.5, 0.0), (-0.5, 0.09), (0.0, 0.12), (0.45, 0.3), (0.62, 0.5), (0.6, 0.46), (0.3, 0.16), (0.1, 0.0)], 10), 'brass', BRASS, m @ place(0, 0.1, 0, rx=0.1))
    else:
        put(lathe([(-0.42, 0.0), (-0.4, 0.28), (-0.1, 0.44), (0.3, 0.46), (0.33, 0.4)], 12), 'iron', STEEL_L, m @ place(0, 0.2, 0, rx=0.12), closed=False)
        put(lathe([(0.3, 0.41), (0.34, 0.0)], 12), 'glow', LAMP_HOT, m @ place(0, 0.2, 0, rx=0.12), closed=False)

part('mast')
# A lattice mast with the beacon at the head of it, D['mastLamp'] up.
BEACON = D['mastLamp']
legs = [(math.cos(k * TAU / 3 + 0.5), math.sin(k * TAU / 3 + 0.5)) for k in range(3)]
top = BEACON - 1.2


def leg(k, y):
    r = lerp(0.62, 0.28, y / top)
    return V(legs[k % 3][0] * r, y, legs[k % 3][1] * r)


steps = [lerp(0, top, i / 7) for i in range(8)]
for k in range(3):
    bar(leg(k, 0), leg(k, top), 0.1)
    for i, (a, b) in enumerate(zip(steps, steps[1:])):
        bar(leg(k + i % 2, a), leg(k + 1 - i % 2, b), 0.055, seg=3)
put(lathe([(top - 0.1, 0.3), (top, 1.0), (top + 0.12, 1.0), (top + 0.12, 0.0)], 10), 'iron', STEEL, UPRIGHT)
rail([V(math.cos(k / 8 * TAU) * 0.95, top + 0.12, math.sin(k / 8 * TAU) * 0.95) for k in range(8)], [V(math.cos(k / 4 * TAU) * 0.95, top + 0.12, math.sin(k / 4 * TAU) * 0.95) for k in range(4)], close=True, h=0.45)
put(ball(0.55, 10, 6, (1, 1.2, 1)), 'glow', rgb(0xc8ffe2), place(0, BEACON, 0))
put(lathe([(BEACON - 1.05, 0.5), (BEACON - 0.7, 0.62), (BEACON - 0.6, 0.5)], 10), 'brass', BRASS, UPRIGHT, closed=False)
put(lathe([(BEACON + 0.62, 0.86), (BEACON + 0.72, 0.86), (BEACON + 1.1, 0.4), (BEACON + 1.3, 0.12), (BEACON + 2.0, 0.03), (BEACON + 2.02, 0)], 10), 'coat', COPPER, UPRIGHT)
for k in range(6):
    a = k / 6 * TAU
    bar(V(math.cos(a) * 0.68, BEACON - 0.7, math.sin(a) * 0.68), V(math.cos(a) * 0.7, BEACON + 0.66, math.sin(a) * 0.7), 0.035, 'brass', BRASS, 3)

part('flag')
flag(place(0, 0, 0), 4.6, 1.6, ((0, 0.5, OXBLOOD), (0.5, 1, CLOTH2)))
part('crane')
hang = crane(Matrix(), 40, 10.5, 5.2)
crate(hang @ place(0, -2.6, 0, ry=0.5), 1.7, 1.3, 1.7, GOODS[1], ALL_ROUND + 'u')
for x in (-0.8, 0.8):
    for z in (-0.8, 0.8):
        q = Matrix.Rotation(0.5, 4, 'Y') @ V(x, 0, z)
        wire(hang @ V(0, -0.2, 0), hang @ (q + V(0, -1.3, 0)), 0.03, colour=ROPE)
part('hook')
hang = crane(Matrix(), 40, 10.5, 3.6)
# With nothing on it, so the hook itself is seen: a shank, the bend, and a point that turns out.
bar(V(0, -0.2, 0), V(0, -0.62, 0), 0.13, colour=STEEL_L, seg=6, m=hang)
bend = curve([V(0, -0.55, 0), V(0.06, -0.85, 0), V(0.5, -1.2, 0), V(0.42, -1.75, 0), V(-0.12, -1.95, 0), V(-0.6, -1.62, 0), V(-0.72, -1.15, 0)], 16)
put(tube(bend, [lerp(0.13, 0.21, min(1, i / 7)) * (1 if i < 10 else lerp(1, 0.25, (i - 9) / 6)) for i in range(16)], 7), 'iron', STEEL_L, hang)

part('board')
# ---------------------------------------------------------- the name board
# This and the berth's lights are where the game has them, and not at the middle.
BW, BH, BY, BZ = D['boardWidth'], D['boardHeight'], D['boardY'], D['boardZ']
put(box(BW + 0.5, BH + 0.5, 0.2), 'coat', WOOD_D, place(0, BY, BZ - 0.14))
m = place(0, BY, BZ)
edge = []
for k, z in ((0.0, -0.02), (0.02, 0.2), (0.34, 0.24), (0.4, -0.24)):
    edge.append([V(sx * (BW / 2 + k), sy * (BH / 2 + k), z) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
put(grid(edge, close=True, flip=True), 'brass', BRASS, m, closed=False)
for s in (-1, 1):
    # Stood on two lattice legs, and stayed back to the deck behind.
    for x in (4.6, 8.4):
        bar(V(s * x, 1.2, BZ - 0.4), V(s * x, BY + BH / 2, BZ - 0.4), 0.16)
        bar(V(s * x, BY + BH * 0.3, BZ - 0.4), V(s * x, 1.2, BZ - 3.6), 0.1)
    for k in range(3):
        y0, y1 = 1.2 + k * 0.9, 2.1 + k * 0.9
        a, b = (4.6, 8.4) if k % 2 else (8.4, 4.6)
        bar(V(s * a, y0, BZ - 0.4), V(s * b, y1, BZ - 0.4), 0.07)
for y in (BY - BH * 0.3, BY, BY + BH * 0.3):
    bar(V(-BW / 2, y, BZ - 0.34), V(BW / 2, y, BZ - 0.34), 0.1)
for i in range(5):
    x = lerp(-BW / 2 + 1.6, BW / 2 - 1.6, i / 4)
    neck = curve([V(x, BY + BH / 2 + 0.2, BZ - 0.1), V(x, BY + BH / 2 + 0.75, BZ + 0.35), V(x, BY + BH / 2 + 0.62, BZ + 1.0)], 5)
    put(tube(neck, 0.05, 4), 'brass', BRASS)
    g = aim(neck[-1], (0, -0.86, -0.5))
    put(lathe([(-0.16, 0.0), (-0.14, 0.1), (0.02, 0.14), (0.16, 0.46), (0.14, 0.44), (0.02, 0.1)], 9), 'coat', COPPER, g, closed=False)
    put(ball(0.13, 6, 4), 'glow', LAMP_HOT, g @ place(0, 0, 0.12))

part('goods')
# A stack of goods, one trade's colour to most of it, and barrels at the end. 6 by 3.
x = -3.0
kind = 0
while x < 2.0:
    long, y = dice.choice((1.4, 1.5, 2.2)), 0.0
    for z in (-0.75, 0.75):
        y = 0.0
        for k in range(dice.choice((1, 2, 2, 3))):
            h = dice.choice((1.1, 1.3))
            crate(place(x + long / 2, y, z, ry=dice.uniform(-0.06, 0.06)), long * (1 if k < 2 else 0.8), h, 1.35, GOODS[kind % 3 if dice.random() < 0.8 else dice.randrange(3)])
            y += h
    kind += 1
    x += long + 0.12
for x, z, c in ((2.5, 0.7, OXBLOOD), (3.3, 0.5, COPPER), (2.8, -0.4, OXBLOOD)):
    barrel(place(x, 0, z), shade(c, dice.uniform(0.8, 1.1)))

part('folk')
# Some of everybody, spread about the front of a deck.
for x, z, ry, coat, reach in ((-10.5, 9.0, 0.6, 0x3c5560, 1.2), (-9.6, 9.4, -0.9, 0xa8743a, 0.4), (11.0, 8.2, 2.0, 0x6e2c22, 0.2), (13.4, 3.0, 1.4, 0x3c5560, 0.0), (-13.8, 1.5, -1.5, 0xa8743a, 1.0),
                              (2.6, 11.4, 0.1, 0x6e2c22, 0.3), (12.6, -5.0, 2.4, 0xa8743a, 1.5), (-12.0, -6.4, 3.0, 0x3a3a3a, 0.6)):
    docker(place(x, 0, z, ry=ry), rgb(coat), reach)

# ================================================================ WHAT IS UNDER THEM
# No two stations go down the same way: that is what is seen of one from below,
# and against the cloud. Each of these hangs from its own top, which is y 0.


def spin(rows, seg, mat, colour, m=None, squash=1.0, **how):
    """Something round, given from the foot up as (y, how far out)."""
    put(lathe(sorted(rows, key=lambda q: q[0]) if how.pop('sort', False) else rows, seg, squash), mat, colour, (m or Matrix.Identity(4)) @ UPRIGHT, closed=False, **how)


def flange(m, r):
    spin([(-0.14, r * 0.95), (-0.13, r + 0.17), (0.13, r + 0.17), (0.14, r * 0.95)], 9, 'iron', STEEL_L, m)


part('ring')
# A round girder, wide enough to go out past the piers, with a walk on it and lamps under it.
RR, RN = D['ringRadius'], 40
spots = [polar(1, k / RN * 360) for k in range(RN)]
for r in (RR - 1.25, RR + 1.25):
    for y, thick in ((-0.12, 0.17), (-1.6, 0.17)):
        put(tube([p * r + UP * y for p in spots], thick, 5, close=True), 'iron', STEEL)
    for k in range(RN):
        a, b = spots[k] * r, spots[(k + 1) % RN] * r
        bar(a - UP * 0.12, a - UP * 1.6, 0.08)
        bar(*((a - UP * 0.12, b - UP * 1.6) if k % 2 else (a - UP * 1.6, b - UP * 0.12)), 0.07)
for k in range(RN):
    a = spots[k]
    bar(a * (RR - 1.25) - UP * 1.6, a * (RR + 1.25) - UP * 1.6, 0.08)
    p, q = spots[k], spots[(k + 1) % RN]
    put(quad(p * (RR + 1.3) - UP * 0.1, q * (RR + 1.3) - UP * 0.1, q * (RR - 1.3) - UP * 0.1, p * (RR - 1.3) - UP * 0.1), 'coat', WOOD_D, closed=False)
    for i in range(6):
        a, b, lift = p.lerp(q, i / 6 + 0.008), p.lerp(q, (i + 1) / 6 - 0.008), dice.uniform(-0.015, 0.02)
        put(quad(a * (RR - 1.3) + UP * lift, b * (RR - 1.3) + UP * lift, b * (RR + 1.3) + UP * lift, a * (RR + 1.3) + UP * lift), 'coat', mix(WOOD, WOOD_D, 0.2 + dice.random() * 0.75), closed=False)
for r in (RR - 1.35, RR + 1.35):
    put(grid([[p * r + UP * 0.1 for p in spots], [p * (r + math.copysign(0.12, r - RR)) + UP * 0.1 for p in spots], [p * (r + math.copysign(0.12, r - RR)) - UP * 0.3 for p in spots], [p * r - UP * 0.3 for p in spots], [p * r + UP * 0.1 for p in spots]], close=True, flip=r < RR), 'coat', OXBLOOD, closed=False)
    rail([p * (r - math.copysign(0.12, r - RR)) for p in spots], [spots[k] * (r - math.copysign(0.12, r - RR)) for k in range(0, RN, 2)], close=True)
# Four gantries carry it, out from the drum in the middle.
for deg in (45, 135, 225, 315):
    a, b = polar(8.0, deg), polar(RR - 1.2, deg)
    truss(a - UP * 0.12, b - UP * 0.12, 1.5, 9, polar(1, deg + 90), 1.7, STEEL, 0.14, 0.075)
    n = 22
    for i in range(n):
        p = a.lerp(b, (i + 0.5) / n)
        put(box(1.5, 0.1, (b - a).length / n * 0.93), 'coat', mix(WOOD, WOOD_D, 0.2 + dice.random() * 0.75), place(p.x, dice.uniform(-0.01, 0.02), p.z, ry=math.radians(90 - deg)))
    for s in (-1, 1):
        off = polar(0.82, deg + 90) * s
        path = [a.lerp(b, i / 9) + off for i in range(10)]
        rail(path, path)
# And hoses from it back to the middle, let hang.
for a, b, drop in ((20, 24, 3.4), (70, 62, 4.2), (112, 118, 3.0), (160, 150, 4.6), (200, 208, 3.6), (250, 243, 4.4), (292, 300, 3.2), (338, 330, 4.0)):
    swag(polar(RR - 1.3, a, -1.5), polar(8.4, b, -1.6), drop, 0.11, n=12)
lamps_of('ring', (-1.6,))

part('drumbase')
# Short, round and flat underneath: engine rooms, with a grille in the floor of it.
spin([(-5.0, 0.0), (-5.0, 7.3), (-4.7, 8.2), (-4.0, 8.6), (-0.6, 8.6), (-0.5, 9.0), (0.0, 9.0), (0.0, 0.0)], 28, 'coat', lambda p: STEEL_D if p.y < -4.4 or p.y > -0.65 else STEEL)
for y in (-0.75, -4.1):
    spin([(y - 0.16, 8.6), (y - 0.14, 8.85), (y + 0.14, 8.85), (y + 0.16, 8.6)], 28, 'brass', BRASS)
for k in range(20):
    m = at(8.6, k / 20 * 360, -3.5)
    if k % 5 in (2, 3):
        # A gantry comes in here, and it wants a door.
        if k % 5 == 3:
            put(box(0.26, 3.4, 0.3), 'iron', STEEL_L, at(8.65, (k + 0.5) / 20 * 360, -2.4))
        else:
            arched(at(8.6, (k + 0.5) / 20 * 360, -2.55), 1.2, 1.6)
        continue
    if k % 5 == 0:
        put(lathe([(0, 0.8), (0.4, 0.8), (0.45, 0.62), (0.12, 0.55), (0.12, 0.0)], 12), 'iron', lambda p: DARK if p.z < 0.15 else STEEL_L, m @ place(0, 1.2, 0), closed=False, local=True)
    else:
        arched(m, 1.1, 2.1, dice.random() < 0.85)
    put(box(0.26, 3.4, 0.3), 'iron', STEEL_L, at(8.65, (k + 0.5) / 20 * 360, -2.4))
for r in (2.4, 4.2, 6.0):
    put(tube([polar(r, k / 20 * 360, -5.06) for k in range(20)], 0.13, 4, close=True), 'iron', STEEL_L)
for k in range(6):
    bar(polar(0.4, k * 60, -5.06), polar(7.3, k * 60, -5.06), 0.13, colour=STEEL_L)
put((([polar(1.9, k / 12 * 360, -5.03) for k in range(12)]), [tuple(range(12))]), 'glow', AMBER, closed=False)

part('hangmast')
# A lattice mast let down from a deck, 8 long, to have a windmill on the foot of it.
for sx, sz in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
    bar(V(sx * 0.7, 0.2, sz * 0.7), V(sx * 0.32, -8, sz * 0.32), 0.13)
for i in range(6):
    w0, w1, y0, y1 = lerp(0.7, 0.32, i / 6), lerp(0.7, 0.32, (i + 1) / 6), -8 * i / 6, -8 * (i + 1) / 6
    for (ax, az), (bx, bz) in (((1, 1), (1, -1)), ((1, -1), (-1, -1)), ((-1, -1), (-1, 1)), ((-1, 1), (1, 1))):
        bar(V(ax * w0, y0, az * w0), V(bx * w1, y1, bz * w1), 0.06)
        bar(V(ax * w1, y1, az * w1), V(bx * w1, y1, bz * w1), 0.06)
put(box(2.2, 0.3, 2.2), 'coat', STEEL_D, place(0, -0.1, 0))

part('nacelle')
# The generator: a brass egg with its shaft out along +z and a vane behind. Its middle is where it hangs.
put(lathe([(-2.2, 0.0), (-2.1, 0.4), (-1.5, 0.85), (-0.3, 1.05), (0.7, 0.95), (1.2, 0.7), (1.25, 0.0)], 14), 'brass', shade(BRASS, 0.85))
for z, r in ((-1.0, 0.98), (0.4, 1.02)):
    put(lathe([(z - 0.12, r - 0.03), (z - 0.1, r + 0.1), (z + 0.1, r + 0.1), (z + 0.12, r - 0.03)], 14), 'iron', STEEL_L, closed=False)
put(tube([V(0, 0, 1.1), V(0, 0, 2.1)], 0.26, 7), 'iron', DARK)
put(box(1.0, 0.7, 1.4), 'coat', STEEL_D, place(0, 0.95, -0.2))
bar(V(0, 0, -2.0), V(0, 0, -4.4), 0.12)
for flip in (1, -1):
    put(solid([[V(flip * 0.05, y, z) for y, z in ((-0.35, -3.3), (0.35, -3.3), (1.1, -5.2), (-1.1, -5.2))], [V(flip * 0.02, y, z) for y, z in ((-0.35, -3.3), (0.35, -3.3), (1.1, -5.2), (-1.1, -5.2))]]), 'coat', OXBLOOD)
lamp(place(0, -1.35, 0.2), 0.3)

part('rotor')
# What turns: three riveted blades. About its hub, facing +z. One stuff, because it is a thing by itself in the game.
put(lathe([(-0.45, 0.0), (-0.45, 0.72), (0.2, 0.72), (0.7, 0.45), (0.95, 0.0)], 12), 'coat', OXBLOOD)
for k in range(3):
    turn = Matrix.Rotation(k * TAU / 3, 4, 'Z')
    rows = []
    for i in range(8):
        t = i / 7
        y, w = lerp(0.5, D['rotorReach'], t), (0.34 + 1.05 * math.sin(min(1, t * 1.5 + 0.18) * math.pi * 0.62)) * (1 - 0.42 * t * t)
        tilt = lerp(0.95, 0.2, t ** 0.6)
        rows.append([V(math.cos(tilt) * x, y, math.sin(tilt) * x + dz) for x, dz in ((-w * 0.36, 0.0), (-w * 0.05, 0.13), (w * 0.64, 0.0), (-w * 0.05, -0.07))])
    put(solid(rows), 'coat', lambda p: OXBLOOD if p.length > D['rotorReach'] * 0.8 else STEEL_L if p.length < 1.3 else CREAM, turn)

part('furnace')
# A boiler house: four square, flat underneath, and fires all the way round it.
FW, FD, FH = 22.5, 17.4, 8.4
hi, lo = foot(FW, FD, 0.7), foot(FW, FD, 0.7, -FH)
walls(lo, hi, lambda p: mix(STEEL, OXBLOOD, 0.35), cut=2.5, tall=4)
put((lo, [tuple(range(8))]), 'coat', shade(STEEL_D, 0.6), closed=False)
put((hi, [tuple(reversed(range(8)))]), 'coat', STEEL_D, closed=False)
for y, h, d, c in ((-0.3, 0.6, 0.35, STEEL_D), (-3.0, 0.3, 0.22, STEEL_L), (-FH + 0.35, 0.7, 0.4, STEEL_D)):
    belt([p + UP * y for p in hi], h, d, c)
for sx in (-1, 1):
    for sz in (-1, 1):
        # A pier of brick and iron at each corner, and the chute the ash goes down.
        x, z = sx * (FW / 2 - 0.5), sz * (FD / 2 - 0.5)
        put(box(1.7, FH - 0.2, 1.7), 'coat', OXBLOOD, place(x, -FH / 2, z))
        for y in (-1.6, -4.4, -7.0):
            put(box(1.95, 0.26, 1.95), 'iron', STEEL_L, place(x, y, z))
        put(box(2.4, 0.3, 2.4), 'coat', STEEL_D, place(x, -FH - 0.05, z))
        for (w0, y0), (w1, y1) in (((2.3, -FH), (2.3, -FH - 0.8)), ((2.3, -FH - 0.8), (1.25, -FH - 2.0)), ((1.25, -FH - 2.0), (1.25, -FH - 2.9))):
            walls([p + V(x, 0, z) for p in foot(w1, w1, w1 * 0.1, y1)], [p + V(x, 0, z) for p in foot(w0, w0, w0 * 0.1, y0)], STEEL_D, cut=3, tall=1)
        put(quad(*[V(x + a * 0.6, -FH - 2.85, z + b * 0.6) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), 'glow', AMBER, closed=False)
for m, long in sides(hi):
    if long < 3:
        continue
    n = round((long - 2) / 3.1)
    for i in range(n):
        x = lerp(-long / 2 + 1.3, long / 2 - 1.3, (i + 0.5) / n)
        # A fire door: the fire, an iron surround, and the bars across it.
        w = m @ place(x, -7.2, 0.04)
        arched(w, 1.9, 2.7, True, STEEL_L)
        for q in (-0.6, -0.2, 0.2, 0.6):
            put(box(0.09, 2.2, 0.1), 'iron', BLACK, w @ place(q, 1.15, 0.14))
        put(box(2.5, 0.22, 0.75), 'iron', STEEL_D, w @ place(0, -0.2, 0.35))
        arched(m @ place(x, -2.4, 0.02), 0.9, 1.4, dice.random() < 0.8)
        put(box(0.3, FH - 1.2, 0.34), 'iron', STEEL, m @ place(x + (long - 2.6) / n / 2, -FH / 2, 0.12))
for x in (-6, -3, 3, 6):
    put(box(1.2, 0.12, 9.5), 'iron', DARK, place(x, -FH - 0.05, 0))

part('downpipes')
# Pipes let down through the floor and left at whatever length they came in.
for x, z, r, long, c in ((-4.6, 0.8, 0.95, 6.8, 'b'), (-2.0, -2.0, 0.6, 9.4, 'c'), (-1.4, 2.4, 0.5, 4.2, 'i'), (0.9, 0.3, 1.1, 8.2, 'b'), (3.1, -2.2, 0.7, 5.4, 'i'), (3.6, 2.0, 0.6, 10.2, 'b'), (5.6, 0.0, 0.8, 6.0, 'c'), (-6.6, -1.8, 0.5, 3.6, 'i')):
    mat, tint = {'b': ('brass', shade(BRASS, 0.85)), 'c': ('coat', COPPER), 'i': ('iron', STEEL)}[c]
    put(tube([V(x, 0.3, z), V(x, -long, z)], r, 10, caps=False), mat, tint)
    spin([(-long - 0.02, r * 0.7), (-long - 0.02, r * 1.02), (-long + 0.02, r * 1.02)][::1], 10, 'iron', STEEL_L, place(x, 0, z))
    spin([(-long + 0.5, 0.0), (-long + 0.5, r * 0.72), (-long - 0.02, r * 0.74)], 10, 'iron', BLACK, place(x, 0, z))
    for k in range(max(1, round(long / 2.6))):
        flange(place(x, -1.2 - k * 2.6, z), r)
# Two joined by an elbow and a valve, because pipes always are.
put(tube(curve([V(-4.6, -3.2, 0.8), V(-3.2, -3.4, 1.4), V(-1.4, -3.0, 2.4)], 7), 0.3, 6), 'brass', BRASS)
put(tube(curve([V(0.9, -5.0, 0.3), V(2.4, -5.4, 1.0), V(3.6, -5.0, 2.0)], 7), 0.34, 6), 'coat', COPPER)
put(tube([V(2.3 + math.cos(k / 10 * TAU) * 0.6, -5.3 + math.sin(k / 10 * TAU) * 0.6, 1.75) for k in range(10)], 0.09, 4, close=True), 'brass', OXBLOOD)
bar(V(2.3, -5.3, 0.9), V(2.3, -5.3, 1.8), 0.08)

part('bowl')
# A dome, the wrong way up: a gallery of windows, and polished brass below it.
BO, BN = 10.6, 24
spin([(-3.0, BO - 0.2), (-0.7, BO), (-0.6, BO + 0.45), (0.0, BO + 0.45), (0.0, 0.0)], BN * 2, 'coat', lambda p: STEEL_D if p.y > -0.65 else CREAM)
for k in range(BN):
    arched(at(BO + 0.02, k / BN * 360, -2.65), 1.15, 1.75, dice.random() < 0.92, BRASS)
    put(box(0.3, 2.3, 0.32), 'brass', BRASS, at(BO, (k + 0.5) / BN * 360, -1.8))
shell = [(-3.0 - 6.4 * math.sin(t), (BO + 0.1) * math.cos(t) ** 0.82) for t in (i / 9 * math.radians(74) for i in range(10))]
spin([(shell[-1][0], 0.0)] + shell[::-1], BN * 2, 'brass', lambda p: BRASS)
for y, r, d in ((-0.75, BO, 0.3), (-3.05, BO + 0.05, 0.5), (shell[5][0], shell[5][1], 0.16), (shell[-1][0], shell[-1][1], 0.3)):
    spin([(y - 0.2, r - 0.1), (y - 0.16, r + d), (y + 0.16, r + d), (y + 0.2, r - 0.1)], BN * 2, 'coat' if d == 0.16 else 'brass', OXBLOOD if d == 0.16 else shade(BRASS, 1.1))
for k in range(12):
    put(tube([polar(r + 0.05, k * 30, y) for y, r in shell], 0.17, 5, caps=False), 'brass', shade(BRASS, 1.15))
put(([polar(shell[-1][1] - 0.45, k / 16 * 360, shell[-1][0] - 0.05) for k in range(16)], [tuple(range(16))]), 'glow', LAMP, closed=False)

part('chandelier')
# All the lamps a rich town can think of, on three hoops one under another.
put(tube([V(0, 0.4, 0), V(0, -7.2, 0)], 0.2, 7), 'brass', BRASS)
for y, r in ((-3.4, 5.2), (-5.4, 3.4), (-7.0, 1.7)):
    put(tube([polar(r, k / 24 * 360, y) for k in range(24)], 0.17, 6, close=True), 'brass', BRASS)
    put(tube([polar(r - 0.3, k / 24 * 360, y + 0.32) for k in range(24)], 0.08, 4, close=True), 'brass', BRASS)
    for k in range(8 if r > 2 else 4):
        a = k * (45 if r > 2 else 90)
        put(tube(curve([polar(0.1, a, y + 1.5), polar(r * 0.45, a, y + 0.5), polar(r, a, y)], 7), 0.08, 4, caps=False), 'brass', BRASS)
for k in range(8):
    wire(V(0, -0.2, 0), polar(5.2, k * 45 + 22.5, -3.3), 0.05, colour=BRASS, mat='brass')
put(ball(0.62, 10, 7), 'brass', BRASS, place(0, -7.5, 0))
lamps_of('chandelier', (-3.4, -5.4, -7.0))

part('headframe')
# The frame over a mine, only it is under it: four square, open, and the bucket chain goes down the middle.
HB, HL = 2.7, 16.0
for sx, sz in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
    bar(V(sx * HB, 0.3, sz * HB), V(sx * HB, -HL, sz * HB), 0.25)
for i in range(6):
    y0, y1 = -HL * i / 6, -HL * (i + 1) / 6
    for (ax, az), (bx, bz) in (((1, 1), (1, -1)), ((1, -1), (-1, -1)), ((-1, -1), (-1, 1)), ((-1, 1), (1, 1))):
        a, b = V(ax * HB, 0, az * HB), V(bx * HB, 0, bz * HB)
        bar(a + UP * y1, b + UP * y1, 0.16)
        bar(*((a + UP * y0, b + UP * y1) if i % 2 else (b + UP * y0, a + UP * y1)), 0.1)
# A stage half way, and the great square shoe at the foot where the wheel is.
for y, w in ((-HL * 0.5, HB + 1.0), (-HL, HB + 1.3)):
    ring = foot(w * 2, w * 2, 0.5, y)
    inner = foot(HB * 1.7, HB * 1.7, 0.3, y)
    put(grid([inner, ring, [p - UP * 0.33 for p in ring], [p - UP * 0.33 for p in inner]], close=True), 'coat', STEEL_D, closed=False)
    belt([p - UP * 0.12 for p in ring], 0.42, 0.12, OXBLOOD)
    for a, b in zip(ring, ring[1:] + ring[:1]):
        n = max(1, round((b - a).length / 1.8))
        path = [a.lerp(b, i / n) for i in range(n + 1)]
        rail(path, path[:-1])
put(box(4.4, 2.6, 2.6, 0.12), 'coat', STEEL, place(0, -HL - 0.6, 0))
for y in (0.62, -1.82):
    put(box(4.7, 0.3, 2.9), 'iron', STEEL_L, place(0, -HL + y, 0))
for s in (-1, 1):
    put(lathe([(0.0, 1.0), (0.22, 1.0), (0.26, 0.8), (0.1, 0.74), (0.1, 0.25), (0.34, 0.2), (0.34, 0)], 14), 'brass', BRASS, place(0, -HL - 0.6, s * 1.3, ry=0 if s > 0 else math.pi), closed=False)
# The slot the chain goes in by.
put(box(3.3, 0.06, 1.9), 'iron', BLACK, place(0, -HL + 0.79, 0))
lamps_of('headframe', (-8.2, -16.2))

part('buckets')
# One side of the chain, and it is slid along by one bucket and put back, for ever: see DOCK.moves.
PITCH = D['bucketPitch']
n = round((HL - 1.0) / PITCH)
put(tube([V(0, PITCH * 2, 0), V(0, -n * PITCH, 0)], 0.09, 4, caps=False), 'coat', DARK)
for i in range(n * 4 + 8):
    put(box(0.34, 0.12, 0.3), 'coat', STEEL_L, place(0, PITCH * 2 - (i + 0.5) * PITCH / 4, 0))
# One more than can be seen, up inside the hull, to come down when the rest have moved on by one.
for i in range(-1, n):
    m = place(0, -(i + 0.5) * PITCH, 0.5)
    put(solid([foot(0.8, 0.5, 0.05, -0.55), foot(1.15, 0.95, 0.05, 0.3)]), 'coat', OXBLOOD, m)
    put(ball(0.45, 6, 3, (1.05, 0.45, 0.85)), 'coat', RUST, m @ place(0, 0.32, 0))

part('chute')
# A great soft hose, ribbed, for what comes out of a hopper. It hangs from y 0 and is 7 long.
rows, N = [], 14
for i in range(N * 2 + 1):
    rows.append((-7.0 * i / (N * 2), (0.98 if i % 2 else 0.76) * lerp(1, 0.9, i / (N * 2))))
spin(rows[::-1], 11, 'coat', lambda p: mix(DARK, RUST, 0.35 + 0.35 * noise.noise(p * 0.8)))
for y in (-0.1, -6.9):
    spin([(y - 0.22, 0.7), (y - 0.2, 1.08), (y + 0.2, 1.08), (y + 0.22, 0.7)], 12, 'coat', STEEL_L)
spin([(-6.5, 0.0), (-6.5, 0.7), (-7.1, 0.72)], 11, 'coat', BLACK)

part('boat')
# The hull of an old airship, hung up under a town. It runs along x, with its
# stern to port, and the plates are gone off the bow. Its top is y 0.
BL, BB, BD = 24.0, 8.0, 8.2


def boat(x, a):
    """A spot on the skin: x along it, and `a` from one gunwale, 0, under the keel, to the other, pi."""
    t = x / BL
    full = max(0.0, 1 - abs(t) ** 2.6) ** 0.62
    s, c = math.sin(a), math.cos(a)
    return V(x, -BD * (0.12 + 0.88 * full) * abs(s) ** 0.75 * (0.35 + 0.65 * full), BB * full * math.copysign(abs(c) ** 0.8, c))


BARE, AR = 9.0, 14
xs = [lerp(-BL + 0.25, BARE, i / 20) for i in range(21)]
for i in range(20):
    for j in range(AR):
        if i > 16 and dice.random() < (i - 16) * 0.13:
            continue                                                        # gone in the storm
        a0, a1 = math.pi * j / AR, math.pi * (j + 1) / AR
        tone = shade(mix(STEEL, OXBLOOD if j in (3, 4, 9, 10) else STEEL_D, 0.5 if j in (3, 4, 9, 10) else 0.3), dice.uniform(0.72, 1.18))
        patch = [[boat(xs[i], a0), boat(xs[i], a1)], [boat(xs[i + 1], a0), boat(xs[i + 1], a1)]]
        put(grid(patch), 'coat', tone, closed=False)
        put(grid(patch, flip=True), 'coat', shade(DARK, 0.8), closed=False)
ribs = [-20, -16, -12, -8, -4, 0, 4, 8, 10.6, 13.2, 15.8, 18.4, 20.8]
for x in ribs:
    put(tube([boat(x, math.pi * k / 16) * 1.012 for k in range(17)], 0.2 if x > BARE else 0.15, 5, caps=False), 'iron', RUST if x > BARE else STEEL_L)
    if x > BARE - 2:
        bar(boat(x, 0), boat(x, math.pi), 0.13)
for k in (0, 4, 8, 12, 16):
    put(tube([boat(lerp(-BL + 0.3 if k == 8 else 7, 23.2, i / 16), math.pi * k / 16) for i in range(17)], 0.32 if k == 8 else 0.13, 5), 'iron', DARK if k == 8 else STEEL)
# A flat iron lid on what is still whole, so nobody looks down into it.
lid = [boat(x, 0) for x in xs] + [boat(x, math.pi) for x in reversed(xs)]
put((lid, [tuple(range(len(lid)))]), 'coat', STEEL_D, closed=False)
put(([p.copy() for p in lid], [tuple(reversed(range(len(lid))))]), 'coat', STEEL_D, closed=False)
for s in (0, 1):
    for i in range(7):
        x, a = -18 + i * 3.9, math.radians(24)
        p = boat(x, a if s == 0 else math.pi - a)
        out = V(0, 0.12, 1 if s == 0 else -1).normalized()
        m = aim(p, out)
        put(lathe([(-0.1, 0.62), (0.16, 0.62), (0.2, 0.46), (0.1, 0.44)], 10), 'brass', BRASS, m, closed=False)
        put(([V(math.cos(k / 10 * TAU) * 0.46, math.sin(k / 10 * TAU) * 0.46, 0.11) for k in range(10)], [tuple(range(10))]), 'glow', AMBER if i % 3 else LAMP, m, closed=False)
# Her old rudder.
for z in (-0.12, 0.12):
    put(solid([[V(x, y, z + dz) for x, y in ((-20.5, -1.4), (-26.2, 1.0), (-26.6, -7.6), (-23.4, -7.9), (-19.4, -4.4))] for dz in (-0.04, 0.04)]), 'coat', shade(OXBLOOD, 0.9))
for x, y in ((-20.6, -1.4), (-20.6, -4.0), (-22.6, -6.4)):
    bar(V(x, y - 0.4, 0), V(-26.3, y, 0), 0.22)

part('anchor')
# A chain, and an anchor nobody could lift. 9 long.
for i in range(15):
    m = place(0, -0.2 - i * 0.42, 0, ry=math.pi / 2 * (i % 2))
    put(tube([V(math.cos(k / 8 * TAU) * 0.17, math.sin(k / 8 * TAU) * 0.3, 0) for k in range(8)], 0.07, 3, close=True), 'iron', DARK, m)
bar(V(0, -6.4, 0), V(0, -9.0, 0), 0.2, colour=DARK, seg=6)
bar(V(-1.0, -6.9, 0), V(1.0, -6.9, 0), 0.14, colour=DARK, seg=5)
put(tube(curve([V(-1.7, -7.7, 0), V(-1.25, -8.7, 0), V(0, -9.1, 0), V(1.25, -8.7, 0), V(1.7, -7.7, 0)], 11), 0.2, 5), 'iron', DARK)
for s in (-1, 1):
    put(solid([[V(s * x, y, z) for x, y in ((1.15, -7.95), (1.85, -7.1), (2.0, -8.0))] for z in (-0.3, 0.3)]), 'iron', DARK)

part('stubs')
# Pipes that were cut off short by the weather, and hoses with nothing on the end of them.
for x, z, r, long, bend in ((-5.0, 1.5, 0.75, 4.6, 0.5), (-1.8, -1.6, 0.5, 6.4, -0.9), (1.6, 1.4, 0.9, 3.6, 0.3), (4.2, -1.0, 0.45, 5.4, 1.2)):
    path = curve([V(x, 0.3, z), V(x, -long * 0.55, z), V(x + bend, -long, z + bend * 0.3)], 8)
    put(tube(path, r, 9, caps=False), 'iron', lambda p: mix(STEEL, RUST, 0.5))
    # The torn end: teeth of plate, each bent its own way.
    e, d = path[-1], (path[-1] - path[-2]).normalized()
    m = aim(e, d)
    for k in range(7):
        a0, a1 = k / 7 * TAU, (k + 1) / 7 * TAU
        o = dice.uniform(0.9, 1.5)
        tip = V(math.cos((a0 + a1) / 2) * r * o, math.sin((a0 + a1) / 2) * r * o, dice.uniform(0.3, 0.9))
        tri = [V(math.cos(a0) * r, math.sin(a0) * r, -0.05), V(math.cos(a1) * r, math.sin(a1) * r, -0.05), tip]
        put((tri, [(0, 1, 2)]), 'iron', RUST, m, closed=False)
        put((tri, [(2, 1, 0)]), 'iron', SOOT, m, closed=False)
    flange(place(x, -1.0, z), r)
for x, z, long, way in ((-6.6, -0.6, 7.4, 1.4), (0.2, 2.2, 8.6, -1.6), (3.0, 1.8, 6.6, 1.1), (6.2, 0.8, 7.8, -1.0)):
    put(tube(curve([V(x, 0.2, z), V(x + way * 0.2, -long * 0.4, z), V(x + way * 0.6, -long * 0.75, z + 0.3), V(x + way * 1.3, -long, z - 0.2)], 12), 0.14, 5), 'iron', DARK)

part('cistern')
# A water tank on legs, staved like a barrel, with a pointed hat on. 7.9 high.
for k in range(4):
    a = 45 + k * 90
    bar(polar(2.0, a, 0), polar(1.75, a, 3.0), 0.17)
    bar(polar(1.98, a, 0.3), polar(1.8, a + 90, 2.7), 0.07)
    bar(polar(1.98, a + 90, 0.3), polar(1.8, a, 2.7), 0.07)
    put(box(0.8, 0.16, 0.8), 'iron', STEEL_L, at(2.0, a, 0.08))
spin([(2.85, 0.0), (2.85, 2.35), (3.05, 2.4), (3.06, 2.15)], 20, 'coat', STEEL_D)
for k in range(20):
    a0, a1 = k / 20 * 360, (k + 1) / 20 * 360
    tone = mix(WOOD, WOOD_D, dice.random() * 0.6)
    put(grid([[polar(r, a1, y), polar(r, a0, y)] for y, r in ((3.0, 2.08), (4.6, 2.2), (6.3, 2.08))]), 'coat', tone, closed=False)
for y, r in ((3.4, 2.13), (4.6, 2.22), (5.9, 2.13)):
    spin([(y - 0.1, r), (y - 0.08, r + 0.09), (y + 0.08, r + 0.09), (y + 0.1, r)], 20, 'brass', shade(BRASS, 0.85))
spin([(6.15, 2.0), (6.2, 2.5), (6.32, 2.5), (7.4, 0.35), (7.45, 0.45), (7.65, 0.4), (7.9, 0.0)], 20, 'coat', lambda p: COPPER if p.y < 7.35 else BRASS)
put(tube([V(0, 2.9, 0), V(0, 0.9, 0), V(0.0, 0.5, 0.5), V(0, 0.45, 1.6)], 0.2, 6), 'brass', BRASS)
put(tube([V(0, 0.45, 1.5), V(0, 0.15, 1.75)], 0.27, 6), 'iron', DARK)
for s in (-0.22, 0.22):
    bar(V(2.45, 0, s), V(2.35, 6.3, s), 0.045, seg=3)
for k in range(12):
    bar(V(2.43, 0.4 + k * 0.5, -0.22), V(2.43, 0.4 + k * 0.5, 0.22), 0.03, seg=3)


# ================================================================ WEATHER
SUN = V(-30, 40, 25).normalized()


def weather(c, p, n, sky, node, mat):
    rough = noise.noise(p * 0.55) * 0.55 + noise.noise(p * 1.9) * 0.45
    if mat == 'canvas':
        if node == 'balloon':
            # Bleached on the crown, sooty below where the town's smoke gets at
            # it, and stained in runs down from the seams.
            run = noise.noise(V(math.atan2(p.z, p.x) * 7, p.y * 0.12, 3.0))
            c = mix(c, DUST, 0.22 * ramp(n.y + rough * 0.3, 0.2, 1.0))
            c = mix(c, rgb(0x6b4e34), 0.24 * ramp(p.y + rough * 5, 0.0, -BR * 1.05))
            return shade(c, 1.06 + rough * 0.30 + 0.22 * run - 0.05 * ramp(n.y, -0.1, -0.95))
        return shade(c, 1 + rough * 0.24)
    if mat == 'brass':
        return shade(mix(c, shade(RUST, 0.6), 0.45 * ramp(rough, 0.05, 0.5)), 1 + rough * 0.25)
    c = mix(c, SOOT, 0.35 * ramp(sky + rough * 0.25, 0.65, 0.2))
    # Rust comes through in patches and weeps down from them. Dust lies on what faces up.
    weep = noise.noise(V(p.x * 1.3, p.y * 0.22, p.z * 1.3))
    if node not in ('berth', 'pier', 'jetty', 'goods', 'folk'):
        c = mix(c, RUST, 0.62 * ramp(rough * 0.6 + weep * 0.7, 0.02, 0.45))
    c = mix(c, DUST, 0.18 * ramp(n.y + rough * 0.4, 0.6, 1.1))
    # And everything underneath is darker, for there is a town on top of it.
    return shade(c, (1 + rough * 0.25) * (1 - 0.30 * ramp(n.y, -0.2, -1.0)))


def cloth_faces(p):
    """Which way a balloon faces at a spot: a ball, and a fold in at every seam."""
    if p.y < NY + 0.05:
        return V(p.x, 0, p.z).normalized()
    t, a = math.atan2(math.hypot(p.x, p.z), p.y), math.atan2(p.z, p.x)
    out = V(math.sin(t) * math.cos(a), math.cos(t), math.sin(t) * math.sin(a))
    g = (a / TAU * GORES) % 1
    return (out + V(-math.sin(a), 0, math.cos(a)) * -0.38 * math.cos(g * math.pi) * math.sin(t)).normalized()


NODES = tuple({node for node, _ in M.bits})
M.finish(os.path.join(out_dir, 'station.glb'), ao_reach=3.2, ao_strength=0.75, rays=40, grime=0.1, alone=NODES, weather=weather,
         facing={('balloon', 'canvas'): cloth_faces})
