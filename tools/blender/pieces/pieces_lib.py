"""Shared helpers for the WP-ASSET-PIECES Blender scripts (tokens, heroes, cards, props).

Every `make_*.py` in this folder imports this module. Run scripts headless, for example:

    blender -b --factory-startup -P tools/blender/pieces/make_token.py -- --out src/assets/models/pieces/

Conventions (docs/ARCHITECTURE.md §6.1 and §9):

* Blender is Z-up; the glTF exporter converts to three.js Y-up. Pieces that lie on the table
  are built face-up (+Z) with their base on z = 0, and the side that faces the local player
  (world +Z, the bottom of the screen) is Blender -Y. Cards stand in the XZ plane, facing -Y
  (world +Z), top = +Z (world +Y), pivot at the geometric centre.
* Object names `<asset>__<part>`, outline hulls `<asset>__<part>__outline`, anchors
  `anchor__<name>` (empties), material slots `M_*`.
* Colours are given as sRGB hex (style bible palette) and converted to linear for Blender and
  glTF. `COLOR_0` (corner colour attribute `Col`) multiplies the base colour: it carries the
  painted shading accents (cavity dirt, crest highlights, AO) so the toon ramp at runtime gets
  a hand-painted look; a renderer that ignores `COLOR_0` still gets the right base colours.
* Everything is deterministic: no randomness without a fixed seed, no dependence on the
  user's Blender preferences (`--factory-startup`).
"""

from __future__ import annotations

import copy
import math
import os
import random
import sys

import re
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # tools/blender
from _lib import Asset  # noqa: E402
from _lib import materials as lib_materials  # noqa: E402
from _lib import scene as lib_scene  # noqa: E402

REPO = Path(__file__).resolve().parents[3]

TAU = math.tau

# --------------------------------------------------------------------------------------------
# Palette (style bible §1.1 plus derived metal tones)
# --------------------------------------------------------------------------------------------

