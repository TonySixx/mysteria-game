"""Physical cards: one GLB per rarity and card type (the generic card is the common unit).

    python tools/blender/pieces/card_faces.py          # once, when the UI kit's frames change
    blender -b --factory-startup -P tools/blender/pieces/make_card.py -- --out src/assets/models/pieces/

Outputs (ids in src/scene/assets/sets/pieces.ts):
  card-<rarity>-<type>.glb   pieces.card.<rarity>.<type>   rarity: common…legendary, type: unit|spell|secret
                             pieces.card = alias of card-common-unit.glb (opponent hand, draws, backs)
  card-hand-<type>.glb       pieces.card.hand.<type>   the hand (battlefield.png): plain gold frame for every
                             rarity (no crest); rarity shows on the gems (M_Gem_Rarity, runtime colour)
  card-inspect-<rarity>-<type>.glb  pieces.card.inspect.<rarity>.<type>   the INSPECT face: CardTile layout
                             with the rules plate and the `text` anchor (collection, deck builder, zoom);
                             uncommon uses the common file.
Default (`pieces.card.<rarity>.<type>`, hand) = the SHOWCASE face (pack-opening.png): no plate, the art
window runs down to the name ribbon, the ribbon sits right above the gem row, the frame's dark metal
between the gems; no `text` anchor. The showcase body is shorter than CARD (1.5 × 1.974 at the nominal
size, w/h 0.76 like the reference; card_faces.SHOWCASE_CUT), the hand frame's side rails are 25 %
thinner (card_faces.HAND_RAIL). Inspect cards keep the full CARD rectangle.

One card in 2D and 3D: the front is PAINTED with the UI kit's gilded card frame (the art of the 2D
CardTile, `card_faces.py` → tex/card-face-<metal>.webp: silver common/uncommon, sapphire rare,
amethyst epic, gold + dragon crest legendary; the name ribbon is gold on every rarity; spells and
secrets use the `-spell` faces, whose bottom corners are plain frame instead of stat sockets) over the
navy card body (and, on inspect, the rules plate). Real geometry only where it counts: the slab (thickness, bevelled
dark rim, clean silhouette from behind), the art window (M_Art under the painted frame, so the
bars and the ribbon overlap the art as in the reference) and faceted gems seated in the painted
sockets. Layout = CardTile.module.css, so names, numbers and text line up with the 2D tile.

Contract (ARCHITECTURE §6.1/§6.3, card-back agreement with WP-ASSET-CARDBACKS):
* CARD 1.5 × 2.1 × 0.03 (showcase: 1.5 × 1.974), corner radius 0.09, pivot at the geometric centre
  of the slab.
* glTF/three space: front faces +Z, card top is +Y; the back faces -Z.
* `card__back`: its own node, one primitive, slot `M_CardBack`; UV0 spans 0..1 over the full
  back rectangle (showcase: V spans the centred 94 %, the design is cropped, not squashed),
  upright and not mirrored when you look at the back with the card's
  top up (glTF convention: v grows down, the card top is v = 0).
* Nodes (prefix `card`): card__body (slab, dark rim, + outline hull: a clean rounded rectangle),
  card__trim (the painted face plate, slot M_Unlit with the frame texture: front-facing, open at
  the back, no hull; its silhouette follows the painted frame, so the legendary crest, the
  ribbon ends and the socket rims overflow the body as on the 2D tile), card__art (M_Art, UV 0..1
  over the window), card__back, card__gemMana, card__gemAttack / card__gemHealth (units only),
  card__settings (M_Gold: raised settings round the mana / attack / health gems),
  card__gemRarity (bottom diamond and the top orb; secrets: the top orb is card__gemSecret,
  M_Crystal_Violet). Anchors manaGem, attackGem, healthGem (units), rarityGem, name, art, fx,
  text (inspect only).
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path

import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pieces_lib as L  # noqa: E402
from _lib import materials as lib_materials  # noqa: E402

# Designed at the nominal CARD size; `L.fit` scales the result to CARD in dimensions.ts.
W, HGT, T, CR = 1.5, 2.1, 0.03, 0.09
HW, HT = W / 2, T / 2
RARITIES = ["common", "uncommon", "rare", "epic", "legendary"]
TYPES = ["unit", "spell", "secret"]
METAL = {"common": "silver", "uncommon": "silver", "rare": "sapphire", "epic": "amethyst", "legendary": "gold",
         "hand": "gold-plain"}
TEX = Path(__file__).resolve().parent / "tex"
RIM = "#241B45"  # slab sides: the dark ink edge of the painted frame

Z_ART = HT + 0.002
Z_FACE = HT + 0.005

# While modelling, the card lies face-up: X right, Y = card up, Z = out of the front face.
# Front face of the slab at z = +HT, back face at z = -HT. `stand_up` turns it to face -Y.


def outline_card(hgt, inset=0.0, seg=3):
    return L.rounded_rect(W - 2 * inset, hgt - 2 * inset, max(0.004, CR - inset), seg)


def face_stem(metal: str, layout: str, ctype: str) -> str:
    """Spells and secrets use the `-spell` face: no attack / health sockets (card_faces.no_stat_sockets)."""
    return f"card-face-{metal}" + ("" if ctype == "unit" else "-spell") + ("-inspect" if layout == "inspect" else "")


def face_data(metal: str, layout: str, ctype: str = "unit") -> dict:
    return json.loads((TEX / (face_stem(metal, layout, ctype) + ".json")).read_text())


def centroid(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


def scaled(pts, k):
    cx, cy = centroid(pts)
    return [(cx + (x - cx) * k, cy + (y - cy) * k) for x, y in pts]


# --------------------------------------------------------------------------------------------
# Slab, back
# --------------------------------------------------------------------------------------------


def build_body(hgt):
    """Card slab: chamfered dark rim and a front cap (under the painted face plate)."""
    mb = L.MeshBuilder("card__body")
    L.slot("M_Metal", color=RIM)
    o = outline_card(hgt)
    c = 0.004
    oc = L.polygon_offset(o, -c)
    loops = [
        [(x, y, -HT) for x, y in oc],
        [(x, y, -HT + c) for x, y in o],
        [(x, y, HT - c) for x, y in o],
        [(x, y, HT) for x, y in oc],
    ]
    L.loft(mb, loops, ["M_Metal"] * 3, cols=[(0.5, 0.5, 0.5), (0.8, 0.8, 0.8), (1.0, 1.0, 1.0), (1.0, 1.0, 1.0)], smooth=False)
    L.cap(mb, [mb.vert(p) for p in loops[-1]], "M_Metal", flip=True)
    return mb.to_object(sharp_angle=math.radians(40))


def build_back(hgt):
    mb = L.MeshBuilder("card__back", colors=False)
    L.slot("M_CardBack")
    o = outline_card(hgt, 0.004)
    vs = [mb.vert((x, y, -HT)) for x, y in o]

    def uv(co):
        # Seen from the back (card top up) the viewer's right is -X. V keeps the full CARD scale, so a
        # shorter (showcase) card shows the centred part of the back design (crop, not squash).
        return (0.5 - co[0] / W, co[1] / HGT + 0.5)

    L.cap(mb, vs, "M_CardBack", uv_fn=uv)  # clockwise from +Z = facing -Z
    return mb.to_object(sharp_angle=math.radians(80))


# --------------------------------------------------------------------------------------------
# Painted face plate, art window, gems
# --------------------------------------------------------------------------------------------


def build_face(data: dict, metal: str, ctype: str = "unit"):
    """Flat plate = painted frame silhouette minus the art window, textured with the frame."""
    img = lib_materials.load_image(TEX / data["texture"], name=f"card-face-{metal}" + ("" if ctype == "unit" else "-spell"))
    lib_materials.slot("M_Unlit", "#FFFFFF", texture=img)
    mb = L.MeshBuilder("card__trim", colors=False)
    mb.mat_index("M_Unlit")
    bm = mb.bm
    edges = []
    for loop in (data["outline"], data["art"]):
        vs = [bm.verts.new(Vector((x, y, Z_FACE))) for x, y in loop]
        edges += [bm.edges.new((vs[i], vs[(i + 1) % len(vs)])) for i in range(len(vs))]
    res = bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=edges)
    faces = [g for g in res["geom"] if isinstance(g, bmesh.types.BMFace)]
    (bx0, by0), (bx1, by1) = data["uvRect"]
    for f in faces:
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
        f.material_index = 0
        f.smooth = False
        for loop in f.loops:
            co = loop.vert.co
            loop[mb.uv].uv = ((co.x - bx0) / (bx1 - bx0), (co.y - by0) / (by1 - by0))
    # the window hole must stay open: drop faces whose centre lies inside the art window
    art = data["art"]

    def inside(px, py, poly):
        hit = False
        for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
            if (y0 > py) != (y1 > py) and px < x0 + (py - y0) * (x1 - x0) / (y1 - y0):
                hit = not hit
        return hit

    holes = [f for f in faces if inside(*f.calc_center_median().xy, art)]
    bmesh.ops.delete(bm, geom=holes, context="FACES_ONLY")
    return mb.to_object(sharp_angle=math.radians(80))


def build_art(data: dict):
    """Art under the painted frame: the window's bounding box plus a margin under the bars."""
    xs = [p[0] for p in data["art"]]
    ys = [p[1] for p in data["art"]]
    m = 0.03
    x0, x1 = max(min(xs) - m, -HW + 0.02), min(max(xs) + m, HW - 0.02)
    y0, y1 = min(ys) - m, min(max(ys) + m, data["cardHeight"] / 2 - 0.02)
    mb = L.MeshBuilder("card__art", colors=False)
    L.slot("M_Art")
    pts = L.rounded_rect(x1 - x0, y1 - y0, 0.04, 3)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    vs = [mb.vert((cx + x, cy + y, Z_ART)) for x, y in pts]
    L.cap(mb, vs, "M_Art", flip=True, uv_fn=lambda co: ((co[0] - x0) / (x1 - x0), (co[1] - y0) / (y1 - y0)))
    return mb.to_object(sharp_angle=math.radians(80)), ((x0 + x1) / 2, (y0 + y1) / 2)


