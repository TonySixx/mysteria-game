"""Menu sanctum backdrop (WP-ASSET-MENU-PACK) — reference: remake-design/references/C/menu.png.

A ruined sky temple: stepped circular rune dais (pale moonstone, gold inlay, teal rune rings), a
giant faceted teal crystal hovering above it, an orbiting ring of rune-carved stone blocks linked by
gold, tall broken pillars and arches with ivy and violet rune strips, purple rocks with blossoms in
the foreground, ruins on the island floor. Static light (moonlight, crystal glow, magenta rims) is
baked with Cycles into COLOR_0 (the slot contract multiplies it in), so the runtime renders the
static stone as painted (`M_Unlit`) and only the animated parts are lit live.

    npm run assets:build -- menu [--only make_menu_sanctum]
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/menu/make_menu_sanctum.py -- \
        [--out DIR] [--samples 96] [--no-bake] [--no-export] [--preview path.png] [--res 960] [--lod 0|1] [--projection]

Outputs `menu-sanctum.glb` (lod0, <= 120k tris) and `menu-sanctum-lod1.glb` (lighter set for
the `low` tier), built on the shared pipeline (tools/blender/_lib, docs/ASSETS.md). Both use
the node prefix `menu-sanctum` (runtime contract, src/scene/backdrops/menu/menuSceneSpec.ts):

    menu-sanctum__static        everything that never moves (baked; M_Unlit stone + M_Gold)
    menu-sanctum__glyphs        emissive rune glyphs on the dais (M_Emissive_Teal, texture = glyph mask)
    menu-sanctum__strips        violet rune strips on the pillars (M_Emissive_Violet)
    menu-sanctum__blossoms      glowing magenta blossoms (M_Emissive_Magenta)
    menu-sanctum__lamps         teal crystal lamps on the ruins (M_Crystal_Cyan)
    menu-sanctum__crystal       the hovering crystal (M_Crystal_Teal), pivot at its centre
    menu-sanctum__ring          orbiting runestone ring (baked), pivot at the crystal centre, local
                                +Z (game +Y) = spin axis
    menu-sanctum__ringGlyphs    gold glyphs on the ring (M_Emissive_Gold), same transform as the ring
    anchor__crystal, anchor__card0..3 (floating card slots), anchor__camera

The light bake runs on the GPU when Cycles finds one (HIP/CUDA/OptiX), else on the CPU.
"""
from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # tools/blender
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _lib import Asset, begin  # noqa: E402
import common as C  # noqa: E402


def _extra_args(p):
    p.add_argument('--samples', type=int, default=96, help='Cycles bake samples')
    p.add_argument('--no-bake', dest='bake', action='store_false', help='skip the light bake (fast blockout)')
    p.add_argument('--no-export', dest='export', action='store_false', help='build (and preview) without writing GLBs')
    p.add_argument('--preview', default='', help='EEVEE preview PNG of the camera view (transparent sky)')
    p.add_argument('--res', type=int, default=960, help='preview width in px')
    p.add_argument('--lod', type=int, default=-1, help='0 or 1 (default: both)')
    p.add_argument('--projection', action='store_true', help='print where key points land in the reference frame')


ARGS_NS = begin(__file__, extra=_extra_args)
ARGS = vars(ARGS_NS)

# ---------------------------------------------------------------------------------------------
# Camera (mirrored in src/scene/backdrops/menu/menuSceneSpec.ts — keep in sync)
# ---------------------------------------------------------------------------------------------
CAM_LOC = (0.0, -21.5, 3.8)
CAM_TARGET = (0.0, 0.0, 3.8)          # level camera, verticals stay vertical
CAM_VFOV = 40.0                       # degrees (three.js PerspectiveCamera.fov)
CAM_SHIFT = (-0.1796, 0.063)          # lens shift in frame HEIGHTS (sensor_fit VERTICAL): focus at x 0.60, horizon at y 0.563

CRYSTAL_CENTER = (0.0, 0.0, 6.57)
CRYSTAL_HEIGHT = 8.6
RING_RADIUS = 4.5
RING_TILT = (math.radians(24), math.radians(-20), 0.0)

# Linear albedo tints (multiplied by the stone detail texture, linear mean ≈ 0.73). Calibrated so
# lit tops land near sRGB (190,188,225), camera-facing sides near (110,105,165) like menu.png.
PALE = (0.70, 0.70, 0.80)
PALE_LIGHT = (0.76, 0.76, 0.85)
PALE_BLUE = (0.62, 0.70, 0.86)
BAND = (0.42, 0.60, 0.82)       # rune bands: stone washed teal-blue by the glyph glow
SLATE = (0.48, 0.48, 0.64)
EARTH = (0.06, 0.05, 0.10)
GRASS = (0.08, 0.20, 0.14)
ROCK_VIOLET = (0.16, 0.10, 0.36)
LEAF = (0.08, 0.30, 0.16)
LEAF_LIGHT = (0.18, 0.46, 0.22)
GOLD = (0.86, 0.42, 0.07)       # warm ochre gold (menu.png trims ≈ sRGB 235,175,75)
HAZE = (0.27, 0.10, 0.66)       # distance haze in COLOR_0 space (far floor → violet)
STONE_SATURATION = 0.6          # baked moonlight is violet; the reference stone reads grey-lilac
ASSET = 'menu-sanctum'

R = C.rng(20261219)

LOD = [0]     # level being built (lod1 = coarser light resolution, fewer props)
STATIC = []   # objects joined into sanctum__static
GLYPHS = []
STRIPS = []
BLOSSOMS = []
LAMPS = []


# ---------------------------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------------------------

def make_materials():
    stone_img = C.load_image(os.path.join(C.HERE, 'textures', 'stone_detail.png'), 'stone_detail')
    glyph_img = C.rune_atlas_image('rune_glyphs', seed=11)
    m = {}
    m['stone'] = C.slot_material('M_Unlit', image=stone_img)          # fully baked moonstone
    m['plain'] = m['stone']                                          # one M_Unlit per asset (slot rule)
    m['gold'] = C.slot_material('M_Gold', color=GOLD, extras={'shine': 0.6})
    m['glyph'] = C.slot_material('M_Emissive_Teal', image=glyph_img, alpha_image=True, use_vcol=False,
                                 emission=(0.18, 0.9, 0.84), emission_strength=6.0,
                                 extras={'intensity': 1.6, 'pulse': 0.3, 'speed': 0.6})
    m['strip'] = C.slot_material('M_Emissive_Violet', image=glyph_img, alpha_image=True, use_vcol=False,
                                 emission=(0.65, 0.3, 1.0), emission_strength=4.0,
                                 extras={'intensity': 1.3, 'pulse': 0.25, 'speed': 0.4})
    m['ringGlyph'] = C.slot_material('M_Emissive_Gold', image=glyph_img, alpha_image=True, use_vcol=False,
                                     emission=(1.0, 0.75, 0.3), emission_strength=3.0,
                                     extras={'intensity': 1.4, 'pulse': 0.2})
    m['blossom'] = C.slot_material('M_Emissive_Magenta', use_vcol=False, emission=(0.95, 0.25, 0.8),
                                   emission_strength=3.0, color=(0.95, 0.3, 0.85), extras={'intensity': 1.2, 'pulse': 0.15})
    m['lamp'] = C.slot_material('M_Crystal_Cyan', use_vcol=False, color=(0.2, 0.9, 0.85),
                                emission=(0.18, 0.9, 0.84), emission_strength=20.0, extras={'intensity': 1.5})
    m['crystal'] = C.slot_material('M_Crystal_Teal', use_vcol=False, color=(0.2, 0.9, 0.85),
                                   emission=(0.2, 1.0, 0.9), emission_strength=8.0, extras={'intensity': 1.4})
    return m


