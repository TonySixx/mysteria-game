"""Optional texture baking with Cycles (CPU, fixed seed, no denoiser -> reproducible).

Typical uses:
- procedural stone/ornament shading -> a base colour texture (`bake_texture(..., 'DIFFUSE')`
  then `materials.set_base_texture`), so the game gets the painted look without the nodes;
- painted light for the board (`'COMBINED'` with the scene's lights) -> base colour texture;
- ambient occlusion -> texture on UV1 (`'AO'`, then `set_occlusion_texture`).

All objects baked into one image need non-overlapping UVs in the chosen layer
(`uv.smart`/`uv.lightmap`). Textures must stay <= 1024 px (board 2048).
"""

from __future__ import annotations

from typing import Sequence

import bpy

from .uv import UV0, UV1

_PASS_FILTERS = {
    "DIFFUSE": {"COLOR"},
    "COMBINED": {"DIRECT", "INDIRECT", "DIFFUSE", "GLOSSY", "TRANSMISSION", "EMIT"},
}


def _cycles(samples: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.device = "CPU"
    cy.samples = samples
    cy.seed = 0
    cy.use_animated_seed = False
    cy.use_denoising = False
    if hasattr(cy, "use_adaptive_sampling"):
        cy.use_adaptive_sampling = False


def bake_texture(objs: Sequence[bpy.types.Object], name: str, size: int = 512, bake_type: str = "DIFFUSE",
                 samples: int = 16, margin: int = 4, uv_layer: str = UV0, float_buffer: bool = False) -> bpy.types.Image:
    """Bakes `bake_type` ('DIFFUSE' colour only, 'COMBINED', 'AO', 'EMIT', 'NORMAL') of `objs`
    into a new packed image `name` (size x size) and returns it."""
    if size > 2048:
        raise ValueError("textures are limited to 2048 px (1024 for everything but the board)")
    _cycles(1 if bake_type in ("DIFFUSE", "EMIT", "NORMAL") else samples)
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=float_buffer)
    if bake_type == "AO" or bake_type == "NORMAL":
        img.colorspace_settings.name = "Non-Color"
    temp_nodes = []
    for obj in objs:
        for mat in obj.data.materials:
            if mat is None:
                continue
            nodes = mat.node_tree.nodes
            node = nodes.new("ShaderNodeTexImage")
            node.image = img
            node.select = True
            nodes.active = node
            temp_nodes.append((mat, node))
    view_layer = bpy.context.view_layer
    for o in view_layer.objects:
        o.select_set(False)
    for obj in objs:
        obj.select_set(True)
        if uv_layer in obj.data.uv_layers:
            obj.data.uv_layers.active = obj.data.uv_layers[uv_layer]
    view_layer.objects.active = objs[0]
    kwargs = dict(type=bake_type, margin=margin, use_clear=True, target="IMAGE_TEXTURES")
    if bake_type in _PASS_FILTERS:
        kwargs["pass_filter"] = _PASS_FILTERS[bake_type]
    with bpy.context.temp_override(active_object=objs[0], selected_objects=list(objs), selected_editable_objects=list(objs)):
        bpy.ops.object.bake(**kwargs)
    for mat, node in temp_nodes:
        mat.node_tree.nodes.remove(node)
    for obj in objs:
        if UV0 in obj.data.uv_layers:
            obj.data.uv_layers.active = obj.data.uv_layers[UV0]
    img.pack()
    return img


def set_occlusion_texture(mat: bpy.types.Material, image: bpy.types.Image, uv_layer: str = UV1) -> None:
    """Exports `image` as the glTF occlusionTexture (three.js `aoMap`) read from `uv_layer`."""
    nt = mat.node_tree
    group = bpy.data.node_groups.get("glTF Material Output")
    if group is None:
        group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    gnode = next((n for n in nt.nodes if n.type == "GROUP" and n.node_tree == group), None) or nt.nodes.new("ShaderNodeGroup")
    gnode.node_tree = group
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    uv = nt.nodes.new("ShaderNodeUVMap")
    uv.uv_map = uv_layer
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(uv.outputs["UV"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs[0], gnode.inputs["Occlusion"])