def gem(mb, socket, slot, *, grow=1.06, height=0.04, table=0.5, star=0.8, **extras):
    """Faceted gem filling a painted socket (slightly larger than the hole, over its inner rim)."""
    L.slot(slot, **extras)
    pts = L.ensure_cw(scaled(socket, grow))
    c = centroid(pts)
    L.faceted_gem(mb, [(x - c[0], y - c[1]) for x, y in pts], z0=Z_FACE, girdle=0.006, height=height, mat=slot, center=c, table=table, star=star)
    return (c[0], c[1], Z_FACE + 0.006 + height)


def setting(mb, socket, w=0.032):
    """Raised gold setting round a stat socket (reference: octagonal gold settings): outer foot
    on the face, bevelled crest, short inner wall down to the seated gem."""
    L.slot("M_Gold")
    pts = L.ensure_cw(list(socket))
    c = centroid(pts)
    o = [(x - c[0], y - c[1]) for x, y in pts]

    def ring(d, z):
        return [(c[0] + x, c[1] + y, z) for x, y in L.polygon_offset(o, d)]

    loops = [ring(w, Z_FACE - 0.001), ring(0.7 * w, Z_FACE + 0.02), ring(0.15 * w, Z_FACE + 0.022), ring(-0.002, Z_FACE + 0.006)]
    L.loft(mb, loops, ["M_Gold"] * 3, cols=[(0.45, 0.36, 0.26), (1.0, 1.0, 1.0), (0.92, 0.9, 0.86), (0.4, 0.33, 0.25)], smooth=False)


