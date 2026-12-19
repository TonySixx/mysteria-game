"""Preview renders of exported piece GLBs with real card art, for side-by-side reference checks.

    blender -b --factory-startup -P tools/blender/pieces/preview.py -- <spec.json>

The spec (JSON) lists GLBs to import, where to place them (Blender coords, Z up), which card art
goes into M_Art windows, the rarity / side used to colour M_Frame and the owner rim, and one or
more cameras. Materials are rebuilt per runtime slot with an emission-only network that follows
the runtime toon model (ARCHITECTURE §6.6/§6.7, src/scene/materials/slots.ts): three-band ramp
per light (key + teal/magenta rims + hemisphere fill), hard metal highlight, owner fresnel rim,
emissive gem cores, unlit art, inverted-hull outlines, ACES-like tone map (art excluded).
It is an approximation for modelling iterations; the in-game screenshot is the final check.

Spec example:
{
  "res": [1600, 900],
  "board": true,
  "items": [{"glb": "src/assets/models/pieces/token-legendary.glb", "loc": [0, 0, 0],
             "art": "fire-dragon", "rarity": "legendary", "side": "self", "ring": true}],
  "cameras": [{"name": "game", "out": "out/token_game.png", "elev": 55, "azim": 0,
               "target": [0, 0, 0.1], "dist": 6, "fov": 34}]
}
"""

from __future__ import annotations

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
ART_DIRS = [
    os.path.normpath(os.path.join(REPO, "..", "..", "remake-design", "staging", "card-art", "1024")),
    os.path.join(REPO, "src", "assets", "images"),
]


def srgb(h):
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


RARITY_FRAME = {
    "common": "#C9D3E6",
    "uncommon": "#8FE0AE",
    "rare": "#5C8FE6",
    "epic": "#A64DFF",
    "legendary": "#FFC93C",
}
SIDE_RIM = {"self": "#2EE6D6", "opponent": "#E83FCB", None: None}
SLOT_LOOK = {
    "M_Gold": dict(color="#F2C14E", metal=True),
    "M_Silver": dict(color="#C9D3E6", metal=True),
    "M_Metal": dict(color="#3A4466", metal=True),
    "M_Stone": dict(color="#AEB6D6"),
    "M_Rock": dict(color="#4B4466"),
    "M_Enamel": dict(color="#1C1A4A"),
    "M_Parchment": dict(color="#F1DFB2"),
    "M_Leather": dict(color="#2C3B5E"),
    "M_Toon": dict(color="#AAAAAA"),
    "M_Gem_Attack": dict(color="#FFAA2B", emit=0.35, gem=True),
    "M_Gem_Health": dict(color="#E2324E", emit=0.35, gem=True),
    "M_Gem_Mana": dict(color="#57D4FF", emit=0.35, gem=True),
    "M_Glass": dict(color="#BFEFFF", alpha=0.45, emit=0.15),
}
CRYSTAL = {
    "Teal": "#2EE6D6", "Magenta": "#E83FCB", "Violet": "#A64DFF", "Cyan": "#57D4FF", "Blue": "#3D8BFF",
    "Gold": "#FFC93C", "Amber": "#FFAA2B", "Ruby": "#E2324E", "Green": "#6CF79A", "White": "#F3F0FF",
    "Self": "#2EE6D6", "Opponent": "#E83FCB",
}

# Light rig in Blender coordinates (three (x, y, z) -> Blender (x, -z, y)).
KEY_DIR = Vector((-0.4, -0.6, 1.0)).normalized()
TEAL_DIR = Vector((0.0, -1.0, 0.35)).normalized()
MAG_DIR = Vector((0.0, 1.0, 0.35)).normalized()


def find_art(key):
    if key is None:
        return None
    if os.path.isabs(key) and os.path.exists(key):
        return key
    for d in ART_DIRS:
        for ext in (".webp", ".png", ".jpg"):
            p = os.path.join(d, key + ext)
            if os.path.exists(p):
                return p
    raise SystemExit(f"art not found: {key}")


# --------------------------------------------------------------------------------------------
# Node helpers
# --------------------------------------------------------------------------------------------


