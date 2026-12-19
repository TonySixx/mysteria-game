"""Card pack tomes (WP-ASSET-MENU-PACK) — reference: remake-design/references/C/pack-opening.png.

A heavy rune-sealed tome built from separate parts so the store can shake it, crack the seal,
tear the cover open along a jagged seam and let the cards out. Two variants with the same node
names (node prefix `pack`), keeping the legacy pack images recognisable:

    pack-premium.glb   navy leather with a steel rim, gold-ringed medallion, glowing cyan rune disc, steel corner clasps, teal rune ribbons
    pack-basic.glb     orange wood-grain cover, oval amber rune seal, leather straps

Coordinates (Blender, Z-up): the tome lies on its back, cover up (+Z), top edge toward +Y,
spine on the left (-X). Origin = centre of the back board's underside. In the game (Y-up) the
cover faces +Y and the top edge -Z; the pack stage's `anchor__pack` stands it up facing the camera.

Parts (`pack__<part>`; pivots for the store choreography, WP-STORE; see
src/scene/backdrops/pack/packSpec.ts):

    back        back board + spine + the whole cover below the tear (static body)  M_Leather
    pages       page block (where the cards come out)                              M_Parchment
    coverL      torn top-left flap (strip above the jagged tear, left of the rip) with its corner clasp;
                pivot = outer end of the tear line (x -1.0, y ~0.7, z 0.24); posePack lifts and curls it out
    coverR      torn top-right flap, mirrored (pivot x +1.0)
    seal        medallion rune disc (premium: cut from the painted cover, glowing)  M_Emissive_Cyan / M_Emissive_Amber
    ribbon0..3  rune ribbons / straps across the seam; pivot = ribbon centre       M_Emissive_Teal / M_Leather
    glow        inner light slab between pages and cover (fade in when it cracks)  M_Glow
    anchors: cardEmit (cards leave here, along +Z), seal, hingeL, hingeR, fx

    npm run assets:build -- pack [--only make_pack]
"""
from __future__ import annotations

import math
import os
import sys

import bmesh
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                        # tools/blender (shared _lib)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'menu'))  # menu/common.py helpers (same WP)
from _lib import Asset, begin  # noqa: E402
import common as C  # noqa: E402

ARGS = begin(__file__)

W, H = 2.0, 1.9             # cover size (x, y): flatter and wider than a real tome (pack-opening.png)
BACK_T = 0.08               # board thickness
PAGES_T = 0.12               # page block (thin: the tome reads flat and wide like pack-opening.png)
Z_COVER = BACK_T + PAGES_T  # cover underside
COVER_T = 0.08
HINGE_Z = Z_COVER + COVER_T / 2

VARIANTS = {
    'premium': {
        'cover_tex': 'cover_premium.png', 'tex_aspect': 768 / 734, 'seal_tex': True, 'leather': (0.06, 0.08, 0.2),
        'seal_slot': 'M_Crystal_Blue', 'seal_shape': (0.345, 0.345), 'seal_color': (0.3, 0.7, 1.0),
        'ribbon_slot': 'M_Emissive_Teal', 'metal': (0.36, 0.38, 0.46), 'glow': (0.55, 0.85, 1.0),
    },
    'basic': {
        'cover_tex': 'cover_basic.png', 'tex_aspect': 1.9 / 2.6, 'seal_tex': False, 'leather': (0.42, 0.16, 0.06),
        'seal_slot': 'M_Emissive_Amber', 'seal_shape': (0.3, 0.4), 'seal_color': (1.0, 0.55, 0.15),
        'ribbon_slot': 'M_Cloth', 'metal': (0.42, 0.36, 0.32), 'glow': (1.0, 0.8, 0.45),
    },
}

RIBBONS = ((0.72, 8, 1.25), (-0.78, -6, 1.3), (0.28, -14, 1.0), (-0.34, 12, 0.95))  # (y, angle°, length)