# ---------------------------------------------------------------------------------------------
# Builders
# ---------------------------------------------------------------------------------------------

def tint_obj(obj, base, var=0.06, top_boost=0.0, seed=0):
    r = C.rng(seed)
    per_face = {}

    def fn(co, n, pi):
        if pi not in per_face:
            per_face[pi] = 1 + r.uniform(-var, var)
        k = per_face[pi] * (1 + (top_boost if n.z > 0.7 else 0))
        return (base[0] * k, base[1] * k, base[2] * k)
    C.paint_corners(obj, fn)


def add_static(obj, base, var=0.05, top_boost=0.04, uv_scale=0.35, seed=None, subdiv=True):
    if subdiv:
        # vertex-light resolution: finer near the camera
        bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
        centre = sum(bb, Vector()) / 8
        d = (centre - Vector(CAM_LOC)).length
        steps = (0.8, 1.4, 3.0) if LOD[0] == 0 else (1.5, 3.0, 6.0)
        C.subdivide_obj(obj, steps[0] if d < 20 else steps[1] if d < 32 else steps[2])
    tint_obj(obj, base, var=var, top_boost=top_boost, seed=len(STATIC) * 7 + 1)
    STATIC.append(obj)
    return obj


def sector_blocks(name, r0, r1, z0, z1, n, mat, base, gap=0.025, bevel=0.035, seg=3, phase=0.0, gold_every=0,
                  gold_mat=None, var=0.07):
    """A ring of separate chunky blocks (annular sectors) with optional gold seams."""
    objs = []
    for i in range(n):
        a0 = phase + math.tau * i / n + gap / r1
        a1 = phase + math.tau * (i + 1) / n - gap / r1
        bm = C.annular_sector_bm(r0 + R.uniform(0, 0.03), r1 - R.uniform(0, 0.03), a0, a1, z0,
                                 z1 + R.uniform(-0.02, 0.02), seg=seg, bevel=bevel)
        o = C.obj_from_bm(f'{name}_{i}', bm, [mat])
        add_static(o, base, var=var)
        objs.append(o)
        if gold_every and gold_mat is not None and i % gold_every == 0:
            a = phase + math.tau * i / n
            g = C.annular_sector_bm(r0 - 0.03, r1 + 0.03, a - 0.07 / r1, a + 0.07 / r1, z0, z1 + 0.035, seg=1,
                                    bevel=0.01)
            add_static(C.obj_from_bm(f'{name}_gold_{i}', g, [gold_mat]), (1, 1, 1), var=0.0, top_boost=0.0, subdiv=False)
    return objs


def _cell_uvs(cell, cols=4, rows=4):
    cu, cv = cell % cols, cell // cols
    return [(cu / cols, 1 - (cv + 1) / rows), ((cu + 1) / cols, 1 - (cv + 1) / rows),
            ((cu + 1) / cols, 1 - cv / rows), (cu / cols, 1 - cv / rows)]


def glyph_ring(name, radius, z, count, size, mat, rot_offset=0.0):
    """Flat glyph quads around a circle (UV → random atlas cell), slightly above the surface."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    for i in range(count):
        a = rot_offset + math.tau * i / count
        c, s = math.cos(a), math.sin(a)
        t = Vector((-s, c, 0))
        o = Vector((c, s, 0))
        p = Vector((c * radius, s * radius, z))
        h = size * 0.5
        corners = [p - t * h - o * h, p + t * h - o * h, p + t * h + o * h, p - t * h + o * h]
        f = bm.faces.new([bm.verts.new(q) for q in corners])
        for loop, uv in zip(f.loops, _cell_uvs(R.randrange(16))):
            loop[uv_layer].uv = uv
    o = C.obj_from_bm(name, bm, [mat])
    GLYPHS.append(o)
    return o


def emissive_ring_band(name, r0, r1, z, seg, mat, target):
    """Continuous thin glowing ring (samples the stem of glyph cell 0 = a soft line)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    prev = None
    for k in range(seg + 1):
        a = math.tau * k / seg
        c, s = math.cos(a), math.sin(a)
        vi = bm.verts.new((r0 * c, r0 * s, z))
        vo = bm.verts.new((r1 * c, r1 * s, z))
        if prev is not None:
            f = bm.faces.new((prev[0], prev[1], vo, vi))
            for loop, uv in zip(f.loops, [(0.1, 0.875), (0.15, 0.875), (0.15, 0.876), (0.1, 0.876)]):
                loop[uv_layer].uv = uv
        prev = (vi, vo)
    o = C.obj_from_bm(name, bm, [mat])
    target.append(o)
    return o


