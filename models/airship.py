"""The player's airship. Run by build.mjs, which says how."""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from kit import *  # noqa: E402,F403

facts_path, out_dir = sys.argv[sys.argv.index('--') + 1:][:2]
D = json.load(open(facts_path))
SHIP, BEAM = D['SHIP'], D['BEAM']
E, P = SHIP['envelope'], SHIP['paint']

BRASS, COPPER, STEEL, DARK = rgb(0xd8ab3c), rgb(0xb4663a), rgb(0x77828a), rgb(0x2b3034)
CREAM, RED, DECK, BELLY = rgb(P['side']), rgb(0xa33a2c), rgb(0x6b4c33), rgb(P['belly'])
# Two brasses. BRASS is the polished one, for what somebody is proud of, and
# goes on the 'brass' material. AGED has been out in the weather, and goes on
# the rougher 'bronze'. Rubbed corners show the bright metal or the primer.
AGED, RUBBED, BARE, SOOT = rgb(0xb8965a), rgb(0xf0d58a), rgb(0xf3ead2), rgb(0x1a1512)
BLACK = rgb(0x0d0b0a)
CLOTH, CLOTH2, WOOD, ROPE = rgb(0xb08748), rgb(0xdccda6), rgb(0x7a4a26), rgb(0x8a7a5c)
WHITE = (1, 1, 1)

M = Model('airship')
BY = SHIP['envelopeY']
L = E['length']


# ------------------------------------------------------------ the gas bag
def girth(u):
    f = E['fullest']
    if u <= f:
        s = 1 - u / f
        return E['radius'] * math.sqrt(max(0, 1 - s * s))
    s = (u - f) / (1 - f)
    return E['radius'] * max(0, 1 - s * s) ** E['tail']


def skin(u, a, proud=0.0):
    r = girth(u) + proud
    return V(math.cos(a) * r, BY + math.sin(a) * r * E['squash'], (u - 0.5) * L)


def bag(u, v):
    """The bag as a surface: u along, v round it in turns, 0 at the top."""
    return skin(u, math.pi / 2 - v * TAU)


bag.centre = lambda p: V(0, BY, p.z)

GORES, FINE = 16, 5
AROUND = GORES * FINE
HOOPS = (0.13, 0.3175, 0.5625, 0.77)
# Frames inside her, with cloth stretched between and pulled down at each. The
# livery changes colour on a frame, where there is a seam to change it on, and
# the cloth lies flat for a little way either side of a hoop.
STRIPE = 0.0215
panels = [(0.0, 0.055, CLOTH, 4, 0), (0.055, 0.13 - 0.012, CLOTH, 4, 1), (0.13 - 0.012, 0.13 + 0.012, CLOTH, 1, 0), (0.13 + 0.012, 0.22, CLOTH, 4, 1),
          (0.22, 0.3175 - STRIPE, CLOTH, 4, 1), (0.3175 - STRIPE, 0.3175 + STRIPE, RED, 2, 0), (0.3175 + STRIPE, 0.44, CLOTH2, 4, 1),
          (0.44, 0.5625 - STRIPE, CLOTH2, 4, 1), (0.5625 - STRIPE, 0.5625 + STRIPE, RED, 2, 0), (0.5625 + STRIPE, 0.67, CLOTH, 4, 1),
          (0.67, 0.77 - 0.012, CLOTH, 4, 1), (0.77 - 0.012, 0.77 + 0.012, CLOTH, 1, 0), (0.77 + 0.012, 0.86, CLOTH, 4, 1), (0.86, 0.94, CLOTH, 4, 1),
          (0.94, 1.0, CLOTH, 5, 0)]
SEAMS = (0.22, 0.44, 0.67, 0.86, 0.94)


# Where her number goes, either side: u, and v in turns from the top.
NUMBER_U, NUMBER_V, GIRTH = 0.44, 0.235, 8.2


def cloth_row(u, swell):
    row = []
    for j in range(AROUND):
        # Stretched nearly flat under the number, or the folds bend its ring.
        v = abs(((0.25 - j / AROUND) + 0.5) % 1 - 0.5)
        off = math.hypot((u - NUMBER_U) * L, (v - NUMBER_V) * GIRTH)
        ease = lerp(0.15, 1, ramp(off, 0.48, 0.8))
        fat = math.sin((j % FINE) / FINE * math.pi) ** 0.8 * swell * ease * 0.038
        q = skin(u, j / AROUND * TAU) - V(0, BY, 0)
        row.append(V(q.x * (1 + fat), BY + q.y * (1 + fat), q.z))
    return row


runs, table = [], []            # what is sewn from one colour, and all of it by u
for u0, u1, colour, n, swell in panels:
    rows = []
    for i in range(n + 1):
        t = i / n
        # Bunched toward the ends, where she curves hardest.
        u = lerp(u0, u1, t if u0 > 0 else t * t)
        if u1 == 1.0:
            u = lerp(u0, u1, math.sin(t * math.pi / 2))
        rows.append((u, cloth_row(u, max(0, math.sin(t * math.pi)) ** 0.6 if swell else 0)))
    if runs and runs[-1][0] is colour:
        runs[-1][1].extend(rows[1:])
    else:
        runs.append((colour, rows))
    table += rows if not table else rows[1:]


def cloth(u, v):
    """Where the cloth really is, folds and all, u along and v round from the top."""
    u = min(max(u, 0), 0.99999)
    i = max(k for k in range(len(table) - 1) if table[k][0] <= u)
    (ua, ra), (ub, rb) = table[i], table[i + 1]
    x = ((0.25 - v) % 1) * AROUND
    j = int(x) % AROUND
    k = (j + 1) % AROUND
    f = x - int(x)
    return ra[j].lerp(ra[k], f).lerp(rb[j].lerp(rb[k], f), (u - ua) / max(ub - ua, 1e-9))


cloth.centre = bag.centre
for colour, rows in runs:
    def sewn(p, colour=colour):
        # Dark along each seam, where the cloth is pulled down and dirt sits.
        g = (math.atan2((p.y - BY) / E['squash'], p.x) / TAU * GORES) % 1
        near = min(g, 1 - g) * FINE
        k = 0.55 if near < 0.4 else 0.92 if near < 1.4 else 1.0
        if min(abs(p.z / L + 0.5 - q) for q in SEAMS) < 0.002:
            k = min(k, 0.72)
        return shade(colour, k)
    M.add(grid([row for _, row in rows], close=True), 'bag', 'canvas', sewn, closed=False,
          uv=lambda co, mid: (math.atan2(co.y - BY, co.x) * 1.5 if mid.x > 0 or abs(co.y - BY) > 0.02
                              else math.copysign(math.pi, mid.y - BY) * 1.5, co.z))


def hoop(u, half, proud, colour, mat='bronze', thick=0.02):
    prof = []
    for du, h in ((-half, proud), (-half * 0.8, proud + thick), (half * 0.8, proud + thick), (half, proud)):
        prof.append((du * L + (u - 0.5) * L, girth(u + du) + h))
    M.add(lathe(prof, 48, E['squash']), 'trim', mat, colour, place(0, BY, 0), closed=False)


for u in HOOPS:
    hoop(u, 0.0085, -0.004, AGED)
    pts = [skin(u, k / 24 * TAU, 0.016) for k in range(24)]
    M.rivets(pts, [(p - V(0, BY, p.z)) for p in pts], 'trim', 'brass', BRASS, 0.016)

# Nose: a cap, battens fanned back from it, and a mooring cone.
cap = [((lerp(0, 0.045, t * t) - 0.5) * L, girth(lerp(0, 0.045, t * t)) + 0.035) for t in (i / 7 for i in range(8))]
M.add(lathe([(cap[0][0] - 0.03, 0.0)] + cap + [(cap[-1][0] + 0.012, cap[-1][1] - 0.05)], 40, E['squash']), 'trim', 'brass', BRASS, place(0, BY, 0), closed=False)
# A riveted ring over the cap's edge, with the battens coming out from under it.
edge_z = cap[-1][0]
edge_r = cap[-1][1]
front_r = [girth((edge_z - dz) / L + 0.5) + 0.035 for dz in (0.075, 0.06)]
M.add(lathe([(edge_z - 0.075, front_r[0] - 0.012), (edge_z - 0.06, front_r[1] + 0.012), (edge_z + 0.03, edge_r + 0.03), (edge_z + 0.045, edge_r + 0.016), (edge_z + 0.045, edge_r - 0.05)], 40, E['squash']),
      'trim', 'bronze', AGED, place(0, BY, 0), closed=False)
for k in range(24):
    a = k / 24 * TAU
    M.rivets([V(math.cos(a) * (edge_r - 0.010), BY + math.sin(a) * (edge_r - 0.010) * E['squash'], edge_z - 0.012)], [V(math.cos(a), math.sin(a), -0.9)], 'trim', 'brass', BRASS, 0.013)
for k in range(GORES):
    v = (k + 0.5) / GORES
    M.add(strap(cloth, [(lerp(0.04, 0.127, t / 5), v) for t in range(6)], [lerp(0.045, 0.085, t / 5) for t in range(6)], 0.014, 0.03, 0.008), 'trim', 'bronze', AGED, edge=RUBBED)
nose = -L / 2
M.add(lathe([(nose - 0.34, 0.0), (nose - 0.34, 0.03), (nose - 0.3, 0.036), (nose - 0.28, 0.022), (nose - 0.12, 0.035), (nose - 0.06, 0.1),
             (nose - 0.02, 0.13), (nose + 0.03, 0.14)], 14), 'trim', 'iron', STEEL, place(0, BY, 0), closed=False)
