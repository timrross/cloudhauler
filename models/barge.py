"""
The drifters' ore barge. Run by build.mjs.

It is looked at for longer than anything else in the sky, from every side and
upside down on its way into the cloud, so there is no back to it. From a long
way off it is still five big shapes: two bags, a heap, a hopper with a gold
rim, a beak, and three lit engines.

Where the engines and the gun are comes from FOES.barge in data.js, because
the shooting depends on them. The plating a slug clangs off is there too, as
balls, and the armour here is laid where those balls are: over the noses and
backs of the bags, down the sides of the hopper, along the beak and round the
wheelhouse. Cloth, lines and pylons are what lies outside them.

The engines are built about their own middle and stood in their three places
by entities.js, whole or wrecked. So is the cargo. The flames and the gun's
eye are added there as well.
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
B = json.load(open(facts_path))['FOES']['barge']

PLUM, BAG, IRON_D, GOLD = (rgb(B[k]) for k in ('colour', 'bagColour', 'ironColour', 'trimColour'))
# The drifters' own colours, so it is plain who it works for.
VIOLET, VIOLET_D, LILAC, STEEL, BONE, TEAL = rgb(0x7f5596), rgb(0x553c6b), rgb(0xb79cc8), rgb(0x7f8ab4), rgb(0xd7cfae), rgb(0x3a9a92)
IRON, SOOT, BLACK, RUST, DUST = rgb(0x4b4653), rgb(0x12100f), rgb(0x080709), rgb(0x7a3f22), rgb(0x9a5a34)
CLOTH, CLOTH2, BAND, ROPE, WOOD = shade(BAG, 1.25), shade(BAG, 1.7), rgb(0x8d6fa8), rgb(0x8a7a62), rgb(0x6b4c3a)
# The lower course takes the knocks and has never been painted twice.
COURSE = rgb(0x6c5b6e)
PANE, BRIGHT = rgb(0x9ff2e4), rgb(0xf3d27a)

M = Model('barge', 11)
AFT, OUT = V(0, 0, 1), V(1, 0, 0)


def lapped(surface, u0, u1, by, along='u'):
    """The same surface, standing further off toward `u1`, so a plate there laps the next."""
    def at(u, v):
        p = surface(u, v)
        c = surface.centre(p)
        t = ((u if along == 'u' else v) - u0) / (u1 - u0)
        return p + (p - c).normalized() * by * t
    at.centre = surface.centre
    return at


# ================================================================ THE BAGS
# One is built and the other is its mirror image. The numbers are the ones the
# old bag had, so the outline is the same outline.
LONG, FAT, FULL, SQUASH, BX, BY = 16.5, 2.1, 0.36, 0.92, 2.35, 3.7


def girth(u):
    if u < FULL:
        k = (FULL - u) / FULL
        return FAT * math.sqrt(max(0, 1 - k * k))
    return FAT * max(0, math.cos((u - FULL) / (1 - FULL) * math.pi / 2)) ** 0.85


def bag(u, v):
    """u nose to tail, v round it in turns from the top, outboard first."""
    a, r = math.pi / 2 - v * TAU, girth(u)
    return V(BX + math.cos(a) * r, BY + math.sin(a) * r * SQUASH, (u - 0.5) * LONG)


bag.centre = lambda p: V(BX, BY, p.z)
at_z = lambda z: z / LONG + 0.5

GORES, FINE = 10, 3
AROUND = GORES * FINE
HOOPS = (0.2, 0.47, 0.74)
# (from, to, colour, rows, how far the cloth swells between its seams)
RUNS = [(0.193, 0.335, CLOTH, 3, 1), (0.335, 0.445, CLOTH, 3, 1), (0.445, 0.495, BAND, 2, 0), (0.495, 0.61, CLOTH2, 3, 1),
        (0.61, 0.74, CLOTH, 3, 1), (0.74, 0.86, CLOTH, 3, 1), (0.86, 0.932, CLOTH, 2, 1)]
table, pieces = [], []
for u0, u1, colour, n, swell in RUNS:
    rows = []
    for i in range(n + 1):
        t = i / n
        u = lerp(u0, u1, t)
        k = max(0, math.sin(t * math.pi)) ** 0.6 * swell
        row = []
        for j in range(AROUND):
            q = bag(u, 0.25 - j / AROUND) - V(BX, BY, 0)
            fat = 1 + math.sin((j % FINE) / FINE * math.pi) ** 0.8 * k * 0.034
            row.append(V(BX + q.x * fat, BY + q.y * fat, q.z))
        rows.append((u, row))
    pieces.append((colour, rows))
    table += rows if not table else rows[1:]


def cloth(u, v):
    """Where the cloth really is, folds and all."""
    u = min(max(u, 0.1931), 0.9319)
    i = max(k for k in range(len(table) - 1) if table[k][0] <= u)
    (ua, ra), (ub, rb) = table[i], table[i + 1]
    x = ((0.25 - v) % 1) * AROUND
    j = int(x) % AROUND
    k, f = (j + 1) % AROUND, x - int(x)
    return ra[j].lerp(ra[k], f).lerp(rb[j].lerp(rb[k], f), (u - ua) / max(ub - ua, 1e-9))


cloth.centre = bag.centre


def sewn(colour):
    def at(p):
        g = (math.atan2((p.y - BY) / SQUASH, p.x - BX) / TAU * GORES) % 1
        near = min(g, 1 - g) * FINE
        k = 0.5 if near < 0.4 else 1.04
        if min(abs(p.z / LONG + 0.5 - q) for q in (0.335, 0.61, 0.86)) < 0.003:
            k = min(k, 0.6)
        return shade(colour, k)
    return at


round_bag = lambda co, mid: ((math.atan2(co.y - BY, abs(co.x) - BX) * 1.6 if abs(mid.x) > BX or abs(co.y - BY) > 0.03
                              else math.copysign(math.pi, mid.y - BY) * 1.6), co.z)
for colour, rows in pieces:
    M.add(grid([row for _, row in rows], close=True), 'bag', 'canvas', sewn(colour), closed=False, both=True, uv=round_bag)

# Under the nose plates there is only something dark to see between them.
M.add(lathe([((u - 0.5) * LONG, girth(u) - 0.02) for u in (0.012, 0.045, 0.09, 0.14, 0.195)], 14, SQUASH), 'body', 'frame', IRON_D, place(BX, BY, 0), closed=False, both=True)

# Hoops, where they always were, with a proud flange either edge.
for u in HOOPS:
    prof = [(du * LONG + (u - 0.5) * LONG, girth(u + du) + h) for du, h in ((-0.0105, -0.02), (-0.007, 0.085), (0.007, 0.085), (0.0105, -0.02))]
    M.add(lathe(prof, 26, SQUASH), 'body', 'frame', IRON, place(BX, BY, 0), closed=False, both=True)
    for k in range(12):
        p = bag(u, k / 12)
        n = (p - bag.centre(p)).normalized()
        for s in (-1, 1):
            M.add(lathe([(0, 0.045), (0.034, 0)], 6), 'body', 'frame', STEEL, aim(V(s * p.x, p.y, p.z) + V(s * n.x, n.y, 0) * 0.08, (s * n.x, n.y, 0)), closed=False)

# The nose is armoured like a beetle's: two rings of plates, the forward ring
# lapped over the after one, and a bone band to finish them.
for ring, (u0, u1, n, off) in enumerate(((0.0135, 0.092, 5, 0.5), (0.078, 0.183, 6, 0.0))):
    s = lapped(bag, u0, u1, 0.07 if ring == 0 else 0.045)
    for k in range(n):
        v = (k + off) / n
        M.add(panel(s, u0, u1, v + 0.006, v + 1 / n - 0.006, 2, 3, 0.05 if ring else 0.075, drop=0.05, dome=0.02, rim=0.03), 'body', 'shell',
              (VIOLET if k % 2 else shade(VIOLET, 0.8)) if ring else (VIOLET_D if k % 2 else shade(VIOLET_D, 1.25)), both=True, edge=LILAC)
z0 = (0.186 - 0.5) * LONG

def trim(p):
    """Cream paint that has been out in it: duller than bone, and dirty in patches."""
    return mix(shade(BONE, 0.74), rgb(0x6b5238), 0.75 * ramp(noise.noise(p * 2.3) + 0.4 * noise.noise(p * 7.0), 0.05, 0.5))


M.add(lathe([(z0 + dz, girth(0.186 + dz / LONG) + h) for dz, h in ((-0.07, 0.0), (-0.06, 0.085), (0.06, 0.085), (0.07, 0.0))], 26, SQUASH), 'body', 'shell', trim, place(BX, BY, 0), closed=False, both=True)
# And a boss on the very end, with a thorn to it.
zn = -LONG / 2
M.add(lathe([(zn - 0.42, 0.0), (zn - 0.12, 0.10), (zn - 0.10, 0.20), (zn - 0.04, 0.40), (zn + 0.10, 0.56), (zn + 0.27, 0.60)], 14), 'body', 'frame',
      lambda p: mix(IRON, BONE, ramp(p.z, zn - 0.10, zn - 0.16)), place(BX, BY, 0), closed=False, both=True)

# Plates down the back of each, lapped aft like a wasp's, and narrower as it narrows.
BACK = ((0.215, 0.345), (0.33, 0.46), (0.485, 0.605), (0.59, 0.72))
for i, (u0, u1) in enumerate(BACK):
    s = lapped(cloth, u0, u1, 0.07)
    w = 0.088 - 0.004 * i
    M.add(panel(s, u0, u1, -w, w, 2, 4, 0.05, drop=0.08, rim=0.03), 'body', 'shell', VIOLET if i % 2 == 0 else shade(VIOLET, 0.78), both=True, edge=LILAC)
    M.add(panel(s, u1 - 0.010, u1 + 0.001, -w * 0.98, w * 0.98, 1, 4, 0.075, drop=0.10), 'body', 'shell', trim, both=True)
# A strake of narrower ones low on the outboard flank, over the lines that hold her up.
for i in range(5):
    u0 = 0.225 + i * 0.1 + (0.02 if i > 1 else 0)
    M.add(panel(lapped(cloth, u0, u0 + 0.092, 0.05), u0, u0 + 0.092, 0.335, 0.405, 1, 2, 0.05, drop=0.09), 'body', 'shell', PLUM if i % 2 else shade(PLUM, 0.82), both=True)

# Tail cone.
prof = [((u - 0.5) * LONG, girth(u) + 0.04) for u in (0.925, 0.95, 0.975, 0.993)]
M.add(lathe([(prof[0][0] - 0.04, prof[0][1] - 0.08)] + prof + [(LONG / 2 + 0.18, 0.0)], 18, SQUASH), 'body', 'shell', VIOLET_D, place(BX, BY, 0), closed=False, both=True)

# The drifters' mark on each flank: an eye, held in three claws.
MU, MV = 0.323, 0.232


def mark(x, y):
    """x aft and y up, in units, from the middle of the mark."""
    return MU + x / LONG, MV - y / (TAU * 2.0)


for r0, r1, c in ((0.50, 0.64, BONE), (0.0, 0.24, GOLD)):
    rows = []
    for i in range(3):
        rr = max(1e-3, lerp(r0, r1, i / 2))
        rows.append([cloth(*mark(math.cos(a) * rr, math.sin(a) * rr)) + OUT * 0.03 for a in (j / 20 * TAU for j in range(20))])
    M.add(grid(rows, close=True), 'bag', 'canvas', shade(c, 0.85), closed=False, flat=True, both=True)
for k in range(3):
    a0 = k / 3 * TAU + 0.5
    path = [mark(math.cos(a0 + t * 1.15) * lerp(1.12, 0.74, t ** 1.6), math.sin(a0 + t * 1.15) * lerp(1.12, 0.74, t ** 1.6)) for t in (i / 8 for i in range(9))]
    M.add(strap(cloth, path, [0.03, 0.13, 0.20, 0.235, 0.24, 0.22, 0.175, 0.11, 0.02], 0.03, -0.012), 'bag', 'canvas', shade(BONE, 0.85), flat=True, both=True)


def patch(u, v, w, h, c):
    """A mend, sewn on, with its stitches round it."""
    def at(a, k):
        x, y = math.cos(a), math.sin(a)
        d = (abs(x) ** 5 + abs(y) ** 5) ** -0.2
        return u + x * d * w * k, v + y * d * h * k
    rows = []
    for k, lift in ((0.02, 0.022), (0.96, 0.02), (1.0, -0.01)):
        rows.append([q + (q - bag.centre(q)).normalized() * lift for q in (cloth(*at(i / 14 * TAU, k)) for i in range(14))])
    M.add(grid(rows, close=True, flip=True), 'bag', 'canvas', c, closed=False, flat=True)
    for i in range(14):
        a = (i + 0.5) / 14 * TAU
        ends = [cloth(*at(a + da, k)) for k in (0.86, 1.08) for da in (-0.03, 0.03)]
        M.add(([q + (q - bag.centre(q)).normalized() * 0.03 for q in ends], [(0, 2, 3, 1)]), 'bag', 'canvas', shade(ROPE, 0.9), closed=False, flat=True)


patch(0.655, 0.21, 0.020, 0.030, shade(TEAL, 0.6))
patch(0.545, 0.155, 0.016, 0.022, rgb(0x6d4a3c))
patch(0.80, 0.30, 0.016, 0.034, CLOTH2)
patch(0.30, 0.52, 0.020, 0.028, rgb(0x6d5a48))


# ---------------------------------------------------------------- the fins
# A wasp's wing stood on end: dark skin scalloped between its veins, with an
# armoured leading edge. Root, rake and height are the old fin's.
FZ, FH = (0.79 - 0.5) * LONG - 0.4, 1.75
TAIL = girth(0.79)


def fin(m):
    """Stands along +y from its root, leading edge toward -z."""
    veins = (0.0, 0.3, 0.55, 0.78, 1.0)

    def at(t):
        k = max(i for i in range(4) if veins[i] <= t + 1e-9) if t < 1 else 3
        bite = math.sin((t - veins[k]) / (veins[k + 1] - veins[k]) * math.pi) * lerp(0.26, 0.12, t)
        return t * FH, 1.6 * t ** 0.9, lerp(2.5, 2.86, t), bite, lerp(0.20, 0.06, t)
    ts = sorted({lerp(a, b, i / 2) for a, b in zip(veins, veins[1:]) for i in range(2)} | {1.0})
    skin, lead = [], []
    for t in ts:
        y, z, e, bite, th = at(t)
        e -= bite
        skin.append([V(h * th / 2, y, lerp(z, e, f)) for f, h in ((0.05, 0.6), (0.45, 1), (1, 0.2), (1, -0.2), (0.45, -1), (0.05, -0.6))])
        w = lerp(0.46, 0.24, t)
        lead.append([V(h * (th + 0.09) / 2, y, z + f * w) for f, h in ((0, 0), (0.35, 0.9), (1, 0.8), (1, -0.8), (0.35, -0.9))])
    M.add(solid(skin), 'body', 'frame', lambda p: mix(rgb(0x3a2850), rgb(0x8458a4), ramp(p.y, 0.3, 1.7)), m, both=True, local=True)
    M.add(solid(lead), 'body', 'shell', VIOLET, m, both=True)
    for t in veins[1:-1]:
        y, z, e, _, th = at(t)
        M.add(tube([V(0, y, z + 0.1), V(0, y + 0.02, lerp(z, e, 0.45)), V(0, y + 0.05, lerp(z, e, 0.8)), V(0, y + 0.07, e + 0.05)], [th / 2 + 0.03, th / 2 + 0.035, th / 2 + 0.02, 0.012], 4, flat=0.8), 'body', 'shell', VIOLET_D, m, both=True)
    y, z, e, _, th = at(1)
    M.add(tube([V(0, y, z), V(0, y + 0.05, z + 0.4), V(0, y + 0.03, e), V(0, y - 0.03, e + 0.4)], [0.04, 0.075, 0.06, 0.004], 7), 'body', 'shell', BONE, m, both=True)


fin(place(BX, BY + TAIL * SQUASH - 0.15, FZ))
fin(place(BX + TAIL - 0.15, BY, FZ, rz=-math.pi / 2))
# The bracing between a fin and the hoop ahead of it.
for v, tip in ((0.0, V(BX, BY + TAIL * SQUASH - 0.15 + 1.15, FZ + 1.2)), (0.25, V(BX + TAIL - 0.15 + 1.15, BY, FZ + 1.2))):
    for dv in (-0.10, 0.10):
        M.add(tube([bag(0.74, v + dv), tip], 0.02, 3, caps=False), 'body', 'frame', IRON_D, both=True)

# ---------------------------------------------------------------- between the bags
# A walkway along the top, in the valley, on frames that hold the two apart.
DECK = 5.02
for i in range(5):
    z = -4.6 + i * 2.1
    r = girth(at_z(z)) / FAT
    reach = BX - FAT * r * math.sqrt(max(0, 1 - ((DECK - 0.12 - BY) / (FAT * SQUASH * r)) ** 2)) if r * FAT * SQUASH > DECK - 0.12 - BY else 1.3
    M.add(box(reach * 2 + 0.1, 0.12, 0.14, 0.02), 'body', 'frame', IRON, place(0, DECK - 0.14, z))
    M.add(tube([V(-reach * 0.55, DECK - 0.16, z), V(0, 3.75, z), V(reach * 0.55, DECK - 0.16, z)], 0.05, 6), 'body', 'frame', IRON)
    M.add(tube([V(0.26, 3.72, z), V(-0.26, 3.72, z)], 0.07, 6), 'body', 'frame', STEEL)
for s in (-1, 1):
    M.add(box(0.09, 0.11, 8.9, 0.02), 'body', 'frame', IRON, place(s * 0.36, DECK - 0.03, -0.4))
    rail = [V(s * 0.46, DECK + 0.52, -4.7 + i * 1.72) for i in range(6)]
    M.add(tube(rail, 0.022, 4), 'body', 'frame', ROPE)
    for q in rail:
        M.add(tube([q - V(0, 0.56, 0), q + V(0, 0.03, 0)], 0.028, 4, caps=False), 'body', 'frame', IRON)
for i in range(18):
    M.add(box(0.86 + M.rng.uniform(-0.05, 0.05), 0.045, 0.42), 'body', 'frame', WOOD, place(M.rng.uniform(-0.02, 0.02), DECK + 0.05, -4.62 + i * 0.495, ry=M.rng.uniform(-0.03, 0.03)), vary=0.3)
# Gas mains along it, and a valve with a wheel on each bag.
for s, r in ((-1, 0.075), (1, 0.055)):
    M.add(tube([V(s * 0.6, DECK - 0.02, -4.4), V(s * 0.6, DECK - 0.02, 3.6), V(s * 0.45, 4.5, 4.3), V(s * 0.2, 3.3, 4.6), V(s * 0.2, 0.2, 4.9)], r, 7), 'body', 'frame', shade(GOLD, 0.45) if s > 0 else STEEL)
for u in (0.284, 0.534):
    p = bag(u, -0.115) + V(-0.03, 0.03, 0)
    m = aim(p, p - bag.centre(p))
    M.add(lathe([(-0.05, 0.24), (0.06, 0.22), (0.07, 0.10), (0.20, 0.10), (0.22, 0.0)], 9), 'body', 'frame', STEEL, m, closed=False, both=True)
    M.add(tube([m @ V(math.cos(a) * 0.17, math.sin(a) * 0.17, 0.27) for a in (i / 9 * TAU for i in range(9))], 0.024, 4, close=True), 'body', 'shell', GOLD, both=True)
    M.add(tube([m @ V(-0.17, 0, 0.27), m @ V(0.17, 0, 0.27)], 0.016, 4), 'body', 'shell', GOLD, both=True)

# ================================================================ THE HOPPER
TOPW, TOPL, BOTW, BOTL, DEEP, TOP, HZ = 4.8, 8.8, 2.8, 7.0, 2.65, 0.35, -0.8


def side(u, v):
    """Starboard wall. u bow to stern, v rim to floor."""
    return V(lerp(TOPW, BOTW, v) / 2, TOP - DEEP * v, HZ + (u - 0.5) * lerp(TOPL, BOTL, v))


def bow(u, v):
    return V((u - 0.5) * lerp(TOPW, BOTW, v), TOP - DEEP * v, HZ - lerp(TOPL, BOTL, v) / 2)


def stern(u, v):
    return V((u - 0.5) * lerp(TOPW, BOTW, v), TOP - DEEP * v, HZ + lerp(TOPL, BOTL, v) / 2)


side.centre = lambda p: V(p.x - 1, p.y + 0.378, p.z)
bow.centre = lambda p: V(p.x, p.y + 0.34, p.z + 1)
stern.centre = lambda p: V(p.x, p.y + 0.34, p.z - 1)

ring = lambda w, l, y: [V(x * w / 2, y, HZ + z * l / 2) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
pts, faces = solid([ring(BOTW, BOTL, TOP - DEEP), ring(TOPW, TOPL, TOP - 0.02)])
# Open on top, where the cargo is, so the last face of it is left off.
M.add((pts, faces[:-1]), 'body', 'frame', IRON_D)

# The inside: slope sheets down to a trough, worn bright by the ore, with
# wear bars across them. The floor is well down in shadow when it is empty.
IN = TOPW / 2 - 0.16
for s in (-1, 1):
    rows = [[V(s * x, y, z) for z in (HZ + (i / 8 - 0.5) * (TOPL - 0.3) for i in range(9))] for x, y in ((IN, TOP + 0.14), (IN - 0.07, 0.0), (1.45, -0.30), (0.42, -0.72), (0.40, -1.05), (0, -1.05))]
    # Drawn on the side the sky is.
    M.add(grid(rows, flip=s > 0), 'body', 'frame', lambda p: BLACK if p.y < -0.9 else mix(IRON, shade(STEEL, 0.7), 0.5 + noise.noise(p * 1.7)), closed=False)
    for i in range(9):
        z = HZ - 3.9 + i * 0.975
        M.add(tube([V(s * 2.1, 0.02, z), V(s * 1.45, -0.27, z), V(s * 0.42, -0.69, z)], 0.045, 3), 'body', 'frame', STEEL, closed=True)
for s in (-1, 1):
    z = HZ + s * (TOPL / 2 - 0.15)
    pts = [V(-IN, TOP + 0.14, z), V(IN, TOP + 0.14, z), V(IN, -1.05, z), V(-IN, -1.05, z)]
    M.add((pts, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)]), 'body', 'frame', shade(IRON, 0.8), closed=False)
for i in range(7):
    M.add(box(0.86, 0.07, 0.10), 'body', 'frame', STEEL, place(0, -0.74, HZ - 3.6 + i * 1.2))
crumb = random.Random(9)
for i in range(13):
    x = crumb.uniform(-1.9, 1.9)
    y = -0.70 + max(0, abs(x) - 0.42) * 0.41
    pts, faces, _ = ball(crumb.uniform(0.09, 0.22), 5, 3)
    M.add(([p * crumb.uniform(0.7, 1.3) for p in pts], faces), 'body', 'frame', shade(crumb.choice((DUST, RUST, rgb(0x59663a), rgb(0x44506e))), crumb.uniform(0.6, 1.2)),
          place(x, y + 0.05, HZ + crumb.uniform(-3.9, 3.9), rx=i, ry=i * 2))

# Frames down the walls, and two courses of plate between, the upper lapped
# over the lower. One is off somebody else's ship.
RIBS = (-4.7, -2.1, 0.5, 3.1)


def wall_u(z, v):
    return (z - HZ) / lerp(TOPL, BOTL, v) + 0.5


def bay(z0, z1):
    """A piece of the side wall between two upright frames, which do not splay."""
    def at(u, v):
        return side(wall_u(lerp(z0, z1, u), v), v)
    at.centre = side.centre
    return at


for i, (z0, z1) in enumerate(((-4.56, -2.24), (-1.96, 0.36), (0.64, 2.96))):
    b = bay(z0, z1)
    for v0, v1, c, lift in ((0.47, 0.965, COURSE, 0.05), (0.075, 0.51, VIOLET, 0.07)):
        s = lapped(b, v0, v1, 0.06, 'v')
        paint = shade(c, (0.85, 1.08, 0.94)[i])
        M.add(panel(s, 0, 1, v0, v1, 2, 2, lift, drop=0.03, dome=0.035, rim=0.03), 'body', 'shell', TEAL if (i == 2 and c is COURSE) else paint, both=True, edge=LILAC)
        for k in range(5):
            for v in (v0 + 0.06,):
                p = s((k + 0.5) / 5, v) + V(0.94, -0.35, 0) * (lift + 0.012)
                for sd in (-1, 1):
                    M.add(lathe([(0, 0.045), (0.032, 0)], 6), 'body', 'frame', STEEL, aim(V(sd * p.x, p.y, p.z), (sd * 0.94, -0.35, 0)), closed=False)
lean = math.atan2((TOPW - BOTW) / 2, DEEP)
for z in RIBS:
    m = place(1.9 + 0.09, TOP - DEEP / 2, z, rz=-lean)
    M.add(box(0.14, DEEP + 0.15, 0.10), 'body', 'frame', IRON_D, m, both=True)
    M.add(box(0.07, DEEP + 0.2, 0.30), 'body', 'frame', IRON, place(1.9 + 0.19, TOP - DEEP / 2 - 0.02, z, rz=-lean), both=True)
    M.add(box(0.36, 0.34, 0.16), 'body', 'frame', IRON, place(1.35, TOP - DEEP - 0.02, z, rz=-lean), both=True)
# Corner posts, and the ends.
for s, end in ((-1, bow), (1, stern)):
    zt, zb = HZ + s * TOPL / 2, HZ + s * BOTL / 2
    M.add(tube([V(TOPW / 2 - 0.02, TOP, zt), V(BOTW / 2, TOP - DEEP - 0.02, zb)], 0.15, 6), 'body', 'frame', IRON, both=True)
    for k in range(2):
        for v0, v1, c, lift in ((0.47, 0.96, COURSE, 0.04), (0.08, 0.51, VIOLET, 0.06)):
            M.add(panel(lapped(end, v0, v1, 0.05, 'v'), 0.045 + k * 0.46, 0.045 + k * 0.46 + 0.45, v0, v1, 1, 2, lift, drop=0.03, dome=0.03, rim=0.03), 'body', 'shell', shade(c, 0.86 + 0.1 * (k % 2)), edge=LILAC)

# The rim: a gold box beam, rubbed at the edges, in black chevrons at the bow.
for s in (-1, 1):
    M.add(box(0.32, 0.34, TOPL + 0.34, 0.05, worn=True), 'body', 'shell', GOLD, place(s * TOPW / 2, TOP, HZ), edge=BRIGHT)
    M.add(box(TOPW + 0.34, 0.34, 0.32, 0.05, worn=True), 'body', 'shell', GOLD, place(0, TOP, HZ + s * TOPL / 2), edge=BRIGHT)
for k in range(6):
    x = -2.1 + k * 0.84
    pts = [V(x + dx, TOP + y, HZ - TOPL / 2 - 0.166) for dx, y in ((-0.02, -0.12), (0.22, -0.12), (0.04, 0.12), (-0.20, 0.12))]
    M.add((pts, [(3, 2, 1, 0)]), 'body', 'shell', shade(IRON_D, 0.6), closed=False, flat=True)
for s in (-1, 1):
    for z in [-4.95 + k * 0.42 for k in range(3)] + [3.4 - k * 0.42 for k in range(3)]:
        pts = [V(s * (TOPW / 2 + 0.166), TOP + y, z + dz) for dz, y in ((-0.02, -0.12), (0.22, -0.12), (0.04, 0.12), (-0.20, 0.12))]
        M.add((pts, [(0, 1, 2, 3)[::-s]]), 'body', 'shell', shade(IRON_D, 0.6), closed=False, flat=True)
# Teeth along the front of it. Whose barge it is.
for i in range(5):
    x = (i - 2) * 0.95
    root = V(x, TOP - 0.02, HZ - TOPL / 2 - 0.1)
    path = curve([root, root + V(0, -0.10, -0.38), root + V(0, -0.32, -0.72), root + V(0, -0.66, -0.93)], 6)
    M.add(tube(path, [0.17, 0.18, 0.16, 0.125, 0.075, 0.004], 6), 'body', 'shell', lambda p: mix(GOLD, BONE, 0.8 * ramp(p.z, -5.75, -6.15)))
    M.add(lathe([(-0.09, 0.19), (0.06, 0.24), (0.10, 0.14)], 8), 'body', 'frame', IRON, aim(root + V(0, 0, -0.08), (0, -0.2, -1)), closed=False)

# ---------------------------------------------------------------- what the bags hang it from
for z in RIBS:
    u = at_z(z)
    foot, low = V(TOPW / 2, TOP + 0.15, z), BY - girth(u) * SQUASH
    # A cradle round the underside, and one stout post to it.
    M.add(panel(bag, u - 0.010, u + 0.010, 0.36, 0.64, 1, 4, 0.05, drop=0.03), 'body', 'frame', IRON, both=True)
    head = V(BX, low - 0.02, z)
    M.add(tube([foot, foot.lerp(head, 0.5), head], [0.10, 0.085, 0.10], 7, caps=False), 'body', 'frame', IRON, both=True)
    M.add(lathe([(0, 0.21), (0.06, 0.20), (0.22, 0.11)], 7), 'body', 'frame', STEEL, aim(foot, (0, 1, 0)), closed=False, both=True)
    for dv in (0.09, -0.09):
        M.add(tube([0.6 * (head - foot) + foot, bag(u, 0.5 + dv)], 0.045, 4, caps=False), 'body', 'frame', IRON, both=True)
    # And a tie across from cradle to cradle over the heap.
    p = bag(u, 0.62)
    M.add(tube([V(-p.x, p.y, z), V(p.x, p.y, z)], 0.055, 5, caps=False), 'body', 'frame', IRON)
for a, b in ((-4.7, -2.1), (0.5, 3.1)):
    for z0, z1 in ((a, b), (b, a)):
        u = at_z(z1)
        M.add(tube([V(TOPW / 2, TOP + 0.2, z0), V(BX, BY - girth(u) * SQUASH, z1)], 0.024, 3, caps=False), 'body', 'frame', ROPE, both=True)
# Falls from the strake to the rim, with a bottle screw in each.
for z in (-3.4, -0.8, 1.8):
    u = at_z(z)
    a, b = bag(u, 0.372), V(TOPW / 2 + 0.06, TOP + 0.16, z)
    M.add(tube([a, b], 0.026, 3, caps=False), 'body', 'frame', ROPE, both=True)
    M.add(tube([a.lerp(b, 0.72), a.lerp(b, 0.9)], 0.05, 6), 'body', 'frame', STEEL, both=True)

# ================================================================ THE KEEL AND THE BELLY
KY = TOP - DEEP - 0.3
for y in (0.26, -0.26):
    M.add(box(0.84, 0.08, 17, 0.02), 'body', 'frame', shade(IRON, 0.6), place(0, KY + y, 0.3))
M.add(box(0.46, 0.5, 16.8), 'body', 'frame', IRON_D, place(0, KY, 0.3))
for i in range(13):
    z = -7.9 + i * 1.365
    M.add(box(0.17, 0.46, 0.07), 'body', 'frame', IRON, place(0.31, KY, z), both=True)
    if i < 12:
        M.add(lathe([(0.045, 0.19), (0.004, 0.13), (0.004, 0.0)], 8), 'body', 'frame', lambda p: BLACK if math.hypot(p.x, p.y) < 0.14 else shade(IRON, 1.3),
              aim(V(0.231, KY, z + 0.683), (1, 0, 0)), closed=False, local=True, both=True)
# The doors it is emptied by, three a side, each with its hinge and its ram.
for i, (z0, z1) in enumerate(((-4.0, -2.3), (-1.9, 0.3), (0.7, 2.4))):
    z, l = (z0 + z1) / 2, z1 - z0
    M.add(box(0.86, 0.09, l, 0.03), 'body', 'shell', shade(VIOLET_D, 1.0 + 0.2 * (i % 2)), place(0.90, TOP - DEEP - 0.05, z), both=True)
    M.add(tube([V(1.36, TOP - DEEP - 0.07, z0 + 0.05), V(1.36, TOP - DEEP - 0.07, z1 - 0.05)], 0.06, 6), 'body', 'frame', STEEL, both=True)
    M.add(tube([V(0.42, KY + 0.02, z), V(0.72, KY + 0.10, z)], 0.075, 7), 'body', 'frame', IRON, both=True)
    M.add(tube([V(0.70, KY + 0.10, z), V(1.06, KY + 0.20, z)], 0.04, 6), 'body', 'frame', rgb(0xb4bcd8), both=True)
    M.add(box(0.16, 0.12, 0.2), 'body', 'frame', IRON, place(1.08, KY + 0.21, z), both=True)
    for dz in (-0.32, 0.32):
        M.add(box(0.8, 0.05, 0.10), 'body', 'frame', IRON, place(0.90, TOP - DEEP - 0.115, z + dz * l), both=True)

# ================================================================ THE BEAK
# The stinger's nose again, four times the size and made for shoving.
BEAK = [(-4.2, 1.72, 1.02, 1.10, -0.98), (-5.1, 1.62, 1.00, 1.06, -0.98), (-6.0, 1.30, 0.86, 0.92, -1.00), (-6.9, 0.86, 0.62, 0.68, -1.04), (-7.6, 0.46, 0.38, 0.42, -1.10), (-7.95, 0.22, 0.20, 0.22, -1.15)]


def beak(u, v):
    x = min(max(u, 0), 0.99999) * (len(BEAK) - 1)
    k = int(x)
    z, w, up, dn, y = (lerp(a, b, x - k) for a, b in zip(BEAK[k], BEAK[k + 1]))
    s, c, e = math.sin(v * TAU), math.cos(v * TAU), 2 / 2.7
    return V(math.copysign(abs(s) ** e, s) * w, y + math.copysign(abs(c) ** e, c) * (up if c > 0 else dn), z)


beak.centre = lambda p: V(0, -1.02, p.z)
M.add(solid([[beak(i / 5, j / 16) for j in range(16)] for i in range(6)]), 'body', 'frame', IRON_D)
for i, (u0, u1) in enumerate(((0.80, 0.99), (0.60, 0.83), (0.40, 0.63), (0.19, 0.43))):
    s = lapped(beak, u1, u0, 0.09)
    for v0, v1, c in ((-0.13, 0.13, VIOLET), (0.145, 0.365, PLUM), (-0.365, -0.145, PLUM)):
        M.add(panel(s, u0, u1, v0, v1, 1, 3, 0.05, drop=0.06, rim=0.03), 'body', 'shell', shade(c, 1.0 if i % 2 else 0.8), edge=LILAC)
    M.add(panel(s, u0 + 0.004, u0 + 0.026, -0.36, 0.36, 1, 12, 0.066, drop=0.05), 'body', 'shell', trim)
for u in (0.25, 0.42, 0.59, 0.76):
    M.add(panel(beak, u, u + 0.05, 0.39, 0.61, 1, 5, 0.07), 'body', 'frame', IRON)
# The point of it, shod in steel.
M.add(lathe([(-8.42, 0.0), (-8.36, 0.07), (-8.10, 0.20), (-7.86, 0.30), (-7.72, 0.36), (-7.66, 0.30)], 14), 'body', 'frame', lambda p: mix(STEEL, BONE, ramp(p.z, -8.1, -8.4)), place(0, -1.14, 0, s=(1.15, 1, 1)), closed=False)
# Tusks either side, out of sockets in its cheeks.
hook = curve([V(1.30, -1.25, -5.95), V(1.62, -1.45, -6.7), V(1.42, -1.50, -7.6), V(0.72, -1.38, -8.35)], 10)
M.add(tube(hook, [0.19, 0.21, 0.21, 0.20, 0.18, 0.155, 0.125, 0.09, 0.05, 0.004], 7, flat=0.8), 'body', 'shell', lambda p: mix(BONE, rgb(0x6b5a3c), ramp(p.z, -7.6, -8.4) * 0.6 + ramp(p.z, -6.5, -6.1) * 0.5), both=True)
M.add(lathe([(-0.30, 0.20), (-0.20, 0.31), (0.12, 0.32), (0.19, 0.18)], 10), 'body', 'frame', IRON, aim(hook[1], hook[2] - hook[0]), closed=False, both=True)
# Its feet on the keel.
for z in (-7.0, -5.6):
    M.add(box(0.5, 0.75, 0.22, 0.03), 'body', 'frame', IRON, place(0, KY + 0.6, z))

# ================================================================ THE WHEELHOUSE
WY, WZ = -0.9, 5.4


def plan(w, l, c, y):
    """A box seen from above with its corners cut off, going round from the bow."""
    return [V(x, y, WZ + z) for x, z in ((-w + c, -l), (w - c, -l), (w, -l + c), (w, l - c), (w - c, l), (-w + c, l), (-w, l - c), (-w, -l + c))]


SILL, HEAD = WY + 0.20, WY + 0.72
M.add(solid([plan(w, l, c, y) for y, w, l, c in ((WY - 1.08, 0.98, 1.0, 0.35), (WY - 0.9, 1.20, 1.20, 0.42), (SILL - 0.10, 1.28, 1.28, 0.45), (SILL - 0.02, 1.36, 1.36, 0.48), (SILL, 1.22, 1.22, 0.43),
                                                 (HEAD, 1.14, 1.14, 0.40))]), 'body', 'frame', IRON_D)
# Its lit windows, all the way round but where the boom goes in.
for k in range(8):
    lo, hi = plan(1.22, 1.22, 0.43, SILL), plan(1.14, 1.14, 0.40, HEAD)
    a, b, c, d = lo[k], lo[(k + 1) % 8], hi[(k + 1) % 8], hi[k]
    n = (b - a).cross(d - a).normalized()
    if n.dot((a + b) / 2 - V(0, a.y, WZ)) < 0:
        n = -n
    panes = 3 if k % 2 == 0 else 1
    for i in range(panes):
        if k == 4 and i == 1:
            continue
        f0, f1 = (i + 0.07) / panes, (i + 0.93) / panes
        if panes == 1:
            f0, f1 = 0.14, 0.86
        rows = [[a.lerp(b, f).lerp(d.lerp(c, f), t) + n * 0.02 for f in (f0, (f0 + f1) / 2, f1)] for t in (0.08, 0.40, 0.90)]
        # A lamp on the console, and the dark of the cabin over it. One pane in
        # four has nothing lit behind it.
        lit = 0.22 if (k * 3 + i) % 4 == 1 else 1.0
        M.add(grid(rows, flip=True), 'body', 'glow', lambda p, lit=lit: shade(mix(rgb(0xffc46a), shade(PANE, 0.38), ramp(p.y, SILL + 0.02, SILL + 0.36)), lit), closed=False, flat=True)
    for i in range(panes + 1):
        p, q = a.lerp(b, i / panes), d.lerp(c, i / panes)
        M.add(tube([p + n * 0.02, q + n * 0.02], 0.045, 3, caps=False), 'body', 'frame', IRON)
# Plates below the windows, and a roof of them above, lapped fore and aft.


def flank(u, v):
    """Right round it under the sill, u round and v down."""
    x = (u % 1) * 8
    k = int(x)
    top, low = plan(1.285, 1.285, 0.45, SILL - 0.10), plan(1.20, 1.20, 0.42, WY - 0.9)
    return top[k].lerp(top[(k + 1) % 8], x - k).lerp(low[k].lerp(low[(k + 1) % 8], x - k), v)


flank.centre = lambda p: V(0, p.y, WZ)
for k in range(8):
    wide = k % 2 == 0
    M.add(panel(flank, (k + 0.05) / 8, (k + 0.95) / 8, 0.04, 0.94, 1, 1, 0.05, drop=0.02, rim=0.05), 'body', 'shell', VIOLET if wide else VIOLET_D, edge=LILAC)
M.add(solid([plan(w, l, c, y) for y, w, l, c in ((HEAD - 0.02, 1.30, 1.34, 0.46), (HEAD + 0.03, 1.46, 1.52, 0.52), (HEAD + 0.12, 1.46, 1.52, 0.52), (HEAD + 0.17, 1.38, 1.42, 0.49))]), 'body', 'shell', shade(GOLD, 0.92))


def roof(u, v):
    x, z = lerp(-1.36, 1.36, v), WZ + lerp(-1.40, 1.40, u)
    return V(x, HEAD + 0.15 + 0.30 * (1 - abs(x / 1.36) ** 2.2) * (1 - 0.5 * abs(u * 2 - 1) ** 3), z)


roof.centre = lambda p: V(0, HEAD - 3, WZ)
for i, (u0, u1) in enumerate(((0.63, 0.99), (0.32, 0.67), (0.01, 0.36))):
    M.add(panel(lapped(roof, u0, u1, 0.05), u0, u1, 0.03, 0.97, 1, 6, 0.03, drop=0.10, rim=0.03), 'body', 'shell', shade(VIOLET, 1.0 - 0.14 * (i % 2)), edge=LILAC)
# The funnel, laid back, banded in gold, with its stays, and a cowl beside it.
m = Matrix.Translation((0.7, 0.6, 6.1)) @ Matrix.Rotation(0.3 - math.pi / 2, 4, 'X')
M.add(lathe([(-0.72, 0.40), (-0.60, 0.40), (-0.55, 0.30), (0.55, 0.255), (0.58, 0.31), (0.80, 0.33), (0.78, 0.25), (0.2, 0.2), (0.2, 0.0)], 12), 'body', 'frame',
      lambda p: BLACK if p.z < 0.75 and p.z > 0.1 and math.hypot(p.x, p.y) < 0.22 else mix(IRON, SOOT, ramp(p.z, 0.0, 0.8) * 0.8), m, closed=False, local=True)
M.add(lathe([(0.12, 0.27), (0.13, 0.31), (0.30, 0.30), (0.31, 0.26)], 14), 'body', 'shell', GOLD, m, closed=False)
for dx, dz in ((-0.75, 0.1), (0.35, -0.55), (0.35, 0.6)):
    M.add(tube([m @ V(0, 0, 0.42), V(0.7 + dx, HEAD + 0.25, 6.1 + dz)], 0.016, 4), 'body', 'frame', IRON_D)
cowl = curve([V(-0.72, 0.1, 5.9), V(-0.72, 0.52, 5.9), V(-0.72, 0.72, 5.78), V(-0.72, 0.76, 5.52)], 7)
M.add(tube(cowl, [0.13, 0.13, 0.135, 0.15, 0.17, 0.21, 0.25], 10, caps=False), 'body', 'frame', STEEL)
M.add(lathe([(0, 0.25), (0.02, 0.27), (0.05, 0.25), (0.02, 0.21), (-0.12, 0.14), (-0.12, 0.0)], 10), 'body', 'frame', lambda p: BLACK if math.hypot(p.x, p.y) < 0.15 else STEEL, aim(cowl[-1], cowl[-1] - cowl[-2]), closed=False, local=True)
# A rail round the after end of the roof, and rungs up its side.
rail = [V(-1.25, 0.42, 5.0), V(-1.25, 0.42, 6.35), V(-0.95, 0.42, 6.72), V(0.95, 0.42, 6.72), V(1.25, 0.42, 6.35), V(1.25, 0.42, 5.0)]
M.add(tube(rail, 0.022, 5), 'body', 'frame', STEEL)
for q in rail:
    M.add(tube([q - V(0, 0.45, 0), q], 0.022, 5), 'body', 'frame', STEEL)
# The neck between it and the hopper, with the pipes that feed the engines.
M.add(box(1.7, 1.5, 1.7, 0.06), 'body', 'frame', IRON_D, place(0, -1.15, 3.6))
for s in (-1, 1):
    for x, y, r in ((0.95, -0.55, 0.10), (0.98, -0.85, 0.07), (0.95, -1.1, 0.07)):
        M.add(tube([V(s * x, y, 2.9), V(s * x, y, 4.4)], r, 7), 'body', 'frame', RUST if r > 0.08 else IRON)
        M.add(lathe([(-0.05, r), (-0.05, r + 0.045), (0.05, r + 0.045), (0.05, r)], 6), 'body', 'frame', STEEL, place(s * x, y, 3.85), closed=False)
for z in (4.6, 6.1):
    M.add(box(1.3, 0.5, 0.3, 0.03), 'body', 'frame', IRON, place(0, KY + 0.48, z))

# ================================================================ WHAT CARRIES THE ENGINES
_, STAR, MAIN = (V(p['x'], p['y'], p['z']) for p in B['pods'])
HUB = 1.06                      # how far aft of an engine's middle it is held
# A pylon out to each quarter engine: a blade with an armoured edge.
root, tip = V(0.30, KY + 0.02, STAR.z - 0.35), STAR + V(-0.45, 0.0, HUB - 0.42)
span = (tip - root).normalized()
flat = span.cross(AFT).normalized()
if flat.y < 0:
    flat = -flat
AERO = ((0, 0.0), (0.10, 0.7), (0.35, 1.0), (0.7, 0.75), (1.0, 0.15))
M.add(loft([(root.lerp(tip, t), lerp(1.75, 0.78, t ** 0.8), lerp(0.42, 0.26, t)) for t in (0, 0.33, 0.66, 1)], AFT, flat, AERO), 'body', 'shell', lambda p: shade(PLUM, 0.75 + 0.45 * ramp(p.x, 0.8, 4.0)), both=True)
M.add(loft([(root.lerp(tip, t) - AFT * 0.06, lerp(0.42, 0.24, t), lerp(0.42, 0.28, t) + 0.05) for t in (0.10, 0.5, 0.97)], AFT, flat, ((0, 0.0), (0.3, 0.7), (0.8, 1.0), (1.0, 0.9))), 'body', 'shell', VIOLET, both=True)
for t in (0.27, 0.52, 0.77):
    p, c, th = root.lerp(tip, t), lerp(1.75, 0.78, t ** 0.8), lerp(0.42, 0.26, t) + 0.05
    M.add(loft([(p - span * 0.05, c, th), (p + span * 0.05, c, th)], AFT, flat, AERO), 'body', 'frame', IRON, both=True)
M.add(tube([V(1.62, -1.65, STAR.z + 0.35), STAR + V(-0.50, 0.34, HUB)], 0.055, 6), 'body', 'frame', STEEL, both=True)
M.add(tube(curve([V(0.95, -1.1, 4.3), V(1.6, -1.9, 4.45), V(3.0, -3.0, 4.2), STAR + V(-0.36, 0.42, HUB + 0.14)], 9), 0.06, 6), 'body', 'frame', RUST, both=True)
# The boom out to the main drive: four rails, its shaft down the middle.
ZA, ZB = 6.5, MAIN.z + HUB - 0.1
corner = lambda t, sx, sy: V(sx * lerp(0.44, 0.40, t), MAIN.y + sy * lerp(0.42, 0.40, t), lerp(ZA, 8.35, t))
M.add(box(1.2, 1.15, 0.22, 0.05), 'body', 'frame', IRON, place(0, MAIN.y, 6.62))
for sx in (-1, 1):
    for sy in (-1, 1):
        a, b = corner(0, sx, sy), corner(1, sx, sy)
        M.add(tube([a, b], 0.07, 6), 'body', 'frame', IRON)
    for t0, t1 in ((0.05, 0.5), (0.5, 0.95)):
        M.add(tube([corner(t0, sx, -1), corner(t1, sx, 1)], 0.035, 5), 'body', 'frame', STEEL)
        M.add(tube([corner(t0, sx, 1), corner(t1, sx, -1)], 0.035, 5), 'body', 'frame', STEEL)
        M.add(tube([corner(t0, -1, sx), corner(t1, 1, sx)], 0.035, 5), 'body', 'frame', STEEL)
M.add(tube([V(0, MAIN.y, 6.6), V(0, MAIN.y, 8.38)], 0.12, 8), 'body', 'frame', STEEL)
for z in (7.05, 7.6):
    M.add(lathe([(-0.08, 0.12), (-0.07, 0.21), (0.07, 0.21), (0.08, 0.12)], 10), 'body', 'frame', IRON, place(0, MAIN.y, z), closed=False)
M.add(lathe([(-0.10, 0.0), (-0.10, 0.62), (0.02, 0.66), (0.08, 0.60), (0.03, 0.42), (0.03, 0.0)], 16), 'body', 'frame', IRON, place(0, MAIN.y, 8.34), closed=False)
# And the arm up from the end of the keel that takes its thrust, round behind.
arm = curve([V(0, KY + 0.1, 8.2), V(0, KY + 0.35, 9.5), V(0, MAIN.y - 1.5, ZB + 0.1), V(0, MAIN.y - 0.55, ZB + 0.12)], 9)
M.add(tube(arm, [0.11, 0.17, 0.20, 0.21, 0.20, 0.19, 0.18, 0.17, 0.16], 8), 'body', 'shell', PLUM)
for k in (2, 5):
    M.add(lathe([(-0.08, 0.2), (-0.07, 0.28), (0.07, 0.28), (0.08, 0.2)], 10), 'body', 'frame', IRON, aim(arm[k], arm[k + 1] - arm[k - 1]), closed=False)

# ================================================================ THE GUN
T = V(*(B['turret'][k] for k in 'xyz'))
EYE = T + V(0, -0.15, -0.35)
M.add(lathe([(0.0, 0.70), (0.10, 0.78), (0.22, 0.78), (0.26, 0.66), (0.62, 0.62)], 18), 'body', 'frame', IRON, aim(V(0, KY - 0.24, T.z), (0, -1, 0)), closed=False)
for k in range(12):
    a = k / 12 * TAU
    M.add(box(0.12, 0.10, 0.09), 'body', 'frame', STEEL, place(math.cos(a) * 0.79, KY - 0.40, T.z + math.sin(a) * 0.79, ry=-a))
# Its head: a cup for the eye, and plates lapped over the top and sides of it.
M.add(lathe([(0.0, 0.0), (-0.02, 0.36), (-0.42, 0.52), (-0.50, 0.54), (-0.52, 0.60), (-0.46, 0.64), (0.0, 0.62), (0.42, 0.48), (0.56, 0.0)], 20), 'body', 'frame',
      lambda p: BLACK if math.hypot(p.x, p.y) < 0.53 and p.z < 0.1 else IRON, place(0, EYE.y, T.z + 0.22), closed=False, local=True)


def hood(u, v):
    a, r = v * TAU, lerp(0.70, 0.58, u ** 2)
    return V(math.sin(a) * r, EYE.y + math.cos(a) * r, T.z + 0.34 - u * 0.78)


hood.centre = lambda p: V(0, EYE.y, p.z)
for k in range(5):
    v = -0.30 + k * 0.12
    M.add(panel(hood, 0.0, 1.0 - 0.10 * abs(k - 2), v - 0.006, v + 0.126, 2, 2, 0.03 + 0.03 * (k % 2), drop=0.05, dome=0.015), 'body', 'shell', VIOLET if k % 2 else VIOLET_D)
for s in (-1, 1):
    m = place(s * 0.80, T.y + 0.05, 0)
    M.add(lathe([(T.z - 1.05, 0.0), (T.z - 1.05, 0.055), (T.z - 1.40, 0.06), (T.z - 1.42, 0.10), (T.z - 1.38, 0.115), (T.z - 1.08, 0.115), (T.z - 1.05, 0.075), (T.z - 0.45, 0.08), (T.z - 0.42, 0.14), (T.z + 0.35, 0.15), (T.z + 0.42, 0.0)], 8),
          'body', 'frame', lambda p: BLACK if p.z < T.z - 1.0 and math.hypot(p.x, p.y) < 1e-3 else shade(IRON, 1.1), m, closed=False, local=True)
    for z in (-0.62, -0.84):
        M.add(lathe([(z - 0.06, 0.075), (z - 0.04, 0.115), (z + 0.04, 0.115), (z + 0.06, 0.075)], 8), 'body', 'frame', STEEL, m @ place(0, 0, T.z), closed=False)
    M.add(box(0.30, 0.16, 0.40, 0.03), 'body', 'frame', IRON, place(s * 0.66, T.y + 0.05, T.z + 0.12))
    belt = curve([V(s * 0.45, KY - 0.2, T.z + 0.95), V(s * 0.85, KY - 0.55, T.z + 0.85), V(s * 0.95, T.y - 0.15, T.z + 0.50), V(s * 0.82, T.y + 0.02, T.z + 0.25)], 9)
    M.add(tube(belt, 0.085, 5, flat=0.6), 'body', 'frame', lambda p: GOLD if int(p.z * 14) % 2 else shade(IRON, 0.8))

# ================================================================ AN ENGINE
# A claw shut round a lit egg. Built about its middle. The claw comes from
# behind and its points do not meet, so the light can be seen from anywhere.
R = 1.15
CLAW = [(0.50, 1.02), (0.98, 0.92), (1.30, 0.42), (1.36, -0.12), (1.16, -0.72), (0.82, -1.12), (0.50, -1.36)]
GRIP = [0.115, 0.12, 0.112, 0.10, 0.082, 0.062, 0.04, 0.004]


def talon(node, k, bend=0.0, reach=1.0, paint=None):
    turn = Matrix.Rotation((k + 0.5) / 6 * TAU, 4, 'Z')
    line = curve([V(r + bend * max(0, 0.5 - z) ** 1.5, 0, z) for r, z in CLAW], 8)
    n = max(4, round(8 * reach))
    M.add(tube(line[:n], GRIP[:n - 1] + [0.004 if n == 8 else 0.05], 5), node, 'shell', paint or (lambda p: mix(GOLD, BONE, 0.85 * ramp(p.z, -0.75, -1.15))), turn, local=True)
    M.add(lathe([(-0.09, 0.12), (-0.05, 0.18), (0.05, 0.18), (0.09, 0.12)], 6), node, 'shell', IRON if node == 'engine' else SOOT, turn @ aim(line[2], line[3] - line[1]), closed=False)
    return turn


def housing(node, burnt):
    """The hub the claw is rooted in, and the bell of its exhaust."""
    c = lambda x: mix(x, SOOT, burnt)
    M.add(lathe([(0.88, 0.44), (0.96, 0.67), (1.16, 0.68), (1.24, 0.50)], 14), node, 'shell', c(IRON), closed=False)
    M.add(lathe([(1.18, 0.52), (1.30, 0.50), (1.50, 0.62), (1.72, 0.84), (1.74, 0.80), (1.50, 0.55), (1.30, 0.42), (1.29, 0.0)], 16), node, 'shell',
          lambda p: mix(c(STEEL), SOOT, 0.35 + 0.6 * ramp(p.z, 1.35, 1.75)) if math.hypot(p.x, p.y) > 0.45 or p.z > 1.35 else BLACK, closed=False)
    M.add(lathe([(1.32, 0.50), (1.34, 0.61), (1.43, 0.64), (1.45, 0.58)], 16), node, 'shell', c(GOLD), closed=False)


housing('engine', 0.0)
for k in range(6):
    talon('engine', k)
M.add(tube([V(math.cos(a) * 1.35, math.sin(a) * 1.35, 0.12) for a in (i / 20 * TAU for i in range(20))], 0.042, 3, close=True), 'engine', 'shell', shade(GOLD, 0.7))


def egg(node, mat, r, cells, paint, keep=lambda i, j: True, slump=0.0):
    """What is left of the globe's glass: panes of it, those that `keep` says."""
    around, up = cells

    def at(u, v):
        a, b = u * TAU, lerp(0.10, math.pi - 0.10, v)
        return V(math.cos(a) * math.sin(b), math.sin(a) * math.sin(b), -math.cos(b)) * r
    for i in range(around):
        for j in range(up):
            if not keep(i, j):
                continue
            rows = []
            for a in range(4):
                row = []
                for b in range(4):
                    edge = a in (0, 3) or b in (0, 3)
                    fa, fb = (0, 0.12, 0.88, 1)[a], (0, 0.12, 0.88, 1)[b]
                    p = at((i + 0.5 * (j % 2) + fa) / around, (j + fb) / up)
                    row.append(p * (0.965 if edge else 1.0 - slump * ((i * 3 + j) % 3)))
                rows.append(row)
            M.add(grid(rows, flip=True), node, mat, paint, closed=False)