def build_dais(m):
    stone, gold = m['stone'], m['gold']
    TOP_R, TOP_Z = 2.0, 1.30
    disk = C.disk_bm(TOP_R - 0.05, TOP_Z, rings=10, seg=48)
    add_static(C.obj_from_bm('dais_top', disk, [stone]), PALE_LIGHT, var=0.0)
    sector_blocks('dais_topwall', TOP_R - 0.35, TOP_R + 0.02, 1.0, TOP_Z, 10, stone, PALE, seg=3, bevel=0.03)
    g = C.ring_band_bm(TOP_R - 0.02, TOP_R + 0.07, 1.0, TOP_Z + 0.03, seg=64)
    add_static(C.obj_from_bm('dais_topgold', g, [gold]), (1, 1, 1), var=0, top_boost=0)
    emissive_ring_band('dais_topglow', 1.45, 1.6, TOP_Z + 0.012, 64, m['glyph'], GLYPHS)
    glyph_ring('dais_topglyphs', 1.05, TOP_Z + 0.012, 10, 0.42, m['glyph'])
    sector_blocks('dais_step1', 2.0, 2.7, 0.7, 1.0, 14, stone, PALE, seg=3, gold_every=2, gold_mat=gold, phase=0.1)
    sector_blocks('dais_step2', 2.7, 3.4, 0.38, 0.7, 16, stone, PALE, seg=3, gold_every=2, gold_mat=gold, phase=0.3)
    band = C.disk_bm(4.6, 0.7, rings=4, seg=64, r_inner=3.4)
    add_static(C.obj_from_bm('dais_band2', band, [stone]), BAND, var=0)
    for r0, r1 in ((3.38, 3.48), (4.52, 4.62)):
        add_static(C.obj_from_bm('dais_band2gold', C.ring_band_bm(r0, r1, 0.66, 0.74, seg=72), [gold]), (1, 1, 1), 0, 0, subdiv=False)
    sector_blocks('dais_band2wall', 4.45, 4.62, 0.38, 0.69, 24, stone, PALE, seg=2, bevel=0.015)
    glyph_ring('dais_band2glyphs', 4.0, 0.712, 22, 0.55, m['glyph'], rot_offset=0.05)
    sector_blocks('dais_step3', 4.62, 5.3, 0.0, 0.38, 18, stone, PALE, seg=3, gold_every=3, gold_mat=gold, phase=0.2)
    band = C.disk_bm(7.4, 0.38, rings=6, seg=72, r_inner=5.3)
    add_static(C.obj_from_bm('dais_band1', band, [stone]), BAND, var=0)
    for r0, r1 in ((5.28, 5.4), (7.3, 7.42)):
        add_static(C.obj_from_bm('dais_band1gold', C.ring_band_bm(r0, r1, 0.34, 0.43, seg=96), [gold]), (1, 1, 1), 0, 0, subdiv=False)
    for i in range(12):
        a = math.tau * (i + 0.5) / 12
        g = C.annular_sector_bm(5.4, 7.3, a - 0.012, a + 0.012, 0.34, 0.42, seg=1)
        add_static(C.obj_from_bm(f'dais_band1div_{i}', g, [gold]), (1, 1, 1), 0, 0, subdiv=False)
    glyph_ring('dais_band1glyphs', 6.35, 0.392, 36, 0.78, m['glyph'], rot_offset=0.02)
    emissive_ring_band('dais_band1glow', 5.48, 5.56, 0.392, 96, m['glyph'], GLYPHS)
    n = 22
    for i in range(n):
        a0 = math.tau * i / n + 0.012
        a1 = math.tau * (i + 1) / n - 0.012
        h = 0.38 + R.uniform(-0.02, 0.05)
        bm = C.annular_sector_bm(7.42, 8.15 + R.uniform(-0.05, 0.1), a0, a1, 0.0, h, seg=3, bevel=0.05)
        add_static(C.obj_from_bm(f'dais_rim_{i}', bm, [stone]), PALE, var=0.08)
        if i % 4 == 1:
            for aa in (a0 + 0.02, a1 - 0.02):
                cap = C.annular_sector_bm(7.9, 8.3, aa - 0.035, aa + 0.035, 0.0, h + 0.06, seg=1, bevel=0.02)
                add_static(C.obj_from_bm(f'dais_rimcap_{i}', cap, [gold]), (1, 1, 1), 0, 0, subdiv=False)


def build_floor(m, lod):
    stone = m['stone']
    bm = C.disk_bm(52, -0.06, rings=10, seg=48)
    ground = C.obj_from_bm('ground', bm, [m['plain']])
    C.box_uv(ground, scale=0.3)
    C.paint_corners(ground, lambda co, n, i: GRASS if (math.sin(co.x * 0.7) + math.cos(co.y * 0.6)) > 0.3 else EARTH)
    STATIC.append(ground)
    rings = [(8.25, 1.25), (9.6, 1.35), (11.05, 1.45), (12.6, 1.6), (14.3, 1.8), (16.2, 2.0), (18.4, 2.3),
             (20.9, 2.6), (23.7, 3.0), (26.9, 3.4), (30.5, 3.8), (34.5, 4.2), (39.0, 4.6), (44.0, 5.0)]
    if lod == 1:
        rings = rings[:12]
    k = 0
    for ri, (r0, w) in enumerate(rings):
        r1 = r0 + w - 0.08
        circ = math.tau * (r0 + w / 2)
        n = max(8, int(circ / (w * R.uniform(1.15, 1.5))))
        for i in range(n):
            a0 = math.tau * i / n + 0.05 / r0
            a1 = math.tau * (i + 1) / n - 0.05 / r0
            amid = (a0 + a1) / 2
            if math.sin(amid) * r0 < -12.5:   # behind the camera
                continue
            if R.random() < 0.04 + 0.012 * ri:
                continue
            h = R.uniform(0.05, 0.14)
            bm = C.annular_sector_bm(r0 + R.uniform(0, 0.08), r1 - R.uniform(0, 0.08), a0, a1, -0.08, h,
                                     seg=2 if ri < 6 else 3, bevel=0.03 if ri < 8 else 0.0)
            C.transform_bm(bm, rot=(R.uniform(-0.015, 0.015), R.uniform(-0.015, 0.015), 0))
            o = C.obj_from_bm(f'slab_{k}', bm, [stone])
            base = PALE if R.random() < 0.7 else SLATE if R.random() < 0.3 else PALE_BLUE
            add_static(o, tuple(c * R.uniform(0.86, 1.0) for c in base), var=0.03, uv_scale=0.3)
            k += 1
    bm = bmesh.new()
    prev = None
    seg = 64
    for i in range(seg + 1):
        a = math.tau * i / seg
        rr = 49 + R.uniform(-1.5, 1.5)
        top = bm.verts.new((rr * math.cos(a), rr * math.sin(a), 0.1))
        bot = bm.verts.new((rr * 0.82 * math.cos(a), rr * 0.82 * math.sin(a), -12 - R.uniform(0, 6)))
        if prev:
            bm.faces.new((prev[0], prev[1], bot, top))
        prev = (top, bot)
    add_static(C.obj_from_bm('island_skirt', bm, [m['stone']]), (0.30, 0.22, 0.55), var=0.1)


def ivy_strand(m, name, start, length, seed=0, leaves_per_m=7):
    """Hanging ivy: a chain of diamond leaves drifting down with a gentle sway."""
    r = C.rng(seed)
    bm = bmesh.new()
    n = max(2, int(length * leaves_per_m))
    for i in range(n):
        t = i / (n - 1)
        p = start + Vector((math.sin(t * 5 + seed) * 0.15, math.cos(t * 4 + seed) * 0.1, -t * length))
        for side in (-1, 1):
            s = r.uniform(0.18, 0.32) * (1 - 0.35 * t)
            ang = r.uniform(0, math.tau)
            d = Vector((math.cos(ang), math.sin(ang), 0)) * s
            up = Vector((0, 0, s * 0.5))
            c = p + d * 0.6 * side
            bm.faces.new([bm.verts.new(c - d * 0.5), bm.verts.new(c + up), bm.verts.new(c + d * 0.5), bm.verts.new(c - up * 1.2)])
    o = C.obj_from_bm(name, bm, [m['plain']])
    C.box_uv(o)
    C.paint_corners(o, lambda co, nn, pi: LEAF_LIGHT if (pi * 7919) % 5 < 2 else LEAF)
    STATIC.append(o)
    return o


