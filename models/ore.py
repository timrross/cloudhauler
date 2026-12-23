"""
The ore: ferrite, cobalt and aetherite. Run by build.mjs, once for each.

Three rocks and not one rock in three colours, because which is which decides
where she flies, and colour alone is not enough of an answer in amber fog or
to somebody who does not see red from green:

  ferrite    BLOCKS. Banded ironstone, split along its joints into steps, its
             hard beds standing proud, with cubes of bright metal grown in it.
  cobalt     SPIKES. A dark jagged core with fans of long six sided crystals.
  aetherite  A HOLLOW. A knobbled nodule with a hide like a potato, broken
             open on a banded wall and a lining of lit crystal.

Each is carved as a solid, by saying for every point in a block how far it is
from the surface, and then skinned and thinned out. What is finer than a
triangle is drawn by the game: see scene/ore.js. The stone's two coordinates
are not places on a picture. They are facts about the spot, for that to use:

  u   where it is in the pattern: up the beds of ferrite, in from the hide in
      aetherite. ROCKS.looks has the pattern.
  v   how far it is from the nearest crack or vein, less than nought on one
      side of it and more on the other. The sign matters: the line is where it
      crosses nought, and that is in the middle of a triangle as often as not.
"""
import json
import math
import os
import sys

import numpy as np
import openvdb

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
from kit import *  # noqa: E402,F403
from mathutils.kdtree import KDTree  # noqa: E402

facts_path, out_dir, WHICH = sys.argv[sys.argv.index('--') + 1:][:3]
FACTS = json.load(open(facts_path))
SHAPE, LOOK = FACTS['ROCKS']['shape'], FACTS['ROCKS']['looks'][WHICH]
ORE = rgb(FACTS['ORE'][WHICH]['col'])
WHITE = (1, 1, 1)


# ---------------------------------------------------------------- noise

class Noise:
    """Smooth noise through space, about -1 to 1, for whole arrays of points."""

    def __init__(self, seed):
        r = np.random.default_rng(seed)
        self.perm = np.tile(r.permutation(256), 3)
        g = r.normal(size=(256, 3))
        self.grad = g / np.linalg.norm(g, axis=1, keepdims=True)

    def __call__(self, p, scale=1.0, octaves=1):
        out, amp, total = 0, 1.0, 0
        for o in range(octaves):
            out = out + amp * self.one(p * scale * 2 ** o + o * 17.3)
            total += amp
            amp *= 0.5
        return out / total * 1.6

    def one(self, p):
        base = np.floor(p).astype(int)
        f = p - base
        s = f * f * f * (f * (f * 6 - 15) + 10)
        out = 0
        for i in (0, 1):
            for j in (0, 1):
                for k in (0, 1):
                    c = (base + (i, j, k)) & 255
                    h = self.perm[self.perm[self.perm[c[..., 0]] + c[..., 1]] + c[..., 2]]
                    d = np.einsum('...i,...i->...', self.grad[h], f - (i, j, k))
                    out = out + d * np.where(i, s[..., 0], 1 - s[..., 0]) * np.where(j, s[..., 1], 1 - s[..., 1]) * np.where(k, s[..., 2], 1 - s[..., 2])
        return out


def cells(p, spots):
    """How far each point is from the nearest spot, from the next, and which was nearest."""
    d = np.stack([np.linalg.norm(p - s, axis=-1) for s in spots], -1)
    order = np.sort(d, -1)
    return order[..., 0], order[..., 1], np.argmin(d, -1)


def smax(a, b, k):
    h = np.clip(0.5 + (a - b) / (2 * k), 0, 1)
    return b + (a - b) * h + k * h * (1 - h)


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cut(d, gap, deep):
    """Open a crack where `gap` is over nought, and only so deep."""
    return np.maximum(d, np.minimum(gap, d + deep))


def spread(r, n, jitter=0.35):
    """`n` directions, evenly about and then knocked off true."""
    i = np.arange(n) + 0.5
    y, a = 1 - 2 * i / n, i * 2.399963 + r.random() * 6.28
    d = np.stack([np.sqrt(1 - y * y) * np.cos(a), y, np.sqrt(1 - y * y) * np.sin(a)], 1)
    d = d + r.normal(size=d.shape) * jitter
    return d / np.linalg.norm(d, axis=1, keepdims=True)


