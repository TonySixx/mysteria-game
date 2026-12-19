"""Contact-sheet preview of a GLB, rendered without the game (`npm run assets:preview`).

    blender -b --factory-startup --python-exit-code 1 -P tools/blender/_lib/preview.py -- in.glb out.png
        [--size 384] [--art some-card.png]

Imports the GLB into an empty scene and shades it with a neutral toon look close to the
runtime: 3-band light ramp (70/160/255 like `toonGradient()`), a soft fresnel rim, emissive
glow on emissive/crystal/gem slots, the card art on `M_Art` faces, and the baked outline hulls
(`__outline` nodes) as dark inverted hulls. Anchors are drawn as small yellow diamonds and the
table plane (y = 0) with the pivot cross, so placement mistakes are visible.

Views (4 x 2 sheet): front, 60, 120, back, 240, 300 degrees at 20 degrees elevation, top,
and the match camera (55 degrees, from the player's side). This is a modelling aid: the
in-game look (`npm run shot` on `?v2=1&dev=models`) is what counts.
"""

from __future__ import annotations

import argparse
import math
import re
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from _lib import config  # noqa: E402
from _lib.materials import hex_color  # noqa: E402
from _lib.scene import reset  # noqa: E402

PALETTE = {
    "M_Frame": "#E8B64A", "M_Gold": "#E8B64A", "M_Silver": "#C8D0E0", "M_Metal": "#3A4566", "M_Holo": "#B9F3FF",
    "M_Gem_Attack": "#FFAA2B", "M_Gem_Health": "#E2324E", "M_Gem_Mana": "#57D4FF", "M_Gem_Rarity": "#A64DFF",
    "M_Ley_Self": "#2EE6D6", "M_Ley_Opponent": "#E83FCB", "M_Glass": "#BFE9FF", "M_CardBack": "#3B2F6E",
    "M_Stone": "#C9CEDC", "M_Rock": "#4A4560", "M_Enamel": "#1E1A4A", "M_Parchment": "#F1E3C2", "M_Leather": "#2E4A6B",
    "M_Shadow": "#120F2E",
}
OUTLINE_DEFAULT = "#1A1240"


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser(prog="preview.py")
    p.add_argument("glb", type=Path)
    p.add_argument("png", type=Path)
    p.add_argument("--size", type=int, default=384, help="pixels per view")
    p.add_argument("--art", type=Path, default=None, help="image shown on M_Art faces")
    return p.parse_args(argv)


def slot_tables():
    """Slot colours and outline colours read from slots.ts (preview only)."""
    text = config.SLOTS_TS.read_text(encoding="utf-8") if config.SLOTS_TS.exists() else ""
    color_hex = dict(re.findall(r"^\s*(\w+): '(#[0-9A-Fa-f]{6})',\s*$", text.split("SLOT_COLOR_HEX", 1)[-1], re.M)) if "SLOT_COLOR_HEX" in text else {}
    outline_consts = {}
    block = re.search(r"const OUTLINE = \{(.*?)\}", text, re.S)
    if block:
        outline_consts = dict(re.findall(r"(\w+): '(#[0-9A-Fa-f]{6})'", block.group(1)))
    outlines = {m.group(1): outline_consts.get(m.group(2), OUTLINE_DEFAULT)
                for m in re.finditer(r"(M_\w+): \{[^}]*outline: OUTLINE\.(\w+)", text)}
    return color_hex, outlines


def slot_of(mat_name: str) -> str:
    return config.normalize_slot_name(mat_name)


def principled_inputs(mat):
    if mat is None or mat.node_tree is None:
        return (0.7, 0.7, 0.7, 1.0), None, (0, 0, 0, 1), 0.0
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        return (0.7, 0.7, 0.7, 1.0), None, (0, 0, 0, 1), 0.0
    base = tuple(bsdf.inputs["Base Color"].default_value)
    image = None
    for link in mat.node_tree.links:
        if link.to_socket == bsdf.inputs["Base Color"]:
            node = link.from_node
            if node.type == "TEX_IMAGE":
                image = node.image
            else:
                for l2 in mat.node_tree.links:
                    if l2.to_node == node and l2.from_node.type == "TEX_IMAGE":
                        image = l2.from_node.image
    emission = tuple(bsdf.inputs["Emission Color"].default_value)
    strength = float(bsdf.inputs["Emission Strength"].default_value)
    return base, image, emission, strength


