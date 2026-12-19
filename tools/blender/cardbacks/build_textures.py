"""Builds the shipped card-back textures from the generated paintings (WP-ASSET-CARDBACKS).

Input:  the chosen raw paintings in remake-design/artgen/cardbacks/raw/<slug>_<version>.png
        (generated with gpt-image-2 per TEAM-RULES §5; prompts next to them).
Output: src/assets/images/card-backs/<slug>/albedo-{1024,512}.webp   (sRGB, lossy q90)
        src/assets/images/card-backs/<slug>/mask-512.webp            (linear RGBA, lossless;
        R glow, G energy channels, B deep window, A gilding - animated designs only; the masks
        are soft, so one 512 variant serves both albedo sizes)
        <artgen>/processed/<slug>_sheet.png                          (review sheet: albedo + masks)

Card aspect 5:7 (1.5 x 2.1 world units, dimensions.ts CARD): 1024 variant = 732 x 1024,
512 variant = 366 x 512. The mesh rounds the corners (radius 0.09 = 6 % of the width), so the
corners of the painting are filled with the neighbouring frame colour and the outermost line of
pixels (the generator's anti-aliased outline) is cropped away.

Deterministic. Usage:
  python tools/blender/cardbacks/build_textures.py [--artgen <dir>] [--only <slug> ...]
Needs numpy, scipy, Pillow.
"""
from __future__ import annotations

import argparse
import colorsys
import os
from dataclasses import dataclass, field
from typing import Callable

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, '..', '..', '..'))
DEFAULT_ARTGEN = os.path.normpath(os.path.join(REPO, '..', '..', 'remake-design', 'artgen', 'cardbacks'))
OUT_ROOT = os.path.join(REPO, 'src', 'assets', 'images', 'card-backs')

W1024, H1024 = 732, 1024
W512, H512 = 366, 512

Array = np.ndarray


# ----------------------------------------------------------------------------- helpers

def to_float(img: Image.Image) -> Array:
    return np.asarray(img.convert('RGB'), dtype=np.float32) / 255.0