def faceted(p, dirs, outs, k):
    """Inside of a lot of flat cuts."""
    d = p @ dirs[0] - outs[0]
    for n, o in zip(dirs[1:], outs[1:]):
        d = smax(d, p @ n - o, k)
    return d


# ---------------------------------------------------------------- carving

class Carved:
    """
    A solid, skinned. `solid(p)` is how far outside the stone each point is.
    Keeps the biggest piece, thinned to about `faces` triangles.
    """

    def __init__(self, solid, faces, res=88, half=1.45):
        axis = np.linspace(-half, half, res)
        P = np.stack(np.meshgrid(axis, axis, axis, indexing='ij'), -1)
        self.solid = solid
        d = solid(P).astype(np.float32)
        self.half, self.res = half, res
        self.centre = P[d < 0].mean(0)
        # How much stone there is close about each point: under half is an
        # edge that sticks out, over half is a crease.
        full = (d < 0).astype(np.float32)
        w = max(1, round(0.075 / (axis[1] - axis[0])))
        for ax in range(3):
            full = sum(np.roll(full, s, ax) for s in range(-w, w + 1)) / (2 * w + 1)
        self.near = full
        g = openvdb.FloatGrid(float(d.max()))
        g.copyFromArray(d)
        g.transform = openvdb.createLinearTransform(axis[1] - axis[0])
        pts, quads = g.convertToQuads(0.0)
        bm = bmesh.new()
        vs = [bm.verts.new(p - half) for p in pts.astype(float)]
        for q in quads:
            try:
                bm.faces.new([vs[i] for i in q])
            except ValueError:
                pass
        self.biggest(bm)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        me = bpy.data.meshes.new('carving')
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new('carving', me)
        bpy.context.collection.objects.link(ob)
        thin = ob.modifiers.new('thin', 'DECIMATE')
        thin.ratio = min(1, faces / len(me.polygons))
        done = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        self.pts = np.array([v.co[:] for v in done.vertices])
        self.normals = np.array([v.normal[:] for v in done.vertices])
        self.faces = [tuple(p.vertices) for p in done.polygons]
        bpy.data.objects.remove(ob)
        self.tree = BVHTree.FromPolygons([Vector(p) for p in self.pts], self.faces)

    @staticmethod
    def biggest(bm):
        left, groups = set(bm.verts), []
        while left:
            todo, seen = [left.pop()], []
            while todo:
                v = todo.pop()
                seen.append(v)
                for e in v.link_edges:
                    o = e.other_vert(v)
                    if o in left:
                        left.remove(o)
                        todo.append(o)
            groups.append(seen)
        groups.sort(key=len)
        bmesh.ops.delete(bm, geom=[v for g in groups[:-1] for v in g], context='VERTS')

    def bulge(self):
        """At each corner, -1 in a crease to 1 on an edge."""
        i = np.clip(np.round((self.pts + self.half) / (2 * self.half) * (self.res - 1)).astype(int), 0, self.res - 1)
        return np.clip((0.5 - self.near[i[:, 0], i[:, 1], i[:, 2]]) * 5, -1, 1)

    def inside(self, points):
        return self.solid(np.array([p[:] for p in points])) < 0

    def buried(self, points, spare=0.012):
        """In the stone as it is drawn, thinned out, and not only as it was carved."""
        for p in points:
            co, n, _, far = self.tree.find_nearest(p)
            if far < spare or (Vector(p) - co).dot(n) > 0:
                return False
        return True

    def surface(self, start, way):
        """Where a line from inside comes out for the last time, and which way the stone faces there."""
        way = Vector(way).normalized()
        hit = self.tree.ray_cast(Vector(start) + way * 4, -way)
        return (hit[0], hit[1]) if hit[0] is not None else (None, None)


def sheets(p, nz, planes, wobble=0.16):
    """
    How far each point is from a few wandering sheets through the stone, with
    a sign that changes across every one of them.
    """
    f = None
    for i, (d, o) in enumerate(planes):
        g = p @ d - o + wobble * nz(p + i * 7.7, 1.4, 2)
        # The two together are nought where either is, and near either one
        # this is as good as how far off it is.
        f = g if f is None else f * g / (np.abs(f) + np.abs(g) + 1e-6)
    return f