def toon_material(name, color, image=None, vcol=False, emission=None, emission_strength=0.0, unlit=False,
                  alpha=1.0, rim=0.35, multiply_texture=False):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    rgb = nt.nodes.new("ShaderNodeRGB")
    rgb.outputs[0].default_value = color
    base = rgb.outputs[0]
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(base, mix.inputs["A"])
        nt.links.new(tex.outputs["Color"], mix.inputs["B"])
        base = mix.outputs["Result"]
    if vcol:
        ca = nt.nodes.new("ShaderNodeVertexColor")
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(base, mix.inputs["A"])
        nt.links.new(ca.outputs["Color"], mix.inputs["B"])
        base = mix.outputs["Result"]
    if unlit:
        shaded = base
    else:
        diffuse = nt.nodes.new("ShaderNodeBsdfDiffuse")
        s2rgb = nt.nodes.new("ShaderNodeShaderToRGB")
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.interpolation = "CONSTANT"
        els = ramp.color_ramp.elements
        els[0].position = 0.0
        els[0].color = (70 / 255,) * 3 + (1,)
        els[1].position = 0.6
        els[1].color = (1, 1, 1, 1)
        mid = els.new(0.18)
        mid.color = (160 / 255,) * 3 + (1,)
        nt.links.new(diffuse.outputs[0], s2rgb.inputs[0])
        nt.links.new(s2rgb.outputs["Color"], ramp.inputs["Fac"])
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        nt.links.new(base, mul.inputs["A"])
        nt.links.new(ramp.outputs["Color"], mul.inputs["B"])
        shaded = mul.outputs["Result"]
        if rim > 0:
            lw = nt.nodes.new("ShaderNodeLayerWeight")
            lw.inputs["Blend"].default_value = 0.3
            pw = nt.nodes.new("ShaderNodeMath")
            pw.operation = "POWER"
            pw.inputs[1].default_value = 2.0
            nt.links.new(lw.outputs["Facing"], pw.inputs[0])
            scale = nt.nodes.new("ShaderNodeMath")
            scale.operation = "MULTIPLY"
            scale.inputs[1].default_value = rim
            nt.links.new(pw.outputs[0], scale.inputs[0])
            add = nt.nodes.new("ShaderNodeMix")
            add.data_type = "RGBA"
            add.blend_type = "ADD"
            add.inputs["B"].default_value = (0.75, 0.7, 1.0, 1.0)
            nt.links.new(scale.outputs[0], add.inputs["Factor"])
            nt.links.new(shaded, add.inputs["A"])
            shaded = add.outputs["Result"]
    if emission is not None and emission_strength > 0:
        add = nt.nodes.new("ShaderNodeMix")
        add.data_type = "RGBA"
        add.blend_type = "ADD"
        add.inputs["Factor"].default_value = min(1.0, emission_strength)
        add.inputs["B"].default_value = emission
        nt.links.new(shaded, add.inputs["A"])
        shaded = add.outputs["Result"]
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(shaded, em.inputs["Color"])
    final = em.outputs[0]
    if alpha < 1.0:
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        mix = nt.nodes.new("ShaderNodeMixShader")
        mix.inputs["Fac"].default_value = alpha
        nt.links.new(tr.outputs[0], mix.inputs[1])
        nt.links.new(em.outputs[0], mix.inputs[2])
        final = mix.outputs[0]
        try:
            mat.surface_render_method = "BLENDED"
        except (AttributeError, TypeError):
            pass
    nt.links.new(final, out.inputs["Surface"])
    return mat


def default_art() -> Path | None:
    images = config.REPO_ROOT / "src" / "assets" / "images"
    for name in ("card-art/512/fire-elemental.webp", "fire-elemental.png", "earth-golem.png"):
        if (images / name).exists():
            return images / name
    found = sorted(images.glob("*.png"))
    return found[0] if found else None


