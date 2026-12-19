"""Paints the battlefield floor texture: grey-blue slate flagstones, one thin gold inlay line with
diamond ornaments, the ley seam groove and painted light. Pure numpy (runs inside Blender's
Python and in a plain interpreter).

The floor is shown UNLIT in game (`M_Unlit`), so this texture is the final colour: albedo ×
painted light, the way the style bible asks ("painted with the lighting baked in"). Joints,
bevels and chips are painted from distance fields of the same layout the 3D rim is built
from (`board_layout.py`), so the inlay and the slabs line up exactly with the gameplay slots.

Look (reference battlefield.png): cool grey-blue slate laid as irregular crazy paving, dark
joints with a little ambient occlusion, warm sand-coloured wear on the lit slab edges, hairline
cracks, painterly value variation from slab to slab, coloured light spill (teal pools by the
crystal spires, magenta / teal along the ley seam, warm light around the hero daises). The two
unit rows sit on the calmest, mid-value stone of the frame; detail and colour grow toward the
edges.
"""

from __future__ import annotations

import math
import random

import numpy as np

import board_layout as L
from paint_lib import (
    blur,
    d_polyline,
    fbm,
    hex_rgb,
    line_alpha,
    sample_tiled,
    sd_circle,
    sd_polygon,
    smoothstep,
)

# Palette (sRGB). Reference floor away from tokens and glows: ~#7A7EA2 … #8083A4 (hue ≈ 236°,
# saturation ≈ 0.17), darker toward the front and the back edge.
SLATE = [hex_rgb(h) for h in ("#8388AB", "#8A8EAE", "#7C84A8", "#8E8CAC", "#8086A6")]
BAND = [hex_rgb(h) for h in ("#72779C", "#787A9F", "#6F7699")]  # between the gold line and the edge
DAIS = [hex_rgb(h) for h in ("#868AAC", "#8C8EAE")]  # hero daises, a touch lighter
JOINT = hex_rgb("#383C60")
CRACK = hex_rgb("#4A4E76")
SAND = hex_rgb("#E2CFA4")  # warm worn highlight on lit slab edges
GOLD_DARK = hex_rgb("#8A5A1C")
GOLD_MID = hex_rgb("#E3B04A")
GOLD_HI = hex_rgb("#FFE6A0")
GOLD_EDGE = hex_rgb("#2E2640")  # engraved groove the gold sits in
ENAMEL = hex_rgb("#2B2557")
GEM_VIOLET = hex_rgb("#B57BFF")
SEAM_GROOVE = hex_rgb("#2A2350")
GLOW_OPP = hex_rgb("#E83FCB")
GLOW_SELF = hex_rgb("#2EE6D6")
GLOW_CRYSTAL = hex_rgb("#35E3D8")
WARM = hex_rgb("#FFC27A")
OUTSIDE = hex_rgb("#3E4262")

# One thin engraved gold line (round 2: the double line is gone).
GOLD_HALF = 0.021
RING_HALF = 0.016

LIGHT_DIR = np.array([-0.45, -0.89], np.float32)  # painted light comes from the back, a bit left
LIGHT_DIR /= np.linalg.norm(LIGHT_DIR)


def wave_noise(seed: int):
    """Cheap smooth noise usable at single points (site spacing): sum of rotated sines, ~[0, 1]."""
    r = random.Random(seed)
    terms = []
    for k in range(4):
        a = r.uniform(0, math.pi)
        f = 0.35 * (1.7 ** k)
        terms.append((math.cos(a) * f, math.sin(a) * f, r.uniform(0, 6.28), 0.5 ** k))
    norm = sum(t[3] for t in terms)

    def n(x, z):
        s = sum(w * math.sin(x * fx + z * fz + ph) for fx, fz, ph, w in terms)
        return 0.5 + 0.5 * s / norm

    return n


