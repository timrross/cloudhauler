"""
A small kit of shapes, and the baking and export that every model shares.

Everything is built in the GAME'S axes, x to starboard, y up, nose at minus z,
and exported without turning it, so a number here is the same number as in
src/data.js.

A Model collects geometry by (node, material). Colour is per vertex. At the
end each vertex colour is multiplied by how much sky that spot can see, worked
out with rays, so creases, undersides and gaps are dark at no cost in game.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

TAU = math.pi * 2
# The materials with a grain. The rest get no coordinates for one, because a
# seam in the coordinates is a second copy of every corner along it.
GRAINED = {'canvas', 'paint', 'shell', 'frame', 'stone'}
# Lit from inside, so no shade and no dirt.
LIT = {'glow', 'lamp', 'lens'}


def rgb(h):
    """0xRRGGBB as painted on screen, to the linear light the renderer wants."""
    out = []
    for shift in (16, 8, 0):
        c = ((h >> shift) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def shade(c, k):
    return tuple(min(1, v * k) for v in c)


def lerp(a, b, t):
    return a + (b - a) * t


def mix(a, b, t):
    t = min(1, max(0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def ramp(x, a, b):
    """0 at a, 1 at b, eased, whichever way round they are."""
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def V(x, y, z):
    return Vector((x, y, z))


# ---------------------------------------------------------------- shapes
# Each returns (points, faces) and, if it is round, which band of it each face
# is in. Two faces in one band are one curved surface however few sides it is
# drawn with, so they share their corners: it looks rounder and it is half the
# size in the file. Everything else is creased where it bends sharply.
#
# A shape may also say how near each point is to a corner that gets rubbed, 0
# to 1. `add` takes an `edge` colour, and that is where it goes.

def grid(rows, close=False, flip=False):
    """Skin rows of points together. `close` joins each row into a ring."""
    n = len(rows[0])
    pts = [p for row in rows for p in row]
    faces = []
    for i in range(len(rows) - 1):
        for j in range(n if close else n - 1):
            k = (j + 1) % n
            f = (i * n + j, i * n + k, (i + 1) * n + k, (i + 1) * n + j)
            faces.append(f[::-1] if flip else f)
    return pts, faces


def solid(rows):
    """Rings skinned and closed at both ends."""
    pts, faces = grid(rows, close=True)
    n = len(rows[0])
    faces.append(tuple(range(n))[::-1])
    faces.append(tuple(range(len(pts) - n, len(pts))))
    return pts, faces


def lathe(profile, seg=16, squash=1.0, loop=False):
    """Spin [z, r] about z. `loop` joins the last to the first, for a wall."""
    prof = list(profile) + ([profile[0]] if loop else [])
    # A tip is a hair wide and not a point, and small enough that `add` closes
    # it even on a model built four times life size, as the cabin is.
    rows = [[V(math.cos(a) * max(r, 1e-5), math.sin(a) * max(r, 1e-5) * squash, z)
             for a in (j / seg * TAU for j in range(seg))] for z, r in prof]
    pts, faces = grid(rows, close=True)
    return pts, faces, [i // seg + 1 for i in range(len(faces))]


def box(sx, sy, sz, bevel=0.0, worn=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2 if worn else 1, affect='EDGES', profile=0.5)
    pts, faces = drain(bm)
    if not worn:
        return pts, faces
    # On the bend itself, which is where two sides are both nearly reached.
    near = [sum(abs(c) > s / 2 - bevel * 0.7 for c, s in zip(p, (sx, sy, sz))) for p in pts]
    return pts, faces, [0] * len(faces), [1 if k >= 2 else 0 for k in near]


def drain(bm):
    bm.verts.index_update()
    out = [v.co.copy() for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return out


def ball(r, seg=12, rings=8, squash=(1, 1, 1), cut=1.0):
    """A sphere about z, or the front `cut` of one."""
    rows = []
    for i in range(rings + 1):
        a = i / rings * math.pi * cut
        rows.append((-math.cos(a) * r, math.sin(a) * r))
    pts, faces, _ = lathe(rows, seg)
    return [V(p.x * squash[0], p.y * squash[1], p.z * squash[2]) for p in pts], faces, [1] * len(faces)


def tube(path, r, seg=6, close=False, flat=1.0, caps=None):
    """A pipe along points. `r` may be a list, one a point. `caps` closes its ends."""
    path = [Vector(p) for p in path]
    n = len(path)
    rr = r if isinstance(r, (list, tuple)) else [r] * n
    rows, up = [], None
    for i, p in enumerate(path):
        a = path[i - 1] if i or close else p
        b = path[(i + 1) % n] if i < n - 1 or close else p
        t = (b - a).normalized()
        if up is None:
            up = V(0, 1, 0) if abs(t.y) < 0.9 else V(1, 0, 0)
        side = t.cross(up).normalized()
        up = side.cross(t).normalized()
        rows.append([p + (side * math.cos(k / seg * TAU) * flat + up * math.sin(k / seg * TAU)) * rr[i]
                     for k in range(seg)])
    if close:
        rows.append(rows[0])
    # Wires do not need stoppers.
    if caps is None:
        caps = max(rr) > 0.013
    pts, faces = solid(rows) if caps and not close else grid(rows, close=True)
    around = (len(rows) - 1) * seg
    return pts, faces, [1 if i < around else 0 for i in range(len(faces))]


def pipe_end(r, deep=0.1, lip=1.18, wall=0.8):
    """The profile of an open pipe's mouth, facing +z: a rolled lip and a bore with a bottom."""
    return [(-r * 0.7, r), (-r * 0.5, r * lip), (-r * 0.05, r * lip), (0, r * (lip + wall) / 2), (-r * 0.1, r * wall),
            (-deep, r * wall * 0.95), (-deep, 0)]


