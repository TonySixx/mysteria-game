"""Paints the battlefield floor texture: moonstone flagstones, gold inlay, ley seam groove,
painted light. Pure numpy (runs inside Blender's Python and in a plain interpreter).

The floor is shown UNLIT in game (`M_Unlit`), so this texture is the final colour: albedo ×
painted light, the way the style bible asks ("painted with the lighting baked in"). Joints,
bevels and chips are painted from distance fields of the same layout the 3D rim is built
from (`board_layout.py`), so the inlay and the slabs line up exactly with the gameplay slots.
"""

from __future__ import annotations

import math
import random

import numpy as np

import board_layout as L
from paint_lib import (
    blur,
    blur_fast,
    d_polyline,
    fbm,
    hex_rgb,
    line_alpha,
    sample_tiled,
    sd_circle,
    sd_polygon,
    smoothstep,
)

# Palette (sRGB). Mid-value lavender slate like the reference floor (#7878A6 … #8A8AB5) so the
# warm card art stays the most saturated thing on screen.
STONE_A = hex_rgb("#8E90BE")  # bluer moonstone
STONE_B = hex_rgb("#9690C0")  # violet moonstone
STONE_C = hex_rgb("#8A97C0")  # cool moonstone
BAND_A = hex_rgb("#7C7FAE")  # border curb stones, a touch darker
BAND_B = hex_rgb("#8580B0")
JOINT = hex_rgb("#4A4878")
CRACK = hex_rgb("#4E4C80")
GOLD_DARK = hex_rgb("#8A5A1C")
GOLD_MID = hex_rgb("#E8B54A")
GOLD_HI = hex_rgb("#FFE9A8")
GOLD_EDGE = hex_rgb("#3E2A3A")
ENAMEL = hex_rgb("#2B2557")
GEM_VIOLET = hex_rgb("#B57BFF")
SEAM_GROOVE = hex_rgb("#2C2258")
SOCKET = hex_rgb("#7476A8")
TINT_OPP = hex_rgb("#C9A6E8")  # magenta-violet bounce on the opponent half
TINT_SELF = hex_rgb("#A9D2E8")  # teal-blue bounce on the own half
GLOW_OPP = hex_rgb("#E83FCB")
GLOW_SELF = hex_rgb("#2EE6D6")
GLOW_CRYSTAL = hex_rgb("#2EE6D6")
OUTSIDE = hex_rgb("#4A4C80")

LIGHT_DIR = np.array([-0.55, -0.83], np.float32)  # painted light comes from the back-left
LIGHT_DIR /= np.linalg.norm(LIGHT_DIR)


def sd_round_rect(X, Z, cx, cz, hx, hz, r):
    qx = np.abs(X - cx) - hx + r
    qz = np.abs(Z - cz) - hz + r
    return np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qz, 0) ** 2) + np.minimum(np.maximum(qx, qz), 0) - r


def sd_hex(X, Z, cx, cz, r):
    """Hexagon with points along x (End Turn crystal socket)."""
    px = np.abs(X - cx)
    pz = np.abs(Z - cz)
    return np.maximum(pz - r * 0.8660254, px * 0.8660254 + pz * 0.5 - r * 0.8660254)


def socket_sdfs(X, Z):
    """Static prop sockets: two deck pads, the End Turn hexagon, the mana channel."""
    out = []
    for sz in (-1, 1):
        out.append(sd_round_rect(X, Z, L.DECK_X, sz * L.DECK_Z, L.DECK_PAD[0], L.DECK_PAD[1], 0.16))
    out.append(sd_hex(X, Z, L.END_X, L.END_Z, L.END_SOCKET_R))
    out.append(sd_round_rect(X, Z, L.MANA_X, 0.0, L.MANA_PAD[0], L.MANA_PAD[1], 0.42))
    return out


