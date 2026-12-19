"""Shared layout of the Arcane Sanctum battlefield (WP-ASSET-BATTLEFIELD).

Pure Python (no bpy), imported by the Blender scripts in this folder and usable from a plain
interpreter for previews. Every position is in GAME coordinates (ARCHITECTURE.md §6.1):
x to the player's right, z toward the local player (camera side), y up, table top at y = 0.
Blender is Z-up; `to_blender(x, y, z)` converts (the glTF exporter converts back with +Y up).

The numbers that matter to gameplay (slot pitch, rows, heroes, props) are parsed from
`src/scene/layout/dimensions.ts` so the art follows the code if WP-RENDER changes them.
Everything else here is art direction: where the gold inlay runs, the ley seam, the rim.
"""

from __future__ import annotations

import math
import os
import random
import re
from dataclasses import dataclass

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
DIMENSIONS_TS = os.path.join(REPO, "src", "scene", "layout", "dimensions.ts")


def _parse_dimensions(path: str) -> dict[str, dict[str, float]]:
    """Reads the `export const NAME = { key: number, ... } as const;` blocks of dimensions.ts."""
    with open(path, encoding="utf-8") as fh:
        src = fh.read()
    out: dict[str, dict[str, float]] = {}
    for name, body in re.findall(r"export const (\w+) = \{(.*?)\} as const;", src, re.S):
        values = {}
        for key, num in re.findall(r"^\s*(\w+):\s*(-?[0-9.]+)\s*,", body, re.M):
            values[key] = float(num)
        out[name] = values
    for required in ("TOKEN", "HERO", "BOARD", "PROPS"):
        if required not in out:
            raise SystemExit(f"dimensions.ts: block {required} not found in {path}")
    return out


DIM = _parse_dimensions(DIMENSIONS_TS)
TOKEN = DIM["TOKEN"]
HERO = DIM["HERO"]
BOARD = DIM["BOARD"]
PROPS = DIM["PROPS"]

#: Own-row slot pitch (older layouts: one `slotPitch` for both rows).
SLOT_PITCH = BOARD.get("slotPitchSelf", BOARD.get("slotPitch", 1.9))
#: Unit rows: own (toward the camera, +z) and opponent (-z); the re-fitted layout is asymmetric.
ROW_Z = BOARD["rowZ"]
ROW_Z_OPP = BOARD.get("rowZOpponent", ROW_Z)
ROW_ZS = (-ROW_Z_OPP, ROW_Z)
MAX_UNITS = int(BOARD["maxUnits"])
HALF_W = BOARD["halfWidth"]
HALF_D = BOARD["halfDepth"]
#: Hero medallion centres: own (+z) and opponent (-z).
HERO_Z = HERO["z"]
HERO_Z_OPP = HERO.get("zOpponent", HERO_Z)
HERO_ZS = (-HERO_Z_OPP, HERO_Z)
HERO_R = HERO["diameter"] / 2
POWER_X = HERO["powerOffsetX"]
POWER_R = HERO["powerDiameter"] / 2
TOKEN_R = TOKEN["diameter"] / 2
DECK_X = PROPS["deckX"]
DECK_Z = PROPS["deckZ"]
DECK_OPP_X = PROPS.get("deckOpponentX", DECK_X)
DECK_OPP_Z = PROPS.get("deckOpponentZ", -DECK_Z)
DECK_SCALE = PROPS.get("deckScale", 1.0)
END_X = PROPS["endTurnX"]
END_Z = PROPS["endTurnZ"]
END_W = PROPS.get("endTurnWidth", 1.7)
END_D = PROPS.get("endTurnDepth", 1.45)
RING_R = TOKEN.get("ringDiameter", TOKEN["diameter"]) / 2


def slot_x(index: int, count: int) -> float:
    return (index - (count - 1) / 2) * SLOT_PITCH


SLOTS_X = [slot_x(i, MAX_UNITS) for i in range(MAX_UNITS)]

