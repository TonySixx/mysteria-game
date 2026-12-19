"""Physical cards: one GLB per rarity and card type (the generic card is the common unit).

    blender -b --factory-startup -P tools/blender/pieces/make_card.py -- --out src/assets/models/pieces/

Outputs (ids in src/scene/assets/sets/pieces.ts):
  card-<rarity>-<type>.glb   pieces.card.<rarity>.<type>   rarity: common…legendary, type: unit|spell|secret
                             pieces.card = alias of card-common-unit.glb (opponent hand, draws, backs)

Contract (ARCHITECTURE §6.1/§6.3, card-back agreement with WP-ASSET-CARDBACKS):
* CARD 1.5 × 2.1 × 0.03, corner radius 0.09, pivot at the geometric centre of the slab.
* glTF/three space: front faces +Z, card top is +Y; the back faces -Z.
* `card__back`: its own node, one primitive, slot `M_CardBack`; UV0 spans 0..1 over the full
  1.5 × 2.1 back rectangle, upright and not mirrored when you look at the back with the card's
  top up (u to the viewer's right, v up). The rounded corners clip the texture.
* Front relief (frame, banner, gems) rises up to ~0.06 in front of the slab face. The mana gem
  overlaps the top-left corner, stat gems the bottom corners, a pendant under the rarity gem the
  bottom edge; higher rarities add a top ornament (legendary dragon crest ~0.3 above the top).
  Ornaments are balanced so the bounding-box centre stays on the slab centre (pivot rule).
* Nodes (prefix `card` in every file): card__body (+ outline: slab and frame only, a clean
  rounded rectangle), card__trim (gem settings, pendant, crest, spikes: everything that sticks
  out; front-facing, open at the back, no hull, so the back reads as a plain rounded rectangle),
  card__panel, card__back, card__art, card__banner, card__gemMana, card__gemAttack, card__gemHealth,
  card__gemRarity; anchors manaGem, attackGem, healthGem (units), rarityGem, name, art, text, fx.

Look (references/C/pack-opening.png): rarity frame (M_Frame, recoloured at runtime: stone-silver
common, blue-steel rare, gold legendary), art window (M_Art, UV 0..1), parchment name ribbon
(M_Parchment), recessed lower panel (M_Frame darkened by COLOR_0), blue mana gem top-left, amber attack gem bottom-left,
ruby health gem bottom-right (units only), rarity gem bottom centre. Spells get an arched art
window, secrets an arched window and a violet eye sigil. Names, numbers and text are rendered by
the game on the anchors: manaGem, attackGem, healthGem, rarityGem, name, art, text, fx.
"""

from __future__ import annotations

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pieces_lib as L  # noqa: E402

# Designed at the nominal CARD size; `L.fit` scales the result to CARD in dimensions.ts.
W, HGT, T, CR = 1.5, 2.1, 0.03, 0.09
HW, HH, HT = W / 2, HGT / 2, T / 2
WIN_INSET = 0.13
ART_TOP = HH - 0.14
ART_BOTTOM = -0.33
PANEL_BOTTOM = -HH + WIN_INSET
BANNER_Z = -0.36  # centre line of the name ribbon (card-plane Y while modelling)
BANNER_H = 0.25
RARITIES = ["common", "uncommon", "rare", "epic", "legendary"]
TYPES = ["unit", "spell", "secret"]

FRAME = "M_Frame"
GOLD = "M_Gold"

# While modelling, the card lies face-up: X right, Y = card up, Z = out of the front face.
# Front face of the slab at z = +HT, back face at z = -HT. `stand_up` turns it to face -Y.


def outline_card(inset=0.0, seg=3):
    return L.rounded_rect(W - 2 * inset, HGT - 2 * inset, max(0.004, CR - inset), seg)


# --------------------------------------------------------------------------------------------
# Slab, back, frame
# --------------------------------------------------------------------------------------------


