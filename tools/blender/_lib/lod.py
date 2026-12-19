"""Level-of-detail copies (board `lod0`/`lod1`, environment pieces on low/medium tiers).

A LOD is its own asset/GLB named `<asset>-lod1` whose nodes keep the lod0 node names
(`board__slabs`, ...): the node-name check strips the `-lodN` suffix, so runtime code swaps
the file without renaming anything. Build it with `Asset("board-lod1", ...)` and add the
decimated copies under the same part names.
"""

from __future__ import annotations

import math
from typing import Sequence

import bpy

from . import mesh


def decimate(obj: bpy.types.Object, ratio: float = 1.0, planar_deg: float | None = None) -> bpy.types.Object:
    """Reduces `obj` in place: optional planar dissolve (keeps flat slabs crisp), then collapse
    to `ratio` of the remaining triangles."""
    if planar_deg is not None:
        mod = obj.modifiers.new("planar", "DECIMATE")
        mod.decimate_type = "DISSOLVE"
        mod.angle_limit = math.radians(planar_deg)
        mesh.apply_modifiers(obj)
    if ratio < 1.0:
        mod = obj.modifiers.new("collapse", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        mesh.apply_modifiers(obj)
    return obj


def copies(objs: Sequence[bpy.types.Object], ratio: float, suffix: str = "lod1", planar_deg: float | None = None) -> list[bpy.types.Object]:
    """Decimated duplicates of `objs` (modifiers applied first). Blender names get `.<suffix>`;
    the export names come from the part names you give `Asset.add`."""
    out = []
    for obj in objs:
        mesh.apply_modifiers(obj)
        c = mesh.duplicate(obj, f"{obj.name}.{suffix}")
        out.append(decimate(c, ratio, planar_deg))
    return out
