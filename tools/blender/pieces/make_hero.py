"""Hero medallion and hero power buttons (references/C/battlefield.png).

    blender -b --factory-startup -P tools/blender/pieces/make_hero.py

Outputs (ids in src/scene/assets/sets/pieces.ts):
  hero.glb                   pieces.hero                 category hero (≤ 8k), base pivot
  hero-power-self.glb        pieces.heroPower.self       amber crystal (local player)
  hero-power-opponent.glb    pieces.heroPower.opponent   violet crystal (opponent)

Hero medallion: HERO.diameter is the portrait window + gilded ring; three slim ridged antique-gold
spikes per side lie low on the stone beyond it (total span 1.9 × the diameter). A large faceted ruby
shield gem sits on the bottom of the ring (health number on its anchor).
Nodes (prefix `hero`): hero__frame (open M_Frame ring, recoloured/owner rim at runtime, M_Gold lip),
hero__wings (M_Gold spikes and gem bezel), hero__art (M_Art, UV0 = portrait square,
window = inscribed circle), hero__gemHealth (M_Gem_Health); outlines for frame and wings.
Anchors: healthGem (crown of the gem), art, fx (top centre), armor (upper right of the ring),
power / powerOpponent (where the hero power button sits: x = HERO.powerOffsetX for the own hero,
HERO.powerOffsetOpponentX for the opponent's).

Hero power: round gilded bezel (M_Gold) with an indigo enamel well (M_Enamel) holding a long
faceted crystal (M_Crystal_Amber / M_Crystal_Violet). Nodes (prefix `hero-power`):
hero-power__bezel (+ outline), hero-power__well, hero-power__crystal; anchors fx (crystal
crown), cost (upper left of the bezel). Sizes from HERO in src/scene/layout/dimensions.ts.
"""

from __future__ import annotations

import math
import os
import sys

import bmesh

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import make_token as T  # noqa: E402
import pieces_lib as L  # noqa: E402

FRAME = "M_Frame"
GOLD = "M_Gold"

# Medallion, designed at the nominal size (L.fit scales it to HERO).
R = 0.875
H = 0.3
ART_R = 0.705  # gilded ring 0.17 wide (1.5 × the first thin ring; reference)
ART_Z = 0.245
SEGMENTS = 72
# Two-step ring like the token's: outer bevel, flat top band, dark inner step, drop to the art.
PROFILE = [
    (ART_R, ART_Z),  # exposed inner wall once the portrait breaks away
    (ART_R, 0.03),
    (0.85, 0.0),
    (0.872, 0.02),
    (0.876, 0.075),
    (0.876, 0.17),
    (0.866, 0.235),  # outer bevel
    (0.848, 0.282),
    (0.834, 0.3),  # flat top band
    (0.77, 0.3),
    (0.758, 0.29),
    (0.753, 0.264),  # inner step down
    (0.731, 0.261),  # tread
    (0.726, 0.25),  # second drop
    (ART_R, ART_Z),
]
PROFILE_MATS = [FRAME] * 10 + [GOLD] * 4
PROFILE_SHADE = [0.28, 0.3, 0.32, 0.42, 0.52, 0.62, 0.82, 0.95, 1.0, 1.0, 0.85, 0.32, 0.26, 0.3, 0.22]
GEM_C = (0.0, -0.8)
GEM_S = 0.23
GEM_TOP = 0.42

# Blades per side (battlefield.png): slim, sharp antique-gold spikes lying low on the stone, a
# bevelled ridge along each (a lit far face, a dark near face), thin at the root. Total span capped
# at SPAN × the medallion diameter (the longest tip); the upper / lower spikes angle out so they
# show round the hero power button; nothing reaches above or below the ring.
SPAN = 1.9
HALF = SPAN * R  # tip x of the longest blade
# (root angle on the rim from the top, root radius, heading above the horizontal, tip x or length
#  (negative = length), width, z lift)
BLADES = [
    (42, 0.80, 35, -0.42, 0.10, 0.0),  # short spike on the ring's shoulder
    (76, 0.74, 20, HALF * 0.94, 0.17, 0.004),  # upper long spike
    (110, 0.74, -14, HALF, 0.19, 0.008),  # lower long spike (the longest)
]
# half-width along the blade (fraction of the length → fraction of width / 2) and ridge height
BLADE_W = [(0.0, 0.4), (0.22, 1.0), (0.55, 0.62), (1.0, 0.0)]
BLADE_Z0, BLADE_EDGE, BLADE_RIDGE = 0.012, 0.032, (0.075, 0.082, 0.068, 0.034)  # below the power well (0.095)
# The stage key light comes from the upper front, so a symmetric ridge lights the near face; the
# ridge sits toward the near edge instead: a broad, gently sloped far face (light antique gold) and
# a narrow steep near face (dark underside), as in the reference.
RIDGE_SHIFT = 0.4
LIT, DARK, SIDE = (0.7, 0.55, 0.32), (0.12, 0.08, 0.04), (0.1, 0.07, 0.035)  # linear vertex colours