def build_body(mb: L.MeshBuilder):
    """Card slab sides (chamfered) and the raised frame ring around the window."""
    L.slot(FRAME)
    o = outline_card()
    c = 0.004
    oc = L.polygon_offset(o, -c)
    loops = [
        [(x, y, -HT) for x, y in oc],
        [(x, y, -HT + c) for x, y in o],
        [(x, y, HT - c) for x, y in o],
        [(x, y, HT) for x, y in oc],
    ]
    L.loft(mb, loops, [FRAME] * 3, cols=[(0.35, 0.33, 0.32), (0.5, 0.48, 0.45), (0.62, 0.58, 0.52), (0.75, 0.7, 0.62)])
    # Frame ring: from the slab's front edge up over a bevelled crest, an engraved groove and a
    # bright inner bead, down to the window. Profile = (inset from the card edge, height).
    prof = [
        (c, 0.0),
        (0.018, 0.012),
        (0.034, 0.019),
        (0.07, 0.019),
        (0.084, 0.011),
        (0.097, 0.017),
        (0.11, 0.012),
        (0.124, 0.005),
        (WIN_INSET, -0.002),
    ]
    shade = [0.5, 0.8, 1.0, 0.92, 0.42, 1.0, 0.75, 0.42, 0.28]
    loops = []
    for inset, h in prof:
        loops.append([(x, y, HT + h) for x, y in outline_card(inset)])
    L.loft(mb, loops, [FRAME] * (len(loops) - 1), cols=[(s, s * 0.97, s * 0.93) for s in shade])


def build_back():
    mb = L.MeshBuilder("card__back", colors=False)
    L.slot("M_CardBack")
    o = outline_card(0.004)
    vs = [mb.vert((x, y, -HT)) for x, y in o]

    def uv(co):
        # Seen from the back (card top up) the viewer's right is -X.
        return (0.5 - co[0] / W, co[1] / HGT + 0.5)

    L.cap(mb, vs, "M_CardBack", uv_fn=uv)  # clockwise from +Z = facing -Z
    return mb.to_object(sharp_angle=math.radians(80))


def build_art(kind: str):
    mb = L.MeshBuilder("card__art", colors=False)
    L.slot("M_Art")
    x0, x1 = -HW + WIN_INSET, HW - WIN_INSET
    y0, y1 = ART_BOTTOM - 0.06, ART_TOP + 0.006
    z = HT - 0.002
    pts = [(x1, y1), (x1, y0), (x0, y0), (x0, y1)]  # clockwise
    vs = [mb.vert((x, y, z)) for x, y in pts]

    def uv(co):
        # art square = window from ART_BOTTOM to ART_TOP (the strip below hides under the ribbon)
        return ((co[0] - x0) / (x1 - x0), (co[1] - ART_BOTTOM) / (ART_TOP - ART_BOTTOM))

    L.cap(mb, vs, "M_Art", uv_fn=uv, flip=True)
    return mb.to_object(sharp_angle=math.radians(80))


def build_panel(mb: L.MeshBuilder):
    """Recessed plate under the ribbon. Like the reference it is the frame's own stone in the
    rarity colour, darkened: M_Frame × COLOR_0 (≈0.5), with AO under the ribbon."""
    L.slot(FRAME)
    x0, x1 = -HW + WIN_INSET, HW - WIN_INSET
    y0, y1 = PANEL_BOTTOM - 0.005, ART_BOTTOM - 0.05
    z = HT - 0.001
    nx, ny = 4, 3
    grid = [[mb.vert((x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny, z)) for i in range(nx + 1)] for j in range(ny + 1)]

    def shade(i, j):
        u, v = i / nx, j / ny
        edge = min(u, 1 - u, v, 1 - v)
        k = 0.2 + 0.12 * min(1.0, edge * 4)
        k *= 1.0 - 0.35 * max(0.0, v - 0.6) / 0.4  # ribbon shadow at the top
        return (k, k, k * 1.04)

    for j in range(ny):
        for i in range(nx):
            vs = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
            cs = [shade(i, j), shade(i + 1, j), shade(i + 1, j + 1), shade(i, j + 1)]
            mb.face(vs, FRAME, cols=cs, smooth=True)