M.add(tube([V(math.cos(a) * 0.055, BY + math.sin(a) * 0.055, nose - 0.36) for a in (i / 14 * TAU for i in range(14))], 0.014, 6, close=True), 'trim', 'brass', BRASS)
# Tail cone.
tail = [((lerp(0.955, 1, t) - 0.5) * L, girth(lerp(0.955, 1, t)) + 0.03) for t in (0, 0.25, 0.5, 0.75, 0.92, 1)]
M.add(lathe([(tail[0][0] - 0.01, tail[0][1] - 0.04)] + tail + [(L / 2 + 0.05, 0.0)], 24, E['squash']), 'trim', 'brass', BRASS, place(0, BY, 0), closed=False)

# Gas valves along her back, and a walkway of slats on two runners between them.
for u in (0.25, 0.5, 0.68):
    top = skin(u, math.pi / 2)
    M.add(lathe([(-0.05, 0.13), (0.03, 0.13), (0.05, 0.115), (0.05, 0.05), (0.09, 0.085), (0.115, 0.07), (0.13, 0.0)], 12), 'trim', 'brass', BRASS, aim(top, (0, 1, 0)), closed=False)
for u0, u1 in ((0.275, 0.475), (0.525, 0.655)):
    n = 9
    us = [lerp(u0, u1, i / (n - 1)) for i in range(n)]
    for s in (-1, 1):
        M.add(tube([cloth(u, s * 0.0105) + V(0, 0.018, 0) for u in us], 0.02, 5), 'trim', 'paint', shade(WOOD, 0.7))
        line = [V(s * 0.13, BY + girth(u) * E['squash'] * 1.03 + 0.14, (u - 0.5) * L) for u in us[::2]]
        M.add(tube([line[0] - V(0, 0.14, 0)] + line + [line[-1] - V(0, 0.14, 0)], 0.0075, 4), 'trim', 'canvas', ROPE)
        for q in line[::2]:
            M.add(tube([q - V(0, 0.16, 0), q + V(0, 0.012, 0)], 0.01, 5), 'trim', 'bronze', AGED)
    count = round((u1 - u0) * L / 0.095)
    for i in range(count + 1):
        q = cloth(lerp(u0, u1, i / count), 0)
        M.add(box(0.24, 0.018, 0.06), 'trim', 'paint', WOOD, place(0, q.y + 0.045, q.z), vary=0.25)


def patch(u, v, w, h, c):
    """A mend: a round cornered piece laid on the folds, and the stitches round it."""
    def at(a, k):
        # A square with its corners rounded off.
        x, y = math.cos(a), math.sin(a)
        d = (abs(x) ** 5 + abs(y) ** 5) ** -0.2
        return u + x * d * w * k, v + y * d * h * k
    n = 24
    rows = []
    for k, lift in ((0.02, 0.012), (0.5, 0.013), (0.96, 0.012), (1.0, -0.006)):
        row = []
        for i in range(n):
            q = cloth(*at(i / n * TAU, k))
            row.append(q + (q - bag.centre(q)).normalized() * lift)
        rows.append(row)
    M.add(grid(rows, close=True, flip=True), 'trim', 'canvas', c, closed=False, flat=True)
    for i in range(n):
        a = (i + 0.5) / n * TAU
        ends = [cloth(*at(a + da, k)) for k in (0.86, 1.07) for da in (-0.025, 0.025)]
        ends = [q + (q - bag.centre(q)).normalized() * 0.018 for q in ends]
        M.add(([*ends], [(0, 2, 3, 1)]), 'trim', 'canvas', shade(ROPE, 0.35), closed=False, flat=True)


for args in ((0.625, 0.165, 0.032, 0.022, CLOTH2), (0.19, 0.79, 0.024, 0.02, rgb(0x8f6a38)), (0.71, 0.86, 0.026, 0.026, rgb(0x97764a)),
             (0.378, 0.695, 0.024, 0.018, rgb(0xb79b62)), (0.255, 0.3, 0.022, 0.022, rgb(0xc7ab70))):
    patch(*args)

# Her number, in a ring on the pale band, the right way round on both sides.
for s in (1, -1):
    cu, cv = NUMBER_U, s * NUMBER_V

    def disc(x, y, s=s, cu=cu, cv=cv):
        """x to the right as you read it, y up, in units, on her side."""
        return cu - s * x / L, cv - s * y / GIRTH
    for r0, r1, c in ((0.345, 0.41, RED), (0.0, 0.345, rgb(0xcbb98d))):
        n = 40
        rows = []
        for i in range(4):
            row = []
            for j in range(n):
                a, rr = j / n * TAU, max(1e-3, lerp(r0, r1, i / 3))
                q = cloth(*disc(math.cos(a) * rr, math.sin(a) * rr))
                row.append(q + (q - bag.centre(q)).normalized() * 0.011)
            rows.append(row)
        M.add(grid(rows, close=True, flip=True), 'trim', 'canvas', c, closed=False, flat=True)
    for pts, w in (([(-0.17, 0.19), (-0.06, 0.19), (0.06, 0.19), (0.17, 0.19)], 0.085),
                   ([(0.135, 0.18), (0.08, 0.07), (0.03, -0.04), (-0.01, -0.13), (-0.04, -0.22)], 0.09),
                   ([(-0.145, 0.23), (-0.145, 0.17), (-0.145, 0.10)], 0.05)):
        M.add(strap(cloth, [disc(*q) for q in pts], w, 0.019, -0.008), 'trim', 'canvas', rgb(0x3a2a20), flat=True)


# ------------------------------------------------------------ the tail
F = SHIP['fin']
FZ, SPAN = F['rootZ'], F['span'] + 0.14
FIXED = ((0, 0.0), (0.05, 0.5), (0.3, 1.0), (1.0, 0.8))
RUDDER = ((0, 0.75), (0.3, 0.6), (1.0, 0.12))


def edge(s):
    """At `s` of the way out: where a fin's leading edge, hinge and trailing edge are."""
    return (lerp(0, F['sweep'], s) + FZ, F['hinge'] + FZ, lerp(F['rootChord'], F['sweep'] + F['tipChord'], s) + FZ)


for k in range(4):
    turn = Matrix.Translation((0, BY, 0)) @ Matrix.Rotation(k * math.pi / 2, 4, 'Z')

    def out(s, z):
        return V(0, lerp(F['rootIn'], SPAN, s), z)
    zc, xn = V(0, 0, 1), V(1, 0, 0)
    for s0, s1, colour in ((0, 0.72, RED), (0.72, 0.84, CREAM), (0.84, 1.0, RED)):
        a0, h0, t0 = edge(s0)
        a1, h1, t1 = edge(s1)
        th0, th1 = lerp(0.13, 0.06, s0), lerp(0.13, 0.06, s1)
        M.add(foil((out(s0, a0), h0 - a0), (out(s1, a1), h1 - a1), th0, th1, zc, xn, 1, FIXED), 'trim', 'paint', colour, turn)
    # Ribs under the cloth.
    for s in (0.4, 0.56, 0.7):
        a, h, t = edge(s)
        th = lerp(0.13, 0.06, s) + 0.014
        M.add(foil((out(s, a + 0.02), h - a - 0.03), (out(s + 0.018, a + 0.034), h - a - 0.044), th, th, zc, xn, 1, FIXED), 'trim', 'paint', shade(RED, 0.8), turn)
    a, b = edge(0.0)[0], edge(1.0)[0]
    M.add(tube([out(0, a - 0.004), out(1, b - 0.004), out(1.01, edge(1.0)[1])], 0.02, 6), 'trim', 'bronze', AGED, turn)
    M.add(tube([out(0.2, edge(0)[1] + 0.015), out(1.02, edge(0)[1] + 0.015)], 0.022, 8), 'trim', 'bronze', AGED, turn)
    # A fillet where she meets the bag, as far aft as the hinge.
    tall = E['squash'] if k % 2 == 0 else 1
    rise = (SPAN - F['rootIn']) / F['sweep']
    comes_out = min(z for z in (FZ + i * 0.01 for i in range(81)) if F['rootIn'] + (z - FZ) * rise >= girth(z / L + 0.5) * tall)
    zs_f = [lerp(comes_out - 0.06, edge(0)[1], i / 6) for i in range(7)]
    for s in (-1, 1):
        path = []
        for z in zs_f:
            path.append(V(s * lerp(0.02, 0.05, ramp(z, comes_out - 0.06, comes_out + 0.3)), girth(z / L + 0.5) * tall + 0.004, z))
        M.add(tube(path, [0.008, 0.028, 0.038, 0.04, 0.036, 0.028, 0.01], 6), 'trim', 'paint', shade(RED, 0.9), turn)


