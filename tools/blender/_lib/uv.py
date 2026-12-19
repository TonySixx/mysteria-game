"""UV helpers. UV0 (`UVMap`) = albedo / art window, UV1 (`UVMap.ao`) = lightmap / AO texture.

The art window of tokens and cards must be a unit square (0..1) so the runtime can place the
card art with `getCardArtFocus` offsets and a circular mask: use `planar(..., bounds=window)`
on the art faces only.
"""

from __future__ import annotations

import math
from typing import Callable

import bmesh
import bpy
from mathutils import Vector

UV0 = "UVMap"
UV1 = "UVMap.ao"


def _uv_layer(bm: bmesh.types.BMesh, name: str):
    return bm.loops.layers.uv.get(name) or bm.loops.layers.uv.new(name)


def _ensure_order(me: bpy.types.Mesh) -> None:
    """Keeps UV0 first (exported as TEXCOORD_0) and active."""
    if UV0 in me.uv_layers:
        me.uv_layers.active = me.uv_layers[UV0]
        me.uv_layers[UV0].active_render = True


def planar(obj: bpy.types.Object, axis: str = "Z", bounds: tuple[float, float, float, float] | None = None,
           faces: Callable[[bmesh.types.BMFace], bool] | None = None, layer: str = UV0,
           flip_u: bool = False) -> bpy.types.Object:
    """Planar projection for faces that point along `axis` ('Z' = top faces, '-Y' = faces toward
    the player, 'X', '-X', 'Y', '-Z'), in object space.

    The image reads upright for a viewer looking at those faces (top faces: up = +Y = away from
    the player). `bounds` = (min_a, min_b, max_a, max_b) in plain object coordinates of the two
    plane axes (Z: x/y, Y: x/z, X: y/z), mapped to 0..1; default = the selected faces' extent.
    Art window of radius r centred at (cx, cy) on a token's top face:
    `planar(obj, 'Z', (cx - r, cy - r, cx + r, cy + r), faces=lambda f: f.normal.z > 0.9)`.
    """
    ax = axis.upper().lstrip("-+")
    neg = axis.startswith("-")
    pick = {"Z": (0, 1), "Y": (0, 2), "X": (1, 2)}[ax]
    mirror_u = (ax == "Y" and not neg) or (ax in ("X", "Z") and neg)
    if flip_u:
        mirror_u = not mirror_u
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = _uv_layer(bm, layer)
    sel = [f for f in bm.faces if faces is None or faces(f)]
    if not sel:
        bm.free()
        raise ValueError(f"planar UV on '{obj.name}': no faces selected")
    if bounds is None:
        a_vals = [l.vert.co[pick[0]] for f in sel for l in f.loops]
        b_vals = [l.vert.co[pick[1]] for f in sel for l in f.loops]
        bounds = (min(a_vals), min(b_vals), max(a_vals), max(b_vals))
    a0, b0, a1, b1 = bounds
    du = (a1 - a0) or 1.0
    dv = (b1 - b0) or 1.0
    for f in sel:
        for l in f.loops:
            u = (l.vert.co[pick[0]] - a0) / du
            l[uv].uv = (1.0 - u if mirror_u else u, (l.vert.co[pick[1]] - b0) / dv)
    bm.to_mesh(obj.data)
    bm.free()
    _ensure_order(obj.data)
    return obj


def box(obj: bpy.types.Object, scale: float = 1.0, layer: str = UV0) -> bpy.types.Object:
    """Cube projection by dominant face normal, `scale` UV units per metre (tiling textures)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = _uv_layer(bm, layer)
    for f in bm.faces:
        n = f.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [(1, 2), (0, 2), (0, 1)][ax]
        for l in f.loops:
            l[uv].uv = (l.vert.co[a] * scale, l.vert.co[b] * scale)
    bm.to_mesh(obj.data)
    bm.free()
    _ensure_order(obj.data)
    return obj


def cylindrical(obj: bpy.types.Object, height: float | None = None, layer: str = UV0) -> bpy.types.Object:
    """Wraps u around Z (0..1 = one turn, seam at +X), v along Z (0..1 over `height` or extent)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = _uv_layer(bm, layer)
    zs = [v.co.z for v in bm.verts]
    z0, z1 = min(zs), max(zs)
    h = height or (z1 - z0) or 1.0
    for f in bm.faces:
        angles = [math.atan2(l.vert.co.y, l.vert.co.x) / (2 * math.pi) % 1.0 for l in f.loops]
        if max(angles) - min(angles) > 0.5:
            angles = [a + 1.0 if a < 0.5 else a for a in angles]
        for l, a in zip(f.loops, angles):
            l[uv].uv = (a, (l.vert.co.z - z0) / h)
    bm.to_mesh(obj.data)
    bm.free()
    _ensure_order(obj.data)
    return obj


def _with_edit_mode(obj: bpy.types.Object, fn) -> None:
    view_layer = bpy.context.view_layer
    for o in view_layer.objects:
        o.select_set(False)
    obj.select_set(True)
    view_layer.objects.active = obj
    with bpy.context.temp_override(active_object=obj, object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        fn()
        bpy.ops.object.mode_set(mode="OBJECT")


def smart(obj: bpy.types.Object, angle_deg: float = 66.0, margin: float = 0.02, layer: str = UV0) -> bpy.types.Object:
    """Smart UV project (deterministic for the same mesh). For baked textures and AO maps."""
    me = obj.data
    if layer not in me.uv_layers:
        me.uv_layers.new(name=layer)
    me.uv_layers.active = me.uv_layers[layer]
    _with_edit_mode(obj, lambda: bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=margin,
                                                          area_weight=0.0, correct_aspect=True, scale_to_bounds=False))
    _ensure_order(me)
    return obj


def lightmap(obj: bpy.types.Object, margin: float = 0.03) -> bpy.types.Object:
    """Non-overlapping second UV set (`UVMap.ao`, exported as TEXCOORD_1) for baked AO/light."""
    me = obj.data
    if UV0 not in me.uv_layers:
        me.uv_layers.new(name=UV0)
    if UV1 not in me.uv_layers:
        me.uv_layers.new(name=UV1)
    me.uv_layers.active = me.uv_layers[UV1]
    _with_edit_mode(obj, lambda: bpy.ops.uv.lightmap_pack(PREF_CONTEXT="ALL_FACES", PREF_PACK_IN_ONE=True,
                                                          PREF_NEW_UVLAYER=False, PREF_MARGIN_DIV=margin * 10))
    _ensure_order(me)
    return obj


def bounds_of(obj: bpy.types.Object, layer: str = UV0) -> tuple[Vector, Vector]:
    """(min, max) of a UV layer - handy in validation of art windows."""
    lay = obj.data.uv_layers[layer]
    us = [d.uv.x for d in lay.data]
    vs = [d.uv.y for d in lay.data]
    return Vector((min(us), min(vs))), Vector((max(us), max(vs)))