class G:
    def __init__(self, mat):
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.out = self.nt.nodes.new("ShaderNodeOutputMaterial")

    def node(self, t, **inputs):
        n = self.nt.nodes.new(t)
        for k, v in inputs.items():
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, n.inputs[k])
            else:
                n.inputs[k].default_value = v
        return n

    def math(self, op, a, b=None, clamp=False):
        n = self.nt.nodes.new("ShaderNodeMath")
        n.operation = op
        n.use_clamp = clamp
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n.outputs[0]

    def vmath(self, op, a, b=None, scale=None):
        n = self.nt.nodes.new("ShaderNodeVectorMath")
        n.operation = op
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        if scale is not None:
            n.inputs[3].default_value = scale
        return n.outputs["Value"] if op in ("DOT_PRODUCT", "LENGTH", "DISTANCE") else n.outputs["Vector"]

    def mixrgb(self, blend, a, b, fac=1.0):
        n = self.nt.nodes.new("ShaderNodeMix")
        n.data_type = "RGBA"
        n.blend_type = blend
        n.inputs["Factor"].default_value = fac if not isinstance(fac, bpy.types.NodeSocket) else 0
        if isinstance(fac, bpy.types.NodeSocket):
            self.nt.links.new(fac, n.inputs["Factor"])
        for sock, v in (("A", a), ("B", b)):
            target = n.inputs[6] if sock == "A" else n.inputs[7]
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, target)
            else:
                target.default_value = (*v, 1.0) if len(v) == 3 else v
        return n.outputs[2]

    def rgb(self, c):
        n = self.nt.nodes.new("ShaderNodeRGB")
        n.outputs[0].default_value = (*c, 1.0)
        return n.outputs[0]

    def value(self, v):
        n = self.nt.nodes.new("ShaderNodeValue")
        n.outputs[0].default_value = v
        return n.outputs[0]

    def scale_color(self, col, s):
        return self.vmath("SCALE", col, scale=s) if not isinstance(s, bpy.types.NodeSocket) else self.vmath("MULTIPLY", col, self.combine(s, s, s))

    def combine(self, x, y, z):
        n = self.nt.nodes.new("ShaderNodeCombineXYZ")
        for i, v in enumerate((x, y, z)):
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, n.inputs[i])
            else:
                n.inputs[i].default_value = v
        return n.outputs[0]


def toon_band(g, normal, direction):
    d = g.vmath("DOT_PRODUCT", normal, tuple(direction))
    f = g.math("MULTIPLY_ADD", d, 0.5) if False else g.math("ADD", g.math("MULTIPLY", d, 0.5), 0.5)
    b1 = g.math("GREATER_THAN", f, 1 / 3)
    b2 = g.math("GREATER_THAN", f, 2 / 3)
    band = g.math("ADD", g.math("ADD", 0.2745, g.math("MULTIPLY", b1, 0.353)), g.math("MULTIPLY", b2, 0.3725))
    return band


def aces(g, col):
    # Narkowicz fit of ACES filmic, applied per channel through vector math.
    a = g.vmath("MULTIPLY", col, g.vmath("ADD", g.vmath("SCALE", col, scale=2.51), (0.03, 0.03, 0.03)))
    b = g.vmath("ADD", g.vmath("MULTIPLY", col, g.vmath("ADD", g.vmath("SCALE", col, scale=2.43), (0.59, 0.59, 0.59))), (0.14, 0.14, 0.14))
    return g.vmath("DIVIDE", a, b)


def soft_clip(g, col):
    # Gentle shoulder above 0.8 (keeps palette colours true in the lit band, avoids ACES's
    # lemon-yellow shift on gold; WP-RENDER owns the real tone mapping).
    over = g.vmath("MAXIMUM", g.vmath("SUBTRACT", col, (0.8, 0.8, 0.8)), (0.0, 0.0, 0.0))
    knee = g.vmath("DIVIDE", over, g.vmath("ADD", over, (1.0, 1.0, 1.0)))
    return g.vmath("ADD", g.vmath("MINIMUM", col, (0.8, 0.8, 0.8)), g.vmath("SCALE", knee, scale=0.6))


