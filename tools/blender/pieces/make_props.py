"""Table and HUD props of the match (references/C/battlefield.png).

    blender -b --factory-startup -P tools/blender/pieces/make_props.py

Outputs (ids in src/scene/assets/sets/pieces.ts; sizes from PROPS/CARD in dimensions.ts):
  deck.glb               pieces.deck               prop       pile of card backs, base pivot
  end-turn.glb           pieces.endTurn            end-turn   hexagonal teal crystal plaque
  mana-crystal.glb       pieces.mana.crystal       mana-crystal  lit crystal (camera-space bar)
  mana-crystal-spent.glb pieces.mana.crystalSpent  mana-crystal  dark spent crystal
  mana-tray.glb          pieces.mana.tray          prop       pill bar with 10 sockets + counter
  secret.glb             pieces.secret             prop       violet diamond sigil with an eye
  frozen-shell.glb       pieces.frozenShell        overlay    ice shards around a token
  taunt-wall.glb         pieces.tauntWall          overlay    ring of stone shield slabs

Orientation: table props lie on the table (Blender +Z up, the player at -Y). The mana bar is a
camera-space object (WP-BOARD): crystal and tray stand upright facing the camera (glTF +Z,
Blender -Y) with their base on y = 0.

Deck: cards laid portrait, back up, card top away from the player (Blender +Y); the top card's
back is `deck__back` (M_CardBack, UV0 0..1 over the card, upright seen from above, u to the right),
the rest of the pile `deck__stack`. Anchors: top (centre of the top card), count (badge), fx.
End Turn: `end-turn__frame` (M_Gold), `end-turn__crystal` (M_Crystal_Teal), `end-turn__studs`;
anchors label (crystal face centre), fx. Mana tray: anchors socket0…socket9 = where the crystal's
base pivot goes (bottom of each socket), label (counter "7/10"), fx.
"""

from __future__ import annotations

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pieces_lib as L  # noqa: E402

GOLD = "M_Gold"
FRAME = "M_Frame"


def shade(s):
    return (s, s * 0.97, s * 0.93)




# --------------------------------------------------------------------------------------------
# Deck pile
# --------------------------------------------------------------------------------------------

#: The pile is drawn as a few thick layers (battlefield.png shows 6-8 distinct card edges); many
#: thin cards alias into dots at 1920x1080 and on phones. The stack keeps the height of 12 cards.
DECK_CARDS = 6
DECK_HEIGHT_CARDS = 12


