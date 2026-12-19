"""Small numpy painting toolkit for the board textures (no scipy/PIL: runs in Blender's Python).

All images are float32 arrays, shape (H, W) or (H, W, 3), values in sRGB 0..1 unless noted.
Row 0 is the TOP of the image (back of the board); `to_blender_pixels` flips for bpy.
"""

from __future__ import annotations

import math

import numpy as np


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def value_noise(shape, cells, rng: np.random.Generator) -> np.ndarray:
    """Smooth value noise in [0, 1]; `cells` = (cells_y, cells_x) lattice size."""
    h, w = shape
    cy, cx = cells
    grid = rng.random((cy + 3, cx + 3)).astype(np.float32)
    ys = np.linspace(0, cy, h, endpoint=False, dtype=np.float32) + 1.0
    xs = np.linspace(0, cx, w, endpoint=False, dtype=np.float32) + 1.0
    y0 = np.floor(ys).astype(int)
    x0 = np.floor(xs).astype(int)
    fy = ys - y0
    fx = xs - x0
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    g00 = grid[y0][:, x0]
    g01 = grid[y0][:, x0 + 1]
    g10 = grid[y0 + 1][:, x0]
    g11 = grid[y0 + 1][:, x0 + 1]
    top = g00 + (g01 - g00) * fx[None, :]
    bot = g10 + (g11 - g10) * fx[None, :]
    return top + (bot - top) * fy[:, None]


def fbm(shape, base_cells, octaves, rng, gain=0.5, aspect=1.0):
    """Fractal value noise in ~[0, 1]. `aspect` = width / height of a lattice cell (strokes)."""
    h, w = shape
    total = np.zeros(shape, np.float32)
    amp = 1.0
    norm = 0.0
    cy = base_cells
    for _ in range(octaves):
        cx = max(1, int(round(cy * (w / h) / aspect)))
        total += value_noise(shape, (cy, cx), rng) * amp
        norm += amp
        amp *= gain
        cy *= 2
    return total / norm


def gaussian_kernel(sigma: float) -> np.ndarray:
    r = max(1, int(math.ceil(sigma * 3)))
    x = np.arange(-r, r + 1, dtype=np.float32)
    k = np.exp(-(x * x) / (2 * sigma * sigma))
    return k / k.sum()


def blur(img: np.ndarray, sigma: float) -> np.ndarray:
    """Separable gaussian blur (edge clamp). Works on (H, W) or (H, W, C)."""
    if sigma <= 0:
        return img
    k = gaussian_kernel(sigma)
    r = len(k) // 2
    out = img.astype(np.float32)
    for axis in (0, 1):
        pad = [(0, 0)] * out.ndim
        pad[axis] = (r, r)
        p = np.pad(out, pad, mode="edge")
        acc = np.zeros_like(out)
        for i, kv in enumerate(k):
            sl = [slice(None)] * out.ndim
            sl[axis] = slice(i, i + out.shape[axis])
            acc += p[tuple(sl)] * kv
        out = acc
    return out


