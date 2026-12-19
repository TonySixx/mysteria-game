"""Split the approved painted menu backdrop into 2.5D layers for the WebGL menu (WP-ASSET-MENU-PACK).

Plain Python (Pillow + OpenCV + NumPy), not Blender. Reads the painting that the DOM shows as
the menu background / no-WebGL fallback (`src/ui/art/backdrop-menu.webp`, or the lossless raw
via --src) and writes into `src/assets/models/menu/painted/`:

  scene.webp        the painting with the four floating cards removed (inpainted behind them)
  maps.webp         lossless, half size: R = depth (0 sky .. 1 nearest ledge), G = emissive mask
                    (teal / blue / magenta glows, not the gold trim), B = sky-flow mask (nebula)
  card-<id>.webp    each floating card cut out (RGBA, feathered edge incl. its halo)

and `src/scene/backdrops/menu/paintedLayout.ts` (generated: card rects, depths, glow spots).

Depth is authored, not estimated: hand polygons for the arches, ruins, ground and ledges (the
nebula and the stone are too alike in colour for an automatic split), a colour mask for the
crystal and its rune ring, and a ground ramp toward the camera.

Usage:  python tools/blender/menu/split_painting.py [--src <painting.png>] [--debug <dir>]
"""

import argparse
import os

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(ROOT, "src", "assets", "models", "menu", "painted")
LAYOUT_TS = os.path.join(ROOT, "src", "scene", "backdrops", "menu", "paintedLayout.ts")
DEFAULT_SRC = os.path.join(ROOT, "src", "ui", "art", "backdrop-menu.webp")

W, H = 1672, 941

# Floating cards: outline polygon (painting px, clockwise from top-left incl. ornaments), parallax
# depth (0 sky .. 1 nearest) and draw order (back to front).
CARDS = [
    {
        "id": "shadow",
        "poly": [(822, 165), (838, 156), (876, 150), (884, 150), (920, 158), (933, 168), (946, 307), (910, 318), (852, 320), (848, 312)],
        "depth": 0.5,
    },
    {
        "id": "paladin",
        "poly": [(553, 300), (575, 292), (660, 300), (668, 296), (680, 305), (742, 340), (778, 562), (760, 580), (692, 592), (585, 597), (578, 590)],
        "depth": 0.66,
    },
    {
        "id": "back",
        "poly": [(1512, 343), (1522, 340), (1636, 399), (1638, 410), (1561, 584), (1548, 585), (1440, 526), (1437, 514)],
        "depth": 0.62,
    },
    {
        "id": "dragon",
        "poly": [(1112, 312), (1265, 280), (1285, 272), (1300, 280), (1430, 248), (1443, 256), (1404, 776), (1392, 782), (1066, 712), (1062, 700)],
        "depth": 0.9,
    },
]
CARD_PAD = 6  # px of halo kept around each card outline (feathered)

# Structures (painting px) with a fixed depth; drawn in order, later wins.
STRUCTURES = [
    ("far islands", [(1150, 62), (1345, 62), (1345, 245), (1150, 245)], 0.05),
    ("far islet R", [(1400, 108), (1492, 108), (1492, 212), (1400, 212)], 0.05),
    ("far islet C", [(798, 505), (912, 505), (912, 625), (798, 625)], 0.08),
    ("left pillar", [(500, 0), (608, 0), (608, 115), (600, 300), (596, 560), (602, 690), (452, 690), (460, 560), (468, 300), (494, 110)], 0.42),
    ("left beam", [(500, 0), (796, 0), (796, 112), (716, 112), (702, 70), (662, 44), (628, 74), (608, 116)], 0.42),
    ("left arch R", [(712, 0), (796, 0), (791, 300), (787, 632), (720, 642), (716, 300)], 0.42),
    ("ruin L", [(628, 606), (708, 606), (708, 690), (628, 690)], 0.34),
    ("right beam", [(1468, 192), (1500, 160), (1560, 148), (1640, 158), (1672, 168), (1672, 216), (1600, 210), (1574, 200), (1546, 216), (1522, 252), (1502, 332), (1460, 342), (1454, 250)], 0.42),
    ("right pillar", [(1574, 168), (1672, 168), (1672, 702), (1578, 702), (1598, 560)], 0.42),
    ("ruin R", [(1428, 556), (1494, 556), (1494, 652), (1428, 652)], 0.36),
    ("ruin R2", [(1536, 626), (1672, 616), (1672, 722), (1536, 722)], 0.46),
]
# Ground of the island (dais, flagstones, rocks): depth ramps from the horizon to the camera.
GROUND = [(330, 690), (420, 650), (560, 660), (620, 640), (860, 655), (1100, 640), (1450, 640), (1520, 612), (1672, 600), (1672, 941), (150, 941), (200, 840), (262, 760)]
LEDGES = [
    ("ledge left", [(250, 650), (520, 640), (600, 700), (660, 941), (150, 941), (200, 840)], 0.95),
    ("ledge right", [(1180, 820), (1430, 790), (1672, 740), (1672, 941), (1180, 941)], 0.95),
]
HORIZON_Y, GROUND_FAR, GROUND_NEAR = 640, 0.32, 0.9
CRYSTAL = {"center": (1000, 360), "axes": (262, 292), "top": 96, "depth": 0.5}  # crystal + rune ring zone

