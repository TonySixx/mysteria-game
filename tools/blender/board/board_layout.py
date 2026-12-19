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

SLOT_PITCH = BOARD["slotPitch"]
ROW_Z = BOARD["rowZ"]
MAX_UNITS = int(BOARD["maxUnits"])
HALF_W = BOARD["halfWidth"]
HALF_D = BOARD["halfDepth"]
HERO_Z = HERO["z"]
HERO_R = HERO["diameter"] / 2
POWER_X = HERO["powerOffsetX"]
POWER_R = HERO["powerDiameter"] / 2
TOKEN_R = TOKEN["diameter"] / 2
DECK_X = PROPS["deckX"]
DECK_Z = PROPS["deckZ"]
END_X = PROPS["endTurnX"]
END_Z = PROPS["endTurnZ"]
MANA_X = PROPS["manaX"]


def slot_x(index: int, count: int) -> float:
    return (index - (count - 1) / 2) * SLOT_PITCH


SLOTS_X = [slot_x(i, MAX_UNITS) for i in range(MAX_UNITS)]

# --------------------------------------------------------------------------------------------
# Art layout (game units). Derived from the gameplay numbers so it scales with them.
# --------------------------------------------------------------------------------------------

CARD = DIM.get("CARD", {"width": 1.5, "height": 2.1})

#: Prop sockets carved into the floor (static positions from dimensions.ts): deck piles lie
#: portrait (card height along z), the End Turn crystal sits in a hexagon, the mana column in a
#: long channel along z.
DECK_PAD = (CARD["width"] / 2 + 0.2, CARD["height"] / 2 + 0.2)
END_SOCKET_R = 1.05
MANA_PAD = (0.55, 2.45)

#: Gold inlay = the play border. Its sides sit just outside the playable half width, but always
#: inside the prop sockets (decks / End Turn / mana) so the props read as "outside the arena".
GOLD_X = min(
    HALF_W + 0.15,
    DECK_X - DECK_PAD[0] - 0.28,
    END_X - END_SOCKET_R - 0.25,
    abs(MANA_X) - MANA_PAD[0] - 0.3,
)
GOLD_BACK = -(HERO_Z + HERO_R + 0.2)  # behind the opponent hero
GOLD_FRONT = HERO_Z + 0.62  # runs past the own hero, which sits in a notch
GOLD_CHAMFER_BACK = 1.55
GOLD_CHAMFER_FRONT = 1.25
GOLD_ROUND = 0.28  # fillet radius where segments meet
GOLD_WIDTH = 0.075
#: Rings under the hero medallions and hero powers.
HERO_RING_R = HERO_R + 0.38
POWER_RING_R = POWER_R + 0.14

#: Floor outline (edge of the walkable stone, inside the rim blocks).
FLOOR_LEFT = -(abs(MANA_X) + 1.15)
FLOOR_RIGHT = END_X + 1.15
FLOOR_BACK = GOLD_BACK - 0.95
FLOOR_FRONT = HERO_Z + 2.45
FLOOR_CHAMFER_BACK = 2.1
FLOOR_CHAMFER_FRONT = 1.5

#: Ley seam (z = 0) from the mana channel to the End Turn socket (it feeds both).
SEAM_X0 = MANA_X + MANA_PAD[0] - 0.02
SEAM_X1 = END_X - END_SOCKET_R + 0.02
SEAM_CORE_W = 0.055
SEAM_HALO_W = 0.75

#: Floor texture window (planar UV): covers the floor plus the rim footprint.
TEX_X0, TEX_X1 = -11.0, 11.0
TEX_Z0, TEX_Z1 = -7.6, 7.6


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


def floor_outline() -> list[tuple[float, float]]:
    """Floor edge with ledges for the side props (decks + End Turn right, mana left)."""
    ledge_r = (DECK_Z + 1.35)
    ledge_l = 2.9
    side_r = FLOOR_RIGHT - 0.5
    side_l = FLOOR_LEFT + 0.45
    return [
        (FLOOR_LEFT + FLOOR_CHAMFER_BACK, FLOOR_BACK),
        (-1.9, FLOOR_BACK),
        (-1.2, FLOOR_BACK - 0.35),  # apse behind the opponent hero
        (1.2, FLOOR_BACK - 0.35),
        (1.9, FLOOR_BACK),
        (FLOOR_RIGHT - FLOOR_CHAMFER_BACK, FLOOR_BACK),
        (side_r, FLOOR_BACK + FLOOR_CHAMFER_BACK - 0.5),
        (side_r, -ledge_r - 0.3),
        (FLOOR_RIGHT, -ledge_r),
        (FLOOR_RIGHT, ledge_r),
        (side_r, ledge_r + 0.3),
        (side_r, FLOOR_FRONT - FLOOR_CHAMFER_FRONT),
        (FLOOR_RIGHT - FLOOR_CHAMFER_FRONT - 0.5, FLOOR_FRONT),
        (FLOOR_LEFT + FLOOR_CHAMFER_FRONT + 0.45, FLOOR_FRONT),
        (side_l, FLOOR_FRONT - FLOOR_CHAMFER_FRONT),
        (side_l, ledge_l + 0.3),
        (FLOOR_LEFT, ledge_l),
        (FLOOR_LEFT, -ledge_l),
        (side_l, -ledge_l - 0.3),
        (side_l, FLOOR_BACK + FLOOR_CHAMFER_BACK - 0.45),
    ]


def gold_outline() -> list[tuple[float, float]]:
    return chamfer_rect(-GOLD_X, GOLD_X, GOLD_BACK, GOLD_FRONT, GOLD_CHAMFER_BACK, GOLD_CHAMFER_FRONT)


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
    xs = [-6.3, -4.75, -2.1, -0.85, 1.55, 3.4, 4.9, 6.55]
    for i, x0 in enumerate(xs):
        side = -1 if i % 2 == 0 else 1
        length = rng.uniform(0.35, 0.75)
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

CRYSTAL_SPIRES = [
    # (x, z, height, lean_x, lean_z, yaw) — big teal spires on plinths at the back corners
    (FLOOR_LEFT + 0.15, FLOOR_BACK - 0.35, 3.9, -0.10, -0.06, 0.35),
    (FLOOR_RIGHT - 0.05, FLOOR_BACK - 0.25, 3.6, 0.09, -0.05, -0.25),
]

ARCHES = [
    # (x, z, width, height, yaw, broken_side)
    (-4.6, FLOOR_BACK - 1.35, 2.5, 3.0, 0.06, "right"),
    (6.4, FLOOR_BACK - 1.55, 2.3, 2.9, -0.10, "left"),
]

PILLARS = [
    # (x, z, height, broken)
    (FLOOR_LEFT - 1.3, -3.1, 2.7, True),
    (FLOOR_RIGHT + 1.35, -3.6, 2.3, True),
    (-8.0, FLOOR_BACK - 1.0, 1.6, True),
]