# Whole, it is one smooth globe, and how it burns is drawn in entities.js.
M.add(ball(R, 18, 10), 'core', 'glow', (1, 1, 1))
M.add(lathe([(1.36, 0.0), (1.36, 0.46)][::-1], 14), 'core', 'glow', (1, 1, 1), closed=False)

# And shot out: most of the panes gone, a cinder inside, the claw sprung.
housing('dead', 0.75)
CHAR = rgb(0x1d1822)
for k in range(6):
    talon('dead', k, bend=(0.0, 0.45, 0.12, 0.0, 0.62, 0.2)[k], reach=(1, 1, 0.6, 1, 0.8, 1)[k], paint=lambda p: mix(shade(GOLD, 0.38), SOOT, 0.35 + 0.6 * ramp(p.z + 0.3 * noise.noise(p * 3), 0.6, -0.6)))
egg('dead', 'shell', R * 0.97, (9, 5), lambda p: shade(CHAR, 1.5) if p.length > R * 0.94 else shade(CHAR, 0.6), keep=lambda i, j: (i * 5 + j * 3) % 7 < 3 and 0 < j and not (j == 1 and i < 4), slump=0.03)
pts, faces, _ = ball(0.99, 11, 8)
M.add(([p * (1 + 0.22 * noise.noise(p * 2.7)) for p in pts], faces), 'dead', 'shell', lambda p: mix(BLACK, CHAR, 0.5 + noise.noise(p * 4)))


