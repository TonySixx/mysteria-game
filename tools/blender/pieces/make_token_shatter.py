"""Pre-fractured unit token for the death shatter (WP-VFX-CORE, ARCHITECTURE §7).

    blender -b --factory-startup -P tools/blender/pieces/make_token_shatter.py

Output: token-shatter.glb (id pieces.token.shatter, category token-shatter: ≤ 4k triangles,
12–20 chunks, base pivot).

The seal of make_token.py (same profile, same art window and art UVs) cut into 15 chunky
Voronoi cells plus the two stat gems with their bezels as their own chunks (17 chunks). Every
chunk is a closed solid: the cut walls are `M_Rock` (the stone core of the seal), the front
keeps `M_Frame` / `M_Gold` / `M_Art`. Art faces keep the token's UV0 (u = x / art diameter + 0.5,
v likewise), so the runtime samples the dying unit's art exactly where the token showed it.

Nodes `token-shatter__chunk00` … `chunk14`, `token-shatter__gemAttack`, `token-shatter__gemHealth`.
Each node's origin is its chunk's centre (node translation = pivot for the burst); the mesh
is relative to it. Anchor `anchor__fx` at the top centre. No outline hulls (the chunks fly).
"""

from __future__ import annotations

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402

import make_token as T  # noqa: E402
import pieces_lib as L  # noqa: E402

CELLS = 15
SEGMENTS = 40
INTERIOR = "M_Rock"
INTERIOR_COL = (0.62, 0.58, 0.7, 1.0)


def solid() -> L.MeshBuilder:
    """Closed seal: lathe of the token profile (bottom pole, rim, inner lip) capped by the art."""
    mb = L.MeshBuilder("token-shatter__solid")
    for m in dict.fromkeys(T.PROFILE_MATS):
        L.slot(m)
    L.slot("M_Art")
    L.slot(INTERIOR, color="#4B4466")
    light = (-0.45, 0.55)

    def color(i, k, x, y, z):
        s = T.PROFILE_SHADE[i] * (0.86 + 0.14 * ((x * light[0] + y * light[1]) / T.R))
        return (s, s * 0.97, s * 0.93)

    rings = L.lathe(mb, T.PROFILE, T.PROFILE_MATS, SEGMENTS, color_fn=color)
    rim = [v for v, _ in rings[-1]]

    def art_uv(co):
        return (co[0] / (2 * T.ART_R) + 0.5, co[1] / (2 * T.ART_R) + 0.5)

    L.cap(mb, rim, "M_Art", flip=True, uv_fn=art_uv, center=(0.0, 0.0, T.ART_Z))
    mb.mat_index(INTERIOR)
    bmesh.ops.remove_doubles(mb.bm, verts=mb.bm.verts, dist=1e-6)
    return mb


def seeds() -> list[Vector]:
    """Deterministic, evenly spread cell centres (sunflower spiral with a fixed jitter)."""
    rng = random.Random(1907)
    out = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(CELLS):
        r = T.R * 0.9 * math.sqrt((i + 0.6) / CELLS)
        a = i * golden + rng.uniform(-0.25, 0.25)
        out.append(Vector((math.sin(a) * r, math.cos(a) * r, T.H * 0.5 + rng.uniform(-0.04, 0.04))))
    return out


def cell(src: L.MeshBuilder, pts: list[Vector], i: int, name: str) -> L.MeshBuilder:
    bm = src.bm.copy()
    uv = bm.loops.layers.uv["UVMap"]
    col = bm.loops.layers.float_color["Col"]
    interior = src.mats.index(INTERIOR)
    p = pts[i]
    for j, q in enumerate(pts):
        if j == i:
            continue
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(p + q) * 0.5, plane_no=(q - p).normalized(), clear_outer=True, dist=1e-6)
        boundary = [e for e in bm.edges if e.is_boundary]
        if boundary:
            filled = bmesh.ops.holes_fill(bm, edges=boundary, sides=0)["faces"]
            for f in filled:
                f.material_index = interior
                f.smooth = False
                for loop in f.loops:
                    loop[uv].uv = (0.0, 0.0)
                    loop[col] = INTERIOR_COL
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    out = L.MeshBuilder(name)
    out.bm.free()
    out.bm, out.uv, out.col, out.mats = bm, uv, col, list(src.mats)
    return out


def recentre(obj) -> None:
    """Node origin = chunk centre (vertex mean); the mesh becomes relative to it."""
    me = obj.data
    c = sum((v.co for v in me.vertices), Vector()) / max(1, len(me.vertices))
    for v in me.vertices:
        v.co -= c
    me.update()
    obj.location = c


def build():
    src = solid()
    pts = seeds()
    objs = []
    for i in range(CELLS):
        objs.append(cell(src, pts, i, f"token-shatter__chunk{i:02d}").to_object(sharp_angle=math.radians(40)))
    src.bm.free()
    (ax, ay), (hx, hy) = T.gem_centers()
    for part, outline, c, slot_name in (("gemAttack", T.attack_outline(), (ax, ay), "M_Gem_Attack"), ("gemHealth", T.health_outline(), (hx, hy), "M_Gem_Health")):
        mb = L.MeshBuilder(f"token-shatter__{part}")
        L.slot(T.GOLD)
        T.gem_with_bezel(mb, mb, outline, c, slot_name)
        objs.append(mb.to_object(sharp_angle=math.radians(10)))
    objs.append(L.anchor("fx", (0.0, 0.0, T.H)))
    T.fit_token(objs)
    for o in objs:
        if o.type == "MESH":
            recentre(o)
    return objs


def main():
    args = L.parse_args(__file__)
    if not L.wanted(args, "token-shatter"):
        return
    L.reset_scene()
    objs = build()
    L.triangulate_all(objs)
    L.export_asset(args, "token-shatter", "token-shatter", objs, node_prefix="token-shatter", keep_transform=True)


if __name__ == "__main__":
    main()