def spike(mb, root, heading, length, width, lift, flip):
    """Ridged blade along `heading` from `root`: two top faces meeting at a raised ridge, short
    bevelled side walls, flat underside. `flip`: mirrored side (keeps the lit face on +Y)."""
    ca, sa = math.cos(heading), math.sin(heading)

    def at(u, v, z):  # blade space (u along, v across) → medallion space
        return (root[0] + u * ca - v * sa, root[1] + u * sa + v * ca, z + lift)

    st = [(t * length, f * width / 2, BLADE_RIDGE[i]) for i, (t, f) in enumerate(BLADE_W)]
    sgn = 1.0 if not flip else -1.0  # +v side faces +Y for the right side, -v for the mirrored one
    rows = []
    for u, hw, zr in st:
        if hw <= 0:  # the tip: one point
            rows.append({"m": mb.vert(at(u, 0.0, zr))})
            continue
        rows.append({
            "l": mb.vert(at(u, hw, BLADE_EDGE)), "m": mb.vert(at(u, -RIDGE_SHIFT * hw * sgn, zr)), "r": mb.vert(at(u, -hw, BLADE_EDGE)),
            "lb": mb.vert(at(u, hw, BLADE_Z0)), "rb": mb.vert(at(u, -hw, BLADE_Z0)),
        })
    lit_v, dark_v = ("l", "r") if sgn > 0 else ("r", "l")
    n = len(rows)
    for i in range(n - 1):
        a, b = rows[i], rows[i + 1]
        tip = i == n - 2
        for side, col in ((lit_v, LIT), (dark_v, DARK)):
            if tip:
                mb.face([a[side], a["m"], b["m"]], GOLD, cols=[col] * 3, smooth=False)
            else:
                mb.face([a[side], a["m"], b["m"], b[side]], GOLD, cols=[col] * 4, smooth=False)
        for top, bot in (("l", "lb"), ("r", "rb")):
            if tip:
                mb.face([a[bot], a[top], b["m"]], GOLD, cols=[SIDE] * 3, smooth=False)
            else:
                mb.face([a[bot], a[top], b[top], b[bot]], GOLD, cols=[SIDE] * 4, smooth=False)
        if tip:
            mb.face([a["lb"], a["rb"], b["m"]], GOLD, cols=[SIDE] * 3, smooth=False)
        else:
            mb.face([a["lb"], a["rb"], b["rb"], b["lb"]], GOLD, cols=[SIDE] * 4, smooth=False)
    r0 = rows[0]
    mb.face([r0["lb"], r0["l"], r0["m"], r0["r"], r0["rb"]], GOLD, cols=[SIDE] * 5, smooth=False)


def shade_fn(profile_shade, radius):
    light = (-0.45, 0.55)

    def color(i, k, x, y, z):
        s = profile_shade[i] * (0.86 + 0.14 * ((x * light[0] + y * light[1]) / radius))
        return (s, s * 0.97, s * 0.93)

    return color


def build_frame():
    mb = L.MeshBuilder("hero__frame")
    L.slot(FRAME)
    L.slot(GOLD)
    L.lathe(mb, PROFILE, PROFILE_MATS, SEGMENTS, color_fn=shade_fn(PROFILE_SHADE, R))
    return mb


def build_art():
    mb = L.MeshBuilder("hero__art", colors=False)
    L.slot("M_Art")
    n = SEGMENTS
    vs = [mb.vert((math.sin(L.TAU * k / n) * ART_R, math.cos(L.TAU * k / n) * ART_R, ART_Z)) for k in range(n)]

    def uv(co):
        return (co[0] / (2 * ART_R) + 0.5, co[1] / (2 * ART_R) + 0.5)

    L.cap(mb, vs, "M_Art", flip=True, uv_fn=uv, center=(0.0, 0.0, ART_Z))
    return mb.to_object(sharp_angle=math.radians(80))


def build_wings():
    mb = L.MeshBuilder("hero__wings")
    L.slot(GOLD)
    for deg, rr, heading, reach, width, lift in BLADES:
        for side in (1, -1):
            a = math.radians(deg)
            root = (math.sin(a) * rr * side, math.cos(a) * rr)
            h = math.radians(heading)
            length = -reach if reach < 0 else (reach - math.sin(a) * rr) / math.cos(h)
            ang = h if side > 0 else math.pi - h
            spike(mb, root, ang, length, width, lift, flip=side < 0)
    bmesh.ops.recalc_face_normals(mb.bm, faces=mb.bm.faces)
    return mb