def pillar(m, name, x, y, height, width=2.4, broken=False, strip=True, ivy=True, seed=0, rot=0.0, base_z=0.0,
           capital=True):
    """Stacked-block square pillar with base, gold bands, violet rune strip and ivy."""
    stone, gold = m['stone'], m['gold']
    r = C.rng(seed)
    parts = []
    T = Matrix.Translation((x, y, base_z)) @ Matrix.Rotation(rot, 4, 'Z')

    def put(bm):
        bmesh.ops.transform(bm, matrix=T, verts=bm.verts)
        return bm

    parts.append(C.obj_from_bm(f'{name}_plinth', put(C.box_bm(width * 1.35, width * 1.35, 0.9, bevel=0.08)), [stone]))
    bm = C.box_bm(width * 1.18, width * 1.18, 0.35, bevel=0.05)
    C.transform_bm(bm, loc=(0, 0, 0.9))
    parts.append(C.obj_from_bm(f'{name}_plinth2', put(bm), [stone]))
    z = 1.25
    block_h = width * 0.62
    i = 0
    while z < height - 0.2:
        h = min(block_h * r.uniform(0.9, 1.1), height - z)
        w = width * r.uniform(0.97, 1.02)
        bm = C.box_bm(w, w, h - 0.03, bevel=0.06, jitter=0.02, r=r)
        C.transform_bm(bm, loc=(r.uniform(-0.03, 0.03), r.uniform(-0.03, 0.03), z), rot=(0, 0, r.uniform(-0.02, 0.02)))
        if broken and z + h >= height - 0.2:
            for v in bm.verts:
                if v.co.z > z + h * 0.5:
                    v.co.z -= r.uniform(0, h * 0.55)
        parts.append(C.obj_from_bm(f'{name}_blk{i}', put(bm), [stone]))
        z += h
        i += 1
    if capital and not broken:
        bm = C.box_bm(width * 1.3, width * 1.3, 0.55, bevel=0.07)
        C.transform_bm(bm, loc=(0, 0, height))
        parts.append(C.obj_from_bm(f'{name}_cap', put(bm), [stone]))
    for p in parts:
        add_static(p, PALE_LIGHT if r.random() < 0.5 else PALE, var=0.05)
    for bz in ([1.25, height - 0.05] if not broken else [1.25]):
        bm = C.box_bm(width * 1.06, width * 1.06, 0.16, bevel=0.02)
        C.transform_bm(bm, loc=(0, 0, bz - 0.08))
        add_static(C.obj_from_bm(f'{name}_gold', put(bm), [gold]), (1, 1, 1), 0, 0, subdiv=False)
    if strip:
        top = (height if not broken else height * 0.75) - 1.2
        sh = top - 2.0
        if sh > 1.0:
            bm = C.box_bm(width * 0.42, 0.08, sh, bevel=0.015)
            C.transform_bm(bm, loc=(0, -width * 0.5 - 0.02, 2.0))
            add_static(C.obj_from_bm(f'{name}_panel', put(bm), [stone]), (0.22, 0.12, 0.45), var=0.0)
            for dx in (-1, 1):
                bm = C.box_bm(0.08, 0.1, sh + 0.1)
                C.transform_bm(bm, loc=(dx * width * 0.23, -width * 0.5 - 0.03, 1.95))
                add_static(C.obj_from_bm(f'{name}_pgold', put(bm), [gold]), (1, 1, 1), 0, 0, subdiv=False)
            gb = bmesh.new()
            uvl = gb.loops.layers.uv.new('UVMap')
            gs = width * 0.34
            n = int(sh / (gs * 1.25))
            for k in range(n):
                cz = 2.0 + (k + 0.5) * sh / n
                quad = [(-gs / 2, cz - gs / 2), (gs / 2, cz - gs / 2), (gs / 2, cz + gs / 2), (-gs / 2, cz + gs / 2)]
                f = gb.faces.new([gb.verts.new((qx, -width * 0.5 - 0.075, qz)) for qx, qz in quad])
                for loop, uv in zip(f.loops, _cell_uvs(r.randrange(16))):
                    loop[uvl].uv = uv
            STRIPS.append(C.obj_from_bm(f'{name}_glyphs', put(gb), [m['strip']]))
    if ivy:
        top = height if not broken else height * 0.8
        for k in range(r.randint(2, 4)):
            side = r.choice([(-1, 0), (1, 0), (0, -1)])
            px = x + side[0] * width * 0.55 + (r.uniform(-0.4, 0.4) * width if side[0] == 0 else 0)
            py = y + side[1] * width * 0.55 + (r.uniform(-0.4, 0.4) * width if side[1] == 0 else 0)
            ivy_strand(m, f'{name}_ivy{k}', Vector((px, py, base_z + top + 0.2)), length=r.uniform(2.5, top * 0.6),
                       seed=seed * 31 + k)
    return parts


def arch(m, name, p0, p1, height, width=2.2, thickness=1.6, seed=0, broken_at=None):
    """Voussoir arch between two pillar tops (p0, p1 = (x, y)), springing at `height`."""
    stone, gold = m['stone'], m['gold']
    r = C.rng(seed)
    a = Vector((p0[0], p0[1], 0))
    b = Vector((p1[0], p1[1], 0))
    mid = (a + b) / 2
    rad = (b - a).length / 2
    ang = math.atan2(b.y - a.y, b.x - a.x)
    M = Matrix.Translation(Vector((mid.x, mid.y, height))) @ Matrix.Rotation(ang, 4, 'Z')
    n = 9
    for i in range(n):
        if broken_at is not None and i >= broken_at:
            break
        t0, t1 = math.pi * i / n + 0.01, math.pi * (i + 1) / n - 0.01
        bm = bmesh.new()
        ro, ri = rad + width * 0.5, rad - width * 0.5
        vs = []
        for tt in (t0, t1):
            for rr in (ri, ro):
                for yy in (-thickness / 2, thickness / 2):
                    vs.append(bm.verts.new((-math.cos(tt) * rr, yy, math.sin(tt) * rr)))

        def q(t_, r_, y_):
            return vs[t_ * 4 + r_ * 2 + y_]
        for f in ((q(0, 0, 0), q(1, 0, 0), q(1, 1, 0), q(0, 1, 0)), (q(0, 0, 1), q(0, 1, 1), q(1, 1, 1), q(1, 0, 1)),
                  (q(0, 1, 0), q(1, 1, 0), q(1, 1, 1), q(0, 1, 1)), (q(0, 0, 0), q(0, 0, 1), q(1, 0, 1), q(1, 0, 0)),
                  (q(0, 0, 0), q(0, 1, 0), q(0, 1, 1), q(0, 0, 1)), (q(1, 0, 0), q(1, 0, 1), q(1, 1, 1), q(1, 1, 0))):
            bm.faces.new(f)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        C._bevel(bm, 0.05)
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        add_static(C.obj_from_bm(f'{name}_{i}', bm, [stone]), PALE_LIGHT if i % 2 else PALE, var=0.05)
        if i == n // 2:
            kb = C.box_bm(0.6, thickness + 0.1, 0.25, bevel=0.03)
            C.transform_bm(kb, loc=(0, 0, rad + width * 0.5 - 0.05))
            bmesh.ops.transform(kb, matrix=M, verts=kb.verts)
            add_static(C.obj_from_bm(f'{name}_key', kb, [gold]), (1, 1, 1), 0, 0, subdiv=False)
    for k in range(4):
        t = r.uniform(0.15, 0.85) * math.pi
        if broken_at is not None and t > math.pi * broken_at / n:
            continue
        lp = Vector((-math.cos(t) * (rad - width * 0.5), r.uniform(-thickness / 2, thickness / 2), math.sin(t) * (rad - width * 0.5)))
        ivy_strand(m, f'{name}_ivy{k}', M @ lp, length=r.uniform(2, 4.5), seed=seed * 17 + k)