class Lode(Model):
    """A model that is several chunks, each on its own and each in the same place."""

    def chunk(self, name, stone, gems, pattern, tone, sheet=None, spill=None, block=None):
        """
        `gems` is (shape, matrix, colour, uv) for each crystal, `pattern(points)`
        the u of each corner, `sheet(points)` the v, and `tone(points, bulge)`
        how light or dark. `spill` is the colour the crystals throw on it.
        `block(points)` is which block each is in, for stone that has slipped:
        a triangle over the joint takes the pattern of the block its middle is
        in, or the whole of the pattern would run across it.
        """
        # Measured with the crystals on. What collides is a ball of the
        # chunk's own scale, so its furthest point is a known way out.
        loose = np.array([(g[1] @ p)[:] for g in gems for p in g[0][0]])
        solid, mid = stone.pts, stone.centre
        far = np.linalg.norm(np.concatenate([solid, loose]) - mid, axis=1).max()
        fit = SHAPE['extent'] / far
        put = Matrix.Diagonal((fit, fit, fit, 1)) @ Matrix.Translation(-Vector(mid))
        tri = np.array(stone.faces)
        middle = stone.pts[tri].mean(1)
        if block:
            # Asked a little way in. The wall that a slip lays bare IS the
            # joint, and on it which block it is comes down to a hair.
            side = np.cross(stone.pts[tri[:, 1]] - stone.pts[tri[:, 0]], stone.pts[tri[:, 2]] - stone.pts[tri[:, 0]])
            side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
            whose = block(middle - side * 0.04)
            edges = {}
            for f, t in enumerate(stone.faces):
                for a, b in zip(t, t[1:] + t[:1]):
                    edges.setdefault((min(a, b), max(a, b)), []).append(f)
            beside = [[] for _ in stone.faces]
            for pair in edges.values():
                for f in pair:
                    beside[f] += [g for g in pair if g != f and side[f] @ side[g] > 0.75]
            # And one that disagrees with all that lie flat with it gives way.
            for _ in range(3):
                whose = np.array([np.bincount([whose[f]] + [whose[g] for g in beside[f]]).argmax() if len(beside[f]) > 1 else whose[f] for f in range(len(whose))])
        u = np.stack([pattern(stone.pts[tri[:, j]], whose) if block else pattern(stone.pts[tri[:, j]]) for j in range(3)], 1)
        v = sheet(stone.pts) if sheet else np.zeros(len(stone.pts))
        k = tone(stone.pts, stone.bulge())
        # Nothing sits on a wall without darkening it where they touch.
        feet = np.array([(g[1] @ V(0, 0, 0))[:] for g in gems])
        k = k * np.array([1 - 0.55 * math.exp(-(np.linalg.norm(feet - p, axis=1).min() / 0.065) ** 2) for p in stone.pts])
        light = np.array([math.exp(-(np.linalg.norm(loose - p, axis=1).min() / 0.09) ** 2) for p in stone.pts])
        find = KDTree(len(stone.pts))
        for i, p in enumerate(stone.pts):
            find.insert(put @ Vector(p), i)
        find.balance()
        which = KDTree(len(tri))
        for i, p in enumerate(middle):
            which.insert(put @ Vector(p), i)
        which.balance()

        def colour(q):
            i = find.find(q)[1]
            return shade(mix(WHITE, spill, 0.55 * light[i]) if spill else WHITE, k[i])

        def facts(q, c):
            i, f = find.find(q)[1], which.find(c)[1]
            j = min(range(3), key=lambda j: (put @ Vector(stone.pts[tri[f, j]]) - q).length_squared)
            # The exporter writes the second one upside down.
            return u[f, j], 1 - v[i]
        self.add(([Vector(p) for p in stone.pts], stone.faces), name, 'stone', colour, put, uv=facts)
        for shape, m, paint, uv in gems:
            how = None
            if uv:
                back = (put @ m).inverted()
                how = lambda q, c, back=back, uv=uv: uv(back @ q, back @ c)  # noqa: E731
            self.add(shape, name, 'gem', paint, put @ m, local=True, closed=len(shape) > 2, uv=how)
        r = np.linalg.norm(solid - mid, axis=1) * fit
        print(f'MODEL {self.name}: {name} stone {r.min():.2f} to {r.max():.2f} out, middling {np.median(r):.2f}, {len(gems)} crystals')

    def out(self):
        nodes = {node for node, _ in self.bits}
        self.finish(os.path.join(out_dir, self.name + '.glb'), ao_reach=0.7, ao_strength=0.8, grime=0.06, alone=nodes, crease=LOOK['crease'])


