"""Contact sheets for the round art window (WP-CARDART, getCardArtFocus).

    python tools/cardart/qa_sheet.py [--mode qa|review|contact] [--out DIR] [--only name,name] [--cols N]

Reads the shipped 512 px variants (src/assets/images/card-art/512) and the focus table in
src/lib/cardArtFocus.ts, and renders, per art:

  qa (default)  the full art with the window circle, next to the token as the game draws it
                (same maths as the art shader: zoom, clamped centre, circular mask, vignette
                and rim bevel), with the attack/health gem positions marked.
  review        a larger full art with the window, the 86 % "safe" circle (inside the rim
                bevel), the gem zones and a 0.1 grid on the edges, for choosing focus values.
  contact       every art as a token at match size (window 150 px: a token is ~180-205 px wide
                at 1920x1080, ARCHITECTURE layout), 48 per sheet, to remake-design/screens/cardart.

Focus values are in image coordinates (x right, y DOWN from the top edge, 0..1) plus a zoom
`scale` >= 1; getCardArtFocus converts y to texture UV (y up) for the shader.
Only Pillow and numpy are needed. Output: PNG sheets, 35 arts per sheet.
"""

from __future__ import annotations

import argparse
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

REPO = Path(__file__).resolve().parents[2]
ART_DIR = REPO / "src" / "assets" / "images" / "card-art" / "512"
FOCUS_TS = REPO / "src" / "lib" / "cardArtFocus.ts"
DEFAULT_OUT = REPO.parent / "remake-design" / "qa" / "cardart"
if not (REPO.parent / "remake-design").exists():
    DEFAULT_OUT = REPO.parents[1] / "remake-design" / "qa" / "cardart"

# Not shown in a round window (keep in sync with NO_ROUND_WINDOW in cardArtFocus.ts).
NO_ROUND_WINDOW = {"basic_pack", "premium_pack", "card-back"}

# Shader constants (src/scene/materials/artMaterial.ts).
VIGNETTE = 0.28
BEVEL = 0.35
SAFE = 0.86  # bevel starts here (fraction of the window radius)
# Attack / health gems on the token rim (battlefield.png): centre angle from 12 o'clock and
# radius, as fractions of the window radius.
GEMS = ((-135.0, 1.0, 0.27, (255, 170, 43)), (135.0, 1.0, 0.27, (226, 50, 78)))

ENTRY_RE = re.compile(r"""^\s*['"]?([a-z0-9_-]+)['"]?\s*:\s*(?:\[\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\]|(C)\b)""", re.M)


def load_focus() -> dict[str, tuple[float, float, float]]:
    """Entries of CARD_ART_FOCUS_TABLE (`'name': [x, y, scale]` or `'name': C` = centred)."""
    if not FOCUS_TS.exists():
        return {}
    text = FOCUS_TS.read_text(encoding="utf-8")
    start = text.find("CARD_ART_FOCUS_TABLE")
    out = {}
    for m in ENTRY_RE.finditer(text, start if start >= 0 else 0):
        out[m[1]] = (0.5, 0.5, 1.0) if m[5] else (float(m[2]), float(m[3]), float(m[4]))
    return out