def poisson_sites(rng: random.Random, inside, bounds, radius, tries=30):
    """Bridson-style dart throwing (simple O(n²), n < 200) inside a predicate."""
    x0, x1, z0, z1 = bounds
    pts = []
    attempts = int((x1 - x0) * (z1 - z0) / (radius * radius) * tries)
    for _ in range(attempts):
        x = rng.uniform(x0, x1)
        z = rng.uniform(z0, z1)
        if not inside(x, z):
            continue
        if all((x - px) ** 2 + (z - pz) ** 2 >= radius * radius for px, pz in pts):
            pts.append((x, z))
    return pts


def nearest_two(X, Z, sites, mask):
    """d1, d2 (distances to nearest / second nearest site) and nearest index, inside mask only."""
    h, w = X.shape
    d1 = np.full((h, w), np.inf, np.float32)
    d2 = np.full((h, w), np.inf, np.float32)
    i1 = np.full((h, w), -1, np.int32)
    i2 = np.full((h, w), -1, np.int32)
    ys, xs = np.nonzero(mask)
    if len(sites) == 0 or len(ys) == 0:
        return d1, d2, i1, i2
    S = np.asarray(sites, np.float32)
    px = X[ys, xs]
    pz = Z[ys, xs]
    chunk = 200_000
    for c in range(0, len(px), chunk):
        sx = px[c : c + chunk, None]
        sz = pz[c : c + chunk, None]
        dd = np.sqrt((sx - S[None, :, 0]) ** 2 + (sz - S[None, :, 1]) ** 2)
        if dd.shape[1] == 1:
            order = np.zeros((dd.shape[0], 2), int)
            order[:, 1] = 0
            a = dd[:, 0]
            b = np.full_like(a, np.inf)
        else:
            order = np.argpartition(dd, 1, axis=1)[:, :2]
            a = np.take_along_axis(dd, order[:, :1], 1)[:, 0]
            b = np.take_along_axis(dd, order[:, 1:2], 1)[:, 0]
            swap = a > b
            a, b = np.where(swap, b, a), np.where(swap, a, b)
            o0 = np.where(swap, order[:, 1], order[:, 0])
            o1 = np.where(swap, order[:, 0], order[:, 1])
            order = np.stack([o0, o1], 1)
        yy = ys[c : c + chunk]
        xx = xs[c : c + chunk]
        d1[yy, xx] = a
        d2[yy, xx] = b
        i1[yy, xx] = order[:, 0]
        i2[yy, xx] = order[:, 1]
    return d1, d2, i1, i2


def lloyd(X, Z, sites, mask, iterations=2):
    for _ in range(iterations):
        _, _, idx, _ = nearest_two(X, Z, sites, mask)
        sel = idx >= 0
        ids = idx[sel]
        n = len(sites)
        cnt = np.bincount(ids, minlength=n).astype(np.float64)
        sx = np.bincount(ids, weights=X[sel], minlength=n)
        sz = np.bincount(ids, weights=Z[sel], minlength=n)
        new = []
        for k in range(n):
            if cnt[k] > 0:
                new.append((float(sx[k] / cnt[k]), float(sz[k] / cnt[k])))
            else:
                new.append(sites[k])
        sites = new
    return sites


def ashlar_rows(prng: random.Random, seam_pts, direction: int, z_limit: float):
    """Rows of irregular rectangular flagstones growing away from the seam (random ashlar paving).

    Returns (boundaries, cuts): boundaries[k] is an (N, 2) array of points (x, z) across the
    texture; row k lies between boundaries[k] and boundaries[k + 1]; cuts[k] lists the joints
    inside row k as ((x_on_a, z_on_a), (x_on_b, z_on_b)).
    """
    xs = np.arange(L.TEX_X0 - 1.0, L.TEX_X1 + 1.7, 1.55, dtype=np.float32)
    sx = np.array([p[0] for p in seam_pts], np.float32)
    sz = np.array([p[1] for p in seam_pts], np.float32)
    first = np.stack([xs, np.interp(xs, sx, sz)], 1)
    bounds = [first]
    base = 0.0
    while abs(base) < abs(z_limit) + 1.5:
        base += direction * prng.uniform(1.05, 1.42)
        jit = np.array([prng.uniform(-0.16, 0.16) for _ in xs], np.float32)
        bounds.append(np.stack([xs, base + jit], 1))
    cuts = []
    for k in range(len(bounds) - 1):
        a, b = bounds[k], bounds[k + 1]
        row = []
        x = L.TEX_X0 - prng.uniform(0.2, 1.6)
        while x < L.TEX_X1 + 1.0:
            x += prng.uniform(1.05, 2.25)
            big = prng.random() < 0.18
            xa = x + prng.uniform(-0.16, 0.16) + (prng.uniform(-0.55, 0.55) if big else 0.0)
            xb = x + prng.uniform(-0.16, 0.16)
            row.append(((xa, float(np.interp(xa, a[:, 0], a[:, 1]))), (xb, float(np.interp(xb, b[:, 0], b[:, 1])))))
        cuts.append(row)
    return bounds, cuts


