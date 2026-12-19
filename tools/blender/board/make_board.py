"""Builds the Arcane Sanctum battlefield (WP-ASSET-BATTLEFIELD) from scratch, deterministically:
board.glb / board-lod1.glb (the play floor and its ley seam) and board-ruins.glb /
board-ruins-lod1.glb (rim, ruins, crystal spires). Two assets because each asset may use one
material per slot and both the floor and the ruins are painted `M_Unlit` surfaces.

    npm run assets:build -- board [--only make_board]
    "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup --python-exit-code 1 \\
        -P tools/blender/board/make_board.py -- [--samples 64] [--gpu] [--preview out.png]
        [--no-export] [--dump dir]

Only STATIC decoration lives here (architecture review A9): the slab pattern, the gold inlay
border, the central ley seam, sockets for the props/heroes at their fixed positions, rim
dressing. Rune circles under units and hero→unit ley links follow the re-centring rows and are
rendered at runtime by WP-BOARD.

Parts (game coordinates, ARCHITECTURE.md §6.1; layout in board_layout.py):
- `board__floor`   flat floor with the painted flagstone texture (paint_floor.py), `M_Unlit`.
- `board-ruins__rim` rim blocks, back wall and terrace, crystal plinths, ruined arches and
                   pillars, rubble, the rocky underside and the platform body. Painted light is
                   baked by Cycles into one atlas (`M_Unlit`); gold bands use `M_Gold`.
- `board-ruins__spires` the two big teal crystal spires and their small crystals (`M_Crystal_Teal`).
- `board__leySelf` / `board__leyOpponent` the ley seam halves and their side cracks (UV0.u = 0
                   at the outer end, flowing toward the centre; side cracks flow away from it).
- `board__leyGlow` soft additive halo strips along the seam (`M_Glow`; the texture's left
                   half is magenta, the right half teal; UV0.u picks the half, v the falloff).
- anchors: board `anchor__seamCentre`; board-ruins `anchor__spireLeft`, `anchor__spireRight`
  (glow sprites at the spire tips).
"""

from __future__ import annotations

import math
import os
import random
import sys
import time

sys.dont_write_bytecode = True  # no __pycache__ next to the scripts
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))  # tools/blender (the shared _lib)

import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import board_geo as G  # noqa: E402
import board_layout as L  # noqa: E402
from _lib import Asset, begin, colors, lod, materials, mesh  # noqa: E402
from paint_floor import paint_floor  # noqa: E402
from paint_lib import blur, from_blender_pixels, resize_bilinear, to_blender_pixels  # noqa: E402

TEX_DIR = os.path.join(HERE, "textures")
STONE, GOLD, ROCK = 0, 1, 2  # material indices of the rim mesh


def extra_args(p):
    p.add_argument("--samples", type=int, default=64)
    p.add_argument("--gpu", action="store_true", help="bake on the GPU (faster, NOT bit-reproducible: never for commits)")
    p.add_argument("--preview", default=None, help="also render a preview PNG from the game camera")
    p.add_argument("--no-export", action="store_true")
    p.add_argument("--floor-size", type=int, default=2048)
    p.add_argument("--atlas-size", type=int, default=2048)
    p.add_argument("--dump", default=None, help="write the floor/atlas PNGs to this folder for review")


# --------------------------------------------------------------------------------------------
# colour / image helpers
# --------------------------------------------------------------------------------------------


def srgb_to_linear(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(np.asarray(c, np.float32), 0, None)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def hexc(h):
    """Hex sRGB → linear RGB tuple (Blender colour sockets are linear)."""
    h = h.lstrip("#")
    return tuple(float(srgb_to_linear(int(h[i : i + 2], 16) / 255.0)) for i in (0, 2, 4))


def image_from_array(name, rgb, alpha=None):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=alpha is not None)
    img.pixels.foreach_set(to_blender_pixels(rgb, alpha))
    img.pack()
    return img