def rubble(m, name, center, count, spread, size=(0.5, 1.1), seed=0, base=PALE):
    r = C.rng(seed)
    for i in range(count):
        s = r.uniform(*size)
        bm = C.box_bm(s * r.uniform(0.8, 1.6), s * r.uniform(0.8, 1.3), s * r.uniform(0.5, 0.9), bevel=0.06, jitter=0.05, r=r)
        C.transform_bm(bm, loc=(center[0] + r.uniform(-spread, spread), center[1] + r.uniform(-spread, spread), -0.05),
                       rot=(r.uniform(-0.25, 0.25), r.uniform(-0.2, 0.2), r.uniform(0, math.tau)))
        add_static(C.obj_from_bm(f'{name}_{i}', bm, [m['stone']]), base, var=0.06)


def lamp_post(m, name, x, y, height=2.2, seed=0):
    """Short broken pillar with teal crystal inserts (the glowing posts in the reference)."""
    r = C.rng(seed)
    w = 0.9
    bm = C.box_bm(w * 1.3, w * 1.3, 0.45, bevel=0.05)
    C.transform_bm(bm, loc=(x, y, 0))
    add_static(C.obj_from_bm(f'{name}_base', bm, [m['stone']]), PALE, var=0.04)
    bm = C.box_bm(w, w, height, bevel=0.06, jitter=0.03, r=r)
    for v in bm.verts:
        if v.co.z > height * 0.8:
            v.co.z -= r.uniform(0, 0.35)
    C.transform_bm(bm, loc=(x, y, 0.45))
    add_static(C.obj_from_bm(f'{name}_shaft', bm, [m['stone']]), PALE_LIGHT, var=0.05)
    for (dx, dy) in ((0, -1), (-1, 0), (1, 0)):
        cb = C.box_bm(0.16 if dy else 0.1, 0.1 if dy else 0.16, height * 0.62, bevel=0.03)
        C.transform_bm(cb, loc=(x + dx * w * 0.5, y + dy * w * 0.5, 0.7))
        LAMPS.append(C.obj_from_bm(f'{name}_crys', cb, [m['lamp']]))
    cb = bmesh.new()
    bmesh.ops.create_cone(cb, cap_ends=True, segments=5, radius1=0.22, radius2=0.0, depth=0.8)
    C.transform_bm(cb, loc=(x, y, 0.45 + height - 0.1))
    LAMPS.append(C.obj_from_bm(f'{name}_top', cb, [m['lamp']]))


def blossom(m, name, pos, size, r):
    """Five-petal glowing flower plus two leaves."""
    bm = bmesh.new()
    centre = bm.verts.new(pos + Vector((0, 0, 0.02)))
    ring = []
    for k in range(10):
        a = math.tau * k / 10 + r.uniform(-0.1, 0.1)
        rr = size if k % 2 == 0 else size * 0.38
        ring.append(bm.verts.new(pos + Vector((math.cos(a) * rr, math.sin(a) * rr * 0.9, (0.08 if k % 2 == 0 else 0.0) * size))))
    for k in range(10):
        bm.faces.new((centre, ring[k], ring[(k + 1) % 10]))
    BLOSSOMS.append(C.obj_from_bm(name, bm, [m['blossom']]))
    lb = bmesh.new()
    for k in range(2):
        a = r.uniform(0, math.tau)
        d = Vector((math.cos(a), math.sin(a), 0.15)) * size * 2.0
        side = Vector((-math.sin(a), math.cos(a), 0)) * size * 0.5
        lb.faces.new([lb.verts.new(pos), lb.verts.new(pos + d * 0.5 + side), lb.verts.new(pos + d), lb.verts.new(pos + d * 0.5 - side)])
    lo = C.obj_from_bm(name + '_lf', lb, [m['plain']])
    C.box_uv(lo)
    C.fill_color(lo, LEAF)
    STATIC.append(lo)


def foreground_rocks(m, name, center, count, scale, seed=0):
    r = C.rng(seed)
    for i in range(count):
        s = scale * r.uniform(0.45, 1.0)
        bm = C.rock_bm(r, s, squash=(r.uniform(0.9, 1.4), r.uniform(0.8, 1.2), r.uniform(0.6, 0.9)), subdiv=1, noise=0.22)
        p = (center[0] + r.uniform(-1, 1) * scale * 1.2, center[1] + r.uniform(-1, 1) * scale * 0.8, s * 0.35)
        C.transform_bm(bm, loc=p, rot=(r.uniform(-0.3, 0.3), r.uniform(-0.3, 0.3), r.uniform(0, math.tau)))
        add_static(C.obj_from_bm(f'{name}_{i}', bm, [m['stone']]), tuple(c * r.uniform(0.85, 1.1) for c in ROCK_VIOLET),
                   var=0.12, uv_scale=0.5)
        for k in range(r.randint(3, 7)):
            ang = r.uniform(0, math.tau)
            rad = r.uniform(0.2, 0.75) * s
            top = Vector((p[0] + math.cos(ang) * rad, p[1] + math.sin(ang) * rad, p[2] + s * 0.55))
            blossom(m, f'{name}_bl{i}_{k}', top, r.uniform(0.16, 0.3), r)


def gold_block(m, name, loc, size, rot=0.0, seed=0):
    """Chunky stone block with gold corner brackets (foreground, both sides of the dais)."""
    r = C.rng(seed)
    bm = C.box_bm(*size, bevel=0.08, jitter=0.03, r=r)
    C.transform_bm(bm, loc=loc, rot=(0, 0, rot))
    add_static(C.obj_from_bm(name, bm, [m['stone']]), PALE_LIGHT, var=0.05)
    sx, sy, sz = size
    M = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(rot, 4, 'Z')
    for cx in (-1, 1):
        for cy in (-1, 1):
            gb = C.box_bm(0.22, 0.22, sz + 0.06, bevel=0.03)
            C.transform_bm(gb, loc=(cx * (sx / 2 - 0.06), cy * (sy / 2 - 0.06), -0.02))
            bmesh.ops.transform(gb, matrix=M, verts=gb.verts)
            add_static(C.obj_from_bm(name + '_g', gb, [m['gold']]), (1, 1, 1), 0, 0, subdiv=False)
    for cy in (-1, 1):
        gb = C.box_bm(sx + 0.04, 0.16, 0.14, bevel=0.03)
        C.transform_bm(gb, loc=(0, cy * (sy / 2 - 0.04), sz - 0.08))
        bmesh.ops.transform(gb, matrix=M, verts=gb.verts)
        add_static(C.obj_from_bm(name + '_gt', gb, [m['gold']]), (1, 1, 1), 0, 0, subdiv=False)