def tail_flap(node, tall):
    """
    What is hinged to the back of a fin: a rudder on the upright pair, an
    elevator on the level pair. ONE OF EACH, lying at the origin with its
    hinge up the y axis and reaching aft, because the game hangs two of each
    and swings them (see `flaps` in ship.js). `tall` is the bag's height there
    as a share of its width, since its foot is cut to clear the tail cone.
    """
    hinge = edge(0)[1]
    zc, xn = V(0, 0, 1), V(1, 0, 0)

    def at(s, f):
        """`s` of the way out the fin, `f` of the way aft from the hinge."""
        return V(0, lerp(F['rootIn'], SPAN, s), lerp(0.03, edge(s)[2] - hinge, f))

    def foot(f):
        z = hinge + lerp(0.03, edge(0.4)[2] - hinge, f)
        return (girth(z / L + 0.5) * tall + 0.075 - F['rootIn']) / (SPAN - F['rootIn'])

    def thick(s):
        return lerp(0.13, 0.06, s)

    def dark(c):
        # In the shade of the fin at the hinge, and of the bag at the foot.
        def of(p):
            low = foot(min(1, max(0, p.z / 0.45))) * (SPAN - F['rootIn']) + F['rootIn']
            return shade(c, 0.88 * (1 - 0.42 * ramp(p.z, 0.1, 0.02)) * (1 - 0.25 * ramp(p.y - low, 0.16, 0.0)))
        return of
    # From its slanted foot out to the band, and then square to the hinge.
    for s0, s1, colour in ((None, 0.72, RED), (0.72, 0.84, CREAM), (0.84, 1.0, RED)):
        rows = []
        for u in (0, 0.35, 0.7, 1):
            top, bot = [], []
            for f, k in RUDDER:
                s = lerp(foot(f) if s0 is None else s0, s1, u)
                p, half = at(s, f), xn * (k * thick(s) / 2)
                top.append(p + half)
                bot.append(p - half)
            rows.append(top + bot[::-1])
        M.add(solid(rows), node, 'paint', dark(colour))
    for s in (0.56, 0.7):
        rows = []
        for ss in (s, s + 0.018):
            top, bot = [], []
            for f, k in RUDDER:
                p, half = at(ss, f * 0.985), xn * (k * thick(ss) / 2 + 0.007)
                top.append(p + half)
                bot.append(p - half)
            rows.append(top + bot[::-1])
        M.add(solid(rows), node, 'paint', dark(shade(RED, 0.9)))
    # Bound round its edge, and the horns the control lines pull it by.
    M.add(tube([at(1.01, 0.02), at(1.01, 1), at(foot(1), 1)], 0.013, 5), node, 'paint', AGED)
    for s in (-1, 1):
        M.add(tube([at(0.6, 0) + V(s * 0.03, 0, 0), at(0.6, 0.08) + V(s * 0.13, 0, 0)], [0.022, 0.012], 5), node, 'paint', STEEL)


tail_flap('rudder', E['squash'])
tail_flap('elevator', 1)


# ------------------------------------------------------------ the keel girder
def under(z, drop=0.0):
    u = z / L + 0.5
    return BY - girth(u) * E['squash'] - drop


zs = [-2.1 + i * 0.4 for i in range(13)]
for s in (-1, 1):
    M.add(tube([V(s * 0.2, under(z, 0.005), z) for z in zs[1:-1]], 0.024, 6), 'trim', 'bronze', AGED)
low = [V(0, under(z, 0.19), z) for z in zs]
low[0] = V(0, under(zs[0], -0.05), zs[0])
low[-1] = V(0, under(zs[-1], -0.05), zs[-1])
M.add(tube(low, 0.026, 6), 'trim', 'bronze', AGED)
for i in range(1, len(zs) - 1):
    for s in (-1, 1):
        a = V(s * 0.2, under(zs[i], 0.005), zs[i])
        M.add(tube([a, low[i]], 0.011, 4), 'trim', 'iron', STEEL)
        M.add(tube([a, low[i + 1 if i % 2 else i - 1]], 0.009, 4), 'trim', 'iron', STEEL)
# Lines from the girder up over her flanks, spread like fingers. Each is made
# fast to a ring on the girder and to an eyelet plate on the cloth.
for z in (-1.7, -0.95, -0.1, 0.7, 1.5):
    for s in (-1, 1):
        u = z / L + 0.5
        ring = V(s * 0.2, under(z, 0.03), z)
        path = [ring]
        for t in (i / 7 for i in range(1, 8)):
            v = 0.5 + s * lerp(0.03, 0.165, t)
            q = cloth(u, v)
            # Taut, so it bridges from fold to fold and does not dip in between.
            taut = max((cloth(u, v + d / 160) - bag.centre(q)).length for d in range(-5, 6)) if t < 1 else (q - bag.centre(q)).length
            path.append(bag.centre(q) + (q - bag.centre(q)).normalized() * (taut + 0.01))
        M.add(tube(path, 0.011, 4), 'trim', 'canvas', ROPE)
        M.add(tube([ring + V(s * math.cos(a) * 0.028, math.sin(a) * 0.028, 0) for a in (i / 8 * TAU for i in range(8))], 0.009, 4, close=True), 'trim', 'bronze', AGED)
        q = path[-1]
        n = (q - bag.centre(q)).normalized()
        M.add(lathe([(-0.02, 0.046), (0.004, 0.042), (0.006, 0.018), (0.018, 0.0)], 10), 'trim', 'bronze', AGED, aim(q, n), closed=False)


# ------------------------------------------------------------ the gondola
H = SHIP['hull']
ST = H['stations']


def station(z):
    """Half width, top and keel at z, run smoothly through data.js's slices."""
    zz = [s[0] for s in ST]
    z = min(max(z, zz[0]), zz[-1])
    k = max(i for i in range(len(zz) - 1) if zz[i] <= z)
    t = (z - zz[k]) / (zz[k + 1] - zz[k])

    def through(c):
        def slope(i):
            lo, hi = max(i - 1, 0), min(i + 1, len(zz) - 1)
            return (ST[hi][c] - ST[lo][c]) / (zz[hi] - zz[lo])
        h = zz[k + 1] - zz[k]
        a, b = ST[k][c], ST[k + 1][c]
        return (a * (2 * t ** 3 - 3 * t * t + 1) + slope(k) * h * (t ** 3 - 2 * t * t + t)
                + b * (-2 * t ** 3 + 3 * t * t) + slope(k + 1) * h * (t ** 3 - t * t))
    return through(1), through(2), through(3)


def section(z):
    """Down her starboard side: deck edge, shoulder, chine, bilge, keel."""
    w, top, keel = station(z)
    h = top - keel
    return [V(w * H['deck'], top, z), V(w * 0.95, top - h * H['shoulder'] * 0.45, z), V(w, top - h * H['shoulder'], z), V(w, keel + h * H['chine'], z),
            V(w * 0.93, keel + h * H['chine'] * 0.6, z), V(w * 0.72, keel + h * 0.09, z), V(w * H['keel'], keel, z), V(0, keel, z)]


def side(u, v):
    """Her side as a surface: u is z, v 0 to 1 from shoulder to chine."""
    w, top, keel = station(u)
    h = top - keel
    return V(w, lerp(top - h * H['shoulder'], keel + h * H['chine'], v), u)


def bilge(u, v):
    s = section(u)[3:7]
    x = min(max(v, 0), 0.9999) * 3
    return s[int(x)].lerp(s[int(x) + 1], x - int(x))


side.centre = bilge.centre = lambda p: V(0, -0.35, p.z)
slices = [lerp(ST[0][0], ST[-1][0], i / 18) for i in range(19)]
for lo, hi, colour, name in ((0, 2, CREAM, 'shoulder'), (2, 3, CREAM, 'side'), (3, 7, BELLY, 'bottom')):
    rows = [section(z)[lo:hi + 1] for z in slices]
    M.add(grid(rows, flip=True), 'trim', 'paint', shade(colour, 0.8 if name != 'shoulder' else 1), None, both=True, closed=False)
deck = [[V(-p.x, p.y, p.z), V(0, p.y + 0.012, p.z), p] for p in (section(z)[0] for z in slices)]
M.add(grid(deck, flip=True), 'trim', 'paint', DECK, closed=False)
stern = section(ST[-1][0])
ring = stern + [V(-p.x, p.y, p.z) for p in stern[-2::-1]]
M.add((ring, [tuple(range(len(ring)))[::-1]]), 'trim', 'paint', CREAM, closed=False)

# Deck planks.
for x in (-0.36, -0.24, -0.12, 0, 0.12, 0.24, 0.36):
    rows = []
    for z in slices[1:-2]:
        w, top, _ = station(z)
        if abs(x) + 0.05 > w * H['deck']:
            break
        rows.append([V(x - 0.052, top + 0.004, z), V(x - 0.046, top + 0.02, z), V(x + 0.046, top + 0.02, z), V(x + 0.052, top + 0.004, z)])
    if len(rows) > 1:
        M.add(grid(rows, flip=True), 'trim', 'paint', DECK, closed=False, vary=0.18)

# Plating: a plate between each pair of frames, riveted, one of them a repair.
bays = [-0.46, -0.14, 0.32, 0.78, 1.22, 1.62, 1.94]
for i in range(len(bays) - 1):
    z0, z1 = bays[i] + 0.03, bays[i + 1] - 0.03
    for s in (1, -1):
        m = None if s > 0 else MIRROR
        colour = rgb(0x9c5a35) if (s, i) in ((1, 3), (-1, 1)) else CREAM
        M.add(panel(side, z0, z1, 0.04, 0.95, 5, 3, 0.012, rim=0.025), 'trim', 'paint', colour, m, vary=0.07, edge=BARE if colour is CREAM else rgb(0xc98a5c))
        M.add(panel(bilge, z0, z1, 0.03, 0.62, 3, 3, 0.012, rim=0.03), 'trim', 'paint', BELLY, m, vary=0.1, edge=rgb(0xc9705a))
        M.add(panel(bilge, z0, z1, 0.68, 0.985, 2, 1, 0.01, rim=0.03), 'trim', 'paint', BELLY, m, vary=0.12, edge=rgb(0xc9705a))
        pts, ns = [], []
        for v in (0.1, 0.89):
            for z in (lerp(z0 + 0.03, z1 - 0.03, t) for t in (0, 0.33, 0.67, 1)):
                pts.append(side(z, v) + V(0.012, 0, 0))
                ns.append(V(1, 0, 0))
        if s < 0:
            pts, ns = [MIRROR @ p for p in pts], [V(-1, 0, 0)] * len(ns)
        M.rivets(pts, ns, 'trim', 'paint', shade(colour, 0.85), 0.011)