PALETTE = {
    "void": "#120F2E",
    "deepViolet": "#24184F",
    "astralViolet": "#4A2F8F",
    "moonstone": "#AEB6D6",
    "duskSlate": "#5A6192",
    "teal": "#2EE6D6",
    "tideTeal": "#0E8C99",
    "magenta": "#E83FCB",
    "plum": "#8A1E7A",
    "gold": "#F2C14E",
    "bronze": "#9C6A24",
    "haloGold": "#FFE9A8",
    "manaCyan": "#57D4FF",
    "amber": "#FFAA2B",
    "ruby": "#E2324E",
    "lifeGreen": "#6CF79A",
    "silver": "#C9D3E6",
    "sapphire": "#3D8BFF",
    "amethyst": "#A64DFF",
    "sunGold": "#FFC93C",
    "outlineGold": "#5B3A10",
    "outlineTeal": "#0B4F5A",
    "outlineMagenta": "#4E0F47",
    "outlineDefault": "#1A1240",
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(value: str) -> tuple[float, float, float]:
    """sRGB hex (or palette key) -> linear RGB tuple."""
    value = PALETTE.get(value, value)
    value = value.lstrip("#")
    r, g, b = (int(value[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def mul(a, b):
    return tuple(x * y for x, y in zip(a, b))


def clamp01(v):
    return max(0.0, min(1.0, v))


def smoothstep(e0, e1, x):
    t = clamp01((x - e0) / (e1 - e0)) if e1 != e0 else (1.0 if x >= e1 else 0.0)
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------------------------------------
# Command line and scene
# --------------------------------------------------------------------------------------------


def parse_args(script_file: str):
    """Shared pipeline arguments (`--out`, `--only`, `--report`, `--keep-going`), docs/ASSETS.md §1."""
    args = lib_scene.parse_args(script_file)
    args.out.mkdir(parents=True, exist_ok=True)
    return args


def wanted(args, name: str) -> bool:
    only = getattr(args, "only", None)
    return not only or any(name == o or name.startswith(o) for o in only)


def reset_scene() -> None:
    lib_scene.reset()
    random.seed(1234)


_DIMS: dict | None = None


def dims() -> dict:
    """Numbers from src/scene/layout/dimensions.ts (the single source; never hardcode them):
    dims()["TOKEN"]["diameter"] -> 1.6."""
    global _DIMS
    if _DIMS is None:
        text = (REPO / "src" / "scene" / "layout" / "dimensions.ts").read_text(encoding="utf-8")
        out: dict = {}
        for m in re.finditer(r"export const (\w+) = \{(.*?)\} as const;", text, re.S):
            body = re.sub(r"/\*.*?\*/", "", m.group(2), flags=re.S)
            out[m.group(1)] = {k: float(v) for k, v in re.findall(r"(\w+):\s*(-?[\d.]+)", body)}
        _DIMS = out
    return _DIMS


# --------------------------------------------------------------------------------------------
# Materials (slots)
# --------------------------------------------------------------------------------------------


def material(
    name: str,
    color: str | tuple,
    *,
    metallic: float = 0.0,
    roughness: float = 0.55,
    emissive: str | tuple | None = None,
    emissive_strength: float = 0.0,
    alpha: float | None = None,
    double_sided: bool = False,
) -> bpy.types.Material:
    """Slot material through the shared pipeline (`_lib.materials.slot`, name-checked against
    src/scene/materials/slots.ts). Palette keys or sRGB hex are converted to linear."""
    rgb = hex_rgb(color) if isinstance(color, str) else tuple(color)
    em = None
    if emissive is not None:
        em = (*(hex_rgb(emissive) if isinstance(emissive, str) else tuple(emissive)), 1.0)
    return lib_materials.slot(
        name,
        (*rgb[:3], 1.0),
        roughness=roughness,
        metallic=metallic,
        emissive=em,
        emissive_strength=emissive_strength if emissive is not None else 1.0,
        alpha=1.0 if alpha is None else alpha,
        double_sided=double_sided,
    )


# Default Blender look per runtime slot (src/scene/materials/slots.ts). For 'detail' and
# 'ignored' slots the runtime takes its palette colour; the values here only make the GLB read
# sensibly in a plain glTF viewer. 'albedo' slots use this colour (× texture) at runtime.
SLOT_DEFAULTS = {
    "M_Frame": dict(color="gold", metallic=1.0, roughness=0.35),
    "M_Gold": dict(color="gold", metallic=1.0, roughness=0.3),
    "M_Silver": dict(color="silver", metallic=1.0, roughness=0.3),
    "M_Metal": dict(color="#3A4466", metallic=1.0, roughness=0.45),
    "M_Stone": dict(color="moonstone", roughness=0.9),
    "M_Rock": dict(color="#4B4466", roughness=0.9),
    "M_Enamel": dict(color="#1C1A4A", roughness=0.35),
    "M_Parchment": dict(color="#F1DFB2", roughness=0.8),
    "M_Leather": dict(color="#2C3B5E", roughness=0.7),
    "M_Gem_Attack": dict(color="amber", roughness=0.15, emissive="amber", emissive_strength=0.4),
    "M_Gem_Health": dict(color="ruby", roughness=0.15, emissive="ruby", emissive_strength=0.4),
    "M_Gem_Mana": dict(color="manaCyan", roughness=0.15, emissive="manaCyan", emissive_strength=0.4),
    "M_Gem_Rarity": dict(color="silver", roughness=0.15, emissive="silver", emissive_strength=0.3),
    "M_Glass": dict(color="#BFEFFF", roughness=0.05, alpha=0.45),
    "M_Glow": dict(color="#FFFFFF", roughness=1.0, emissive="#FFFFFF", emissive_strength=1.0, alpha=0.6),
    "M_Shadow": dict(color="void", roughness=1.0, alpha=0.5),
    "M_Art": dict(color="#808080", roughness=1.0),
    "M_CardBack": dict(color="#6B5A3A", roughness=0.6),
}
CRYSTAL_HEX = {
    "Teal": "#2EE6D6", "Magenta": "#E83FCB", "Violet": "#A64DFF", "Cyan": "#57D4FF", "Blue": "#3D8BFF",
    "Gold": "#FFC93C", "Amber": "#FFAA2B", "Ruby": "#E2324E", "Green": "#6CF79A", "White": "#F3F0FF",
    "Self": "#2EE6D6", "Opponent": "#E83FCB",
}


def slot(name: str, color=None, **extras) -> str:
    """Create (once) the slot material `name` with its default look; returns the name.

    `extras` become material custom properties (glTF extras): intensity, pulse, speed, shine.
    """
    mat = bpy.data.materials.get(name)
    base = name.split(".")[0]
    if mat is None:
        if base in SLOT_DEFAULTS:
            spec = dict(SLOT_DEFAULTS[base])
            if color is not None:
                spec["color"] = color
            mat = material(name, **spec)
        elif base.startswith(("M_Crystal_", "M_Emissive_")):
            hexc = color or CRYSTAL_HEX[base.split("_")[-1]]
            mat = material(name, hexc, roughness=0.1, emissive=hexc, emissive_strength=1.0)
        else:
            raise SystemExit(f"unknown slot {name}")
    for k, v in extras.items():
        if k not in lib_materials.SLOT_EXTRAS:
            raise SystemExit(f"slot {name}: unknown extras key {k!r} (allowed: {lib_materials.SLOT_EXTRAS})")
        mat[k] = float(v)
    return name


# --------------------------------------------------------------------------------------------
# Mesh builder
# --------------------------------------------------------------------------------------------

WHITE = (1.0, 1.0, 1.0)


class MeshBuilder:
    """Thin bmesh wrapper: faces with material slot names, per-corner UVs and colours."""

    def __init__(self, name: str, *, colors: bool = True):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.col = self.bm.loops.layers.float_color.new("Col") if colors else None
        self.mats: list[str | None] = []
        self.smooth_angle = math.radians(32)

    # -- primitives --------------------------------------------------------------------------
    def mat_index(self, mat: str | None) -> int:
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def vert(self, co) -> bmesh.types.BMVert:
        return self.bm.verts.new(Vector(co))

    def face(self, verts, mat: str, *, uvs=None, cols=None, smooth: bool = True):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None  # duplicate face: ignore
        f.material_index = self.mat_index(mat)
        f.smooth = smooth
        for i, loop in enumerate(f.loops):
            if uvs is not None:
                loop[self.uv].uv = uvs[i]
            if self.col is not None:
                c = cols[i] if cols is not None else WHITE
                loop[self.col] = (*c, 1.0) if len(c) == 3 else c
        return f

    def poly(self, points, mat: str, *, uvs=None, cols=None, smooth=False):
        verts = [self.vert(p) for p in points]
        return self.face(verts, mat, uvs=uvs, cols=cols, smooth=smooth)

    # -- finishing ---------------------------------------------------------------------------
    def to_object(self, collection=None, *, sharp_angle: float | None = None, merge: float | None = 1e-5):
        if merge:
            bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=merge)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        if any(m is not None for m in self.mats):
            for m in self.mats:
                me.materials.append(bpy.data.materials[m] if m is not None else None)
        angle = self.smooth_angle if sharp_angle is None else sharp_angle
        try:
            me.set_sharp_from_angle(angle=angle)
        except AttributeError:  # Blender < 4.1
            me.use_auto_smooth = True
            me.auto_smooth_angle = angle
        if "Col" in me.color_attributes:
            me.color_attributes.active_color = me.color_attributes["Col"]
            me.color_attributes.render_color_index = me.color_attributes.active_color_index
        obj = bpy.data.objects.new(self.name, me)
        (collection or bpy.context.scene.collection).objects.link(obj)
        return obj


# --------------------------------------------------------------------------------------------
# Generators
# --------------------------------------------------------------------------------------------


def lathe(
    mb: MeshBuilder,
    profile: list[tuple[float, float]],
    mats: list[str],
    segments: int,
    *,
    color_fn=None,
    deform_fn=None,
    smooth: bool = True,
    center=(0.0, 0.0),
    uv_fn=None,
):
    """Revolve a (r, z) profile around Z. `mats[i]` is the slot of the band between points i and i+1.

    color_fn(i_profile, k_segment, x, y, z) -> rgb multiplier; deform_fn(i, k, r, z, angle) -> (r, z);
    uv_fn(i, k, x, y, z, v) -> (u, v). Default UVs: u = angle / 2pi, v = profile arc length (0..1).
    Angle 0 points to +Y (the top of the piece as seen by the player) and grows clockwise.
    """
    cx, cy = center
    lengths = [0.0]
    for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
        lengths.append(lengths[-1] + math.hypot(r1 - r0, z1 - z0))
    total = lengths[-1] or 1.0
    rings = []
    for i, (r, z) in enumerate(profile):
        ring = []
        if r <= 1e-9:
            ring = [(mb.vert((cx, cy, z)), (cx, cy, z))] * segments
        else:
            for k in range(segments):
                a = TAU * k / segments
                rr, zz = (deform_fn(i, k, r, z, a) if deform_fn else (r, z))
                co = (cx + math.sin(a) * rr, cy + math.cos(a) * rr, zz)
                ring.append((mb.vert(co), co))
        rings.append(ring)
    for i in range(len(profile) - 1):
        ra, rb = rings[i], rings[i + 1]
        for k in range(segments):
            k2 = (k + 1) % segments
            quad = [ra[k], rb[k], rb[k2], ra[k2]]
            ks = [k, k, k2, k2]
            iss = [i, i + 1, i + 1, i]
            verts = []
            cos = []
            meta = []
            for (v, co), kk, ii in zip(quad, ks, iss):
                if verts and v is verts[-1]:
                    continue
                if verts and v is verts[0]:
                    continue
                verts.append(v)
                cos.append(co)
                meta.append((ii, kk))
            if len(verts) < 3:
                continue
            uvs = []
            cols = []
            for (ii, kk), co in zip(meta, cos):
                u = (kk if not (kk == 0 and k == segments - 1) else segments) / segments
                v = lengths[ii] / total
                uvs.append(uv_fn(ii, kk, *co, v) if uv_fn else (u, v))
                cols.append(color_fn(ii, kk, *co) if color_fn else WHITE)
            # Winding: profile goes outward->inward over the top, so faces point outward/up.
            mb.face(verts, mats[i], uvs=uvs, cols=cols, smooth=smooth)
    return rings


def polygon_regular(n: int, r: float, rot: float = 0.0, sx: float = 1.0, sy: float = 1.0):
    """Regular polygon points (x, y), first vertex at angle rot (0 = +Y), clockwise."""
    return [(math.sin(rot + TAU * i / n) * r * sx, math.cos(rot + TAU * i / n) * r * sy) for i in range(n)]


def polygon_offset(points, d: float):
    """Offset a convex/mildly concave closed polygon (clockwise or ccw) by d along vertex bisectors."""
    n = len(points)
    area = sum(points[i][0] * points[(i + 1) % n][1] - points[(i + 1) % n][0] * points[i][1] for i in range(n))
    sign = -1.0 if area < 0 else 1.0  # outward normal = sign * (e.y, -e.x)
    out = []
    for i in range(n):
        p0 = Vector(points[i - 1])
        p1 = Vector(points[i])
        p2 = Vector(points[(i + 1) % n])
        e0 = (p1 - p0).normalized()
        e1 = (p2 - p1).normalized()
        n0 = Vector((e0.y, -e0.x)) * sign
        n1 = Vector((e1.y, -e1.x)) * sign
        bis = (n0 + n1)
        if bis.length < 1e-6:
            bis = n0
        bis.normalize()
        cosh = max(0.25, bis.dot(n0))
        q = p1 + bis * (d / cosh)
        out.append((q.x, q.y))
    return out


def polygon_scale(points, s: float, center=(0.0, 0.0)):
    cx, cy = center
    return [(cx + (x - cx) * s, cy + (y - cy) * s) for x, y in points]


def loft(mb: MeshBuilder, loops, mats, *, cols=None, smooth=False, closed=True, uv_fn=None):
    """Connect a list of 3D loops (same vertex count) with quads. mats[i] for band i->i+1."""
    vloops = [[mb.vert(p) for p in loop] for loop in loops]
    n = len(loops[0])
    for i in range(len(loops) - 1):
        for k in range(n if closed else n - 1):
            k2 = (k + 1) % n
            # Loops are clockwise seen from +Z and run outward->inward / bottom->top, so this
            # order gives outward/upward normals.
            vs = [vloops[i][k], vloops[i + 1][k], vloops[i + 1][k2], vloops[i][k2]]
            c = None
            if cols is not None:
                c = [cols[i], cols[i + 1], cols[i + 1], cols[i]]
            uvs = None
            if uv_fn is not None:
                uvs = [uv_fn(loops[ii][kk]) for ii, kk in ((i, k), (i + 1, k), (i + 1, k2), (i, k2))]
            mb.face(vs, mats[i], cols=c, smooth=smooth, uvs=uvs)
    return vloops


def cap(mb: MeshBuilder, vloop, mat, *, col=WHITE, flip=False, uv_fn=None, center=None, smooth=False):
    """Fill a vertex loop with an n-gon (or a fan around `center`)."""
    vs = list(reversed(vloop)) if flip else list(vloop)
    if center is None:
        uvs = [uv_fn(v.co) for v in vs] if uv_fn else None
        return mb.face(vs, mat, uvs=uvs, cols=[col] * len(vs), smooth=smooth)
    c = mb.vert(center)
    for i in range(len(vs)):
        tri = [vs[i], vs[(i + 1) % len(vs)], c]
        uvs = [uv_fn(v.co) for v in tri] if uv_fn else None
        mb.face(tri, mat, uvs=uvs, cols=[col] * 3, smooth=smooth)
    return None


def faceted_gem(
    mb: MeshBuilder,
    outline,
    *,
    z0: float,
    girdle: float,
    height: float,
    mat: str,
    center=(0.0, 0.0),
    table: float = 0.55,
    star: float = 0.8,
    base_col=(0.62, 0.62, 0.66),
    tilt=(0.0, 0.0),
):
    """Faceted jewel standing on z0: short girdle wall, star-faceted crown, flat table on top.

    `outline` is a closed polygon around (0, 0) (scaled to size). Facet colours alternate slightly
    so the flat-shaded crown sparkles even under a single toon light. Returns the table centre.
    """
    cx, cy = center
    n = len(outline)
    zg = z0 + girdle
    zt = z0 + height
    zs = zg + (zt - zg) * 0.55

    def at(p, z):
        return (cx + p[0] + tilt[0] * (z - z0), cy + p[1] + tilt[1] * (z - z0), z)

    ring_base = [at(p, z0) for p in outline]
    ring_gird = [at(p, zg) for p in outline]
    mids = []
    for i in range(n):
        a, b = outline[i], outline[(i + 1) % n]
        mids.append(((a[0] + b[0]) * 0.5 * star, (a[1] + b[1]) * 0.5 * star))
    ring_star = [at(p, zs) for p in mids]
    ring_table = [at((p[0] * table, p[1] * table), zt) for p in outline]
    vb = [mb.vert(p) for p in ring_base]
    vg = [mb.vert(p) for p in ring_gird]
    vs = [mb.vert(p) for p in ring_star]
    vt = [mb.vert(p) for p in ring_table]
    dark = mul(base_col, (0.8, 0.8, 0.8))
    for i in range(n):
        j = (i + 1) % n
        mb.face([vb[i], vg[i], vg[j], vb[j]], mat, cols=[dark] * 4, smooth=False)
        # crown: star point between girdle edge and table edge, four triangles per side
        shade = 1.0 if i % 2 == 0 else 0.86
        c = (shade, shade, shade)
        mb.face([vs[i], vg[j], vg[i]], mat, cols=[c] * 3, smooth=False)
        mb.face([vs[i], vt[j], vg[j]], mat, cols=[(0.93, 0.93, 0.93)] * 3, smooth=False)
        mb.face([vs[i], vt[i], vt[j]], mat, cols=[c] * 3, smooth=False)
        mb.face([vs[i], vg[i], vt[i]], mat, cols=[(0.93, 0.93, 0.93)] * 3, smooth=False)
    mb.face(list(reversed(vt)), mat, cols=[(1.0, 1.0, 1.0)] * n, smooth=False)
    return (cx, cy, zt)


def bezel(
    mb: MeshBuilder,
    outline,
    *,
    width: float,
    z0: float,
    z1: float,
    mat: str,
    center=(0.0, 0.0),
    inner_drop: float = 0.012,
    col_fn=None,
    lip: float = 0.35,
    close_bottom: bool = True,
    foot: float = 1.35,
):
    """Raised metal collar around a gem outline: outer wall from z0, bevelled crest at z1."""
    cx, cy = center
    inner = polygon_offset(outline, 0.004)
    crest_in = polygon_offset(outline, width * lip)
    crest_out = polygon_offset(outline, width * 0.75)
    outer = polygon_offset(outline, width)

    def ring(pts, z):
        return [(cx + x, cy + y, z) for x, y in pts]

    foot = polygon_offset(outline, width * foot)
    loops = [
        ring(foot, z0),
        ring(outer, z1 - (z1 - z0) * 0.3),
        ring(crest_out, z1),
        ring(crest_in, z1),
        ring(inner, z1 - inner_drop),
        ring(inner, z0 + (z1 - z0) * 0.2),
    ]
    cols = col_fn() if col_fn else [(0.5, 0.4, 0.3), (0.78, 0.72, 0.64), (1, 1, 1), (1, 1, 1), (0.6, 0.5, 0.42), (0.35, 0.28, 0.22)]
    # outer -> inner goes "over the top"; winding chosen so normals face outward/up
    vl = loft(mb, loops, [mat] * 5, cols=cols, smooth=False)
    if close_bottom:
        cap(mb, vl[0], mat, col=(0.3, 0.25, 0.2))
    return vl


def extrude_outline(
    mb: MeshBuilder,
    outline,
    *,
    z0: float,
    z1: float,
    mat_top: str,
    mat_side: str,
    bevel: float = 0.0,
    center=(0.0, 0.0),
    top_col=WHITE,
    side_col=(0.7, 0.7, 0.7),
    bottom: bool = False,
    uv_fn=None,
    fan: bool = False,
):
    """Prism from a 2D outline with an optional chamfer on the top edge."""
    cx, cy = center
    pts = [(cx + x, cy + y) for x, y in outline]
    loops = [[(x, y, z0) for x, y in pts]]
    if bevel > 0:
        loops.append([(x, y, z1 - bevel) for x, y in pts])
        inset = polygon_offset(outline, -bevel)
        loops.append([(cx + x, cy + y, z1) for x, y in inset])
    else:
        loops.append([(x, y, z1) for x, y in pts])
    cols = [side_col] * (len(loops) - 1) + [top_col]
    vl = loft(mb, loops, [mat_side] * (len(loops) - 1), cols=cols, smooth=False)
    ctr = None
    if fan:
        ctr = (cx + sum(p[0] for p in outline) / len(outline), cy + sum(p[1] for p in outline) / len(outline), z1)
    cap(mb, vl[-1], mat_top, col=top_col, uv_fn=uv_fn, center=ctr, flip=True)
    if bottom:
        cap(mb, vl[0], mat_side, col=side_col)
    return vl


# --------------------------------------------------------------------------------------------
# Objects, anchors, export
# --------------------------------------------------------------------------------------------


def anchor(name: str, location, parent=None, rotation=(0.0, 0.0, 0.0)):
    empty = bpy.data.objects.new(f"anchor__{name}", None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.08
    empty.location = location
    empty.rotation_euler = rotation
    bpy.context.scene.collection.objects.link(empty)
    if parent is not None:
        empty.parent = parent
    return empty


def group(name: str, location=(0.0, 0.0, 0.0)):
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.location = location
    bpy.context.scene.collection.objects.link(empty)
    return empty


def triangles(objects) -> int:
    total = 0
    deps = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        if obj.type != "MESH":
            continue
        ev = obj.evaluated_get(deps)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        ev.to_mesh_clear()
    return total


def triangulate_all(objects) -> None:
    for obj in objects:
        if obj.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces, quad_method="BEAUTY", ngon_method="BEAUTY")
        bm.to_mesh(obj.data)
        bm.free()


def export_asset(args, name: str, category: str, objects, *, node_prefix: str, outline=(), triangles: int | None = None,
                 anchors=(), outline_decimate: float = 1.0, keep_transform: bool = False, image_format: str = "AUTO"):
    """Exports `objects` as `<args.out>/<name>.glb` through the shared pipeline (`_lib.Asset`):
    slot/anchor/budget validation, pipeline metadata, baked outline hulls.

    Mesh objects are named `<node_prefix>__<part>` while modelling; empties `anchor__<name>`.
    `outline` = parts that get a hull (`<prefix>__<part>__outline`: welded, averaged normals, no
    material; docs/ASSETS.md §9)."""
    if not wanted(args, name):
        return None
    asset = Asset(name, category, node_prefix=node_prefix, triangles=triangles, anchors=anchors)
    anchor_specs = []
    for obj in objects:
        base = obj.name.split(".")[0]
        if obj.type == "EMPTY":
            if not base.startswith("anchor__"):
                raise SystemExit(f"{name}: empty '{obj.name}' is not an anchor")
            rot = tuple(math.degrees(a) for a in obj.rotation_euler)
            if obj.parent is not None:
                raise SystemExit(f"{name}: anchor '{obj.name}' must not be parented")
            # `location`, not matrix_world: fresh empties have a stale world matrix until the
            # depsgraph updates, which exported every anchor at the origin (caught in the viewer).
            anchor_specs.append((base[len("anchor__"):], tuple(obj.location), rot))
            continue
        if base.endswith("__outline"):
            raise SystemExit(f"{name}: hand-built hull '{obj.name}' - pass the part in `outline=` instead")
        prefix, _, part = base.partition("__")
        if prefix != node_prefix or not part:
            raise SystemExit(f"{name}: mesh '{obj.name}' must be named {node_prefix}__<part>")
        asset.add(part, obj, None, outline=part in outline, outline_decimate=outline_decimate, keep_transform=keep_transform)
    for o in [o for o in objects if o.type == "EMPTY"]:
        bpy.data.objects.remove(o, do_unlink=True)
    for anchor_name, loc, rot in anchor_specs:
        asset.anchor(anchor_name, loc, rot)
    run = copy.copy(args)
    run.only = None  # `wanted` already filtered (prefix match); Asset.export matches exact names
    path = asset.export(run, image_format=image_format)
    render, hull = asset.triangles()
    print(f"[pieces] {name}: {render} triangles (budget {asset.budget}), outline {hull}")
    return path


def link_new_collection(name: str):
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def delete_objects(objects) -> None:
    for o in list(objects):
        bpy.data.objects.remove(o, do_unlink=True)


def signed_area(points) -> float:
    n = len(points)
    return 0.5 * sum(points[i][0] * points[(i + 1) % n][1] - points[(i + 1) % n][0] * points[i][1] for i in range(n))


def ensure_cw(points):
    """Clockwise seen from +Z (the winding every generator here expects)."""
    return list(reversed(points)) if signed_area(points) > 0 else list(points)


def rot2(p, a):
    c, s = math.cos(a), math.sin(a)
    return (p[0] * c - p[1] * s, p[0] * s + p[1] * c)


def feather_outline(length: float, width: float, bend: float = 0.0, steps: int = 3):
    """Leaf/blade outline along +X from the origin, tip at x = length; bend curls it toward +Y."""
    top = []
    bot = []
    for i in range(steps + 1):
        t = i / steps
        half = width * 0.5 * (math.sin(math.pi * min(1.0, t * 1.15 + 0.12)) * (1 - t * 0.55))
        if i == steps:
            half = 0.0
        x = length * t
        y_off = bend * length * t * t
        top.append((x, y_off + half))
        bot.append((x, y_off - half))
    pts = bot + list(reversed(top[:-1]))
    return ensure_cw(pts)


def place_outline(points, origin, angle):
    """Rotate a local outline by `angle` (radians, ccw) and move it to `origin`."""
    out = []
    for p in points:
        q = rot2(p, angle)
        out.append((origin[0] + q[0], origin[1] + q[1]))
    return ensure_cw(out)


def relief(mb, outline, *, z0, z1, ridge=0.02, inset=0.03, mat="M_Gold", bevel=0.012, top_col=(1.0, 1.0, 1.0), side_col=(0.5, 0.42, 0.33), mid_col=(0.92, 0.88, 0.8)):
    """Two-step raised plate: bevelled base from z0..z1 plus an inset ridge up to z1 + ridge."""
    extrude_outline(mb, outline, z0=z0, z1=z1, mat_top=mat, mat_side=mat, bevel=bevel, top_col=mid_col, side_col=side_col)
    if ridge > 0 and inset > 0:
        inner = polygon_offset(outline, -inset)
        extrude_outline(mb, inner, z0=z1 - 0.004, z1=z1 + ridge, mat_top=mat, mat_side=mat, bevel=min(bevel, ridge * 0.6), top_col=top_col, side_col=mid_col)


def rounded_rect(w: float, h: float, r: float, seg: int = 4, center=(0.0, 0.0)):
    """Clockwise (seen from +Z) rounded rectangle, starting at the top edge's right end."""
    cx, cy = center
    hw, hh = w / 2, h / 2
    pts = []
    # corners: top-right, bottom-right, bottom-left, top-left (clockwise)
    for (sx, sy, a0) in ((1, 1, 90.0), (1, -1, 0.0), (-1, -1, -90.0), (-1, 1, -180.0)):
        ccx = cx + sx * (hw - r)
        ccy = cy + sy * (hh - r)
        for i in range(seg + 1):
            a = math.radians(a0 - 90.0 * i / seg)
            pts.append((ccx + math.cos(a) * r, ccy + math.sin(a) * r))
    return pts


def transform_object(obj, matrix) -> None:
    """Bake a transform into the mesh data (keeps the object at identity)."""
    obj.data.transform(matrix)
    obj.data.update()


def stand_up(objs) -> None:
    """Rotate pieces modelled lying face-up (+Z) so they stand facing Blender -Y (glTF +Z)."""
    m = Matrix.Rotation(math.radians(90.0), 4, "X")
    for o in objs:
        if o.type == "MESH":
            transform_object(o, m)
        else:
            o.location = m @ o.location


def fit(objs, scale):
    """Scale a model built at its nominal size to the numbers in dimensions.ts (no-op at 1)."""
    sx, sy, sz = scale
    if max(abs(sx - 1), abs(sy - 1), abs(sz - 1)) < 1e-9:
        return objs
    m = Matrix.Diagonal((sx, sy, sz, 1.0))
    for o in objs:
        if o.type == "MESH":
            transform_object(o, m)
        else:
            o.location = m @ o.location
    return objs


def translate(objs, offset):
    """Move a whole model (meshes baked, anchors by location), e.g. to put its base on z = 0."""
    m = Matrix.Translation(Vector(offset))
    for o in objs:
        if o.type == "MESH":
            transform_object(o, m)
        else:
            o.location = m @ o.location
    return objs