def build_deck():
    d = L.dims()
    card, props = d["CARD"], d["PROPS"]
    k = props["deckScale"]
    w, h, cr = card["width"] * k, card["height"] * k, card["cornerRadius"] * k
    t = card["thickness"] * k * DECK_HEIGHT_CARDS / DECK_CARDS
    rng = random.Random(42)
    stack = L.MeshBuilder("deck__stack")
    L.slot(GOLD)
    # the pile's sides are dark gold-brown (battlefield.png ~#5A3E1A-#7A5524): a toon surface, not
    # the gold metal, whose lit ramp turns any face toward the key light pale yellow
    edge = L.slot("M_Leather", color="#6E4C22")
    # 2 segments per corner (the corners are a few px on screen): the closed slabs stay in budget
    outline = L.rounded_rect(w, h, cr, 2)
    top_z = DECK_CARDS * t
    top_off = (0.0, 0.0)
    for i in range(DECK_CARDS):
        depth = DECK_CARDS - 1 - i  # 0 = top card
        # few, wider steps with nearly parallel edges: distinct layers, no moire at 1920x1080
        # A small offset still shows the layers. The table perspective already
        # reveals the inner edge of the stack, so keep the cards nearly aligned.
        ox = -0.012 * depth + rng.uniform(-0.002, 0.002)
        oy = -0.007 * depth + rng.uniform(-0.002, 0.002)
        rot = math.radians(rng.uniform(-0.3, 0.3)) if depth else 0.0
        pts = [L.rot2(p, rot) for p in outline]
        pts = [(x + ox, y + oy) for x, y in pts]
        z0, z1 = i * t, (i + 1) * t
        if depth == 0:
            top_off = (ox, oy)
        chamfer = L.polygon_offset(pts, -0.006)
        gap = L.polygon_offset(pts, -0.006)
        # each card edge (battlefield.png): dark gold-brown sides over a darker seam, and one thin
        # bright gilded line along the top edge
        loops = [
            [(x, y, z0 + 0.001) for x, y in gap],
            [(x, y, z0 + t * 0.2) for x, y in pts],
            [(x, y, z1 - t * 0.24) for x, y in pts],
            [(x, y, z1 - t * 0.06) for x, y in pts],
            [(x, y, z1) for x, y in chamfer],
        ]
        vl = L.loft(stack, loops, [edge, edge, GOLD, GOLD], cols=[shade(0.4), shade(0.85), shade(0.68), shade(0.45), shade(0.38)], smooth=False)
        if i == 0:
            L.cap(stack, vl[0], edge, col=shade(0.5))
        if depth:
            # every card is a closed slab: the staggered pile shows the top of each lower card as a
            # dark step under the next card's edge (lying flat, open steps let the table show through)
            L.cap(stack, vl[-1], edge, col=shade(0.8), flip=True)
    back = L.MeshBuilder("deck__back", colors=False)
    L.slot("M_CardBack")
    inner = L.polygon_offset([(x + top_off[0], y + top_off[1]) for x, y in outline], -0.006)
    vs = [back.vert((x, y, top_z)) for x, y in inner]

    def uv(co):
        return ((co[0] - top_off[0]) / w + 0.5, (co[1] - top_off[1]) / h + 0.5)

    L.cap(back, vs, "M_CardBack", flip=True, uv_fn=uv)
    objs = [stack.to_object(sharp_angle=math.radians(40)), back.to_object(sharp_angle=math.radians(80))]
    objs.append(L.anchor("top", (top_off[0], top_off[1], top_z)))
    objs.append(L.anchor("count", (top_off[0] + w * 0.5, top_off[1] - h * 0.5, top_z)))
    objs.append(L.anchor("fx", (top_off[0], top_off[1], top_z)))
    return objs


# --------------------------------------------------------------------------------------------
# End Turn
# --------------------------------------------------------------------------------------------


def hex_footprint(width, depth, inset=0.0):
    pts = L.polygon_regular(6, width / 2, math.radians(30))
    sy = depth / (math.sqrt(3) * width / 2)
    pts = [(x, y * sy) for x, y in pts]
    return L.polygon_offset(pts, -inset) if inset else pts