def poisson_var(rng: random.Random, inside, bounds, rfun, tries=34):
    """Dart throwing with a spatially varying radius: two sites keep the mean of their radii apart."""
    x0, x1, z0, z1 = bounds
    pts: list[tuple[float, float, float]] = []
    rmin = 0.56
    attempts = int((x1 - x0) * (z1 - z0) / (rmin * rmin) * tries)
    for _ in range(attempts):
        x = rng.uniform(x0, x1)
        z = rng.uniform(z0, z1)
        if not inside(x, z):
            continue
        r = rfun(x, z)
        if all((x - px) ** 2 + (z - pz) ** 2 >= (0.5 * (r + pr)) ** 2 for px, pz, pr in pts):
            pts.append((x, z, r))
    return [(p[0], p[1]) for p in pts]


def nearest_two(X, Z, sites, mask, tile=96, reach=2.6):
    """d1, d2 (distances to nearest / second nearest site) and their indices, inside mask only.
    Works tile by tile with only the sites within `reach` of the tile (sites are ≤ ~1.2 apart)."""
    h, w = X.shape
    d1 = np.full((h, w), np.inf, np.float32)
    d2 = np.full((h, w), np.inf, np.float32)
    i1 = np.full((h, w), -1, np.int32)
    i2 = np.full((h, w), -1, np.int32)
    if len(sites) == 0:
        return d1, d2, i1, i2
    S = np.asarray(sites, np.float32)
    for ty in range(0, h, tile):
        for tx in range(0, w, tile):
            m = mask[ty : ty + tile, tx : tx + tile]
            if not m.any():
                continue
            xt = X[ty : ty + tile, tx : tx + tile]
            zt = Z[ty : ty + tile, tx : tx + tile]
            x0, x1, z0, z1 = float(xt.min()), float(xt.max()), float(zt.min()), float(zt.max())
            near = np.nonzero((S[:, 0] > x0 - reach) & (S[:, 0] < x1 + reach) & (S[:, 1] > z0 - reach) & (S[:, 1] < z1 + reach))[0]
            if len(near) == 0:
                near = np.arange(len(S))
            ys, xs = np.nonzero(m)
            px = xt[ys, xs][:, None]
            pz = zt[ys, xs][:, None]
            C = S[near]
            dd = (px - C[None, :, 0]) ** 2 + (pz - C[None, :, 1]) ** 2
            if dd.shape[1] == 1:
                o0 = np.zeros(dd.shape[0], int)
                o1 = o0
                a_ = dd[:, 0]
                b_ = np.full_like(a_, np.inf)
            else:
                order = np.argpartition(dd, 1, axis=1)[:, :2]
                a_ = np.take_along_axis(dd, order[:, :1], 1)[:, 0]
                b_ = np.take_along_axis(dd, order[:, 1:2], 1)[:, 0]
                swap = a_ > b_
                a_, b_ = np.where(swap, b_, a_), np.where(swap, a_, b_)
                o0 = np.where(swap, order[:, 1], order[:, 0])
                o1 = np.where(swap, order[:, 0], order[:, 1])
            yy = ys + ty
            xx = xs + tx
            d1[yy, xx] = np.sqrt(a_)
            d2[yy, xx] = np.sqrt(b_)
            i1[yy, xx] = near[o0]
            i2[yy, xx] = near[o1]
    return d1, d2, i1, i2


def lloyd(X, Z, sites, mask, iterations=2):
    """Lloyd relaxation (run on a coarse grid: only the centroids matter)."""
    for _ in range(iterations):
        _, _, idx, _ = nearest_two(X, Z, sites, mask)
        sel = idx >= 0
        ids = idx[sel]
        n = len(sites)
        cnt = np.bincount(ids, minlength=n).astype(np.float64)
        sx = np.bincount(ids, weights=X[sel], minlength=n)
        sz = np.bincount(ids, weights=Z[sel], minlength=n)
        sites = [(float(sx[k] / cnt[k]), float(sz[k] / cnt[k])) if cnt[k] > 0 else sites[k] for k in range(n)]
    return sites


