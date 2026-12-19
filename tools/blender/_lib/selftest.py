"""Self-test of the pipeline library: builds a few throw-away assets with every helper and
exports them to a temp folder (`node tools/build-assets.mjs selftest` runs it twice, compares
the bytes for determinism, then runs the GLB checks on the results).

    blender -b --factory-startup --python-exit-code 1 -P tools/blender/_lib/selftest.py -- --out <dir>

Not shipped: the outputs never go to src/assets/models.
"""

import math
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from _lib import Asset, bake, begin, colors, geo, lod, materials, mesh, uv  # noqa: E402

args = begin(__file__)

# --- a token-like asset: frame ring, art disc with unit-square UVs, two stat gems, anchors
frame_gold = materials.slot("M_Frame.gold", "#E8B64A", extras={"shine": 0.6})
frame_silver = materials.slot("M_Frame.silver", "#C8D0E0")
art = materials.slot("M_Art")
attack = materials.slot("M_Gem_Attack", "#FFAA2B")
health = materials.slot("M_Gem_Health", "#E2324E")
stone = materials.slot("M_Stone", "#C9CEDC")
rune = materials.slot("M_Emissive_Teal", "#2EE6D6", emissive="#2EE6D6", emissive_strength=3.0, extras={"pulse": 0.5})


def token(name: str, frame_mat, node_prefix=None) -> Asset:
    a = Asset(name, category="token", node_prefix=node_prefix)
    base = mesh.cylinder(f"{name}.base", 0.8, 0.12, segments=40, bevel=0.02, bevel_segments=2)
    mesh.shade_smooth(base, 40)
    ring = mesh.ring(f"{name}.ring", 0.8, 0.66, 0.1, segments=40, bevel=0.025, bevel_segments=2)
    mesh.translate(ring, (0, 0, 0.12))
    mesh.shade_smooth(ring, 50)
    disc = mesh.cylinder(f"{name}.art", 0.66, 0.005, segments=40)
    mesh.translate(disc, (0, 0, 0.12))
    uv.planar(disc, "Z", (-0.66, -0.66, 0.66, 0.66), faces=lambda f: f.normal.z > 0.9)
    g1 = mesh.gem(f"{name}.atk", 0.2, 0.16, facets=8)
    mesh.place(g1, location=(-0.58, -0.58, 0.2), rotation_deg=(90, 0, 0))
    g2 = mesh.cabochon(f"{name}.hp", 0.2, 0.1, segments=16, rings=3)
    mesh.place(g2, location=(0.58, -0.58, 0.14))
    scroll = mesh.filigree(f"{name}.scroll", geo.spiral_points(0.02, 0.12, 1.25, 24), 0.03, 0.02, width_end=0.012)
    mesh.place(scroll, location=(0, 0.72, 0.22))
    colors.gradient(base, (0.6, 0.6, 0.7), (1, 1, 1))
    colors.bake_ao([base, ring], occluders=[base, ring, g1, g2], samples=16, distance=0.2)
    colors.emissive_mask(scroll, lambda co, n, p: 1.0 if n.z > 0.5 else 0.2)
    a.add("base", base, stone, outline=True, outline_decimate=0.5)
    a.add("frame", ring, frame_mat, outline=True)
    a.add("art", disc, art)
    a.add("gemAttack", g1, attack)
    a.add("gemHealth", g2, health)
    a.add("scroll", scroll, rune)
    a.anchor("attackGem", (-0.58, -0.58, 0.3))
    a.anchor("healthGem", (0.58, -0.58, 0.3))
    a.anchor("art", (0, 0, 0.13))
    a.anchor("fx", (0, 0, 0.5))
    return a


# Two assets with identical anchor names and two variants of M_Frame in one Blender file.
token("selftest-token", frame_gold).export(args)
token("selftest-token-silver", frame_silver, node_prefix="selftest-token").export(args)  # variant: same node names