# Her keel, and a hatch to get at what is under the deck.
keel_z = [lerp(-0.3, 1.24, i / 8) for i in range(9)]
M.add(solid([[V(x, station(z)[2] + y, z) for x, y in ((-0.032, 0.02), (-0.026, -0.03), (0.026, -0.03), (0.032, 0.02))] for z in keel_z]), 'trim', 'paint', rgb(P['rib']))
ky0 = station(0.55)[2]
M.add(box(0.15, 0.03, 0.24, 0.01, worn=True), 'trim', 'paint', shade(BELLY, 0.8), place(0.155, ky0 - 0.01, 0.55), edge=rgb(0xc9705a))
M.rivets([V(0.155 + a * 0.055, ky0 - 0.025, 0.55 + b * 0.1) for a in (-1, 1) for b in (-1, 0, 1)], [V(0, -1, 0)] * 6, 'trim', 'bronze', AGED, 0.011)
M.add(tube([V(0.13, ky0 - 0.02, 0.55), V(0.13, ky0 - 0.045, 0.55), V(0.18, ky0 - 0.045, 0.55), V(0.18, ky0 - 0.02, 0.55)], 0.006, 4), 'trim', 'bronze', AGED)
# Frames, right round her, deck edge to deck edge.
for z in H['ribs'] + [1.62]:
    whole = section(z)
    whole = whole + [V(-p.x, p.y, p.z) for p in whole[-2::-1]]
    mid = V(0, -0.35, z)
    rows = []
    for p in whole:
        d = (p - mid).normalized()
        rows.append([p + d * 0.0 + V(0, 0, -0.026), p + d * 0.03 + V(0, 0, -0.02), p + d * 0.03 + V(0, 0, 0.02), p + V(0, 0, 0.026)])
    M.add(solid(rows), 'trim', 'paint', rgb(P['rib']))
# A brass strake along the shoulder and a rail round the deck.
strake = [section(z)[2] + V(0.012, 0.0, 0) for z in [-0.27] + [z for z in slices if z > -0.2]]
M.add(tube(strake, 0.026, 6), 'trim', 'bronze', AGED, both=True)
rail_z = [0.28, 0.62, 0.96, 1.3, 1.6, 1.86]
posts = [section(z)[0] + V(-0.02, 0, 0) for z in rail_z]
for h, r in ((0.2, 0.014), (0.11, 0.007)):
    line = [p + V(0, h, 0) for p in posts]
    M.add(tube(line + [V(-p.x, p.y, p.z) for p in line[::-1]], r, 6), 'trim', 'bronze', AGED)
for p in posts:
    M.add(tube([p - V(0, 0.02, 0), p + V(0, 0.2, 0)], 0.011, 5), 'trim', 'bronze', AGED, both=True)


def lamp(r, hot=0xffdc94, rim=0xd8601a):
    """A lit pane: pale in the middle, amber where it meets its ring."""
    a, b = rgb(hot), rgb(rim)
    return lambda p: mix(a, b, ramp(math.hypot(p.x, p.y) / r, 0.25, 1.0))


# Portholes: a flanged ring, bolts, a bar across, and a lit pane that bulges.
R = H['portRadius']
for z in H['ports']:
    w, top, keel = station(z)
    at = V(w + 0.01, (top + keel) / 2 + 0.06, z)
    M.add(lathe([(0, R * 1.35), (0.022, R * 1.3), (0.045, R * 1.12), (0.045, R * 0.95), (0.012, R * 0.9)], 16), 'trim', 'brass', BRASS, aim(at, (1, 0, 0)), both=True, closed=False)
    M.add(lathe([(0.016, R * 0.94), (0.026, R * 0.7), (0.033, R * 0.4), (0.036, 0)], 16), 'trim', 'glow', lamp(R * 0.94), aim(at, (1, 0, 0)), both=True, closed=False, local=True)
    M.add(tube([at + V(0.04, 0, -R), at + V(0.052, 0, 0), at + V(0.04, 0, R)], 0.009, 5), 'trim', 'bronze', AGED, both=True)
    M.rivets([at + V(0.036, math.sin(a) * R * 1.2, math.cos(a) * R * 1.2) for a in (i / 8 * TAU + 0.39 for i in range(8))], [V(1, 0, 0)] * 8, 'trim', 'bronze', AGED, 0.008)
    M.rivets([at + V(0.036, math.sin(a) * R * 1.2, math.cos(a) * R * 1.2) * 1 - V(2 * at.x + 0.072, 0, 0) for a in (i / 8 * TAU + 0.39 for i in range(8))], [V(-1, 0, 0)] * 8, 'trim', 'bronze', AGED, 0.008)

# On deck: the hatch, two stacks, two ventilators, and what they are carrying.
_, dk, _ = station(0.75)
M.add(box(0.5, 0.09, 0.56, 0.015, worn=True), 'trim', 'bronze', AGED, place(0, dk + 0.04, 0.72), edge=RUBBED)
M.add(box(0.44, 0.06, 0.5, 0.02, worn=True), 'trim', 'paint', rgb(0x8a3a2a), place(0, dk + 0.1, 0.72), edge=rgb(0xd09a7c))
for a in (-1, 1):
    M.add(box(0.05, 0.03, 0.09, 0.006), 'trim', 'iron', STEEL, place(a * 0.13, dk + 0.125, 0.96))
wheel = [V(math.cos(a) * 0.09, dk + 0.18, 0.72 + math.sin(a) * 0.09) for a in (i / 12 * TAU for i in range(12))]
M.add(tube(wheel, 0.013, 5, close=True), 'trim', 'brass', BRASS)
M.add(tube([V(0, dk + 0.1, 0.72), V(0, dk + 0.19, 0.72)], 0.018, 6), 'trim', 'brass', BRASS)
for a in (0, math.pi / 2):
    d = V(math.cos(a) * 0.09, 0, math.sin(a) * 0.09)
    M.add(tube([V(0, dk + 0.18, 0.72) - d, V(0, dk + 0.18, 0.72) + d], 0.008, 4), 'trim', 'brass', BRASS)
for s in (-1, 1):
    y = station(1.5)[1]
    pipe = curve([V(s * 0.16, y - 0.02, 1.42), V(s * 0.17, y + 0.22, 1.46), V(s * 0.18, y + 0.36, 1.56), V(s * 0.19, y + 0.4, 1.74)], 9)
    M.add(tube(pipe, 0.06, 12, caps=False), 'trim', 'iron', lambda p, y=y: mix(shade(COPPER, 0.8), SOOT, ramp(p.y, y + 0.2, y + 0.45) * 0.7))
    M.add(lathe(pipe_end(0.062, 0.12), 14), 'trim', 'iron', bore(shade(DARK, 1.3), BLACK), aim(pipe[-1], pipe[-1] - pipe[-2]), closed=False, local=True)
    M.add(lathe([(0, 0.095), (0.03, 0.09), (0.045, 0.06)], 12), 'trim', 'brass', BRASS, aim(pipe[0] + V(0, 0.02, 0), (0, 1, 0)), closed=False)
for s in (-1, 1):
    y = station(0.12)[1]
    horn = curve([V(s * 0.33, y, 0.2), V(s * 0.33, y + 0.17, 0.2), V(s * 0.34, y + 0.25, 0.15), V(s * 0.345, y + 0.27, 0.04)], 8)
    M.add(tube(horn, [0.045, 0.045, 0.047, 0.052, 0.06, 0.075, 0.098, 0.12], 16, caps=False), 'trim', 'paint', CREAM)
    M.add(lathe([(-0.012, 0.118), (-0.004, 0.13), (0.01, 0.132), (0.016, 0.124), (0.01, 0.112), (-0.03, 0.088), (-0.09, 0.056), (-0.09, 0)], 16), 'trim', 'paint',
          lambda p: CREAM if math.hypot(p.x, p.y) > 0.115 else BLACK if p.z < -0.05 else shade(RED, 0.8), aim(horn[-1], horn[-1] - horn[-2]), closed=False, local=True)
    M.add(lathe([(-0.01, 0.07), (0.015, 0.066), (0.02, 0.045)], 12), 'trim', 'bronze', AGED, aim(horn[0], (0, 1, 0)), closed=False)
_, y, _ = station(1.1)
M.add(lathe([(-0.13, 0), (-0.13, 0.085), (-0.05, 0.105), (0.05, 0.105), (0.13, 0.085), (0.13, 0)], 14), 'trim', 'paint', WOOD, aim(V(-0.29, y + 0.13, 1.12), (0, 1, 0)))
for h in (-0.06, 0.06):
    M.add(lathe([(h - 0.012, 0.09), (h - 0.012, 0.108), (h + 0.012, 0.108), (h + 0.012, 0.09)], 14, loop=True), 'trim', 'iron', STEEL, aim(V(-0.29, y + 0.13, 1.12), (0, 1, 0)))
M.add(box(0.2, 0.17, 0.24, 0.012, worn=True), 'trim', 'paint', rgb(0x9a7040), place(0.31, y + 0.1, 1.12, ry=0.15), edge=rgb(0xd0a868))
for dz in (-0.07, 0.07):
    M.add(box(0.21, 0.18, 0.025, 0.004), 'trim', 'paint', WOOD, place(0.31 + math.sin(0.15) * dz, y + 0.1, 1.12 + dz, ry=0.15))

# Stern lantern.
z = ST[-1][0]
M.add(tube(curve([V(0, -0.16, z - 0.05), V(0, -0.02, z + 0.06), V(0, 0.08, z + 0.1)], 5), 0.016, 6), 'trim', 'brass', BRASS)
lan = aim(V(0, 0.09, z + 0.1), (0, 1, 0))
M.add(lathe([(-0.03, 0.0), (-0.03, 0.045), (-0.01, 0.066), (0.012, 0.066), (0.012, 0.04)], 14), 'trim', 'bronze', AGED, lan, closed=False)
M.add(lathe([(0.01, 0.045), (0.04, 0.054), (0.08, 0.054), (0.115, 0.04)], 14), 'trim', 'glow', lambda p: mix(rgb(0xffd488), rgb(0xd8601a), abs(p.z - 0.06) / 0.05), lan, closed=False, local=True)
M.add(lathe([(0.105, 0.04), (0.105, 0.072), (0.125, 0.07), (0.165, 0.03), (0.175, 0.03), (0.195, 0.012), (0.2, 0.0)], 14), 'trim', 'bronze', AGED, lan, closed=False)
for k in range(4):
    a = k / 4 * TAU + 0.4
    M.add(tube([V(math.cos(a) * r, math.sin(a) * r, h) for r, h in ((0.06, 0.0), (0.066, 0.06), (0.062, 0.115))], 0.006, 4), 'trim', 'bronze', AGED, lan)