def build_end_turn():
    props = L.dims()["PROPS"]
    # the four studs stick out of the frame (reference); together they fill the footprint
    W, D = props["endTurnWidth"] - 0.2, props["endTurnDepth"] - 0.2
    frame = L.MeshBuilder("end-turn__frame")
    L.slot(GOLD)
    # frame profile: (inset from the outer edge, height, shade)
    prof = [(0.0, 0.0, 0.35), (0.0, 0.1, 0.55), (0.03, 0.16, 0.85), (0.08, 0.18, 1.0), (0.13, 0.17, 0.9), (0.15, 0.14, 0.45), (0.165, 0.15, 0.85), (0.19, 0.13, 0.5), (0.2, 0.1, 0.4)]
    loops = [[(x, y, z) for x, y in hex_footprint(W, D, ins)] for ins, z, _ in prof]
    L.loft(frame, loops, [GOLD] * (len(loops) - 1), cols=[shade(s) for _, _, s in prof], smooth=False)
    # engraved inner line
    crystal = L.MeshBuilder("end-turn__crystal")
    L.slot("M_Crystal_Teal", intensity=1.4)
    inner = hex_footprint(W, D, 0.2)
    # bevelled, clearly faceted face (reference): a broad sloping facet band around a flat table
    L.faceted_gem(crystal, inner, z0=0.09, girdle=0.025, height=0.12, mat="M_Crystal_Teal", table=0.6, star=0.8)
    studs = L.MeshBuilder("end-turn__studs")
    L.slot("M_Crystal_Green", intensity=1.2)
    outer = hex_footprint(W, D)
    xs = [p[0] for p in outer]
    positions = [(max(xs) - 0.015, 0.0), (min(xs) + 0.015, 0.0), (0.0, D / 2 - 0.015), (0.0, -D / 2 + 0.015)]
    for c in positions:
        # corner diamond (reference): a bevelled gold diamond setting, drawn out along the outward
        # axis like a kite point, holding a green stud
        sx, sy = (1.4, 0.92) if c[1] == 0.0 else (0.92, 1.3)
        diamond = L.polygon_regular(4, 0.13, 0.0, sx=sx, sy=sy)
        L.relief(studs, L.ensure_cw([(c[0] + x, c[1] + y) for x, y in diamond]), z0=0.08, z1=0.2, ridge=0.0, inset=0.0, mat=GOLD, bevel=0.035)
        L.faceted_gem(studs, L.polygon_regular(4, 0.075, 0.0, sx=sx, sy=sy), z0=0.19, girdle=0.008, height=0.05, mat="M_Crystal_Green", center=c, table=0.42, star=0.85)
    objs = [frame.to_object(sharp_angle=math.radians(35)), crystal.to_object(sharp_angle=math.radians(10)), studs.to_object(sharp_angle=math.radians(30))]
    objs.append(L.anchor("label", (0.0, 0.0, 0.18)))
    objs.append(L.anchor("fx", (0.0, 0.0, 0.2)))
    return objs


# --------------------------------------------------------------------------------------------
# Mana (camera-space bar: built lying, then stood up to face the camera)
# --------------------------------------------------------------------------------------------

CRYSTAL_W, CRYSTAL_H = 0.2, 0.3
SOCKET_PITCH = 0.27
SOCKETS = 10


def crystal_outline(w=CRYSTAL_W, h=CRYSTAL_H):
    """Elongated octagon (pointed top and bottom), as the reference mana crystals."""
    return L.ensure_cw([(0.0, h / 2), (w * 0.42, h * 0.32), (w / 2, h * 0.05), (w / 2, -h * 0.12), (w * 0.3, -h * 0.4), (0.0, -h / 2),
                        (-w * 0.3, -h * 0.4), (-w / 2, -h * 0.12), (-w / 2, h * 0.05), (-w * 0.42, h * 0.32)])


def build_mana_crystal(slot_name: str, extras: dict):
    mb = L.MeshBuilder("mana-crystal__crystal")
    L.slot(slot_name, **extras)
    o = crystal_outline()
    # front crown (toward the camera) and a shallow back crown: a lens-shaped gem
    L.faceted_gem(mb, o, z0=0.0, girdle=0.02, height=0.075, mat=slot_name, table=0.45, star=0.88)
    # mirrored in z and x (a 180° turn about Y keeps the winding; the outline is symmetric in x)
    L.faceted_gem(mb, [(-x, y) for x, y in o], z0=0.0, girdle=-0.004, height=-0.035, mat=slot_name, table=0.6, star=0.9)
    objs = [mb.to_object(sharp_angle=math.radians(10))]
    objs.append(L.anchor("fx", (0.0, 0.0, 0.08)))
    L.stand_up(objs)
    # base pivot: lowest point (the crystal's bottom tip) on y = 0
    return L.translate(objs, (0.0, 0.0, CRYSTAL_H / 2))