def arch_fillets(mb: L.MeshBuilder):
    """Spell/secret: gold-framed arch over the art window (two curved corner fillets)."""
    x0, x1 = -HW + WIN_INSET, HW - WIN_INSET
    r = 0.42
    for side in (1, -1):
        cx = x1 - r if side > 0 else x0 + r
        cy = ART_TOP - r
        corner = (x1 if side > 0 else x0, ART_TOP)
        pts = [corner]
        for i in range(7):
            a = math.radians(90 - 90 * i / 6) if side > 0 else math.radians(90 + 90 * i / 6)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
        pts = L.ensure_cw(pts)
        L.extrude_outline(mb, pts, z0=HT - 0.004, z1=HT + 0.009, mat_top=FRAME, mat_side=FRAME, bevel=0.005, top_col=(0.85, 0.82, 0.76), side_col=(0.45, 0.4, 0.35))


# --------------------------------------------------------------------------------------------
# Ribbon
# --------------------------------------------------------------------------------------------


def build_banner():
    """Parchment ribbon: bowed band with rolled lips, folded tails past the frame on both sides."""
    mb = L.MeshBuilder("card__banner")
    L.slot("M_Parchment")
    cols = 12
    x_half = HW + 0.02
    rows = [  # (offset from the centre line, height above the slab, shade)
        (-BANNER_H / 2, 0.022, 0.42),
        (-BANNER_H / 2 + 0.03, 0.034, 0.78),
        (0.0, 0.038, 1.0),
        (BANNER_H / 2 - 0.03, 0.034, 0.92),
        (BANNER_H / 2, 0.022, 0.55),
    ]

    def point(x, dy, h):
        t = x / x_half
        sag = -0.024 * (1 - t * t)  # gentle smile: the middle sits lower
        return (x, BANNER_Z + dy + sag, HT + h + 0.008 * (1 - t * t))

    grid = []
    for dy, h, _ in rows:
        grid.append([mb.vert(point(-x_half + 2 * x_half * i / cols, dy, h)) for i in range(cols + 1)])
    for r in range(len(rows) - 1):
        for i in range(cols):
            t = abs((i + 0.5) / cols - 0.5) * 2
            k = 1.0 - 0.18 * t
            c0 = (rows[r][2] * k,) * 3
            c1 = (rows[r + 1][2] * k,) * 3
            mb.face([grid[r][i], grid[r][i + 1], grid[r + 1][i + 1], grid[r + 1][i]], "M_Parchment", cols=[c0, c0, c1, c1], smooth=True)
    # folded tails: a notched swallowtail angled back behind each end, in front of the frame
    for side in (1, -1):
        e = cols if side > 0 else 0
        top_v = grid[-1][e]
        bot_v = grid[0][e]
        xe = side * x_half
        zt = HT + 0.02
        tail = [
            (xe + side * 0.005, BANNER_Z + BANNER_H / 2 - 0.035, zt + 0.006),
            (xe + side * 0.13, BANNER_Z + BANNER_H / 2 - 0.075, zt),
            (xe + side * 0.085, BANNER_Z - 0.03, zt),
            (xe + side * 0.13, BANNER_Z - BANNER_H / 2 - 0.035, zt),
            (xe + side * 0.005, BANNER_Z - BANNER_H / 2 + 0.005, zt + 0.006),
        ]
        vs = [mb.vert(p) for p in tail]
        face = vs if side > 0 else list(reversed(vs))
        mb.face(face, "M_Parchment", cols=[(0.62, 0.6, 0.56)] * 5, smooth=False)
        # fold strip joining the ribbon end to its tail (in shadow)
        fold = [bot_v, top_v, vs[0], vs[-1]] if side > 0 else [top_v, bot_v, vs[-1], vs[0]]
        mb.face(fold, "M_Parchment", cols=[(0.4, 0.38, 0.35)] * 4, smooth=False)
    # underside lip so the ribbon is not paper-thin edge-on
    under = [mb.vert(point(-x_half + 2 * x_half * i / cols, -BANNER_H / 2, 0.004)) for i in range(cols + 1)]
    over = [mb.vert(point(-x_half + 2 * x_half * i / cols, BANNER_H / 2, 0.004)) for i in range(cols + 1)]
    for i in range(cols):
        mb.face([under[i], under[i + 1], grid[0][i + 1], grid[0][i]], "M_Parchment", cols=[(0.3, 0.28, 0.26)] * 4, smooth=False)
        mb.face([grid[-1][i], grid[-1][i + 1], over[i + 1], over[i]], "M_Parchment", cols=[(0.5, 0.47, 0.42)] * 4, smooth=False)
    face_front(mb)
    return mb.to_object(sharp_angle=math.radians(40))