# ---------------------------------------------------------------- crystals

def prism(r, length, sides=6, tip=0.3, rng=None, taper=0.88, sink=0.0, broken=False):
    """
    One crystal along z from `-sink`, with a point on it. No two sides are the
    same width and the point is off the middle, as they are. A `broken` one
    ends in a slanted flat instead.
    """
    k = [1 + (rng.random() - 0.5) * 0.36 for _ in range(sides)]
    a = [(j + (rng.random() - 0.5) * 0.3) / sides * TAU for j in range(sides)]
    foot = [V(math.cos(b) * r * w, math.sin(b) * r * w, -sink) for b, w in zip(a, k)]
    walls = [(j, (j + 1) % sides, sides + (j + 1) % sides, sides + j) for j in range(sides)]
    if broken:
        s = 0.8 * r / length
        top = [V(p.x * taper, p.y * taper, length * (0.8 + s * math.cos(b))) for p, b in zip(foot, a)]
        return foot + top, walls + [tuple(range(sides, 2 * sides))]
    neck = length * (1 - tip)
    top = [V(p.x * taper, p.y * taper, neck * (0.88 + rng.random() * 0.24)) for p in foot]
    point = V((rng.random() - 0.5) * r * 0.6, (rng.random() - 0.5) * r * 0.6, length)
    return foot + top + [point], walls + [(sides + j, sides + (j + 1) % sides, 2 * sides) for j in range(sides)]


def spike(r, length, rng, sink=0.02):
    """Only the point of one, for a crust of them."""
    foot = [V(math.cos(j / 6 * TAU) * r, math.sin(j / 6 * TAU) * r, -sink) for j in range(6)]
    return foot + [V((rng.random() - 0.5) * r * 0.7, (rng.random() - 0.5) * r * 0.7, length)], [(j, (j + 1) % 6, 6) for j in range(6)]


def crystal_paint(length, deep, mid, tip):
    """Dark where it is rooted, its own colour up its length, pale at the point."""
    def paint(p):
        t = p.z / length
        return mix(deep, mid, ramp(t, -0.05, 0.6)) if t < 0.6 else mix(mid, tip, ramp(t, 0.6, 1.0))
    return paint


def plant(stone, at, way, r, length, clear=True):
    """
    How deep a crystal has to be set for the whole of its foot to be in the
    stone, or None if this is no place for one: off an edge, or with stone
    in the way of the rest of it.
    """
    m = aim(at, way)
    ring = [V(math.cos(j / 6 * TAU) * r, math.sin(j / 6 * TAU) * r, 0) for j in range(6)]
    if clear and stone.inside([m @ V(0, 0, length * f) for f in (0.35, 0.55, 0.75, 0.95)]).any():
        return None
    for sink in (0.03, 0.045, 0.06, 0.08, 0.10, 0.13, 0.16, 0.20):
        foot = [m @ (p - V(0, 0, sink)) for p in ring]
        if stone.inside(foot).all() and stone.buried(foot):
            return sink
    return None


def tilt(rng, way, by):
    """`way`, knocked up to `by` radians off itself."""
    way = Vector(way).normalized()
    side = way.orthogonal().normalized()
    side.rotate(Matrix.Rotation(rng.random() * TAU, 3, way))
    return (way + side * math.tan(rng.random() * by)).normalized()


# ================================================================ FERRITE

BEDS = LOOK['bands']


def beds(s):
    """How far a bed at `s` stands proud, from the pattern the game paints there."""
    s = (s / LOOK['span']) % 1
    ends = np.array([b[0] for b in BEDS])
    proud = np.array([b[3] for b in BEDS])
    return proud[np.minimum(np.searchsorted(ends, s), len(BEDS) - 1)]


# How each variant broke: how far out its walls are, how high it stands over
# and under the middle, how many blocks it is in and how far they have slipped,
# and how steeply its beds lie.
FORMS = [
    dict(walls=(0.74, 0.98), high=(0.50, 0.74), blocks=3, slip=0.24, dip=0.05),
    dict(walls=(0.92, 1.12), high=(0.34, 0.46), blocks=4, slip=0.06, dip=0.04),
    dict(walls=(0.56, 0.74), high=(0.84, 1.02), blocks=3, slip=0.12, dip=0.08),
    dict(walls=(0.74, 0.98), high=(0.56, 0.78), blocks=4, slip=0.10, dip=0.42),
]