def toon_material(name, color, *, vcol=True, emit=0.0, rim=None, rim_strength=0.7, metal=False, gem=False, alpha=None, exposure=1.0):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    g = G(mat)
    geo = g.node("ShaderNodeNewGeometry")
    N = geo.outputs["Normal"]
    V = geo.outputs["Incoming"]
    base = g.rgb(color)
    if vcol:
        attr = g.node("ShaderNodeAttribute")
        attr.attribute_name = "Color"  # glTF COLOR_0 as imported by Blender
        base = g.mixrgb("MULTIPLY", base, attr.outputs["Color"], 1.0)
    key = g.scale_color(g.rgb(srgb("#FFF1DC")), g.math("MULTIPLY", toon_band(g, N, KEY_DIR), 2.2))
    teal = g.scale_color(g.rgb(srgb("#2EE6D6")), g.math("MULTIPLY", toon_band(g, N, TEAL_DIR), 0.8))
    mag = g.scale_color(g.rgb(srgb("#E83FCB")), g.math("MULTIPLY", toon_band(g, N, MAG_DIR), 0.8))
    sep = g.node("ShaderNodeSeparateXYZ", Vector=N)
    hemi_t = g.math("ADD", g.math("MULTIPLY", sep.outputs["Z"], 0.5), 0.5)
    hemi = g.scale_color(g.mixrgb("MIX", srgb("#5A6192"), srgb("#6A4FB0"), hemi_t), 0.5)
    irr = g.vmath("ADD", g.vmath("ADD", key, teal), g.vmath("ADD", mag, hemi))
    irr = g.vmath("SCALE", irr, scale=1 / math.pi)
    col = g.vmath("MULTIPLY", base, irr)
    if metal:
        h = g.vmath("NORMALIZE", g.vmath("ADD", tuple(KEY_DIR), V))
        nh = g.vmath("DOT_PRODUCT", N, h)
        spec = g.math("GREATER_THAN", nh, 0.93)
        col = g.vmath("ADD", col, g.scale_color(g.rgb(srgb("#FFE9A8")), g.math("MULTIPLY", spec, 0.55)))
    if gem:
        # glowing core: brighter where the facet faces the viewer
        nv = g.vmath("DOT_PRODUCT", N, V)
        core = g.math("POWER", g.math("MAXIMUM", nv, 0.0), 4.0)
        col = g.vmath("ADD", col, g.scale_color(g.rgb(color), g.math("MULTIPLY", core, 0.55)))
    if emit:
        col = g.vmath("ADD", col, g.vmath("SCALE", g.rgb(color), scale=emit))
    if rim is not None:
        nv = g.vmath("DOT_PRODUCT", N, V)
        rf = g.math("POWER", g.math("SUBTRACT", 1.0, g.math("MAXIMUM", nv, 0.0), clamp=True), 3.0)
        col = g.vmath("ADD", col, g.scale_color(g.rgb(rim), g.math("MULTIPLY", rf, rim_strength)))
    if exposure != 1.0:
        col = g.vmath("SCALE", col, scale=exposure)
    col = soft_clip(g, col)
    em = g.node("ShaderNodeEmission", Strength=1.0)
    g.nt.links.new(col, em.inputs["Color"])
    shader = em.outputs[0]
    if alpha is not None:
        tr = g.node("ShaderNodeBsdfTransparent")
        mix = g.node("ShaderNodeMixShader")
        fres = g.node("ShaderNodeLayerWeight", Blend=0.3)
        a = g.math("ADD", alpha, g.math("MULTIPLY", fres.outputs["Facing"], 0.5), clamp=True)
        g.nt.links.new(a, mix.inputs[0])
        g.nt.links.new(tr.outputs[0], mix.inputs[1])
        g.nt.links.new(shader, mix.inputs[2])
        shader = mix.outputs[0]
        mat.surface_render_method = "BLENDED"
    g.nt.links.new(shader, g.out.inputs["Surface"])
    mat.use_backface_culling = True
    return mat