# Skeg and the lower rudder.
k0 = station(1.3)[2]
M.add(foil((V(0, k0 + 0.1, 1.2), 0.62), (V(0, k0 - 0.3, 1.52), 0.42), 0.09, 0.05, V(0, 0, 1), V(1, 0, 0), 1), 'trim', 'paint', RED)
M.add(tube([V(0, k0 + 0.05, 1.18), V(0, k0 - 0.31, 1.5), V(0, k0 - 0.31, 1.94)], 0.018, 6), 'trim', 'bronze', AGED)

# Skids.
K = H['skid']
ky = station(K['from'])[2] - K['drop'] - 0.02
run = [V(K['x'], ky + 0.17 * (1 - math.sin(a)), K['from'] + 0.06 - 0.24 * math.cos(a)) for a in (i / 6 * math.pi / 2 for i in range(7))]
run += [V(K['x'], ky, lerp(K['from'] + 0.06, K['to'], t)) for t in (0.33, 0.66, 1)] + [V(K['x'], ky + 0.012, K['to'] + 0.1)]
M.add(tube(run, 0.034, 10, caps=False), 'trim', 'bronze', AGED, both=True)
for a, b in ((run[0], run[1]), (run[-1], run[-2])):
    M.add(ball(0.044, 10, 6), 'trim', 'bronze', AGED, Matrix.Translation(a), both=True)
for lz in K['legs']:
    keel = station(lz)[2]
    foot = V(K['x'], ky, lz)
    M.add(tube([foot, V(K['x'] * 0.72, keel + 0.04, lz - 0.1)], 0.024, 6), 'trim', 'iron', STEEL, both=True)
    M.add(tube([foot, V(K['x'] * 0.72, keel + 0.04, lz + 0.12)], 0.018, 6), 'trim', 'iron', STEEL, both=True)
    M.add(lathe([(-0.05, 0.042), (0.05, 0.042)], 8), 'trim', 'iron', STEEL, aim(foot, (0, 0, 1)), both=True)

# ------------------------------------------------------------ slung from the bag
for z0, z1 in ((-0.2, -0.62), (-0.2, 0.3), (1.38, 0.95), (1.38, 1.75)):
    foot = section(z0)[1] + V(-0.03, 0.0, 0)
    head = V(0.2, under(z1, 0.02), z1)
    M.add(tube([foot, head], 0.021, 8, flat=1.7), 'trim', 'paint', RED, both=True)
    d = (head - foot).normalized()
    M.add(tube([foot, foot + d * 0.12], 0.036, 8), 'trim', 'bronze', AGED, both=True)
    M.add(tube([head - d * 0.1, head], 0.036, 8), 'trim', 'bronze', AGED, both=True)
for a, b in (((0.5, -0.2), (-0.2, -0.62)), ((0.42, 1.38), (-0.2, 1.75)), ((0.5, 0.5), (0.2, 0.3)), ((0.5, 0.5), (0.2, 0.95))):
    foot, head = section(a[1])[1] + V(-0.02, 0, 0), V(b[0], under(b[1], 0.02), b[1])
    M.add(tube([foot, head], 0.008, 4), 'trim', 'iron', STEEL, both=True)
    # The bottle screw it is tightened with.
    M.add(tube([foot.lerp(head, t) for t in (0.1, 0.12, 0.2, 0.22)], [0.008, 0.019, 0.019, 0.008], 6), 'trim', 'bronze', AGED, both=True)
for z in (-0.2, 1.38, 0.5):
    # What they are all made fast to: a cleat bolted to her shoulder.
    p = section(z)[1] + V(-0.03, 0, 0)
    M.add(box(0.12, 0.05, 0.17, 0.012), 'trim', 'bronze', AGED, place(p.x, p.y + 0.005, p.z, rz=-0.5), both=True, edge=RUBBED)
# The ladder up to the bag.
lx, lz = 0.0, 1.62
lo, hi = station(lz)[1], under(lz, 0.16)
for s in (-1, 1):
    M.add(tube([V(lx + s * 0.07, lo, lz), V(lx + s * 0.07, hi, lz - 0.1)], 0.009, 4), 'trim', 'brass', BRASS)
for i in range(1, 8):
    t = i / 8
    M.add(tube([V(lx - 0.07, lerp(lo, hi, t), lz - 0.1 * t), V(lx + 0.07, lerp(lo, hi, t), lz - 0.1 * t)], 0.007, 4), 'trim', 'brass', BRASS)

# ------------------------------------------------------------ wings and engines
T, N = SHIP['thruster'], SHIP['nacelle']
wy, x0, x1 = N['y'] + 0.03, 0.5, 0.6 + T['wingSpan']
INBOARD = -0.2      # how far in, as a share of the span, she runs inside the hull
le0, le1 = T['wingZ'] - T['wingChord'] / 2, T['wingZ'] - T['wingChord'] / 2 + T['wingSweep']


def wing_at(t):
    f = max(t, 0)
    return V(lerp(x0, x1, t), wy + 0.06 * f, lerp(le0, le1, f)), lerp(T['wingChord'], T['wingTipChord'], f), lerp(0.17, 0.08, f)


zc, up = V(0, 0, 1), V(0, 1, 0)
# Where she is cut away for the aileron: a panel each side of the engine, which
# sits on the wing between them, and both on the one hinge.
CUT, PANELS = 0.74, ((0.13, 0.335), (0.85, 0.95))
WHOLE = ((0, 0.0), (0.06, 0.55), (0.3, 1.0), (0.65, 0.8), (1.0, 0.12))
AHEAD = ((0, 0.0), (0.06, 0.55), (0.3, 1.0), (0.65, 0.8), (CUT - 0.008, 0.63))
AFT = ((CUT + 0.018, 0.42), (CUT + 0.035, 0.58), (1.0, 0.12))
for t0, t1, colour, prof in ((INBOARD, 0.12, CREAM, WHOLE), (0.12, 0.345, CREAM, AHEAD), (0.345, 0.8, CREAM, WHOLE),
                             (0.8, 0.84, RED, WHOLE), (0.84, 0.88, RED, AHEAD), (0.88, 1.0, CREAM, AHEAD)):
    a, ca, ta = wing_at(t0)
    b, cb, tb = wing_at(t1)
    M.add(foil((a, ca), (b, cb), ta, tb, zc, up, 1, prof), 'trim', 'paint', colour, both=True)
for t in (0.14, 0.3, 0.74):
    a, ca, ta = wing_at(t)
    b, cb, tb = wing_at(t + 0.022)
    M.add(foil((a - zc * 0.006, ca + 0.01), (b - zc * 0.006, cb + 0.01), ta + 0.018, tb + 0.018, zc, up, 1, AHEAD if t < 0.345 else WHOLE), 'trim', 'paint', rgb(P['rib']), both=True)


def hinge_of(name, a, b):
    """
    A flap lies at the origin, moved but not turned, so the game must know
    where to hang it and which way its hinge runs. That is `flaps` in data.js,
    and if a wing is changed there without it, this says what to put.
    """
    way = (b - a).normalized()
    says = SHIP['flaps'][name]
    if (V(*says['at']) - a).length > 0.004 or (V(*says['along']) - way).length > 0.004:
        raise SystemExit(f"airship: SHIP.flaps.{name} should be at {[round(x, 3) for x in a]}, along {[round(x, 3) for x in way]}")
    return Matrix.Translation(-a)


def aft_of(t):
    a, c, _ = wing_at(t)
    return a + zc * (c * CUT)


swing = hinge_of('aileron', aft_of(PANELS[0][0]), aft_of(PANELS[1][1]))
for t0, t1 in PANELS:
    M.add(tube([aft_of(t0) + up * wing_at(t0)[2] * 0.33, aft_of(t1) + up * wing_at(t1)[2] * 0.33], 0.01, 5), 'trim', 'brass', BRASS, both=True)
    stripe = ((t0, t1, CREAM),) if t1 < 0.5 else ((t0, 0.88, RED), (0.88, t1, CREAM))
    for s0, s1, colour in stripe:
        a, ca, ta = wing_at(s0)
        b, cb, tb = wing_at(s1)
        M.add(foil((a, ca), (b, cb), ta, tb, zc, up, 1, AFT), 'aileron', 'paint',
              lambda p, c=colour: shade(c, 0.92 * (1 - 0.4 * ramp(p.z - (aft_of(t0).z), 0.08, 0.02))), swing, local=True)
    for s in ((0.16, 0.3) if t1 < 0.5 else ()):
        a, ca, ta = wing_at(s)
        b, cb, tb = wing_at(s + 0.022)
        M.add(foil((a, ca + 0.004), (b, cb + 0.004), ta + 0.018, tb + 0.018, zc, up, 1, AFT), 'aileron', 'paint', shade(rgb(P['rib']), 0.9), swing)
    # The horn on top, and the rod that works it from inside the wing.
    a, c, th = wing_at((t0 + t1) / 2)
    root = a + zc * (c * (CUT + 0.05)) + up * th * 0.2
    M.add(tube([root, root + up * 0.085 + zc * 0.01], [0.016, 0.009], 5), 'aileron', 'paint', STEEL, swing)
