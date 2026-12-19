"""Paints the battlefield floor texture: large, calm grey-lilac flagstones (random laid paving),
a broad double gold inlay band with diamond nodes and corner flourishes, the ley seam groove and
painted light. Pure numpy (runs inside Blender's Python and in a plain interpreter).

The floor is shown UNLIT in game (`M_Unlit`), so this texture is the final colour: albedo ×
painted light, the way the style bible asks ("painted with the lighting baked in"). Joints,
bevels and ornaments are painted from distance fields of the same layout the 3D rim is built
from (`board_layout.py`), so the inlay and the slabs line up exactly with the gameplay slots.

Look (reference battlefield.png, round 3 notes): a light, warm grey-lilac floor of LARGE
flagstones (about 2 units across, 6-8 over the board width) laid as random paving with slanted
cuts and T-junctions; soft, low-contrast joints with a faint lit lip; gentle painterly value changes from stone
to stone; almost no cracks. Between the gold band and the rim a border course of stones is cut
square to the band. The gold band follows `L.gold_outline()` (its centre line, densely sampled,
curved corners): a thick outer line and a thin inner line with a dark groove between, diamond
nodes placed by arc length, leaf flourishes at the corner curves and a medallion where the seam
leaves the left edge. Coloured spill stays subtle: teal by the crystal spires, magenta / teal
along the seam, warm round the hero daises. The unit rows sit on the calmest stone.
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

# Palette (sRGB). Reference stone tops ≈ #8C88AA (140, 136, 170): light, warm grey-lilac.
SLATE = [hex_rgb(h) for h in ("#8E8AAD", "#928CAE", "#8888AC", "#968EAC", "#8B8BAE", "#908BAA", "#898DB0", "#9A90AC")]
BAND = [hex_rgb(h) for h in ("#817DA1", "#8681A3", "#7E7C9F")]  # border course outside the gold band
DAIS = [hex_rgb(h) for h in ("#9490B1", "#9993B3")]  # hero daises, a touch lighter
LILAC_HI = hex_rgb("#C2B8DA")  # painterly light patches
JOINT_MUL = np.array([0.5, 0.5, 0.6], np.float32)  # joints darken the stone (reference: thin, soft joints)
#: Stone contrast (reference battlefield.png, floor luminance stddev ≈ 21 on 0..255): per-stone
#: value spread, a few clearly lighter / darker slabs, lighter worn centres, darker joints.
STONE_VAL_SD, STONE_VAL_MAX = 0.045, 0.1
ODD_SLABS, ODD_VAL = 0.1, 0.08
STONE_GAIN = 1.0
#: Joint profile: line width (world units), line strength, bevel shade and occlusion. The joints
#: end up about a quarter to a third darker than the slab, never near-black.
JOINT_W, JOINT_A, JOINT_SHADE, JOINT_AO = 0.012, 0.5, 0.11, 0.07
PILLOW_LO, PILLOW_SPAN = 0.92, 0.1  # worn lighter centres
CRACK_DARK = 0.45
TILE_SCALE = 0.84  # flagstone size (reference: somewhat smaller, more irregular stones)
SAND = hex_rgb("#E6D6B4")  # faint warm wear on lit slab lips
GOLD_DARK = hex_rgb("#8A5A1C")
GOLD_MID = hex_rgb("#E3B04A")
GOLD_HI = hex_rgb("#FFE9A8")
GOLD_EDGE = hex_rgb("#2E2640")  # engraved edge the gold sits in
GROOVE = hex_rgb("#2F2955")  # dark groove between the band's two lines
ENAMEL = hex_rgb("#2B2557")
GEM_VIOLET = hex_rgb("#B57BFF")
GEM_MAGENTA = hex_rgb("#E05AD8")
SEAM_GROOVE = hex_rgb("#2A2350")
GLOW_OPP = hex_rgb("#E83FCB")
GLOW_SELF = hex_rgb("#2EE6D6")
GLOW_CRYSTAL = hex_rgb("#35E3D8")
WARM = hex_rgb("#FFC27A")
OUTSIDE = hex_rgb("#3E4262")

# Gold band profile across L.gold_outline() (signed offset, + = outward): a thick outer line, a
# darker channel, a thin inner line. Total 0.16 wide (≈ 4× the round-2 line).
BAND_OUTER = (0.05, 0.03)  # (centre offset, half width)
BAND_INNER = (-0.062, 0.018)
BAND_LO, BAND_HI = -0.08, 0.08
GROOVE_LO, GROOVE_HI = BAND_INNER[0] + BAND_INNER[1], BAND_OUTER[0] - BAND_OUTER[1]
RING_HALF = 0.016  # thin gold ring round the hero daises

LIGHT_DIR = np.array([-0.6, -0.8], np.float32)  # painted light from the upper left (toward -x, -z)
LIGHT_DIR /= np.linalg.norm(LIGHT_DIR)


def upsample(c: np.ndarray, H: int, W: int, f: int) -> np.ndarray:
    """Bilinear upsample of a field sampled at the full-resolution pixels (f·i, f·j)."""
    iy = np.arange(H, dtype=np.float32) / f
    ix = np.arange(W, dtype=np.float32) / f
    y0 = np.minimum(iy.astype(np.int32), c.shape[0] - 1)
    x0 = np.minimum(ix.astype(np.int32), c.shape[1] - 1)
    y1 = np.minimum(y0 + 1, c.shape[0] - 1)
    x1 = np.minimum(x0 + 1, c.shape[1] - 1)
    fy = np.clip(iy - y0, 0, 1)[:, None]
    fx = np.clip(ix - x0, 0, 1)[None, :]
    top = c[y0][:, x0] * (1 - fx) + c[y0][:, x1] * fx
    bot = c[y1][:, x0] * (1 - fx) + c[y1][:, x1] * fx
    return (top * (1 - fy) + bot * fy).astype(np.float32)


def nearest_two(X, Z, sites, mask):
    """d1, d2 (distances to nearest / second nearest site) and their indices, inside mask only."""
    h, w = X.shape
    d1 = np.full((h, w), np.inf, np.float32)
    d2 = np.full((h, w), np.inf, np.float32)
    i1 = np.full((h, w), -1, np.int32)
    i2 = np.full((h, w), -1, np.int32)
    ys, xs = np.nonzero(mask)
    if len(sites) < 2 or len(ys) == 0:
        return d1, d2, i1, i2
    S = np.asarray(sites, np.float32)
    px = X[ys, xs][:, None]
    pz = Z[ys, xs][:, None]
    dd = (px - S[None, :, 0]) ** 2 + (pz - S[None, :, 1]) ** 2
    order = np.argsort(dd, axis=1)[:, :2]
    a = np.take_along_axis(dd, order[:, :1], 1)[:, 0]
    b = np.take_along_axis(dd, order[:, 1:2], 1)[:, 0]
    d1[ys, xs] = np.sqrt(a)
    d2[ys, xs] = np.sqrt(b)
    i1[ys, xs] = order[:, 0]
    i2[ys, xs] = order[:, 1]
    return d1, d2, i1, i2


def voronoi_edges(X, Z, sites, mask):
    """Distance to the nearest cell border (perpendicular bisector) and the cell index."""
    d1, d2, i1, i2 = nearest_two(X, Z, sites, mask)
    S = np.asarray(sites, np.float32)
    sel = mask & (i1 >= 0)
    edge = np.full(X.shape, np.inf, np.float32)
    a = S[i1[sel]]
    b = S[i2[sel]]
    sep = np.maximum(np.linalg.norm(a - b, axis=1), 1e-4)
    edge[sel] = (d2[sel] ** 2 - d1[sel] ** 2) / (2 * sep)
    return edge, i1


def band_nodes(poly, inside_test):
    """Ornament positions from the band's own geometry (densely sampled closed polyline).

    Returns (flourishes, nodes, gems): flourishes at the middle of each corner curve, small nodes
    where each curve starts and ends, at the middle of the straight runs and where the band
    meets the hero daises; gem nodes where the band crosses the seam (z = 0). Each entry is
    (x, z, tx, tz, nx, nz) with the unit tangent and the OUTWARD unit normal."""
    P = np.asarray(poly, np.float64)
    n = len(P)
    seg = np.roll(P, -1, axis=0) - P
    sl = np.hypot(seg[:, 0], seg[:, 1])
    cum = np.concatenate([[0.0], np.cumsum(sl)])
    perim = float(cum[-1])
    ang = np.arctan2(seg[:, 1], seg[:, 0])
    turn = (ang - np.roll(ang, 1) + math.pi) % (2 * math.pi) - math.pi
    kap = np.abs(turn) / np.maximum(0.5 * (sl + np.roll(sl, 1)), 1e-6)
    sv = cum[:-1]
    ks = np.array([kap[np.abs(((sv - sv[i] + perim / 2) % perim) - perim / 2) <= 0.3].mean() for i in range(n)])
    curved = ks > 0.2

    def at(s):
        s = s % perim
        i = int(min(np.searchsorted(cum, s, side="right") - 1, n - 1))
        t = (s - cum[i]) / sl[i]
        x, z = P[i] + seg[i] * t
        tx, tz = seg[i] / sl[i]
        nx, nz = tz, -tx
        if inside_test(x + nx * 0.05, z + nz * 0.05):
            nx, nz = -nx, -nz
        return (float(x), float(z), float(tx), float(tz), float(nx), float(nz))

    runs = []
    if curved.any() and not curved.all():
        start = int(np.argmin(curved))
        cur = None
        for k in range(n + 1):
            i = (start + k) % n
            s = (sv[i] - sv[start]) % perim if k < n else perim
            if k < n and curved[i]:
                cur = [s, s] if cur is None else [cur[0], s]
            elif cur is not None:
                runs.append(cur)
                cur = None
        merged = []
        for r in runs:  # a chamfer corner is two fillets with a short straight between: one corner
            if merged and r[0] - merged[-1][1] < 1.3:
                merged[-1][1] = r[1]
            else:
                merged.append(list(r))
        if len(merged) > 1 and merged[0][0] + perim - merged[-1][1] < 1.3:  # a corner across the wrap
            merged[0][0] = merged[-1][0] - perim
            merged.pop()
        runs = [(a + sv[start], b + sv[start]) for a, b in merged if b - a > 0.4]

    flourishes = [at(0.5 * (a + b)) for a, b in runs]
    nodes = [at(a) for a, b in runs] + [at(b) for a, b in runs]
    straight_mids = []
    for k in range(len(runs)):
        a = runs[k][1]
        b = runs[(k + 1) % len(runs)][0]
        if b <= a:
            b += perim
        straight_mids.append(at(0.5 * (a + b)))

    gems = []
    junctions = []
    for i in range(n):
        (ax, az), (bx, bz) = P[i], P[(i + 1) % n]
        if (az < 0) != (bz < 0):
            t = az / (az - bz)
            gems.append(at(cum[i] + t * sl[i]))
        for hz in L.HERO_ZS:
            da = math.hypot(ax, az - hz) - L.HERO_RING_R
            db = math.hypot(bx, bz - hz) - L.HERO_RING_R
            if (da < 0) != (db < 0):
                t = da / (da - db)
                junctions.append(at(cum[i] + t * sl[i]))

    def far(p, others, r):
        return all(math.hypot(p[0] - o[0], p[1] - o[1]) > r for o in others)

    def off_dais(p, margin):
        return all(math.hypot(p[0], p[1] - hz) > L.HERO_RING_R + margin for hz in L.HERO_ZS)

    keep = [p for p in straight_mids if far(p, gems, 1.0) and off_dais(p, 0.4)]
    nodes = [p for p in nodes if off_dais(p, 0.3) and far(p, gems, 0.5)]
    nodes += [p for p in keep if far(p, nodes, 0.6)] + junctions
    return flourishes, nodes, gems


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

    def mix(a, b, t):
        return a * (1 - t[..., None]) + b * t[..., None]

    # ---- regions ----------------------------------------------------------------------------
    # The outlines are dense polylines (curved corners): their signed distances are evaluated on a
    # 1/4 grid and upsampled (bilinear error ≪ 1 px along smooth curves).
    f = 4
    Xc, Zc = X[::f, ::f], Z[::f, ::f]
    floor_poly = L.floor_outline()
    gold_poly = L.gold_outline()
    s_floor = upsample(sd_polygon(Xc, Zc, floor_poly), H, W, f)
    s_play = upsample(sd_polygon(Xc, Zc, gold_poly), H, W, f)
    s_opp = sd_circle(X, Z, 0.0, L.HERO_ZS[0], L.HERO_RING_R)
    s_self = sd_circle(X, Z, 0.0, L.HERO_ZS[1], L.HERO_RING_R)
    s_heroes = np.minimum(s_opp, s_self)
    s_band = np.minimum(s_play, s_heroes)  # the band runs round the outer half of each dais

    seam = L.seam_path()
    # the seam and its branches stay near z = 0: evaluate their distance fields in a band only
    band_rows = np.nonzero(np.abs(zs) < 2.8)[0]
    rb = slice(int(band_rows[0]), int(band_rows[-1]) + 1)
    d_seam = np.full(X.shape, np.inf, np.float32)
    d_seam[rb], _ = d_polyline(X[rb], Z[rb], seam.points)
    seam_xs = np.array([p[0] for p in seam.points], np.float32)
    seam_zs = np.array([p[1] for p in seam.points], np.float32)
    seam_col = np.interp(xs, seam_xs, seam_zs).astype(np.float32)
    upper = Z < seam_col[None, :]
    d_branch = np.full(X.shape, np.inf, np.float32)
    for br in L.seam_branches():
        db, _ = d_polyline(X[rb], Z[rb], br.points)
        d_branch[rb] = np.minimum(d_branch[rb], db)

    inside_floor = s_floor < 0.45  # the floor mesh reaches under the rim
    on_dais = s_heroes < 0

    # Calm zone: the two unit rows (tokens, rune rings, effects read on top of it).
    row_reach = L.RING_R + 0.45
    d_row = np.minimum.reduce([np.abs(Z - rz) for rz in L.ROW_ZS])  # rows are asymmetric
    calm_z = np.maximum(1 - smoothstep(row_reach - 0.5, row_reach + 0.35, d_row), 0)
    calm_x = 1 - smoothstep(L.ROW_EXTENT_X - 0.4, L.ROW_EXTENT_X + 0.6, np.abs(X))
    calm = (calm_z * calm_x).astype(np.float32)

    # ---- large irregular flagstones ----------------------------------------------------------------
    # Random guillotine paving: the floor is split by slightly slanted cuts until every piece is
    # about one flagstone (≈ 1.8 × 1.3 units, smaller toward the rim). Every piece is convex, so its
    # joint distance is simply the nearest of its ancestors' cut lines; T-junctions and partly
    # aligned joints give the laid-flagstone look of the reference. The seam is the first cut.
    frng = random.Random(seed + 21)
    lab = np.where(upper, 1, 2).astype(np.int32)
    edge = np.full(X.shape, np.inf, np.float32)
    stack = [(1, L.TEX_X0, L.TEX_X1, L.TEX_Z0, 0.0), (2, L.TEX_X0, L.TEX_X1, 0.0, L.TEX_Z1)]
    next_label = 3
    vcuts: list[tuple[float, float, float]] = []
    while stack:
        node, bx0, bx1, bz0, bz1 = stack.pop()
        w, h = bx1 - bx0, bz1 - bz0
        cxm, czm = 0.5 * (bx0 + bx1), 0.5 * (bz0 + bz1)
        rim = abs(czm) > 3.1 or abs(cxm) > 5.9
        tw = frng.uniform(1.7, 2.7) * (0.72 if rim else 1.0) * TILE_SCALE
        th = frng.uniform(1.25, 1.9) * (0.78 if rim else 1.0) * TILE_SCALE
        if w <= tw and h <= th:
            # a leaf: now and then clip one corner off (a small wedge stone), away from the rows
            if frng.random() < 0.4 and (rim or min(abs(czm - rz) for rz in L.ROW_ZS) > 1.2):
                win = (
                    slice(max(0, int((bz0 - 0.5 - L.TEX_Z0) * ppu)), min(H, int((bz1 + 0.5 - L.TEX_Z0) * ppu) + 1)),
                    slice(max(0, int((bx0 - 0.5 - L.TEX_X0) * ppu)), min(W, int((bx1 + 0.5 - L.TEX_X0) * ppu) + 1)),
                )
                sub = lab[win]
                m = sub == node
                if m.any():
                    qx = bx0 if frng.random() < 0.5 else bx1
                    qz = bz0 if frng.random() < 0.5 else bz1
                    ax_, az_ = qx + (cxm - qx) * frng.uniform(0.45, 0.75), qz
                    bx_, bz_ = qx, qz + (czm - qz) * frng.uniform(0.45, 0.8)
                    ex, ez = bx_ - ax_, bz_ - az_
                    ln = math.hypot(ex, ez)
                    d = ((X[win][m] - ax_) * ez - (Z[win][m] - az_) * ex) / ln
                    dc = ((qx - ax_) * ez - (qz - az_) * ex) / ln  # the corner's side
                    sub[m] = np.where(np.sign(d) == np.sign(dc), next_label, node)
                    ew = edge[win]
                    ew[m] = np.minimum(ew[m], np.abs(d))
                    next_label += 1
            continue
        win = (
            slice(max(0, int((bz0 - 0.6 - L.TEX_Z0) * ppu)), min(H, int((bz1 + 0.6 - L.TEX_Z0) * ppu) + 1)),
            slice(max(0, int((bx0 - 0.6 - L.TEX_X0) * ppu)), min(W, int((bx1 + 0.6 - L.TEX_X0) * ppu) + 1)),
        )
        sub = lab[win]
        m = sub == node
        if not m.any():
            continue
        Xw, Zw = X[win][m], Z[win][m]
        if w / tw >= h / th:
            for _try in range(5):  # keep clear of cross joints with the pieces above / below
                xc = bx0 + w * frng.uniform(0.36, 0.64)
                if not any(abs(xc - vx) < 0.4 and (abs(bz0 - vz1) < 0.15 or abs(bz1 - vz0) < 0.15) for vx, vz0, vz1 in vcuts):
                    break
            sl = frng.uniform(-0.38, 0.38)
            d = ((Xw - xc) - sl * (Zw - czm)) / math.sqrt(1 + sl * sl)
            vcuts.append((xc, bz0, bz1))
            kids = [(bx0, xc, bz0, bz1), (xc, bx1, bz0, bz1)]
        else:
            zc = bz0 + h * frng.uniform(0.38, 0.62)
            sl = frng.uniform(-0.2, 0.2)
            d = ((Zw - zc) - sl * (Xw - cxm)) / math.sqrt(1 + sl * sl)
            kids = [(bx0, bx1, bz0, zc), (bx0, bx1, zc, bz1)]
        sub[m] = np.where(d < 0, next_label, next_label + 1)
        ew = edge[win]
        ew[m] = np.minimum(ew[m], np.abs(d))
        stack.append((next_label, *kids[0]))
        stack.append((next_label + 1, *kids[1]))
        next_label += 2
    sid = lab

    # Border course between the band and the rim: stones cut square to the band (arc length
    # along the band's centre line; the phase is upsampled as cos/sin so the wrap stays clean).
    closed = list(gold_poly) + [gold_poly[0]]
    _, arc_c = d_polyline(Xc, Zc, closed)
    perim = float(sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(closed[:-1], closed[1:])))
    ph = arc_c * (2 * math.pi / perim)
    arc = (np.arctan2(upsample(np.sin(ph), H, W, f), upsample(np.cos(ph), H, W, f)) % (2 * math.pi)) * (perim / (2 * math.pi))
    brng = random.Random(seed + 23)

    def arc_joints(shift):
        js = [shift]
        while js[-1] < shift + perim - 1.2:
            js.append(js[-1] + brng.uniform(0.8, 1.4))
        return np.sort(np.asarray(js) % perim)

    ja, jb = arc_joints(0.0), arc_joints(0.55)
    strip = (s_play > 0) & inside_floor & ~on_dais
    sa = arc[strip]
    ss = s_play[strip]

    def cyclic(js, a):
        i = np.searchsorted(js, a)
        n = len(js)
        dp = (a - js[(i - 1) % n]) % perim
        dn = (js[i % n] - a) % perim
        return np.minimum(dp, dn), i % n

    da, ia = cyclic(ja, sa)
    dbb, ib = cyclic(jb, sa)
    in_b = ss > 0.85  # a second course where the floor is wide (right-hand prop ledge)
    e_strip = np.where(in_b, dbb, da) * (1 + 0.25 * ss)
    edge[strip] = np.minimum(e_strip, np.abs(ss - 0.85))
    sid[strip] = np.where(in_b, 6000 + ib, 5000 + ia)

    # Hero daises: a round stone with radial slabs.
    for k, cz in enumerate(L.HERO_ZS):
        mask = inside_floor & (sd_circle(X, Z, 0.0, cz, L.HERO_RING_R) < 0)
        r = L.HERO_RING_R * 0.62
        ds = [(0.0, cz)] + [(math.cos(a) * r * 1.4, cz + math.sin(a) * r * 1.4) for a in np.linspace(0, 2 * math.pi, 9, endpoint=False) + 0.3]
        e, i1 = voronoi_edges(X, Z, ds, mask)
        sel = mask & (i1 >= 0)
        edge[sel] = e[sel]
        sid[sel] = 7000 + 16 * k + i1[sel]

    # Region borders are joints too: the band's two edges, the dais rim, the floor edge, the seam.
    # (The band is ≥ 0.448 from every unit ring edge: board_layout keeps that clearance.)
    band_border = np.maximum(np.abs(s_band) - BAND_HI - 0.004, 0)
    border = np.minimum.reduce([band_border, np.abs(s_heroes), np.abs(s_floor), d_seam])
    edge = np.minimum(edge, border)
    # rounded slab corners: blur lowers the field only where it is concave (corners), min() keeps
    # the straight joints crisp
    edge_sharp = edge
    edge = np.minimum(edge, blur(np.minimum(edge, 0.5), 0.07 * ppu))
    corner = edge_sharp - edge  # > 0 only just inside a stone's corners
    edge_n = edge + (fbm(X.shape, max(2, int(26 * sc)), 3, nrng) - 0.5) * 0.024
    # chipped stone corners (faint and rare under the rows)
    chips = np.zeros(X.shape, np.float32)
    cand = np.argwhere((corner > 0.012) & (edge < 0.05) & inside_floor & (s_floor < -0.3))
    for k in nrng.choice(len(cand), size=min(260, len(cand)), replace=False):
        cy, cx = cand[k]
        if calm[cy, cx] > 0.5 and nrng.random() < 0.75:
            continue
        r = nrng.uniform(0.05, 0.11) * (0.6 if calm[cy, cx] > 0.5 else 1.0)
        rp = int(r * ppu) + 2
        y0, y1 = max(0, cy - rp), min(H, cy + rp + 1)
        x0, x1 = max(0, cx - rp), min(W, cx + rp + 1)
        sx = X[y0:y1, x0:x1] - X[cy, cx]
        sz = Z[y0:y1, x0:x1] - Z[cy, cx]
        ang = np.arctan2(sz, sx)
        rr = r * (0.75 + 0.25 * np.sin(ang * 3 + nrng.uniform(0, 6)))
        chips[y0:y1, x0:x1] = np.maximum(chips[y0:y1, x0:x1], rr - np.sqrt(sx * sx + sz * sz))
    edge_n = edge_n - np.minimum(np.clip(chips, 0, None) * 0.5, 0.018)

    # ---- base colour per stone ------------------------------------------------------------------
    n_ids = int(sid.max()) + 1
    ids = np.arange(n_ids)
    crng = np.random.default_rng(seed + 1)
    slate = np.stack(SLATE)
    band = np.stack(BAND)
    pick = crng.integers(0, len(SLATE), n_ids)
    mixw = crng.random(n_ids).astype(np.float32)[:, None]
    val = np.clip(crng.normal(0, STONE_VAL_SD, n_ids), -STONE_VAL_MAX, STONE_VAL_MAX).astype(np.float32)
    odd = crng.random(n_ids) < ODD_SLABS  # a few clearly lighter or darker slabs
    val = np.where(odd, val + np.sign(crng.uniform(-1, 1, n_ids)) * ODD_VAL, val).astype(np.float32)
    # per-stone hue: some a little warmer / pinker, some cooler / bluer
    warm_cool = crng.uniform(-1, 1, n_ids).astype(np.float32)[:, None]
    pinkish = crng.uniform(-1, 1, n_ids).astype(np.float32)[:, None]
    stone_tint = 1 + warm_cool * np.array([0.028, 0.005, -0.024], np.float32) + pinkish * np.array([0.022, -0.015, 0.015], np.float32)
    c_main = slate[pick] * (1 - 0.4 * mixw) + slate[(pick + 1) % len(SLATE)] * (0.4 * mixw)
    c_band = band[pick % len(BAND)]
    c_dais = np.stack(DAIS)[ids % 2]
    is_band = (ids >= 5000) & (ids < 7000)
    is_dais = ids >= 7000
    table = np.where(is_band[:, None], c_band, np.where(is_dais[:, None], c_dais, c_main))
    val = np.where(is_dais, val * 0.4, val)
    stone_tint = np.where(is_dais[:, None], 1.0, stone_tint)
    tint_px = 1 + (stone_tint[sid] - 1) * (1.0 - 0.3 * calm)[..., None]
    base = table[sid] * tint_px * (1 + val[sid] * (1.0 - 0.3 * calm))[..., None]
    # each stone carries a soft painted gradient (one side catches more light)
    fl = inside_floor.ravel()
    sidf = sid.ravel()[fl]
    cnt_ = np.maximum(np.bincount(sidf, minlength=n_ids), 1)
    cx_ = np.bincount(sidf, weights=X.ravel()[fl], minlength=n_ids) / cnt_
    cz_ = np.bincount(sidf, weights=Z.ravel()[fl], minlength=n_ids) / cnt_
    ga = crng.uniform(0, 2 * math.pi, n_ids)
    gx_, gz_ = np.cos(ga) * 0.035, np.sin(ga) * 0.035
    grad = np.clip((X - cx_[sid]) * gx_[sid] + (Z - cz_[sid]) * gz_[sid], -0.045, 0.045)
    base = base * (1 + grad)[..., None]

    # painterly variation inside stones: big soft mottling, brush strokes, light lilac patches
    mott = fbm(X.shape, max(2, int(9 * sc)), 4, nrng) - 0.5
    strokes = fbm(X.shape, max(2, int(36 * sc)), 3, nrng, aspect=4.0) - 0.5
    paint_amp = 0.65 + 0.35 * (1 - calm)
    base = base * (1 + (mott * 0.13 + strokes * 0.06) * paint_amp)[..., None]
    patches = smoothstep(0.56, 0.82, fbm(X.shape, max(2, int(14 * sc)), 3, nrng)) * paint_amp
    base = mix(base, LILAC_HI, patches * 0.11)
    hue = fbm(X.shape, max(2, int(5 * sc)), 2, nrng) - 0.5
    base[..., 0] *= 1 + hue * 0.04
    base[..., 2] *= 1 - hue * 0.025
    if detail is not None:
        lum = detail.mean(axis=2)
        lum = (lum - lum.mean()) / max(1e-4, lum.std())
        rep = 3.0  # world units per tile
        dv = sample_tiled(lum, X / rep, Z / rep)
        base = base * (1 + dv * (0.028 + 0.02 * (1 - calm)))[..., None]
    pillow = smoothstep(0.0, 0.45, edge_n)  # worn lighter centres, darker toward the joints
    col = base * (PILLOW_LO + PILLOW_SPAN * pillow)[..., None]

    # ---- hairline cracks: 1-2 on some of the large stones, faint in the calm zones ----------------
    hrng = random.Random(seed + 31)
    area = cnt_ * (px * px)
    for st in range(n_ids):
        if is_band[st] or is_dais[st] or area[st] < 2.0 or hrng.random() > 0.4:
            continue
        ccx, ccz = float(cx_[st]), float(cz_[st])
        for _c in range(hrng.randint(1, 2)):
            th = hrng.uniform(0, 2 * math.pi)
            r = 0.0
            while r < 2.5:  # walk out from the centre to the stone's edge
                i = int((ccz + math.sin(th) * r - L.TEX_Z0) * ppu)
                j = int((ccx + math.cos(th) * r - L.TEX_X0) * ppu)
                if not (0 <= i < H and 0 <= j < W) or sid[i, j] != st or edge[i, j] < 0.04:
                    break
                r += 0.03
            x, z = ccx + math.cos(th) * max(r - 0.02, 0), ccz + math.sin(th) * max(r - 0.02, 0)
            a_ = th + math.pi + hrng.uniform(-0.5, 0.5)
            pts = [(x, z)]
            for _s in range(hrng.randint(3, 5)):
                a_ += hrng.uniform(-0.45, 0.45)
                step = hrng.uniform(0.12, 0.22)
                x += math.cos(a_) * step
                z += math.sin(a_) * step
                pts.append((x, z))
            j0 = max(0, int((min(p[0] for p in pts) - L.TEX_X0) * ppu) - 4)
            j1 = min(W, int((max(p[0] for p in pts) - L.TEX_X0) * ppu) + 5)
            i0 = max(0, int((min(p[1] for p in pts) - L.TEX_Z0) * ppu) - 4)
            i1_ = min(H, int((max(p[1] for p in pts) - L.TEX_Z0) * ppu) + 5)
            win = (slice(i0, i1_), slice(j0, j1))
            dpart, arcp = d_polyline(X[win], Z[win], pts)
            total = sum(math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(pts[:-1], pts[1:]))
            fade = np.clip(1 - arcp / total, 0, 1) ** 0.6  # tapers toward its tip
            own = (sid[win] == st) & (edge[win] > 0.02)
            strength = (0.5 - 0.3 * calm[win]) * fade * own
            dark = line_alpha(dpart, 0.005, px) * strength
            lite = line_alpha(np.abs(dpart - 0.013), 0.004, px) * strength * 0.5
            sub = col[win]
            sub = sub * (1 - dark[..., None] * CRACK_DARK)
            col[win] = sub + (lite * 0.05)[..., None]

    # ---- soft joints: low-contrast bevel, faint lit lip, light occlusion ---------------------------
    gy, gx = np.gradient(blur(np.minimum(edge, 0.4), 1.2 * sc + 0.4))
    gl = np.sqrt(gx * gx + gy * gy) + 1e-6
    nx, nz = -gx / gl, -gy / gl  # bevel faces outward, toward the joint
    lit = nx * LIGHT_DIR[0] + nz * LIGHT_DIR[1]
    jw = JOINT_W
    contrast = 1.0 - 0.3 * calm
    brush = 0.55 + 0.9 * fbm(X.shape, max(2, int(40 * sc)), 3, nrng, aspect=3.0)  # painted, broken
    hi_prof = (1 - smoothstep(jw, jw + 0.14, edge_n)) ** 1.5
    sh_prof = 1 - smoothstep(jw, jw + 0.09, edge_n)
    hl = np.clip(lit, 0, 1) * hi_prof * brush * 0.26 * contrast
    col = mix(col, LILAC_HI, np.clip(hl, 0, 1))
    shade = np.clip(-lit, 0, 1) * sh_prof * JOINT_SHADE * contrast
    col = col * (1 - shade[..., None] * np.array([1.0, 1.0, 0.75], np.float32))
    lip = (1 - smoothstep(jw, jw + 0.03, edge_n)) * smoothstep(jw - px, jw + 1.5 * px, edge_n)
    col = col + (np.clip(lit + 0.2, 0, 1) * lip * 0.06 * contrast)[..., None]
    wear = smoothstep(0.4, 0.8, fbm(X.shape, max(2, int(30 * sc)), 3, nrng))
    col = mix(col, SAND, np.clip(lit, 0, 1) * lip * wear * 0.22 * contrast)
    ao = (1 - smoothstep(jw, jw + 0.06, edge_n)) * JOINT_AO * contrast
    col = col * (1 - ao[..., None])
    joint_a = (1 - smoothstep(jw - 1.5 * px, jw + 2.0 * px, edge_n)) * (JOINT_A - 0.1 * calm) * (1 + 0.3 * np.clip(-lit, 0, 1))
    col = col * (1 - joint_a[..., None] * (1 - JOINT_MUL))
    col = col * STONE_GAIN  # exposure trim (reference floor mean luma ≈ 0.5 in the match frame)

    # ---- painted light -------------------------------------------------------------------------------
    rx = X / (L.FLOOR_SIDE + 1.0)
    rz = np.where(Z < 0, (Z + 0.3) / (L.FLOOR_FRONT + 0.2), Z / (L.FLOOR_FRONT + 1.6))
    radial = np.sqrt(rx * rx + rz * rz)
    light = 1.0 - 0.1 * smoothstep(0.4, 1.1, radial)
    ao_edge = 1 - 0.25 * (1 - smoothstep(0.0, 0.8, -s_floor))
    col = col * (light * ao_edge)[..., None]
    # a lilac cast toward the back (opponent side), barely cooler toward the front
    side_t = smoothstep(-3.5, 3.5, Z)[..., None]
    tint_opp = np.array([1.01, 0.98, 1.02], np.float32)
    tint_self = np.array([0.99, 0.99, 1.02], np.float32)
    col = col * (tint_opp * (1 - side_t) + tint_self * side_t)
    back = smoothstep(-2.8, -4.8, Z)[..., None]
    col = col * (1 - back * np.array([0.06, 0.1, 0.04], np.float32))
    front = smoothstep(2.6, 5.0, Z)[..., None]
    col = col * (1 - front * np.array([0.08, 0.08, 0.05], np.float32))

    def screen(c, amount, colour):
        return 1 - (1 - c) * (1 - amount[..., None] * colour)

    # warm light ringing the hero daises (the token covers the centre; rows stay calm)
    for cz in L.HERO_ZS:
        dh = np.sqrt(X * X + (Z - cz) ** 2)
        warm = np.exp(-(((dh - L.HERO_RING_R - 0.15) / 0.75) ** 2)) * 0.15 * (1 - 0.7 * calm)
        col = screen(col, warm, WARM * 0.75)
    # ley seam bounce: magenta on the opponent side, teal on the player's, narrow and subtle
    seam_glow = (np.exp(-((d_seam / 0.2) ** 2)) * 0.26 + np.exp(-((d_seam / 0.6) ** 2)) * 0.07) * (1 - 0.35 * calm)
    br_glow = np.exp(-((d_branch / 0.13) ** 2)) * 0.18
    glow_col = np.where(upper[..., None], GLOW_OPP[None, None, :], GLOW_SELF[None, None, :])
    g = (seam_glow + br_glow)[..., None]
    col = 1 - (1 - col) * (1 - g * glow_col * 0.85)
    # teal pools by the crystal spires
    for (cx, cz, *_rest) in L.CRYSTAL_SPIRES:
        dc = np.sqrt((X - cx) ** 2 + (Z - cz) ** 2)
        cg = np.exp(-((dc / 1.35) ** 2)) * 0.2 + np.exp(-((dc / 0.65) ** 2)) * 0.12
        col = screen(col, cg, GLOW_CRYSTAL)

    # keep the stone a little greyer than the paint above
    lum = col.mean(axis=2, keepdims=True)
    col = lum + (col - lum) * 0.92

    # ---- seam groove (the emissive core is a 3D ribbon on top) ------------------------------------
    groove = line_alpha(d_seam, 0.03, px)
    col = mix(col, SEAM_GROOVE, groove)
    br_groove = line_alpha(d_branch, 0.018, px) * 0.85
    col = mix(col, SEAM_GROOVE, br_groove)

    # ---- gold ------------------------------------------------------------------------------------------
    def gold_colour(t, nl):
        """Colour across a rounded gold bar: t in [-1, 1] (+ = the normal's side), nl = how much
        that side faces the light."""
        shade = np.clip(1 - t * t, 0, 1)
        gc = mix(GOLD_DARK, GOLD_MID, shade) if np.ndim(shade) else GOLD_MID
        hl = np.clip(0.3 + 0.8 * t * nl, 0, 1) * shade * 0.8
        return mix(gc, GOLD_HI, hl)

    # The band: engraved edge, dark groove, thick outer line, thin inner line (one pass).
    floor_clip = s_floor < -0.02
    bm = (s_band > BAND_LO - 3 * px) & (s_band < BAND_HI + 3 * px) & floor_clip
    sgy, sgx = np.gradient(s_band)
    v = col[bm]
    s = s_band[bm]
    sgl = np.hypot(sgx[bm], sgy[bm]) + 1e-6
    nl = (sgx[bm] * LIGHT_DIR[0] + sgy[bm] * LIGHT_DIR[1]) / sgl
    mid, half = 0.5 * (BAND_LO + BAND_HI), 0.5 * (BAND_HI - BAND_LO)
    v = mix(v, GOLD_EDGE, line_alpha(np.abs(s - mid), half + 1.5 * px, px) * 0.75)
    gmid, ghalf = 0.5 * (GROOVE_LO + GROOVE_HI), 0.5 * (GROOVE_HI - GROOVE_LO)
    v = mix(v, GROOVE, line_alpha(np.abs(s - gmid), ghalf, px) * 0.42)
    for c0, hw in (BAND_OUTER, BAND_INNER):
        t = np.clip((s - c0) / hw, -1, 1)
        v = mix(v, gold_colour(t, nl), line_alpha(np.abs(s - c0), hw, px))
    col[bm] = v

    # thin rings round the hero daises inside the play field (the band takes the outer half)
    for sh in (s_opp, s_self):
        m = (np.abs(sh) < RING_HALF + 3 * px) & (s_play < BAND_LO) & floor_clip
        v = col[m]
        d = sh[m]
        v = mix(v, GOLD_EDGE, line_alpha(np.abs(d), RING_HALF + 1.4 * px, px) * 0.75)
        v = mix(v, gold_colour(np.clip(d / RING_HALF, -1, 1), 0.5), line_alpha(np.abs(d), RING_HALF, px))
        col[m] = v

    def window(cx, cz, r):
        j0 = max(0, int((cx - r - L.TEX_X0) * ppu))
        j1 = min(W, int((cx + r - L.TEX_X0) * ppu) + 2)
        i0 = max(0, int((cz - r - L.TEX_Z0) * ppu))
        i1 = min(H, int((cz + r - L.TEX_Z0) * ppu) + 2)
        return (slice(i0, i1), slice(j0, j1))

    def diamond(cx, cz, tx, tz, a, b, rim, gem=None, fill=ENAMEL):
        """Rhombus with half-diagonals a (along the tangent) and b, a gold rim and an optional gem."""
        w = window(cx, cz, max(a, b) + 0.05)
        dx, dz = X[w] - cx, Z[w] - cz
        U = dx * tx + dz * tz
        V = -dx * tz + dz * tx
        hyp = math.hypot(a, b)
        d = (np.abs(U) * b + np.abs(V) * a - a * b) / hyp
        # facet normal (world) of the nearest rhombus edge, for the light on the rim / gem
        nu, nv = np.sign(U) * b / hyp, np.sign(V) * a / hyp
        nlw = (nu * tx - nv * tz) * LIGHT_DIR[0] + (nu * tz + nv * tx) * LIGHT_DIR[1]
        clipm = (s_floor[w] < -0.03).astype(np.float32)
        sub = col[w]
        sub = mix(sub, GOLD_EDGE, line_alpha(d, 1.4 * px, px) * 0.8 * clipm)
        sub = mix(sub, fill, line_alpha(d, 0.0, px) * clipm)
        t = np.clip((d + rim) / rim, -1, 1)
        sub = mix(sub, gold_colour(t, nlw), line_alpha(np.abs(d + rim), rim, px) * clipm)
        if gem is not None:
            ag, bg = (a - 2.2 * rim) * 0.62, (b - 2.2 * rim) * 0.62
            if ag > 0.01 and bg > 0.01:
                dg = (np.abs(U) * bg + np.abs(V) * ag - ag * bg) / math.hypot(ag, bg)
                gshade = np.clip(1.0 + 0.45 * nlw, 0.55, 1.45)
                gcol = np.clip(gem * gshade[..., None], 0, 1)
                spark = np.exp(-(((U + 0.3 * ag) / (0.25 * ag)) ** 2 + ((V + 0.3 * bg) / (0.25 * bg)) ** 2))
                gcol = mix(gcol, np.ones(3, np.float32), spark * 0.6)
                sub = mix(sub, gcol, line_alpha(dg, 0.0, px) * clipm)
        col[w] = sub

    def leaf(ax, az, bx, bz, hmax):
        """Tapered gold leaf / spike from (ax, az) to (bx, bz)."""
        r = hmax + 0.03
        cx, cz = 0.5 * (ax + bx), 0.5 * (az + bz)
        w = window(cx, cz, 0.5 * math.hypot(bx - ax, bz - az) + r)
        dx, dz = X[w] - ax, Z[w] - az
        ex, ez = bx - ax, bz - az
        ln = math.hypot(ex, ez)
        t = np.clip((dx * ex + dz * ez) / (ln * ln), 0, 1)
        qx, qz = dx - ex * t, dz - ez * t
        dist = np.sqrt(qx * qx + qz * qz)
        h = hmax * np.maximum(np.sin(np.pi * np.clip(0.18 + 0.82 * t, 0, 1)), 0) ** 0.7
        sdf = dist - h
        across = (dx * (-ez) + dz * ex) / ln
        pnl = (-ez * LIGHT_DIR[0] + ex * LIGHT_DIR[1]) / ln
        clipm = (s_floor[w] < -0.04).astype(np.float32)
        sub = col[w]
        sub = mix(sub, GOLD_EDGE, line_alpha(sdf, 1.4 * px, px) * 0.75 * clipm)
        tt = np.clip(across / np.maximum(h, 1e-4), -1, 1)
        sub = mix(sub, gold_colour(tt, pnl), line_alpha(sdf, 0.0, px) * clipm)
        col[w] = sub

    def inside_play(x, z):
        return sd_polygon(np.array([[x]], np.float32), np.array([[z]], np.float32), gold_poly)[0, 0] < 0

    flourishes, nodes, gems = band_nodes(gold_poly, inside_play)
    for x, z, tx, tz, nx_, nz_ in flourishes:
        bx, bz = x + nx_ * (BAND_HI + 0.012), z + nz_ * (BAND_HI + 0.012)
        leaf(bx, bz, bx + nx_ * 0.32, bz + nz_ * 0.32, 0.03)
        for sgn in (-1, 1):
            ca, sa_ = math.cos(1.1 * sgn), math.sin(1.1 * sgn)
            dx_, dz_ = nx_ * ca - nz_ * sa_, nx_ * sa_ + nz_ * ca
            leaf(bx, bz, bx + dx_ * 0.27, bz + dz_ * 0.27, 0.025)
        diamond(x, z, tx, tz, 0.16, 0.12, 0.022)
    for x, z, tx, tz, *_n in nodes:
        diamond(x, z, tx, tz, 0.13, 0.1, 0.02)
    for x, z, tx, tz, *_n in gems:  # where the seam crosses the band
        diamond(x, z, tx, tz, 0.24, 0.18, 0.028, gem=GEM_VIOLET)
    # medallion on the left nub where the seam leaves the floor
    mx = L.LEFT_EDGE_X - 0.13
    diamond(mx, 0.0, 1.0, 0.0, 0.26, 0.23, 0.032)
    diamond(mx, 0.0, 1.0, 0.0, 0.15, 0.13, 0.02, gem=GEM_MAGENTA)

    # ---- outside the floor (under the rim) ------------------------------------------------------
    outside = smoothstep(0.0, 0.08, s_floor)
    col = mix(col, OUTSIDE, outside)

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