def build_mana_tray():
    """Gold pill frame, indigo enamel panel, ten octagonal sockets and the counter plate."""
    n = SOCKETS
    x0 = -((n - 1) * SOCKET_PITCH) / 2 - 0.38  # sockets shifted left of centre: counter on the right
    sockets = [(x0 + i * SOCKET_PITCH, 0.0) for i in range(n)]
    left = sockets[0][0] - 0.24
    divider = sockets[-1][0] + 0.2
    right = divider + 0.76
    hh = 0.23
    frame = L.MeshBuilder("mana-tray__frame")
    L.slot(GOLD)
    L.slot("M_Enamel", color="#1C2342")

    def pill(inset):
        a = 0.14  # angled ends
        return L.ensure_cw([(left + a + inset * 0.4, hh - inset), (right - a - inset * 0.4, hh - inset), (right - inset, 0.0), (right - a - inset * 0.4, -hh + inset),
                            (left + a + inset * 0.4, -hh + inset), (left + inset, 0.0)])

    prof = [(0.0, 0.0, 0.4), (0.0, 0.05, 0.6), (0.015, 0.075, 0.95), (0.04, 0.08, 1.0), (0.06, 0.07, 0.8), (0.07, 0.04, 0.45)]
    loops = [[(x, y, z) for x, y in pill(ins)] for ins, z, _ in prof]
    vl = L.loft(frame, loops, [GOLD] * (len(loops) - 1), cols=[shade(s) for _, _, s in prof], smooth=False)
    L.cap(frame, vl[-1], "M_Enamel", col=(0.5, 0.52, 0.62), flip=True)
    # divider chevron between the sockets and the counter
    chevron = L.ensure_cw([(divider - 0.05, hh - 0.06), (divider + 0.02, hh - 0.06), (divider + 0.1, 0.0), (divider + 0.02, -hh + 0.06), (divider - 0.05, -hh + 0.06), (divider + 0.03, 0.0)])
    L.relief(frame, chevron, z0=0.03, z1=0.075, ridge=0.0, inset=0.0, mat=GOLD, bevel=0.012)
    sock = L.MeshBuilder("mana-tray__sockets")
    L.slot(GOLD)
    L.slot("M_Enamel", color="#1C2342")
    o = crystal_outline(CRYSTAL_W * 1.08, CRYSTAL_H * 1.06)
    for c in sockets:
        L.bezel(sock, o, width=0.022, z0=0.035, z1=0.07, mat=GOLD, center=c, lip=0.4, foot=1.2)
        vs = [sock.vert((c[0] + x, c[1] + y, 0.045)) for x, y in L.polygon_offset(o, 0.004)]
        L.cap(sock, vs, "M_Enamel", col=(0.25, 0.26, 0.34), flip=True)
    objs = [frame.to_object(sharp_angle=math.radians(35)), sock.to_object(sharp_angle=math.radians(35))]
    for i, c in enumerate(sockets):
        objs.append(L.anchor(f"socket{i}", (c[0], c[1] - CRYSTAL_H / 2, 0.045)))
    objs.append(L.anchor("label", ((divider + right) / 2 + 0.02, 0.0, 0.05)))
    objs.append(L.anchor("fx", (0.0, 0.0, 0.08)))
    L.stand_up(objs)
    return L.translate(objs, (0.0, 0.0, hh))


# --------------------------------------------------------------------------------------------
# Secret sigil
# --------------------------------------------------------------------------------------------


def eye(mb, c, z, size, mat):
    almond = []
    for i in range(9):
        t = i / 8
        almond.append((c[0] - size + 2 * size * t, c[1] + size * 0.55 * math.sin(math.pi * t)))
    for i in range(1, 8):
        t = 1 - i / 8
        almond.append((c[0] - size + 2 * size * t, c[1] - size * 0.55 * math.sin(math.pi * t)))
    almond = L.ensure_cw(almond)
    inner = L.polygon_offset(almond, -size * 0.18)
    vo = [mb.vert((x, y, z)) for x, y in almond]
    vi = [mb.vert((x, y, z)) for x, y in inner]
    for i in range(len(vo)):
        j = (i + 1) % len(vo)
        mb.face([vo[i], vi[i], vi[j], vo[j]], mat, smooth=False)
    pupil = [mb.vert((c[0] + x, c[1] + y, z + 0.002)) for x, y in L.polygon_regular(10, size * 0.32)]
    L.cap(mb, pupil, mat, flip=True)