M.add(tube([wing_at(0)[0] - V(0.08, 0, 0), wing_at(0)[0], wing_at(1)[0], wing_at(1)[0] - V(0.03, 0, 0.01)], 0.022, 8), 'trim', 'bronze', AGED, both=True)
# A fillet round the root, following her side.
root = [(z, station(z)[0]) for z in (lerp(le0 - 0.03, le0 + T['wingChord'] + 0.02, i / 9) for i in range(10))]
for s in (-1, 1):
    path = []
    for i, (z, w) in enumerate(root):
        f = i / 9
        k = 0.55 * f / 0.06 if f < 0.06 else lerp(0.55, 1, (f - 0.06) / 0.24) if f < 0.3 else lerp(1, 0.12, (f - 0.3) / 0.7)
        path.append(V(w + 0.008, wy + s * (0.085 * k + 0.004), z))
    M.add(tube(path, [0.012] + [0.032] * 8 + [0.012], 7), 'trim', 'paint', shade(CREAM, 0.85), both=True)
# Winglets: round shouldered, ribbed and banded, with a rudder hinged to each
# and a lamp in a cup on top.
tip, tc, _ = wing_at(1.0)
FIN = ((0, 0.0), (0.04, 0.5), (0.25, 1.0), (0.68, 0.85))
FLAP = ((0.7, 0.8), (1.0, 0.16))


def fin_at(s):
    """The leading edge, chord and thickness `s` of the way up a winglet."""
    y = lerp(-0.16, 0.36, s)
    chord = tc * lerp(0.92, 0.66, s)
    nip = max(0, s - 0.8) / 0.2, max(0, 0.16 - s) / 0.16
    front = chord * (0.2 * nip[0] ** 2 + 0.16 * nip[1] ** 2)
    back = chord * (0.12 * nip[0] ** 2 + 0.2 * nip[1] ** 2)
    return tip + V(lerp(0, 0.05, s), 0.0 + y, lerp(-0.02, 0.3, s) + front), chord - front - back, lerp(0.075, 0.045, s)


hinge = [fin_at(s)[0] + zc * (fin_at(s)[1] * 0.69) for s in (0.01, 0.99)]
hung = hinge_of('winglet', *hinge)
for ss, colour in (((0, 0.05, 0.1, 0.16, 0.38, 0.6), RED), ((0.6, 0.74), CREAM), ((0.74, 0.8, 0.88, 0.95, 1.0), RED)):
    M.add(loft([fin_at(s) for s in ss], zc, V(1, 0, 0), FIN), 'trim', 'paint', colour, both=True)
    M.add(loft([fin_at(s) for s in ss], zc, V(1, 0, 0), FLAP), 'winglet', 'paint', shade(colour, 0.8), hung)
for s in (0.2, 0.36, 0.52):
    M.add(loft([(a + zc * 0.004, c, t + 0.016) for a, c, t in (fin_at(s), fin_at(s + 0.035))], zc, V(1, 0, 0), FIN), 'trim', 'paint', shade(RED, 0.78), both=True)
M.add(tube(hinge, 0.013, 6), 'trim', 'bronze', AGED, both=True)
rim = [fin_at(s)[0] for s in (0, 0.05, 0.1, 0.16, 0.8, 0.88, 0.95, 1.0)]
rim = [fin_at(0)[0] + zc * fin_at(0)[1] * 0.68] + rim + [fin_at(1)[0] + zc * fin_at(1)[1] * 0.68]
M.add(tube(rim, 0.015, 6), 'trim', 'bronze', AGED, both=True)
rim = [fin_at(0)[0] + zc * fin_at(0)[1] * 0.72] + [fin_at(s)[0] + zc * fin_at(s)[1] for s in (0, 0.08, 0.16, 0.8, 0.9, 1.0)] + [fin_at(1)[0] + zc * fin_at(1)[1] * 0.72]
M.add(tube(rim, 0.011, 5), 'winglet', 'paint', AGED, hung)
q, c, _ = fin_at(0.42)
horn = q + zc * (c * 0.74)
M.add(tube([horn, horn + V(0.1, 0, 0.0)], [0.022, 0.01], 5), 'winglet', 'paint', STEEL, hung)
M.add(tube([horn + V(0.09, 0, 0), q + V(0.035, 0, c * 0.2)], 0.006, 4), 'trim', 'iron', STEEL, both=True)
q, c, _ = fin_at(1.0)
top = q + zc * (c * 0.4)
M.add(lathe([(-0.02, 0.018), (0.015, 0.02), (0.03, 0.044), (0.05, 0.046), (0.05, 0.03)], 12), 'trim', 'bronze', AGED, aim(top, (0, 1, 0)), both=True, closed=False)
M.add(ball(0.036, 12, 8), 'trim', 'glow', lambda p: mix(rgb(0xd8601a), rgb(0xffdc94), ramp(p.z, -0.03, 0.02)), aim(top + V(0, 0.062, 0), (0, 1, 0)), both=True, local=True)
# Struts from her bilge up to each engine, on foot plates.
for dz in (-0.12, 0.2):
    zf = 1.0 + dz * 0.9
    sec = section(zf)
    a = sec[4]
    n = V(1, -0.42, 0).normalized()
    head = V(N['x'] - 0.1, N['y'] - 0.24, 0.95 + dz)
    M.add(tube([a - n * 0.05, head + V(0.03, 0.05, 0)], 0.022, 8, flat=1.8), 'trim', 'iron', STEEL, both=True)
    M.add(box(0.1, 0.14, 0.035, 0.01), 'trim', 'bronze', AGED, aim(a + n * 0.012, n), both=True, edge=RUBBED)
    for by_ in (-0.05, 0.05):
        for bx in (-0.034, 0.034):
            M.add(lathe([(0, 0.011), (0.009, 0)], 5), 'trim', 'iron', STEEL, aim(a + n * 0.012, n) @ place(bx, by_, 0.017), both=True, closed=False)

pod = place(N['x'], N['y'], 0)
nz1 = T['wingZ'] + T['wingChord'] / 2 + 0.17 - T['nozzleLength'] / 2     # where the nozzle starts
rn = T['nozzleRadius']
M.add(lathe([(0.58, 0.0), (0.58, 0.25), (0.68, 0.285), (0.95, 0.29), (1.25, 0.255), (nz1 + 0.03, rn * 0.72)], 24), 'trim', 'paint', STEEL, pod, both=True, closed=False)
# The cowl, a ring with a rolled lip, and gills behind it.
M.add(lathe([(0.36, 0.268), (0.335, 0.285), (0.34, 0.308), (0.4, 0.33), (0.56, 0.332), (0.7, 0.312), (0.7, 0.295), (0.4, 0.27)], 32, loop=True), 'trim', 'paint',
      lambda p: RED if math.hypot(p.x, p.y) > 0.3 else shade(RED, 0.55), pod, both=True, local=True)
M.add(lathe([(0.352, 0.27), (0.33, 0.276), (0.322, 0.292), (0.33, 0.312), (0.37, 0.326), (0.38, 0.30)], 32, loop=True), 'trim', 'brass', BRASS, pod, both=True)
# It opens in halves: a split top and bottom, latched, and riveted at the back.
for k in range(2):
    half = pod @ Matrix.Rotation(k * math.pi, 4, 'Z')
    M.add(solid([[V(x, r_ + y, z) for x, y in ((-0.022, -0.01), (-0.018, 0.009), (0.018, 0.009), (0.022, -0.01))] for z, r_ in ((0.375, 0.322), (0.4, 0.33), (0.48, 0.332), (0.56, 0.332), (0.695, 0.313))]),
          'trim', 'paint', shade(RED, 0.75), half, both=True)
    for z in (0.44, 0.6):
        M.add(box(0.085, 0.022, 0.035), 'trim', 'bronze', AGED, half @ place(0, 0.342 if z < 0.5 else 0.338, z), both=True, edge=RUBBED)
for k in range(20):
    a = (k + 0.5) / 20 * TAU
    M.add(lathe([(0, 0.01), (0.007, 0)], 5), 'trim', 'paint', shade(RED, 1.3), pod @ aim(V(math.cos(a) * 0.316, math.sin(a) * 0.316, 0.672), (math.cos(a), math.sin(a), 0.14)), both=True, closed=False)
for k in range(12):
    M.add(box(0.085, 0.012, 0.15), 'trim', 'iron', STEEL, pod @ Matrix.Rotation(k / 12 * TAU, 4, 'Z') @ place(0, 0.312, 0.77, rx=-0.16), both=True)
# Seven cylinders round a crankcase, finned, with a pushrod to each.
M.add(lathe([(0.3, 0.0), (0.3, 0.07), (0.34, 0.115), (0.46, 0.125), (0.58, 0.125)], 16), 'trim', 'iron', STEEL, pod, both=True, closed=False)
for k in range(7):
    cyl = [(0.1, 0.048)]
    for i in range(2):
        cyl += [(0.13 + i * 0.055, 0.064), (0.155 + i * 0.055, 0.046)]
    cyl += [(0.24, 0.05), (0.26, 0.036), (0.262, 0.0)]
    spin = pod @ Matrix.Rotation((k + 0.5) / 7 * TAU, 4, 'Z')
    M.add(lathe(cyl, 7), 'trim', 'iron', DARK if k % 2 else shade(DARK, 1.6), spin @ aim(V(0, 0, 0.45), (0, 1, 0)), both=True, closed=False)
    M.add(tube([V(0.035, 0.1, 0.36), V(0.035, 0.24, 0.38)], 0.009, 4), 'trim', 'brass', BRASS, spin, both=True)
# Exhaust, from the cowl back along the outside.
pipe = curve([V(0.27, -0.1, 0.66), V(0.32, -0.12, 0.8), V(0.33, -0.12, 1.1), V(0.33, -0.1, 1.42)], 8)
M.add(tube(pipe, 0.036, 10, caps=False), 'trim', 'iron', lambda p: mix(COPPER, SOOT, ramp(p.z, 1.1, 1.42) * 0.75), pod, both=True, local=True)
M.add(lathe(pipe_end(0.037, 0.09), 12), 'trim', 'iron', bore(shade(DARK, 1.3), BLACK), pod @ aim(pipe[-1], pipe[-1] - pipe[-2]), both=True, closed=False, local=True)
for z in (0.95, 1.25):
    q = min(pipe, key=lambda p: abs(p.z - z))
    M.add(tube([V(0.22, q.y + 0.02, q.z), q + V(0.03, 0, 0)], 0.014, 5), 'trim', 'bronze', AGED, pod, both=True)