def ferrite(lode, name, seed, faces, form=0, small=False):
    r, nz = np.random.default_rng(seed), Noise(seed)
    rng = random.Random(seed)
    F = dict(walls=(0.70, 1.0), high=(0.45, 0.8), blocks=1, slip=0, dip=0.1) if small else FORMS[form % len(FORMS)]
    # Split by upright joints into a few blocks, each slipped against the next.
    n = F['blocks']
    turn = np.arange(n) / n * TAU + r.random() * 6
    spots = np.stack([np.cos(turn), np.zeros(n), np.sin(turn)], 1) * (0.35 + 0.25 * r.random((n, 1)))
    high, low = r.uniform(*F['high'], n), r.uniform(*F['high'], n)
    slip = (np.arange(n) - (n - 1) / 2) * F['slip'] * (1 if r.random() < 0.5 else -1)
    around = np.arange(7) / 7 * TAU + r.normal(size=7) * 0.22
    walls = np.stack([np.cos(around), r.normal(size=7) * 0.10, np.sin(around)], 1)
    outs = r.uniform(*F['walls'], 7)
    way = r.random() * TAU
    lean = np.array([math.cos(way), math.sin(way)]) * F['dip']
    start = r.random()
    shove = r.uniform(-0.03, 0.12, n)
    c = r.random() * TAU
    chip = np.array([math.cos(c) * 0.95, 0.6, math.sin(c) * 0.95])

    def block(p):
        return cells(p * (1, 0, 1) + 0.05 * nz(p, 1.7)[..., None] * (1, 0, 1), spots) if n > 1 else (0, 9, np.zeros(p.shape[:-1], int))

    def height(p, which):
        """Up through the beds, which slipped with the block they are in."""
        return p[..., 1] + 0.09 * nz(p, 0.8) + 0.02 * nz(p, 2.6) + p[..., 0] * lean[0] + p[..., 2] * lean[1] + slip[which] + start

    def solid(p):
        rough = nz(p + 5, 3.1, 3)
        a, b, which = block(p)
        s = height(p, which)
        d = faceted(p + 0.05 * rough[..., None], walls, outs, 0.03) + shove[which]
        # The hard beds stand out, but not everywhere: they break away in lengths.
        d = d - beds(s) * (0.03 + 0.11 * step(nz(p + 8, 1.5, 2), -0.45, 0.5))
        d = d + 0.10 * nz(p * (1, 0.35, 1), 1.2)
        # Top and bottom part along a bed.
        s = s - start
        d = smax(d, s - high[which] - 0.02 * rough, 0.02)
        d = smax(d, -s - low[which] - 0.02 * rough, 0.02)
        # The joints themselves, opened by weather.
        d = cut(d, 0.055 - (b - a) - 0.05 * nz(p, 2.3), 0.17)
        # Corners knocked off.
        return np.maximum(d, -(np.linalg.norm(p - chip, axis=-1) - 0.34) + 0.03 * rough) + 0.014 * rough
    stone = Carved(solid, faces)

    gems = []
    base = rgb(0xcc7355)
    dirs = spread(r, 1 if small else 4, 0.45)
    for nest, out_way in enumerate(dirs):
        at, out = stone.surface(stone.centre, out_way)
        if at is None:
            continue
        # One nest of them, all much of a mind about which way is up.
        turn = aim((0, 0, 0), out) @ Matrix.Rotation(rng.random() * TAU, 4, 'Z') @ Matrix.Rotation(0.35 + rng.random() * 0.4, 4, 'X')
        side = out.orthogonal().normalized()
        want, got = 3 if small else rng.randint(7, 10), 0
        for i in range(want * 3):
            if got >= want:
                break
            size = (0.36 if small else 0.31) if i == 0 and nest == 0 else (0.18 + rng.random() * 0.06) if i < 3 else 0.055 + rng.random() * 0.055
            s2 = side.copy()
            s2.rotate(Matrix.Rotation(i * 2.4 + rng.random(), 3, out))
            spot = at + s2 * (0 if i == 0 else 0.09 + 0.035 * math.sqrt(i) + rng.random() * 0.07)
            down = stone.tree.ray_cast(spot + out * 0.5, -out)
            if down[0] is None or (down[0] - at).length > 0.42:
                continue
            spin = turn @ Matrix.Rotation((rng.random() - 0.5) * 0.30, 4, 'Y') @ Matrix.Rotation((rng.random() - 0.5) * 0.30, 4, 'X')
            sx, sy, sz = (size * (0.88 + rng.random() * 0.24) for _ in range(3))
            corners = [V(x * sx, y * sy, z * sz) / 2 for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
            # The four corners furthest in have to be in the stone.
            corners.sort(key=lambda p: (spin @ p).dot(out))
            for deep in (0.12, 0.20, 0.28, 0.36):
                m = Matrix.Translation(down[0] - out * size * deep) @ spin
                if stone.inside([m @ p for p in corners[:4]]).all():
                    break
            else:
                continue
            up = (m.to_3x3().inverted() @ out).normalized()
            cube = box(sx, sy, sz, bevel=size * 0.025)

            def lines(p, c, s=(sx, sy, sz), up=up, size=size, many=rng.randint(14, 18)):
                """Which of the lines it grew in, turned a quarter from face to face, and how near it is to its root."""
                ax = max(range(3), key=lambda i: abs(c[i]) / s[i])
                if sum(abs(c[i]) / s[i] > 0.45 for i in range(3)) > 1:
                    return 0, 1 - 2.0      # a bevel, not a face
                return (p[(ax + 1) % 3] / s[(ax + 1) % 3] + 0.5) * many, 1 - min(1, max(0, 0.5 - p.dot(up) / size))
            got += 1
            tint = 0.85 + rng.random() * 0.2
            gems.append(((*cube, [0] * len(cube[1])), m, lambda p, f=tint: shade(base, f), lines))
    lode.chunk(name, stone, gems, lambda p, w: height(p, w) / LOOK['span'], lambda p, b: np.clip(0.80 + 0.24 * b + 0.10 * nz(p, 2.0, 2), 0.3, 1),
               block=lambda p: block(p)[2])


# ================================================================ COBALT

def cobalt(lode, name, seed, faces, form=0, small=False):
    r, nz = np.random.default_rng(seed), Noise(seed)
    rng = random.Random(seed)
    dirs = spread(r, 13, 0.30)
    outs = r.uniform(0.72, 0.98, 13)
    stretch = np.array([1.0, r.uniform(0.74, 0.9), r.uniform(0.9, 1.12)])
    count = 3 if small else 16
    shards = r.uniform(-0.8, 0.8, (count, 3))
    lift = r.uniform(-0.05, 0.09, count)
    veins = [(d, r.uniform(-0.35, 0.35)) for d in spread(r, 1 if small else 3, 0.6)]

    def solid(p):
        q = p / stretch
        rough = nz(p, 3.4, 3)
        a, b, which = cells(q + 0.10 * nz(p, 1.6)[..., None], shards)
        # Broken the way slate and flint break: flat, and off to one side.
        d = faceted(q + 0.05 * rough[..., None], dirs, outs, 0.02) - lift[which]
        if not small:
            d = cut(d, 0.022 - (b - a) * 0.5, 0.10)
        return d + 0.022 * rough
    stone = Carved(solid, faces)

    gems = []
    deep, mid, tip = rgb(0x12317c), rgb(0x3f8ae6), rgb(0xa8d4ff)
    for f, way in enumerate(spread(r, 1 if small else 4, 0.35)):
        big = 1.0 if f == 0 else (0.78 if f == 1 else 0.55)
        v = Vector(way).normalized()
        many = 5 if small else (17 if f == 0 else 11 if f == 1 else 7)
        stubs = 0 if small else (13 if f == 0 else 8 if f == 1 else 4)
        for i in range(many + stubs):
            stub = i >= many
            j = rng.uniform(many * 0.5, many * 1.35) if stub else i
            # Shoulder to shoulder in the middle of the fan, and falling away outside it.
            lean = 0.05 if i == 0 else rng.uniform(0.2, 0.9) if stub else 0.06 + 0.60 * (i / 17) ** 0.8
            side = v.orthogonal().normalized()
            side.rotate(Matrix.Rotation(i * 2.4 + rng.random() * 0.5, 3, v))
            pointing = (v + side * math.tan(lean)).normalized()
            at, out = stone.surface(np.array(stone.centre) + np.array(side[:]) * 0.085 * math.sqrt(j) * (0.55 + 0.45 * big), v)
            if at is None:
                continue
            length = 0.05 + rng.random() * 0.05 if stub else big * (0.74 - 0.48 * math.sqrt(i / 17)) * (0.78 + rng.random() * 0.4)
            rad = 0.014 + rng.random() * 0.012 if stub else big * (0.110 - 0.052 * math.sqrt(i / 17)) * (0.8 + rng.random() * 0.45)
            sink = plant(stone, at, pointing, rad, length)
            if sink is None:
                continue
            k = 0.8 + rng.random() * 0.3
            shape = prism(rad, length, tip=0.24 + rng.random() * 0.14, rng=rng, sink=sink, broken=i in (3, 8) and f < 2)
            gems.append((shape, aim(at, pointing) @ Matrix.Rotation(rng.random() * TAU, 4, 'Z'), crystal_paint(length, shade(deep, k), shade(mid, k), tip), None))
    lode.chunk(name, stone, gems, lambda p: np.zeros(len(p)), lambda p, b: np.clip(0.76 + 0.30 * b + 0.12 * nz(p, 1.8, 2), 0.25, 1),
               sheet=lambda p: sheets(p, nz, veins), spill=rgb(0x5a9cf0))


# ================================================================ AETHERITE

def aetherite(lode, name, seed, faces, form=0, small=False):
    r, nz = np.random.default_rng(seed), Noise(seed)
    rng = random.Random(seed)
    knobs = spread(r, 40, 0.25) * 0.86
    stretch = np.array([1.0, r.uniform(0.80, 0.95), r.uniform(0.95, 1.15)])
    wall = LOOK['span'] * 0.86
    mouth = spread(r, 1, 0.8)[0]
    other = np.cross(mouth, spread(r, 1, 0.8)[0])
    other = other / np.linalg.norm(other) - mouth * 0.55
    other /= np.linalg.norm(other)
    third = -(mouth + other) + np.cross(mouth, other) * r.uniform(-0.8, 0.8)
    third /= np.linalg.norm(third)
    gape = r.uniform(0.30, 0.38)
    bowl = r.uniform(0.50, 0.55)
    splits = [(d, r.uniform(-0.25, 0.25)) for d in spread(r, 2, 0.6)]

    def hide(p):
        """How far in from the hide, before anything was broken."""
        q = p / stretch
        a, b, _ = cells(q, knobs)
        return -(np.linalg.norm(q, axis=-1) - 0.93 - 0.09 * nz(p, 1.3) - 0.10 * (0.5 - step(a, 0.0, 0.40)) - 0.012 * nz(p, 6, 2))

    def hollow(p, depth):
        """How far into the hollow."""
        return depth - wall - 0.04 * nz(p + 3, 2.2, 2)

    def great(p):
        """The great break. Not a clean cut: it stepped as it went."""
        return p @ mouth - gape - 0.12 * nz(p + 9, 1.7, 2) - 0.05 * np.round(nz(p, 2.6) * 2.5) / 2.5

    def flaked(p):
        """The bowl and the chip."""
        jag = nz(p + 9, 1.7, 2)
        return np.maximum(bowl - np.linalg.norm(p - other * 1.25 * stretch, axis=-1), 0.62 - np.linalg.norm(p - third * 1.40, axis=-1)) + 0.03 * jag

    def solid(p):
        depth = hide(p)
        d = np.maximum(-depth, hollow(p, depth))
        d = np.maximum(d, great(p))
        # Neither may come within reach of the hollow, whatever its shape.
        stop = -hollow(p, depth) - 0.10
        # A bowl flaked out of the wall, as deep as its bands go, and a place
        # where only the rind has gone. Neither reaches the hollow: one that
        # grazed it would leave it in islands, and one that went through would
        # have the sky in it.
        d = np.maximum(d, np.minimum(flaked(p), stop))
        # And the hide has split, though not right through.
        return cut(d, 0.030 - np.abs(sheets(p, nz, splits, 0.22)) - 0.02 * nz(p + 4, 1.9), 0.035)
    if small:
        # A shard of the wall, and not the whole nut.
        whole, off = solid, mouth * -0.62

        def solid(p):  # noqa: F811
            return np.maximum(whole(p * 0.5 + off) * 2, np.linalg.norm(p, axis=-1) - 0.75 + 0.15 * nz(p, 1.5, 2))
        real = lambda p: p * 0.5 + off  # noqa: E731
    else:
        real = lambda p: p  # noqa: E731
    stone = Carved(solid, faces)
    size = 2.0 if small else 1.0

    # The lining. On the wall of the hollow and nowhere else, facing across it.
    inner = np.abs(hollow(real(stone.pts), hide(real(stone.pts)))) < 0.025
    spots = []
    for i, p in enumerate(stone.pts):
        q = real(p)
        if inner[i] and stone.normals[i] @ (-q / max(1e-6, np.linalg.norm(q))) > 0.3:
            spots.append((p, stone.normals[i]))
    # More places than there are corners: part way along to a near neighbour.
    more = []
    for p, n in spots:
        for q, m in spots:
            if 0.02 < np.linalg.norm(p - q) < 0.15 * size and r.random() < 0.35:
                t = r.random()
                hit = stone.tree.find_nearest(Vector(p * (1 - t) + q * t))
                more.append((np.array(hit[0][:]), np.array(hit[1][:])))
    spots = spots + more
    order = list(r.permutation(len(spots)))
    # The crust comes in patches, and between them the wall is bare.
    patches = [spots[i][0] for i in order[:10]]
    gems, taken = [], []
    deep, mid, tip = rgb(0x1d6b52), mix(ORE, rgb(0x46cf9c), 0.4), mix(ORE, WHITE, 0.55)
    for kind, most, apart in (('great', 0 if small else 5, 0.26), ('good', 4 if small else 22, 0.115), ('crust', 14 if small else 110, 0.036)):
        got = 0
        for i in order:
            if got >= most:
                break
            p, n = spots[i]
            if any(np.linalg.norm(p - q) < apart * size for q in taken):
                continue
            # The great ones stand up from the back, out toward the mouth.
            if (kind == 'great' and real(p) @ mouth > -0.15) or (kind != 'crust' and hide(real(p)[None])[0] < wall - 0.08):
                continue
            if kind == 'crust' and not small and min(np.linalg.norm(p - q) for q in patches) > 0.17:
                continue
            way = tilt(rng, Vector(n), 0.35) if kind != 'great' else tilt(rng, (Vector(n) + Vector(mouth) * 1.2).normalized(), 0.25)
            length = {'great': 0.52 + rng.random() * 0.34, 'good': 0.17 + rng.random() * 0.17, 'crust': 0.045 + rng.random() * 0.045}[kind] * size
            rad = length * ({'great': 0.13, 'good': 0.13, 'crust': 0.45}[kind] + rng.random() * 0.035)
            sink = plant(stone, Vector(p), way, rad, length)
            # And none so near the lip that its side would come out of the break.
            if sink is None or max(great(real(p)[None])[0], flaked(real(p)[None])[0]) > -(1.5 * rad / size + 0.01):
                continue
            k = 0.8 + rng.random() * 0.35
            shape = spike(rad, length, rng, sink) if kind == 'crust' else prism(rad, length, tip=0.30 + rng.random() * 0.12, rng=rng, sink=sink)
            paint = crystal_paint(length, shade(deep, k), shade(mid, k), tip) if kind != 'crust' else crystal_paint(length * 1.4, shade(deep, k), shade(mid, k), tip)
            gems.append((shape, aim(p, way) @ Matrix.Rotation(rng.random() * TAU, 4, 'Z'), paint, None))
            taken.append(p)
            got += 1
    lode.chunk(name, stone, gems, lambda p: hide(real(p)) / LOOK['span'], lambda p, b: np.clip(0.80 + 0.22 * b + 0.12 * nz(p, 2.0, 2), 0.3, 1),
               sheet=lambda p: sheets(real(p), nz, splits, 0.22), spill=rgb(0x8fe0b8))


# ================================================================

make = {'ferrite': ferrite, 'cobalt': cobalt, 'aetherite': aetherite}[WHICH]
lode = Lode(WHICH, 5)
if WHICH == 'ferrite':
    GRAINED.add('gem')
SEED = SHAPE['seed'] + 1000 * list(FACTS['ORE']).index(WHICH)
for i in range(SHAPE['variants']):
    make(lode, f'rock{i}', SEED + i, SHAPE['faces'], form=i)
for i in range(SHAPE['bits']):
    make(lode, f'bit{i}', SEED + 500 + i, SHAPE['bitFaces'], small=True)
lode.out()
