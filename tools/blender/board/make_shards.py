"""Builds board-shards.glb: the floating rock chunks and crystals that drift in the void around
the battlefield (WP-ASSET-BATTLEFIELD). The runtime (src/scene/environment/FloatingShards.tsx)
instances each variant many times with a slow idle bob and spin.

    npm run assets:build -- board --only make_shards

Parts (each centred on its own pivot, about 1 unit across; the runtime scales and places them):
- `board-shards__rock0` … `rock4`  broken masonry blocks and raw rock lumps (`M_Rock`); COLOR_0
                                    is a painted top-light / underside-dark ramp.
- `board-shards__crystal0` … `crystal2` double-terminated floating crystals
                                    (`M_Crystal_Teal`; crystal2 is `M_Crystal_Violet`).
"""

from __future__ import annotations

import math
import os
import random
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))

import bmesh  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import board_geo as G  # noqa: E402
from _lib import Asset, begin, colors, materials, scene  # noqa: E402


def centre(bm):
    c = Vector((0, 0, 0))
    for v in bm.verts:
        c += v.co
    c /= max(1, len(bm.verts))
    bmesh.ops.translate(bm, vec=-c, verts=bm.verts)


def painted_light(co, n, _poly):
    """Hand-painted light: lit crown, dark violet underside (the void light comes from above)."""
    k = 0.62 + 0.38 * max(0.0, n.z) - 0.12 * max(0.0, -n.z)
    return (k * 0.98, k * 0.96, min(1.0, k * 1.04), 1.0)


def main():
    args = begin(__file__)
    coll = scene.collection("build")
    rng = random.Random(4242)
    m_rock = materials.slot("M_Rock", "#5A5288", roughness=1.0)
    m_teal = materials.slot("M_Crystal_Teal", "#2EE6D6", extras={"intensity": 1.2, "pulse": 0.3})
    m_violet = materials.slot("M_Crystal_Violet", "#A64DFF", extras={"intensity": 1.2, "pulse": 0.3})
    asset = Asset("board-shards", category="env-piece", triangles=4000)
    for i in range(5):
        if i < 3:
            size = (rng.uniform(0.8, 1.1), rng.uniform(0.55, 0.8), rng.uniform(0.6, 0.9))
            bm = G.chunky_block(rng, size, bevel=0.07, segments=1, chips=3)
        else:
            bm = G.rock(rng, 0.55, squash=(1.2, 0.8, 1.0), detail=1)
        G.transform_bm(bm, G.game_matrix())  # board_geo builds in game axes (y up)
        centre(bm)
        ob = G.obj_from_bm(f"rock{i}", bm, coll)
        materials.assign(ob, m_rock)
        colors.paint(ob, painted_light)
        asset.add(f"rock{i}", ob)
    for i in range(3):
        bm = bmesh.new()
        top = G.crystal(rng, rng.uniform(0.9, 1.2), 0.2, sides=6)
        G.merge_into(bm, top)
        bottom = G.crystal(rng, 0.45, 0.2, sides=6)
        bmesh.ops.transform(bottom, matrix=Matrix.Rotation(math.pi, 4, "X"), verts=bottom.verts)  # point down
        G.merge_into(bm, bottom)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.03)
        G.transform_bm(bm, G.game_matrix())
        centre(bm)
        ob = G.obj_from_bm(f"crystal{i}", bm, coll)
        materials.assign(ob, m_violet if i == 2 else m_teal)
        for f in ob.data.polygons:
            f.use_smooth = False
        asset.add(f"crystal{i}", ob)
    asset.export(args)


if __name__ == "__main__":
    main()