# --------------------------------------------------------------------------------------------
# Art layout (game units). Derived from the gameplay numbers so it scales with them.
# Props (decks, End Turn) move between the landscape and portrait profiles, so the floor has
# NO prop-specific sockets: they stand on the open floor margin / the right-hand ledge, which
# is wide enough for the landscape positions (reference: decks and End Turn on the right rim).
# --------------------------------------------------------------------------------------------

CARD = DIM.get("CARD", {"width": 1.5, "height": 2.1})
DECK_HALF = (CARD["width"] / 2 * DECK_SCALE, CARD["height"] / 2 * DECK_SCALE)
#: Right edge of a full row of 7 including its rune rings: the layout's row reach (outermost token
#: frame edge, crowded rows shrink to fit it) plus the ring's overhang; older layouts: slot pitch.
if "rowReachSelf" in BOARD:
    ROW_EXTENT_X = max(BOARD["rowReachSelf"], BOARD.get("rowReachOpponent", 0.0)) + RING_R - TOKEN_R
else:
    ROW_EXTENT_X = SLOTS_X[-1] + RING_R

#: Gold inlay = the play border, a double line (outer + inner at GOLD_GAP) just outside the
#: play field: a full row of 7 and both heroes fit inside.
GOLD_X = max(HALF_W, ROW_EXTENT_X) + 0.12
#: Back/front lines run just past the hero medallions' centres; the outer line bulges around the
#: hero daises and the inner one steps around them (reference: heroes sit on the border).
GOLD_BACK = -(HERO_Z_OPP + 0.55)
GOLD_FRONT = HERO_Z + 0.55
#: Big back chamfers like the reference's octagonal platform, kept clear of a full row of 7.
GOLD_CHAMFER_BACK = min(2.0, GOLD_X - ROW_EXTENT_X + (-GOLD_BACK - ROW_Z_OPP - RING_R) - 0.15)
GOLD_CHAMFER_FRONT = min(1.6, GOLD_X - ROW_EXTENT_X + (GOLD_FRONT - ROW_Z - RING_R) - 0.15)
GOLD_ROUND = 0.22  # fillet radius where segments meet
GOLD_WIDTH = 0.06
GOLD_GAP = 0.15
#: Dais under the hero medallions (heroes never move).
#: (narrow enough that the own dais stays clear of a full-size centre token's rune ring)
HERO_RING_R = min(HERO_R + 0.12, HERO_Z - ROW_Z - RING_R - 0.02)

#: Floor outline (edge of the walkable stone, inside the rim blocks).
FLOOR_SIDE = GOLD_X + 0.5
FLOOR_LEFT = -FLOOR_SIDE
#: The right side bulges into a ledge that carries the landscape props.
PROPS_RIGHT = max(DECK_OPP_X + DECK_HALF[0], DECK_X + DECK_HALF[0], END_X + END_W / 2) + 0.35
FLOOR_RIGHT = max(FLOOR_SIDE, PROPS_RIGHT)
FLOOR_BACK = -(HERO_Z_OPP + HERO_RING_R + 0.25)
FLOOR_FRONT = HERO_Z + HERO_RING_R + 0.25
FLOOR_CHAMFER_BACK = 2.4
#: (the front-right chamfer stays clear of the own deck that lies beside it)
FLOOR_CHAMFER_FRONT = max(0.8, min(1.8, (HERO_Z + HERO_RING_R + 0.25) - (DECK_Z + DECK_HALF[1]) - (DECK_X + DECK_HALF[0] + 0.4 - (GOLD_X + 0.5))))
# the front-left corner falls away further so the void shows in the bottom-left of the frame
# (reference); the front-right one carries the player's deck
FLOOR_CHAMFER_FRONT_LEFT = 2.5
#: The ledge starts behind the opponent deck; the right back chamfer runs from the back edge
#: straight to the ledge corner so the deck stands on stone.
LEDGE_Z0 = DECK_OPP_Z - DECK_HALF[1] - 0.25
LEDGE_Z1 = END_Z + END_D / 2 + 0.45
#: Little ledge with a gold diamond where the seam starts (left), like the reference.
LEFT_NUB = 0.4