def save_png(path, rgb):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new("_dump", w, h, alpha=False)
    img.pixels.foreach_set(to_blender_pixels(rgb))
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def load_rgb(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    arr = from_blender_pixels(np.array(img.pixels[:], np.float32), w, h)[..., :3]
    bpy.data.images.remove(img)
    return arr


# --------------------------------------------------------------------------------------------
# scene / materials
# --------------------------------------------------------------------------------------------


def collection(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(c)
    return c


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def node_material(name):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    return mat


def new_material(name, color=(0.8, 0.8, 0.8), image=None, extras=None, alpha_blend=False):
    mat = node_material(name)
    bsdf = principled(mat)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = 1.0
    if image is not None:
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        if alpha_blend:
            # base colour factor × texture: multiply node so the exporter keeps both
            mul = mat.node_tree.nodes.new("ShaderNodeMix")
            mul.data_type = "RGBA"
            mul.blend_type = "MULTIPLY"
            sock(mul, "Factor").default_value = 1.0
            sock(mul, "A", "RGBA").default_value = (*color, 1.0)
            mat.node_tree.links.new(tex.outputs["Color"], sock(mul, "B", "RGBA"))
            mat.node_tree.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
            mat.node_tree.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        else:
            mat.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if alpha_blend:
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        if hasattr(mat, "blend_method"):
            try:
                mat.blend_method = "BLEND"
            except TypeError:
                pass
    for k, v in (extras or {}).items():
        mat[k] = v
    return mat


def sock(node, name, kind=None):
    for s in node.inputs:
        if s.name == name and (kind is None or s.type == kind):
            return s
    raise KeyError(f"{node.bl_idname}: input {name} ({kind})")


def mix(nodes, links, blend, fac, a, b):
    m = nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    m.blend_type = blend
    f = sock(m, "Factor", "VALUE")
    if isinstance(fac, (int, float)):
        f.default_value = fac
    else:
        links.new(fac, f)
    for name, v in (("A", a), ("B", b)):
        s = sock(m, name, "RGBA")
        if isinstance(v, tuple):
            s.default_value = (*v, 1.0) if len(v) == 3 else v
        else:
            links.new(v, s)
    return next(o for o in m.outputs if o.type == "RGBA")


def bake_stone_material():
    """Procedural painterly stone for the Cycles bake (albedo; light comes from the scene)."""
    mat = node_material("BAKE_Stone")
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = principled(mat)
    bsdf.inputs["Roughness"].default_value = 1.0
    attr_t = nodes.new("ShaderNodeAttribute")
    attr_t.attribute_name = "tint"
    attr_k = nodes.new("ShaderNodeAttribute")
    attr_k.attribute_name = "kind"
    ramp = nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].color = (*hexc("#3F45A6"), 1)
    els[1].color = (*hexc("#5550AE"), 1)
    e = els.new(0.5)
    e.color = (*hexc("#4850AC"), 1)
    links.new(attr_t.outputs["Fac"], ramp.inputs["Fac"])
    base = mix(nodes, links, "MIX", attr_k.outputs["Fac"], ramp.outputs["Color"], hexc("#463E82"))
    # deeper stone sinks into violet shade toward the void (reads as depth below the rim)
    pos = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(pos.outputs["Position"], sep.inputs["Vector"])
    depth = nodes.new("ShaderNodeMapRange")
    depth.inputs["From Min"].default_value = -2.0
    depth.inputs["From Max"].default_value = 0.1
    depth.inputs["To Min"].default_value = 0.38
    depth.inputs["To Max"].default_value = 1.0
    links.new(sep.outputs["Z"], depth.inputs["Value"])
    comb0 = nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        links.new(depth.outputs["Result"], comb0.inputs[i])
    base = mix(nodes, links, "MULTIPLY", 1.0, base, comb0.outputs["Color"])
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.4
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Roughness"].default_value = 0.55
    mott = nodes.new("ShaderNodeMapRange")
    mott.inputs["To Min"].default_value = 0.78
    mott.inputs["To Max"].default_value = 1.18
    links.new(noise.outputs["Fac"], mott.inputs["Value"])
    comb = nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        links.new(mott.outputs["Result"], comb.inputs[i])
    mottled = mix(nodes, links, "MULTIPLY", 1.0, base, comb.outputs["Color"])
    # worn, lighter convex edges (pointiness)
    geo = nodes.new("ShaderNodeNewGeometry")
    edge = nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value = 0.53
    edge.inputs["From Max"].default_value = 0.62
    edge.inputs["To Min"].default_value = 0.0
    edge.inputs["To Max"].default_value = 0.24
    links.new(geo.outputs["Pointiness"], edge.inputs["Value"])
    worn = mix(nodes, links, "SCREEN", edge.outputs["Result"], mottled, hexc("#D8DCF4"))
    # thin cracks
    vor = nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 1.4
    crack = nodes.new("ShaderNodeMapRange")
    crack.inputs["From Min"].default_value = 0.0
    crack.inputs["From Max"].default_value = 0.022
    crack.inputs["To Min"].default_value = 0.45
    crack.inputs["To Max"].default_value = 1.0
    links.new(vor.outputs["Distance"], crack.inputs["Value"])
    comb2 = nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        links.new(crack.outputs["Result"], comb2.inputs[i])
    cracked = mix(nodes, links, "MULTIPLY", 0.7, worn, comb2.outputs["Color"])
    links.new(cracked, bsdf.inputs["Base Color"])
    return mat


def emissive_material(name, color, strength):
    mat = node_material(name)
    b = principled(mat)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Emission Color"].default_value = (*color, 1)
    b.inputs["Emission Strength"].default_value = strength
    return mat


def setup_bake_lights():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("BakeWorld")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (*hexc("#3A2E7A"), 1)
    bg.inputs["Strength"].default_value = 0.25

    def add_light(name, kind, energy, color, loc_game, target_game=(0, 0, 0), size=None, angle=None):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if size is not None:
            ld.size = size
        if angle is not None:
            ld.angle = angle
        ob = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(ob)
        ob.location = Vector(L.to_blender(*loc_game))
        d = Vector(L.to_blender(*target_game)) - ob.location
        ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        return ob

    # key: soft warm light from above, a little from behind and the left (tops lit, fronts in half shade)
    add_light("Key", "SUN", 4.0, hexc("#F6F0FF"), (-4.0, 20.0, -7.0), angle=math.radians(14))
    # teal fill from the player's side and magenta rim from the opponent's side (style bible §1.3)
    add_light("FillTeal", "AREA", 450.0, hexc("#5FD8E8"), (0.0, 7.0, 18.0), size=14.0)
    add_light("RimMagenta", "AREA", 420.0, hexc("#E06CD8"), (0.0, 9.0, -18.0), size=14.0)


def cycles_setup(samples, gpu):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = samples
    cy.seed = 0
    cy.use_animated_seed = False
    cy.use_denoising = False
    if hasattr(cy, "use_adaptive_sampling"):
        cy.use_adaptive_sampling = False
    cy.device = "CPU"
    if gpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for t in ("HIP", "OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = t
            except TypeError:
                continue
            prefs.get_devices()
            if any(d.type == t for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == t
                cy.device = "GPU"
                break
    print("cycles device:", cy.device)


# --------------------------------------------------------------------------------------------
# geometry
# --------------------------------------------------------------------------------------------


def piece(dst, bm, matrix, tint, kind=0.0, mat_index=STONE):
    G.set_attr(bm, "tint", tint)
    G.set_attr(bm, "kind", kind)
    G.set_material_index(bm, mat_index)
    G.transform_bm(bm, matrix)
    G.merge_into(dst, bm)


def grown_outline(poly, amount):
    sign = 1.0 if G.polygon_area_sign(poly) > 0 else -1.0
    n = len(poly)
    out = []
    for i in range(n):
        ax, az = poly[i - 1]
        bx, bz = poly[i]
        cx, cz = poly[(i + 1) % n]

        def nrm(px, pz, qx, qz):
            ex, ez = qx - px, qz - pz
            ln = math.hypot(ex, ez) or 1.0
            return (ez / ln * sign, -ex / ln * sign)

        n1 = nrm(ax, az, bx, bz)
        n2 = nrm(bx, bz, cx, cz)
        mx, mz = n1[0] + n2[0], n1[1] + n2[1]
        ml = math.hypot(mx, mz) or 1.0
        out.append((bx + mx / ml * amount, bz + mz / ml * amount))
    return out


def build_floor(coll):
    poly = grown_outline(L.floor_outline(), 0.45)
    bm = bmesh.new()
    verts = [bm.verts.new(L.to_blender(x, 0.0, z)) for x, z in poly]
    bm.faces.new(verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            x, by, _ = loop.vert.co
            loop[uv].uv = L.floor_uv(x, -by)
    return G.obj_from_bm("board__floor", bm, coll)


def build_body():
    """Platform body: the floor outline extruded down (seen through gaps and at the front)."""
    poly = L.floor_outline()
    bm = bmesh.new()
    top = [bm.verts.new(L.to_blender(x, -0.02, z)) for x, z in poly]
    bot = [bm.verts.new(L.to_blender(x * 0.96, -1.3, z * 0.96)) for x, z in poly]
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((top[i], top[j], bot[j], bot[i]))
    bm.normal_update()
    for f in bm.faces:
        c = f.calc_center_median()
        if Vector((c.x, c.y, 0)).dot(Vector((f.normal.x, f.normal.y, 0))) < 0:
            f.normal_flip()
    return bm


def build_rim(rng: random.Random):
    """Rim blocks around the floor outline, the raised back wall, the front courses, terrace."""
    dst = bmesh.new()
    poly = L.floor_outline()
    spires = [(s[0], s[1]) for s in L.CRYSTAL_SPIRES]
    for (px, pz), (nx, nz), (tx, tz), seglen in G.outward_samples(poly, 1.35):
        if any(math.hypot(px - sx, pz - sz) < 1.2 for sx, sz in spires):
            continue
        back = pz < L.FLOOR_BACK + 0.4
        front = pz > L.FLOOR_FRONT - 0.4
        r = rng.random()
        if r < 0.04:
            continue  # a missing block
        length = seglen * rng.uniform(0.9, 1.02)
        depth = rng.uniform(0.85, 1.2)
        if back:
            top = rng.uniform(0.32, 0.66)
        elif front:
            top = rng.uniform(0.03, 0.12)
        else:
            top = rng.uniform(0.08, 0.3)
        corner = front and abs(px) > 3.6
        bottom = -0.75 if corner else -1.4 if front else -0.95
        fallen = r > 0.93
        if fallen:
            top -= 0.25
        height = top - bottom
        cx = px + nx * (depth / 2 - 0.14)
        cz = pz + nz * (depth / 2 - 0.14)
        yaw = -math.atan2(tz, tx) + rng.uniform(-0.06, 0.06)
        lean = rng.uniform(-0.04, 0.04) + (0.16 if fallen else 0.0)
        bm = G.chunky_block(rng, (length, height, depth), bevel=0.045, segments=1, chips=rng.randint(0, 2))
        m = G.game_matrix((cx, bottom + height / 2, cz), (0.0, yaw, 0.0)) @ G.game_matrix((0, 0, 0), (lean, 0.0, 0.0))
        piece(dst, bm, m, rng.random())
        if front and abs(px) < 3.2 and rng.random() < 0.85:
            l2 = seglen * rng.uniform(0.7, 1.1)
            h2 = rng.uniform(0.7, 1.0)
            d2 = rng.uniform(0.7, 1.0)
            ox = px + nx * (depth * 0.55 + d2 / 2 - 0.3) + tx * rng.uniform(-0.3, 0.3)
            oz = pz + nz * (depth * 0.55 + d2 / 2 - 0.3) + tz * rng.uniform(-0.3, 0.3)
            bm = G.chunky_block(rng, (l2, h2, d2), bevel=0.08, segments=2, chips=1)
            m = G.game_matrix((ox, -1.25 - h2 / 2 + rng.uniform(-0.15, 0.1), oz), (rng.uniform(-0.06, 0.06), yaw + rng.uniform(-0.1, 0.1), 0.0))
            piece(dst, bm, m, rng.random())
    # back terrace behind the wall (the ruins stand on it)
    x = L.FLOOR_LEFT + 1.4
    while x < L.FLOOR_RIGHT - 0.6:
        w = rng.uniform(1.2, 1.9)
        zc = L.FLOOR_BACK - rng.uniform(1.55, 1.8)
        depth = rng.uniform(1.6, 2.2)
        top = rng.uniform(0.18, 0.32)
        if rng.random() > 0.08:
            bm = G.chunky_block(rng, (w * 0.97, top + 0.9, depth), bevel=0.08, segments=2, chips=rng.randint(0, 2))
            m = G.game_matrix((x + w / 2, top - (top + 0.9) / 2, zc), (0.0, rng.uniform(-0.05, 0.05), 0.0))
            piece(dst, bm, m, rng.random())
        x += w
    return dst


PLINTH_TOP = 0.5


def build_plinth(dst, rng, x, z):
    """Low octagonal crystal plinth with gold bands and a crown of broken stones; its top sits at
    PLINTH_TOP so the whole crystal stays in view at the top of the 16:9 frame (reference)."""
    for (r, y0, h, rot) in ((0.82, -1.2, 1.45, 0.0), (0.7, 0.25, PLINTH_TOP - 0.25, 0.2)):
        bm = G.prism(8, r, h, top_radius=r * 0.97, y0=y0, rot=rot)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.04, segments=1, affect="EDGES", clamp_overlap=True)
        piece(dst, bm, G.game_matrix((x, 0.0, z)), rng.random())
    piece(dst, G.prism(8, 0.84, 0.08, y0=0.1, rot=0.0), G.game_matrix((x, 0.0, z)), 0.5, mat_index=GOLD)
    piece(dst, G.prism(8, 0.72, 0.05, y0=PLINTH_TOP - 0.06, rot=0.2), G.game_matrix((x, 0.0, z)), 0.5, mat_index=GOLD)
    for k in range(6):
        a = k * 2 * math.pi / 6 + rng.uniform(-0.2, 0.2)
        h = rng.uniform(0.22, 0.45)
        bm = G.chunky_block(rng, (rng.uniform(0.3, 0.42), h, rng.uniform(0.24, 0.34)), bevel=0.04, segments=1, chips=1)
        m = G.game_matrix((x + math.cos(a) * 0.56, PLINTH_TOP + h / 2 - 0.06, z + math.sin(a) * 0.56), (0.0, -a, 0.0)) @ G.game_matrix(
            (0, 0, 0), (0.0, 0.0, rng.uniform(0.05, 0.25))
        )
        piece(dst, bm, m, rng.random())


def build_spire_crystals(rng, x, z, height, lean_x, lean_z, yaw):
    out = bmesh.new()
    main = G.crystal(rng, height, 0.34, sides=6)
    G.transform_bm(main, G.game_matrix((x, PLINTH_TOP - 0.05, z), (-lean_z, yaw, lean_x)))
    G.merge_into(out, main)
    for k in range(4):
        a = yaw + k * 2 * math.pi / 4 + rng.uniform(-0.4, 0.4)
        h = rng.uniform(0.7, 1.5) * (1.25 if k == 0 else 1.0)
        c = G.crystal(rng, h, rng.uniform(0.15, 0.24), sides=5)
        tilt = rng.uniform(0.35, 0.6)
        G.transform_bm(c, G.game_matrix((x + math.cos(a) * 0.36, PLINTH_TOP - 0.04, z + math.sin(a) * 0.36), (math.sin(a) * tilt, rng.uniform(0, 6), -math.cos(a) * tilt)))
        G.merge_into(out, c)
    return out


def build_column(dst, rng, x, z, height, broken, base_y=0.0, capital=True):
    base = G.chunky_block(rng, (0.95, 0.34, 0.95), bevel=0.06, segments=2, chips=1)
    piece(dst, base, G.game_matrix((x, base_y + 0.17, z), (0.0, rng.uniform(-0.1, 0.1), 0.0)), rng.random())
    plinth = G.chunky_block(rng, (0.78, 0.2, 0.78), bevel=0.04, segments=1, chips=0)
    piece(dst, plinth, G.game_matrix((x, base_y + 0.44, z)), rng.random())
    shaft_h = height - (0.9 if capital and not broken else 0.54)
    shaft = G.prism(8, 0.31, shaft_h, top_radius=0.28, y0=0.0, rot=0.39)
    bmesh.ops.bevel(shaft, geom=[e for e in shaft.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.01], offset=0.05, segments=1, affect="EDGES", clamp_overlap=True)
    if broken:
        n = Vector((rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), 1.0)).normalized()
        res = bmesh.ops.bisect_plane(shaft, geom=list(shaft.verts) + list(shaft.edges) + list(shaft.faces), plane_co=Vector((0, 0, shaft_h * 0.9)), plane_no=n, clear_outer=True)
        edges = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.holes_fill(shaft, edges=edges, sides=0)
    piece(dst, shaft, G.game_matrix((x, base_y + 0.54, z)), rng.random())
    piece(dst, G.prism(8, 0.34, 0.07, y0=0.0, rot=0.39), G.game_matrix((x, base_y + 0.62, z)), 0.5, mat_index=GOLD)
    top_y = base_y + 0.54 + shaft_h
    if capital and not broken:
        piece(dst, G.prism(8, 0.36, 0.08, y0=0.0, rot=0.39), G.game_matrix((x, top_y - 0.04, z)), 0.5, mat_index=GOLD)
        cap = G.chunky_block(rng, (0.86, 0.3, 0.86), bevel=0.06, segments=2, chips=1)
        piece(dst, cap, G.game_matrix((x, top_y + 0.15, z)), rng.random())
        for side in (-1, 1):  # gold volutes
            piece(dst, G.prism(10, 0.12, 0.92, y0=-0.46), G.game_matrix((x + side * 0.43, top_y + 0.06, z), (math.pi / 2, 0.0, 0.0)), 0.5, mat_index=GOLD)
        top_y += 0.3
    return top_y


def build_arch(dst, rng, x, z, width, height, yaw, broken_side):
    half = width / 2
    pillar_h = height - half * 0.85
    tops = []
    for side in (-1, 1):
        px = x + math.cos(yaw) * side * half
        pz = z - math.sin(yaw) * side * half
        tops.append(build_column(dst, rng, px, pz, pillar_h, broken=False, base_y=0.25))
    spring = min(tops)
    n = 9
    r_in = half - 0.08
    thick = 0.46
    for k in range(n):
        if broken_side == "right" and k in (0, 1):
            continue
        if broken_side == "left" and k in (n - 1, n - 2):
            continue
        a0 = k * math.pi / n
        a1 = (k + 1) * math.pi / n
        am = (a0 + a1) / 2
        arc = (a1 - a0) * (r_in + thick / 2) * 0.95
        bm = G.chunky_block(rng, (arc, thick, 0.62), bevel=0.05, segments=2, chips=1 if rng.random() < 0.5 else 0)
        local = G.game_matrix((math.cos(am) * (r_in + thick / 2), math.sin(am) * (r_in + thick / 2), 0.0), (0.0, 0.0, am - math.pi / 2))
        m = G.game_matrix((x, spring, z), (0.0, yaw, 0.0)) @ local
        piece(dst, bm, m, rng.random())
        if k == n // 2:
            gk = G.chunky_block(rng, (arc * 0.45, thick * 1.1, 0.66), bevel=0.03, segments=1, chips=0)
            piece(dst, gk, m, 0.5, mat_index=GOLD)
    sx = 1 if broken_side == "right" else -1
    bm = G.chunky_block(rng, (0.6, 0.42, 0.55), bevel=0.05, segments=2, chips=2)
    piece(dst, bm, G.game_matrix((x + sx * (half + 0.7), 0.45, z + 0.35), (0.2, rng.uniform(0, 3), 0.35)), rng.random())


def build_underside(dst, rng):
    """Hanging rock wedges under the platform (seen past the front edge and at the corners)."""
    for (px, pz), (nx, nz), _t, _l in G.outward_samples(L.floor_outline(), 1.6):
        if pz < 0 and rng.random() < 0.5:
            continue
        depth = rng.uniform(1.6, 3.4)
        r = rng.uniform(0.9, 1.5)
        bm = G.prism(5, r, depth, top_radius=r * 0.25, y0=0.0, rot=rng.uniform(0, 6))
        for v in bm.verts:
            v.co.x += rng.uniform(-0.15, 0.15)
            v.co.y += rng.uniform(-0.15, 0.15)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        m = G.game_matrix((px - nx * 0.6, -1.15, pz - nz * 0.6), (math.pi, rng.uniform(0, 6), 0.0))
        piece(dst, bm, m, rng.random(), kind=1.0, mat_index=ROCK)


def build_rubble(dst, rng):
    """Broken chunks on the rim and terrace, big detached slabs at the front corners."""
    samples = G.outward_samples(L.floor_outline(), 0.9)
    for _ in range(18):
        (px, pz), (nx, nz), _t, _l = samples[rng.randrange(len(samples))]
        if any(math.hypot(px - s[0], pz - s[1]) < 1.6 for s in L.CRYSTAL_SPIRES) or pz > L.FLOOR_FRONT - 0.6:
            continue
        s = rng.uniform(0.16, 0.36)
        bm = G.chunky_block(rng, (s * rng.uniform(1, 1.8), s, s * rng.uniform(0.8, 1.4)), bevel=0.04, segments=1, chips=2)
        off = rng.uniform(0.25, 0.9)
        y = 0.4 if pz < L.FLOOR_BACK + 0.4 else 0.22
        m = G.game_matrix((px + nx * off, y + s / 2, pz + nz * off), (rng.uniform(-0.4, 0.4), rng.uniform(0, 6), rng.uniform(-0.4, 0.4)))
        piece(dst, bm, m, rng.random())
    for sx in (-1, 1):
        for k in range(2):
            w = rng.uniform(0.8, 1.2)
            h = rng.uniform(0.6, 0.9)
            d = rng.uniform(0.6, 0.9)
            bm = G.chunky_block(rng, (w, h, d), bevel=0.06, segments=1, chips=2)
            cx = sx * (abs(L.FLOOR_LEFT if sx < 0 else L.FLOOR_RIGHT) + 0.9 + k * 0.8 + rng.uniform(-0.2, 0.2))
            cz = L.FLOOR_FRONT - 2.0 + k * 1.1
            m = G.game_matrix((cx, -1.3 - k * 0.9, cz), (rng.uniform(-0.25, 0.25), rng.uniform(-0.5, 0.5), sx * rng.uniform(0.1, 0.35)))
            piece(dst, bm, m, rng.random())


def ribbon(points, half_width, side, lift):
    """Flat ribbon along a polyline (game x/z). side -1: toward -z of the travel direction's left,
    +1 the other way, 0 centred. UV u along the strip (0 at the first point), v across (0 at the
    line)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    pts = [Vector((p[0], p[1])) for p in points]
    lengths = [0.0]
    for a, b in zip(pts[:-1], pts[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    total = lengths[-1] or 1.0
    rows = []
    for i, p in enumerate(pts):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == len(pts) - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        t.normalize()
        n = Vector((-t.y, t.x))
        if n.y < 0:  # normalise so +side always points toward +z (own side)
            n = -n
        if side == 0:
            a, b = p - n * half_width, p + n * half_width
        else:
            a, b = p, p + n * half_width * side
        rows.append((bm.verts.new(L.to_blender(a.x, lift, a.y)), bm.verts.new(L.to_blender(b.x, lift, b.y)), lengths[i] / total))
    for (a0, b0, u0), (a1, b1, u1) in zip(rows[:-1], rows[1:]):
        f = bm.faces.new((a0, a1, b1, b0))
        for loop, (uu, vv) in zip(f.loops, ((u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0))):
            loop[uv].uv = (uu, vv)
    bm.normal_update()
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    return bm


def split_seam(points):
    """Seam halves, each ordered from its outer end to the centre (u = 0 at the outer end)."""
    xs = [p[0] for p in points]
    zs = [p[1] for p in points]
    zc = float(np.interp(0.0, xs, zs))
    left = [p for p in points if p[0] < 0.0] + [(0.0, zc)]
    right = [(0.0, zc)] + [p for p in points if p[0] > 0.0]
    return left, list(reversed(right))


def build_ley(coll):
    """Seam core strips (one per side colour) and the soft halo (one M_Glow mesh; UV0.u = 0.25
    samples the magenta half of the glow texture, 0.75 the teal half)."""
    seam = L.seam_path()
    halves = split_seam(seam.points)
    objs = {}
    for name, side in (("leyOpponent", -1), ("leySelf", 1)):
        bm = bmesh.new()
        for half in halves:
            G.merge_into(bm, ribbon(half, L.SEAM_CORE_W / 2, side, 0.008))
        for br in L.seam_branches():
            going = 1 if br.points[-1][1] > 0 else -1
            if going == side:
                G.merge_into(bm, ribbon(br.points, br.width / 2, 0, 0.007))
        objs[name] = G.obj_from_bm(f"board__{name}", bm, coll)
    glow = bmesh.new()
    for side, u in ((-1, 0.25), (1, 0.75)):
        for half in halves:
            b = ribbon(half, L.SEAM_HALO_W / 2, side, 0.005)
            uv = b.loops.layers.uv.active
            for f in b.faces:
                for loop in f.loops:
                    loop[uv].uv = (u, loop[uv].uv[1])
            G.merge_into(glow, b)
    objs["leyGlow"] = G.obj_from_bm("board__leyGlow", glow, coll)
    return objs


def cull_hidden_faces(bm, max_down=-0.66):
    """Deletes faces the match camera can never see: anything facing down more steeply than
    `max_down` (Blender normal.z) is hidden from every camera above the table (landscape tilt
    50°, portrait 64°). Saves triangles and atlas space."""
    bm.normal_update()
    dead = [f for f in bm.faces if f.normal.z < max_down]
    bmesh.ops.delete(bm, geom=dead, context="FACES")


def paint_cliffs(obj):
    """COLOR_0 of the rock under the platform: lit crowns, deep violet toward the void."""
    colors.paint(obj, lambda co, n, p: _cliff_color(co.z, n.z))


def _cliff_color(z, nz):
    t = max(0.0, min(1.0, (z + 3.2) / 3.0))
    k = 0.35 + 0.55 * t + 0.25 * max(0.0, nz)
    return (min(1.0, k * 0.95), min(1.0, k * 0.92), min(1.0, k * 1.05), 1.0)


# --------------------------------------------------------------------------------------------
# bake
# --------------------------------------------------------------------------------------------


def bake_atlas(obj, size):
    """Smart-UV the rim mesh into one atlas and bake diffuse (colour × direct+indirect light)."""
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.view_layer.objects:
        o.select_set(o == obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.002, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new("BAKE_rim", size, size, alpha=False, float_buffer=True)
    added = []
    for mat in obj.data.materials:
        if any(m is mat for m, _ in added):
            continue
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        mat.node_tree.nodes.active = node
        added.append((mat, node))
    t = time.time()
    with bpy.context.temp_override(active_object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT", "COLOR"}, margin=6, use_clear=True, target="IMAGE_TEXTURES")
    print(f"atlas bake {size}px: {time.time() - t:.1f}s")
    for mat, node in added:
        mat.node_tree.nodes.remove(node)
    lin = from_blender_pixels(np.array(img.pixels[:], np.float32), size, size)[..., :3]
    bpy.data.images.remove(img)
    return lin


def grade_rim(lin):
    """Linear bake → painted sRGB: light denoise, gentle shoulder (lit tops stay below bloom)."""
    lin = blur(lin, 0.45)
    x = lin * 1.05
    x = x / (1.0 + x * 0.55)
    return np.clip(linear_to_srgb(x), 0, 1)


def glow_strip_image():
    """M_Glow texture: left half magenta, right half teal; alpha = falloff across the strip
    (v = 0 at the seam, 1 at the outer edge). Colour × alpha is what the additive card adds."""
    w, h = 16, 64
    v = (np.arange(h, dtype=np.float32) + 0.5) / h
    a = np.exp(-((v / 0.42) ** 2)) * np.sqrt(np.clip(1 - v, 0, 1))
    alpha = np.repeat(a[::-1, None], w, axis=1)  # numpy row 0 = top of the image = v 1
    rgb = np.zeros((h, w, 3), np.float32)
    rgb[:, : w // 2] = np.array([0xE8, 0x3F, 0xCB], np.float32) / 255.0
    rgb[:, w // 2 :] = np.array([0x2E, 0xE6, 0xD6], np.float32) / 255.0
    return image_from_array("T_board_leyGlow", rgb, alpha)


def slot_material(name, color="#FFFFFF", image=None, alpha_image=False, extras=None):
    """A pipeline slot material (`M_Unlit.floor`, ...) with an optional base texture; with
    `alpha_image` the texture's alpha drives the material alpha (M_Glow shape)."""
    mat = materials.slot(name, color, roughness=1.0, extras=extras)
    if image is not None:
        materials.set_base_texture(mat, image)
        if alpha_image:
            tex = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE")
            tex.extension = "EXTEND"  # glTF CLAMP_TO_EDGE: no wrap-around bleed at the strip edges
            mat.node_tree.links.new(tex.outputs["Alpha"], principled(mat).inputs["Alpha"])
            try:
                mat.surface_render_method = "BLENDED"
            except (AttributeError, TypeError):
                pass
    return mat


def duplicate(obj, name):
    c = obj.copy()
    c.data = obj.data.copy()
    c.name = name
    bpy.context.scene.collection.objects.link(c)
    return c


def gpos(x, y, z):
    """Game coordinates -> Blender location tuple (anchors)."""
    return tuple(L.to_blender(x, y, z))


# --------------------------------------------------------------------------------------------
# preview render from the game camera (model sanity check in isolation)
# --------------------------------------------------------------------------------------------


def game_camera(aspect=16 / 9):
    """Landscape match camera of src/scene/camera/framing.ts (fov 30, tilt 50, the two unit rows
    anchored at 29 % / 53.5 % of the screen height); mirrors `solveAnchors`."""
    fov, elev = 30.0, 50.0
    t = math.tan(math.radians(fov) / 2)
    s, c = math.sin(math.radians(elev)), math.cos(math.radians(elev))

    def row(z, h, sy):
        n = 1 - 2 * sy
        return n * t, n * t * c - s, h * c - s * z + n * t * h * s + n * t * c * z

    pa, pb, pr = row(-L.ROW_Z, 0.12, 0.29)
    qa, qb, qr = row(L.ROW_Z, 0.12, 0.535)
    det = pa * qb - pb * qa
    d = (pr * qb - pb * qr) / det
    k = (pa * qr - pr * qa) / det
    return (0.0, s * d, k + c * d), (0.0, 0.0, k), fov


def preview_material_from(mat):
    img = None
    for n in mat.node_tree.nodes:
        if n.type == "TEX_IMAGE":
            img = n.image
    pm = node_material("PV_" + mat.name)
    nt = pm.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    base = mat.name.split(".")[0]
    if img is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    else:
        em.inputs["Color"].default_value = principled(mat).inputs["Base Color"].default_value
        if base.startswith(("M_Crystal", "M_Ley")):
            em.inputs["Strength"].default_value = 2.0
    if base == "M_Glow":  # additive: emission over a transparent surface, scaled by the alpha
        add = nt.nodes.new("ShaderNodeAddShader")
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        em.inputs["Strength"].default_value = 0.0
        strength = nt.nodes.new("ShaderNodeMath")
        strength.operation = "MULTIPLY"
        strength.inputs[1].default_value = 1.4
        nt.links.new(tex.outputs["Alpha"], strength.inputs[0])
        nt.links.new(strength.outputs[0], em.inputs["Strength"])
        nt.links.new(em.outputs[0], add.inputs[0])
        nt.links.new(tr.outputs[0], add.inputs[1])
        nt.links.new(add.outputs[0], out.inputs[0])
    else:
        nt.links.new(em.outputs[0], out.inputs[0])
    return pm


def render_preview(path, objs, size=(1672, 941)):
    scene = bpy.context.scene
    pos, tgt, fov = game_camera(size[0] / size[1])
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle_y = math.radians(fov)
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = Vector(L.to_blender(*pos))
    d = Vector(L.to_blender(*tgt)) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = size
    bg = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (*hexc("#1A1440"), 1)
    for o in list(scene.objects):
        if o.type == "LIGHT":
            o.hide_render = True
        if o.type == "MESH" and o not in objs:
            o.hide_render = True
    scene.cycles.samples = 8
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("preview", path)


# --------------------------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------------------------


def main():
    args = begin(__file__, extra_args)
    t0 = time.time()
    coll = collection("build")
    rng = random.Random(20261219)

    detail_path = os.path.join(TEX_DIR, "stone_detail.png")
    detail = load_rgb(detail_path)
    painted = paint_floor(args.floor_size, detail)
    floor_img = image_from_array("T_board_floor", painted["albedo"])
    print(f"floor painted {painted['width']}x{painted['height']} ({time.time() - t0:.1f}s)")

    floor = build_floor(coll)
    rim_bm = build_rim(rng)
    cliff_bm = bmesh.new()  # rock under/around the platform: vertex-coloured M_Rock, not baked
    for (x, z, *_r) in L.CRYSTAL_SPIRES:
        build_plinth(rim_bm, rng, x, z)
    for (x, z, w, h, yaw, broken) in L.ARCHES:
        build_arch(rim_bm, rng, x, z, w, h, yaw, broken)
    for (x, z, h, broken) in L.PILLARS:
        base = G.rock(rng, 1.0, squash=(1.2, 1.1, 1.0), detail=1)
        piece(cliff_bm, base, G.game_matrix((x, -0.7, z), (0.0, rng.uniform(0, 6), 0.0)), 0.3, kind=1.0, mat_index=0)
        build_column(rim_bm, rng, x, z, h, broken=broken, base_y=0.05, capital=not broken)
    build_rubble(rim_bm, rng)
    build_underside(cliff_bm, rng)
    body = build_body()
    G.set_attr(body, "tint", 0.2)
    G.set_attr(body, "kind", 0.7)
    G.merge_into(cliff_bm, body)
    G.set_material_index(cliff_bm, 0)
    cull_hidden_faces(rim_bm)
    rim = G.obj_from_bm("ruins_rim", rim_bm, coll)
    cliffs = G.obj_from_bm("ruins_cliffs", cliff_bm, coll)

    spires_bm = bmesh.new()
    crng = random.Random(77)
    for (x, z, h, lx, lz, yaw) in L.CRYSTAL_SPIRES:
        G.merge_into(spires_bm, build_spire_crystals(crng, x, z, h, lx, lz, yaw))
    spires = G.obj_from_bm("ruins_spires", spires_bm, coll)
    for f in spires.data.polygons:
        f.use_smooth = False
    ley = build_ley(coll)
    print(f"geometry built ({time.time() - t0:.1f}s)")

    # ---- bake painted light into the rim atlas ----
    stone_bake = bake_stone_material()
    gold_bake = new_material("BAKE_Gold", color=hexc("#E8B54A"))
    for m in (stone_bake, gold_bake, stone_bake):
        rim.data.materials.append(m)
    floor.data.materials.append(new_material("BAKE_Floor", image=floor_img))
    spires.data.materials.append(emissive_material("BAKE_Crystal", hexc("#2EE6D6"), 3.0))
    cliffs.data.materials.append(new_material("BAKE_Cliff", color=hexc("#3A3468")))
    seam_bake = emissive_material("BAKE_Seam", hexc("#C070E0"), 10.0)
    for name in ("leyOpponent", "leySelf"):
        ley[name].data.materials.append(seam_bake)
    ley["leyGlow"].hide_render = True
    setup_bake_lights()
    cycles_setup(args.samples, args.gpu)
    lin = bake_atlas(rim, args.atlas_size)
    atlas = grade_rim(lin)
    atlas_img = image_from_array("T_board_ruins", atlas)
    ley["leyGlow"].hide_render = False
    if args.dump:
        os.makedirs(args.dump, exist_ok=True)
        save_png(os.path.join(args.dump, "board_floor.png"), painted["albedo"])
        save_png(os.path.join(args.dump, "board_ruins_atlas.png"), atlas)
    # rock faces share the stone atlas: one primitive for the painted surface
    for p in rim.data.polygons:
        if p.material_index == ROCK:
            p.material_index = STONE
    for a in ("tint", "kind"):
        if a in rim.data.attributes:
            rim.data.attributes.remove(rim.data.attributes[a])

    # ---- export materials (slots from src/scene/materials/slots.ts) ----
    glow_img = glow_strip_image()
    m_floor = slot_material("M_Unlit.floor", image=floor_img)
    m_ruins = slot_material("M_Unlit.ruins", image=atlas_img)
    m_gold = slot_material("M_Gold", "#F2C14E", extras={"shine": 0.6})
    m_crystal = slot_material("M_Crystal_Teal", "#2EE6D6", extras={"intensity": 1.4, "pulse": 0.25})
    m_ley_o = slot_material("M_Ley_Opponent", "#E83FCB", extras={"intensity": 0.8, "speed": 0.6})
    m_ley_s = slot_material("M_Ley_Self", "#2EE6D6", extras={"intensity": 0.8, "speed": 0.6})
    m_glow = slot_material("M_Glow", "#FFFFFF", image=glow_img, alpha_image=True, extras={"intensity": 0.4, "pulse": 0.3})

    def set_mats(obj, mats):
        obj.data.materials.clear()
        for m in mats:
            obj.data.materials.append(m)

    set_mats(floor, [m_floor])
    set_mats(rim, [m_ruins, m_gold])
    set_mats(spires, [m_crystal])
    m_rock = slot_material("M_Rock", "#4C4684")
    set_mats(cliffs, [m_rock])
    paint_cliffs(cliffs)
    set_mats(ley["leyOpponent"], [m_ley_o])
    set_mats(ley["leySelf"], [m_ley_s])
    set_mats(ley["leyGlow"], [m_glow])
    spire_tips = [gpos(s[0], PLINTH_TOP + s[2] * 0.55, s[1]) for s in L.CRYSTAL_SPIRES]

    if args.preview:
        pv = {}
        objs = [floor, rim, spires, cliffs, *ley.values()]
        saved = {o.name: list(o.data.materials) for o in objs}
        for o in objs:
            for i, m in enumerate(o.data.materials):
                if m.name not in pv:
                    pv[m.name] = preview_material_from(m)
                o.data.materials[i] = pv[m.name]
        render_preview(args.preview, objs)
        for o in objs:
            set_mats(o, saved[o.name])

    if args.no_export:
        print(f"done (no export) in {time.time() - t0:.1f}s")
        return

    # ---- lod1 copies: same node names, half-size textures, decimated ruins ----
    floor1_img = image_from_array("T_board_floor_lod1", resize_bilinear(painted["albedo"], painted["height"] // 2, painted["width"] // 2))
    atlas1_img = image_from_array("T_board_ruins_lod1", resize_bilinear(atlas, args.atlas_size // 2, args.atlas_size // 2))
    floor1 = duplicate(floor, "floor.lod1")
    set_mats(floor1, [slot_material("M_Unlit.floorLod1", image=floor1_img)])
    ley1 = {k: duplicate(o, f"{k}.lod1") for k, o in ley.items()}
    rim1 = lod.decimate(duplicate(rim, "rim.lod1"), 0.3)
    set_mats(rim1, [slot_material("M_Unlit.ruinsLod1", image=atlas1_img), m_gold])
    spires1 = duplicate(spires, "spires.lod1")
    cliffs1 = lod.decimate(duplicate(cliffs, "cliffs.lod1"), 0.5)

    board = Asset("board", category="board")
    board.add("floor", floor)
    for k in ("leyOpponent", "leySelf", "leyGlow"):
        board.add(k, ley[k])
    board.anchor("seamCentre", gpos(0.0, 0.0, 0.0))
    board.export(args, image_format="WEBP")

    board1 = Asset("board-lod1", category="board-lod1")
    board1.add("floor", floor1)
    for k in ("leyOpponent", "leySelf", "leyGlow"):
        board1.add(k, ley1[k])
    board1.anchor("seamCentre", gpos(0.0, 0.0, 0.0))
    board1.export(args, image_format="WEBP")

    ruins = Asset("board-ruins", category="env-piece")
    ruins.add("rim", rim)
    ruins.add("spires", spires)
    ruins.add("cliffs", cliffs)
    ruins.anchor("spireLeft", spire_tips[0])
    ruins.anchor("spireRight", spire_tips[1])
    ruins.export(args, image_format="WEBP")

    ruins1 = Asset("board-ruins-lod1", category="env-piece")
    ruins1.add("rim", rim1)
    ruins1.add("spires", spires1)
    ruins1.add("cliffs", cliffs1)
    ruins1.anchor("spireLeft", spire_tips[0])
    ruins1.anchor("spireRight", spire_tips[1])
    ruins1.export(args, image_format="WEBP")
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