# Bands round the pod, and an access panel.
for z, r in ((0.98, 0.292), (1.28, 0.254)):
    M.add(lathe([(z - 0.02, r - 0.01), (z - 0.02, r + 0.012), (z + 0.02, r + 0.01), (z + 0.02, r - 0.012)], 20, loop=True), 'trim', 'bronze', AGED, pod, both=True)
HEAT = rgb(0x8a6a62)      # what hot metal goes: straw, then this
# The nozzle: a wall with an inside, bands, and petals round its mouth.
z0, z1 = nz1, nz1 + T['nozzleLength']
M.add(lathe([(z0, rn * 0.72), (z1 - 0.04, rn * 0.98), (z1, rn * 1.0), (z1, rn * 0.92), (z1 - 0.1, rn * 0.86), (z0 + 0.05, rn * 0.62)], 28, loop=True), 'trim', 'bronze', lambda p: mix(AGED, HEAT, ramp(p.z, z0 + 0.1, z1)), pod, both=True, local=True)
for f in (0.08, 0.5):
    z, r = lerp(z0, z1, f), rn * lerp(0.72, 1.0, f)
    M.add(lathe([(z - 0.022, r - 0.01), (z - 0.022, r + 0.02), (z + 0.022, r + 0.022), (z + 0.022, r - 0.01)], 20, loop=True), 'trim', 'bronze', AGED, pod, both=True)
for k in range(10):
    M.add(box(0.1, 0.016, 0.2, 0.005), 'trim', 'iron', lambda p: mix(shade(COPPER, 0.95), SOOT, ramp(p.z, -0.08, 0.14) * 0.5), pod @ Matrix.Rotation(k / 10 * TAU, 4, 'Z') @ place(0, rn * 0.985, z1 - 0.09, rx=-0.09), both=True, local=True)

# ------------------------------------------------------------ the cabin's outside
C = D['CAMERA']['cockpit']['offset']
CR = D['COCKPIT']['capsuleRadius'] * D['COCKPIT']['outer']['standoff']
ROOF = D['COCKPIT']['glazing']['roofAngle']


def pod_skin(u, v):
    """The cabin's ball: u down from the crown in radians, v round it, 0 dead ahead."""
    return V(C['x'] + math.sin(u) * math.sin(v) * CR, C['y'] + math.cos(u) * CR, C['z'] - math.sin(u) * math.cos(v) * CR)


pod_skin.centre = lambda p: V(C['x'], C['y'], C['z'])
for k in range(10):
    a = (k + 0.5) / 10 * TAU
    M.add(panel(pod_skin, 0.26, ROOF - 0.03, a - 0.035, a + 0.035, 5, 1, 0.012), 'trim', 'bronze', AGED)
M.add(lathe([(-0.03, 0.23), (0.01, 0.22), (0.03, 0.2), (0.035, 0.12), (0.055, 0.11), (0.075, 0.06), (0.08, 0)], 20), 'trim', 'brass', BRASS, aim(V(C['x'], C['y'] + CR, C['z']), (0, 1, 0)), closed=False)
pts = [pod_skin(ROOF - 0.09, k / 30 * TAU) for k in range(30)]
M.rivets(pts, [p - V(C['x'], C['y'], C['z']) for p in pts], 'trim', 'brass', BRASS, 0.014)
# Two searchlights on the brow.
for s in (-1, 1):
    base = pod_skin(0.86, s * 0.5)
    at = base + V(s * 0.02, 0.09, -0.04)
    M.add(tube([base - V(0, 0.02, 0), at], 0.018, 6), 'trim', 'iron', STEEL)
    M.add(lathe([(-0.1, 0.0), (-0.1, 0.035), (-0.05, 0.065), (0.05, 0.075), (0.065, 0.08), (0.065, 0.066), (0.045, 0.062)], 14), 'trim', 'brass', BRASS, aim(at, (0, -0.12, -1)), closed=False)
    M.add(lathe([(0.046, 0.064), (0.058, 0.04), (0.062, 0.0)], 14), 'trim', 'glow', lamp(0.064, 0xfff8e4, 0xf0b050), aim(at, (0, -0.12, -1)), closed=False, local=True)
low_at = math.acos(D['COCKPIT']['deckY'] / D['COCKPIT']['capsuleRadius'])
for k in range(8):
    a = (k + 0.5) / 8 * TAU
    M.add(panel(pod_skin, low_at + 0.02, 2.75, a - 0.04, a + 0.04, 5, 1, 0.012), 'trim', 'paint', shade(BELLY, 0.75))
# Her back wall, between the panes: a riveted frame down each edge of the glass.
half = math.radians(D['COCKPIT']['outer']['backHalfDeg'])
for s in (-1, 1):
    a = math.pi + s * half
    M.add(panel(pod_skin, ROOF, low_at - 0.05, a - 0.045, a + 0.045, 7, 1, 0.016), 'trim', 'bronze', AGED)
    pts = [pod_skin(lerp(ROOF + 0.06, low_at - 0.06, i / 7), a) for i in range(8)]
    M.rivets([p + (p - pod_skin.centre(p)).normalized() * 0.014 for p in pts], [p - pod_skin.centre(p) for p in pts], 'trim', 'brass', BRASS, 0.011)
# The collar, where the cabin is bolted to the hull: a rounded flange.
rows = []
COLLAR = ((-0.62, 1.0), (-0.62, 1.07), (-0.585, 1.105), (-0.54, 1.11), (-0.505, 1.09), (-0.48, 1.075), (-0.38, 1.07), (-0.35, 1.085), (-0.315, 1.08), (-0.29, 1.05), (-0.29, 0.99))


def about(z, g, n=36):
    """Points evenly round her section at z, blown up by g and with its corners eased."""
    sec = section(max(z, -0.5))
    whole = sec + [V(-p.x, p.y, p.z) for p in sec[-2::-1]]
    whole = [V(p.x * g, -0.37 + (p.y + 0.37) * g, z) for p in whole]
    ends = whole + whole[:1]
    far = [0]
    for a, b in zip(ends, ends[1:]):
        far.append(far[-1] + (b - a).length)
    out = []
    for i in range(n):
        d = i / n * far[-1]
        k = max(j for j in range(len(far) - 1) if far[j] <= d)
        out.append(ends[k].lerp(ends[k + 1], (d - far[k]) / max(1e-9, far[k + 1] - far[k])))
    for _ in range(2):
        out = [(out[i - 1] + out[i] * 2 + out[(i + 1) % n]) / 4 for i in range(n)]
    return out


for z, g in COLLAR:
    rows.append(about(z, g))