def build_ruins(m, lod):
    pillar(m, 'pillarL1', -12.4, 10.5, 12.4, width=2.9, seed=1)
    pillar(m, 'pillarL2', -7.6, 19.0, 12.4, width=3.0, seed=2)
    arch(m, 'archL', (-12.4, 10.5), (-7.6, 19.0), 12.6, width=2.4, thickness=2.4, seed=3)
    pillar(m, 'pillarR1', 19.5, 30.0, 14.5, width=2.6, seed=4)
    pillar(m, 'pillarR2', 27.5, 26.0, 14.5, width=2.6, seed=5, strip=False)
    arch(m, 'archR', (19.5, 30.0), (27.5, 26.0), 14.7, width=2.2, thickness=2.2, seed=6)
    pillar(m, 'stumpA', 13.0, 12.0, 6.5, width=2.2, broken=True, seed=7)
    pillar(m, 'stumpB', -18.0, 27.0, 8.0, width=2.4, broken=True, seed=8)
    pillar(m, 'stumpC', 7.5, 28.0, 4.0, width=2.0, broken=True, seed=9, strip=False)
    pillar(m, 'stumpD', -26.0, 5.0, 5.5, width=2.4, broken=True, seed=10)
    pillar(m, 'stumpE', 24.0, 6.0, 5.0, width=2.2, broken=True, seed=11, strip=False)
    if lod == 0:
        pillar(m, 'stumpF', 33.0, 20.0, 9.0, width=2.6, broken=True, seed=12)
    lamp_post(m, 'lampA', -10.5, 4.5, 2.2, seed=1)
    lamp_post(m, 'lampB', -4.2, 13.5, 2.0, seed=2)
    lamp_post(m, 'lampC', 18.0, 16.0, 2.6, seed=3)
    lamp_post(m, 'lampD', 9.5, 3.0, 1.8, seed=4)
    rubble(m, 'rubA', (14.5, 10.0), 6, 2.5, seed=1)
    rubble(m, 'rubB', (-15.0, 8.0), 6, 2.5, seed=2)
    rubble(m, 'rubC', (22.0, 18.0), 5, 2.0, seed=3)
    rubble(m, 'rubD', (-20.0, 24.0), 5, 2.5, seed=4)
    rubble(m, 'rubE', (4.0, 20.0), 4, 2.0, seed=5)
    rubble(m, 'rubF', (30.0, 8.0), 6, 3.0, seed=6, size=(0.8, 1.6))
    broken_wall(m, 'wallL', (-9.5, 6.0), 4, rot=0.35, seed=1)
    broken_wall(m, 'wallR', (10.5, 8.5), 5, rot=-0.5, seed=2)
    broken_wall(m, 'wallB', (-2.0, 24.0), 6, rot=0.05, seed=3)
    broken_wall(m, 'wallR2', (17.0, 2.5), 3, rot=-1.1, seed=4)
    rubble(m, 'rubG', (-7.5, 2.5), 4, 1.6, seed=7, size=(0.4, 0.9))
    rubble(m, 'rubH', (8.0, 5.5), 4, 1.6, seed=8, size=(0.4, 0.9))
    gold_block(m, 'fgBlockL', (-2.9, -9.3, 0.0), (1.6, 1.4, 1.4), rot=0.12, seed=1)
    gold_block(m, 'fgBlockR', (3.7, -7.6, 0.0), (1.4, 1.2, 1.15), rot=-0.2, seed=2)
    gold_block(m, 'fgBlockR2', (9.6, -3.6, 0.0), (1.4, 1.3, 1.0), rot=0.3, seed=3)
    foreground_rocks(m, 'rocksL', (-4.9, -10.3), 5, 1.25, seed=1)
    foreground_rocks(m, 'rocksR', (5.7, -9.3), 6, 1.45, seed=2)
    foreground_rocks(m, 'rocksM', (13.5, 0.5), 4, 1.3, seed=3)
    foreground_rocks(m, 'rocksB', (-13.0, 2.0), 4, 1.4, seed=4)


def broken_wall(m, name, origin, n_blocks, rot=0.0, seed=0):
    """Low ruined wall: two courses of chunky blocks, upper course partly fallen."""
    r = C.rng(seed)
    T = Matrix.Translation((origin[0], origin[1], 0)) @ Matrix.Rotation(rot, 4, 'Z')
    x = 0.0
    for i in range(n_blocks):
        w = r.uniform(1.1, 1.6)
        for course in range(2):
            if course == 1 and r.random() < 0.45:
                continue
            h = r.uniform(0.7, 0.95)
            bm = C.box_bm(w - 0.06, r.uniform(0.9, 1.1), h, bevel=0.07, jitter=0.04, r=r)
            if course == 1 and r.random() < 0.5:
                for v in bm.verts:
                    if v.co.z > h * 0.5:
                        v.co.z -= r.uniform(0, h * 0.4)
            C.transform_bm(bm, loc=(x + w / 2, r.uniform(-0.05, 0.05), course * 0.85), rot=(0, 0, r.uniform(-0.05, 0.05)))
            bmesh.ops.transform(bm, matrix=T, verts=bm.verts)
            add_static(C.obj_from_bm(f'{name}_{i}_{course}', bm, [m['stone']]), PALE if r.random() < 0.6 else PALE_LIGHT, var=0.06)
        x += w
    if r.random() < 0.8:
        ivy_strand(m, f'{name}_ivy', T @ Vector((x * 0.4, -0.55, 1.75)), length=1.4, seed=seed * 13)


def build_crystal(m):
    """Elongated faceted bipyramid with two small satellite shards (pivot = centre)."""
    r = C.rng(42)
    h = CRYSTAL_HEIGHT
    bm = bmesh.new()
    sides = 7
    levels = [(0.0, 0.0), (0.18, 0.55), (0.42, 1.0), (0.62, 0.86), (1.0, 0.0)]
    rmax = 1.65
    rings = []
    for t, k in levels:
        z = -h / 2 + t * h
        if k == 0:
            rings.append([bm.verts.new((r.uniform(-0.05, 0.05), r.uniform(-0.05, 0.05), z))])
            continue
        ring = []
        for s in range(sides):
            a = math.tau * s / sides + r.uniform(-0.12, 0.12) + t * 0.6
            rr = rmax * k * r.uniform(0.85, 1.08)
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr * 0.92, z + r.uniform(-0.18, 0.18))))
        rings.append(ring)
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        if len(a) == 1:
            for s in range(sides):
                bm.faces.new((a[0], b[(s + 1) % sides], b[s]))
        elif len(b) == 1:
            for s in range(sides):
                bm.faces.new((a[s], a[(s + 1) % sides], b[0]))
        else:
            for s in range(sides):
                bm.faces.new((a[s], a[(s + 1) % sides], b[(s + 1) % sides], b[s]))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for (dx, dz, sc, tilt) in ((-1.25, -2.6, 0.32, 0.5), (1.05, -3.0, 0.22, -0.6)):
        sb = bmesh.new()
        bmesh.ops.create_cone(sb, cap_ends=False, segments=5, radius1=0.0, radius2=1.0, depth=2.0)
        sb2 = bmesh.new()
        bmesh.ops.create_cone(sb2, cap_ends=False, segments=5, radius1=1.0, radius2=0.0, depth=3.5)
        C.transform_bm(sb2, loc=(0, 0, 2.75))
        C.add_bm(sb, sb2)
        bmesh.ops.remove_doubles(sb, verts=sb.verts, dist=0.01)
        C.transform_bm(sb, loc=(dx, 0.2, dz), rot=(0.1, tilt, 0), scale=(sc, sc, sc))
        C.add_bm(bm, sb)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = C.obj_from_bm(f'{ASSET}__crystal', bm, [m['crystal']])
    o.location = CRYSTAL_CENTER
    return o