def bore(c, dark, deep=0.02):
    """Paint for a pipe_end: `c` outside and `dark` down the hole."""
    return lambda p: dark if p.z < -deep and math.hypot(p.x, p.y) < 1e-3 else c


def loft(sections, chordwise, normal, profile, both_ends=True):
    """A wing through any number of (leading edge, chord, thickness)."""
    rows = []
    for le, chord, th in sections:
        le = Vector(le)
        top = [le + chordwise * (f * chord) + normal * (k * th / 2) for f, k in profile]
        bot = [le + chordwise * (f * chord) - normal * (k * th / 2) for f, k in profile[::-1] if k > 0]
        rows.append(top + bot)
    return solid(rows)


def strap(surface, path, widths, lift, drop=0.004, crown=0.0):
    """
    A strip laid along (u, v) points of a surface, `widths` across in real
    units, stood `lift` proud with its edges turned down to `drop` below it.
    """
    P = [surface(u, v) for u, v in path]
    n = len(P)
    ww = widths if isinstance(widths, (list, tuple)) else [widths] * n
    rows = []
    for i, p in enumerate(P):
        t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized()
        out = (p - surface.centre(p)).normalized()
        across = t.cross(out).normalized()
        out = across.cross(t).normalized()
        w = ww[i] / 2
        # A little in from each edge the strip is flat, so its edge is sharp.
        rows.append([p - across * w - out * drop, p - across * w * 0.92 + out * lift, p + out * (lift + crown),
                     p + across * w * 0.92 + out * lift, p + across * w - out * drop])
    ends = [[q - (q - P[k]).project((P[k] - surface.centre(P[k])).normalized()) - (P[k] - surface.centre(P[k])).normalized() * drop
             for q in rows[k]] for k in (0, n - 1)]
    rows = [ends[0]] + rows + [ends[1]]
    pts, faces = grid(rows)
    return pts, faces, [0] * len(faces), [1 if i % 5 in (1, 3) else 0 for i in range(len(pts))]


