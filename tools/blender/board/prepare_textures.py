"""Cleans the generated void art into the runtime textures of the battlefield (WP-ASSET-BATTLEFIELD).

Not a Blender script: plain Python 3 + Pillow + numpy.

    python tools/blender/board/prepare_textures.py [--src D:/git/mysteria/remake-design/artgen/board]

Inputs (generated with gpt-image-2 from the reference, prompts + raw outputs kept under
remake-design/artgen/board/, TEAM-RULES §5):
- processed/void_plate_x2.png  16:9 nebula painting around a calm centre (raw/void_plate_v1.png,
                               upscaled 2x with realesr-animevideov3)
- raw/wisps_v1.png             2x2 sheet of nebula wisps on black (additive sprites)

Outputs (src/assets/textures/board/), sized for the GPU texture budget (RGBA8, no mipmaps: both
are only ever magnified):
- void-plate.webp     1280x720, the screen-filling backdrop on low/medium (3.7 MB on the GPU)
- void-plate-hi.webp  2048x1152, the same plate on high (9.4 MB)
- nebula-wisps.webp   512x512, wisp sprites for parallax layers (1 MB)
Saturation stays as painted; VoidBackdrop darkens the corners and adds the stars.
"""

from __future__ import annotations

import argparse
import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(REPO, "src", "assets", "textures", "board")


def load(path):
    return np.asarray(Image.open(path).convert("RGB"), np.float32) / 255.0


def save(path, arr, quality):
    Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, "WEBP", quality=quality, method=6)
    print(path, os.path.getsize(path), "bytes")


def resize(arr, w, h):
    return np.asarray(Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((w, h), Image.LANCZOS), np.float32) / 255.0


def desaturate(arr, amount):
    lum = (arr * np.array([0.2126, 0.7152, 0.0722], np.float32)).sum(axis=2, keepdims=True)
    return arr * (1 - amount) + lum * amount


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--src", default=os.path.normpath(os.path.join(REPO, "..", "..", "remake-design", "artgen", "board")))
    args = p.parse_args()
    os.makedirs(OUT, exist_ok=True)

    plate = load(os.path.join(args.src, "processed", "void_plate_x2.png"))
    save(os.path.join(OUT, "void-plate-hi.webp"), resize(plate, 2048, 1152), 86)
    save(os.path.join(OUT, "void-plate.webp"), resize(plate, 1280, 720), 88)

    wisps = desaturate(resize(load(os.path.join(args.src, "raw", "wisps_v1.png")), 512, 512), 0.08)
    wisps = np.clip((wisps - 0.02) / 0.98, 0, 1)  # true black background for additive blending
    save(os.path.join(OUT, "nebula-wisps.webp"), wisps, 85)


if __name__ == "__main__":
    main()
