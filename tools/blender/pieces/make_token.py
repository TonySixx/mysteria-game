"""Unit token seals (one GLB per rarity) and the taunt shield add-on.

    blender -b --factory-startup -P tools/blender/pieces/make_token.py -- --out src/assets/models/pieces/

Outputs (ids in src/scene/assets/sets/pieces.ts):
  token-common.glb … token-legendary.glb   pieces.token.<rarity>   (pieces.token = common)
  token-taunt.glb                           pieces.token.taunt      (add-on under any token)

Contract (ARCHITECTURE §6.1, §9): diameter TOKEN.diameter, body height TOKEN.height (read from
src/scene/layout/dimensions.ts; the model is designed at 1.6 × 0.22 and scaled to the current
numbers), pivot at the base centre, face up. The bottom of the face (attack/health gems) points
at the local player (world +Z, Blender -Y). Gem crowns rise to ~0.29 so the numbers sit proud of
the rim, as in the reference. No shadow and no rune ring: WP-BOARD renders both under the token.

Nodes (node prefix `token` in every rarity file): token__frame (M_Frame band recoloured by rarity
at runtime, M_Gold lip/bezels/rivets/wing feathers), token__frame__outline (hull baked by the
pipeline), token__art (M_Art, UV0 = art square, the window is the inscribed circle),
token__gemAttack, token__gemHealth, token__gemRarity; anchors anchor__attackGem,
anchor__healthGem (centres of the gem crowns), anchor__art, anchor__fx (top of the body),
anchor__rarity. Taunt add-on: token__taunt (+ outline), base pivot, sits under the seal.
"""

from __future__ import annotations

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pieces_lib as L  # noqa: E402

# Designed at the nominal size; `L.fit` scales the result to TOKEN in dimensions.ts.
R = 0.8
H = 0.22
ART_R = 0.705  # thin gilded ring like battlefield.png (art ≈ 88 % of the seal)
ART_Z = 0.17
GEM_RADIUS = 0.69  # distance of the gem centres from the token centre
GEM_ANGLE = math.radians(44)  # from straight down (towards the player)
GEM_SIZE = 0.155  # stat gems ≈ 23 % of the seal diameter with the bezel (battlefield.png)
GEM_TOP = 0.29

RARITIES = ["common", "uncommon", "rare", "epic", "legendary"]

FRAME = "M_Frame"
GOLD = "M_Gold"


def gem_centers():
    x = math.sin(GEM_ANGLE) * GEM_RADIUS
    y = -math.cos(GEM_ANGLE) * GEM_RADIUS
    return (-x, y), (x, y)


# Attack gem: pointy-top hexagon. Health gem: seven-sided shield with a point at the bottom.
def attack_outline(s=GEM_SIZE):
    return L.polygon_regular(6, s, 0.0, sx=0.95, sy=1.06)


def health_outline(s=GEM_SIZE):
    # clockwise seen from +Z, starting top-left
    pts = [(-0.62, 0.8), (0.62, 0.8), (1.0, 0.22), (0.82, -0.48), (0.0, -1.06), (-0.82, -0.48), (-1.0, 0.22)]
    return [(x * s, y * s) for x, y in pts]


# --------------------------------------------------------------------------------------------
# Frame
# --------------------------------------------------------------------------------------------

# (r, z) from the back centre outward, up the outer wall, over the crest, down to the art.
PROFILE = [
    (0.0, 0.02),
    (0.6, 0.02),
    (0.77, 0.0),
    (0.793, 0.014),
    (0.80, 0.05),
    (0.80, 0.11),
    (0.792, 0.16),
    (0.778, 0.198),
    (0.758, 0.22),
    (0.738, 0.214),
    (0.728, 0.196),
    (0.72, 0.207),
    (0.712, 0.196),
    (ART_R, ART_Z),
]
# slot per band (len(PROFILE) - 1): the band is M_Frame (rarity metal), the inner bead is gold
PROFILE_MATS = [FRAME] * 10 + [GOLD] * 3
# painted light (COLOR_0 greyscale multiplier) per profile point: dark base and outer wall,
# bright crest, dark engraved groove, bright bead, shadowed drop into the art
PROFILE_SHADE = [0.28, 0.3, 0.32, 0.4, 0.5, 0.58, 0.78, 0.96, 1.0, 0.9, 0.42, 1.0, 0.62, 0.3]
SEGMENTS = 56


def build_frame(name="token__frame"):
    mb = L.MeshBuilder(name)
    L.slot(FRAME)
    L.slot(GOLD)
    light = (-0.45, 0.55)  # painted key from the upper left of the face

    def color(i, k, x, y, z):
        # gentle painted gradient across the face: lit upper-left, darker lower-right
        s = PROFILE_SHADE[i] * (0.86 + 0.14 * ((x * light[0] + y * light[1]) / R))
        return (s, s * 0.97, s * 0.93)

    L.lathe(mb, PROFILE, PROFILE_MATS, SEGMENTS, color_fn=color)
    return mb