def segment_distance_into(field, X, Z, a, b, ppu, margin=0.5):
    """min(field, distance to segment ab) evaluated only in the segment's bounding box."""
    (ax, az), (bx, bz) = a, b
    x0 = min(ax, bx) - margin
    x1 = max(ax, bx) + margin
    z0 = min(az, bz) - margin
    z1 = max(az, bz) + margin
    j0 = max(0, int((x0 - L.TEX_X0) * ppu))
    j1 = min(X.shape[1], int((x1 - L.TEX_X0) * ppu) + 1)
    i0 = max(0, int((z0 - L.TEX_Z0) * ppu))
    i1 = min(X.shape[0], int((z1 - L.TEX_Z0) * ppu) + 1)
    if j0 >= j1 or i0 >= i1:
        return
    xw = X[i0:i1, j0:j1]
    zw = Z[i0:i1, j0:j1]
    ex, ez = bx - ax, bz - az
    l2 = max(ex * ex + ez * ez, 1e-8)
    t = np.clip(((xw - ax) * ex + (zw - az) * ez) / l2, 0, 1)
    d = np.sqrt((xw - ax - ex * t) ** 2 + (zw - az - ez * t) ** 2)
    np.minimum(field[i0:i1, j0:j1], d, out=field[i0:i1, j0:j1])