def build_ring(m):
    """Orbiting runestones linked by gold bars; built in the ring plane, then tilted."""
    stone, gold = m['stone'], m['gold']
    n = 10
    parts = []
    glyph_bm = bmesh.new()
    uvl = glyph_bm.loops.layers.uv.new('UVMap')
    half = math.tau / n / 2
    for i in range(n):
        a = math.tau * i / n
        M = Matrix.Translation((math.cos(a) * RING_RADIUS, math.sin(a) * RING_RADIUS, 0)) @ Matrix.Rotation(a, 4, 'Z')
        bm = C.box_bm(0.5, 1.3, 0.84, bevel=0.07)
        C.transform_bm(bm, loc=(0, 0, -0.42))
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
        o = C.obj_from_bm(f'ring_blk{i}', bm, [stone])
        C.box_uv(o, 0.6, offset_seed=i)
        C.fill_color(o, SLATE)
        parts.append(o)
        for zz in (-0.42, 0.42):
            gb = C.box_bm(0.56, 1.38, 0.1, bevel=0.025)
            C.transform_bm(gb, loc=(0.0, 0, zz - 0.045))
            bmesh.ops.transform(gb, matrix=M, verts=gb.verts)
            go = C.obj_from_bm(f'ring_gold{i}', gb, [gold])
            C.box_uv(go)
            C.fill_color(go, (1, 1, 1))
            parts.append(go)
        gs = 0.62
        quad = [(-gs / 2, -gs / 2), (gs / 2, -gs / 2), (gs / 2, gs / 2), (-gs / 2, gs / 2)]
        f = glyph_bm.faces.new([glyph_bm.verts.new(M @ Vector((0.258, qy, qz))) for qy, qz in quad])
        for loop, uv in zip(f.loops, _cell_uvs((i * 5 + 3) % 16)):
            loop[uvl].uv = uv
        a2 = a + half
        L = 2 * RING_RADIUS * math.sin(half) - 1.3
        lb = C.box_bm(0.15, L + 0.1, 0.15, bevel=0.035)
        C.transform_bm(lb, loc=(0, 0, -0.075))
        Ml = Matrix.Translation((math.cos(a2) * RING_RADIUS * math.cos(half), math.sin(a2) * RING_RADIUS * math.cos(half), 0)) @ Matrix.Rotation(a2, 4, 'Z')
        bmesh.ops.transform(lb, matrix=Ml, verts=lb.verts)
        lo = C.obj_from_bm(f'ring_link{i}', lb, [gold])
        C.box_uv(lo)
        C.fill_color(lo, (1, 1, 1))
        parts.append(lo)
    T = ring_matrix()
    for o in parts:
        o.data.transform(T)
    glyph_bm.transform(T)
    glyphs = C.obj_from_bm(f'{ASSET}__ringGlyphs', glyph_bm, [m['ringGlyph']])
    return parts, glyphs


def ring_matrix():
    from mathutils import Euler
    return Matrix.Translation(CRYSTAL_CENTER) @ Euler(RING_TILT, 'XYZ').to_matrix().to_4x4()


def pivot_ring(ring, glyphs):
    """After the bake: the ring and its glyphs get the ring frame as object transform (pivot at
    the crystal centre, local +Z = spin axis), exported with keep_transform."""
    T = ring_matrix()
    for o in (ring, glyphs):
        o.data.transform(T.inverted())
        o.matrix_world = T


def make_camera():
    cam_data = bpy.data.cameras.new('cam')
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.angle_y = math.radians(CAM_VFOV)
    cam_data.shift_x, cam_data.shift_y = CAM_SHIFT
    cam_data.clip_start, cam_data.clip_end = 0.5, 400
    cam = bpy.data.objects.new('camera', cam_data)
    C.link(cam)
    cam.location = CAM_LOC
    d = Vector(CAM_TARGET) - Vector(CAM_LOC)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = cam
    return cam