# --- a slab asset with every other builder, a baked texture and a LOD
parts = []
slab = mesh.slab("slab", (2.0, 1.4, 0.2), bevel=0.04, bevel_segments=2)
parts.append(("slab", slab))
card = mesh.rounded_rect("card", 1.5, 2.1, 0.03, 0.09, corner_segments=4)
mesh.translate(card, (0, 0, 0.2))
parts.append(("card", card))
rock = mesh.rock("rock", 0.3, seed=7, detail=2, flat_bottom=-0.3)
mesh.place(rock, location=(0.7, 0.4, 0.2))
parts.append(("rock", rock))
shard = mesh.crystal("shard", 0.08, 0.5, sides=6, seed=3, jitter=0.15)
mesh.place(shard, location=(-0.7, 0.4, 0.2), rotation_deg=(12, -8, 20))
parts.append(("shard", shard))
star = mesh.extrude_polygon("star", geo.star_points(5, 0.2, 0.09), 0.04, bevel=0.01)
mesh.place(star, location=(0, -0.5, 0.2))
parts.append(("star", star))
tor = mesh.torus("torus", 0.25, 0.04, 24, 8)
mesh.place(tor, location=(0.6, -0.4, 0.3))
parts.append(("torus", tor))
band = mesh.sweep("band", geo.profile_round_bevel(0.06, 0.05, 0.015, 2), geo.rounded_rect_points(1.6, 2.2, 0.1, 3), closed_path=True)
mesh.translate(band, (0, 0, 0.2))
parts.append(("band", band))
wire = mesh.tube("wire", [(math.cos(t / 10) * 0.4, math.sin(t / 10) * 0.4, 0.3 + t * 0.01) for t in range(30)], 0.01, 6,
                 taper=lambda t: 1.0 - 0.7 * t)
parts.append(("wire", wire))
pillar = mesh.lathe("pillar", [(0.0, 0.0), (0.12, 0.0), (0.1, 0.05), (0.08, 0.5), (0.11, 0.55), (0.0, 0.55)], 12)
mesh.place(pillar, location=(-0.8, -0.5, 0.2))
parts.append(("pillar", pillar))
twin = mesh.mirror(mesh.box("twin", (0.1, 0.1, 0.1)), "X")
mesh.translate(twin, (0.3, 0, 0.25))
parts.append(("twin", twin))
spokes = mesh.radial_array(mesh.box("spoke", (0.02, 0.3, 0.02)), 6)
mesh.translate(spokes, (0, 0, 0.4))
parts.append(("spokes", spokes))
cutter = mesh.box("cutter", (0.6, 0.05, 0.1))
mesh.translate(cutter, (0, 0, 0.15))
mesh.boolean(slab, cutter)
uv.smart(slab)

for _name, obj in parts:
    obj.data.materials.append(stone)
tex = bake.bake_texture([slab], "selftest-slab", size=64, bake_type="DIFFUSE")
assert tex.size[0] == 64, tex.size
textured = materials.slot("M_Unlit", "#FFFFFF", texture=tex)
slab.data.materials.clear()
slab.data.materials.append(textured)

lod1 = lod.copies([o for _, o in parts], 0.5, planar_deg=5)
board = Asset("selftest-board", category="env-piece")
for name, obj in parts:
    board.add(name, obj)
board.anchor("center", (0, 0, 0.2))
board.export(args, image_format="WEBP")

board1 = Asset("selftest-board-lod1", category="env-piece")
for (name, _), obj in zip(parts, lod1):
    board1.add(name, obj)
board1.export(args)

# --- validation must catch errors
bad = Asset("selftest-bad", category="token")
junk = mesh.box("junk", (1, 1, 1))
junk.data.materials.append(materials.slot("M_Glass"))
bad.add("junk", junk)
errors, _ = bad.validate()
assert any("anchor__attackGem" in e for e in errors), errors
try:
    materials.slot("M_NotASlot")
    raise AssertionError("unknown slot accepted")
except ValueError:
    pass
print("[selftest] library OK")