def flip_back_faces(obj, axis: int) -> None:
    """Standing card (after stand_up the front faces Blender -Y): flip triangles whose normal
    points to the back (+Y), so nothing outside the body shows from the back hemisphere."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    back = [f for f in bm.faces if f.normal[axis] > 0.05]
    if back:
        bmesh.ops.reverse_faces(bm, faces=back)
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()


def face_front(mb: L.MeshBuilder) -> None:
    """Flip any face that points to the back of the card (normal toward -Z while modelling)."""
    import bmesh

    mb.bm.normal_update()
    back = [f for f in mb.bm.faces if f.normal.z < -0.05]
    if back:
        bmesh.ops.reverse_faces(mb.bm, faces=back)


# --------------------------------------------------------------------------------------------
# Gems
# --------------------------------------------------------------------------------------------


def octagon(r):
    return L.polygon_regular(8, r, math.radians(22.5))


def gem(mb_gem, mb_frame, outline, center, slot, *, z0, top, bezel_w=0.03, bezel_mat=FRAME):
    L.slot(slot)
    bezel_top = z0 + (top - z0) * 0.45
    L.faceted_gem(mb_gem, outline, z0=z0, girdle=bezel_top - z0 + 0.003, height=top - z0, mat=slot, center=center, table=0.4, star=0.9)
    # open at the back (close_bottom=False): from behind the card nothing of the setting shows
    L.bezel(mb_frame, outline, width=bezel_w, z0=HT - 0.012, z1=bezel_top, mat=bezel_mat, center=center, lip=0.25, foot=1.6, close_bottom=False)
    return (center[0], center[1], top)


# --------------------------------------------------------------------------------------------
# Rarity ornaments
# --------------------------------------------------------------------------------------------

KITE = [(0.0, 0.17), (0.11, 0.035), (0.075, -0.09), (0.0, -0.125), (-0.075, -0.09), (-0.11, 0.035)]

# Legendary crest: a dragon head in profile facing left with swept horns and neck spikes, as on
# the legendary frame in pack-opening.png. Origin = card top centre; clockwise from the snout.
DRAGON = [
    (-0.32, 0.12),
    (-0.25, 0.155),
    (-0.2, 0.168),
    (-0.12, 0.2),
    (-0.06, 0.235),
    (-0.02, 0.25),
    (0.2, 0.312),
    (0.06, 0.222),
    (0.3, 0.24),
    (0.12, 0.168),
    (0.3, 0.13),
    (0.15, 0.1),
    (0.27, 0.03),
    (0.14, 0.0),
    (0.1, -0.09),
    (-0.06, -0.09),
    (-0.08, 0.0),
    (-0.12, 0.04),
    (-0.28, 0.035),
    (-0.17, 0.085),
    (-0.3, 0.095),
]
DRAGON_EYE = (-0.1, 0.168)


def mirrored(half):
    right = list(half)
    left = [(-x, y) for x, y in reversed(half[1:-1])]
    return L.ensure_cw(right + left)


def side_spikes(mb, count, length, ys, mat):
    for side in (1, -1):
        for i, y in enumerate(ys[:count]):
            base_x = side * (HW - 0.03)
            pts = [(base_x, y + 0.05), (base_x + side * length, y + 0.012), (base_x, y - 0.04)]
            pts = L.ensure_cw(pts)
            L.extrude_outline(mb, pts, z0=HT - 0.01, z1=HT + 0.012, mat_top=mat, mat_side=mat, bevel=0.004, top_col=(1, 0.96, 0.88), side_col=(0.5, 0.42, 0.33))


def build_ornaments(rarity: str, mb_frame: L.MeshBuilder, mb_gem: L.MeshBuilder):
    """Top ornament per rarity; returns where the top accent gem sits (or None)."""
    L.slot(GOLD)
    top_y = HH
    if rarity in ("common", "uncommon"):
        kite = [(x * 0.7, top_y + y * 0.7 - 0.02) for x, y in KITE]
        L.relief(mb_frame, L.ensure_cw(kite), z0=HT - 0.008, z1=HT + 0.014, ridge=0.008, inset=0.018, mat=FRAME, bevel=0.006)
        if rarity == "uncommon":
            for side in (1, -1):
                leaf = L.feather_outline(0.16, 0.09, bend=0.2 * side)
                pts = L.place_outline(leaf, (side * 0.07, top_y - 0.02), math.radians(12) if side > 0 else math.pi - math.radians(12))
                L.relief(mb_frame, pts, z0=HT - 0.008, z1=HT + 0.012, ridge=0.0, inset=0.0, mat=FRAME, bevel=0.005)
        return None
    if rarity == "rare":
        kite = [(x * 0.95, top_y + y * 0.95 - 0.01) for x, y in KITE]
        L.relief(mb_frame, L.ensure_cw(kite), z0=HT - 0.008, z1=HT + 0.016, ridge=0.01, inset=0.022, mat=GOLD, bevel=0.007)
        # gold corner caps (top-right / bottom-left in the reference; all four for symmetry)
        for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
            cx, cy = sx * (HW - 0.035), sy * (HH - 0.035)
            cap = [(cx, cy), (cx - sx * 0.16, cy), (cx - sx * 0.06, cy - sy * 0.03), (cx - sx * 0.03, cy - sy * 0.06), (cx, cy - sy * 0.16)]
            L.relief(mb_frame, L.ensure_cw(cap), z0=HT + 0.004, z1=HT + 0.016, ridge=0.0, inset=0.0, mat=GOLD, bevel=0.004)
        side_spikes(mb_frame, 1, 0.05, [0.35], GOLD)
        return (0.0, top_y + 0.01, HT + 0.03)
    if rarity == "epic":
        kite = [(x * 1.15, top_y + y * 1.15) for x, y in KITE]
        L.relief(mb_frame, L.ensure_cw(kite), z0=HT - 0.008, z1=HT + 0.018, ridge=0.01, inset=0.025, mat=GOLD, bevel=0.008)
        for side in (1, -1):
            for ang, ln, wd in ((24, 0.24, 0.1), (6, 0.18, 0.08)):
                leaf = L.feather_outline(ln, wd, bend=0.25 * side)
                heading = math.radians(ang) if side > 0 else math.pi - math.radians(ang)
                pts = L.place_outline(leaf, (side * 0.09, top_y + 0.01), heading)
                L.relief(mb_frame, pts, z0=HT - 0.006, z1=HT + 0.014, ridge=0.0, inset=0.0, mat=GOLD, bevel=0.005)
        side_spikes(mb_frame, 2, 0.07, [0.45, 0.1], GOLD)
        return (0.0, top_y + 0.02, HT + 0.032)
    # legendary: dragon crest on top, spikes along the sides, pointed flare at the bottom
    crest = L.ensure_cw([(x, top_y - 0.02 + y) for x, y in DRAGON])
    L.relief(mb_frame, crest, z0=HT - 0.01, z1=HT + 0.022, ridge=0.012, inset=0.026, mat=GOLD, bevel=0.01)
    # the dragon's eye: a small rarity gem
    eye = L.polygon_regular(6, 0.034, 0.0, sx=1.4, sy=0.75)
    L.faceted_gem(mb_gem, eye, z0=HT + 0.03, girdle=0.004, height=0.016, mat="M_Gem_Rarity", center=(DRAGON_EYE[0], top_y - 0.02 + DRAGON_EYE[1]), table=0.4, star=0.85)
    side_spikes(mb_frame, 4, 0.085, [0.72, 0.42, 0.12, -0.6], GOLD)
    flare = [(0.0, -HH - 0.22), (0.12, -HH - 0.06), (0.24, -HH + 0.02), (0.1, -HH + 0.08), (0.0, -HH + 0.2), (-0.1, -HH + 0.08), (-0.24, -HH + 0.02), (-0.12, -HH - 0.06)]
    L.relief(mb_frame, L.ensure_cw(flare), z0=HT - 0.012, z1=HT + 0.012, ridge=0.008, inset=0.02, mat=GOLD, bevel=0.006)
    return None


def eye_sigil(mb: L.MeshBuilder):
    """Secret: violet diamond with an eye glyph on the lower panel."""
    L.slot("M_Crystal_Violet")
    L.slot("M_Emissive_White")
    c = (0.0, -0.64)
    diamond = L.polygon_regular(4, 0.15, 0.0, sx=1.0, sy=1.0)
    L.bezel(mb, diamond, width=0.022, z0=HT - 0.004, z1=HT + 0.012, mat=FRAME, center=c, lip=0.3, foot=1.3)
    L.faceted_gem(mb, diamond, z0=HT - 0.002, girdle=0.014, height=0.028, mat="M_Crystal_Violet", center=c, table=0.7, star=0.92)
    # eye: almond outline (two arcs) + pupil, slightly proud of the crystal table
    z = HT + 0.0275
    almond = []
    for i in range(9):
        t = i / 8
        x = -0.085 + 0.17 * t
        almond.append((c[0] + x, c[1] + 0.045 * math.sin(math.pi * t)))
    for i in range(1, 8):
        t = 1 - i / 8
        x = -0.085 + 0.17 * t
        almond.append((c[0] + x, c[1] - 0.045 * math.sin(math.pi * t)))
    almond = L.ensure_cw(almond)
    inner = L.polygon_offset(almond, -0.014)
    vo = [mb.vert((x, y, z)) for x, y in almond]
    vi = [mb.vert((x, y, z)) for x, y in inner]
    n = len(vo)
    for i in range(n):
        j = (i + 1) % n
        mb.face([vo[i], vi[i], vi[j], vo[j]], "M_Emissive_White", smooth=False)
    pupil = [mb.vert((c[0] + x, c[1] + y, z + 0.001)) for x, y in L.polygon_regular(8, 0.026)]
    L.cap(mb, pupil, "M_Emissive_White", flip=True)


# --------------------------------------------------------------------------------------------
# Assemble
# --------------------------------------------------------------------------------------------


def build_card(rarity: str, ctype: str):
    body = L.MeshBuilder("card__body")
    build_body(body)
    panel = L.MeshBuilder("card__panel")
    build_panel(panel)
    if ctype in ("spell", "secret"):
        arch_fillets(body)
    if ctype == "secret":
        eye_sigil(panel)
    gems = {k: L.MeshBuilder(f"card__gem{k}") for k in ("Mana", "Attack", "Health", "Rarity")}
    # Everything that may stick out of the 1.5 × 2.1 body (gem settings, pendant, crest, spikes)
    # goes into card__trim: front-facing, open at the back and without an outline hull, so the
    # card seen from behind is a clean rounded rectangle (card-back contract).
    trim = L.MeshBuilder("card__trim")
    L.slot(FRAME)
    anchors = {}
    anchors["manaGem"] = gem(gems["Mana"], trim, L.polygon_regular(6, 0.2, 0.0), (-HW + 0.11, HH - 0.12), "M_Gem_Mana", z0=HT, top=HT + 0.06)
    if ctype == "unit":
        anchors["attackGem"] = gem(gems["Attack"], trim, octagon(0.19), (-HW + 0.15, -HH + 0.13), "M_Gem_Attack", z0=HT, top=HT + 0.058)
        anchors["healthGem"] = gem(gems["Health"], trim, octagon(0.19), (HW - 0.15, -HH + 0.13), "M_Gem_Health", z0=HT, top=HT + 0.058)
    rg_y = -HH + 0.1
    if rarity != "legendary":
        # pendant plate under the rarity gem, over the bottom edge (legendary has its flare)
        drop = 0.14 if rarity == "epic" else 0.1
        pend = [(0.0, -HH - drop), (0.15, -HH + 0.03), (0.0, -HH + 0.2), (-0.15, -HH + 0.03)]
        L.relief(trim, L.ensure_cw(pend), z0=HT - 0.012, z1=HT + 0.01, ridge=0.0, inset=0.0, mat=FRAME, bevel=0.008)
    anchors["rarityGem"] = gem(gems["Rarity"], trim, L.polygon_regular(4, 0.09, 0.0, sx=0.85, sy=1.15), (0.0, rg_y), "M_Gem_Rarity", z0=HT, top=HT + 0.04, bezel_w=0.022)
    accent = build_ornaments(rarity, trim, gems["Rarity"])
    if accent is not None:
        L.faceted_gem(gems["Rarity"], L.polygon_regular(4, 0.055, 0.0, sx=0.8, sy=1.2), z0=accent[2] - 0.03, girdle=0.012, height=0.04, mat="M_Gem_Rarity", center=accent[:2], table=0.4, star=0.85)
    face_front(trim)
    objs = [body.to_object(), trim.to_object(), panel.to_object(), build_back(), build_art("unit" if ctype == "unit" else "arch"), build_banner()]
    for k, mb in gems.items():
        if mb.bm.faces:
            objs.append(mb.to_object(sharp_angle=math.radians(10)))
        else:
            mb.bm.free()
    # anchors (lying coordinates; stand_up turns them with the meshes)
    a_objs = [L.anchor(k, v) for k, v in anchors.items()]
    a_objs.append(L.anchor("name", (0.0, BANNER_Z - 0.012, HT + 0.036)))
    a_objs.append(L.anchor("art", (0.0, (ART_TOP + ART_BOTTOM) / 2, HT)))
    a_objs.append(L.anchor("text", (0.0, (PANEL_BOTTOM + ART_BOTTOM) / 2 - 0.06, HT + 0.002)))
    a_objs.append(L.anchor("fx", (0.0, 0.0, HT)))
    all_objs = objs + a_objs
    L.stand_up(all_objs)
    c = L.dims()["CARD"]
    return L.fit(all_objs, (c["width"] / W, c["thickness"] / T, c["height"] / HGT))


def main():
    args = L.parse_args(__file__)
    jobs = [(r, t, f"card-{r}-{t}") for r in RARITIES for t in TYPES]
    for rarity, ctype, name in jobs:
        if not L.wanted(args, name):
            continue
        L.reset_scene()
        objs = build_card(rarity, ctype)
        L.triangulate_all(objs)
        # after triangulation: concave crest caps can leave a sliver facing the back
        for o in objs:
            if o.type == "MESH" and o.name.split(".")[0] in ("card__trim", "card__banner"):
                flip_back_faces(o, axis=1)
        anchors = ["manaGem", "rarityGem", "name", "art", "text", "fx"] + (["attackGem", "healthGem"] if ctype == "unit" else [])
        L.export_asset(args, name, "card", objs, node_prefix="card", outline=("body",), anchors=anchors)


if __name__ == "__main__":
    main()