def restyle(objs, art_path):
    color_hex, outlines = slot_tables()
    art_img = bpy.data.images.load(str(art_path)) if art_path else None
    cache = {}
    parts_by_name = {o.name: o for o in objs if o.type == "MESH"}
    part_slots = {o.name: slot_of(o.data.materials[0].name) for o in objs if o.type == "MESH" and o.data.materials and o.data.materials[0]}
    for obj in objs:
        if obj.type != "MESH":
            continue
        me = obj.data
        if obj.name.endswith(config.OUTLINE_SUFFIX):
            part = parts_by_name.get(obj.name[: -len(config.OUTLINE_SUFFIX)])
            slot = part_slots.get(part.name, "") if part is not None else ""
            colour = outlines.get(slot, OUTLINE_DEFAULT)
            key = ("outline", colour)
            if key not in cache:
                m = toon_material(f"preview.outline.{colour}", hex_color(colour), unlit=True, rim=0)
                m.use_backface_culling = True
                cache[key] = m
            me.materials.clear()
            me.materials.append(cache[key])
            continue
        has_vcol = len(me.color_attributes) > 0
        for i, mat in enumerate(list(me.materials)):
            if mat is None:
                continue
            slot = slot_of(mat.name)
            family = config.material_slots().get(slot, {}).get("family", "surface")
            mode = config.material_slots().get(slot, {}).get("map", "albedo")
            key = (mat.name, has_vcol)
            if key not in cache:
                base, image, emission, strength = principled_inputs(mat)
                colour = None
                for prefix in ("M_Emissive_", "M_Crystal_"):
                    if slot.startswith(prefix) and slot[len(prefix):] in color_hex:
                        colour = hex_color(color_hex[slot[len(prefix):]])
                if colour is None and mode != "albedo" and slot in PALETTE:
                    colour = hex_color(PALETTE[slot])
                if colour is None:
                    colour = base
                if mode == "ignored":
                    image = None
                if family == "art":
                    m = toon_material(f"preview.{slot}", (1, 1, 1, 1), image=art_img, unlit=True, rim=0)
                elif family in ("emissive", "ley"):
                    m = toon_material(f"preview.{slot}", colour, image=image, vcol=has_vcol, emission=colour, emission_strength=0.9, rim=0)
                elif family in ("crystal", "gem"):
                    m = toon_material(f"preview.{slot}", colour, vcol=False, emission=colour, emission_strength=0.35, rim=0.6)
                elif family == "glass":
                    m = toon_material(f"preview.{slot}", colour, rim=0.8, alpha=0.4)
                elif family == "glow":
                    m = toon_material(f"preview.{slot}", colour, image=image, unlit=True, rim=0, alpha=0.5)
                elif family == "shadow":
                    m = toon_material(f"preview.{slot}", hex_color("#120F2E"), unlit=True, rim=0, alpha=0.5)
                elif family == "unlit":
                    m = toon_material(f"preview.{slot}", colour, image=image, vcol=has_vcol, unlit=True, rim=0)
                else:
                    m = toon_material(f"preview.{slot}", colour, image=image, vcol=has_vcol, rim=0.3 if family != "metal" else 0.5)
                cache[key] = m
            me.materials[i] = cache[key]


def build_outline_hulls(objs, extent):
    for obj in objs:
        if obj.type == "MESH" and obj.name.endswith(config.OUTLINE_SUFFIX):
            mod = obj.modifiers.new("push", "DISPLACE")
            mod.direction = "NORMAL"
            mod.mid_level = 0.0
            mod.strength = -0.012 * extent  # normals are flipped below: push outward
            obj.data.flip_normals()


def anchor_markers(objs, extent):
    mat = toon_material("preview.anchor", hex_color("#FFE14D"), unlit=True, rim=0)
    for obj in objs:
        if obj.type == "EMPTY" and obj.name.startswith(config.ANCHOR_PREFIX):
            me = bpy.data.meshes.new("anchor-marker")
            s = 0.025 * extent
            verts = [(s, 0, 0), (-s, 0, 0), (0, s, 0), (0, -s, 0), (0, 0, s), (0, 0, -s)]
            faces = [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]
            me.from_pydata(verts, [], faces)
            me.materials.append(mat)
            marker = bpy.data.objects.new("anchor-marker", me)
            marker.location = obj.matrix_world.translation
            bpy.context.scene.collection.objects.link(marker)


def ground(extent, center):
    r = max(extent * 1.6, 1.0)
    me = bpy.data.meshes.new("ground")
    n = 64
    verts = [(0, 0, 0)] + [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0) for i in range(n)]
    faces = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    me.from_pydata(verts, [], faces)
    me.materials.append(toon_material("preview.ground", hex_color("#7E86A3"), rim=0))  # moonstone board tone
    obj = bpy.data.objects.new("ground", me)
    obj.location = (center.x, center.y, -0.0005)
    bpy.context.scene.collection.objects.link(obj)
    cross = bpy.data.meshes.new("pivot")
    w, L = 0.004 * extent, 0.12 * extent
    verts = [(-L, -w, 0), (L, -w, 0), (L, w, 0), (-L, w, 0), (-w, -L, 0), (w, -L, 0), (w, L, 0), (-w, L, 0)]
    cross.from_pydata(verts, [], [(0, 1, 2, 3), (4, 5, 6, 7)])
    cross.materials.append(toon_material("preview.pivot", hex_color("#2EE6D6"), unlit=True, rim=0))
    cobj = bpy.data.objects.new("pivot", cross)
    cobj.location = (0, 0, 0.0005)
    bpy.context.scene.collection.objects.link(cobj)


