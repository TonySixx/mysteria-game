"""Baked outline hulls (ARCHITECTURE section 6.6: inverted-hull outlines on chunky meshes).

The runtime outline material pushes vertices along their NORMALS by a screen-scaled thickness.
On hard-edged toon meshes split normals would tear the hull open at every sharp edge, so the
pipeline bakes a separate hull mesh: welded vertices, fully smooth normals, no UVs, no vertex
colours, NO material. It is exported as `<asset>__<part>__outline`; the runtime
(`applySlotMaterials`) gives every node with that suffix the outline material in the colour of
the part's slot (`SLOT_SPECS[slot].outline`). Optionally decimated: only the silhouette counts.

Use on tokens, hero medallions, cards and props - never on art planes, gem text or the board.
"""

from __future__ import annotations

import bmesh
import bpy

from . import mesh
from .config import OUTLINE_SUFFIX


def hull(obj: bpy.types.Object, decimate: float = 1.0, weld: float = 1e-4, name: str | None = None) -> bpy.types.Object:
    """Builds the outline hull of a finished mesh part. `Asset.add(..., outline=True)` calls this."""
    mesh.apply_modifiers(obj)
    h = mesh.duplicate(obj, name or (obj.name + OUTLINE_SUFFIX))
    me = h.data
    me.materials.clear()
    for attr in list(me.color_attributes):
        me.color_attributes.remove(attr)
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=weld)
    mesh.canonical_order(bm)
    bm.to_mesh(me)
    bm.free()
    if decimate < 1.0:
        mod = h.modifiers.new("decimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = decimate
        mod.use_collapse_triangulate = True
        mesh.apply_modifiers(h)
    me = h.data
    for p in me.polygons:
        p.use_smooth = True
        p.material_index = 0
    for name_ in ("sharp_edge", "sharp_face"):
        attr = me.attributes.get(name_)
        if attr is not None:
            me.attributes.remove(attr)
    me.update()
    return h
