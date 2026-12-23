"""
The two drifters that fight: the stinger and the grabber. Run by build.mjs.

They are read at speed, small, through fog, so each is an OUTLINE first and a
machine second: a long barbed wasp with its wings laid back, and a round crab
with its claws out in front. Big shapes, two or three strong tones, and the
detail kept inside the outline where it can only help up close.

The lit eyes, the flames and everything that moves are added in entities.js.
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
FOES = json.load(open(facts_path))['FOES']


def ring_loft(stations, n=16, power=2.0):
    """
    A body as a surface. Stations are (z, half width, height above, depth
    below, y of the middle). u runs nose to tail, v round it from the top.
    """
    count = len(stations) - 1

    def surface(u, v):
        x = min(max(u, 0), 0.99999) * count
        k = int(x)
        t = x - k
        t = t * t * (3 - 2 * t) * 0.35 + t * 0.65
        z, w, up, dn, y = (lerp(a, b, t) for a, b in zip(stations[k], stations[k + 1]))
        a = v * TAU
        s, c = math.sin(a), math.cos(a)
        e = 2 / power
        return V(math.copysign(abs(s) ** e, s) * w, y + math.copysign(abs(c) ** e, c) * (up if c > 0 else dn), z)

    def centre(p):
        k = min(range(len(stations)), key=lambda i: abs(stations[i][0] - p.z))
        return V(0, stations[k][4], p.z)
    surface.centre = centre
    return surface


# ================================================================ STINGER
SOOT, BLACK, PALE = rgb(0x12100f), rgb(0x080909), rgb(0xc4f2e8)
TEAL, TEAL_D, HULL, IRON, BONE = rgb(0x4fd1c5), rgb(0x2a8f88), rgb(0x1c3f44), rgb(0x3a464c), rgb(0xd7e6d0)
S = Model('stinger', 3)
body = ring_loft([(-1.22, 0.30, 0.28, 0.28, 0), (-0.95, 0.42, 0.38, 0.36, 0), (-0.45, 0.52, 0.50, 0.42, 0.02), (0.1, 0.50, 0.52, 0.40, 0.04),
                  (0.65, 0.40, 0.42, 0.32, 0.05), (1.15, 0.27, 0.29, 0.22, 0.05), (1.6, 0.13, 0.14, 0.12, 0.05), (2.15, 0.02, 0.02, 0.02, 0.0)])
rows = [[body(i / 22, j / 18) for j in range(18)] for i in range(23)]
S.add(grid(rows, close=True), 'body', 'frame', HULL)

# Plates down her back, each lapped over the next like a wasp's.
for i, (u0, u1, v) in enumerate(((0.06, 0.25, 0.262), (0.23, 0.42, 0.26), (0.40, 0.58, 0.25), (0.56, 0.72, 0.24), (0.70, 0.84, 0.25))):
    def lapped(u, vv, u0=u0, u1=u1):
        p = body(u, vv)
        c = V(0, body.centre(p).y, p.z)
        return c + (p - c) * (1 + 0.07 * (u - u0) / (u1 - u0))
    lapped.centre = body.centre
    S.add(panel(lapped, u0, u1, -v, v, 4, 12, 0.03, drop=0.06, rim=0.02), 'body', 'shell', TEAL if i % 2 == 0 else shade(TEAL, 0.82), edge=PALE)
    S.add(panel(lapped, u1 - 0.022, u1 + 0.004, -v * 0.98, v * 0.98, 1, 12, 0.045, drop=0.09), 'body', 'shell', BONE)
# Cheeks, and ribs across the belly.
for s in (-1, 1):
    S.add(panel(body, 0.08, 0.36, *(sorted((s * 0.27, s * 0.37))), 4, 3, 0.035, drop=0.03, rim=0.04), 'body', 'shell', TEAL_D, edge=PALE)
for u in (0.2, 0.29, 0.38, 0.47, 0.56):
    S.add(panel(body, u, u + 0.035, 0.39, 0.61, 1, 6, 0.035), 'body', 'frame', IRON)

# The eye's socket, a closed cup with a bezel round its mouth, and a brow of
# eight plates lapped round that, tucked in under the first plate of her back.
S.add(lathe([(-1.16, 0.0), (-1.18, 0.2), (-1.40, 0.272), (-1.44, 0.278), (-1.455, 0.292), (-1.445, 0.312), (-1.40, 0.33), (-1.1, 0.34)], 24), 'body', 'frame',
      lambda p: BLACK if math.hypot(p.x, p.y) < 0.27 else shade(IRON, 1.3), closed=False)


def brow(u, v):
    a, z = v * TAU, lerp(-0.94, -1.425, u)
    k = 1 - max(u, 0) ** 1.7
    return V(math.sin(a) * lerp(0.345, 0.45, k), math.cos(a) * lerp(0.345, 0.41, k), z)


brow.centre = lambda p: V(0, 0, p.z)
for k in range(8):
    S.add(panel(brow, 0.0, 1.0 - 0.05 * (k % 2), k / 8 - 0.01, (k + 1) / 8 + 0.01, 4, 3, 0.012 + 0.016 * (k % 2), drop=0.05, dome=0.012, rim=0.04), 'body', 'shell',
          TEAL if k % 2 else TEAL_D, edge=PALE)
# Mandibles, hooked forward past the eye, each out of a dark socket.
for s in (-1, 1):
    hook = curve([V(s * 0.34, -0.19, -0.96), V(s * 0.52, -0.30, -1.35), V(s * 0.44, -0.30, -1.8), V(s * 0.20, -0.24, -2.08)], 10)
    S.add(tube(hook, [0.08, 0.09, 0.09, 0.086, 0.078, 0.068, 0.056, 0.042, 0.026, 0.004], 8, flat=0.7), 'body', 'shell',
          lambda p: mix(BONE, rgb(0x6b5a3c), ramp(p.z, -1.75, -2.1) * 0.7 + ramp(p.z, -1.25, -1.05) * 0.5))
    S.add(lathe([(-0.10, 0.125), (0.05, 0.135), (0.08, 0.12), (0.08, 0.105), (0.072, 0.1), (0.072, 0.0)], 12), 'body', 'frame',
          lambda p: BLACK if math.hypot(p.x, p.y) < 1e-3 else IRON, aim(hook[1], hook[2] - hook[0]), closed=False, local=True)
# The gun under the chin: twin barrels out of a box, bored and sleeved.
for s in (-1, 1):
    m = place(s * 0.16, -0.44, 0)
    S.add(lathe([(-1.42, 0.0), (-1.42, 0.028), (-1.55, 0.03), (-1.555, 0.05), (-1.42, 0.052), (-1.41, 0.034), (-0.95, 0.034), (-0.93, 0.065), (-0.45, 0.07), (-0.3, 0.0)], 10), 'body', 'frame',
          lambda p: BLACK if p.z > -1.43 and math.hypot(p.x, p.y) < 1e-3 and p.z < -1 else shade(IRON, 1.2), m, closed=False, local=True)
    for z in (-1.12, -1.22):
        S.add(lathe([(z - 0.025, 0.03), (z - 0.02, 0.05), (z + 0.02, 0.05), (z + 0.025, 0.03)], 10), 'body', 'frame', IRON, m, closed=False)
S.add(box(0.5, 0.16, 0.5, 0.04, worn=True), 'body', 'frame', shade(HULL, 0.8), place(0, -0.40, -0.55), edge=rgb(0x6f8f8c))

# Wings, laid well back: one blade each, veined and scalloped like a wasp's,
# dark where it meets her and bright at the tip, with an armoured edge.
zc, up = V(0, 0, 1), V(0, 1, 0)
W = [(0.30, -0.62, 1.40, 0.02, 0.17), (0.95, 0.10, 1.15, 0.06, 0.11), (1.50, 0.85, 0.85, 0.02, 0.07), (1.95, 1.62, 0.42, -0.10, 0.03)]
VEINS = (0.0, 0.24, 0.46, 0.66, 0.84, 1.0)


def wing(t):
    """x, leading edge z, chord, y and thickness, `t` of the way out. One smooth run."""
    k = min(int(t * 3), 2)
    f = t * 3 - k
    P = [[2 * a - b for a, b in zip(W[0], W[1])]] + [list(w) for w in W] + [[2 * a - b for a, b in zip(W[3], W[2])]]
    a, b, c, d = P[k:k + 4]
    return [0.5 * (2 * q + (r_ - p) * f + (2 * p - 5 * q + 4 * r_ - w) * f * f + (3 * q - p - 3 * r_ + w) * f ** 3) for p, q, r_, w in zip(a, b, c, d)]


def scallop(t):
    k = max(i for i in range(len(VEINS) - 1) if VEINS[i] <= t)
    return math.sin((t - VEINS[k]) / (VEINS[k + 1] - VEINS[k]) * math.pi) * lerp(0.11, 0.06, t)


steps = sorted({lerp(a, b, i / 4) for a, b in zip(VEINS, VEINS[1:]) for i in range(4)} | {1.0})
sheet, armour = [], []
for t in steps:
    x, z, c, y, th = wing(t)
    c -= scallop(t)
    th = max(th, 0.02)
    k = min(1, 0.022 / th)
    sheet.append([V(x, y + h * th / 2, z + f * c) for f, h in ((0.08, 0), (0.12, 0.8), (0.35, 1.0), (0.7, 0.7), (1.0, k), (1.0, -k), (0.7, -0.7), (0.35, -1.0), (0.12, -0.8))])
    w = lerp(0.25, 0.13, t)
    armour.append([V(x, y + h * (th + 0.045) / 2, z + f * w) for f, h in ((0, 0), (0.22, 0.7), (0.7, 1.0), (1.0, 0.86), (1.0, -0.86), (0.7, -1.0), (0.22, -0.7))])


def membrane(p):
    return mix(rgb(0x173f42), rgb(0x3aa59c), ramp(p.x, 0.5, 1.95) * 0.85)


S.add(solid(sheet), 'body', 'frame', membrane, both=True)
S.add(solid(armour), 'body', 'shell', lambda p: mix(TEAL, PALE, 0.35 * ramp(p.x, 1.2, 1.95)), both=True)
for t in VEINS[1:-1]:
    x, z, c, y, th = wing(t)
    x1, z1, c1, y1, _ = wing(min(1, t + 0.035))
    path, rr = [], []
    for f, h in ((0.1, 0.8), (0.35, 1.0), (0.7, 0.7), (1.0, 0.25), (1.03, 0.1)):
        path.append(V(lerp(x, x1, f), y, z + f * lerp(c, c1 + (z1 - z), f)))
        rr.append(h * th / 2 + 0.013)
    S.add(tube(path, rr, 6, flat=0.55), 'body', 'shell', TEAL_D, both=True)
S.add(tube([V(1.86, -0.075, 1.46), V(1.96, -0.10, 1.68), V(2.03, -0.12, 2.0), V(2.06, -0.13, 2.4)], [0.02, 0.055, 0.04, 0.003], 7), 'body', 'shell',
      lambda p: mix(BONE, rgb(0x6b5a3c), ramp(p.z, 2.0, 2.4) * 0.7), both=True)
# Fins above and below the tail.
TOP = ((0.1, 0.056, 1.18, 0.13), (0.38, 0.45, 0.95, 0.10), (0.7, 0.9, 0.68, 0.07), (0.94, 1.24, 0.47, 0.05), (1.02, 1.42, 0.28, 0.03))
S.add(loft([(V(0, y, z), c, t) for y, z, c, t in TOP], zc, V(1, 0, 0), ((0.06, 0), (0.12, 0.7), (0.4, 1.0), (0.75, 0.75), (1.0, 0.25))), 'body', 'frame',
      lambda p: mix(rgb(0x173f42), rgb(0x3aa59c), ramp(p.y, 0.35, 1.0) * 0.8))
S.add(loft([(V(0, y, z - 0.03), lerp(0.24, 0.14, y), t + 0.04) for y, z, c, t in TOP], zc, V(1, 0, 0), ((0, 0.0), (0.3, 0.8), (0.75, 1.0), (1.0, 0.85))), 'body', 'shell', TEAL)
for y0, z0, c0 in ((0.56, 0.72, 0.78), (0.78, 1.03, 0.6)):
    S.add(tube([V(0, y0, z0 + 0.06), V(0, y0 + 0.01, z0 + 0.2), V(0, y0 + 0.03, z0 + c0 * 0.6), V(0, y0 + 0.04, z0 + c0 * 0.97)], [0.012, 0.05, 0.04, 0.004], 6), 'body', 'shell', TEAL_D)
# A fillet either side of its foot.
for s in (-1, 1):
    path = []
    for z in (lerp(0.42, 1.42, i / 6) for i in range(7)):
        u = min((i / 200 for i in range(201)), key=lambda q: abs(body(q, 0).z - z))
        path.append(V(s * 0.055, body(u, 0).y + 0.03, z))
    S.add(tube(path, [0.01, 0.045, 0.05, 0.05, 0.045, 0.035, 0.01], 6), 'body', 'shell', TEAL_D)
S.add(foil((V(0, -0.2, 0.9), 0.6), (V(0, -0.62, 1.45), 0.25), 0.07, 0.03, zc, V(1, 0, 0), 1), 'body', 'frame', rgb(0x24595a))

# Engines tucked between wing and body. The flames start at z 1.62.
for s in (-1, 1):
    m = place(s * 0.56, 0.02, 0)
    S.add(lathe([(0.12, 0.0), (0.12, 0.10), (0.22, 0.17), (0.55, 0.23), (1.05, 0.235), (1.22, 0.2)], 16), 'body', 'frame', HULL, m, closed=False)
    S.add(lathe([(1.18, 0.185), (1.6, 0.235), (1.62, 0.235), (1.63, 0.215), (1.62, 0.2), (1.25, 0.13), (1.22, 0.0)], 18), 'body', 'frame', lambda p: mix(shade(IRON, 1.25), SOOT, ramp(p.z, 1.35, 1.62) * 0.7), m, closed=False, local=True)
    for z, r in ((0.6, 0.245), (0.82, 0.25), (1.04, 0.25)):
        S.add(lathe([(z - 0.045, r - 0.02), (z - 0.03, r + 0.02), (z + 0.03, r + 0.02), (z + 0.045, r - 0.02)], 16, loop=True), 'body', 'shell', TEAL_D, m)
    # The feed from her body over to the engine, flanged at both ends.
    feed = curve([V(s * 0.20, 0.30, 0.15), V(s * 0.36, 0.55, 0.28), V(s * 0.52, 0.47, 0.52), V(s * 0.565, 0.20, 0.71)], 10)
    leaves = next(q for q in curve(feed, 80) if ((q.x / 0.49) ** 2 + ((q.y - 0.04) / 0.5) ** 2) > 1.03 ** 2)
    S.add(tube(feed, 0.034, 8), 'body', 'frame', shade(IRON, 1.3))
    for at, along in ((leaves, V(leaves.x, leaves.y - 0.04, 0)), (V(s * 0.562, 0.262, 0.675), feed[-3] - feed[-1])):
        S.add(lathe([(-0.03, 0.062), (0.012, 0.062), (0.022, 0.052), (0.022, 0.03)], 10), 'body', 'frame', IRON, aim(at, along), closed=False)


def used(c, at, n, sky, node, mat):
    """Soot aft of the engines and dirt in the creases."""
    rough = noise.noise(at * 4.1) * 0.5 + noise.noise(at * 12.0) * 0.3
    c = mix(c, SOOT, 0.45 * ramp(math.hypot(abs(at.x) - 0.56, at.y - 0.02) + rough * 0.1, 0.5, 0.22) * ramp(at.z, 1.0, 1.6))
    c = mix(c, SOOT, 0.35 * ramp(sky + rough * 0.2, 0.6, 0.25))
    return shade(c, 1 + rough * 0.18)


S.finish(os.path.join(out_dir, 'stinger.glb'), ao_reach=0.8, ao_strength=0.75, grime=0.1, weather=used)


# ================================================================ GRABBER
PURPLE, PURPLE_D, NIGHT, STEEL, LIME = rgb(0xa65ad8), rgb(0x6a35a0), rgb(0x2c1c40), rgb(0x7f8ab4), rgb(FOES['grabber']['clawColour'])
LILAC, PIN, ROCK = rgb(0xdcb8f4), rgb(0xb4bcd8), rgb(0xb0703a)
G = Model('grabber', 5)
drum = ring_loft([(-0.80, 0.62, 0.62, 0.62, 0), (-0.60, 0.92, 0.92, 0.92, 0), (-0.25, 1.10, 1.10, 1.10, 0), (0.20, 1.12, 1.12, 1.12, 0),
                  (0.62, 0.98, 0.98, 0.98, 0), (0.92, 0.72, 0.72, 0.72, 0)])
rows = [[drum(i / 9, j / 24) for j in range(24)] for i in range(10)]
G.add(grid(rows, close=True), 'body', 'frame', NIGHT)
G.add(lathe([(-0.80, 0.63), (-0.82, 0.0)][::-1], 28), 'body', 'frame', shade(NIGHT, 0.7), closed=False)
# Eight plates of shell round the front and eight round the back.
for k in range(8):
    v = k / 8
    G.add(panel(drum, 0.10, 0.50, v + 0.010, v + 0.115, 4, 4, 0.05, dome=0.025, rim=0.035), 'body', 'shell', PURPLE if k % 2 else shade(PURPLE, 0.84), edge=LILAC)
    G.add(panel(drum, 0.66, 0.97, v + 0.012, v + 0.113, 2, 3, 0.045, dome=0.02, rim=0.04), 'body', 'shell', PURPLE_D, edge=shade(LILAC, 0.8))
    for u in (0.16, 0.45):
        for dv in (0.025, 0.10):
            p = drum(u, v + dv)
            n = (p - V(0, 0, p.z)).normalized()
            G.add(lathe([(0, 0.032), (0.024, 0)], 5), 'body', 'frame', STEEL, aim(p + n * 0.05, n), closed=False)
# Where they have been scraped: pairs of thin bright lines, all dragged aft.
for v, u, long, lean in ((0.05, 0.20, 0.13, 0.012), (0.19, 0.24, 0.16, -0.010), (0.44, 0.17, 0.12, 0.014), (0.69, 0.25, 0.15, 0.010), (0.94, 0.2, 0.14, -0.012)):
    for d, w in ((0, 0.016), (0.012, 0.010)):
        ends = []
        for t, wide in ((0, 0.3), (0.5, 1), (1, 0.2)):
            p = drum(u + d * 1.5 + long * t, v + d + lean * t)
            n = (p - V(0, 0, p.z)).normalized()
            side = n.cross(V(0, 0, 1)).normalized() * w * wide / 2
            ends.append([p + n * 0.079 - side, p + n * 0.079 + side])
        G.add(grid(ends, flip=True), 'body', 'shell', LILAC, closed=False, flat=True)
# The collar the arms hang off, the right way round her this time.
G.add(lathe([(-0.02, 1.08), (-0.02, 1.25), (0.05, 1.32), (0.21, 1.32), (0.28, 1.25), (0.28, 1.08)], 32, loop=True), 'body', 'frame', STEEL)
for k in range(16):
    G.add(box(0.06, 0.05, 0.13, 0.0), 'body', 'frame', NIGHT, Matrix.Rotation(k / 16 * TAU, 4, 'Z') @ place(0, 1.33, 0.13))

# The eye's iris: a dark well, ten thin blades fanned round it, each lapped
# over the next and all at one angle, inside a bevelled ring.
G.add(lathe([(-0.80, 0.56), (-0.96, 0.52), (-0.98, 0.46), (-0.90, 0.40), (-0.83, 0.0)][::-1], 28), 'body', 'frame', shade(NIGHT, 0.3), closed=False)
G.add(lathe([(-1.0, 0.565), (-1.045, 0.58), (-1.05, 0.61), (-1.02, 0.66), (-0.80, 0.70), (-0.74, 0.70)], 32), 'body', 'frame', STEEL, closed=False)
G.add(lathe([(-0.9, 0.55), (-1.0, 0.565)], 32), 'body', 'frame', shade(STEEL, 0.6), closed=False)
for k in range(10):
    rows = []
    for i in range(5):
        t = i / 4
        a = t * TAU / 10 * 1.45
        # The inner end trails the outer one, which is what makes it an iris.
        z = lerp(-1.018, -0.968, t)
        rows.append([V(math.cos(a + tw) * r_, math.sin(a + tw) * r_, z + dz) for r_, tw, dz in
                     ((0.575, 0, 0.03), (0.575, 0, 0), (0.48, 0.16, -0.006), (0.40, 0.36, 0), (0.40, 0.36, 0.03))])
    G.add(grid(rows, flip=True), 'body', 'frame', lambda p: mix(shade(STEEL, 0.95), shade(STEEL, 0.4), ramp(math.hypot(p.x, p.y), 0.42, 0.56)), Matrix.Rotation(k / 10 * TAU, 4, 'Z'), closed=True, local=True)

# Four arms: a shoulder, an upper arm out, a forearm forward, a ram to work it.
for k in range(4):
    turn = Matrix.Rotation(k * math.pi / 2 + math.pi / 4, 4, 'Z')
    sh, el, wr = V(1.26, 0, 0.12), V(1.60, 0, -0.55), V(1.22, 0, -1.22)
    G.add(ball(0.24, 10, 6), 'body', 'frame', STEEL, turn @ Matrix.Translation(sh))
    G.add(tube([sh, sh.lerp(el, 0.5), el], [0.17, 0.15, 0.12], 8), 'body', 'shell', PURPLE_D, turn)
    G.add(lathe([(-0.17, 0.0), (-0.17, 0.13), (-0.14, 0.16), (0.14, 0.16), (0.17, 0.13), (0.17, 0.0)], 12), 'body', 'frame', STEEL, turn @ aim(el, (0, 1, 0)))
    G.add(tube([el, el.lerp(wr, 0.35), wr], [0.11, 0.16, 0.12], 8), 'body', 'shell', PURPLE, turn)
    G.add(tube([V(1.12, 0, -0.18), V(1.28, 0, -0.62)], 0.055, 6), 'body', 'frame', STEEL, turn)
    G.add(tube([V(1.28, 0, -0.62), V(1.32, 0, -0.92)], 0.032, 6), 'body', 'frame', rgb(0xb8b4c4), turn)
    G.add(ball(0.17, 8, 5), 'body', 'frame', STEEL, turn @ Matrix.Translation(wr))
    # The claw: three hooks that point the way it is flying.
    for j in range(3):
        a = j / 3 * TAU
        c, s = math.cos(a), math.sin(a)
        path = [wr + V(c * r, s * r, z) for r, z in ((0.07, -0.04), (0.22, -0.20), (0.27, -0.46), (0.17, -0.74), (0.05, -0.96))]
        hook = curve(path, 9)
        G.add(tube(hook, [0.075, 0.09, 0.095, 0.088, 0.076, 0.062, 0.045, 0.026, 0.004], 7, flat=0.8), 'claws', 'claw',
              lambda p, wr=wr: mix(LIME, rgb(0x3c4a16), 0.75 * ramp(p.z - wr.z, -0.62, -0.95)), turn, local=True)
        # The joint a third of the way along, and the knuckle and pin it swings on.
        G.add(lathe([(-0.035, 0.08), (-0.025, 0.106), (0.025, 0.106), (0.035, 0.08)], 7), 'body', 'frame', shade(STEEL, 0.55), turn @ aim(hook[3], hook[4] - hook[2]), closed=False)
        G.add(lathe([(-0.075, 0.0), (-0.075, 0.062), (-0.06, 0.078), (0.06, 0.078), (0.075, 0.062), (0.075, 0.0)], 6), 'body', 'frame', STEEL, turn @ aim(hook[0], (-s, c, 0)), closed=False)
        G.add(lathe([(-0.095, 0.0), (-0.095, 0.026), (0.095, 0.026), (0.095, 0.0)], 6), 'body', 'frame', PIN, turn @ aim(hook[0], (-s, c, 0)), closed=False)

# The bin on its back for your ore: a rolled and bolted lip painted in warning
# chevrons, bars across, and what it has already helped itself to behind them.
G.add(lathe([(0.86, 0.70), (0.98, 0.76), (1.50, 0.92), (1.585, 0.93), (1.62, 0.955), (1.655, 0.945), (1.665, 0.905), (1.64, 0.865), (1.58, 0.85), (1.30, 0.74), (1.28, 0.0)], 28), 'body', 'frame',
      lambda p: shade(NIGHT, 0.5) if math.hypot(p.x, p.y) < 0.86 and p.z > 1.2 else mix(rgb(0x4b3a66), PIN, 0.8 * ramp(p.z, 1.63, 1.66)), closed=False)
for k in range(28):
    rows = []
    for z, r_, a in ((1.42, 0.915, 0.0), (1.44, 0.95, 0.0), (1.575, 0.972, 0.8), (1.595, 0.945, 0.8)):
        rows.append([V(math.sin((k + a + i) / 28 * TAU) * r_, math.cos((k + a + i) / 28 * TAU) * r_, z) for i in (0, 1)])
    G.add(grid(rows, flip=True), 'body', 'frame', rgb(0xe8cc30) if k % 2 else rgb(0x241a2c), closed=False)
for k in range(14):
    a = (k + 0.5) / 14 * TAU
    G.add(lathe([(0, 0.026), (0.018, 0.02), (0.022, 0)], 6), 'body', 'frame', STEEL, aim(V(math.sin(a) * 0.907, math.cos(a) * 0.907, 1.662), (0, 0, 1)), closed=False)
for k in range(12):
    G.add(box(0.07, 0.07, 0.48, 0.0), 'body', 'frame', STEEL, Matrix.Rotation((k + 0.5) / 12 * TAU, 4, 'Z') @ place(0, 0.835, 1.17, rx=-0.29))
for x in (-0.45, -0.15, 0.15, 0.45):
    h = math.sqrt(0.88 ** 2 - x * x)
    G.add(tube([V(x, -h, 1.61), V(x, h, 1.61)], 0.035, 6), 'body', 'frame', STEEL)
lumps = random.Random(4)
# Heaped on the bottom of the bin, the way she sits when she is level.
for k, (x, y, size) in enumerate(((-0.45, -0.42, 0.21), (-0.16, -0.56, 0.23), (0.17, -0.55, 0.22), (0.46, -0.41, 0.22),
                                  (-0.27, -0.24, 0.2), (0.03, -0.29, 0.23), (0.31, -0.2, 0.19), (0.04, -0.03, 0.18))):
    pts, faces, _ = ball(size, 6, 4)
    pts = [p * lumps.uniform(0.75, 1.2) for p in pts]
    G.add((pts, faces), 'body', 'frame', shade(ROCK, lumps.uniform(0.7, 1.35)), place(x, y, 1.38 + lumps.uniform(-0.03, 0.05), rx=k, ry=k * 2))
# Four thrusters round it, each on a saddle, with its feed from the collar.
for k in range(4):
    turn = Matrix.Rotation(k * math.pi / 2, 4, 'Z')
    G.add(lathe([(0.66, 0.0), (0.68, 0.07), (0.75, 0.12), (1.0, 0.13), (1.25, 0.19), (1.265, 0.18), (1.25, 0.155), (1.02, 0.08), (1.02, 0.0)], 12), 'body', 'frame',
          lambda p: BLACK if p.z > 1.0 and math.hypot(p.x, p.y) < 0.1 else mix(STEEL, SOOT, 0.6 * ramp(p.z, 1.05, 1.25)), turn @ place(1.05, 0, 0), closed=False, local=True)
    G.add(box(0.30, 0.17, 0.24, 0.03), 'body', 'frame', shade(STEEL, 0.8), turn @ place(0.9, 0, 0.92))
    G.add(lathe([(0.84, 0.12), (0.85, 0.155), (0.93, 0.155), (0.94, 0.12)], 12), 'body', 'shell', PURPLE_D, turn @ place(1.05, 0, 0), closed=False)
    G.add(tube(curve([V(1.22, 0.0, 0.2), V(1.27, 0.0, 0.38), V(1.2, 0.0, 0.56), V(1.05, 0.0, 0.72)], 7), 0.04, 6), 'body', 'frame', shade(STEEL, 0.6), turn)


def handled(c, at, n, sky, node, mat):
    rough = noise.noise(at * 3.9) * 0.5 + noise.noise(at * 11.0) * 0.3
    c = mix(c, SOOT, 0.35 * ramp(sky + rough * 0.2, 0.55, 0.2))
    return shade(c, 1 + rough * 0.16)


G.finish(os.path.join(out_dir, 'grabber.glb'), ao_reach=0.9, ao_strength=0.75, grime=0.1, alone=('claws',), weather=handled)