def curve(points, n):
    """A smooth run of `n` points through a few."""
    P = [Vector(p) for p in points]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out, spans = [], len(P) - 3
    for i in range(n):
        x = i / (n - 1) * spans
        k = min(int(x), spans - 1)
        t = x - k
        a, b, c, d = P[k:k + 4]
        out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out


def foil(root, tip, thick_root, thick_tip, chordwise, normal, steps=2,
         profile=((0, 0.0), (0.06, 0.55), (0.3, 1.0), (0.65, 0.8), (1.0, 0.12))):
    """
    A wing, fin or blade. `root` and `tip` are (leading edge, chord length).
    `chordwise` and `normal` are the directions the chord and thickness run.
    """
    rows = []
    for i in range(steps + 1):
        t = i / steps
        le = Vector(root[0]).lerp(Vector(tip[0]), t)
        chord, th = lerp(root[1], tip[1], t), lerp(thick_root, thick_tip, t)
        top = [le + chordwise * (f * chord) + normal * (k * th / 2) for f, k in profile]
        bot = [le + chordwise * (f * chord) - normal * (k * th / 2) for f, k in profile[::-1] if k > 0]
        rows.append(top + bot)
    return solid(rows)


def panel(surface, u0, u1, v0, v1, nu, nv, lift, skirt=True, dome=0.0, drop=0.004, rim=0.0):
    """
    A plate laid on a surface: a patch of `surface(u, v)` stood `lift` proud
    of it with its edges turned down, `drop` below the surface. `dome` swells
    its middle. `rim` is a share of its size kept for a border that can wear.
    """
    e = 1e-3

    def at(u, v, h):
        p = surface(u, v)
        n = (surface(u + e, v) - surface(u - e, v)).cross(surface(u, v + e) - surface(u, v - e))
        n = n.normalized() if n.length > 1e-12 else V(0, 1, 0)
        return p, n, h
    mid = surface((u0 + u1) / 2, (v0 + v1) / 2)
    _, n0, _ = at((u0 + u1) / 2, (v0 + v1) / 2, 0)
    rows = []
    span_u = list(range(nu + 1))
    span_v = list(range(nv + 1))
    if rim:
        span_u = [0, min(0.45, rim * nu)] + span_u[1:-1] + [nu - min(0.45, rim * nu), nu]
        span_v = [0, min(0.45, rim * nv)] + span_v[1:-1] + [nv - min(0.45, rim * nv), nv]
    if skirt:
        span_u = [0] + span_u + [nu]
        span_v = [0] + span_v + [nv]
    out = getattr(surface, 'centre', None)
    sign = 1.0
    if out is not None:
        sign = 1.0 if n0.dot(mid - out(mid)) >= 0 else -1.0
    for a, i in enumerate(span_u):
        row = []
        for b, j in enumerate(span_v):
            edge = skirt and (a in (0, len(span_u) - 1) or b in (0, len(span_v) - 1))
            fu, fv = i / nu, j / nv
            p, n, _ = at(lerp(u0, u1, fu), lerp(v0, v1, fv), 0)
            h = -drop if edge else lift + dome * math.sin(fu * math.pi) * math.sin(fv * math.pi)
            row.append(p + n * sign * h)
        rows.append(row)
    pts, faces = grid(rows, flip=sign < 0)
    k = 1 if skirt else 0
    a, b = len(span_u), len(span_v)
    worn = [1 if (i // b in (k, a - 1 - k) or i % b in (k, b - 1 - k)) else 0 for i in range(len(pts))]
    return pts, faces, [0] * len(faces), worn


# ---------------------------------------------------------------- the model

def place(x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1.0):
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
    return m @ Matrix.Diagonal((s, s, s, 1)) if not isinstance(s, tuple) else m @ Matrix.Diagonal((*s, 1))


def aim(at, direction):
    """Stand something built along z at `at`, with its +z pointing along `direction`."""
    q = Vector(direction).normalized().to_track_quat('Z', 'Y')
    return Matrix.Translation(at) @ q.to_matrix().to_4x4()


MIRROR = Matrix.Diagonal((-1, 1, 1, 1))


class Model:
    def __init__(self, name, seed=7):
        self.name = name
        self.bits = {}
        self.shapes = 0
        self.made = {}
        self.flat = set()
        self.rng = random.Random(seed)

    def add(self, shape, node, mat, colour, m=None, both=False, closed=True, uv=None, vary=0.0, edge=None, local=False, flat=False):
        """
        Put a shape in. `both` puts its mirror image on the other side as well.
        `colour` may be a function of where on the model it is or, if `local`,
        of where on the shape before it was put in place. `flat` is for what
        is painted or sewn on, which throws no shade on what it lies on.
        """
        if both:
            other = colour if local or not callable(colour) else (lambda q: colour(MIRROR @ q))
            self.add(shape, node, mat, colour, m, False, closed, uv, vary, edge, local, flat)
            self.add(shape, node, mat, other, MIRROR @ (m or Matrix()), False, closed, uv, vary, edge, local, flat)
            return
        pts, faces = shape[:2]
        bands = shape[2] if len(shape) > 2 else [0] * len(faces)
        m = m or Matrix()
        bm = bmesh.new()
        worn = shape[3] if len(shape) > 3 and edge else None
        rub = bm.verts.layers.float.new('rub')
        vs = [bm.verts.new(m @ p) for p in pts]
        if worn:
            for v, w in zip(vs, worn):
                v[rub] = w
        mark = bm.faces.layers.int.new('band')
        for f, band in zip(faces, bands):
            loop = [vs[i] for i in f]
            if len(set(loop)) >= 3:
                try:
                    bm.faces.new(loop)[mark] = band
                except ValueError:
                    pass
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
        if closed:
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        elif m.determinant() < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        k = 1 + (self.rng.random() - 0.5) * 2 * vary
        bm.faces.ensure_lookup_table()
        self.shapes += 1
        kept = [(self.shapes, face[mark]) if face[mark] else None for face in bm.faces]
        rubbed = [v[rub] for v in bm.verts]
        p, f = drain(bm)
        if flat:
            self.flat.add(self.shapes)
        # Whose line it was, past any helper that only passes shapes along.
        frame = sys._getframe(1)
        while frame.f_code.co_name in ('add', 'put'):
            frame = frame.f_back
        self.made[self.shapes] = frame.f_lineno
        bit = self.bits.setdefault((node, mat), {'p': [], 'f': [], 'c': [], 'uv': [], 'band': [], 'from': []})
        bit['band'] += kept
        base = len(bit['p'])
        bit['p'] += p
        back = m.inverted() if local else Matrix()
        for q, w in zip(p, rubbed):
            c = shade(colour(back @ q) if callable(colour) else colour, k)
            # Rubbed in places and not in others, as it would be.
            bit['c'].append(mix(c, edge, w * (0.35 + 0.65 * ramp(noise.noise(q * 5.1), -0.25, 0.35))) if w else c)
        bit['from'] += [self.shapes] * len(f)
        for face in f:
            bit['f'].append(tuple(i + base for i in face))
            bit['uv'].append(uv)

    def rivets(self, points, normals, node, mat, colour, r=0.012):
        for p, n in zip(points, normals):
            self.add(lathe([(0, r), (r * 0.8, 0)], 5), node, mat, colour, aim(p, n), closed=False)

    def finish(self, path, ao_reach=1.0, ao_strength=0.85, rays=72, grime=0.12, alone=(), whole=(), weather=None, crease=34, facing=None):
        """
        Build the meshes, bake the shade into their colours, and export.
        `weather(colour, at, normal, open, node, mat)` has the last word on a
        colour, `open` being how much sky the spot can see, 0 to 1.

        `alone` are nodes that move, so nothing shades them but themselves.
        `whole` are nodes sometimes seen without the rest.
        `crease` is the bend, in degrees, past which an edge is drawn sharp.
        `facing` has a function for a (node, material) made of many pieces that
        are one surface: which way it faces at a spot, so no seam is a crease.
        """
        bpy.ops.wm.read_factory_settings(use_empty=True)
        objs = []
        for (node, mat), bit in self.bits.items():
            bit['mat'] = mat
            me = bpy.data.meshes.new(f'{node}.{mat}')
            me.from_pydata(bit['p'], [], bit['f'])
            for poly in me.polygons:
                poly.use_smooth = True
            me.set_sharp_from_angle(angle=math.radians(crease))
            meets = {}
            for poly, band in zip(me.polygons, bit['band']):
                for key in poly.edge_keys:
                    meets.setdefault(key, []).append(band)
            for e in me.edges:
                m = meets.get(e.key, ())
                if len(m) == 2 and m[0] and m[0] == m[1]:
                    e.use_edge_sharp = False
            if facing and (node, mat) in facing:
                me.normals_split_custom_set_from_vertices([facing[node, mat](v.co) for v in me.vertices])
            layer = me.uv_layers.new(name='UVMap')
            for poly, how in zip(me.polygons, bit['uv']):
                n = poly.normal
                ax = max(range(3), key=lambda i: abs(n[i]))
                for li in poly.loop_indices:
                    co = me.vertices[me.loops[li].vertex_index].co
                    if mat not in GRAINED:
                        layer.data[li].uv = (0, 0)
                    elif how:
                        layer.data[li].uv = how(co, poly.center)
                    else:
                        # Along the ship is always along the grain.
                        layer.data[li].uv = ((co.y, co.z) if ax == 0 else (co.x, co.z) if ax == 1 else (co.x, co.y))
            material = bpy.data.materials.get(mat) or bpy.data.materials.new(mat)
            me.materials.append(material)
            ob = bpy.data.objects.new(f'{node}.{mat}', me)
            bpy.context.collection.objects.link(ob)
            objs.append((ob, node, bit))

        def tree(which):
            P, F = [], []
            for ob, node, bit in which:
                b = len(P)
                P += [Vector(p) for p in bit['p']]
                F += [tuple(i + b for i in f) for f, made in zip(bit['f'], bit['from']) if made not in self.flat]
            return BVHTree.FromPolygons(P, F)
        still = [o for o in objs if o[1] not in alone]
        body = tree(still) if still else None
        if body:
            self.bury([o for o in still if o[1] not in whole], body)
        # Rays spread evenly over a half dome, thickest about its middle.
        dome = []
        for i in range(rays):
            r, a = math.sqrt((i + 0.5) / rays), i * 2.399963
            dome.append(V(r * math.cos(a), r * math.sin(a), math.sqrt(max(0, 1 - r * r))))
        total = 0
        for ob, node, bit in objs:
            me = ob.data
            col = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
            t = tree([o for o in objs if o[1] == node]) if node in alone else body
            self.check(ob, bit, t)
            for v in me.vertices:
                if bit['mat'] in LIT:
                    col.data[v.index].color = (*bit['c'][v.index], 1)
                    continue
                q = v.normal.to_track_quat('Z', 'Y')
                start = v.co + v.normal * 0.006
                blocked = 0.0
                for d in dome:
                    hit = t.ray_cast(start, q @ d, ao_reach)
                    if hit[0] is not None:
                        blocked += 1 - (hit[3] / ao_reach) ** 2
                ao = 1 - ao_strength * blocked / rays
                dirt = 1 + grime * noise.noise(v.co * 2.3) + grime * 0.6 * noise.noise(v.co * 9.1)
                c = bit['c'][v.index]
                if weather:
                    c = weather(c, v.co, v.normal, 1 - blocked / rays, node, bit['mat'])
                k = max(0.06, ao) * dirt
                col.data[v.index].color = (min(1, c[0] * k), min(1, c[1] * k), min(1, c[2] * k), 1)
            me.color_attributes.active_color = col
            total += sum(len(p.vertices) - 2 for p in me.polygons)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=False,
                                  export_normals=True, export_texcoords=True, export_materials='EXPORT',
                                  export_vertex_color='ACTIVE', export_animations=False)
        if os.environ.get('COST'):
            # What each line of the script costs, dearest first.
            cost = {}
            for ob, node, bit in objs:
                for poly, made in zip(ob.data.polygons, bit['from']):
                    cost[self.made[made]] = cost.get(self.made[made], 0) + len(poly.vertices) - 2
            for line, n in sorted(cost.items(), key=lambda c: -c[1])[:40]:
                print(f'MODEL {self.name}: line {line}: {n}')
        print(f'MODEL {self.name}: {total} triangles, {len(objs)} meshes')

    def bury(self, objs, tree):
        """
        Take out what can never be seen: faces with something hard up against
        them whichever way you look, from points spread all over each. All over
        matters: a long face can be covered at both ends and in the middle and
        still be in plain sight between.
        """
        gone = 0
        for ob, node, bit in objs:
            me = ob.data
            dead = set()
            for poly in me.polygons:
                q = poly.normal.to_track_quat('Z', 'Y')
                C = [me.vertices[i].co for i in poly.vertices]
                spots = []
                for a, b in zip(C, C[1:] + C[:1]):
                    n = min(12, max(2, math.ceil(max((a - b).length, (a - poly.center).length) / 0.025)))
                    spots += [poly.center + (a - poly.center) * (0.95 * i / n) + (b - poly.center) * (0.95 * j / n)
                              for i in range(n + 1) for j in range(n + 1 - i)]
                if all(tree.ray_cast(at + poly.normal * 0.003, q @ d, 0.12)[0] is not None for d in WIDE for at in spots):
                    dead.add(poly.index)
            if not dead:
                continue
            gone += sum(len(me.polygons[i].vertices) - 2 for i in dead)
            bm = bmesh.new()
            bm.from_mesh(me)
            bm.faces.ensure_lookup_table()
            # The points stay in step with their colours, so only faces go here
            # and the exporter leaves out points that no face uses.
            bmesh.ops.delete(bm, geom=[bm.faces[i] for i in dead], context='FACES_ONLY')
            bm.to_mesh(me)
            bm.free()
            bit['from'] = [m for i, m in enumerate(bit['from']) if i not in dead]
        print(f'MODEL {self.name}: {gone} triangles buried out of sight, left out')

    def check(self, ob, bit, tree):
        """
        Say so if a shape has been put in inside out: shut in close behind its
        drawn side and open to the air on the side that is not drawn. Only one
        side of a face is drawn, so that is a hole you can see through.
        """
        score = {}
        for poly, made in zip(ob.data.polygons, bit['from']):
            near = [0, 0]
            for i, n in enumerate((poly.normal, -poly.normal)):
                q = n.to_track_quat('Z', 'Y')
                for d in CONE:
                    near[i] += tree.ray_cast(poly.center + n * 0.004, q @ d, 3.0)[0] is not None
            s = score.setdefault(made, [0, 0, 0])
            s[0] += poly.area
            s[1] += poly.area * near[0] / len(CONE)
            s[2] += poly.area * near[1] / len(CONE)
        for made, (area, front, behind) in score.items():
            if area > 0.002 and front / area > 0.75 and behind / area < front / area - 0.3:
                print(f'MODEL {self.name}: INSIDE OUT? {ob.name}, line {self.made[made]}: '
                      f'{front / area:.0%} shut in front, {behind / area:.0%} behind')


# Thirty ways to look out from a face, most of them steep and a ring of them nearly flat.
WIDE = [V(math.cos(i * 2.399963) * r, math.sin(i * 2.399963) * r, math.sqrt(1 - r * r)) for i in range(30) for r in [math.sqrt((i + 0.5) / 30) * 0.99]]
CONE = [V(math.cos(a) * r, math.sin(a) * r, math.sqrt(1 - r * r)) for r, a in ((0, 0), (0.5, 0.3), (0.5, 2.4), (0.5, 4.5), (0.85, 1.3), (0.85, 3.4), (0.85, 5.5))]
