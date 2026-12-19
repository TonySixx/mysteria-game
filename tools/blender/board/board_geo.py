"""Geometry builders for the Arcane Sanctum battlefield (bmesh, deterministic).

Everything is modelled in GAME coordinates through `place()` (x right, y up, z toward the
player) and converted to Blender's Z-up space; the glTF exporter converts back (+Y up).
Stylised and chunky: bevelled blocks, chipped corners, slight tilts, no photographic detail.
"""

from __future__ import annotations

import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

import board_layout as L


# --------------------------------------------------------------------------------------------
# basics
# --------------------------------------------------------------------------------------------


def game_matrix(loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)) -> Matrix:
    """Transform authored in game axes (rot = XYZ euler around game x, y(up), z) → Blender."""
    gx, gy, gz = loc
    # game→blender basis: x→x, y(up)→z, z→-y
    basis = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    r = Euler(rot, "XYZ").to_matrix().to_4x4()
    s = Matrix.Diagonal((*scale, 1.0))
    return Matrix.Translation(Vector(L.to_blender(gx, gy, gz))) @ basis @ r @ s @ basis.inverted()


def _rounded(co, nd=5):
    return (round(co.x, nd), round(co.y, nd), round(co.z, nd))


def canonical_order(bm: bmesh.types.BMesh):
    """Sorts vertices and faces by geometry. bisect_plane, holes_fill and remove_doubles hand back
    faces in an order that depends on memory addresses, so the exported index buffers differed
    from run to run (same triangles, permuted); a geometric order makes the build byte-identical."""
    def sort_seq(seq, key):  # BMesh sequences sort by a number: rank by the tuple key first
        seq.index_update()
        rank = {e.index: r for r, e in enumerate(sorted(seq, key=key))}
        seq.sort(key=lambda e: rank[e.index])
        seq.index_update()

    sort_seq(bm.verts, lambda v: (_rounded(v.co), _rounded(v.normal, 3)))
    sort_seq(bm.faces, lambda f: (f.material_index, _rounded(f.calc_center_median()), len(f.verts), tuple(sorted(v.index for v in f.verts))))


def obj_from_bm(name: str, bm: bmesh.types.BMesh, collection=None) -> bpy.types.Object:
    canonical_order(bm)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def set_attr(bm: bmesh.types.BMesh, name: str, value: float):
    """Per-face float attribute (survives joins; read by the bake shader as 'tint'/'kind')."""
    layer = bm.faces.layers.float.get(name) or bm.faces.layers.float.new(name)
    for f in bm.faces:
        f[layer] = value


def chunky_block(rng: random.Random, size, bevel=0.05, segments=2, chips=1, round_top=False) -> bmesh.types.BMesh:
    """Bevelled box centred at the origin (game axes, y up) with a few chipped corners."""
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    # bmesh cube is in Blender axes; scale to game size (x, z, y)
    bmesh.ops.scale(bm, vec=Vector((sx, sz, sy)), verts=bm.verts)
    # irregular: nudge the top vertices a little
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x += rng.uniform(-0.04, 0.04) * sx
            v.co.y += rng.uniform(-0.04, 0.04) * sz
            v.co.z += rng.uniform(-0.03, 0.03) * sy
    bmesh.ops.bevel(
        bm,
        geom=list(bm.edges),
        offset=min(bevel, 0.45 * min(sx, sy, sz)),
        segments=segments,
        profile=0.62 if round_top else 0.5,
        affect="EDGES",
        clamp_overlap=True,
    )
    for _ in range(chips):
        corner = Vector((rng.choice((-1, 1)) * sx / 2, rng.choice((-1, 1)) * sz / 2, sy / 2 if rng.random() < 0.75 else -sy / 2))
        n = corner.normalized()
        n += Vector((rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3)))
        n.normalize()
        depth = rng.uniform(0.12, 0.26) * min(sx, sy, sz)
        co = corner - n * depth
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=n, clear_outer=True)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def transform_bm(bm: bmesh.types.BMesh, m: Matrix):
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)