def build_art(name="token__art", radius=ART_R, z=ART_Z, n=64):
    mb = L.MeshBuilder(name, colors=False)
    L.slot("M_Art")
    ring = [(math.sin(L.TAU * k / n) * radius, math.cos(L.TAU * k / n) * radius, z) for k in range(n)]
    vs = [mb.vert(p) for p in ring]

    def uv(co):
        return (co[0] / (2 * radius) + 0.5, co[1] / (2 * radius) + 0.5)

    L.cap(mb, vs, "M_Art", flip=True, uv_fn=uv, center=(0.0, 0.0, z))
    return mb.to_object(sharp_angle=math.radians(80))


def gem_with_bezel(mb_gem, mb_frame, outline, center, gem_slot, *, z_gem=0.17, top=GEM_TOP, bezel_w=0.02, bezel_top=0.212):
    L.slot(gem_slot)
    # girdle ends level with the bezel crest so the whole faceted crown shows (jewel setting)
    # cut stone: a flat table for the number, a steep crown with two facet rings (split normals)
    L.faceted_gem(mb_gem, outline, z0=z_gem, girdle=bezel_top - z_gem + 0.004, height=top - z_gem, mat=gem_slot, center=center, table=0.48, star=0.78)
    L.bezel(mb_frame, outline, width=bezel_w, z0=0.03, z1=bezel_top, mat=GOLD, center=center, lip=0.25, foot=1.3)


# --------------------------------------------------------------------------------------------
# Rarity ornaments (top of the seal, +Y)
# --------------------------------------------------------------------------------------------


# The reference seals are plain round medallions: rarity reads from the small rarity stone at
# 12 o'clock only (tiny setting, within ~5 % of the diameter); legendary adds fine filigree ON
# the ring (never outside it). The frame itself is gold for every rarity.
RARITY_GEM_R = {"common": 0.048, "uncommon": 0.05, "rare": 0.052, "epic": 0.055, "legendary": 0.058}
RING_MID = (ART_R + R) / 2 + 0.004


def build_ornament(kind: str, mb_frame: L.MeshBuilder, mb_gem: L.MeshBuilder):
    """Rarity stone at the top of the ring (+ legendary filigree); returns the stone's crown."""
    gem_c = (0.0, RING_MID)
    gem_outline = L.polygon_regular(4, RARITY_GEM_R[kind], 0.0, sx=0.8, sy=1.18)
    L.slot("M_Gem_Rarity")
    z0 = 0.205
    L.faceted_gem(mb_gem, gem_outline, z0=z0, girdle=0.012, height=0.058, mat="M_Gem_Rarity", center=gem_c, table=0.36, star=0.82)
    L.bezel(mb_frame, gem_outline, width=0.016, z0=0.16, z1=z0 + 0.024, mat=GOLD, center=gem_c, lip=0.3)
    if kind == "legendary":
        # engraved filigree: small raised diamonds along the ring crest, clear of the gems
        leaf = L.ensure_cw([(-0.034, 0.0), (0.0, 0.013), (0.034, 0.0), (0.0, -0.013)])
        skip = [0.0, 180.0 - math.degrees(GEM_ANGLE), 180.0 + math.degrees(GEM_ANGLE)]
        for k in range(24):
            deg = k * 15.0 + 7.5
            if min(abs((deg - s_ + 180.0) % 360.0 - 180.0) for s_ in skip) < 24.0:
                continue
            a = math.radians(deg)
            c = (math.sin(a) * RING_MID, math.cos(a) * RING_MID)
            pts = L.place_outline(leaf, c, -a)
            L.relief(mb_frame, pts, z0=0.2, z1=0.229, ridge=0.006, inset=0.006, mat=GOLD, bevel=0.004)
    return (gem_c[0], gem_c[1], z0 + 0.058)


# --------------------------------------------------------------------------------------------
# Outline hull, shadow
# --------------------------------------------------------------------------------------------


# --------------------------------------------------------------------------------------------
# Assemble
# --------------------------------------------------------------------------------------------


def build_token(rarity: str):
    frame = build_frame()
    gems_mb = {
        "attack": L.MeshBuilder("token__gemAttack"),
        "health": L.MeshBuilder("token__gemHealth"),
        "rarity": L.MeshBuilder("token__gemRarity"),
    }
    (ax, ay), (hx, hy) = gem_centers()
    gem_with_bezel(gems_mb["attack"], frame, attack_outline(), (ax, ay), "M_Gem_Attack")
    gem_with_bezel(gems_mb["health"], frame, health_outline(), (hx, hy), "M_Gem_Health")
    rarity_c = build_ornament(rarity, frame, gems_mb["rarity"])
    objs = [frame.to_object(), build_art()]
    for mb in gems_mb.values():
        objs.append(mb.to_object(sharp_angle=math.radians(10)))
    objs.append(L.anchor("attackGem", (ax, ay, GEM_TOP + 0.004)))
    objs.append(L.anchor("healthGem", (hx, hy, GEM_TOP + 0.004)))
    objs.append(L.anchor("art", (0.0, 0.0, ART_Z)))
    objs.append(L.anchor("fx", (0.0, 0.0, H)))
    objs.append(L.anchor("rarity", rarity_c))
    return fit_token(objs)