def voronoi_edges(X, Z, sites, mask):
    """Distance to the nearest cell border (perpendicular bisector) and the cell index."""
    d1, d2, i1, i2 = nearest_two(X, Z, sites, mask)
    S = np.asarray(sites, np.float32)
    sel = mask & (i1 >= 0)
    edge = np.full(X.shape, np.inf, np.float32)
    if len(sites) > 1:
        a = S[i1[sel]]
        b = S[i2[sel]]
        sep = np.maximum(np.linalg.norm(a - b, axis=1), 1e-4)
        edge[sel] = (d2[sel] ** 2 - d1[sel] ** 2) / (2 * sep)
    return edge, i1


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
    sc = W / 2048.0  # noise lattices scale with the texture so the look does not depend on size

    # ---- regions ----------------------------------------------------------------------------
    s_floor = sd_polygon(X, Z, L.floor_outline())
    s_play = sd_polygon(X, Z, L.gold_outline())
    s_opp = sd_circle(X, Z, 0.0, -L.HERO_Z, L.HERO_RING_R)
    s_self = sd_circle(X, Z, 0.0, L.HERO_Z, L.HERO_RING_R)
    s_heroes = np.minimum(s_opp, s_self)

    seam = L.seam_path()
    # the seam and its branches stay near z = 0: evaluate their distance fields in a band only
    band_rows = np.nonzero(np.abs(zs) < 2.8)[0]
    rb = slice(int(band_rows[0]), int(band_rows[-1]) + 1)
    d_seam = np.full(X.shape, np.inf, np.float32)
    d_seam[rb], _ = d_polyline(X[rb], Z[rb], seam.points)
    seam_xs = np.array([p[0] for p in seam.points], np.float32)
    seam_zs = np.array([p[1] for p in seam.points], np.float32)
    seam_z = np.interp(X, seam_xs, seam_zs).astype(np.float32)
    upper = Z < seam_z
    d_branch = np.full(X.shape, np.inf, np.float32)
    for br in L.seam_branches():
        db, _ = d_polyline(X[rb], Z[rb], br.points)
        d_branch[rb] = np.minimum(d_branch[rb], db)

    inside_floor = s_floor < 0.45  # the floor mesh reaches under the rim
    in_play = s_play < 0
    on_dais = s_heroes < 0

    # Calm zone: the two unit rows (tokens, rune rings, effects read on top of it).
    row_reach = L.RING_R + 0.45
    calm_z = np.maximum(1 - smoothstep(row_reach - 0.5, row_reach + 0.35, np.abs(np.abs(Z) - L.ROW_Z)), 0)
    calm_x = 1 - smoothstep(L.ROW_EXTENT_X - 0.4, L.ROW_EXTENT_X + 0.6, np.abs(X))
    calm = (calm_z * calm_x).astype(np.float32)
    # How "edgy" a spot is: 0 in the middle of the play field, 1 at the floor edge.
    edginess = smoothstep(-2.2, -0.2, s_floor).astype(np.float32)

    # ---- irregular flagstones (crazy paving) -----------------------------------------------
    rnoise = wave_noise(seed + 5)

    def calm_at(x, z):
        cz = 1 - min(1.0, max(0.0, (abs(abs(z) - L.ROW_Z) - (row_reach - 0.5)) / 0.85))
        cx = 1 - min(1.0, max(0.0, (abs(x) - L.ROW_EXTENT_X + 0.4) / 1.0))
        return cz * cx

    def radius(x, z):
        # 1.0 … 1.65: bigger, quieter slabs under the rows, smaller broken ones toward the rim
        return 0.58 + 0.4 * rnoise(x, z) + 0.26 * calm_at(x, z)

    paving = inside_floor & ~on_dais
    coarse = 4
    Xc, Zc = X[::coarse, ::coarse], Z[::coarse, ::coarse]
    pav_c = paving[::coarse, ::coarse]

    def inside_pav(x, z):
        j = int((x - L.TEX_X0) * ppu) // coarse
        i = int((z - L.TEX_Z0) * ppu) // coarse
        return 0 <= i < pav_c.shape[0] and 0 <= j < pav_c.shape[1] and bool(pav_c[i, j])

    bounds = (L.TEX_X0, L.TEX_X1, L.TEX_Z0, L.TEX_Z1)
    # Slabs are laid a little wider than deep (ANISO squeezes x before the Voronoi), relaxed only
    # once so they stay irregular instead of settling into a honeycomb.
    ANISO = 0.8
    sites = poisson_var(prng, inside_pav, bounds, lambda x, z: radius(x, z) * (1.0 + 0.25 * (prng.random() - 0.5)))
    sq = [(x * ANISO, z) for x, z in sites]
    sq = lloyd(Xc * ANISO, Zc, sq, pav_c, iterations=1)
    # Joints wander: the cells are computed in softly warped coordinates.
    warp = 0.17
    WX = X * ANISO + (fbm(X.shape, max(2, int(6 * sc)), 3, nrng) - 0.5) * 2 * warp
    WZ = Z + (fbm(X.shape, max(2, int(6 * sc)), 3, nrng) - 0.5) * 2 * warp
    edge, cell = voronoi_edges(WX, WZ, sq, paving)
    edge = edge * (0.5 * (1 + ANISO))  # back to roughly world units
    # Some slabs are split by a straight cut through their middle: long straight joints and
    # squarish pieces break the cellular look (laid stone, not a honeycomb).
    srng = np.random.default_rng(seed + 9)
    n_sites = len(sq)
    do_split = srng.random(n_sites) < 0.42
    ang = srng.uniform(0, math.pi, n_sites).astype(np.float32)
    off = srng.uniform(-0.18, 0.18, n_sites).astype(np.float32)
    S = np.asarray(sq, np.float32)
    selc = cell >= 0
    cc = cell[selc]
    sd_cut = (WX[selc] - S[cc, 0]) * np.cos(ang[cc]) + (WZ[selc] - S[cc, 1]) * np.sin(ang[cc]) - off[cc]
    cut_on = do_split[cc]
    e_sel = edge[selc]
    edge[selc] = np.where(cut_on, np.minimum(e_sel, np.abs(sd_cut)), e_sel)
    cell[selc] = np.where(cut_on & (sd_cut > 0), cc + n_sites, cc)

    # Hero daises: a round stone with radial slabs.
    dais_ids = np.full(X.shape, -1, np.int32)
    for k, cz in enumerate((-L.HERO_Z, L.HERO_Z)):
        mask = inside_floor & (sd_circle(X, Z, 0.0, cz, L.HERO_RING_R) < 0)
        r = L.HERO_RING_R * 0.62
        ds = [(0.0, cz)] + [(math.cos(a) * r * 1.4, cz + math.sin(a) * r * 1.4) for a in np.linspace(0, 2 * math.pi, 9, endpoint=False) + 0.3]
        e, i1 = voronoi_edges(X, Z, ds, mask)
        sel = mask & (i1 >= 0)
        edge[sel] = e[sel]
        dais_ids[sel] = i1[sel] + 16 * k

    # Region borders are joints too (gold line, seam, dais rim, floor edge); slabs split at the
    # seam and the gold line take different colours on each side.
    border = np.minimum.reduce([np.abs(s_play), np.abs(s_heroes), np.abs(s_floor), d_seam])
    edge = np.minimum(edge, border)
    part = upper.astype(np.int32) * 2 + in_play.astype(np.int32)
    cid = np.where(cell >= 0, cell * 4 + part, 0)

    # Rounded slab corners (blurring the distance field opens the joints at the corners) and
    # irregular, chipped edges.
    # blur lowers the field only where it is concave (slab corners) -> min() rounds the corners
    # and keeps straight joints crisp
    edge = np.minimum(edge, blur(np.minimum(edge, 0.5), 0.065 * ppu))
    edge_n = edge + (fbm(X.shape, max(2, int(26 * sc)), 3, nrng) - 0.5) * 0.035
    chips = np.zeros(X.shape, np.float32)
    cand = np.argwhere((edge < 0.03) & inside_floor & (s_floor < -0.3))
    for k in nrng.choice(len(cand), size=min(220, len(cand)), replace=False):
        cy, cx = cand[k]
        if calm[cy, cx] > 0.6 and nrng.random() < 0.7:
            continue
        r = nrng.uniform(0.04, 0.12)
        rp = int(r * ppu) + 2
        y0, y1 = max(0, cy - rp), min(H, cy + rp + 1)
        x0, x1 = max(0, cx - rp), min(W, cx + rp + 1)
        sx = X[y0:y1, x0:x1] - X[cy, cx]
        sz = Z[y0:y1, x0:x1] - Z[cy, cx]
        ang = np.arctan2(sz, sx)
        rr = r * (0.75 + 0.25 * np.sin(ang * 3 + nrng.uniform(0, 6)))
        dd = np.sqrt(sx * sx + sz * sz)
        chips[y0:y1, x0:x1] = np.maximum(chips[y0:y1, x0:x1], rr - dd)
    edge_n = edge_n - np.minimum(np.clip(chips, 0, None) * 0.45, 0.014)

    # ---- base colour per slab ------------------------------------------------------------------
    n_ids = max(int(cid.max()) + 1, 1)
    crng = np.random.default_rng(seed + 1)
    pick = crng.integers(0, len(SLATE), n_ids)
    mixw = crng.random(n_ids).astype(np.float32)
    val = crng.normal(0, 0.06, n_ids).astype(np.float32)
    slate = np.stack(SLATE)
    band = np.stack(BAND)
    c_main = slate[pick] * (1 - 0.35 * mixw)[:, None] + slate[(pick + 1) % len(SLATE)] * (0.35 * mixw)[:, None]
    c_band = band[pick % len(BAND)]
    base = np.where(in_play[..., None], c_main[cid], c_band[cid])
    # value variation per slab: stronger toward the edges, calm under the rows
    vscale = 1.0 - 0.55 * calm
    base = base * (1 + val[cid] * vscale)[..., None]
    dsel = dais_ids >= 0
    if dsel.any():
        dc = np.stack(DAIS)[dais_ids[dsel] % 2] * (1 + crng.normal(0, 0.03, int(dsel.sum())).astype(np.float32))[:, None]
        base[dsel] = dc

    # painterly variation inside slabs: big soft mottling + brush strokes + painted detail
    mott = fbm(X.shape, max(2, int(9 * sc)), 4, nrng) - 0.5
    strokes = fbm(X.shape, max(2, int(36 * sc)), 3, nrng, aspect=4.0) - 0.5
    paint_amp = (0.6 + 0.4 * (1 - calm))
    base = base * (1 + (mott * 0.16 + strokes * 0.07) * paint_amp)[..., None]
    # broad lighter brush patches inside the slabs
    patches = smoothstep(0.55, 0.8, fbm(X.shape, max(2, int(16 * sc)), 3, nrng))
    base = base * (1 + patches * 0.045 * paint_amp)[..., None]
    hue = fbm(X.shape, max(2, int(5 * sc)), 2, nrng) - 0.5
    base[..., 0] *= 1 + hue * 0.05
    base[..., 2] *= 1 - hue * 0.03
    if detail is not None:
        lum = detail.mean(axis=2)
        lum = (lum - lum.mean()) / max(1e-4, lum.std())
        rep = 3.0  # world units per tile
        dv = sample_tiled(lum, X / rep, Z / rep)
        base = base * (1 + dv * (0.035 + 0.025 * (1 - calm)))[..., None]

    # slab pillow: a touch darker toward the joints, lighter in the middle
    pillow = smoothstep(0.0, 0.5, edge_n)
    base = base * (0.92 + 0.08 * pillow)[..., None]

    # ---- hairline cracks (fewer under the rows) --------------------------------------------------
    crack_d = np.full(X.shape, np.inf, np.float32)
    n_cracks = 0
    while n_cracks < 60 and len(cand):
        k = prng.randrange(0, len(cand))
        cy, cx = cand[k]
        if not inside_floor[cy, cx] or (calm[cy, cx] > 0.5 and prng.random() < 0.8):
            n_cracks += 1
            continue
        n_cracks += 1
        x, z = float(X[cy, cx]), float(Z[cy, cx])
        ang = prng.uniform(0, 2 * math.pi)
        pts = [(x, z)]
        for _s in range(prng.randint(3, 7)):
            ang += prng.uniform(-0.7, 0.7)
            step = prng.uniform(0.1, 0.28)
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
    crack_a = line_alpha(crack_d, 0.0075, px) * (0.75 - 0.35 * calm)
    crack_hi = line_alpha(np.abs(crack_d - 0.017), 0.006, px) * 0.22
    col = base * (1 - crack_a[..., None]) + CRACK * crack_a[..., None]
    col = col + (crack_hi * 0.07)[..., None]

    # ---- bevels, sand-coloured wear, joints and their occlusion ------------------------------------
    gy, gx = np.gradient(blur(np.minimum(edge, 0.4), 1.2 * sc + 0.4))
    gl = np.sqrt(gx * gx + gy * gy) + 1e-6
    nx, nz = -gx / gl, -gy / gl  # bevel faces outward, toward the joint
    lit = nx * LIGHT_DIR[0] + nz * LIGHT_DIR[1]
    jw = 0.014
    bev = 0.075
    contrast = 1.0 - 0.45 * calm
    bevel_prof = 1 - smoothstep(jw, jw + bev, edge_n)
    col = col * (1 + (np.where(lit > 0, lit * 0.24, lit * 0.13) * bevel_prof * contrast)[..., None])
    # warm sand wear on the lit lip of each slab (thin, subtle)
    lip = (1 - smoothstep(jw, jw + 0.035, edge_n)) * smoothstep(jw - px, jw + px, edge_n)
    wear_n = smoothstep(0.35, 0.75, fbm(X.shape, max(2, int(30 * sc)), 3, nrng))
    lip_light = np.clip(lit + 0.2, 0, 1) * lip * (0.16 * contrast)
    col = col + lip_light[..., None] * 0.6
    sand = np.clip(lit, 0, 1) * lip * wear_n * (0.5 * contrast)
    col = col * (1 - sand[..., None]) + SAND * sand[..., None]
    # ambient occlusion along the joints, then the joint itself
    ao = (1 - smoothstep(jw, jw + 0.055, edge_n)) * (0.16 * contrast)
    col = col * (1 - ao[..., None])
    joint_shadow = (1 - smoothstep(jw, jw + 0.04, edge_n)) * np.clip(-lit, 0, 1) * 0.12 * contrast
    col = col * (1 - joint_shadow[..., None])
    joint_a = (1 - smoothstep(jw - px, jw + px, edge_n)) * (1.0 - 0.3 * calm)
    col = col * (1 - joint_a[..., None]) + JOINT * joint_a[..., None]

    # ---- painted light -------------------------------------------------------------------------------
    rx = X / (L.FLOOR_SIDE + 1.0)
    rz = np.where(Z < 0, (Z + 0.3) / (L.FLOOR_FRONT + 0.2), Z / (L.FLOOR_FRONT + 1.6))
    radial = np.sqrt(rx * rx + rz * rz)
    light = 1.0 - 0.12 * smoothstep(0.35, 1.1, radial)
    ao_edge = 1 - 0.3 * (1 - smoothstep(0.0, 0.9, -s_floor))
    col = col * (light * ao_edge)[..., None]
    # violet shade toward the back edge (opponent side), cool blue toward the front
    side_t = smoothstep(-3.5, 3.5, Z)[..., None]
    tint_opp = np.array([1.02, 0.96, 1.03], np.float32)
    tint_self = np.array([0.95, 0.99, 1.04], np.float32)
    col = col * (tint_opp * (1 - side_t) + tint_self * side_t)
    back = smoothstep(-2.6, -4.6, Z)[..., None]
    col = col * (1 - back * np.array([0.08, 0.14, 0.06], np.float32))
    front = smoothstep(2.4, 4.9, Z)[..., None]
    col = col * (1 - front * np.array([0.11, 0.1, 0.06], np.float32))

    def screen(c, amount, colour):
        return 1 - (1 - c) * (1 - amount[..., None] * colour)

    # warm light ringing the hero daises (the token covers the centre; rows stay calm)
    for cz in (-L.HERO_Z, L.HERO_Z):
        dh = np.sqrt(X * X + (Z - cz) ** 2)
        warm = np.exp(-(((dh - L.HERO_RING_R - 0.15) / 0.75) ** 2)) * 0.2 * (1 - 0.7 * calm)
        col = screen(col, warm, WARM * 0.75)
    # ley seam bounce: magenta on the opponent side, teal on the player's, kept narrow
    seam_glow = np.exp(-((d_seam / 0.2) ** 2)) * 0.34 + np.exp(-((d_seam / 0.65) ** 2)) * 0.1
    seam_glow = seam_glow * (1 - 0.35 * calm)
    br_glow = np.exp(-((d_branch / 0.13) ** 2)) * 0.22
    glow_col = np.where(upper[..., None], GLOW_OPP[None, None, :], GLOW_SELF[None, None, :])
    g = (seam_glow + br_glow)[..., None]
    col = 1 - (1 - col) * (1 - g * glow_col * 0.85)
    # teal pools by the crystal spires
    for (cx, cz, *_rest) in L.CRYSTAL_SPIRES:
        dc = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2)
        cg = np.exp(-((dc / 1.45) ** 2)) * 0.28 + np.exp(-((dc / 0.7) ** 2)) * 0.16
        col = screen(col, cg, GLOW_CRYSTAL)

    # keep the slate a little greyer than the paint above (reference saturation ≈ 0.17)
    lum = col.mean(axis=2, keepdims=True)
    col = lum + (col - lum) * 0.9

    # ---- seam groove (the emissive core is a 3D ribbon on top) ------------------------------------
    groove = line_alpha(d_seam, 0.03, px)
    col = col * (1 - groove[..., None]) + SEAM_GROOVE * groove[..., None]
    br_groove = line_alpha(d_branch, 0.018, px) * 0.85
    col = col * (1 - br_groove[..., None]) + SEAM_GROOVE * br_groove[..., None]

    # ---- gold inlay: one thin engraved line, rings round the daises, diamond ornaments ------------
    def gold_line(sdf, half, clip=None, win=(slice(None), slice(None))):
        """Draws an engraved gold strip along the zero set of `sdf` (computed on window `win`);
        only the pixels near the line are touched."""
        d = np.abs(sdf)
        m = d < half + 3 * px
        if clip is not None:
            m &= clip > 0
        if not m.any():
            return
        dd = d[m]
        a = line_alpha(dd, half, px)
        o = line_alpha(dd, half + px * 1.4, px) * 0.8  # engraved groove around the gold
        if clip is not None:
            c = clip[m]
            a = a * c
            o = o * c
        t = np.clip(sdf[m] / half, -1, 1)  # across the strip
        shade = np.clip(1 - t * t, 0, 1)
        lightside = np.clip(-t, 0, 1)
        gc = GOLD_DARK * (1 - shade[:, None]) + GOLD_MID * shade[:, None]
        hl = (lightside * shade * 0.6)[:, None]
        gc = gc * (1 - hl) + GOLD_HI * hl
        sub = col[win]
        v = sub[m]
        v = v * (1 - o[:, None]) + GOLD_EDGE * o[:, None]
        v = v * (1 - a[:, None]) + gc * a[:, None]
        sub[m] = v

    def window(cx, cz, r):
        j0 = max(0, int((cx - r - L.TEX_X0) * ppu))
        j1 = min(W, int((cx + r - L.TEX_X0) * ppu) + 2)
        i0 = max(0, int((cz - r - L.TEX_Z0) * ppu))
        i1 = min(H, int((cz + r - L.TEX_Z0) * ppu) + 2)
        return (slice(i0, i1), slice(j0, j1))

    inside_clip = (s_floor < -0.05).astype(np.float32)
    gold_line(np.minimum(s_play, s_heroes), GOLD_HALF, clip=inside_clip)
    gold_line(s_opp, RING_HALF, clip=inside_clip)
    gold_line(s_self, RING_HALF, clip=inside_clip)

    # single zig-zag chevrons from the front corners of the inlay out toward the rim (reference)
    for sx in (-1, 1):
        cx = sx * (L.GOLD_X - L.GOLD_CHAMFER_FRONT * 0.5)
        cz = L.GOLD_FRONT - L.GOLD_CHAMFER_FRONT * 0.5
        dirx, dirz = sx * 0.70710678, 0.70710678
        pts = [(cx, cz)]
        x, z = cx, cz
        for along, off in ((0.28, 0.0), (0.2, 0.17), (0.2, -0.17), (0.26, 0.0)):
            x += dirx * along - dirz * off
            z += dirz * along + dirx * off
            pts.append((x, z))
        end_inside = sd_polygon(np.array([[x]], np.float32), np.array([[z]], np.float32), L.floor_outline())[0, 0] < -0.1
        if not end_inside:
            continue  # this corner falls away into the void (no room for the ornament)
        dz, _ = d_polyline(X, Z, pts)
        gold_line(dz, RING_HALF, clip=(s_floor < -0.03).astype(np.float32))

    def diamond(cx, cz, a, gem=True):
        w = window(cx, cz, a + 0.1)
        Xw, Zw = X[w], Z[w]
        sub = col[w]
        d = (np.abs(Xw - cx) + np.abs(Zw - cz) - a) * 0.70710678
        fill = line_alpha(d, 0.0, px)
        sub[...] = sub * (1 - fill[..., None]) + ENAMEL * fill[..., None]
        gold_line(d + GOLD_HALF * 0.9, GOLD_HALF * 0.9, win=w)
        if gem:
            dg = (np.abs(Xw - cx) + np.abs(Zw - cz) - a * 0.42) * 0.70710678
            ga = line_alpha(dg, 0.0, px)
            shade = np.clip(1 - (Zw - cz + Xw - cx) / (a * 0.6), 0.4, 1.4)
            sub[...] = sub * (1 - ga[..., None]) + (GEM_VIOLET * shade[..., None]) * ga[..., None]

    # mid-left / mid-right where the seam meets the inlay
    for sx in (-1, 1):
        diamond(sx * L.GOLD_X, 0.0, 0.24)
    # small ornaments at the chamfer corners of the inlay
    for cx, cz in L.gold_outline():
        diamond(cx, cz, 0.105, gem=False)
    # the seam's source: a small inlaid diamond in a frame on the left nub
    nub_x = L.FLOOR_LEFT - L.LEFT_NUB * 0.35
    w = window(nub_x, 0.0, 0.45)
    frame = np.maximum(np.abs(X[w] - nub_x), np.abs(Z[w])) - 0.32
    gold_line(frame, RING_HALF, clip=(s_floor[w] < -0.01).astype(np.float32), win=w)
    diamond(nub_x, 0.0, 0.2)

    # ---- outside the floor (under the rim) ------------------------------------------------------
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