def setup_render(size):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    if hasattr(scene, "eevee"):
        ee = scene.eevee
        if hasattr(ee, "taa_render_samples"):
            ee.taa_render_samples = 16
    world = bpy.data.worlds.new("preview")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = hex_color("#120F2E")
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world
    sun = bpy.data.lights.new("key", "SUN")
    sun.energy = 3.2
    sun.angle = math.radians(5)
    sun.use_shadow = False  # the game has no shadow maps (blob shadows only)
    key = bpy.data.objects.new("key", sun)
    key.rotation_euler = (math.radians(50), 0.0, math.radians(-30))
    scene.collection.objects.link(key)
    render = scene.render
    for prop in render.bl_rna.properties:
        if prop.identifier.startswith("use_stamp_") and prop.type == "BOOLEAN":
            try:
                setattr(render, prop.identifier, False)
            except (AttributeError, TypeError):
                pass
    render.use_stamp = True
    render.use_stamp_note = True
    render.stamp_font_size = max(12, size // 22)
    render.stamp_foreground = (1, 1, 1, 1)
    render.stamp_background = (0.07, 0.06, 0.18, 0.8)


def camera(name, center, radius, azimuth_deg, elevation_deg, fov_deg=30.0, ortho=False):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(fov_deg)
    cam_data.clip_start = radius * 0.01
    cam_data.clip_end = radius * 50
    if ortho:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = radius * 2.3
    cam = bpy.data.objects.new(name, cam_data)
    bpy.context.scene.collection.objects.link(cam)
    dist = radius / math.sin(math.radians(fov_deg) / 2) * 1.08
    az = math.radians(azimuth_deg)
    el = math.radians(elevation_deg)
    # azimuth 0 = player side (-Y in Blender)
    offset = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * dist
    cam.location = center + offset
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return cam


def main():
    args = parse_args()
    reset()
    bpy.ops.import_scene.gltf(filepath=str(args.glb))
    objs = list(bpy.context.scene.objects)
    meshes = [o for o in objs if o.type == "MESH" and not o.name.endswith(config.OUTLINE_SUFFIX)]
    if not meshes:
        raise SystemExit(f"[preview] {args.glb}: no meshes")
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    tris = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for o in meshes:
        for corner in o.bound_box:
            w = o.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        ev.to_mesh_clear()
    center = (lo + hi) / 2
    size = hi - lo
    extent = max(size.x, size.y, size.z, 1e-3)
    radius = size.length / 2
    art = args.art or default_art()
    restyle(objs, art)
    build_outline_hulls(objs, extent)
    anchor_markers(objs, extent)
    ground(extent, center)
    setup_render(args.size)
    scene = bpy.context.scene
    views = [
        ("front", 0, 20), ("60", 60, 20), ("120", 120, 20), ("back", 180, 20),
        ("240", 240, 20), ("300", 300, 20), ("top", 0, 89.9), ("match camera", 0, 55),
    ]
    name = args.glb.stem
    tmp = Path(tempfile.mkdtemp(prefix="mysteria-preview-"))
    frames = []
    for i, (label, az, el) in enumerate(views):
        cam = camera(f"cam{i}", center, radius, az, el, fov_deg=34.0 if label == "match camera" else 30.0, ortho=label == "top")
        scene.camera = cam
        note = f"{name}  {tris} tris  {size.x:.2f} x {size.z:.2f} x {size.y:.2f} m" if i == 0 else label
        scene.render.stamp_note_text = note if i == 0 else label
        path = tmp / f"view{i}.png"
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        frames.append(path)
    cols, rows = 4, 2
    s = args.size
    sheet = np.zeros((rows * s, cols * s, 4), dtype=np.float32)
    for i, path in enumerate(frames):
        img = bpy.data.images.load(str(path))
        px = np.empty(s * s * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(s, s, 4)
        r, c = divmod(i, cols)
        y0 = (rows - 1 - r) * s  # Blender images are stored bottom-up
        sheet[y0:y0 + s, c * s:(c + 1) * s] = px
        bpy.data.images.remove(img)
    out = bpy.data.images.new("sheet", cols * s, rows * s, alpha=True)
    out.pixels.foreach_set(sheet.ravel())
    args.png.parent.mkdir(parents=True, exist_ok=True)
    out.filepath_raw = str(args.png)
    out.file_format = "PNG"
    out.save()
    for p in frames:
        p.unlink(missing_ok=True)
    tmp.rmdir()
    print(f"[preview] {args.png}")


if __name__ == "__main__":
    main()