#: Organic slab (reference): the long sides bow outward, most at the centre line, and the
#: corners are curves rather than straight chamfers. Applied to the floor and the gold band alike
#: (`bulge`), so the band follows the island's edge; it only ever moves points outward.
FLOOR_BULGE = 0.35
#: Fillet radii of the chamfer corners (floor / gold band) and of the small ledge and nub corners.
FLOOR_ROUND_BACK = 2.5
FLOOR_ROUND_FRONT = 2.2
GOLD_ROUND_CORNER = 2.4
LEDGE_ROUND = 0.35
NUB_ROUND = 0.12


def _smoothstep(e0: float, e1: float, x: float) -> float:
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def bulge(x: float, z: float) -> tuple[float, float]:
    """The outward bow of the long sides: strongest at z = 0 near the floor's side edges,
    fading toward the middle of the floor and toward the back and front."""
    s = _smoothstep(FLOOR_SIDE - 2.2, FLOOR_SIDE, abs(x))
    w = math.cos(math.pi / 2 * max(-1.0, min(1.0, z / (FLOOR_FRONT + 0.5)))) ** 2
    return x + math.copysign(FLOOR_BULGE * s * w, x), z


#: x of the floor's left edge on the centre line after the bow (the seam's diamond nub hangs off it).
LEFT_EDGE_X = bulge(FLOOR_LEFT, 0.0)[0]

#: Ley seam (z = 0) from the left diamond ledge across the floor and under End Turn (it
#: "feeds" the crystal in landscape; in portrait it simply ends at the right ledge).
SEAM_X0 = LEFT_EDGE_X - LEFT_NUB * 0.55
SEAM_X1 = bulge(FLOOR_RIGHT, 0.0)[0] - 0.45
SEAM_CORE_W = 0.05
SEAM_HALO_W = 0.55

#: Floor texture window (planar UV): covers the floor plus the part tucked under the rim.
TEX_X0, TEX_X1 = -9.2, 9.2
TEX_Z0, TEX_Z1 = -6.4, 6.4