def window(focus: tuple[float, float, float]) -> tuple[float, float, float]:
    """(cx, cy, half) of the art window in image coordinates, exactly like the shader."""
    x, y, scale = focus
    zoom = max(scale, 1.0)
    half = 0.5 / zoom
    return min(max(x, half), 1 - half), min(max(y, half), 1 - half), half


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def token_preview(img: Image.Image, focus: tuple[float, float, float], size: int, bg=(18, 15, 46)) -> Image.Image:
    cx, cy, half = window(focus)
    w, h = img.size
    box = ((cx - half) * w, (cy - half) * h, (cx + half) * w, (cy + half) * h)
    crop = img.crop(tuple(int(round(v)) for v in box)).resize((size, size), Image.LANCZOS)
    a = np.asarray(crop.convert("RGB"), dtype=np.float32) / 255.0
    yy, xx = np.mgrid[0:size, 0:size]
    r = np.hypot(xx + 0.5 - size / 2, yy + 0.5 - size / 2) / (size / 2)
    shade = (1 - VIGNETTE * smoothstep(0.45, 1.0, r)) * (1 - BEVEL * smoothstep(SAFE, 1.0, r))
    a = a * shade[..., None]
    out = np.empty_like(a)
    out[:] = np.array(bg, dtype=np.float32) / 255.0
    inside = r <= 1.0
    out[inside] = a[inside]
    tok = Image.fromarray((out * 255).round().astype(np.uint8))
    d = ImageDraw.Draw(tok)
    d.ellipse((1, 1, size - 2, size - 2), outline=(232, 182, 74), width=max(2, size // 60))
    for ang, rad, gr, col in GEMS:
        gx = size / 2 + math.sin(math.radians(ang)) * rad * size / 2
        gy = size / 2 - math.cos(math.radians(ang)) * rad * size / 2
        g = gr * size / 2
        d.ellipse((gx - g, gy - g, gx + g, gy + g), fill=col, outline=(40, 20, 10), width=2)
    return tok


def overlay(img: Image.Image, focus: tuple[float, float, float], size: int, *, review: bool) -> Image.Image:
    base = img.convert("RGB").resize((size, size), Image.LANCZOS)
    cx, cy, half = window(focus)
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    # Darken outside the window.
    mask = Image.new("L", (size, size), 150)
    ImageDraw.Draw(mask).ellipse(((cx - half) * size, (cy - half) * size, (cx + half) * size, (cy + half) * size), fill=0)
    shade = Image.new("RGBA", (size, size), (10, 8, 30, 255))
    base = Image.composite(shade, base.convert("RGBA"), mask)
    R = half * size
    X, Y = cx * size, cy * size
    d.ellipse((X - R, Y - R, X + R, Y + R), outline=(46, 230, 214, 255), width=2)
    if review:
        s = R * SAFE
        d.ellipse((X - s, Y - s, X + s, Y + s), outline=(255, 255, 255, 140), width=1)
        for ang, rad, gr, col in GEMS:
            gx = X + math.sin(math.radians(ang)) * rad * R
            gy = Y - math.cos(math.radians(ang)) * rad * R
            g = gr * R
            d.ellipse((gx - g, gy - g, gx + g, gy + g), outline=col + (230,), width=2)
        font = ImageFont.load_default()
        for i in range(1, 10):
            p = i * size / 10
            ln = 9 if i % 2 == 0 else 5
            for line in (((p, 0), (p, ln)), ((p, size - ln), (p, size)), ((0, p), (ln, p)), ((size - ln, p), (size, p))):
                d.line(line, fill=(255, 225, 77, 255), width=1)
            if i % 2 == 0:
                d.text((p - 3, ln + 1), str(i), fill=(255, 225, 77, 255), font=font)
                d.text((ln + 2, p - 5), str(i), fill=(255, 225, 77, 255), font=font)
        d.line(((X - 5, Y), (X + 5, Y)), fill=(46, 230, 214, 255))
        d.line(((X, Y - 5), (X, Y + 5)), fill=(46, 230, 214, 255))
    return Image.alpha_composite(base, layer).convert("RGB")


def font(size: int) -> ImageFont.ImageFont:
    for name in ("segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


MATCH_WINDOW = 150  # px, art window of a token at 1920x1080 (token ~195 px, window ~0.77 of it)


def render(names: list[str], focus: dict, mode: str, out_dir: Path, cols: int, per_sheet: int) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    review = mode == "review"
    contact = mode == "contact"
    art = 300 if review else MATCH_WINDOW if contact else 190
    cell_w = art if (review or contact) else art * 2 + 8
    label_h = 34
    pad = 10
    label_font = font(14)
    small = font(12)
    paths = []
    for sheet_index in range(0, len(names), per_sheet):
        chunk = names[sheet_index : sheet_index + per_sheet]
        rows = math.ceil(len(chunk) / cols)
        W = pad + cols * (cell_w + pad)
        H = pad + rows * (art + label_h + pad) + 26
        sheet = Image.new("RGB", (W, H), (18, 15, 46))
        d = ImageDraw.Draw(sheet)
        n = sheet_index // per_sheet + 1
        total = math.ceil(len(names) / per_sheet)
        d.text((pad, 6), f"Mysteria card-art round window - {mode} sheet {n}/{total} - focus from src/lib/cardArtFocus.ts", fill=(255, 233, 168), font=label_font)
        for i, name in enumerate(chunk):
            r, c = divmod(i, cols)
            x0 = pad + c * (cell_w + pad)
            y0 = 26 + pad + r * (art + label_h + pad)
            img = Image.open(ART_DIR / f"{name}.webp")
            f = focus.get(name, (0.5, 0.5, 1.0))
            if contact:
                sheet.paste(token_preview(img, f, art), (x0, y0))
            else:
                sheet.paste(overlay(img, f, art, review=review), (x0, y0))
            if not review and not contact:
                sheet.paste(token_preview(img, f, art), (x0 + art + 8, y0))
            tag = "" if name in focus else "  (NO ENTRY)"
            d.text((x0, y0 + art + 2), f"{name}{tag}", fill=(230, 233, 245), font=label_font)
            d.text((x0, y0 + art + 18), f"x {f[0]:.2f}  y {f[1]:.2f}  scale {f[2]:.2f}", fill=(174, 182, 214), font=small)
        path = out_dir / f"{mode}-{n:02d}.png"
        sheet.save(path, optimize=True)
        paths.append(path)
    return paths


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=("qa", "review", "contact"), default="qa")
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--only", default="")
    ap.add_argument("--cols", type=int, default=0)
    ap.add_argument("--per-sheet", type=int, default=0)
    args = ap.parse_args()
    names = sorted(p.stem for p in ART_DIR.glob("*.webp") if p.stem not in NO_ROUND_WINDOW)
    if args.only:
        wanted = [n.strip() for n in args.only.split(",") if n.strip()]
        names = [n for n in wanted if (ART_DIR / f"{n}.webp").exists()]
    focus = load_focus()
    cols = args.cols or {"review": 5, "contact": 8}.get(args.mode, 4)
    per_sheet = args.per_sheet or (cols * {"review": 4, "contact": 6}.get(args.mode, 6))
    out = args.out or (DEFAULT_OUT.parents[1] / "screens" / "cardart" if args.mode == "contact" else DEFAULT_OUT)
    for p in render(names, focus, args.mode, out, cols, per_sheet):
        print(p)
    reviewed = sum(1 for n in names if n in focus)
    print(f"{len(names)} arts, {reviewed} with a focus entry, {len(names) - reviewed} without (shown centred, marked NO ENTRY)")


if __name__ == "__main__":
    main()