def build_secret():
    frame = L.MeshBuilder("secret__frame")
    L.slot(GOLD)
    diamond = L.polygon_regular(4, 0.34, 0.0)
    prof = [(0.0, 0.0, 0.4), (0.0, 0.05, 0.6), (0.015, 0.08, 0.95), (0.04, 0.09, 1.0), (0.06, 0.075, 0.7), (0.07, 0.05, 0.4)]
    loops = [[(x, y, z) for x, y in L.polygon_offset(diamond, -ins)] if ins else [(x, y, z) for x, y in diamond] for ins, z, _ in prof]
    L.loft(frame, loops, [GOLD] * (len(loops) - 1), cols=[shade(s) for _, _, s in prof], smooth=False)
    crystal = L.MeshBuilder("secret__crystal")
    L.slot("M_Crystal_Violet", intensity=1.3)
    L.faceted_gem(crystal, L.polygon_offset(diamond, -0.07), z0=0.04, girdle=0.03, height=0.07, mat="M_Crystal_Violet", table=0.8, star=0.95)
    glyph = L.MeshBuilder("secret__eye")
    L.slot("M_Emissive_White", intensity=1.8)
    eye(glyph, (0.0, 0.0), 0.113, 0.12, "M_Emissive_White")
    objs = [frame.to_object(sharp_angle=math.radians(35)), crystal.to_object(sharp_angle=math.radians(10)), glyph.to_object(sharp_angle=math.radians(80))]
    objs.append(L.anchor("fx", (0.0, 0.0, 0.12)))
    return objs


# --------------------------------------------------------------------------------------------
# Token overlays
# --------------------------------------------------------------------------------------------


def shard(mb, base, height, radius, lean, mat, rng, sides=5):
    """Crystal shard: n-gon prism with a pointed tip, leaning toward the token centre."""
    bx, by = base
    ang = math.atan2(by, bx)
    lx, ly = -math.cos(ang) * lean, -math.sin(ang) * lean
    rot = rng.uniform(0, math.tau)
    ring0 = [(bx + math.cos(rot + math.tau * i / sides) * radius, by + math.sin(rot + math.tau * i / sides) * radius, 0.0) for i in range(sides)]
    hmid = height * 0.72
    ring1 = [(x + lx * hmid, y + ly * hmid, hmid) for x, y, _ in ((x * 0.85 + bx * 0.15, y * 0.85 + by * 0.15, 0) for x, y, _ in ring0)]
    tip = (bx + lx * height, by + ly * height, height)
    v0 = [mb.vert(p) for p in ring0]
    v1 = [mb.vert(p) for p in ring1]
    vt = mb.vert(tip)
    for i in range(sides):
        j = (i + 1) % sides
        s = 0.8 + 0.2 * (i % 2)
        mb.face([v0[i], v0[j], v1[j], v1[i]], mat, cols=[shade(s * 0.8)] * 2 + [shade(s)] * 2, smooth=False)
        mb.face([v1[i], v1[j], vt], mat, cols=[shade(s), shade(s), shade(1.0)], smooth=False)