def build_hero():
    frame = build_frame()
    gem = L.MeshBuilder("hero__gemHealth")
    outline = T.health_outline(GEM_S)
    L.slot("M_Gem_Health")
    # octagonal ruby seated in a raised gold setting (girdle below the setting's crest)
    L.faceted_gem(gem, outline, z0=0.24, girdle=0.075, height=GEM_TOP - 0.24, mat="M_Gem_Health", center=GEM_C, table=0.42, star=0.9)
    wings = build_wings()
    L.bezel(wings, outline, width=0.05, z0=0.03, z1=0.332, mat=GOLD, center=GEM_C, lip=0.2, foot=1.8)
    objs = [frame.to_object(), build_art(), wings.to_object(sharp_angle=math.radians(5)), gem.to_object(sharp_angle=math.radians(10))]
    hero = L.dims()["HERO"]
    s = hero["diameter"] / (2 * R)
    objs.append(L.anchor("healthGem", (GEM_C[0], GEM_C[1], GEM_TOP + 0.004)))
    objs.append(L.anchor("art", (0.0, 0.0, ART_Z)))
    objs.append(L.anchor("fx", (0.0, 0.0, H)))
    objs.append(L.anchor("armor", (math.sin(math.radians(45)) * 0.8, math.cos(math.radians(45)) * 0.8, H)))
    L.fit(objs, (s, s, hero["height"] / H))
    # in final units: the button offset is a layout distance, not a medallion size
    objs.append(L.anchor("power", (hero["powerOffsetX"], 0.0, 0.0)))
    objs.append(L.anchor("powerOpponent", (hero.get("powerOffsetOpponentX", hero["powerOffsetX"]), 0.0, 0.0)))
    return objs


# --------------------------------------------------------------------------------------------
# Hero power
# --------------------------------------------------------------------------------------------

PR = 0.4
# Heavy round button (reference): a thick gold ring (0.117 of 0.4) with a flat top band round a
# dark recessed well; the well floor stays at 0.095+ (the hero's spikes pass under the button).
P_PROFILE = [
    (0.0, 0.02),
    (0.33, 0.02),
    (0.39, 0.0),
    (0.402, 0.03),
    (0.404, 0.11),
    (0.398, 0.155),
    (0.384, 0.182),
    (0.362, 0.194),
    (0.318, 0.194),
    (0.302, 0.184),
    (0.292, 0.162),
    (0.286, 0.15),
]
P_SHADE = [0.3, 0.32, 0.4, 0.55, 0.7, 0.9, 1.0, 1.0, 0.95, 0.6, 0.35, 0.3]
P_WELL = [(0.286, 0.15), (0.22, 0.104), (0.0, 0.098)]


def crystal_outline():
    """Long hexagonal crystal pointing up the table (Blender +Y), as on the reference button."""
    return L.ensure_cw([(0.0, 0.262), (0.136, 0.1), (0.136, -0.1), (0.0, -0.25), (-0.136, -0.1), (-0.136, 0.1)])


def build_power(crystal: str):
    bezel = L.MeshBuilder("hero-power__bezel")
    L.slot(GOLD)
    L.lathe(bezel, P_PROFILE, [GOLD] * (len(P_PROFILE) - 1), 48, color_fn=shade_fn(P_SHADE, PR))
    well = L.MeshBuilder("hero-power__well")
    L.slot("M_Enamel")

    def wcol(i, k, x, y, z):
        s = (0.3, 0.42, 0.55)[i]  # dark recess
        return (s, s, s)

    L.lathe(well, P_WELL, ["M_Enamel"] * 2, 48, color_fn=wcol)
    gem = L.MeshBuilder("hero-power__crystal")
    L.slot(crystal, intensity=1.6)
    # larger crystal standing in the well, its crown well above the ring
    L.faceted_gem(gem, crystal_outline(), z0=0.1, girdle=0.03, height=0.2, mat=crystal, center=(0.0, 0.0), table=0.22, star=0.88)
    objs = [bezel.to_object(), well.to_object(sharp_angle=math.radians(80)), gem.to_object(sharp_angle=math.radians(10))]
    objs.append(L.anchor("fx", (0.0, 0.0, 0.3)))
    # upper right of the socket: away from the hero ring and its wings, for both sides
    objs.append(L.anchor("cost", (0.27, 0.27, 0.2)))
    s = L.dims()["HERO"]["powerDiameter"] / (2 * PR)
    return L.fit(objs, (s, s, s))


def main():
    args = L.parse_args(__file__)
    if L.wanted(args, "hero"):
        L.reset_scene()
        objs = build_hero()
        L.triangulate_all(objs)
        L.export_asset(args, "hero", "hero", objs, node_prefix="hero", outline=("frame", "wings"), anchors=("healthGem", "art", "fx", "power"))
    for side, crystal in (("self", "M_Crystal_Amber"), ("opponent", "M_Crystal_Violet")):
        name = f"hero-power-{side}"
        if not L.wanted(args, name):
            continue
        L.reset_scene()
        objs = build_power(crystal)
        L.triangulate_all(objs)
        L.export_asset(args, name, "hero-power", objs, node_prefix="hero-power", outline=("bezel",), anchors=("fx",))


if __name__ == "__main__":
    main()