def make_bake_lights():
    scene = bpy.context.scene
    world = bpy.data.worlds.new('bakeWorld')
    scene.world = world
    try:
        world.use_nodes = True
    except Exception:
        pass
    nt = world.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    geo = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(geo.outputs['Generated'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[0].color = (0.20, 0.10, 0.42, 1)
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = (0.08, 0.09, 0.30, 1)
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = 0.85

    def light(name, kind, loc, rot, color, energy, size=1.0):
        ld = bpy.data.lights.new(name, kind)
        ld.color = color
        ld.energy = energy
        if kind == 'SUN':
            ld.angle = math.radians(size)
        elif kind == 'AREA':
            ld.size = size
        else:
            ld.shadow_soft_size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = rot
        C.link(lo)
        return lo
    # moonlight from high front-left: lit tops pale, camera-facing sides mid, rest in violet fill
    light('moon', 'SUN', (0, 0, 30), (math.radians(34), 0, math.radians(-30)), (0.92, 0.90, 1.0), 0.95, 8)
    light('crystalGlow', 'POINT', CRYSTAL_CENTER, (0, 0, 0), (0.2, 1.0, 0.9), 2600, 1.6)
    light('crystalLow', 'POINT', (0, 0, 2.6), (0, 0, 0), (0.2, 1.0, 0.9), 600, 0.6)
    light('rimL', 'AREA', (-24, -2, 6), (math.radians(90), 0, math.radians(-75)), (1.0, 0.3, 0.85), 4500, 14)
    light('rimR', 'AREA', (26, 0, 6), (math.radians(90), 0, math.radians(75)), (1.0, 0.3, 0.85), 4500, 14)
    light('back', 'AREA', (0, 45, 14), (math.radians(-70), 0, 0), (0.5, 0.3, 1.0), 16000, 30)


def preview_materials(mats):
    """Swap materials to unlit emission (base × COLOR_0) for a fast look-alike preview."""
    for mat in list(mats):
        if mat is None or not mat.node_tree:
            continue
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        bsdf = next((n for n in nodes if n.type == 'BSDF_PRINCIPLED'), None)
        out = next((n for n in nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if bsdf is None or out is None:
            continue
        emis = nodes.new('ShaderNodeEmission')
        src = bsdf.inputs['Base Color'].links[0].from_socket if bsdf.inputs['Base Color'].is_linked else None
        if mat.name.startswith(('M_Emissive', 'M_Crystal')):
            emis.inputs['Color'].default_value = bsdf.inputs['Emission Color'].default_value
            emis.inputs['Strength'].default_value = 2.0
            if bsdf.inputs['Alpha'].is_linked:
                mix = nodes.new('ShaderNodeMixShader')
                tr = nodes.new('ShaderNodeBsdfTransparent')
                links.new(bsdf.inputs['Alpha'].links[0].from_socket, mix.inputs['Fac'])
                links.new(tr.outputs[0], mix.inputs[1])
                links.new(emis.outputs[0], mix.inputs[2])
                links.new(mix.outputs[0], out.inputs['Surface'])
                continue
        elif src is not None:
            links.new(src, emis.inputs['Color'])
            emis.inputs['Strength'].default_value = 1.35 if mat.name.startswith('M_Gold') else 1.0
        else:
            emis.inputs['Color'].default_value = bsdf.inputs['Base Color'].default_value
        links.new(emis.outputs[0], out.inputs['Surface'])


def render_preview(path, res):
    scene = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            continue
    scene.render.resolution_x = res
    scene.render.resolution_y = int(res * 941 / 1672)
    scene.render.film_transparent = True
    scene.view_settings.view_transform = 'Standard'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print(f'[preview] {path}')


# ---------------------------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------------------------

CARD_ANCHORS = [
    # (centre, Euler XYZ radians, scale vs a 1.5 × 2.1 card); card front faces -Y (the camera)
    ((2.9, -6.5, 4.1), (math.radians(90 + 4), math.radians(-7), math.radians(-22)), 2.5),   # near right
    ((-5.8, 0.5, 5.2), (math.radians(90 + 2), math.radians(5), math.radians(14)), 2.45),     # left of crystal
    ((-3.6, 16.0, 11.4), (math.radians(90), math.radians(4), math.radians(8)), 2.3),          # far, behind
    ((11.5, 6.5, 5.3), (math.radians(90 - 8), math.radians(-18), math.radians(-38)), 2.3),   # far right (back)
]


def build(lod):
    LOD[0] = lod
    for lst in (STATIC, GLYPHS, STRIPS, BLOSSOMS, LAMPS):
        lst.clear()
    C.reset_scene()
    m = make_materials()
    build_dais(m)
    build_floor(m, lod)
    build_ruins(m, lod)
    crystal = build_crystal(m)
    ring, ring_glyphs = build_ring(m)
    make_camera()
    return crystal, ring, ring_glyphs


def light_stats(objs):
    """Median baked irradiance on up-facing vs. camera-facing corners (calibration log)."""
    import numpy as np
    ups, sides = [], []
    for o in objs:
        if True:
            arr = C.color_array(o, 'Light')[:, :3]
            nm = o.matrix_world.to_3x3()
            for poly in o.data.polygons:
                n = nm @ poly.normal
                tgt = ups if n.z > 0.8 else sides if n.y < -0.8 else None
                if tgt is not None:
                    tgt.extend(arr[li] for li in poly.loop_indices)
    for name, v in (('up', ups), ('side(-Y)', sides)):
        if v:
            print(f'[light] {name:9s} median {np.median(np.array(v), axis=0).round(3)}  n={len(v)}')


def finish(crystal, ring_parts, ring_glyphs, lod, preview, export):
    if ARGS['bake']:
        C.tag_islands(STATIC)
        C.tag_islands(ring_parts)
    static = C.join(STATIC, f'{ASSET}__static')
    ring = C.join(ring_parts, f'{ASSET}__ring')
    if ARGS['bake']:
        make_bake_lights()
        C.set_bake_emission(bpy.data.materials, True)
        C.bake_vertex_light([static, ring], samples=ARGS['samples'])
        light_stats([static])
        for o in (static, ring):
            C.fill_occluded_islands(o)
            C.combine_light(o, exposure=1.0, gamma=1.2, floor=(0.05, 0.035, 0.12), sat=STONE_SATURATION)
        C.apply_haze(static, CAM_LOC, HAZE, start=20, span=40, max_amount=0.8)
        C.set_bake_emission(bpy.data.materials, False)
    pivot_ring(ring, ring_glyphs)
    glyphs = C.join(GLYPHS, f'{ASSET}__glyphs')
    strips = C.join(STRIPS, f'{ASSET}__strips')
    blossoms = C.join(BLOSSOMS, f'{ASSET}__blossoms')
    lamps = C.join(LAMPS, f'{ASSET}__lamps')
    parts = [('static', static, False), ('glyphs', glyphs, False), ('strips', strips, False),
             ('blossoms', blossoms, False), ('lamps', lamps, False), ('crystal', crystal, True),
             ('ring', ring, True), ('ringGlyphs', ring_glyphs, True)]
    for _, o, _ in parts:
        if o is not None:
            C.strip_extra_colors(o)
            C.remove_unused_uvs(o)
    print(f'[menu] lod{lod} triangles: {C.tri_count([o for _, o, _ in parts if o is not None])}')
    if export:
        asset = Asset(ASSET if lod == 0 else f'{ASSET}-lod1', category='menu', node_prefix=ASSET)
        for part, o, keep in parts:
            if o is not None:
                asset.add(part, o, keep_transform=keep)
        asset.anchor('crystal', CRYSTAL_CENTER)
        for i, (loc, rot, _scale) in enumerate(CARD_ANCHORS):
            asset.anchor(f'card{i}', loc, tuple(math.degrees(r) for r in rot))
        asset.anchor('camera', CAM_LOC)
        asset.export(ARGS_NS, image_format='WEBP')
    if preview:  # after the export: the preview swaps the materials for emission look-alikes
        preview_materials(bpy.data.materials)
        for lo in [o for o in bpy.context.scene.objects if o.type == 'LIGHT']:
            bpy.data.objects.remove(lo)
        render_preview(preview, ARGS['res'])


def report_projection():
    """Prints where key points land in the 1672 x 941 reference frame (calibration aid)."""
    from bpy_extras.object_utils import world_to_camera_view
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = 1672, 941
    cam = scene.camera
    bpy.context.view_layer.update()
    pts = {
        'crystal_top': (0, 0, CRYSTAL_CENTER[2] + CRYSTAL_HEIGHT / 2),
        'crystal_bottom': (0, 0, CRYSTAL_CENTER[2] - CRYSTAL_HEIGHT / 2),
        'dais_top_front': (0, -2.0, 1.3), 'band1_front': (0, -7.4, 0.38), 'band1_left': (-7.4, 0, 0.38),
        'band1_right': (7.4, 0, 0.38), 'rim_front': (0, -8.2, 0.0),
    }
    for name, p in pts.items():
        v = world_to_camera_view(scene, cam, Vector(p))
        print(f'[proj] {name:16s} x={v.x * 1672:7.1f} y={(1 - v.y) * 941:7.1f} d={v.z:6.1f}')


def main():
    if ARGS['projection']:
        build(0)
        report_projection()
        return
    lods = [0, 1] if ARGS['lod'] == -1 else [ARGS['lod']]
    for lod in lods:
        crystal, ring, ring_glyphs = build(lod)
        preview = ARGS['preview'] if (ARGS['preview'] and lod == lods[0]) else ''
        finish(crystal, ring, ring_glyphs, lod, preview, ARGS['export'])


main()