def unlit_image_material(name, path, *, circle=False):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    g = G(mat)
    tex = g.node("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(path, check_existing=True)
    tex.interpolation = "Cubic"
    tex.extension = "EXTEND"
    em = g.node("ShaderNodeEmission", Strength=1.0)
    g.nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    g.nt.links.new(em.outputs[0], g.out.inputs["Surface"])
    mat.use_backface_culling = True
    return mat


def shadow_material():
    mat = bpy.data.materials.new("preview_shadow")
    if mat.node_tree is None:
        mat.use_nodes = True
    g = G(mat)
    tc = g.node("ShaderNodeTexCoord")
    d = g.vmath("LENGTH", g.vmath("SCALE", g.vmath("SUBTRACT", tc.outputs["UV"], (0.5, 0.5, 0.0)), scale=2.0))
    t = g.math("SUBTRACT", 1.0, g.math("DIVIDE", g.math("SUBTRACT", d, 0.35), 0.65), clamp=True)
    a = g.math("MULTIPLY", g.math("MULTIPLY", t, t), 0.6)
    em = g.node("ShaderNodeEmission", Strength=1.0, Color=(*srgb("#120F2E"), 1))
    tr = g.node("ShaderNodeBsdfTransparent")
    mix = g.node("ShaderNodeMixShader")
    g.nt.links.new(a, mix.inputs[0])
    g.nt.links.new(tr.outputs[0], mix.inputs[1])
    g.nt.links.new(em.outputs[0], mix.inputs[2])
    g.nt.links.new(mix.outputs[0], g.out.inputs["Surface"])
    mat.surface_render_method = "BLENDED"
    return mat


def flat_emission(name, color, strength=1.0):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    g = G(mat)
    em = g.node("ShaderNodeEmission", Strength=strength, Color=(*color, 1))
    g.nt.links.new(em.outputs[0], g.out.inputs["Surface"])
    mat.use_backface_culling = True
    return mat


# --------------------------------------------------------------------------------------------
# Scene
# --------------------------------------------------------------------------------------------


def slot_name(n):
    import re

    return re.sub(r"\.\d+$", "", n or "")


def outline_object(obj, thickness, color):
    me = obj.data.copy()
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thickness
    for f in bm.faces:
        f.normal_flip()
    bm.to_mesh(me)
    bm.free()
    obj.data = me
    me.materials.clear()
    me.materials.append(flat_emission("preview_outline", srgb(color)))


def apply_item(objs, item, cache):
    rarity = item.get("rarity", "legendary")
    side = item.get("side", "self")
    art = item.get("art")
    back = item.get("back", "card-back")
    for o in objs:
        if o.type != "MESH":
            continue
        if o.name.split(".")[0].endswith("__outline"):
            outline_object(o, item.get("outline", 0.035), item.get("outlineColor", "#5B3A10"))
            continue
        for i, m in enumerate(o.data.materials):
            name = slot_name(m.name if m else "")
            key = (name, rarity, side, art, back)
            if key in cache:
                o.data.materials[i] = cache[key]
                continue
            rim = SIDE_RIM.get(side)
            if name == "M_Art":
                nm = unlit_image_material("art", find_art(art)) if art else toon_material("art_grey", srgb("#777777"), vcol=False)
            elif name == "M_CardBack":
                nm = unlit_image_material("back", find_art(back))
            elif name == "M_Shadow":
                nm = shadow_material()
            elif name == "M_Frame":
                nm = toon_material("frame", srgb(RARITY_FRAME[rarity]), metal=True, rim=srgb(rim) if rim else None, rim_strength=0.8)
            elif name == "M_Gem_Rarity":
                nm = toon_material("gemR", srgb(RARITY_FRAME[rarity]), emit=0.3, gem=True)
            elif name.startswith(("M_Crystal_", "M_Emissive_")):
                c = srgb(CRYSTAL[name.split("_")[-1]])
                strength = item.get("glow", 0.9 if name.startswith("M_Crystal_") else 1.4)
                nm = toon_material(name, c, emit=strength, gem=True, rim=c, rim_strength=0.6)
            elif name == "M_Glass":
                nm = toon_material("glass", srgb("#BFEFFF"), emit=0.15, alpha=0.35, rim=srgb("#E6FBFF"), rim_strength=0.9)
            elif name in SLOT_LOOK:
                spec = SLOT_LOOK[name]
                nm = toon_material(name, srgb(spec["color"]), metal=spec.get("metal", False), emit=spec.get("emit", 0.0), gem=spec.get("gem", False))
            else:
                nm = toon_material("unknown", srgb("#FF00FF"))
            cache[key] = nm
            o.data.materials[i] = nm


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def board(spec):
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.001))
    plane = bpy.context.active_object
    plane.data.materials.append(toon_material("board", srgb(spec.get("boardColor", "#AEB6D6")), vcol=False, exposure=0.95))