def hsv(rgb: Array) -> tuple[Array, Array, Array]:
    """Vectorised RGB -> HSV, hue in degrees."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.max(rgb, axis=-1)
    mn = np.min(rgb, axis=-1)
    d = mx - mn
    h = np.zeros_like(mx)
    nz = d > 1e-6
    rm = nz & (mx == r)
    gm = nz & (mx == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g[rm] - b[rm]) / d[rm]) % 6.0
    h[gm] = (b[gm] - r[gm]) / d[gm] + 2.0
    h[bm] = (r[bm] - g[bm]) / d[bm] + 4.0
    h = h * 60.0
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    return h, s, mx


def hue_in(h: Array, lo: float, hi: float) -> Array:
    if lo <= hi:
        return (h >= lo) & (h <= hi)
    return (h >= lo) | (h <= hi)


def soft(mask: Array, lo: float, hi: float) -> Array:
    """Smoothstep of a scalar field."""
    t = np.clip((mask - lo) / max(hi - lo, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def blur(mask: Array, sigma: float) -> Array:
    return ndimage.gaussian_filter(mask.astype(np.float32), sigma) if sigma > 0 else mask.astype(np.float32)


def radial(shape: tuple[int, int], center: tuple[float, float]) -> Array:
    """Distance from `center` (u, v with v up) in card widths, for an image of `shape` (h, w)."""
    h, w = shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xs + 0.5) / w
    v = 1.0 - (ys + 0.5) / h
    du = (u - center[0]) * 1.5
    dv = (v - center[1]) * 2.1
    return np.sqrt(du * du + dv * dv) / 1.5


def inside_frame(shape: tuple[int, int], inset_u: float, inset_v: float) -> Array:
    h, w = shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xs + 0.5) / w
    v = (ys + 0.5) / h
    return ((u > inset_u) & (u < 1 - inset_u) & (v > inset_v) & (v < 1 - inset_v)).astype(np.float32)


def fill_from_nearest(rgb: Array, bad: Array) -> Array:
    """Replaces `bad` pixels with the colour of the nearest good pixel."""
    if not bad.any():
        return rgb
    _, (iy, ix) = ndimage.distance_transform_edt(bad, return_indices=True)
    return rgb[iy, ix]


# ----------------------------------------------------------------------------- albedo

def prepare_albedo(path: str, grade: Callable[[Array], Array] | None) -> Array:
    img = Image.open(path).convert('RGBA')
    a = np.asarray(img, dtype=np.float32) / 255.0
    rgb, alpha = a[..., :3], a[..., 3]
    h, w = alpha.shape
    # Corner pockets outside the generator's own rounded corners (black or transparent) and any
    # transparent gaps: take the colour of the nearest painted pixel.
    lum = rgb.mean(axis=-1)
    bad = alpha < 0.5
    dark = lum < 0.06
    labels, _ = ndimage.label(dark | bad)
    corner_ids = {labels[0, 0], labels[0, w - 1], labels[h - 1, 0], labels[h - 1, w - 1]} - {0}
    for cid in corner_ids:
        region = labels == cid
        if region.sum() < 0.01 * h * w:
            bad |= region
    rgb = fill_from_nearest(rgb, bad)
    # Crop the generator's outline (0.5 %) and fit 5:7.
    cx, cy = int(round(w * 0.005)), int(round(h * 0.005))
    rgb = rgb[cy:h - cy, cx:w - cx]
    out = Image.fromarray(np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGB')
    out = out.resize((W1024, H1024), Image.LANCZOS)
    res = np.asarray(out, dtype=np.float32) / 255.0
    if grade:
        res = np.clip(grade(res), 0.0, 1.0)
    return res


def save_rgb(rgb: Array, path: str, size: tuple[int, int]) -> None:
    img = Image.fromarray(np.clip(rgb * 255.0 + 0.5, 0, 255).astype(np.uint8), 'RGB')
    if img.size != size:
        img = img.resize(size, Image.LANCZOS)
        img = img.filter(ImageFilter.UnsharpMask(radius=0.8, percent=35, threshold=2))
    img.save(path, 'WEBP', quality=90, method=6)


def save_mask(mask: Array, path: str, size: tuple[int, int]) -> None:
    # Resize every channel on its own: Pillow resizes RGBA premultiplied, which would wipe the
    # data channels wherever the gilding channel (A) is zero.
    chans = [Image.fromarray(np.clip(mask[..., i] * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L') for i in range(4)]
    if chans[0].size != size:
        chans = [c.resize(size, Image.LANCZOS) for c in chans]
    img = Image.merge('RGBA', chans)
    # exact=True keeps RGB under zero alpha (the encoder would clear it otherwise).
    img.save(path, 'WEBP', lossless=True, quality=100, method=6, exact=True)


# ----------------------------------------------------------------------------- grading

def levels(gamma: float = 1.0, lift: float = 0.0, gain: float = 1.0, sat: float = 1.0) -> Callable[[Array], Array]:
    def apply(rgb: Array) -> Array:
        out = np.power(np.clip(rgb, 0, 1), gamma) * gain + lift
        if sat != 1.0:
            grey = out.mean(axis=-1, keepdims=True)
            out = grey + (out - grey) * sat
        return out
    return apply


# ----------------------------------------------------------------------------- masks

def gold_mask(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    g = hue_in(h, 20, 58) & (s > 0.35) & (v > 0.38)
    return blur(g.astype(np.float32), 0.7)


def silver_mask(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    return blur(((s < 0.22) & (v > 0.62)).astype(np.float32), 0.7)


def window_from(field_px: Array, seed_center: tuple[float, float] | None, inset: tuple[float, float], erode: int, feather: float) -> Array:
    """Deep-window mask: field pixels inside the frame, cleaned and feathered."""
    shape = field_px.shape
    m = field_px & (inside_frame(shape, *inset) > 0.5)
    m = ndimage.binary_opening(m, iterations=1)
    if erode > 0:
        m = ndimage.binary_erosion(m, iterations=erode)
    # Drop specks: keep components larger than 0.05 % of the card.
    labels, n = ndimage.label(m)
    if n:
        sizes = ndimage.sum(m, labels, range(1, n + 1))
        keep = np.isin(labels, np.nonzero(sizes > 0.0005 * m.size)[0] + 1)
        m = keep
    return blur(m.astype(np.float32), feather)


def hsv_to_rgb(h: Array, s: Array, v: Array) -> Array:
    """Inverse of `hsv` (h in degrees)."""
    h6 = (h % 360.0) / 60.0
    c = v * s
    x = c * (1.0 - np.abs(h6 % 2.0 - 1.0))
    z = np.zeros_like(h6)
    sector = np.floor(h6).astype(np.int32) % 6
    r = np.choose(sector, [c, x, z, z, x, c])
    g = np.choose(sector, [x, c, c, x, z, z])
    b = np.choose(sector, [z, z, x, c, c, x])
    m = v - c
    return np.stack([r + m, g + m, b + m], axis=-1)


def grade_seal(rgb: Array) -> Array:
    """Default back: antique (not yellow) gold like the battlefield deck, taupe stone, deep ink."""
    h, s, v = hsv(rgb)
    gold = soft(s, 0.3, 0.45) * hue_in(h, 22, 58)
    s = s * (1.0 - 0.14 * gold)
    v = v * (1.0 - 0.05 * gold)
    stone = (1.0 - gold) * soft(v, 0.35, 0.5)
    s = s + (0.24 - s) * 0.5 * stone  # #8A7466 has S 0.26
    h = np.where(stone > 0.5, h + ((22.0 - h + 180.0) % 360.0 - 180.0) * 0.5, h)
    ink = 1.0 - soft(v, 0.08, 0.3)
    v = v * (1.0 - 0.25 * ink)
    return hsv_to_rgb(h, np.clip(s, 0, 1), np.clip(v, 0, 1))


def grade_ember(rgb: Array) -> Array:
    """Common: calmer than the epic Phoenix Pyre - darker, S ~0.55, fewer hot lava highlights."""
    h, s, v = hsv(rgb)
    s = s * 0.74
    v = v * 0.86
    v = np.where(v > 0.7, 0.7 + (v - 0.7) * 0.55, v)
    return hsv_to_rgb(h, s, v)


def grade_moonstone(rgb: Array) -> Array:
    """Common: pearl / violet-grey so it separates from the ice-blue Frostglass."""
    h, s, v = hsv(rgb)
    blue = hue_in(h, 190, 250).astype(np.float32)
    h = h + 38.0 * blue  # blue → violet
    s = s * (1.0 - 0.3 * blue)
    return hsv_to_rgb(h, s, v)


@dataclass
class Design:
    version: str
    grade: Callable[[Array], Array] | None = None
    masks: Callable[[Array], Array] | None = None  # returns HxWx4 float
    notes: str = ''
    extra: dict = field(default_factory=dict)


def masks_ley_line(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    teal = hue_in(h, 160, 195) & (s > 0.25) & (v > 0.55)
    hot = (v > 0.86) & (s < 0.35) & (blur(teal.astype(np.float32), 3) > 0.25)
    glowpx = blur((teal | hot).astype(np.float32), 0.8) * soft(v, 0.5, 0.95)
    r = radial(rgb.shape[:2], (0.5, 0.5))
    centre = soft(0.40 - r, 0.0, 0.03)
    R = np.clip(glowpx * (0.35 + 0.65 * centre), 0, 1)
    G = np.clip(glowpx * 1.1, 0, 1)
    A = gold_mask(rgb) * (1 - soft(glowpx, 0.2, 0.6))
    B = np.zeros_like(R)
    return np.stack([R, G, B, A], axis=-1)


def masks_astrolabe(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    star = ((s < 0.4) & (v > 0.88)) | (hue_in(h, 195, 235) & (s > 0.3) & (s < 0.8) & (v > 0.88))
    R = blur(star.astype(np.float32), 0.9) * soft(v, 0.7, 1.0)
    gold = gold_mask(rgb)
    G = np.zeros_like(R)
    B = np.zeros_like(R)
    return np.stack([np.clip(R, 0, 1), G, B, gold * (1 - R)], axis=-1)


def masks_amethyst(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    shape = rgb.shape[:2]
    gold_px = hue_in(h, 18, 58) & (s > 0.35) & (v > 0.35)
    glowpx = (v > 0.86) & (hue_in(h, 265, 350) | (s < 0.42)) & ~gold_px
    glow = blur(glowpx.astype(np.float32), 0.9) * soft(v, 0.7, 0.98)
    r = radial(shape, ECLIPSE)
    corona = soft(0.34 - r, 0.0, 0.1) * soft(r - 0.15, 0.0, 0.02)
    crystal = hue_in(h, 255, 320) & (v > 0.8) & ~gold_px
    R = np.clip(glow * (0.2 + 0.8 * corona) + blur(crystal.astype(np.float32), 1.2) * 0.45 * (1 - corona), 0, 1)
    G = np.clip(glow * 1.2, 0, 1)
    gold = blur(gold_px.astype(np.float32), 0.7)
    field_px = (v < 0.74) & ~gold_px & ~glowpx & hue_in(h, 235, 330)
    B = window_from(field_px, (0.5, 0.5), (0.075, 0.055), 1, 1.2)
    disc = soft(0.165 - r, 0.0, 0.012)
    B = np.maximum(B * (1 - disc), disc * 0.5)
    return np.stack([R, G, B, gold * (1 - G)], axis=-1)


ECLIPSE = (0.5, 0.73)


def masks_phoenix(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    shape = rgb.shape[:2]
    flame = hue_in(h, 26, 62) & (v > 0.9) & (s > 0.2)
    white = (v > 0.95) & (s < 0.35)
    G = np.clip(blur((flame | white).astype(np.float32), 0.9) * soft(v, 0.82, 1.0) * 1.15, 0, 1)
    hubs = np.maximum.reduce([soft(0.075 - radial(shape, (0.5, 0.655)), 0, 0.03),
                              soft(0.085 - radial(shape, (0.5, 0.905)), 0, 0.03),
                              soft(0.2 - radial(shape, (0.5, 0.2)), 0, 0.08)])
    R = np.clip(G * (0.25 + 0.75 * hubs) + white * hubs, 0, 1)
    gold_px = hue_in(h, 10, 48) & (s > 0.45) & (v > 0.45) & (v < 0.93)
    A = blur(gold_px.astype(np.float32), 0.7) * (1 - G)
    field_px = (v < 0.6) & (hue_in(h, 240, 360) | hue_in(h, 0, 12)) & ~(G > 0.2)
    B = window_from(field_px, (0.5, 0.5), (0.07, 0.05), 1, 1.2)
    return np.stack([R, G, B, np.clip(A, 0, 1)], axis=-1)


def masks_crown(rgb: Array) -> Array:
    h, s, v = hsv(rgb)
    shape = rgb.shape[:2]
    gold = gold_mask(rgb)
    inner = inside_frame(shape, 0.12, 0.085)
    bright = (v > 0.93) & (s < 0.5)
    teal = hue_in(h, 165, 195) & (s > 0.35) & (v > 0.6)
    gems = (s > 0.5) & (v > 0.5) & (hue_in(h, 330, 12) | hue_in(h, 185, 300))
    R = np.clip(blur(((bright & (inner > 0.5)) | teal).astype(np.float32), 1.0) * soft(v, 0.55, 0.98)
                + blur(gems.astype(np.float32), 1) * 0.4, 0, 1)
    wisps = (hue_in(h, 170, 200) | hue_in(h, 262, 300)) & (s > 0.35) & (v > 0.5)
    G = np.clip(blur(wisps.astype(np.float32), 1.2) * 0.9, 0, 1)
    field_px = ~(gold > 0.25) & (v < 0.75) & ~gems
    B = window_from(field_px, (0.5, 0.5), (0.11, 0.08), 1, 1.4)
    A = np.clip(gold * (1 - 0.5 * R), 0, 1)
    return np.stack([R, G * B, B, A], axis=-1)


DESIGNS: dict[str, Design] = {
    # s1 = stone version following battlefield.png (the indigo v1 is kept as a spare in artgen/spare/).
    'sanctum-seal': Design('r2', grade_seal, notes='default; static'),
    'moonstone-ward': Design('v2', grade_moonstone, notes='static'),
    'frostglass-lattice': Design('v2', None, notes='static'),
    'ember-sigil': Design('v1', grade_ember, notes='static'),
    'ley-line-conduit': Design('v1', None, masks_ley_line),
    'astral-astrolabe': Design('v1', None, masks_astrolabe),
    'amethyst-eclipse': Design('v1', None, masks_amethyst),
    'phoenix-pyre': Design('v1', None, masks_phoenix),
    'crown-of-the-sanctum': Design('v2', None, masks_crown),
}


# ----------------------------------------------------------------------------- review sheet

def sheet(albedo: Array, mask: Array | None, path: str) -> None:
    tiles = [Image.fromarray((albedo * 255).astype(np.uint8), 'RGB')]
    if mask is not None:
        for c, tint in enumerate([(255, 80, 80), (80, 255, 120), (90, 140, 255), (255, 210, 90)]):
            ch = (mask[..., c] * 255).astype(np.uint8)
            t = Image.merge('RGB', [Image.fromarray((ch.astype(np.float32) * tint[i] / 255).astype(np.uint8)) for i in range(3)])
            tiles.append(t)
    w = sum(t.width // 2 for t in tiles) + 8 * (len(tiles) - 1)
    out = Image.new('RGB', (w, H1024 // 2), (18, 15, 46))
    x = 0
    for t in tiles:
        out.paste(t.resize((t.width // 2, t.height // 2), Image.LANCZOS), (x, 0))
        x += t.width // 2 + 8
    out.save(path)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--artgen', default=DEFAULT_ARTGEN)
    parser.add_argument('--only', nargs='*')
    args = parser.parse_args()
    os.makedirs(os.path.join(args.artgen, 'processed'), exist_ok=True)
    for slug, design in DESIGNS.items():
        if args.only and slug not in args.only:
            continue
        src = os.path.join(args.artgen, 'raw', f'{slug}_{design.version}.png')
        if not os.path.exists(src):
            print('MISSING', src)
            continue
        albedo = prepare_albedo(src, design.grade)
        out_dir = os.path.join(OUT_ROOT, slug)
        os.makedirs(out_dir, exist_ok=True)
        save_rgb(albedo, os.path.join(out_dir, 'albedo-1024.webp'), (W1024, H1024))
        save_rgb(albedo, os.path.join(out_dir, 'albedo-512.webp'), (W512, H512))
        mask = None
        if design.masks:
            mask = np.clip(design.masks(albedo), 0.0, 1.0)
            # The deep-window channel only weights soft effects: feather it so no hard edge shows.
            mask[..., 2] = np.clip(blur(mask[..., 2], 5.0), 0.0, 1.0)
            save_mask(mask, os.path.join(out_dir, 'mask-512.webp'), (W512, H512))
            stale = os.path.join(out_dir, 'mask-1024.webp')
            if os.path.exists(stale):
                os.remove(stale)
        sheet(albedo, mask, os.path.join(args.artgen, 'processed', f'{slug}_sheet.png'))
        sizes = {f: os.path.getsize(os.path.join(out_dir, f)) for f in sorted(os.listdir(out_dir))}
        print(slug, design.version, {k: f'{v // 1024} KB' for k, v in sizes.items()})


if __name__ == '__main__':
    main()