TEAR_DEPTH = 0.25  # the torn top strip (two flaps) is this deep below the top edge (above the medallion ring)
SEAL_C = (0.0, 0.059)  # centre of the painted medallion's rune disc on the cover (premium, cover_premium.png)
TEAR_N = 24        # samples of the tear line across the cover (even: the flaps split at the middle one)


def tear_y(x: float) -> float:
    """Jagged tear across the cover near the top edge (deterministic zig-zag)."""
    k = (x + W / 2) / W * 11
    i = int(k)
    zig = 0.07 if i % 2 == 0 else -0.05
    return H / 2 - TEAR_DEPTH + zig * (1 - abs((k - i) - 0.5) * 2) + 0.02 * math.sin(x * 9.0)


def tear_line():
    return [(-W / 2 + W * i / TEAR_N, tear_y(-W / 2 + W * i / TEAR_N)) for i in range(TEAR_N + 1)]


def split_seam(bottom):
    """Jagged rip between the two top flaps, from the tear line up to the top edge."""
    x0, y0 = bottom
    n = 6
    pts = []
    for j in range(1, n + 1):
        y = y0 + (H / 2 - y0) * j / n
        pts.append((x0 + (0.06 if j % 2 else -0.05) * (1 if j < n else 0.4), y))
    return pts


