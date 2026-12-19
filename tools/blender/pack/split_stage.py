"""Split the clean painted pack-opening plate into 2.5D layers for the WebGL pack stage (WP-ASSET-MENU-PACK).

Plain Python (Pillow + OpenCV + NumPy), not Blender. The plate is pack-opening.png regenerated
without the cards, the tome, the burst, the ribbons and the UI (artgen menu-pack, prompt
`stage_plate_v1.txt`). Writes into `src/assets/models/pack/painted/`:

  scene.webp     the clean plate (also the low-tier / no-WebGL fallback of the pack screen)
  maps.webp      lossless, half size: R = stage mask (platform, pedestals, front ledges),
                 G = floating-rock mask, B = emissive mask (gold runes, teal disc and crystals,
                 violet crystals)
  skyfill.webp   quarter size: the nebula continued behind the stage and the rocks (only seen
                 at the edges when the layers part under the camera's parallax / dolly)

and `src/scene/backdrops/pack/paintedStageLayout.ts` (generated: plate size, rune-disc centre).

Masks are authored outlines refined by GrabCut in a band around them, then grown a little:
a sliver of sky that moves with the stone is invisible, a hole in the stone is not.

Usage:  python tools/blender/pack/split_stage.py [--src <plate.png>] [--debug <dir>]
"""

import argparse
import os

import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(ROOT, "src", "assets", "models", "pack", "painted")
LAYOUT_TS = os.path.join(ROOT, "src", "scene", "backdrops", "pack", "paintedStageLayout.ts")
DEFAULT_SRC = os.path.normpath(os.path.join(ROOT, "..", "..", "remake-design", "artgen", "menu-pack", "raw", "stage_plate_v1b.png"))

W, H = 1672, 941
DISC = (835, 762)  # centre of the teal rune disc (the tome stands here)
DISC_RADII = (152, 29)  # its ellipse (px)

# Platform with its pedestals, the column, the front pillars and the ledges in the corners.
STAGE = [
    (82, 941), (82, 893), (168, 890), (168, 790), (200, 738), (215, 735), (252, 760), (252, 688), (272, 684), (272, 664),
    (282, 650), (306, 610), (332, 645), (344, 664), (366, 686), (370, 716), (470, 695), (600, 686), (700, 681), (835, 678),
    (1000, 681), (1100, 686), (1200, 697), (1273, 700), (1276, 685), (1290, 670), (1303, 686), (1303, 700), (1322, 704),
    (1338, 622), (1334, 600), (1386, 593), (1428, 603), (1413, 626), (1413, 700), (1420, 724), (1463, 725), (1500, 768),
    (1504, 900), (1560, 902), (1560, 941),
]

# Floating rocks and crystals (far layer).
ROCKS = [
    [(268, 40), (300, 26), (336, 48), (322, 102), (300, 126), (276, 96)],  # top-left crystal
    [(1603, 160), (1622, 142), (1642, 165), (1628, 210), (1610, 196)],  # top-right crystal
    [(55, 485), (76, 474), (84, 488), (78, 528), (60, 512)],  # small crystal, left
    [(72, 590), (150, 578), (214, 596), (208, 642), (170, 690), (140, 702), (100, 650), (78, 618)],  # upper island, left
    [(0, 703), (60, 690), (150, 688), (208, 698), (204, 746), (150, 800), (74, 852), (40, 812), (0, 760)],  # lower island, left
    [(140, 828), (160, 822), (166, 846), (152, 870), (142, 852)],  # tiny crystal, left
    [(398, 628), (440, 620), (458, 632), (446, 664), (430, 678), (412, 656)],  # small rock, left
    [(1143, 643), (1200, 638), (1250, 648), (1236, 690), (1210, 700), (1174, 700), (1158, 686)],  # rock behind the rim, right
    [(1436, 652), (1500, 645), (1588, 656), (1580, 700), (1536, 748), (1500, 752), (1470, 700)],  # mid island, right
    [(1564, 548), (1616, 540), (1668, 556), (1660, 622), (1634, 664), (1604, 652), (1580, 610)],  # upper island, right
    [(1592, 712), (1612, 702), (1650, 720), (1656, 752), (1628, 788), (1606, 760)],  # crystals, far right
    [(1537, 772), (1566, 750), (1592, 790), (1580, 838), (1558, 866), (1540, 830)],  # violet crystal, right
]

BAND = 10  # px around an outline that GrabCut may move it within
GROW = 2  # px added to every refined mask


def poly_mask(polys):
    m = np.zeros((H, W), np.uint8)
    for p in polys:
        cv2.fillPoly(m, [np.array(p, np.int32)], 255)
    return m


