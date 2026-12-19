"""Material slots (`M_*`) for GLB export.

The game replaces every glTF material with the stylised runtime material of its SLOT
(`src/scene/materials/slots.ts`, WP-RENDER - the list and the rules live there). What the
Blender material contributes depends on the slot's `map` mode:

- 'albedo'  (M_Stone, M_Rock, M_Enamel, M_Parchment, M_Leather, M_Cloth, M_Foliage, M_Toon,
             M_Unlit, M_Glow, M_Shadow, M_Emissive_*, M_CardBack): base texture x base colour
             IS the surface colour (palette colour when there is neither);
- 'detail'  (M_Frame, M_Gold, M_Silver, M_Metal, M_Holo): the palette colour is used and a
             base texture MULTIPLIES it - author those textures greyscale (engraving, grain);
- 'ignored' (M_Gem_*, M_Crystal_*, M_Ley_*, M_Glass, M_Art): colour and texture are ignored.

COLOR_0 always multiplies, COLOR_1 is the emissive mask. Optional knobs travel as material
custom properties (glTF extras): intensity, pulse, speed, shine (`slot(..., extras={...})`).
Roughness/metallic only affect Blender previews.

Inside Blender a variant may carry a dot suffix (`M_Frame.gold`, `M_Stone.001`) so one script
can build several assets with different looks; the exporter writes the bare slot name. One
asset may use only one variant per slot.
"""


from __future__ import annotations

import bpy

from . import config

SLOT_EXTRAS = ("intensity", "pulse", "speed", "shine")


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    """'#2EE6D6' (sRGB, as in the style bible) -> linear RGBA for Blender/glTF factors."""
    h = value.lstrip("#")
    if len(h) != 6:
        raise ValueError(f"expected #RRGGBB, got {value!r}")
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), alpha)


def _rgba(color) -> tuple[float, float, float, float]:
    if isinstance(color, str):
        return hex_color(color)
    c = tuple(float(x) for x in color)
    return c if len(c) == 4 else (*c, 1.0)  # type: ignore[return-value]


def _principled(mat: bpy.types.Material):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def check_slot_name(name: str) -> None:
    base = config.normalize_slot_name(name)
    if not config.is_slot_name(base):
        raise ValueError(
            f"material '{name}': '{base}' is not a material slot (src/scene/materials/slots.ts). "
            f"Allowed: {', '.join(config.material_slots())}"
        )


def slot(
    name: str,
    color="#808080",
    *,
    roughness: float = 0.6,
    metallic: float = 0.0,
    emissive=None,
    emissive_strength: float = 1.0,
    alpha: float = 1.0,
    texture: bpy.types.Image | None = None,
    double_sided: bool = False,
    extras: dict | None = None,
) -> bpy.types.Material:
    """Creates (or returns the existing) slot material. Colours: '#RRGGBB' sRGB or linear tuples.

    Re-requesting an existing name returns it unchanged; use a variant suffix
    (`M_Frame.silver`) for a different look of the same slot.
    """
    check_slot_name(name)
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    bsdf = _principled(mat)
    rgba = _rgba(color)
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = rgba
    if emissive is not None:
        bsdf.inputs["Emission Color"].default_value = _rgba(emissive)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        try:
            mat.surface_render_method = "BLENDED"
        except (AttributeError, TypeError):
            pass
    if texture is not None:
        set_base_texture(mat, texture)
    for key, value in (extras or {}).items():
        if key not in SLOT_EXTRAS:
            raise ValueError(f"material '{name}': unknown extras key '{key}' (allowed: {', '.join(SLOT_EXTRAS)})")
        mat[key] = float(value)
    return mat


def set_base_texture(mat: bpy.types.Material, image: bpy.types.Image, uv_layer: str | None = None) -> None:
    """Wires `image` into Base Color (the exporter embeds it as baseColorTexture)."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = _principled(mat)
    tex = next((n for n in nodes if n.type == "TEX_IMAGE" and n.label == "base"), None)
    if tex is None:
        tex = nodes.new("ShaderNodeTexImage")
        tex.label = "base"
        tex.location = (-400, 300)
    tex.image = image
    tex.interpolation = "Linear"
    if uv_layer:
        uv = nodes.new("ShaderNodeUVMap")
        uv.uv_map = uv_layer
        links.new(uv.outputs["UV"], tex.inputs["Vector"])
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)


def load_image(path, name: str | None = None, colorspace: str = "sRGB") -> bpy.types.Image:
    """Loads and packs an image (painted textures from remake-design/artgen, baked maps)."""
    img = bpy.data.images.load(str(path), check_existing=True)
    if name:
        img.name = name
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def assign(obj: bpy.types.Object, *materials: bpy.types.Material, faces_fn=None) -> bpy.types.Object:
    """Sets the object's material slots. With several materials, `faces_fn(polygon) -> index`
    picks a slot per face (e.g. lambda p: 1 if p.normal.z > 0.9 else 0)."""
    me = obj.data
    me.materials.clear()
    for m in materials:
        me.materials.append(m)
    if faces_fn is not None:
        for p in me.polygons:
            p.material_index = int(faces_fn(p))
    return obj
