"""Unit token seals (one GLB per rarity) and the taunt shield add-on.

    blender -b --factory-startup -P tools/blender/pieces/make_token.py -- --out src/assets/models/pieces/

Outputs (ids in src/scene/assets/sets/pieces.ts):
  token-common.glb … token-legendary.glb   pieces.token.<rarity>   (pieces.token = common)
  token-taunt.glb                           pieces.token.taunt      (add-on under any token)

Contract (ARCHITECTURE §6.1, §9): diameter 1.6, body height 0.22, pivot at the base centre,
face up. The bottom of the face (attack/health gems) points at the local player (world +Z,
Blender -Y). Gem crowns rise to ~0.26 so the numbers sit proud of the rim, as in the reference.

Nodes: token__frame (M_Frame band recoloured by rarity at runtime, M_Gold lip/bezels/ornaments),
token__art (M_Art, UV0 = art square, the window is the inscribed circle), token__gemAttack,
token__gemHealth, token__gemRarity, token__frame__outline (hull, no material), token__shadow
(M_Shadow quad, keep it on the table), anchors anchor__attackGem, anchor__healthGem, anchor__art,
anchor__fx, anchor__rarity.
"""

from __future__ import annotations

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pieces_lib as L  # noqa: E402

R = 0.8  # TOKEN.diameter / 2
H = 0.22  # TOKEN.height
ART_R = 0.655
ART_Z = 0.17
GEM_RADIUS = 0.70  # distance of the gem centres from the token centre
GEM_ANGLE = math.radians(42)  # from straight down (towards the player)
GEM_SIZE = 0.195
GEM_TOP = 0.288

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
    (0.56, 0.02),
    (0.745, 0.0),
    (0.79, 0.012),
    (0.80, 0.045),
    (0.80, 0.11),
    (0.788, 0.16),
    (0.76, 0.198),
    (0.72, 0.22),
    (0.688, 0.212),
    (0.674, 0.194),
    (0.665, 0.207),
    (0.657, 0.196),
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
    # small gold rivets on the shoulder between the ornaments (the "notches" of the seal)
    for deg in (68, 112, 180, 248, 292):
        a = math.radians(deg)
        c = (math.sin(a) * 0.758, math.cos(a) * 0.758)
        L.faceted_gem(mb, L.polygon_regular(4, 0.034, math.radians(deg)), z0=0.185, girdle=0.008, height=0.05, mat=GOLD, center=c, table=0.25, star=0.75, base_col=(0.6, 0.52, 0.42))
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


def gem_with_bezel(mb_gem, mb_frame, outline, center, gem_slot, *, z_gem=0.17, top=GEM_TOP, bezel_w=0.03, bezel_top=0.206):
    L.slot(gem_slot)
    # girdle ends level with the bezel crest so the whole faceted crown shows (jewel setting)
    L.faceted_gem(mb_gem, outline, z0=z_gem, girdle=bezel_top - z_gem + 0.004, height=top - z_gem, mat=gem_slot, center=center, table=0.38, star=0.9)
    L.bezel(mb_frame, outline, width=bezel_w, z0=0.03, z1=bezel_top, mat=GOLD, center=center, lip=0.25, foot=2.4)


# --------------------------------------------------------------------------------------------
# Rarity ornaments (top of the seal, +Y)
# --------------------------------------------------------------------------------------------


KITE = [(0.0, 0.17), (0.11, 0.035), (0.075, -0.09), (0.0, -0.125), (-0.075, -0.09), (-0.11, 0.035)]
STUD = None
# Wing feathers per side: (base angle from the top along the rim, direction above the horizontal,
# length, width, tip curl). Inner feathers rise steeply, outer ones spread sideways like a wing.
FEATHERS = {
    "common": [],
    "uncommon": [(14, 48, 0.16, 0.08, 0.2)],
    "rare": [(14, 52, 0.22, 0.095, 0.2), (26, 24, 0.15, 0.075, 0.15)],
    "epic": [(13, 58, 0.31, 0.115, 0.22), (25, 32, 0.25, 0.1, 0.18), (37, 10, 0.17, 0.08, 0.12)],
    "legendary": [(12, 64, 0.44, 0.15, 0.25), (24, 40, 0.38, 0.13, 0.2), (36, 17, 0.3, 0.11, 0.16), (47, -4, 0.2, 0.085, 0.1)],
}
KITE_SCALE = {"common": 0.0, "uncommon": 0.0, "rare": 1.0, "epic": 1.15, "legendary": 1.45}


def build_ornament(kind: str, mb_frame: L.MeshBuilder, mb_gem: L.MeshBuilder):
    """Rarity crest at the top of the rim plus the rarity gem; returns the rarity gem centre."""
    top = (0.0, R - 0.035)
    # wings: feathers spread outward from the rim on both sides of the crest
    for deg, direction, length, width, bend in FEATHERS[kind]:
        for side in (1, -1):
            a = math.radians(deg) * side
            base = (math.sin(a) * 0.7, math.cos(a) * 0.7)
            heading = math.radians(direction) if side > 0 else math.pi - math.radians(direction)
            outline = L.feather_outline(length, width * 1.6, bend=bend * side)
            pts = L.place_outline(outline, base, heading)
            big = length > 0.25
            L.relief(mb_frame, pts, z0=0.1, z1=0.196, ridge=0.022 if big else 0.0, inset=width * 0.2 if big else 0.0, mat=GOLD, bevel=0.016, top_col=(1.0, 0.97, 0.9))
    ks = KITE_SCALE[kind]
    gem_c = (0.0, top[1] + (0.02 if ks else 0.0))
    if ks:
        kite = [(top[0] + x * ks, top[1] + y * ks) for x, y in KITE]
        L.relief(mb_frame, L.ensure_cw(kite), z0=0.08, z1=0.205, ridge=0.02, inset=0.022, mat=GOLD, bevel=0.014)
    gem_r = {"common": 0.058, "uncommon": 0.064, "rare": 0.072, "epic": 0.08, "legendary": 0.09}[kind]
    diamond = ks > 0
    gem_outline = L.polygon_regular(4 if diamond else 8, gem_r, 0.0, sx=0.78 if diamond else 1.0, sy=1.2 if diamond else 1.0)
    L.slot("M_Gem_Rarity")
    z0 = 0.2 if diamond else 0.19
    L.faceted_gem(mb_gem, gem_outline, z0=z0, girdle=0.012, height=0.07, mat="M_Gem_Rarity", center=gem_c, table=0.36, star=0.82)
    L.bezel(mb_frame, gem_outline, width=0.022, z0=0.15, z1=z0 + 0.03, mat=GOLD, center=gem_c, lip=0.3)
    return (gem_c[0], gem_c[1], z0 + 0.07)


