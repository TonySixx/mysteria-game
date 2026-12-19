"""Vertex colours: hand-painted shading accents (COLOR_0), emissive masks (COLOR_1), baked AO.

COLOR_0 multiplies the slot's base colour in the game (ARCHITECTURE section 9). Keep it light:
white = unchanged, darker = shading accent / ambient occlusion. COLOR_1 is a grey emissive
mask for shaders (white = glows). Colours passed in are linear RGB (use `materials.hex_color`).

AO is computed by ray casting against the asset's own meshes with a fixed, cosine-weighted
Fibonacci ray set, so it is fully deterministic (no render engine, no sampling noise).
"""

from __future__ import annotations

import math
from typing import Callable, Iterable, Sequence

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

COLOR0 = "Col"
EMISSIVE = "Emissive"


def layer(obj: bpy.types.Object, name: str = COLOR0, default=(1.0, 1.0, 1.0, 1.0)):
    """Gets or creates a per-corner byte colour attribute. COLOR0 is kept first and active."""
    me = obj.data
    if name != COLOR0 and me.color_attributes.get(COLOR0) is None:
        layer(obj, COLOR0)  # COLOR_0 must exist (white) so this one exports as COLOR_1+
    attr = me.color_attributes.get(name)
    if attr is None:
        attr = me.color_attributes.new(name, "BYTE_COLOR", "CORNER")
        for d in attr.data:
            d.color = default
    main = me.color_attributes.get(COLOR0)
    if main is not None:
        me.color_attributes.active_color = main
        me.color_attributes.render_color_index = list(me.color_attributes).index(main)
    return me.color_attributes[name]


def paint(obj: bpy.types.Object, fn: Callable[[Vector, Vector, bpy.types.MeshPolygon], Sequence[float]],
          name: str = COLOR0, multiply: bool = False) -> bpy.types.Object:
    """Calls `fn(world_position, world_face_normal, polygon)` per face corner -> (r, g, b[, a])."""
    attr = layer(obj, name)
    me = obj.data
    mw = obj.matrix_world
    nm = mw.to_3x3().inverted_safe().transposed()
    for poly in me.polygons:
        n = (nm @ poly.normal).normalized()
        for li in poly.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            c = tuple(fn(co, n, poly))
            c = c if len(c) == 4 else (*c, 1.0)
            if multiply:
                old = attr.data[li].color
                c = (old[0] * c[0], old[1] * c[1], old[2] * c[2], old[3] * c[3])
            attr.data[li].color = c
    return obj


def gradient(obj: bpy.types.Object, bottom=(0.7, 0.7, 0.75), top=(1.0, 1.0, 1.0), axis: int = 2,
             lo: float | None = None, hi: float | None = None, name: str = COLOR0, multiply: bool = True) -> bpy.types.Object:
    """Linear gradient along a world axis (darker feet, lighter crown - classic hand-painted look)."""
    coords = [(obj.matrix_world @ v.co)[axis] for v in obj.data.vertices]
    lo = min(coords) if lo is None else lo
    hi = max(coords) if hi is None else hi
    span = (hi - lo) or 1.0

    def fn(co, _n, _p):
        t = min(1.0, max(0.0, (co[axis] - lo) / span))
        return tuple(bottom[i] + (top[i] - bottom[i]) * t for i in range(3))

    return paint(obj, fn, name, multiply)


def emissive_mask(obj: bpy.types.Object, value: float | Callable[[Vector, Vector, bpy.types.MeshPolygon], float] = 1.0) -> bpy.types.Object:
    """Writes COLOR_1 (grey emissive mask). `value` is a constant or a per-corner function."""
    if callable(value):
        return paint(obj, lambda co, n, p: (value(co, n, p),) * 3, EMISSIVE)
    return paint(obj, lambda co, n, p: (value,) * 3, EMISSIVE)


def _hemisphere(samples: int) -> list[Vector]:
    """Cosine-weighted Fibonacci directions around +Z (fixed set -> deterministic)."""
    golden = math.pi * (3.0 - math.sqrt(5.0))
    dirs = []
    for i in range(samples):
        u = (i + 0.5) / samples
        r = math.sqrt(u)
        phi = i * golden
        dirs.append(Vector((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1.0 - u)))))
    return dirs


def _bvh(objs: Iterable[bpy.types.Object]) -> BVHTree:
    verts: list = []
    polys: list = []
    dg = bpy.context.evaluated_depsgraph_get()
    for obj in objs:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(dg)
        me = ev.to_mesh()
        base = len(verts)
        mw = obj.matrix_world
        verts.extend(mw @ v.co for v in me.vertices)
        polys.extend([base + i for i in p.vertices] for p in me.polygons)
        ev.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys, epsilon=0.0)


def bake_ao(objs: Sequence[bpy.types.Object], samples: int = 48, distance: float = 0.4, strength: float = 0.85,
            occluders: Sequence[bpy.types.Object] | None = None, floor: bool = True, name: str = COLOR0,
            bias: float = 1e-3) -> None:
    """Ambient occlusion into COLOR_0 (multiplied with what is there).

    `distance` = how far occluders count (world units, ~ a quarter of the object size);
    `floor=True` adds the table (z = 0 plane) as an occluder, darkening feet like contact
    shadows. Per-corner, so hard edges keep crisp AO. Cost ~ corners x samples ray casts:
    fine for pieces (<= 10k tris); bake boards to a texture instead (`bake.bake_texture`).
    """
    tree = _bvh(occluders if occluders is not None else objs)
    dirs = _hemisphere(samples)
    up = Vector((0.0, 0.0, 1.0))
    for obj in objs:
        if obj.type != "MESH":
            continue
        attr = layer(obj, name)
        me = obj.data
        mw = obj.matrix_world
        nm = mw.to_3x3().inverted_safe().transposed()
        cache: dict = {}
        for poly in me.polygons:
            n = (nm @ poly.normal).normalized()
            centre = mw @ poly.center
            rot = up.rotation_difference(n)
            world_dirs = [rot @ d for d in dirs]
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                key = (vi, round(n.x, 4), round(n.y, 4), round(n.z, 4))
                if key not in cache:
                    co = mw @ me.vertices[vi].co
                    origin = co.lerp(centre, 0.04) + n * bias
                    hits = 0
                    for d in world_dirs:
                        loc, _nrm, _idx, dist = tree.ray_cast(origin, d, distance)
                        if loc is not None:
                            hits += 1
                        elif floor and d.z < -1e-6:
                            t = -origin.z / d.z
                            if 0.0 < t <= distance:
                                hits += 1
                    ao = 1.0 - hits / samples
                    cache[key] = 1.0 - strength * (1.0 - ao)
                v = cache[key]
                old = attr.data[li].color
                attr.data[li].color = (old[0] * v, old[1] * v, old[2] * v, old[3])