def build_card(rarity: str, ctype: str, layout: str = "showcase"):
    metal = METAL[rarity]
    data = face_data(metal, layout, ctype)
    s = data["sockets"]
    art_obj, art_c = build_art(data)
    hgt = data["cardHeight"]  # showcase: shorter than CARD (w/h 0.76 like the reference), inspect: CARD
    objs = [build_body(hgt), build_face(data, metal, ctype), art_obj, build_back(hgt)]
    anchors = {}
    gems = {k: L.MeshBuilder(f"card__gem{k}") for k in ("Mana", "Attack", "Health", "Rarity", "Secret")}
    settings = L.MeshBuilder("card__settings")
    stats = [("manaGem", "Mana", "mana", "M_Gem_Mana")]
    if ctype == "unit":
        stats += [("attackGem", "Attack", "attack", "M_Gem_Attack"), ("healthGem", "Health", "health", "M_Gem_Health")]
    for key, node, sock, slot in stats:
        anchors[key] = gem(gems[node], s[sock], slot, grow=0.98)  # seated inside its gold setting
        setting(settings, s[sock])
    objs.append(settings.to_object(sharp_angle=math.radians(30)))
    anchors["rarityGem"] = gem(gems["Rarity"], s["rarity"], "M_Gem_Rarity", height=0.035, table=0.35)
    if ctype == "secret":
        gem(gems["Secret"], s["crest"], "M_Crystal_Violet", height=0.03, table=0.4, intensity=1.4)
    else:
        gem(gems["Rarity"], s["crest"], "M_Gem_Rarity", height=0.03, table=0.4)
    for mb in gems.values():
        if mb.bm.faces:
            objs.append(mb.to_object(sharp_angle=math.radians(10)))
        else:
            mb.bm.free()
    a_objs = [L.anchor(k, v) for k, v in anchors.items()]
    a_objs.append(L.anchor("name", (data["name"][0], data["name"][1], Z_FACE + 0.002)))
    a_objs.append(L.anchor("art", (art_c[0], art_c[1], Z_ART)))
    if layout == "inspect":  # rules text only where the face has the plate
        (px0, py0), (px1, py1) = data["plate"]
        a_objs.append(L.anchor("text", ((px0 + px1) / 2, (py0 + py1) / 2, Z_FACE + 0.002)))
    a_objs.append(L.anchor("fx", (0.0, 0.0, HT)))
    all_objs = objs + a_objs
    L.stand_up(all_objs)
    c = L.dims()["CARD"]
    return L.fit(all_objs, (c["width"] / W, c["thickness"] / T, c["height"] / HGT))


def main():
    args = L.parse_args(__file__)
    jobs = [(r, t, "showcase", f"card-{r}-{t}") for r in RARITIES + ["hand"] for t in TYPES]
    # inspect faces (rules plate): uncommon shares the common file (same silver frame)
    jobs += [(r, t, "inspect", f"card-inspect-{r}-{t}") for r in ("common", "rare", "epic", "legendary") for t in TYPES]
    for rarity, ctype, layout, name in jobs:
        if not L.wanted(args, name):
            continue
        L.reset_scene()
        objs = build_card(rarity, ctype, layout)
        L.triangulate_all(objs)
        anchors = ["manaGem", "rarityGem", "name", "art", "fx"] + (["text"] if layout == "inspect" else []) + (["attackGem", "healthGem"] if ctype == "unit" else [])
        L.export_asset(args, name, "card", objs, node_prefix="card", outline=("body",), anchors=anchors, image_format="WEBP")


if __name__ == "__main__":
    main()