def refine(img_bgr, rough):
    """GrabCut inside a band around the authored outline (sure fg / bg elsewhere)."""
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * BAND + 1, 2 * BAND + 1))
    inner = cv2.erode(rough, k)
    outer = cv2.dilate(rough, k)
    gc = np.full((H, W), cv2.GC_BGD, np.uint8)
    gc[outer > 0] = cv2.GC_PR_BGD
    gc[rough > 0] = cv2.GC_PR_FGD
    gc[inner > 0] = cv2.GC_FGD
    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.grabCut(img_bgr, gc, None, bgd, fgd, 5, cv2.GC_INIT_WITH_MASK)
    m = np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    # keep the components that touch the authored core (drops stray specks of sky)
    n, lab = cv2.connectedComponents(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        comp = lab == i
        if (inner[comp] > 0).any():
            keep[comp] = 255
    keep = cv2.morphologyEx(keep, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    keep = cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * GROW + 1, 2 * GROW + 1)))
    # never cut into the authored outline (GrabCut drops some sky-lit stone on the back rim)
    keep = np.maximum(keep, cv2.erode(rough, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))))
    return cv2.GaussianBlur(keep, (0, 0), 1.2)


def emissive_mask(img_rgb, within):
    hsv = cv2.cvtColor(img_rgb, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
    h, s, v = hsv[..., 0] * 360 / 255, hsv[..., 1] / 255, hsv[..., 2] / 255
    gold = ((h > 25) & (h < 62) & (s > 0.35) & (v > 0.55)).astype(np.float32)
    teal = ((h > 165) & (h < 205) & (s > 0.35) & (v > 0.5)).astype(np.float32)
    violet = ((h > 262) & (h < 300) & (s > 0.35) & (v > 0.62)).astype(np.float32)
    m = np.maximum(np.maximum(gold * np.clip((v - 0.55) / 0.3, 0, 1), teal * np.clip((v - 0.5) / 0.35, 0, 1)), violet * 0.8)
    m = cv2.GaussianBlur(m, (0, 0), 1.5) * (within / 255.0)
    return np.clip(m * 1.2, 0, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=DEFAULT_SRC)
    ap.add_argument("--debug", default=None)
    args = ap.parse_args()

    img = np.array(Image.open(args.src).convert("RGB").resize((W, H), Image.LANCZOS))
    bgr = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)

    stage = refine(bgr, poly_mask([STAGE]))
    rocks = refine(bgr, poly_mask(ROCKS))
    rocks = (rocks.astype(np.float32) * (1 - stage / 255.0)).astype(np.uint8)
    either = np.maximum(stage, rocks)
    emissive = emissive_mask(img, cv2.dilate(either, np.ones((5, 5), np.uint8)).astype(np.float32))

    # nebula behind the stage and the rocks, at quarter size (only ever seen at layer edges)
    q = (W // 4, H // 4)
    small = cv2.resize(bgr, q, interpolation=cv2.INTER_AREA)
    hole = cv2.resize(cv2.dilate(either, np.ones((17, 17), np.uint8)), q, interpolation=cv2.INTER_AREA)
    hole = (hole > 8).astype(np.uint8) * 255
    fill = cv2.inpaint(small, hole, 9, cv2.INPAINT_TELEA)
    fill = np.where(hole[..., None] > 0, cv2.GaussianBlur(fill, (0, 0), 3), fill)

    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(img).save(os.path.join(OUT, "scene.webp"), quality=92, method=6)
    half = (W // 2, H // 2 + 1)
    maps = np.dstack([cv2.resize(stage, half, interpolation=cv2.INTER_AREA), cv2.resize(rocks, half, interpolation=cv2.INTER_AREA), cv2.resize((emissive * 255).astype(np.uint8), half, interpolation=cv2.INTER_AREA)])
    Image.fromarray(maps).save(os.path.join(OUT, "maps.webp"), lossless=True, method=6)
    Image.fromarray(cv2.cvtColor(fill, cv2.COLOR_BGR2RGB)).save(os.path.join(OUT, "skyfill.webp"), quality=85, method=6)

    with open(LAYOUT_TS, "w", encoding="utf-8", newline="\n") as f:
        f.write("// Generated by tools/blender/pack/split_stage.py - do not edit.\n")
        f.write("/** Size (px) of the painted pack-stage plate. */\n")
        f.write(f"export const STAGE_PLATE_SIZE = [{W}, {H}] as const;\n")
        f.write("/** Centre and radii (plate px) of the painted rune disc the tome stands on. */\n")
        f.write(f"export const STAGE_DISC = {{ center: [{DISC[0]}, {DISC[1]}], radii: [{DISC_RADII[0]}, {DISC_RADII[1]}] }} as const;\n")

    if args.debug:
        os.makedirs(args.debug, exist_ok=True)
        over = img.astype(np.float32).copy()
        over[..., 0] = np.clip(over[..., 0] + stage * 0.5, 0, 255)
        over[..., 1] = np.clip(over[..., 1] + rocks * 0.5, 0, 255)
        Image.fromarray(over.astype(np.uint8)).save(os.path.join(args.debug, "stage-masks.png"))
        Image.fromarray((emissive * 255).astype(np.uint8)).save(os.path.join(args.debug, "stage-emissive.png"))
        Image.fromarray(cv2.cvtColor(fill, cv2.COLOR_BGR2RGB)).save(os.path.join(args.debug, "stage-skyfill.png"))
    for n in ("scene.webp", "maps.webp", "skyfill.webp"):
        print(n, os.path.getsize(os.path.join(OUT, n)))


if __name__ == "__main__":
    main()