def cover_slab(name: str, outline, leather, tex_h: float):
    """Extruded cover piece (outline in cover xy) with the painted cover planar-mapped over it."""
    bm = bmesh.new()
    vb = [bm.verts.new((x, y, Z_COVER)) for x, y in outline]
    vt = [bm.verts.new((x, y, Z_COVER + COVER_T)) for x, y in outline]
    caps = [bm.faces.new(vt), bm.faces.new(list(reversed(vb)))]
    m = len(outline)
    for i in range(m):
        j = (i + 1) % m
        bm.faces.new([vb[i], vb[j], vt[j], vt[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=caps)
    obj = C.obj_from_bm(name, bm, [leather])
    C.planar_uv(obj, axis='Z', rect=(-W / 2, -tex_h / 2, W / 2, tex_h / 2))
    return obj


def corner_iron(name: str, corners, metal, reach: float = 0.44):
    """Chunky steel corner clasps (L plates + a riveted boss) at the given (sx, sy) corners."""
    iron = bmesh.new()
    for sx, sy in corners:
        cx, cy = sx * (W / 2 - 0.17), sy * (H / 2 - 0.17)
        for px, py, ox, oy in ((0.44, 0.13, 0.0, sy * 0.15), (0.13, reach, sx * 0.15, sy * (0.44 - reach) / 2)):
            b = C.box_bm(px, py, 0.09, bevel=0.025)
            C.transform_bm(b, loc=(cx + ox, cy + oy, Z_COVER + COVER_T - 0.005))
            C.add_bm(iron, b)
        boss = C.box_bm(0.24, 0.24, 0.17, bevel=0.05)  # chunky corner post
        C.transform_bm(boss, loc=(cx, cy, Z_COVER + COVER_T))
        C.add_bm(iron, boss)
    obj = C.obj_from_bm(name, iron, [metal])
    C.box_uv(obj, 0.5)
    return obj


def cover_pieces(leather, metal, tex_h: float):
    """Whole cover body (below the tear) + the two torn top flaps with their corner clasps."""
    tear = tear_line()
    mid = TEAR_N // 2
    seam = split_seam(tear[mid])
    body = cover_slab('cover', [(-W / 2, -H / 2), (W / 2, -H / 2)] + tear[::-1], leather, tex_h)
    body = C.join([body, corner_iron('cover_iron', ((-1, -1), (1, -1)), metal)], 'cover')
    left = [(-W / 2, H / 2)] + tear[: mid + 1] + seam
    right = tear[mid:] + [(W / 2, H / 2)] + seam[::-1]
    flap_l = C.join([cover_slab('coverL', left, leather, tex_h), corner_iron('coverL_iron', ((-1, 1),), metal, reach=0.3)], 'coverL')
    flap_r = C.join([cover_slab('coverR', right, leather, tex_h), corner_iron('coverR_iron', ((1, 1),), metal, reach=0.3)], 'coverR')
    return body, flap_l, flap_r, tear


def set_pivot(obj, pivot):
    """Moves the object origin to `pivot` (world), keeping the geometry in place."""
    obj.data.transform(Matrix.Translation(-Vector(pivot)))
    obj.location = pivot


def build(variant: str):
    v = VARIANTS[variant]
    C.reset_scene()
    cover_img = C.load_image(os.path.join(HERE, 'textures', v['cover_tex']), f'cover_{variant}')
    leather_tex = C.slot_material('M_Leather', image=cover_img, use_vcol=False)
    parchment = C.slot_material('M_Parchment', color=(0.92, 0.84, 0.66), use_vcol=False)
    metal = C.slot_material('M_Metal', color=v['metal'], use_vcol=False, extras={'shine': 0.5})
    if v['seal_tex']:
        # the medallion's rune disc, cut from the painted cover and drawn glowing (PackModel M_Emissive_Cyan)
        seal_mat = C.slot_material('M_Emissive_Cyan', image=cover_img, use_vcol=False)
    else:
        seal_mat = C.slot_material(v['seal_slot'], color=v['seal_color'], use_vcol=False, emission=v['seal_color'],
                                   emission_strength=3.0, extras={'intensity': 1.6, 'pulse': 0.35, 'speed': 0.5})
    if v['ribbon_slot'] == 'M_Emissive_Teal':
        glyph_img = C.rune_atlas_image(f'pack_glyphs_{variant}', seed=5, cell=64)
        ribbon_mat = C.slot_material('M_Emissive_Teal', image=glyph_img, use_vcol=False, emission=(0.2, 0.9, 0.85),
                                     emission_strength=2.0, extras={'intensity': 1.4, 'pulse': 0.2})
    else:
        ribbon_mat = C.slot_material('M_Cloth', color=(0.3, 0.13, 0.06), use_vcol=False)
    glow_mat = C.slot_material('M_Glow', color=v['glow'], use_vcol=False, extras={'intensity': 2.0})

    # body: back board + spine (cover-coloured leather; one M_Leather per asset -> UV into a dark corner of the cover art)
    back = C.box_bm(W, H, BACK_T, bevel=0.025)
    spine = C.box_bm(0.16, H + 0.04, BACK_T + PAGES_T + COVER_T + 0.02, bevel=0.05)
    C.transform_bm(spine, loc=(-W / 2 - 0.03, 0, -0.01))
    C.add_bm(back, spine)
    body = C.obj_from_bm('back', back, [leather_tex])
    # map the body onto the cover's plain border strip (texture u 0.02-0.06, v 0.1-0.9) so it reads as the same leather
    C.box_uv(body, 0.02)
    uv = body.data.uv_layers['UVMap']
    for d in uv.data:
        d.uv = (0.02 + (d.uv[0] % 0.04), 0.1 + (d.uv[1] % 0.8))
    pg = C.box_bm(W - 0.14, H - 0.12, PAGES_T, bevel=0.01)
    C.transform_bm(pg, loc=(0.04, 0, BACK_T))
    pages = C.obj_from_bm('pages', pg, [parchment])
    C.box_uv(pages, 0.25)
    C.paint_corners(pages, lambda co, n, pi: (0.72, 0.62, 0.48) if abs(n.z) < 0.5 else (1, 1, 1))

    tex_h = W / v['tex_aspect']
    cover, cover_l, cover_r, tear = cover_pieces(leather_tex, metal, tex_h)
    body = C.join([body, cover], 'back')

    rx, ry = v['seal_shape']
    sb = bmesh.new()
    if v['seal_tex']:
        bmesh.ops.create_cone(sb, cap_ends=True, cap_tris=False, segments=40, radius1=1.0, radius2=1.0, depth=1.0)
        for vert in sb.verts:
            vert.co = Vector((vert.co.x * rx + SEAL_C[0], vert.co.y * rx + SEAL_C[1], (vert.co.z + 0.5) * 0.012))
    else:
        bmesh.ops.create_cone(sb, cap_ends=True, cap_tris=False, segments=24, radius1=1.0, radius2=0.78, depth=1.0)
        for vert in sb.verts:
            vert.co = Vector((vert.co.x * rx, vert.co.y * ry, (vert.co.z + 0.5) * 0.07))
    seal = C.obj_from_bm('seal', sb, [seal_mat])
    if v['seal_tex']:
        C.planar_uv(seal, axis='Z', rect=(-W / 2, -tex_h / 2, W / 2, tex_h / 2))
    seal.data.transform(Matrix.Translation((0, 0, Z_COVER + COVER_T)))

    ribbons = []
    wid = 0.16 if variant == 'premium' else 0.2
    for i, (y, ang, length) in enumerate(RIBBONS):
        rb = bmesh.new()
        uvl = rb.loops.layers.uv.new('UVMap')
        seg = 10
        rows = []
        for k in range(seg + 1):
            t = k / seg
            lift = 0.012 + 0.025 * math.sin(t * math.pi)
            rows.append((rb.verts.new((t * length - length / 2, -wid / 2, lift)), rb.verts.new((t * length - length / 2, wid / 2, lift))))
        for k in range(seg):
            f = rb.faces.new([rows[k][0], rows[k + 1][0], rows[k + 1][1], rows[k][1]])
            u0, u1 = k / seg * 2, (k + 1) / seg * 2
            for loop, uvv in zip(f.loops, ((u0, 0), (u1, 0), (u1, 0.25), (u0, 0.25))):
                loop[uvl].uv = uvv
        o = C.obj_from_bm(f'ribbon{i}', rb, [ribbon_mat])
        o.data.transform(Matrix.Rotation(math.radians(ang), 4, 'Z'))
        o.data.transform(Matrix.Translation((0, y, Z_COVER + COVER_T)))
        ribbons.append(o)

    gb = C.box_bm(W - 0.3, H - 0.3, 0.03)
    C.transform_bm(gb, loc=(0.04, 0, Z_COVER - 0.03))
    glow = C.obj_from_bm('glow', gb, [glow_mat])

    # flaps tear off on the outer ends of the tear line
    set_pivot(cover_l, (-W / 2, tear[0][1], HINGE_Z))
    set_pivot(cover_r, (W / 2, tear[-1][1], HINGE_Z))
    set_pivot(seal, (SEAL_C[0], SEAL_C[1], Z_COVER + COVER_T))
    for o, (y, _ang, _len) in zip(ribbons, RIBBONS):
        set_pivot(o, (0, y, Z_COVER + COVER_T))

    for o in (body, pages, cover_l, cover_r, seal, glow, *ribbons):
        if o.data.color_attributes.get('Col') is not None:
            C.strip_extra_colors(o)
    asset = Asset(f'pack-{variant}', category='pack', node_prefix='pack')
    asset.add('back', body, outline=True)
    asset.add('pages', pages)
    asset.add('coverL', cover_l, keep_transform=True, outline=True)
    asset.add('coverR', cover_r, keep_transform=True, outline=True)
    asset.add('seal', seal, keep_transform=True)
    for i, o in enumerate(ribbons):
        asset.add(f'ribbon{i}', o, keep_transform=True)
    asset.add('glow', glow)
    asset.anchor('cardEmit', (0.04, 0, Z_COVER + 0.05))
    asset.anchor('seal', (0, 0, Z_COVER + COVER_T + 0.07))
    asset.anchor('hingeL', (-W / 2, tear[0][1], HINGE_Z))
    asset.anchor('hingeR', (W / 2, tear[-1][1], HINGE_Z))
    asset.anchor('fx', (0, 0, Z_COVER + COVER_T + 0.3))
    asset.export(ARGS, image_format='WEBP')


for name in ('premium', 'basic'):
    build(name)