# Additive glow spots drawn over the scene (painting px): centre, radii, colour, strength.
GLOWS = [
    ("crystal", (1000, 360), (170, 290), "#5FF6FF", 0.13),
    ("dais", (1000, 668), (190, 46), "#59E8FF", 0.2),
    ("crystal tip", (1000, 620), (60, 40), "#B9FFFF", 0.22),
]


def poly_mask(points, shape=(H, W)):
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [np.array(points, np.int32)], 255)
    return m


def ellipse_mask(center, axes, shape=(H, W)):
    m = np.zeros(shape, np.uint8)
    cv2.ellipse(m, center, axes, 0, 0, 360, 255, -1)
    return m


def save_webp(img, path, lossless=False, quality=90):
    img.save(path, "WEBP", lossless=lossless, quality=100 if lossless else quality, method=6)
    return os.path.getsize(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=DEFAULT_SRC)
    ap.add_argument("--debug", default=None)
    args = ap.parse_args()

    src = np.array(Image.open(args.src).convert("RGB"))
    assert src.shape[:2] == (H, W), f"expected {W}x{H}, got {src.shape[1]}x{src.shape[0]}"
    bgr = cv2.cvtColor(src, cv2.COLOR_RGB2BGR)
    os.makedirs(OUT, exist_ok=True)

    # --- cards: feathered cut-outs + union mask --------------------------------------------
    cards_union = np.zeros((H, W), np.uint8)
    layout = []
    total = 0
    for card in CARDS:
        core = poly_mask(card["poly"])
        halo = cv2.dilate(core, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * CARD_PAD + 1,) * 2))
        alpha = cv2.GaussianBlur(halo, (0, 0), CARD_PAD * 0.45)
        alpha = np.maximum(alpha, core)
        cards_union = np.maximum(cards_union, halo)
        ys, xs = np.nonzero(alpha > 2)
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
        rgba = np.dstack([src[y0:y1, x0:x1], alpha[y0:y1, x0:x1]])
        total += save_webp(Image.fromarray(rgba, "RGBA"), os.path.join(OUT, f"card-{card['id']}.webp"), lossless=True)
        layout.append((card["id"], (x0, y0, x1, y1), card["depth"]))

    # --- scene: inpaint behind the cards (a band wide enough for float + parallax) ---------
    hole = cv2.dilate(cards_union, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    scene = cv2.inpaint(bgr, hole, 12, cv2.INPAINT_TELEA)
    scene_rgb = cv2.cvtColor(scene, cv2.COLOR_BGR2RGB)
    total += save_webp(Image.fromarray(scene_rgb), os.path.join(OUT, "scene.webp"), quality=92)

    hsv = cv2.cvtColor(scene, cv2.COLOR_BGR2HSV_FULL).astype(np.float32)
    hue = hsv[..., 0] * 360 / 256
    sat, val = hsv[..., 1] / 255, hsv[..., 2] / 255

    # --- crystal + rune ring: teal crystal, gilded runestones, grey chain inside the ring zone
    zone = ellipse_mask(CRYSTAL["center"], CRYSTAL["axes"]) > 0
    zone[: CRYSTAL["top"]] = False
    teal = (hue > 150) & (hue < 200) & (val > 0.55) & (sat > 0.25)
    gilded = (hue > 15) & (hue < 65) & (val > 0.45) & (sat > 0.3)
    stone = (sat < 0.28) & (val > 0.45)
    crystal = ((teal | gilded | stone) & zone).astype(np.uint8) * 255
    crystal = cv2.morphologyEx(crystal, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    crystal = cv2.morphologyEx(crystal, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))

    # --- depth ------------------------------------------------------------------------------
    yy = np.arange(H, dtype=np.float32)[:, None].repeat(W, 1)
    t = np.clip((yy - HORIZON_Y) / (H - HORIZON_Y), 0, 1)
    ramp = GROUND_FAR + (GROUND_NEAR - GROUND_FAR) * (t * t * (3 - 2 * t))
    depth = np.zeros((H, W), np.float32)
    ground = poly_mask(GROUND) > 0
    depth[ground] = ramp[ground]
    island = ground.copy()
    for _, poly, d in STRUCTURES:
        m = poly_mask(poly) > 0
        depth[m] = d
        island |= m
    depth[crystal > 0] = CRYSTAL["depth"]
    island |= crystal > 0
    depth = cv2.GaussianBlur(depth, (0, 0), 2.5)
    # ledges continue the ground: blend them in softly (no shear line across the flagstones)
    for _, poly, d in LEDGES:
        m = poly_mask(poly)
        island |= m > 0
        soft = cv2.GaussianBlur(m.astype(np.float32) / 255, (0, 0), 22) * (m > 0)
        depth = np.maximum(depth, d * soft + depth * (1 - soft))

    # --- emissive (bright saturated teal / blue / magenta; gold trim excluded) -------------
    gold = (hue > 15) & (hue < 65)
    emissive = np.clip((val - 0.62) / 0.3, 0, 1) * np.clip((sat - 0.3) / 0.3, 0, 1) * (~gold)
    emissive = cv2.GaussianBlur(emissive.astype(np.float32), (0, 0), 1.5)

    # --- sky flow (nebula / aurora; not the islands, eased off near every silhouette) -------
    sky = (~island).astype(np.uint8) * 255
    sky = cv2.erode(sky, np.ones((9, 9), np.uint8))
    sky = cv2.GaussianBlur(sky, (0, 0), 5).astype(np.float32) / 255

    aux = np.dstack([depth, emissive, sky])
    aux = cv2.resize(aux, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    aux8 = np.clip(aux * 255 + 0.5, 0, 255).astype(np.uint8)
    total += save_webp(Image.fromarray(aux8, "RGB"), os.path.join(OUT, "maps.webp"), lossless=True)

    # --- layout TS ----------------------------------------------------------------------------
    rows = "\n".join(f"  {{ id: '{cid}', rect: [{x0}, {y0}, {x1}, {y1}], depth: {d} }}," for cid, (x0, y0, x1, y1), d in layout)
    glows = "\n".join(f"  {{ id: '{gid}', center: [{c[0]}, {c[1]}], radius: [{r[0]}, {r[1]}], color: '{col}', strength: {s} }}," for gid, c, r, col, s in GLOWS)
    ts = f"""/**
 * GENERATED by tools/blender/menu/split_painting.py — do not edit by hand.
 * Layout of the painted menu backdrop in painting px (origin top-left). Cards: rect = [x0, y0,
 * x1, y1] of the cut-out, depth = parallax depth (0 sky .. 1 nearest ledge), drawn in this order.
 */
export const PAINTED_SIZE = [{W}, {H}] as const;

export type PaintedCardId = {' | '.join(f"'{c['id']}'" for c in CARDS)};

export interface PaintedCard {{
  id: PaintedCardId;
  rect: readonly [number, number, number, number];
  depth: number;
}}

export const PAINTED_CARDS: readonly PaintedCard[] = [
{rows}
];

export interface PaintedGlow {{
  id: string;
  center: readonly [number, number];
  radius: readonly [number, number];
  color: string;
  strength: number;
}}

export const PAINTED_GLOWS: readonly PaintedGlow[] = [
{glows}
];
"""
    with open(LAYOUT_TS, "w", encoding="utf-8", newline="\n") as f:
        f.write(ts)

    print(f"[split] wrote {len(CARDS) + 2} textures, {total / 1024:.0f} KiB on disk")
    for cid, rect, d in layout:
        print(f"[split] card {cid}: rect {rect} depth {d}")

    if args.debug:
        os.makedirs(args.debug, exist_ok=True)
        Image.fromarray((depth * 255).astype(np.uint8)).save(os.path.join(args.debug, "depth.png"))
        Image.fromarray((emissive * 255).astype(np.uint8)).save(os.path.join(args.debug, "emissive.png"))
        Image.fromarray((sky * 255).astype(np.uint8)).save(os.path.join(args.debug, "sky.png"))
        over = src.copy()
        over[~island] = (over[~island] * 0.35).astype(np.uint8)
        Image.fromarray(over).save(os.path.join(args.debug, "island.png"))
        Image.fromarray(scene_rgb).save(os.path.join(args.debug, "scene.png"))


if __name__ == "__main__":
    main()