def to_blender(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Game (x, y-up, z-toward-player) → Blender (x, -z, y)."""
    return (x, -z, y)


def floor_uv(x: float, z: float) -> tuple[float, float]:
    """Planar UV of the floor texture (Blender convention: v up = toward the back)."""
    u = (x - TEX_X0) / (TEX_X1 - TEX_X0)
    v = 1.0 - (z - TEX_Z0) / (TEX_Z1 - TEX_Z0)
    return (u, v)


# --------------------------------------------------------------------------------------------
# Polygons
# --------------------------------------------------------------------------------------------


def chamfer_rect(x0: float, x1: float, z0: float, z1: float, cb: float, cf: float) -> list[tuple[float, float]]:
    """Counter-clockwise (in x/z) rectangle with chamfered corners; back = z0, front = z1."""
    return [
        (x0 + cb, z0),
        (x1 - cb, z0),
        (x1, z0 + cb),
        (x1, z1 - cf),
        (x1 - cf, z1),
        (x0 + cf, z1),
        (x0, z1 - cf),
        (x0, z0 + cb),
    ]


def _dedupe(pts):
    out = []  # drop repeated corners (zero-length edges break the distance fields)
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 1e-3:
            out.append(p)
    if len(out) > 2 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= 1e-3:
        out.pop()
    return out


def fillet(poly, radii, step: float = 0.18):
    """Closed polygon with each corner i rounded to an arc of radius radii[i] (0 keeps it sharp;
    a radius too big for the adjacent edges is reduced so neighbouring arcs never overlap)."""
    n = len(poly)
    out = []
    for i in range(n):
        ax, az = poly[i - 1]
        px, pz = poly[i]
        bx, bz = poly[(i + 1) % n]
        r = radii[i]
        l1 = math.hypot(px - ax, pz - az)
        l2 = math.hypot(bx - px, bz - pz)
        d1 = ((px - ax) / l1, (pz - az) / l1)
        d2 = ((bx - px) / l2, (bz - pz) / l2)
        turn = math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1])
        if r <= 0 or abs(turn) < 1e-3:
            out.append((px, pz))
            continue
        t = r * math.tan(abs(turn) / 2)
        lim = 0.49 * min(l1, l2)
        if t > lim:
            t = lim
            r = t / math.tan(abs(turn) / 2)
        p1 = (px - d1[0] * t, pz - d1[1] * t)
        sgn = 1.0 if turn > 0 else -1.0
        cx, cz = p1[0] - d1[1] * r * sgn, p1[1] + d1[0] * r * sgn
        a0 = math.atan2(p1[1] - cz, p1[0] - cx)
        steps = max(2, int(math.ceil(r * abs(turn) / step)))
        for k in range(steps + 1):
            a = a0 + turn * k / steps
            out.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return _dedupe(out)


def densify(poly, step: float = 0.3):
    """Closed polygon with long edges split so a smooth deformation (`bulge`) can bend them."""
    out = []
    for (ax, az), (bx, bz) in polygon_edges(poly):
        n = max(1, int(math.ceil(math.hypot(bx - ax, bz - az) / step)))
        out += [(ax + (bx - ax) * k / n, az + (bz - az) * k / n) for k in range(n)]
    return out


def _organic(base, radii):
    return _dedupe([bulge(x, z) for x, z in densify(fillet(base, radii))])


def floor_outline() -> list[tuple[float, float]]:
    """Floor edge: an organic slab (curved corners, sides bowing outward) with the right-hand
    prop ledge and the small diamond nub on the left where the seam starts."""
    cb, cf, cfl = FLOOR_CHAMFER_BACK, FLOOR_CHAMFER_FRONT, FLOOR_CHAMFER_FRONT_LEFT
    side = FLOOR_SIDE
    pts = [((FLOOR_LEFT + cb, FLOOR_BACK), FLOOR_ROUND_BACK), ((side - cb, FLOOR_BACK), FLOOR_ROUND_BACK)]
    if FLOOR_RIGHT > side + 0.05:
        pts += [
            ((FLOOR_RIGHT, min(LEDGE_Z0, FLOOR_BACK + cb)), LEDGE_ROUND),
            ((FLOOR_RIGHT, LEDGE_Z1), LEDGE_ROUND),
            ((side, LEDGE_Z1 + 0.3), LEDGE_ROUND),
        ]
    else:
        pts += [((side, FLOOR_BACK + cb), FLOOR_ROUND_BACK)]
    pts += [
        ((side, FLOOR_FRONT - cf), FLOOR_ROUND_FRONT),
        ((side - cf, FLOOR_FRONT), FLOOR_ROUND_FRONT),
        ((FLOOR_LEFT + cfl, FLOOR_FRONT), FLOOR_ROUND_FRONT),
        ((FLOOR_LEFT, FLOOR_FRONT - cfl), FLOOR_ROUND_FRONT),
        ((FLOOR_LEFT, 0.8), NUB_ROUND),
        ((FLOOR_LEFT - LEFT_NUB, 0.42), NUB_ROUND),
        ((FLOOR_LEFT - LEFT_NUB, -0.42), NUB_ROUND),
        ((FLOOR_LEFT, -0.8), NUB_ROUND),
        ((FLOOR_LEFT, FLOOR_BACK + cb), FLOOR_ROUND_BACK),
    ]
    base = _dedupe([p for p, _r in pts])
    radii = [r for p, r in pts if p in base]
    return _organic(base, radii)


def gold_outline() -> list[tuple[float, float]]:
    """The gold band's centre line: the play border with curved corners, bowed like the floor
    edge it follows. Densely sampled (arcs as short segments): ornaments go by arc length."""
    base = chamfer_rect(-GOLD_X, GOLD_X, GOLD_BACK, GOLD_FRONT, GOLD_CHAMFER_BACK, GOLD_CHAMFER_FRONT)
    return _organic(base, [GOLD_ROUND_CORNER] * len(base))


def polygon_edges(poly):
    n = len(poly)
    for i in range(n):
        yield poly[i], poly[(i + 1) % n]


def resample_polyline(points, step):
    """Evenly spaced points along a closed polygon (for rim block placement)."""
    out = []
    for (ax, az), (bx, bz) in polygon_edges(points):
        length = math.hypot(bx - ax, bz - az)
        n = max(1, int(round(length / step)))
        for k in range(n):
            t = k / n
            out.append((ax + (bx - ax) * t, az + (bz - az) * t))
    return out


# --------------------------------------------------------------------------------------------
# Ley seam path (deterministic jagged crack along z = 0)
# --------------------------------------------------------------------------------------------


@dataclass
class Crack:
    points: list[tuple[float, float]]
    width: float


def seam_path(seed: int = 7) -> Crack:
    rng = random.Random(seed)
    pts = []
    x = SEAM_X0
    z = 0.0
    while x < SEAM_X1:
        pts.append((x, z))
        x += rng.uniform(0.32, 0.62)
        # small zig-zag, pulled back to the centre line
        z = max(-0.07, min(0.07, z * 0.4 + rng.uniform(-0.06, 0.06)))
    pts.append((SEAM_X1, 0.0))
    return Crack(points=pts, width=SEAM_CORE_W)


def seam_branches(seed: int = 11) -> list[Crack]:
    """Short glowing side cracks leaving the seam (opponent side up, own side down)."""
    rng = random.Random(seed)
    out = []
    span = GOLD_X - 0.6
    xs = [f * span for f in (-0.88, -0.66, -0.3, -0.12, 0.2, 0.47, 0.69, 0.9)]
    for i, x0 in enumerate(xs):
        side = -1 if i % 2 == 0 else 1
        length = rng.uniform(0.3, 0.6)
        ang = rng.uniform(0.55, 1.05) * (1 if rng.random() < 0.5 else -1)
        pts = [(x0, 0.0)]
        x, z = x0, 0.0
        segs = 3
        for _ in range(segs):
            x += math.sin(ang) * length / segs + rng.uniform(-0.04, 0.04)
            z += side * math.cos(ang) * length / segs
            pts.append((x, z))
        out.append(Crack(points=pts, width=SEAM_CORE_W * 0.55))
    return out


# --------------------------------------------------------------------------------------------
# Dressing placements (game coordinates). Heights in world units.
# --------------------------------------------------------------------------------------------

CRYSTAL_BASE_TOP = 0.45  # top of the rough stone block each spire grows from

CRYSTAL_SPIRES = [
    # (x, z, crystal height, lean_x, lean_z, yaw): one slender teal spire per back corner. The left
    # one stands on the gold chamfer, the right one further in, clear of the opponent deck; heights
    # put both tips at the top edge of the 16:9 frame like the reference (solved with proj2.py).
    (-(GOLD_X - 0.25), GOLD_BACK + GOLD_CHAMFER_BACK * 0.65, 2.0, -0.06, -0.04, 0.35),
    (GOLD_X - 0.85, GOLD_BACK + 0.75, 1.7, 0.06, -0.04, -0.3),
]

ARCHES = [
    # (x, z, width, height, yaw, broken_side): ruined archways on pillars on the back border band,
    # framing the opponent's side (reference: top-left and top-right behind the crystals). Like the
    # reference, the pillars read whole and the top of the 16:9 frame crops the arch (proj2.py).
    (-5.0, GOLD_BACK - 0.35, 1.5, 1.45, 0.05, "right"),
    (5.05, GOLD_BACK - 0.35, 1.45, 1.4, -0.05, "left"),
]

PILLARS = [
    # (x, z, height, broken): on rock outcrops beside the island, left and right of the opponent side
    (bulge(FLOOR_LEFT, -1.7)[0] - 0.75, -1.7, 2.2, False),
    (bulge(FLOOR_RIGHT, -1.4)[0] + 0.7, -1.4, 1.8, True),
]