M.add((*grid(rows, close=True), [i // 36 + 1 for i in range(36 * (len(COLLAR) - 1))]), 'trim', 'bronze', AGED)
bolts = about(-0.43, 1.072)[::2]
M.rivets(bolts, [V(p.x, p.y + 0.37, 0) for p in bolts], 'trim', 'brass', BRASS, 0.021)

# ------------------------------------------------------------ the pilot
# Only ever drawn from outside, where an empty cabin looked abandoned.
LEATHER, SKIN_, SCARF = rgb(0x5a3a24), rgb(0xc98f6a), rgb(0xa33a2c)
hx, hy, hz = C['x'], C['y'] - 0.02, C['z'] + 0.08
him = place(hx, hy, hz)
M.add(ball(0.078, 14, 9, (0.92, 1.12, 1)), 'trim', 'paint', SKIN_, him)
M.add(lathe([(-0.03, 0.09), (0.0, 0.092), (0.045, 0.082), (0.085, 0.05), (0.1, 0.0)], 14), 'trim', 'paint', LEATHER, him @ aim(V(0, 0.018, 0.012), (0, 1, 0.1)), closed=False)
for s in (-1, 1):
    M.add(ball(0.03, 8, 5, (0.6, 1.3, 1)), 'trim', 'paint', shade(LEATHER, 0.8), him @ place(s * 0.078, -0.01, 0.01))
    M.add(lathe([(-0.02, 0.024), (0.014, 0.027), (0.018, 0.022)], 10), 'trim', 'bronze', AGED, him @ aim(V(s * 0.031, 0.022, -0.07), (s * 0.25, 0, -1)), closed=False)
    M.add(lathe([(0.012, 0.022), (0.018, 0.0)], 10), 'trim', 'iron', rgb(0x9fd8c2), him @ aim(V(s * 0.031, 0.022, -0.07), (s * 0.25, 0, -1)), closed=False)
    arm = curve([V(s * 0.135, -0.16, 0.01), V(s * 0.19, -0.27, -0.04), V(s * 0.14, -0.31, -0.18), V(s * 0.085, -0.27, -0.29)], 7)
    M.add(tube(arm, [0.05, 0.05, 0.046, 0.042, 0.036, 0.032, 0.03], 8), 'trim', 'paint', shade(LEATHER, 1.15), him)
    M.add(ball(0.035, 8, 5), 'trim', 'paint', shade(LEATHER, 0.6), him @ Matrix.Translation(arm[-1]))
M.add(lathe([(-0.4, 0.105), (-0.24, 0.115), (-0.16, 0.13), (-0.12, 0.11), (-0.09, 0.05), (-0.05, 0.04)], 12, 0.7), 'trim', 'paint', shade(LEATHER, 1.1), him @ aim(V(0, 0, 0.02), (0, 1, 0)), closed=False)
M.add(lathe([(-0.13, 0.05), (-0.115, 0.082), (-0.07, 0.086), (-0.045, 0.074)], 12), 'trim', 'paint', SCARF, him @ aim(V(0, 0, 0.01), (0, 1, 0)), closed=False)
M.add(box(0.26, 0.42, 0.05, 0.02), 'trim', 'paint', shade(RED, 0.6), him @ place(0, -0.2, 0.14), edge=rgb(0x9a5a48))
# The seat's locker, down through the deck, so that it stands on something.
M.add(box(0.25, 0.22, 0.31), 'trim', 'paint', shade(LEATHER, 0.6), him @ place(0, -0.37, 0.01))

# ------------------------------------------------------------ the gun and the beam
G = SHIP['gun']
gun = place(0, G['y'], G['z'])
by = G['barrelY']
M.add(foil((V(0, 0.4, 0.42), 0.5), (V(0, 0.08, 0.2), 0.56), 0.18, 0.14, V(0, 0, 1), V(1, 0, 0), 2), 'trim', 'paint', BELLY, gun)
M.add(lathe([(-0.04, 0.12), (-0.04, 0.17), (0.04, 0.17), (0.04, 0.12)], 18, loop=True), 'trim', 'bronze', AGED, gun @ aim(V(0, 0.1, 0.42), (0, 1, 0)))
M.add(box(0.25, 0.22, 0.56, 0.03, worn=True), 'trim', 'iron', STEEL, gun @ place(0, 0.02, 0.42), edge=rgb(0xc4ccd0))
M.add(box(0.2, 0.14, 0.2, 0.025), 'trim', 'iron', shade(STEEL, 0.75), gun @ place(0, 0.03, 0.76))
M.add(lathe([(-0.07, 0), (-0.07, 0.1), (-0.055, 0.115), (0.055, 0.115), (0.07, 0.1), (0.07, 0)], 16), 'trim', 'brass', BRASS, gun @ aim(V(0.17, 0.02, 0.45), (1, 0, 0)))
M.add(lathe([(-0.05, 0), (-0.05, 0.07), (0.05, 0.07), (0.05, 0)], 12), 'trim', 'iron', DARK, gun @ aim(V(-0.15, 0.02, 0.45), (1, 0, 0)))
r, end = G['barrel'], 0.15 - G['barrelLength']
M.add(lathe([(end + 0.12, 0), (end + 0.12, r * 0.55), (end - 0.012, r * 0.62), (end - 0.012, r), (0.15, r)], 14), 'trim', 'iron', lambda p: BLACK if math.hypot(p.x, p.y) < 1e-3 else DARK, gun @ place(0, by, 0), closed=False, local=True)
sleeve = [(0.17, r * 1.9)]
for i in range(5):
    sleeve += [(0.12 - i * 0.112, r * 1.9), (0.1 - i * 0.112, r * 1.4), (0.045 - i * 0.112, r * 1.4), (0.03 - i * 0.112, r * 1.9)]
sleeve += [(-0.45, r * 1.9), (-0.47, r)]
M.add(lathe(sleeve[::-1], 12), 'trim', 'brass', BRASS, gun @ place(0, by, 0), closed=False)
M.add(lathe([(end - 0.01, r * 0.8), (end - 0.01, r * 1.75), (end + 0.04, r * 1.8), (end + 0.05, r * 1.3), (end + 0.07, r * 1.3), (end + 0.08, r * 1.8), (end + 0.14, r * 1.7), (end + 0.17, r)], 12), 'trim', 'iron', STEEL, gun @ place(0, by, 0), closed=False)
mouth, lens_y, re = -(BEAM['emitter']['ahead'] + G['z']), -(BEAM['emitter']['below'] + G['y']), G['emitter']
beam = gun @ place(0, lens_y, 0)
M.add(lathe([(mouth + 0.02, re * 0.8), (mouth - 0.02, re * 0.95), (mouth - 0.02, re * 1.2), (mouth + 0.05, re * 1.25), (mouth + 0.08, re), (0.2, re * 0.9)], 16), 'trim', 'iron', STEEL, beam, closed=False)
for i in range(6):
    z = mouth + 0.14 + i * 0.075
    M.add(lathe([(z - 0.02, re * 0.9), (z - 0.015, re * 1.22), (z + 0.015, re * 1.22), (z + 0.02, re * 0.9)], 12, loop=True), 'trim', 'iron', COPPER, beam)
M.add(lathe([(mouth - 0.016, 0), (mouth - 0.01, re * 0.5), (mouth + 0.01, re * 0.86)], 16), 'trim', 'lens', WHITE, beam, closed=False)
hose = curve([V(0.06, lens_y - 0.02, 0.1), V(0.16, lens_y - 0.06, 0.25), V(0.15, lens_y + 0.02, 0.5), V(0.08, 0.02, 0.8)], 10)
M.add(tube(hose, 0.02, 6), 'trim', 'canvas', rgb(0x3a2c22), gun)

# ------------------------------------------------------------ one propeller
Q = SHIP['prop']
for k in range(Q['blades']):
    spin = Matrix.Rotation(k / Q['blades'] * TAU, 4, 'Z')
    rows_a, rows_b = [], []
    for i in range(9):
        t = i / 8
        y = lerp(Q['hub'] * 0.6, Q['radius'], t)
        wide = Q['chord'] * (lerp(0.45, 1.0, math.sin(min(1, t / 0.42) * math.pi / 2)) if t < 0.42 else lerp(1.0, Q['tip'] * 0.8, ((t - 0.42) / 0.58) ** 1.6))
        a = lerp(1.05, 0.3, t ** 0.7)
        th = lerp(0.055, 0.014, t)
        c, n = V(math.cos(a), 0, math.sin(a)), V(-math.sin(a), 0, math.cos(a))
        ringp = [V(0, y, 0) + c * (f * wide) + n * (h * th) for f, h in ((-0.5, 0), (-0.25, 0.42), (0.1, 0.5), (0.5, 0), (0.1, -0.25), (-0.25, -0.2))]
        (rows_a if t <= 0.76 else rows_b).append(ringp)
        if i == 6:
            rows_b.append(ringp)
    M.add(solid(rows_a), 'prop', 'paint', rgb(0x8a552c), spin)
    M.add(solid(rows_b), 'prop', 'brass', BRASS, spin)
hub = Q['hub']
M.add(lathe([(-Q['spinner'] + 0.06, 0), (-Q['spinner'] + 0.075, 0.03), (-0.13, hub * 0.72), (-0.04, hub * 1.02), (0.03, hub * 1.08), (0.05, hub * 1.0), (0.05, 0)], 18), 'prop', 'brass', BRASS)

VERDIGRIS, OIL, RUST = rgb(0x4c5236), rgb(0x241a10), rgb(0x7a4322)
STACKS = V(0, station(1.5)[1] + 0.4, 1.9)


FLAPS = ('rudder', 'elevator', 'aileron', 'winglet')


def weather(c, at, n, sky, node, mat):
    """What the years have done, by where on her a thing is."""
    if node == 'prop':
        return c
    if node in FLAPS:
        # Not where it will hang, so nothing here that goes by place.
        return shade(c, 1 + (noise.noise(at * 3.7) * 0.5 + noise.noise(at * 11.3) * 0.3) * 0.22)
    x, y, z = abs(at.x), at.y, at.z
    rough = noise.noise(at * 3.7) * 0.5 + noise.noise(at * 11.3) * 0.3
    if mat == 'canvas':
        h = (y - BY) / (E['radius'] * E['squash'])
        c = shade(c, lerp(0.8, 1.12, ramp(h, -0.9, 0.8)))            # sun on her back, damp under her
        c = mix(c, SOOT, 0.6 * ramp((at - V(0, BY - 1.0, 2.1)).length + rough * 0.3, 1.05, 0.2) * ramp(h, 0.2, -0.5))
        return c
    if mat in ('brass', 'bronze'):
        # Bright where hands and weather reach it, brown and green where not.
        c = mix(c, VERDIGRIS, (0.75 if mat == 'bronze' else 0.45) * ramp(sky + rough * 0.25, 0.72, 0.3))
    if mat == 'bronze':
        c = shade(c, 1 + rough * 0.35)
    # Soot, forward from the nozzles over whatever is beside them.
    away = math.hypot(x - N['x'], y - N['y'])
    c = mix(c, SOOT, 0.34 * ramp(away, 0.75, 0.25) * ramp(z + rough * 0.12, nz1 - 0.22, nz1 + 0.3))
    if mat in ('paint', 'iron') and away < 0.42 and 0.68 < z < 1.45:
        # Oil out of the gills, blown aft in streaks.
        a = math.atan2(y - N['y'], x - N['x'])
        c = mix(c, OIL, 0.75 * ramp(noise.noise(V(a * 3.2, 0, 4.4)) + noise.noise(V(a * 9, 0, 1)) * 0.4, -0.05, 0.4) * ramp(z, 1.4, 0.72))
    if mat == 'paint' and x < station(min(max(z, -0.5), 2))[0] + 0.05 and y < station(min(max(z, -0.5), 2))[1] - 0.02:
        # Rust, run down from the portholes and the strake.
        w, top, keel = station(min(max(z, -0.5), 2))
        for p in H['ports']:
            port = (top + keel) / 2 + 0.06
            c = mix(c, RUST, 0.7 * ramp(abs(z - p) + rough * 0.02, 0.1, 0.02) * ramp(y, port - 0.42, port - 0.06) * (y < port))
        c = mix(c, RUST, 0.45 * ramp(noise.noise(V(z * 7.0, 0, 9)), 0.1, 0.5) * ramp(y, keel + 0.15, top - 0.12))
        c = mix(c, OIL, 0.3 * ramp(y + rough * 0.1, keel + 0.25, keel))
    if mat == 'paint':
        c = shade(c, 1 + rough * 0.22)
    return c


M.finish(os.path.join(out_dir, 'airship.glb'), ao_reach=1.1, ao_strength=0.8, alone=('prop', *FLAPS), whole=('bag',), weather=weather)