def blur_fast(img: np.ndarray, sigma: float) -> np.ndarray:
    """Large blurs: downsample, blur, upsample (bilinear)."""
    if sigma < 6:
        return blur(img, sigma)
    f = int(sigma // 3)
    h, w = img.shape[:2]
    small = img[::f, ::f]
    small = blur(small, sigma / f)
    return resize_bilinear(small, h, w)


def resize_bilinear(img: np.ndarray, h: int, w: int) -> np.ndarray:
    sh, sw = img.shape[:2]
    ys = (np.arange(h, dtype=np.float32) + 0.5) * sh / h - 0.5
    xs = (np.arange(w, dtype=np.float32) + 0.5) * sw / w - 0.5
    y0 = np.clip(np.floor(ys).astype(int), 0, sh - 1)
    x0 = np.clip(np.floor(xs).astype(int), 0, sw - 1)
    y1 = np.clip(y0 + 1, 0, sh - 1)
    x1 = np.clip(x0 + 1, 0, sw - 1)
    fy = np.clip(ys - y0, 0, 1)
    fx = np.clip(xs - x0, 0, 1)
    if img.ndim == 3:
        fy = fy[:, None, None]
        fx = fx[None, :, None]
    else:
        fy = fy[:, None]
        fx = fx[None, :]
    a = img[y0][:, x0]
    b = img[y0][:, x1]
    c = img[y1][:, x0]
    d = img[y1][:, x1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def sample_tiled(tex: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Bilinear sample of a tileable texture with wrap-around (u, v in texture repeats)."""
    th, tw = tex.shape[:2]
    x = (u % 1.0) * tw - 0.5
    y = (v % 1.0) * th - 0.5
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    fx = (x - x0)[..., None] if tex.ndim == 3 else x - x0
    fy = (y - y0)[..., None] if tex.ndim == 3 else y - y0
    x0 %= tw
    y0 %= th
    x1 = (x0 + 1) % tw
    y1 = (y0 + 1) % th
    a = tex[y0, x0]
    b = tex[y0, x1]
    c = tex[y1, x0]
    d = tex[y1, x1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


# --------------------------------------------------------------------------------------------
# Signed distance helpers (inside negative), evaluated on coordinate grids X, Z
# --------------------------------------------------------------------------------------------


def sd_polygon(X: np.ndarray, Z: np.ndarray, poly) -> np.ndarray:
    d = np.full(X.shape, np.inf, np.float32)
    s = np.ones(X.shape, np.float32)
    n = len(poly)
    for i in range(n):
        ax, az = poly[i]
        bx, bz = poly[i - 1]
        ex, ez = bx - ax, bz - az
        wx, wz = X - ax, Z - az
        t = np.clip((wx * ex + wz * ez) / (ex * ex + ez * ez), 0.0, 1.0)
        dx = wx - ex * t
        dz = wz - ez * t
        d = np.minimum(d, dx * dx + dz * dz)
        c1 = Z >= az
        c2 = Z < bz
        c3 = ex * wz > ez * wx
        flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
        s = np.where(flip, -s, s)
    return s * np.sqrt(d)


def sd_circle(X, Z, cx, cz, r):
    return np.sqrt((X - cx) ** 2 + (Z - cz) ** 2) - r


def d_polyline(X, Z, pts) -> np.ndarray:
    """Unsigned distance to an open polyline, plus the arc-length parameter of the closest point."""
    d = np.full(X.shape, np.inf, np.float32)
    arc = np.zeros(X.shape, np.float32)
    acc = 0.0
    for (ax, az), (bx, bz) in zip(pts[:-1], pts[1:]):
        ex, ez = bx - ax, bz - az
        L2 = ex * ex + ez * ez
        L = math.sqrt(L2)
        wx, wz = X - ax, Z - az
        t = np.clip((wx * ex + wz * ez) / L2, 0.0, 1.0)
        dx = wx - ex * t
        dz = wz - ez * t
        dd = np.sqrt(dx * dx + dz * dz)
        closer = dd < d
        d = np.where(closer, dd, d)
        arc = np.where(closer, acc + t * L, arc)
        acc += L
    return d, arc


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def line_alpha(dist, half_width, px):
    """Anti-aliased coverage of a line of half width `half_width` (world units); `px` = 1 pixel."""
    return np.clip((half_width - dist) / px + 0.5, 0.0, 1.0)


def to_blender_pixels(rgb: np.ndarray, alpha: np.ndarray | None = None) -> np.ndarray:
    """(H, W, 3) top-down → flat RGBA float array, bottom row first (bpy.types.Image.pixels)."""
    h, w = rgb.shape[:2]
    a = np.ones((h, w, 1), np.float32) if alpha is None else alpha.reshape(h, w, 1).astype(np.float32)
    rgba = np.concatenate([np.clip(rgb, 0, 1).astype(np.float32), a], axis=2)
    return np.ascontiguousarray(rgba[::-1]).ravel()


def from_blender_pixels(flat, w, h) -> np.ndarray:
    arr = np.asarray(flat, np.float32).reshape(h, w, 4)
    return arr[::-1].copy()
