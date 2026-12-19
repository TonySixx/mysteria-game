"""Cleans the generated void art into the runtime textures of the battlefield (WP-ASSET-BATTLEFIELD).

Not a Blender script: plain Python 3 + Pillow + numpy.

    python tools/blender/board/prepare_textures.py [--src D:/git/mysteria/remake-design/artgen/board]

Inputs (generated with gpt-image-2 from the reference, prompts + raw outputs kept under
remake-design/artgen/board/, TEAM-RULES §5):
- processed/void_plate_x2.png  16:9 nebula painting around a calm centre (raw/void_plate_v1.png,
                               upscaled 2x with realesr-animevideov3)
- raw/void_pano_v1.png         2:1 nebula panorama
- raw/wisps_v1.png             2x2 sheet of nebula wisps on black (additive sprites)

Outputs (src/assets/textures/board/):
- void-plate.webp   2560x1440, the backdrop plate facing the match camera
- void-dome.webp    2048x1024, seamless equirect dome behind the plate (any aspect / portrait)
- nebula-wisps.webp 1024x1024, wisp sprites for parallax layers
Saturation is pulled down ~12 % (style bible risk 8: the void must not fight the card art).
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


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def seamless_wrap(arr, band=0.12):
    """Cross-fades the left/right wrap seam with a half-rolled copy (horizontal only)."""
    h, w = arr.shape[:2]
    rolled = np.roll(arr, w // 2, axis=1)
    x = np.abs(np.linspace(-1, 1, w, dtype=np.float32))
    m = smooth((x - (1 - 2 * band)) / (2 * band))[None, :, None]
    return arr * (1 - m) + rolled * m


def calm_poles(arr, band=0.1):
    h = arr.shape[0]
    y = np.linspace(0, 1, h, dtype=np.float32)
    m = np.maximum(smooth((band - y) / band), smooth((y - (1 - band)) / band))[:, None, None]
    edge_rows = np.concatenate([arr[: int(h * 0.15)], arr[-int(h * 0.15) :]]).reshape(-1, 3)
    pole = np.percentile(edge_rows, 30, axis=0)
    return arr * (1 - m) + pole * m


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--src", default=os.path.normpath(os.path.join(REPO, "..", "..", "remake-design", "artgen", "board")))
    args = p.parse_args()
    os.makedirs(OUT, exist_ok=True)

    plate = load(os.path.join(args.src, "processed", "void_plate_x2.png"))
    plate = desaturate(resize(plate, 2560, 1440), 0.12)
    save(os.path.join(OUT, "void-plate.webp"), plate, 84)

    pano = load(os.path.join(args.src, "raw", "void_pano_v1.png"))
    pano = resize(pano, 2048, 1024)
    pano = calm_poles(seamless_wrap(pano))
    pano = desaturate(pano, 0.15) * 0.9
    save(os.path.join(OUT, "void-dome.webp"), pano, 80)

    wisps = desaturate(resize(load(os.path.join(args.src, "raw", "wisps_v1.png")), 1024, 1024), 0.08)
    wisps = np.clip((wisps - 0.02) / 0.98, 0, 1)  # true black background for additive blending
    save(os.path.join(OUT, "nebula-wisps.webp"), wisps, 85)


if __name__ == "__main__":
    main()