def build_frozen_shell():
    """Ice: a ring of leaning shards around the seal and a faceted ice cap over the art."""
    rng = random.Random(77)
    mb = L.MeshBuilder("frozen-shell__ice")
    L.slot("M_Glass")
    r = L.dims()["TOKEN"]["diameter"] / 2
    n = 11
    for i in range(n):
        a = math.tau * i / n + rng.uniform(-0.12, 0.12)
        rr = r * rng.uniform(0.86, 1.0)
        shard(mb, (math.sin(a) * rr, math.cos(a) * rr), rng.uniform(0.38, 0.62), rng.uniform(0.09, 0.14), rng.uniform(0.25, 0.45), "M_Glass", rng, sides=rng.choice((4, 5)))
    for i in range(6):
        a = math.tau * (i + 0.5) / 6 + rng.uniform(-0.2, 0.2)
        rr = r * rng.uniform(0.95, 1.05)
        shard(mb, (math.sin(a) * rr, math.cos(a) * rr), rng.uniform(0.2, 0.3), rng.uniform(0.07, 0.1), rng.uniform(0.1, 0.3), "M_Glass", rng, sides=4)
    cap = L.polygon_regular(9, r * 0.82, rng.uniform(0, 1))
    L.faceted_gem(mb, cap, z0=0.2, girdle=0.03, height=0.12, mat="M_Glass", table=0.55, star=0.85, base_col=(0.9, 0.95, 1.0))
    objs = [mb.to_object(sharp_angle=math.radians(10))]
    objs.append(L.anchor("fx", (0.0, 0.0, 0.35)))
    return objs


def build_taunt_wall():
    """Ring of heavy stone shield slabs standing round the seal, gold-capped."""
    mb = L.MeshBuilder("taunt-wall__wall")
    L.slot("M_Stone", color="#8E95B8")
    L.slot(GOLD)
    r = L.dims()["TOKEN"]["diameter"] / 2 + 0.12
    n = 9
    for i in range(n):
        a0 = math.tau * (i + 0.08) / n
        a1 = math.tau * (i + 0.92) / n
        seg = 4
        inner, outer = r - 0.07, r + 0.05
        h = 0.34 if i % 2 == 0 else 0.3
        pts_out = [(math.sin(a0 + (a1 - a0) * k / seg) * outer, math.cos(a0 + (a1 - a0) * k / seg) * outer) for k in range(seg + 1)]
        pts_in = [(math.sin(a0 + (a1 - a0) * k / seg) * inner, math.cos(a0 + (a1 - a0) * k / seg) * inner) for k in reversed(range(seg + 1))]
        outline = L.ensure_cw(pts_out + pts_in)
        L.extrude_outline(mb, outline, z0=0.0, z1=h, mat_top=GOLD, mat_side="M_Stone", bevel=0.025, top_col=shade(1.0), side_col=shade(0.75))
    objs = [mb.to_object(sharp_angle=math.radians(30))]
    objs.append(L.anchor("fx", (0.0, 0.0, 0.34)))
    return objs


def main():
    args = L.parse_args(__file__)
    jobs = [
        # no outline hull on the pile: per layer it drew dark dashes between the card edges
        ("deck", "prop", "deck", build_deck, ()),
        ("end-turn", "end-turn", "end-turn", build_end_turn, ("frame", "studs")),
        ("mana-crystal", "mana-crystal", "mana-crystal", lambda: build_mana_crystal("M_Crystal_Cyan", {"intensity": 1.6}), ()),
        ("mana-crystal-spent", "mana-crystal", "mana-crystal", lambda: build_mana_crystal("M_Enamel", {}), ()),
        ("mana-tray", "prop", "mana-tray", build_mana_tray, ("frame",)),
        ("secret", "prop", "secret", build_secret, ("frame",)),
        ("frozen-shell", "overlay", "frozen-shell", build_frozen_shell, ()),
        ("taunt-wall", "overlay", "taunt-wall", build_taunt_wall, ("wall",)),
    ]
    for name, category, prefix, fn, outline in jobs:
        if not L.wanted(args, name):
            continue
        L.reset_scene()
        objs = fn()
        L.triangulate_all(objs)
        L.export_asset(args, name, category, objs, node_prefix=prefix, outline=outline)


if __name__ == "__main__":
    main()