def merge_into(dst: bmesh.types.BMesh, src: bmesh.types.BMesh):
    """Appends src into dst (copies geometry + float face attributes), frees src."""
    me = bpy.data.meshes.new("_tmp")
    src.to_mesh(me)
    src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def set_material_index(bm: bmesh.types.BMesh, index: int):
    for f in bm.faces:
        f.material_index = index


# --------------------------------------------------------------------------------------------
# prisms / crystals
# --------------------------------------------------------------------------------------------


def prism(sides: int, radius: float, height: float, top_radius=None, y0=0.0, rot=0.0) -> bmesh.types.BMesh:
    bm = bmesh.new()
    top_radius = radius if top_radius is None else top_radius
    bot = []
    top = []
    for i in range(sides):
        a = rot + i * 2 * math.pi / sides
        bot.append(bm.verts.new(L.to_blender(math.cos(a) * radius, y0, math.sin(a) * radius)))
        top.append(bm.verts.new(L.to_blender(math.cos(a) * top_radius, y0 + height, math.sin(a) * top_radius)))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def crystal(rng: random.Random, height: float, radius: float, sides=6) -> bmesh.types.BMesh:
    """Faceted crystal: slightly irregular prism with a pointed, off-centre tip (base at y=0)."""
    bm = bmesh.new()
    rings = []
    shoulder = height * rng.uniform(0.68, 0.8)
    for y, r in ((-0.15 * height, radius * 0.92), (0.0, radius), (shoulder, radius * rng.uniform(0.78, 0.9))):
        ring = []
        for i in range(sides):
            a = i * 2 * math.pi / sides + rng.uniform(-0.12, 0.12)
            rr = r * rng.uniform(0.88, 1.08)
            ring.append(bm.verts.new(L.to_blender(math.cos(a) * rr, y, math.sin(a) * rr)))
        rings.append(ring)
    tip = bm.verts.new(L.to_blender(rng.uniform(-0.12, 0.12) * radius, height, rng.uniform(-0.12, 0.12) * radius))
    for r0, r1 in zip(rings[:-1], rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((rings[-1][i], rings[-1][j], tip))
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def rock(rng: random.Random, size: float, squash=(1.0, 0.8, 1.0), detail=1) -> bmesh.types.BMesh:
    """Chunky faceted rock: icosphere with jittered vertices, flattened facets."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=size)
    for v in bm.verts:
        n = v.co.normalized()
        v.co = n * size * rng.uniform(0.72, 1.12)
    bmesh.ops.scale(bm, vec=Vector((squash[0], squash[2], squash[1])), verts=bm.verts)
    # a flat cut makes it read as a broken stone block rather than a pebble
    if rng.random() < 0.8:
        n = Vector((rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), 1.0)).normalized()
        if rng.random() < 0.5:
            n = -n
        res = bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces), plane_co=n * size * 0.45, plane_no=n, clear_outer=True)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


# --------------------------------------------------------------------------------------------
# outline helpers
# --------------------------------------------------------------------------------------------


def polygon_area_sign(poly) -> float:
    s = 0.0
    for (ax, az), (bx, bz) in L.polygon_edges(poly):
        s += ax * bz - bx * az
    return s


def outward_samples(poly, step):
    """(point, outward normal, tangent, edge_length) samples along a closed polygon."""
    sign = 1.0 if polygon_area_sign(poly) > 0 else -1.0
    out = []
    for (ax, az), (bx, bz) in L.polygon_edges(poly):
        ex, ez = bx - ax, bz - az
        length = math.hypot(ex, ez)
        if length < 1e-6:
            continue
        tx, tz = ex / length, ez / length
        # for a CCW polygon (in x/z with z down-screen) the outward normal is (tz, -tx) * sign
        nx, nz = tz * sign, -tx * sign
        n = max(1, int(round(length / step)))
        for k in range(n):
            t = (k + 0.5) / n
            out.append(((ax + ex * t, az + ez * t), (nx, nz), (tx, tz), length / n))
    return out