# ================================================================
def worked(c, at, n, sky, node, mat):
    """
    Ore dust shaken down the walls from the rim, soot from the funnel and
    behind the engines, rust run down the iron, and dirt where nothing reaches.
    """
    rough = noise.noise(at * 2.6) * 0.5 + noise.noise(at * 8.0) * 0.3
    if node != 'body' and node != 'bag':
        return shade(mix(c, SOOT, 0.3 * ramp(sky + rough * 0.2, 0.6, 0.2)), 1 + rough * 0.18)
    run = noise.noise(V(at.x * 0.6, at.y * 0.35, at.z * 3.6)) + 0.4 * noise.noise(V(at.x, at.y * 0.8, at.z * 9.0))
    if node == 'body' and -4 < at.y < TOP - 0.05 and abs(at.z - HZ) < 4.7 and abs(at.x) > 1.0:
        c = mix(c, DUST, 0.55 * ramp(run, -0.05, 0.45) * ramp(at.y, -2.6, 0.2))
    if mat == 'frame':
        c = mix(c, RUST, 0.45 * ramp(run + rough, 0.15, 0.7))
    if node == 'bag':
        # Weather runs down cloth from its seams, and it is dirtiest underneath.
        c = shade(c, 1 + 0.22 * run)
        c = mix(c, shade(SOOT, 1.6), 0.30 * ramp(at.y, 3.2, 1.8))
    smoke = math.hypot(at.x - 0.75, max(0, at.y - 1.6) * 0.45 + max(0, 0.9 - at.y))
    c = mix(c, SOOT, 0.55 * ramp(smoke + rough * 0.5, 1.6, 0.3) * ramp(at.z, 5.9, 6.7) * ramp(at.y, 0.2, 0.9))
    c = mix(c, SOOT, 0.35 * ramp(sky + rough * 0.2, 0.55, 0.2))
    return shade(c, 1 + rough * 0.16)


M.finish(os.path.join(out_dir, 'barge.glb'), ao_reach=1.5, ao_strength=0.72, rays=72, grime=0.1, alone=('engine', 'core', 'dead'), weather=worked)