def rune_ring(loc, color, r0=0.86, r1=0.98):
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=r1, fill_type="NOTHING", location=(loc[0], loc[1], 0.002))
    ring = bpy.context.active_object
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.extrude_region_shrink_fatten(TRANSFORM_OT_shrink_fatten={"value": r1 - r0})
    bpy.ops.object.mode_set(mode="OBJECT")
    ring.data.materials.append(flat_emission("ring", srgb(color), 1.6))


def setup_camera(cam_spec):
    tgt = Vector(cam_spec.get("target", (0, 0, 0)))
    elev = math.radians(cam_spec.get("elev", 55))
    azim = math.radians(cam_spec.get("azim", 0))
    dist = cam_spec.get("dist", 6.0)
    # azim 0 = camera on the player side (-Y), looking toward +Y
    offset = Vector((math.sin(azim) * math.cos(elev), -math.cos(azim) * math.cos(elev), math.sin(elev))) * dist
    cam_data = bpy.data.cameras.new("cam")
    if cam_spec.get("ortho"):
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = cam_spec["ortho"]
    else:
        cam_data.angle_y = math.radians(cam_spec.get("fov", 34))
        cam_data.sensor_fit = "VERTICAL"
    cam_data.clip_start = 0.05
    cam_data.clip_end = 200
    cam = bpy.data.objects.new("cam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = tgt + offset
    direction = tgt - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    if "roll" in cam_spec:
        cam.rotation_euler.rotate_axis("Z", math.radians(cam_spec["roll"]))
    bpy.context.scene.camera = cam
    return cam


def main():
    spec_path = sys.argv[sys.argv.index("--") + 1]
    with open(spec_path, encoding="utf-8") as fh:
        spec = json.load(fh)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    res = spec.get("res", [1600, 900])
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = spec.get("transparent", False)
    try:
        scene.eevee.taa_render_samples = 32
    except AttributeError:
        pass
    world = bpy.data.worlds.new("w")
    world.use_nodes = True if world.node_tree is None else world.use_nodes
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (*srgb(spec.get("bg", "#1B1640")), 1)
    scene.world = world
    if spec.get("board", True):
        board(spec)
    cache = {}
    for item in spec["items"]:
        path = item["glb"] if os.path.isabs(item["glb"]) else os.path.join(REPO, item["glb"])
        objs = import_glb(path)
        roots = [o for o in objs if o.parent is None]
        holder = bpy.data.objects.new("holder", None)
        scene.collection.objects.link(holder)
        for r in roots:
            r.parent = holder
        holder.location = item.get("loc", (0, 0, 0))
        holder.rotation_euler = [math.radians(a) for a in item.get("rot", (0, 0, 0))]
        holder.scale = [item.get("scale", 1.0)] * 3
        if item.get("explode"):
            # fracture check: push every chunk away from the centre (outward and up)
            f = float(item["explode"])
            for r in roots:
                if r.type == "MESH":
                    v = r.location.copy()
                    r.location = (v.x * (1 + f), v.y * (1 + f), v.z + f * 0.6 * (1.0 - min(1.0, v.length)))
        for o in objs:
            if o.type == "EMPTY" and o.name.startswith("anchor__"):
                o.hide_render = True
        hide = item.get("hide", [])
        for o in objs:
            if any(o.name.startswith(h) for h in hide):
                o.hide_render = True
        apply_item(objs, item, cache)
        if item.get("ring"):
            rune_ring(item.get("loc", (0, 0, 0)), "#2EE6D6" if item.get("side", "self") == "self" else "#E83FCB")
    for cam_spec in spec["cameras"]:
        setup_camera(cam_spec)
        out = cam_spec["out"]
        out = out if os.path.isabs(out) else os.path.join(REPO, out)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        if "res" in cam_spec:
            scene.render.resolution_x, scene.render.resolution_y = cam_spec["res"]
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        print(f"[preview] {out}")


if __name__ == "__main__":
    main()