def fit_token(objs):
    t = L.dims()["TOKEN"]
    return L.fit(objs, (t["diameter"] / (2 * R), t["diameter"] / (2 * R), t["height"] / H))


# Taunt: a heavy rampart of grey stone blocks around the seal, gilded inner trim. Blocks are
# irregular in length, height and reach (a wall, not a cog), with four tall buttresses with gold
# caps at the diagonals; everything stays below the stat gems so the numbers remain readable.
TAUNT_STONE = "#8A8C9E"


def stone_sector(a0, a1, r0, r1, n=3):
    outer = [(math.sin(a0 + (a1 - a0) * k / n) * r1, math.cos(a0 + (a1 - a0) * k / n) * r1) for k in range(n + 1)]
    inner = [(math.sin(a1 - (a1 - a0) * k / n) * r0, math.cos(a1 - (a1 - a0) * k / n) * r0) for k in range(n + 1)]
    return L.ensure_cw(outer + inner)


def build_taunt():
    import random

    rng = random.Random(311)
    mb = L.MeshBuilder("token__taunt")
    L.slot("M_Stone", color=TAUNT_STONE)
    L.slot(GOLD)
    gap = math.radians(3.0)
    # wall blocks between the buttresses (diagonals at 45°, 135°, 225°, 315°)
    for q in range(4):
        b0 = math.radians(45 + 90 * q) + math.radians(9)
        b1 = math.radians(135 + 90 * q) - math.radians(9)
        cuts = [b0]
        while cuts[-1] < b1 - math.radians(20):
            cuts.append(cuts[-1] + math.radians(rng.uniform(20, 30)))
        cuts[-1] = b1
        for a0, a1 in zip(cuts, cuts[1:]):
            r1 = rng.uniform(1.0, 1.06)
            z1 = rng.uniform(0.14, 0.19)
            shade = rng.uniform(0.78, 0.95)
            L.extrude_outline(mb, stone_sector(a0 + gap / 2, a1 - gap / 2, 0.79, r1), z0=0.0, z1=z1, mat_top="M_Stone", mat_side="M_Stone", bevel=0.022, top_col=(shade, shade, shade * 1.03), side_col=(shade * 0.5, shade * 0.5, shade * 0.56))
    # buttresses: taller, wider stones with a gold cap
    for q in range(4):
        c = math.radians(45 + 90 * q)
        w = math.radians(8.5)
        L.extrude_outline(mb, stone_sector(c - w, c + w, 0.79, 1.13, n=2), z0=0.0, z1=0.23, mat_top="M_Stone", mat_side="M_Stone", bevel=0.026, top_col=(0.98, 0.98, 1.0), side_col=(0.48, 0.48, 0.54))
        cap = stone_sector(c - w * 0.7, c + w * 0.7, 0.86, 1.07, n=2)
        L.relief(mb, cap, z0=0.21, z1=0.255, ridge=0.0, inset=0.0, mat=GOLD, bevel=0.01, top_col=(1.0, 0.96, 0.86))
    # gilded inner trim where the wall meets the seal
    trim_shade = ((0.5, 0.46, 0.4), (0.95, 0.9, 0.8), (1.0, 0.97, 0.9), (0.6, 0.52, 0.42))
    L.lathe(mb, [(0.79, 0.12), (0.79, 0.17), (0.82, 0.185), (0.85, 0.165)], [GOLD] * 3, 48, color_fn=lambda i, k, x, y, z: trim_shade[i])
    return fit_token([mb.to_object(sharp_angle=math.radians(40))])


def main():
    args = L.parse_args(__file__)
    for rarity in RARITIES:
        if not L.wanted(args, f"token-{rarity}"):
            continue
        L.reset_scene()
        objs = build_token(rarity)
        L.triangulate_all(objs)
        L.export_asset(args, f"token-{rarity}", "token", objs, node_prefix="token", outline=("frame", "gemAttack", "gemHealth"), anchors=("rarity",))
    if L.wanted(args, "token-taunt"):
        L.reset_scene()
        objs = build_taunt()
        L.triangulate_all(objs)
        L.export_asset(args, "token-taunt", "overlay", objs, node_prefix="token", outline=("taunt",), triangles=1500)


if __name__ == "__main__":
    main()