# --------------------------------------------------------------------------------------------
# Outline hull, shadow
# --------------------------------------------------------------------------------------------


def build_outline(extra_centers, extra_r=0.2, name="token__frame__outline"):
    mb = L.MeshBuilder(name, colors=False)
    hull = [(0.0, 0.004), (0.785, 0.006), (0.797, 0.08), (0.782, 0.165), (0.72, 0.212), (0.0, 0.17)]
    L.lathe(mb, hull, [None] * (len(hull) - 1), 32, smooth=True)
    for c in extra_centers:
        gh = [(0.0, 0.03), (extra_r, 0.032), (extra_r, 0.2), (0.0, 0.255)]
        L.lathe(mb, gh, [None] * (len(gh) - 1), 10, smooth=True, center=c)
    return mb.to_object(sharp_angle=math.pi)


def build_shadow(name="token__shadow", radius=1.02):
    mb = L.MeshBuilder(name, colors=False)
    L.slot("M_Shadow")
    z = 0.003
    pts = [(-radius, -radius, z), (radius, -radius, z), (radius, radius, z), (-radius, radius, z)]
    mb.poly(pts, "M_Shadow", uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    return mb.to_object()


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
    objs.append(build_outline([(ax, ay), (hx, hy)]))
    objs.append(L.anchor("attackGem", (ax, ay, GEM_TOP + 0.004)))
    objs.append(L.anchor("healthGem", (hx, hy, GEM_TOP + 0.004)))
    objs.append(L.anchor("art", (0.0, 0.0, ART_Z)))
    objs.append(L.anchor("fx", (0.0, 0.0, H)))
    objs.append(L.anchor("rarity", rarity_c))
    return objs


# Taunt: heavy heater shield under the seal; its top corners, flanks and point show around it.
def shield_outline():
    right = [
        (0.0, 1.0),
        (0.30, 0.94),
        (0.62, 1.0),
        (0.86, 1.04),
        (0.88, 0.80),
        (0.86, 0.30),
        (0.80, -0.20),
        (0.62, -0.62),
        (0.34, -0.92),
        (0.0, -1.10),
    ]
    left = [(-x, y) for x, y in reversed(right[1:-1])]
    return right + left


def build_taunt():
    mb = L.MeshBuilder("token__taunt")
    L.slot("M_Stone")
    L.slot(GOLD)
    L.slot("M_Metal")
    outline = shield_outline()
    L.extrude_outline(mb, outline, z0=0.0, z1=0.1, mat_top="M_Stone", mat_side="M_Metal", bevel=0.02, top_col=(0.9, 0.9, 0.95), side_col=(0.5, 0.5, 0.6))
    o0 = L.polygon_offset(outline, -0.004)
    o1 = L.polygon_offset(outline, -0.02)
    i1 = L.polygon_offset(outline, -0.06)
    inner = L.polygon_offset(outline, -0.075)
    loops = [
        [(x, y, 0.1) for x, y in o0],
        [(x, y, 0.15) for x, y in o1],
        [(x, y, 0.15) for x, y in i1],
        [(x, y, 0.1) for x, y in inner],
    ]
    L.loft(mb, loops, [GOLD] * 3, cols=[(0.55, 0.45, 0.35), (1, 1, 1), (0.9, 0.85, 0.75), (0.45, 0.38, 0.3)])
    for (x, y) in [(0.74, 0.93), (-0.74, 0.93), (0.0, -0.96), (0.8, 0.1), (-0.8, 0.1)]:
        L.faceted_gem(mb, L.polygon_regular(6, 0.045), z0=0.12, girdle=0.01, height=0.06, mat=GOLD, center=(x, y), table=0.3, star=0.8, base_col=(0.7, 0.62, 0.5))
    obj = mb.to_object()
    hull = L.MeshBuilder("token__taunt__outline", colors=False)
    sh = L.polygon_offset(outline, -0.006)
    vl = L.loft(hull, [[(x, y, 0.004) for x, y in sh], [(x, y, 0.14) for x, y in sh]], [None], smooth=True)
    L.cap(hull, vl[1], None, flip=True)
    hobj = hull.to_object(sharp_angle=math.pi)
    return [obj, hobj]


def main():
    args = L.parse_args()
    for rarity in RARITIES:
        if not L.wanted(args, f"token-{rarity}"):
            continue
        L.reset_scene()
        objs = build_token(rarity)
        L.triangulate_all(objs)
        L.export_glb(os.path.join(args.out, f"token-{rarity}.glb"), objs, budget=3000)
    if L.wanted(args, "token-taunt"):
        L.reset_scene()
        objs = build_taunt()
        L.triangulate_all(objs)
        L.export_glb(os.path.join(args.out, "token-taunt.glb"), objs, budget=1000)


if __name__ == "__main__":
    main()
