"""Builds the Arcane Sanctum battlefield (WP-ASSET-BATTLEFIELD) from scratch, deterministically:
board.glb / board-lod1.glb (the play floor and its ley seam) and board-ruins.glb /
board-ruins-lod1.glb (island edge, ruins, crystal spires). Two assets because each asset may use one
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
- `board-ruins__rim` the floating-island edge (low border slabs, blocky cliff steps, hanging
                   underside, broken-off corner slabs), the crystal base blocks, the ruined arches
                   and pillars and the platform body. Painted light is baked by Cycles into
                   COLOR_0 (per corner, no atlas); `M_Unlit` multiplies it with a tiling rock
                   detail texture (box UVs). Gold bands use `M_Gold`.
- `board-ruins__spires` the two slender teal crystal spires and their small crystals (`M_Crystal_Teal`).
- `board-ruins__glow` teal light pools on the stone round the spires (`M_Glow`, radial falloff).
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
from _lib import Asset, begin, colors, lod, materials, mesh, uv  # noqa: E402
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
    """Painterly stone for the Cycles vertex-colour bake (albedo; light comes from the scene).
    Only low-frequency detail: the per-vertex bake cannot hold cracks, the tiling detail texture
    of M_Unlit brings them at runtime."""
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
    els[0].color = (*hexc("#625E88"), 1)  # grey-lilac slate (reference), block-to-block variation
    els[1].color = (*hexc("#7A779C"), 1)
    e = els.new(0.5)
    e.color = (*hexc("#6C6A92"), 1)
    links.new(attr_t.outputs["Fac"], ramp.inputs["Fac"])
    base = mix(nodes, links, "MIX", attr_k.outputs["Fac"], ramp.outputs["Color"], hexc("#4C4A78"))  # rock: deeper violet
    # deeper stone sinks into violet shade toward the void (the dark underside of the island)
    pos = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(pos.outputs["Position"], sep.inputs["Vector"])
    depth = nodes.new("ShaderNodeMapRange")
    depth.inputs["From Min"].default_value = -2.6
    depth.inputs["From Max"].default_value = 0.05
    depth.inputs["To Min"].default_value = 0.28
    depth.inputs["To Max"].default_value = 1.0
    links.new(sep.outputs["Z"], depth.inputs["Value"])
    shade = mix(nodes, links, "MIX", depth.outputs["Result"], hexc("#2A2350"), base)
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.3
    noise.inputs["Detail"].default_value = 2.0
    mott = nodes.new("ShaderNodeMapRange")
    mott.inputs["To Min"].default_value = 0.84
    mott.inputs["To Max"].default_value = 1.12
    links.new(noise.outputs["Fac"], mott.inputs["Value"])
    comb = nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        links.new(mott.outputs["Result"], comb.inputs[i])
    mottled = mix(nodes, links, "MULTIPLY", 1.0, shade, comb.outputs["Color"])
    # warm, sand-coloured wear on convex edges (reference)
    geo = nodes.new("ShaderNodeNewGeometry")
    edge = nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value = 0.52
    edge.inputs["From Max"].default_value = 0.6
    edge.inputs["To Min"].default_value = 0.0
    edge.inputs["To Max"].default_value = 0.42
    links.new(geo.outputs["Pointiness"], edge.inputs["Value"])
    worn = mix(nodes, links, "MIX", edge.outputs["Result"], mottled, hexc("#C9B48E"))
    links.new(worn, bsdf.inputs["Base Color"])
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
    bg.inputs["Strength"].default_value = 0.32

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

    # key: soft light from the upper front-left (reference: lit tops and pillar fronts, shaded right sides)
    add_light("Key", "SUN", 3.3, hexc("#F6F0FF"), (-7.0, 16.0, 7.0), angle=math.radians(14))
    # teal fill from the player's side and magenta rim from the opponent's side (style bible §1.3)
    add_light("FillTeal", "AREA", 150.0, hexc("#5FD8E8"), (0.0, 7.0, 18.0), size=14.0)
    add_light("RimMagenta", "AREA", 180.0, hexc("#E06CD8"), (0.0, 9.0, -18.0), size=14.0)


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


def build_island_edge(rng: random.Random):
    """Floating-island edge (reference): a rim of big irregular blocks around the organic floor,
    raised a little on the back and the sides (some with a gold edge on the inner top), low and
    dark along the front so the hand reads over it; blocky cliff faces stepping down and in under
    it, and broken pieces at the corners. The rim stays low so the nebula shows all round."""
    dst = bmesh.new()
    poly = L.floor_outline()
    for (px, pz), (nx, nz), (tx, tz), seglen in G.outward_samples(poly, 1.3):
        yaw = -math.atan2(tz, tx) + rng.uniform(-0.05, 0.05)
        front = pz > L.FLOOR_FRONT - 0.5
        back = pz < L.FLOOR_BACK + 0.5
        # Leave breaks only on the far rim. Use a separate stream for infill so
        # adding a front stone doesn't rearrange the rest of the island.
        original_rng = rng
        if rng.random() < 0.08:
            if not front:
                continue
            rng = random.Random(round(px * 1000))
        # rim blocks: irregular widths and lengths, sometimes split in two, jagged outer edge
        # (chips, yaw jitter); raised on the back and sides, narrower, lower and darker in front
        # (the back stays narrow: the camera sees it foreshortened against the void and the ruins)
        # The floor extends 0.45 past the outline at y=0. Keep the entire front bevel
        # above it even at maximum tilt, with the outer face past the floor lip.
        width = rng.uniform(0.73, 0.82) if front else rng.uniform(0.45, 0.7) if back else rng.uniform(0.75, 1.15)
        top = rng.uniform(0.13, 0.17) if front else rng.uniform(0.06, 0.16) if back else rng.uniform(0.1, 0.24)
        thick = rng.uniform(0.3, 0.45) + max(0.0, top)
        parts = 2 if rng.random() < 0.35 else 1
        for k in range(parts):
            length = seglen / parts * (rng.uniform(0.96, 1.0) if front else rng.uniform(0.8, 1.05))
            along = (k - (parts - 1) / 2) * seglen / parts + rng.uniform(-0.06, 0.06) * (0.25 if front else 1.0)
            w = width * (rng.uniform(0.95, 1.05) if front else rng.uniform(0.8, 1.15))
            slab = G.chunky_block(rng, (length, thick, w), bevel=0.03, segments=1, chips=rng.randint(1, 3))
            cx = px + tx * along + nx * (w / 2 - 0.1)
            cz = pz + tz * along + nz * (w / 2 - 0.1)
            tilt = rng.uniform(-0.05, 0.05) * (0.5 if front else 1.0)
            tint = rng.uniform(0.0, 0.3) if front else rng.random()
            slab_m = G.game_matrix((cx, top - thick / 2, cz), (0.0, yaw + rng.uniform(-0.1, 0.1), 0.0)) @ G.game_matrix((0, 0, 0), (tilt, 0.0, tilt))
            piece(dst, slab, slab_m, tint, kind=0.85 if front else 0.0)
            if rng.random() < (0.16 if front else 0.45):
                # gold edging along the block's inner top edge (reference: gilded rim blocks; a few
                # along the front too, so the low dark band does not read as a grey wall)
                trim = G.chunky_block(rng, (length * rng.uniform(0.55, 0.85), 0.045, 0.07), bevel=0.012, segments=1, chips=0)
                inner = 1.0 if (-tz * nx + tx * nz) < 0 else -1.0  # local +z points inward when it opposes the outward normal
                local = G.game_matrix((0.0, thick / 2 + 0.012, inner * (w / 2 - 0.06)), (0.0, 0.0, 0.0))
                piece(dst, trim, slab_m @ local, 0.5, mat_index=GOLD)
        # cliff block under the slab, its face a little in front of or behind the slab edge
        h = rng.uniform(0.75, 1.3)
        d = rng.uniform(0.45, 0.85)
        off = width - 0.12 - d / 2 + rng.uniform(-0.2, 0.12)
        block = G.chunky_block(rng, (length * rng.uniform(0.75, 1.02), h, d), bevel=0.05, segments=1, chips=rng.randint(1, 3))
        y = top - thick - h / 2 + rng.uniform(0.02, 0.12)
        piece(dst, block, G.game_matrix((px + nx * off, y, pz + nz * off), (0.0, yaw + rng.uniform(-0.08, 0.08), 0.0)), rng.random(), kind=0.5)
        # a lower step further in (the island narrows toward the void)
        if rng.random() < 0.7:
            h2 = rng.uniform(0.6, 1.1)
            d2 = rng.uniform(0.5, 0.8)
            off2 = off - rng.uniform(0.25, 0.5)
            block = G.chunky_block(rng, (length * rng.uniform(0.6, 0.95), h2, d2), bevel=0.05, segments=1, chips=2)
            y2 = y - h / 2 - h2 / 2 + rng.uniform(0.0, 0.15)
            piece(dst, block, G.game_matrix((px + nx * off2, y2, pz + nz * off2), (rng.uniform(-0.06, 0.06), yaw + rng.uniform(-0.12, 0.12), 0.0)), rng.random(), kind=0.8)
        rng = original_rng
    return dst


def build_crystal_base(dst, rng, x, z):
    """Rough squarish stone block with a gold band and broken stones round the crystal foot
    (reference), its top at CRYSTAL_BASE_TOP."""
    top = L.CRYSTAL_BASE_TOP
    yaw = rng.uniform(-0.3, 0.3) + math.pi / 4
    h = top + 0.9
    block = G.chunky_block(rng, (1.05, h, 0.95), bevel=0.05, segments=1, chips=3)
    piece(dst, block, G.game_matrix((x, top - h / 2, z), (0.0, yaw, 0.0)), 0.1, kind=0.45)
    band = G.chunky_block(rng, (1.09, 0.06, 0.99), bevel=0.01, segments=1, chips=0)
    piece(dst, band, G.game_matrix((x, top - 0.12, z), (0.0, yaw, 0.0)), 0.5, mat_index=GOLD)
    for k in range(5):
        a = yaw + k * 2 * math.pi / 5 + rng.uniform(-0.25, 0.25)
        hh = rng.uniform(0.18, 0.38)
        stone = G.chunky_block(rng, (rng.uniform(0.22, 0.34), hh, rng.uniform(0.18, 0.28)), bevel=0.03, segments=1, chips=1)
        m = G.game_matrix((x + math.cos(a) * 0.36, top + hh / 2 - 0.05, z + math.sin(a) * 0.36), (0.0, -a, 0.0)) @ G.game_matrix(
            (0, 0, 0), (0.0, 0.0, rng.uniform(0.05, 0.3))
        )
        piece(dst, stone, m, rng.random())


def build_front_crystals(rng):
    """Small violet crystal clusters on the low front band, beside the hand (reference: violet
    crystals break the island's front silhouette). Material index 1 = M_Crystal_Violet."""
    out = bmesh.new()
    front = [s for s in G.outward_samples(L.floor_outline(), 0.4) if s[0][1] > L.FLOOR_FRONT - 0.9]
    for tx in (-5.7, -3.3, 3.5, 5.6):
        (px, pz), (nx, nz), _t, _l = min(front, key=lambda s: abs(s[0][0] - tx))
        cx, cz = px + nx * 0.32, pz + nz * 0.32
        for k in range(3):
            a = k * 2.1 + rng.uniform(-0.4, 0.4)
            h = rng.uniform(0.28, 0.42) * (1.35 if k == 0 else 1.0)
            c = G.crystal(rng, h, rng.uniform(0.06, 0.09), sides=5)
            tilt = 0.0 if k == 0 else rng.uniform(0.35, 0.6)
            G.transform_bm(c, G.game_matrix((cx + math.cos(a) * 0.09 * (k > 0), 0.12, cz + math.sin(a) * 0.09 * (k > 0)), (math.sin(a) * tilt, rng.uniform(0, 6), -math.cos(a) * tilt)))
            G.set_material_index(c, 1)
            G.merge_into(out, c)
    return out


def build_spire_crystals(rng, x, z, height, lean_x, lean_z, yaw):
    """One tall slender spire with a few small crystals at its foot (reference)."""
    out = bmesh.new()
    top = L.CRYSTAL_BASE_TOP
    main = G.crystal(rng, height, 0.34, sides=6)
    G.transform_bm(main, G.game_matrix((x, top - 0.08, z), (-lean_z, yaw, lean_x)))
    G.merge_into(out, main)
    for k in range(3):
        a = yaw + k * 2 * math.pi / 3 + rng.uniform(-0.5, 0.5)
        h = rng.uniform(0.45, 0.85) * (1.3 if k == 0 else 1.0)
        c = G.crystal(rng, h, rng.uniform(0.09, 0.14), sides=5)
        tilt = rng.uniform(0.3, 0.55)
        G.transform_bm(c, G.game_matrix((x + math.cos(a) * 0.2, top - 0.05, z + math.sin(a) * 0.2), (math.sin(a) * tilt, rng.uniform(0, 6), -math.cos(a) * tilt)))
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
    """Ruined archway: built at the proportions of a 2.4-wide arch, then scaled to `width`."""
    k = width / 2.4
    unit = bmesh.new()
    _build_arch_unit(unit, rng, 0.0, 0.0, 2.4, height / k, yaw, broken_side)
    bmesh.ops.scale(unit, vec=Vector((k, k, k)), verts=unit.verts)
    bmesh.ops.translate(unit, vec=Vector(L.to_blender(x, 0.02, z)), verts=unit.verts)
    G.merge_into(dst, unit)


def _build_arch_unit(dst, rng, x, z, width, height, yaw, broken_side):
    half = width / 2
    pillar_h = height - half * 0.85
    tops = []
    for side in (-1, 1):
        px = x + math.cos(yaw) * side * half
        pz = z - math.sin(yaw) * side * half
        top = build_column(dst, rng, px, pz, pillar_h, broken=False, base_y=0.0)
        tops.append(top)
        piece(dst, G.prism(8, 0.335, 0.08, y0=0.0, rot=0.39), G.game_matrix((px, 0.62 + (top - 0.3 - 0.62) * 0.5, pz)), 0.5, mat_index=GOLD)
    spring = min(tops)
    n = 9
    r_in = half - 0.08
    thick = 0.58
    for k in range(n):
        if broken_side == "right" and k in (0, 1):
            continue
        if broken_side == "left" and k in (n - 1, n - 2):
            continue
        a0 = k * math.pi / n
        a1 = (k + 1) * math.pi / n
        am = (a0 + a1) / 2
        arc = (a1 - a0) * (r_in + thick / 2) * 0.95
        bm = G.chunky_block(rng, (arc, thick, 0.78), bevel=0.05, segments=2, chips=1 if rng.random() < 0.5 else 0)
        local = G.game_matrix((math.cos(am) * (r_in + thick / 2), math.sin(am) * (r_in + thick / 2), 0.0), (0.0, 0.0, am - math.pi / 2))
        m = G.game_matrix((x, spring, z), (0.0, yaw, 0.0)) @ local
        piece(dst, bm, m, rng.random())
        if k == n // 2:
            gk = G.chunky_block(rng, (arc * 0.45, thick * 1.1, 0.82), bevel=0.03, segments=1, chips=0)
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
    """Broken chunks lying on the border band, and slabs breaking off the front corners."""
    samples = G.outward_samples(L.floor_outline(), 0.9)
    for _ in range(14):
        (px, pz), (nx, nz), _t, _l = samples[rng.randrange(len(samples))]
        if any(math.hypot(px - s[0], pz - s[1]) < 1.4 for s in L.CRYSTAL_SPIRES) or pz > L.FLOOR_FRONT - 0.6:
            continue
        sz = rng.uniform(0.12, 0.26)
        bm = G.chunky_block(rng, (sz * rng.uniform(1, 1.8), sz, sz * rng.uniform(0.8, 1.4)), bevel=0.03, segments=1, chips=2)
        off = rng.uniform(0.2, 0.55)
        m = G.game_matrix((px + nx * off, 0.05 + sz / 2, pz + nz * off), (rng.uniform(-0.4, 0.4), rng.uniform(0, 6), rng.uniform(-0.4, 0.4)))
        piece(dst, bm, m, rng.random())
    for sx in (-1, 1):
        for k in range(2):
            w = rng.uniform(0.7, 1.1)
            h = rng.uniform(0.35, 0.55)
            d = rng.uniform(0.55, 0.8)
            bm = G.chunky_block(rng, (w, h, d), bevel=0.04, segments=1, chips=2)
            cx = sx * (abs(L.FLOOR_LEFT if sx < 0 else L.FLOOR_RIGHT) + 0.55 + k * 0.7)
            cz = L.FLOOR_FRONT - 1.9 + k * 0.9
            m = G.game_matrix((cx, -0.45 - k * 0.6, cz), (rng.uniform(-0.3, 0.3), rng.uniform(-0.5, 0.5), sx * rng.uniform(0.15, 0.4)))
            piece(dst, bm, m, rng.random(), kind=0.4)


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


# --------------------------------------------------------------------------------------------
# bake
# --------------------------------------------------------------------------------------------


DETAIL_MEAN = 0.86  # mean of the rock detail tile: COLOR_0 is divided by it so detail × light keeps the baked value


def bake_vertex_light(obj, gold_index):
    """Cycles DIFFUSE bake (colour × direct + indirect light) into the object's COLOR_0, per
    corner, then a gentle shoulder. Gold faces keep only the light (M_Gold brings its colour)."""
    colors.layer(obj)
    bpy.context.view_layer.objects.active = obj
    for o in bpy.context.view_layer.objects:
        o.select_set(o == obj)
    t = time.time()
    with bpy.context.temp_override(active_object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT", "COLOR"}, target="VERTEX_COLORS", use_clear=True)
    print(f"vertex bake: {len(obj.data.loops)} corners in {time.time() - t:.1f}s")
    attr = obj.data.color_attributes[colors.COLOR0]
    n = len(attr.data)
    c = np.empty(n * 4, np.float32)
    attr.data.foreach_get("color", c)
    c = c.reshape(n, 4)
    rgb = c[:, :3] * 1.05
    rgb = rgb / (1.0 + rgb * 0.55)
    loop_mat = np.empty(len(obj.data.loops), np.int32)
    poly_mat = np.empty(len(obj.data.polygons), np.int32)
    obj.data.polygons.foreach_get("material_index", poly_mat)
    for p in obj.data.polygons:
        loop_mat[p.loop_start : p.loop_start + p.loop_total] = poly_mat[p.index]
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    gold = loop_mat == gold_index
    rgb[gold] = np.clip(lum[gold] * 2.4, 0.45, 1.0)[:, None]
    rgb[~gold] = rgb[~gold] / DETAIL_MEAN
    # painterly light (reference): lighter, warmer top faces; violet-magenta rim light from the void
    # on the faces turned away from the island's centre
    nrm = np.empty(len(obj.data.loops) * 3, np.float32)
    obj.data.corner_normals.foreach_get("vector", nrm)
    nrm = nrm.reshape(-1, 3)
    pts = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.vertices.foreach_get("co", pts)
    pts = pts.reshape(-1, 3)[np.array([lp.vertex_index for lp in obj.data.loops], np.int32)]
    stone = (~gold).astype(np.float32)
    up = np.clip((nrm[:, 2] - 0.75) / 0.2, 0.0, 1.0) * stone
    rgb = rgb * (1.0 + up[:, None] * np.array([0.12, 0.08, 0.03], np.float32))
    rx, rz = pts[:, 0] / 9.0, -pts[:, 1] / 5.5  # outward direction of the elliptical island (game x, z)
    rl = np.maximum(np.hypot(rx, rz), 1e-4)
    out = np.clip(nrm[:, 0] * rx / rl + (-nrm[:, 1]) * rz / rl, 0.0, 1.0) * (1.0 - np.abs(nrm[:, 2]))
    rim_light = (out ** 1.5) * stone
    rgb = rgb + rim_light[:, None] * np.array([0.10, 0.025, 0.15], np.float32)
    # the front edge sits under the hand and the mana bar: keep it darker and cooler than the lit
    # back and sides so the cards read on top of it (darkened smoothly over the front rim)
    loop_vert = np.empty(len(obj.data.loops), np.int32)
    obj.data.loops.foreach_get("vertex_index", loop_vert)
    co = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.vertices.foreach_get("co", co)
    z_game = -co.reshape(-1, 3)[loop_vert, 1]
    f = np.clip((z_game - (L.FLOOR_FRONT - 0.6)) / 1.0, 0.0, 1.0)
    f = f * f * (3 - 2 * f) * (~gold)
    rgb = rgb * (1.0 - 0.38 * f)[:, None] * (1.0 - f[:, None] * np.array([0.06, 0.05, 0.0], np.float32))
    c[:, :3] = np.clip(rgb, 0.0, 1.0)
    c[:, 3] = 1.0
    attr.data.foreach_set("color", c.ravel())


def rock_detail_image(detail, size=512):
    """Tiling grey detail for the rim (cracks and grain of the painted stone), mean DETAIL_MEAN."""
    lum = detail @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lum = resize_bilinear(lum[..., None].repeat(3, 2), size, size)[..., 0]
    lo, hi = np.percentile(lum, 2), np.percentile(lum, 98)
    t = np.clip((lum - lo) / max(1e-4, hi - lo), 0, 1)
    v = 0.6 + 0.4 * t
    v = v * (DETAIL_MEAN / float(v.mean()))
    rgb = np.clip(np.stack([v * 0.99, v * 1.0, v * 1.02], -1), 0, 1)
    return image_from_array("T_board_rock_detail", linear_to_srgb(rgb))


def build_glow_pools(coll):
    """Soft teal light pools on the stone around each spire (M_Glow quads, radial falloff)."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    for (x, z, *_r) in L.CRYSTAL_SPIRES:
        r = 1.6
        vs = [bm.verts.new(L.to_blender(x + dx * r, 0.06, z + dz * r)) for dx, dz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        f = bm.faces.new(vs)
        for loop, (u, v) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[uv].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    return G.obj_from_bm("ruins_glow", bm, coll)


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

    detail = load_rgb(os.path.join(TEX_DIR, "stone_detail.png"))
    painted = paint_floor(args.floor_size, detail)
    floor_img = image_from_array("T_board_floor", painted["albedo"])
    print(f"floor painted {painted['width']}x{painted['height']} ({time.time() - t0:.1f}s)")

    floor = build_floor(coll)
    rim_bm = build_island_edge(rng)
    for (x, z, *_r) in L.CRYSTAL_SPIRES:
        build_crystal_base(rim_bm, rng, x, z)
    for (x, z, w, h, yaw, broken) in L.ARCHES:
        build_arch(rim_bm, rng, x, z, w, h, yaw, broken)
    for (x, z, h, broken) in L.PILLARS:
        base = G.rock(rng, 0.95, squash=(1.2, 1.0, 1.0), detail=1)
        piece(rim_bm, base, G.game_matrix((x, -0.85, z), (0.0, rng.uniform(0, 6), 0.0)), 0.3, kind=1.0)
        col = bmesh.new()
        build_column(col, rng, 0.0, 0.0, h / 1.25, broken=broken, base_y=0.0, capital=not broken)
        bmesh.ops.scale(col, vec=Vector((1.25, 1.25, 1.25)), verts=col.verts)
        bmesh.ops.translate(col, vec=Vector(L.to_blender(x, -0.05, z)), verts=col.verts)
        G.merge_into(rim_bm, col)
    build_rubble(rim_bm, rng)
    build_underside(rim_bm, rng)
    body = build_body()
    G.set_attr(body, "tint", 0.2)
    G.set_attr(body, "kind", 0.9)
    G.set_material_index(body, STONE)
    G.merge_into(rim_bm, body)
    for f in rim_bm.faces:  # one painted stone surface; ROCK only differs through `kind`
        if f.material_index == ROCK:
            f.material_index = STONE
    cull_hidden_faces(rim_bm)
    rim = G.obj_from_bm("ruins_rim", rim_bm, coll)

    spires_bm = bmesh.new()
    crng = random.Random(77)
    for (x, z, h, lx, lz, yaw) in L.CRYSTAL_SPIRES:
        G.merge_into(spires_bm, build_spire_crystals(crng, x, z, h, lx, lz, yaw))
    G.merge_into(spires_bm, build_front_crystals(random.Random(78)))
    spires = G.obj_from_bm("ruins_spires", spires_bm, coll)
    for f in spires.data.polygons:
        f.use_smooth = False
    pools = build_glow_pools(coll)
    ley = build_ley(coll)
    print(f"geometry built ({time.time() - t0:.1f}s)")

    # ---- bake painted light into the rim's vertex colours (no atlas texture) ----
    stone_bake = bake_stone_material()
    gold_bake = new_material("BAKE_Gold", color=hexc("#E8B54A"))
    for m in (stone_bake, gold_bake):
        rim.data.materials.append(m)
    # flat floor colour for the bounce light: the rim bake does not depend on the floor painting
    floor.data.materials.append(new_material("BAKE_Floor", color=hexc("#6A7090")))
    spires.data.materials.append(emissive_material("BAKE_Crystal", hexc("#2EE6D6"), 6.5))  # teal spill on the stone
    seam_bake = emissive_material("BAKE_Seam", hexc("#C070E0"), 10.0)
    for name in ("leyOpponent", "leySelf"):
        ley[name].data.materials.append(seam_bake)
    ley["leyGlow"].hide_render = True
    pools.hide_render = True
    setup_bake_lights()
    cycles_setup(args.samples, args.gpu)
    bake_vertex_light(rim, GOLD)
    ley["leyGlow"].hide_render = False
    pools.hide_render = False
    for a in ("tint", "kind"):
        if a in rim.data.attributes:
            rim.data.attributes.remove(rim.data.attributes[a])
    uv.box(rim, scale=0.45)  # tiling rock detail
    if args.dump:
        os.makedirs(args.dump, exist_ok=True)
        save_png(os.path.join(args.dump, "board_floor.png"), painted["albedo"])

    # ---- export materials (slots from src/scene/materials/slots.ts) ----
    glow_img = glow_strip_image()
    detail_img = rock_detail_image(detail)
    m_floor = slot_material("M_Unlit.floor", image=floor_img)
    m_ruins = slot_material("M_Unlit.ruins", image=detail_img)
    m_gold = slot_material("M_Gold", "#F2C14E", extras={"shine": 0.6})
    m_crystal = slot_material("M_Crystal_Teal", "#2EE6D6", extras={"intensity": 2.0, "pulse": 0.25})
    m_crystal_violet = slot_material("M_Crystal_Violet", "#A45CFF", extras={"intensity": 1.4, "pulse": 0.2})
    m_pool = slot_material("M_Glow.pool", "#2EE6D6", extras={"intensity": 0.55})
    m_ley_o = slot_material("M_Ley_Opponent", "#E83FCB", extras={"intensity": 0.8, "speed": 0.6})
    m_ley_s = slot_material("M_Ley_Self", "#2EE6D6", extras={"intensity": 0.8, "speed": 0.6})
    m_glow = slot_material("M_Glow", "#FFFFFF", image=glow_img, alpha_image=True, extras={"intensity": 0.4, "pulse": 0.3})

    def set_mats(obj, mats):
        # replace slot by slot: materials.clear() would reset every face's material_index to 0
        # (that is how the rim's gold trims and the violet crystals got lost before)
        slots = obj.data.materials
        while len(slots) > len(mats):
            slots.pop()
        for i, m in enumerate(mats):
            if i < len(slots):
                slots[i] = m
            else:
                slots.append(m)

    set_mats(floor, [m_floor])
    set_mats(rim, [m_ruins, m_gold])
    set_mats(spires, [m_crystal, m_crystal_violet])
    set_mats(pools, [m_pool])
    set_mats(ley["leyOpponent"], [m_ley_o])
    set_mats(ley["leySelf"], [m_ley_s])
    set_mats(ley["leyGlow"], [m_glow])
    spire_tips = [gpos(s[0], L.CRYSTAL_BASE_TOP + s[2] * 0.6, s[1]) for s in L.CRYSTAL_SPIRES]

    if args.preview:
        pv = {}
        objs = [floor, rim, spires, *ley.values()]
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

    # ---- lod1 copies: same node names, half-size floor texture, decimated rim, smaller detail ----
    floor1_img = image_from_array("T_board_floor_lod1", resize_bilinear(painted["albedo"], painted["height"] // 2, painted["width"] // 2))
    floor1 = duplicate(floor, "floor.lod1")
    set_mats(floor1, [slot_material("M_Unlit.floorLod1", image=floor1_img)])
    ley1 = {k: duplicate(o, f"{k}.lod1") for k, o in ley.items()}
    rim1 = lod.decimate(duplicate(rim, "rim.lod1"), 0.4)
    # low/medium: a 256 px detail tile (0.3 MB on the GPU instead of 1.3 MB with mipmaps)
    set_mats(rim1, [slot_material("M_Unlit.ruinsLod1", image=rock_detail_image(detail, 256)), m_gold])
    spires1 = duplicate(spires, "spires.lod1")
    pools1 = duplicate(pools, "glow.lod1")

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

    for name, parts in (("board-ruins", (rim, spires, pools)), ("board-ruins-lod1", (rim1, spires1, pools1))):
        ruins = Asset(name, category="env-piece", node_prefix="board-ruins")
        for part, obj in zip(("rim", "spires", "glow"), parts):
            ruins.add(part, obj)
        ruins.anchor("spireLeft", spire_tips[0])
        ruins.anchor("spireRight", spire_tips[1])
        ruins.export(args, image_format="WEBP")
    print(f"done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