def paint_floor(width: int = 2048, detail: np.ndarray | None = None, seed: int = 20261219) -> dict:
    W = width
    H = int(round(W * (L.TEX_Z1 - L.TEX_Z0) / (L.TEX_X1 - L.TEX_X0)))
    ppu = W / (L.TEX_X1 - L.TEX_X0)
    px = 1.0 / ppu
    xs = (L.TEX_X0 + (np.arange(W, dtype=np.float32) + 0.5) * px).astype(np.float32)
    zs = (L.TEX_Z0 + (np.arange(H, dtype=np.float32) + 0.5) * px).astype(np.float32)
    X, Z = np.meshgrid(xs, zs)
    nrng = np.random.default_rng(seed)
    prng = random.Random(seed)

    # ---- regions ----------------------------------------------------------------------------
    s_floor = sd_polygon(X, Z, L.floor_outline())
    s_rect = sd_polygon(X, Z, L.gold_outline())
    s_opp = sd_circle(X, Z, 0.0, -L.HERO_Z, L.HERO_RING_R)
    s_self = sd_circle(X, Z, 0.0, L.HERO_Z, L.HERO_RING_R)
    s_play = np.minimum(np.maximum(s_rect, -s_self), s_opp)
    s_pow_opp = sd_circle(X, Z, L.POWER_X, -L.HERO_Z, L.POWER_RING_R)
    s_pow_self = sd_circle(X, Z, L.POWER_X, L.HERO_Z, L.POWER_RING_R)

    seam = L.seam_path()
    d_seam, seam_arc = d_polyline(X, Z, seam.points)
    seam_xs = np.array([p[0] for p in seam.points], np.float32)
    seam_zs = np.array([p[1] for p in seam.points], np.float32)
    seam_z = np.interp(X, seam_xs, seam_zs).astype(np.float32)
    on_seam_span = (X > L.SEAM_X0 - 0.01) & (X < L.SEAM_X1 + 0.01)
    upper = Z < seam_z
    branches = L.seam_branches()
    d_branch = np.full(X.shape, np.inf, np.float32)
    for br in branches:
        db, _ = d_polyline(X, Z, br.points)
        d_branch = np.minimum(d_branch, db)

    inside_floor = s_floor < 0.25  # floor mesh reaches a bit under the rim blocks
    in_play = s_play < 0
    hero_opp = s_opp < 0
    hero_self = s_self < 0
    regions = {
        "opp": inside_floor & in_play & upper & ~hero_opp,
        "self": inside_floor & in_play & ~upper & ~hero_self,
        "band_opp": inside_floor & ~in_play & upper & ~hero_opp & ~hero_self,
        "band_self": inside_floor & ~in_play & ~upper & ~hero_opp & ~hero_self,
        "hero_opp": inside_floor & hero_opp,
        "hero_self": inside_floor & hero_self,
    }

    def inside_fn(mask):
        def f(x, z):
            j = int((x - L.TEX_X0) * ppu)
            i = int((z - L.TEX_Z0) * ppu)
            return 0 <= i < H and 0 <= j < W and bool(mask[i, j])

        return f

    # ---- Voronoi flagstones -------------------------------------------------------------------
    edge = np.full(X.shape, np.inf, np.float32)
    cell_id = np.full(X.shape, -1, np.int32)
    next_id = 0
    bounds = (L.TEX_X0, L.TEX_X1, L.TEX_Z0, L.TEX_Z1)
    spacing = {"opp": 1.28, "self": 1.28, "band_opp": 1.02, "band_self": 1.02}
    # Organic irregularity: the ashlar network is laid out in warped coordinates (low-frequency
    # domain warp), fading out at the seam so the first row still meets the seam exactly.
    warp_amp = 0.24 * smoothstep(0.15, 1.1, np.abs(Z - seam_z))
    WX = X + (fbm(X.shape, 4, 2, nrng) - 0.5) * 2 * warp_amp
    WZ = Z + (fbm(X.shape, 4, 2, nrng) - 0.5) * 2 * warp_amp
    for side, direction, limit in (("opp", -1, L.TEX_Z0), ("self", 1, L.TEX_Z1)):
        mask = regions[side]
        bnds, cuts = ashlar_rows(prng, seam.points, direction, limit)
        field = np.full(X.shape, 0.6, np.float32)
        for k, bnd in enumerate(bnds):
            if k == 0:
                continue  # the seam itself is a border joint
            for p, q in zip(bnd[:-1], bnd[1:]):
                segment_distance_into(field, WX, WZ, tuple(p), tuple(q), ppu, 0.9)
        for row in cuts:
            for a, b in row:
                segment_distance_into(field, WX, WZ, a, b, ppu, 0.9)
        ids = np.full(X.shape, -1, np.int32)
        for k in range(len(bnds) - 1):
            za = np.interp(WX, bnds[k][:, 0], bnds[k][:, 1]).astype(np.float32)
            zb = np.interp(WX, bnds[k + 1][:, 0], bnds[k + 1][:, 1]).astype(np.float32)
            lo, hi = np.minimum(za, zb), np.maximum(za, zb)
            inrow = mask & (WZ >= lo) & (WZ < hi)
            if not inrow.any():
                continue
            t = (WZ[inrow] - za[inrow]) / np.where(np.abs(zb - za) < 1e-4, 1e-4, zb - za)[inrow]
            cnt = np.zeros(int(inrow.sum()), np.int32)
            for (xa, _), (xb, _) in cuts[k]:
                cnt += (xa + (xb - xa) * t < WX[inrow]).astype(np.int32)
            ids[inrow] = k * 64 + cnt
        sel = mask & (ids >= 0)
        edge[sel] = field[sel]
        cell_id[sel] = ids[sel] + next_id
        next_id += len(bnds) * 64
    for name, mask in regions.items():
        if name in ("opp", "self"):
            continue
        if name.startswith("hero"):
            cz = -L.HERO_Z if name == "hero_opp" else L.HERO_Z
            r = L.HERO_RING_R * 0.66
            sites = [(0.0, cz)] + [
                (math.cos(a) * r * 1.35, cz + math.sin(a) * r * 1.35) for a in np.linspace(0, 2 * math.pi, 8, endpoint=False) + 0.2
            ]
        else:
            sites = poisson_sites(prng, inside_fn(mask), bounds, spacing[name])
            sites = lloyd(X, Z, sites, mask, iterations=2)
        d1, d2, i1, i2 = nearest_two(X, Z, sites, mask)
        S = np.asarray(sites, np.float32)
        sel = mask & (i1 >= 0)
        if len(sites) > 1:
            a = S[i1[sel]]
            b = S[i2[sel]]
            sep = np.maximum(np.linalg.norm(a - b, axis=1), 1e-4)
            e = (d2[sel] ** 2 - d1[sel] ** 2) / (2 * sep)
        else:
            e = np.full(int(sel.sum()), np.inf, np.float32)
        edge[sel] = e
        cell_id[sel] = i1[sel] + next_id
        next_id += len(sites)

    # Region borders are joints too (gold line, seam, hero rings, floor edge).
    border = np.minimum.reduce([np.abs(s_play), np.abs(s_opp), np.abs(s_self), np.abs(s_floor)])
    border = np.minimum(border, d_seam)
    edge = np.minimum(edge, border)

    # Irregular, chipped edges.
    wobble = (fbm(X.shape, 22, 3, nrng) - 0.5) * 0.05
    edge_n = edge + wobble
    chips = np.zeros(X.shape, np.float32)
    cand = np.argwhere((edge < 0.03) & inside_floor & (s_floor < -0.3))
    for k in nrng.choice(len(cand), size=min(160, len(cand)), replace=False):
        cy, cx = cand[k]
        r = nrng.uniform(0.04, 0.13)
        rp = int(r * ppu) + 2
        y0, y1 = max(0, cy - rp), min(H, cy + rp + 1)
        x0, x1 = max(0, cx - rp), min(W, cx + rp + 1)
        sx = X[y0:y1, x0:x1] - X[cy, cx]
        sz = Z[y0:y1, x0:x1] - Z[cy, cx]
        ang = np.arctan2(sz, sx)
        rr = r * (0.75 + 0.25 * np.sin(ang * 3 + nrng.uniform(0, 6)))
        dd = np.sqrt(sx * sx + sz * sz)
        chips[y0:y1, x0:x1] = np.maximum(chips[y0:y1, x0:x1], (rr - dd))
    edge_n = edge_n - np.minimum(np.clip(chips, 0, None) * 0.4, 0.012)

    # ---- base colour per slab ------------------------------------------------------------------
    n_cells = max(next_id, 1)
    crng = np.random.default_rng(seed + 1)
    t1 = crng.random(n_cells).astype(np.float32)
    t2 = crng.random(n_cells).astype(np.float32)
    val = (crng.normal(0, 0.035, n_cells)).astype(np.float32)
    cid = np.clip(cell_id, 0, n_cells - 1)
    band_mask = regions["band_opp"] | regions["band_self"]
    c_main = STONE_A[None, None, :] * (1 - t1[cid])[..., None] + STONE_B[None, None, :] * t1[cid][..., None]
    c_main = c_main * (1 - 0.45 * t2[cid])[..., None] + STONE_C[None, None, :] * (0.45 * t2[cid])[..., None]
    c_band = BAND_A[None, None, :] * (1 - t1[cid])[..., None] + BAND_B[None, None, :] * t1[cid][..., None]
    base = np.where(band_mask[..., None], c_band, c_main)
    base = base * (1 + val[cid])[..., None]

    # painterly variation inside slabs: big soft mottling + horizontal-ish brush strokes
    mott = fbm(X.shape, 9, 4, nrng) - 0.5
    strokes = fbm(X.shape, 40, 3, nrng, aspect=5.0) - 0.5
    base = base * (1 + mott[..., None] * 0.12 + strokes[..., None] * 0.06)
    hue = fbm(X.shape, 5, 2, nrng) - 0.5
    base[..., 0] *= 1 + hue * 0.07
    base[..., 2] *= 1 - hue * 0.03
    if detail is not None:
        # tileable painted detail (generated texture), as a luminance modulation
        lum = detail.mean(axis=2)
        lum = (lum - lum.mean()) / max(1e-4, lum.std())
        rep = 3.2  # world units per tile
        dv = sample_tiled(lum, X / rep, Z / rep)
        base = base * (1 + dv[..., None] * 0.045)

    # slab "pillow": a touch darker toward the joints, lighter in the middle
    pillow = smoothstep(0.0, 0.45, edge_n)
    base = base * (0.93 + 0.07 * pillow)[..., None]

    # ---- hairline cracks inside some slabs ------------------------------------------------------
    crack_d = np.full(X.shape, np.inf, np.float32)
    for _ in range(46):
        k = prng.randrange(0, len(cand))
        cy, cx = cand[k]
        x, z = float(X[cy, cx]), float(Z[cy, cx])
        if not inside_floor[cy, cx]:
            continue
        ang = prng.uniform(0, 2 * math.pi)
        pts = [(x, z)]
        for _s in range(prng.randint(3, 6)):
            ang += prng.uniform(-0.6, 0.6)
            step = prng.uniform(0.12, 0.3)
            x += math.cos(ang) * step
            z += math.sin(ang) * step
            pts.append((x, z))
        xs_ = [p[0] for p in pts]
        zs_ = [p[1] for p in pts]
        j0 = max(0, int((min(xs_) - L.TEX_X0) * ppu) - 4)
        j1 = min(W, int((max(xs_) - L.TEX_X0) * ppu) + 5)
        i0 = max(0, int((min(zs_) - L.TEX_Z0) * ppu) - 4)
        i1_ = min(H, int((max(zs_) - L.TEX_Z0) * ppu) + 5)
        dpart, _ = d_polyline(X[i0:i1_, j0:j1], Z[i0:i1_, j0:j1], pts)
        crack_d[i0:i1_, j0:j1] = np.minimum(crack_d[i0:i1_, j0:j1], dpart)
    crack_a = line_alpha(crack_d, 0.008, px) * 0.75
    crack_hi = line_alpha(np.abs(crack_d - 0.018), 0.007, px) * 0.25
    col = base * (1 - crack_a[..., None]) + CRACK * crack_a[..., None]
    col = col + crack_hi[..., None] * 0.08

    # ---- bevels and joints ---------------------------------------------------------------------------
    gy, gx = np.gradient(blur(np.minimum(edge, 0.4), 1.2))
    gl = np.sqrt(gx * gx + gy * gy) + 1e-6
    nx, nz = -gx / gl, -gy / gl  # bevel faces outward, toward the joint
    lit = nx * LIGHT_DIR[0] + nz * LIGHT_DIR[1]
    jw = 0.016
    bev = 0.07
    bevel_prof = 1 - smoothstep(jw, jw + bev, edge_n)
    col = col * (1 + (lit * bevel_prof * 0.30)[..., None])
    col = col + (np.clip(lit, 0, 1) * bevel_prof * (1 - smoothstep(jw, jw + 0.03, edge_n)) * 0.07)[..., None]
    joint_a = 1 - smoothstep(jw - px, jw + px, edge_n)
    joint_shadow = (1 - smoothstep(jw, jw + 0.06, edge_n)) * np.clip(-lit, 0, 1) * 0.18
    col = col * (1 - joint_shadow[..., None])
    col = col * (1 - joint_a[..., None]) + JOINT * joint_a[..., None]

    # ---- prop sockets: smooth recessed slabs with a lit inner wall -----------------------------------
    sockets = socket_sdfs(X, Z)
    for sd in sockets:
        inside = line_alpha(sd, 0.0, px)
        sgy, sgx = np.gradient(np.clip(sd, -0.3, 0.3))
        sgl = np.sqrt(sgx * sgx + sgy * sgy) + 1e-6
        wall = 1 - smoothstep(0.0, 0.09, -sd)
        lit_w = -(sgx / sgl * LIGHT_DIR[0] + sgy / sgl * LIGHT_DIR[1])
        fill = SOCKET * (1 + (mott * 0.1 + strokes * 0.05))[..., None]
        fill = fill * (1 + (wall * lit_w * 0.28)[..., None]) * (1 - (wall * 0.12)[..., None])
        col = col * (1 - inside[..., None]) + fill * inside[..., None]
        # outer lip: a little light catch just outside the recess
        lip = (1 - smoothstep(0.0, 0.05, sd)) * (sd > 0)
        col = col * (1 + (lip * 0.1)[..., None])

    # ---- painted light -------------------------------------------------------------------------------
    rx = X / 9.5
    rz = (Z + 0.3) / 6.8
    radial = np.sqrt(rx * rx + rz * rz)
    light = 1.06 - 0.16 * smoothstep(0.35, 1.15, radial)
    ao_edge = 1 - 0.38 * (1 - smoothstep(0.0, 1.0, -s_floor))
    col = col * (light * ao_edge)[..., None]
    side_t = smoothstep(-3.5, 3.5, Z)[..., None]
    tint = TINT_OPP[None, None, :] * (1 - side_t) + TINT_SELF[None, None, :] * side_t
    tint = tint / tint.mean(axis=2, keepdims=True)
    col = col * (0.84 + 0.16 * tint)

    # ley seam glow (bounce on the stone) and crystal spill
    seam_glow = np.exp(-((d_seam / 0.42) ** 2)) * 0.42
    seam_glow += np.exp(-((d_seam / 1.3) ** 2)) * 0.10
    br_glow = np.exp(-((d_branch / 0.16) ** 2)) * 0.22
    g = (seam_glow + br_glow)[..., None]
    glow_col = np.where(upper[..., None], GLOW_OPP[None, None, :], GLOW_SELF[None, None, :])
    col = 1 - (1 - col) * (1 - g * glow_col * 0.85)  # screen blend
    for (cx, cz, *_rest) in L.CRYSTAL_SPIRES:
        dc = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2)
        cg = np.exp(-((dc / 2.4) ** 2)) * 0.32
        col = 1 - (1 - col) * (1 - (cg[..., None] * GLOW_CRYSTAL[None, None, :]))

    # ---- seam groove (the emissive core is a 3D ribbon on top) ------------------------------------
    groove = line_alpha(d_seam, 0.055, px)
    col = col * (1 - groove[..., None]) + SEAM_GROOVE * groove[..., None]
    br_groove = line_alpha(d_branch, 0.024, px) * 0.85
    col = col * (1 - br_groove[..., None]) + SEAM_GROOVE * br_groove[..., None]

    # ---- gold inlay -----------------------------------------------------------------------------------
    def gold_line(sdf, half, alpha_scale=1.0, clip=None):
        nonlocal col
        d = np.abs(sdf)
        a = line_alpha(d, half, px) * alpha_scale
        o = line_alpha(d, half + px * 1.3, px) * alpha_scale
        if clip is not None:
            a = a * clip
            o = o * clip
        t = np.clip(sdf / half, -1, 1)  # across the strip
        # rounded strip: highlight toward the light side, bronze at the edges
        shade = np.clip(1 - t * t, 0, 1)
        lightside = np.clip(-t, 0, 1)
        g = GOLD_DARK * (1 - shade[..., None]) + GOLD_MID * shade[..., None]
        g = g * (1 - (lightside * shade * 0.6)[..., None]) + GOLD_HI * (lightside * shade * 0.6)[..., None]
        col = col * (1 - o[..., None]) + GOLD_EDGE * o[..., None]
        col = col * (1 - a[..., None]) + g * a[..., None]

    inside_clip = (s_floor < -0.05).astype(np.float32)
    gold_line(s_play, L.GOLD_WIDTH / 2, clip=inside_clip)
    gold_line(s_opp, L.GOLD_WIDTH / 2 * 0.85, clip=inside_clip)
    gold_line(s_self, L.GOLD_WIDTH / 2 * 0.85, clip=inside_clip)
    gold_line(s_opp + 0.2, L.GOLD_WIDTH / 2 * 0.45, clip=inside_clip)
    gold_line(s_self + 0.2, L.GOLD_WIDTH / 2 * 0.45, clip=inside_clip)
    gold_line(s_pow_opp, L.GOLD_WIDTH / 2 * 0.7, clip=inside_clip)
    gold_line(s_pow_self, L.GOLD_WIDTH / 2 * 0.7, clip=inside_clip)

    for sd in sockets:
        gold_line(sd - 0.06, L.GOLD_WIDTH / 2 * 0.62, clip=inside_clip)

    # zig-zag chevrons from the front corners of the inlay out to the rim (reference bottom corners)
    for sx in (-1, 1):
        cx = sx * (L.GOLD_X - L.GOLD_CHAMFER_FRONT * 0.5)
        cz = L.GOLD_FRONT - L.GOLD_CHAMFER_FRONT * 0.5
        dirx, dirz = sx * 0.70710678, 0.70710678
        pts = [(cx, cz)]
        x, z = cx, cz
        for k, (along, off) in enumerate([(0.45, 0.0), (0.35, 0.28), (0.35, -0.28), (0.45, 0.0)]):
            x += dirx * along - dirz * off
            z += dirz * along + dirx * off
            pts.append((x, z))
        dz, _ = d_polyline(X, Z, pts)
        gold_line(dz, L.GOLD_WIDTH / 2 * 0.8, clip=(s_floor < -0.02).astype(np.float32))

    # diamonds where the seam meets the inlay, and small ones on the chamfers
    def diamond(cx, cz, a, gem=True):
        nonlocal col
        d = (np.abs(X - cx) + np.abs(Z - cz) - a) * 0.70710678
        fill = line_alpha(d, 0.0, px)
        col = col * (1 - fill[..., None]) + ENAMEL * fill[..., None]
        gold_line(d + L.GOLD_WIDTH * 0.45, L.GOLD_WIDTH * 0.45)
        if gem:
            dg = (np.abs(X - cx) + np.abs(Z - cz) - a * 0.38) * 0.70710678
            ga = line_alpha(dg, 0.0, px)
            shade = np.clip(1 - (Z - cz + X - cx) / (a * 0.6), 0.4, 1.4)
            col = col * (1 - ga[..., None]) + (GEM_VIOLET * shade[..., None]) * ga[..., None]

    for sx in (-1, 1):
        diamond(sx * L.GOLD_X, 0.0, 0.36)
    for sx in (-1, 1):
        diamond(sx * (L.GOLD_X - L.GOLD_CHAMFER_BACK / 2), L.GOLD_BACK + L.GOLD_CHAMFER_BACK / 2, 0.17, gem=False)
        diamond(sx * (L.GOLD_X - L.GOLD_CHAMFER_FRONT / 2), L.GOLD_FRONT - L.GOLD_CHAMFER_FRONT / 2, 0.17, gem=False)

    # ---- outside the floor (under the rim blocks) ------------------------------------------------
    outside = smoothstep(0.0, 0.08, s_floor)[..., None]
    col = col * (1 - outside) + OUTSIDE * outside

    col = np.clip(col, 0, 1).astype(np.float32)
    return {"albedo": col, "width": W, "height": H, "ppu": ppu}


if __name__ == "__main__":
    import sys
    import time

    t = time.time()
    detail = None
    if len(sys.argv) > 2:
        from PIL import Image

        detail = np.asarray(Image.open(sys.argv[2]).convert("RGB"), np.float32) / 255.0
    res = paint_floor(int(sys.argv[3]) if len(sys.argv) > 3 else 2048, detail)
    from PIL import Image

    Image.fromarray((res["albedo"] * 255 + 0.5).astype(np.uint8)).save(sys.argv[1])
    print("painted", res["width"], res["height"], f"{time.time() - t:.1f}s")
