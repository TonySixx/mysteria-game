"""Card pack tomes (WP-ASSET-MENU-PACK) — reference: remake-design/references/C/pack-opening.png.

A heavy rune-sealed tome built from separate parts so the store can shake it, crack the seal,
tear the cover open along a jagged seam and let the cards out. Two variants with the same node
names (node prefix `pack`), keeping the legacy pack images recognisable:

    pack-premium.glb   dark-blue leather, iron corners, glowing blue rune seal, teal rune ribbons
    pack-basic.glb     orange wood-grain cover, oval amber rune seal, leather straps

Coordinates (Blender, Z-up): the tome lies on its back, cover up (+Z), top edge toward +Y,
spine on the left (-X). Origin = centre of the back board's underside. In the game (Y-up) the
cover faces +Y and the top edge -Z; the pack stage's `anchor__pack` stands it up facing the camera.

Parts (`pack__<part>`; pivots for the store choreography, WP-STORE; see
src/scene/backdrops/pack/packSpec.ts):

    back        back board + spine (static body)                                   M_Leather
    pages       page block (where the cards come out)                              M_Parchment
    coverL      left cover half; pivot = spine hinge (x -1.1, z 0.24); tears open on its bottom-outer corner (packRuntime posePack)
    coverR      right cover half; pivot = right edge (x +1.1, z 0.24); mirrored
    seal        rune seal; pivot = its centre on the seam                          M_Crystal_Blue / M_Emissive_Amber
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

W, H = 2.2, 2.1             # cover size (x, y): flatter and wider than a real tome (pack-opening.png)
TEX_ASPECT = 1.9 / 2.6      # the painted covers were authored for 1.9 x 2.6: keep their aspect (centre crop)
BACK_T = 0.08               # board thickness
PAGES_T = 0.12               # page block (thin: the tome reads flat and wide like pack-opening.png)
Z_COVER = BACK_T + PAGES_T  # cover underside
COVER_T = 0.08
HINGE_Z = Z_COVER + COVER_T / 2

VARIANTS = {
    'premium': {
        'cover_tex': 'cover_premium.png', 'leather': (0.06, 0.08, 0.2),
        'seal_slot': 'M_Crystal_Blue', 'seal_shape': (0.36, 0.36), 'seal_color': (0.3, 0.7, 1.0),
        'ribbon_slot': 'M_Emissive_Teal', 'metal': (0.36, 0.38, 0.46), 'glow': (0.55, 0.85, 1.0),
    },
    'basic': {
        'cover_tex': 'cover_basic.png', 'leather': (0.42, 0.16, 0.06),
        'seal_slot': 'M_Emissive_Amber', 'seal_shape': (0.3, 0.4), 'seal_color': (1.0, 0.55, 0.15),
        'ribbon_slot': 'M_Cloth', 'metal': (0.42, 0.36, 0.32), 'glow': (1.0, 0.8, 0.45),
    },
}

RIBBONS = ((0.72, 8, 1.25), (-0.78, -6, 1.3), (0.28, -14, 1.0), (-0.34, 12, 0.95))  # (y, angle°, length)


def seam_x(y: float) -> float:
    """Jagged tear line down the middle of the cover (deterministic zig-zag)."""
    k = (y + H / 2) / H * 9
    i = int(k)
    zig = 0.09 if i % 2 == 0 else -0.07
    return zig * (1 - abs((k - i) - 0.5) * 2) * 0.9 + 0.02 * math.sin(y * 7.0)


def cover_half(name: str, side: int, leather, metal):
    """Cover half: extruded outline (outer edge straight, inner edge = seam) + iron corners."""
    n = 22
    seam = [(seam_x(-H / 2 + H * i / n), -H / 2 + H * i / n) for i in range(n + 1)]
    edge = side * W / 2
    outline = [(edge, -H / 2)] + seam + [(edge, H / 2)] if side < 0 else [(edge, H / 2)] + seam[::-1] + [(edge, -H / 2)]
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
    board = C.obj_from_bm(name, bm, [leather])
    # planar UV over the whole cover: each half shows its part of the painted cover
    tex_h = W / TEX_ASPECT
    C.planar_uv(board, axis='Z', rect=(-W / 2, -tex_h / 2, W / 2, tex_h / 2))
    iron = bmesh.new()
    cx = side * (W / 2 - 0.16)
    for cy in (-1, 1):
        for sx, sy, ox, oy in ((0.36, 0.1, 0.0, cy * 0.13), (0.1, 0.36, side * 0.13, 0.0)):
            b = C.box_bm(sx, sy, 0.05, bevel=0.015)
            C.transform_bm(b, loc=(cx + ox, cy * (H / 2 - 0.16) + oy, Z_COVER + COVER_T - 0.005))
            C.add_bm(iron, b)
        stud = C.box_bm(0.1, 0.1, 0.07, bevel=0.03)
        C.transform_bm(stud, loc=(cx, cy * (H / 2 - 0.16), Z_COVER + COVER_T))
        C.add_bm(iron, stud)
    iron_obj = C.obj_from_bm(name + '_iron', iron, [metal])
    C.box_uv(iron_obj, 0.5)
    return C.join([board, iron_obj], name)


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

    cover_l = cover_half('coverL', -1, leather_tex, metal)
    cover_r = cover_half('coverR', 1, leather_tex, metal)

    rx, ry = v['seal_shape']
    sb = bmesh.new()
    bmesh.ops.create_cone(sb, cap_ends=True, cap_tris=False, segments=24, radius1=1.0, radius2=0.78, depth=1.0)
    for vert in sb.verts:
        vert.co = Vector((vert.co.x * rx, vert.co.y * ry, (vert.co.z + 0.5) * 0.07))
    seal = C.obj_from_bm('seal', sb, [seal_mat])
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

    set_pivot(cover_l, (-W / 2, 0, HINGE_Z))
    set_pivot(cover_r, (W / 2, 0, HINGE_Z))
    set_pivot(seal, (0, 0, Z_COVER + COVER_T))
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
    asset.anchor('hingeL', (-W / 2, 0, HINGE_Z))
    asset.anchor('hingeR', (W / 2, 0, HINGE_Z))
    asset.anchor('fx', (0, 0, Z_COVER + COVER_T + 0.3))
    asset.export(ARGS, image_format='WEBP')


for name in ('premium', 'basic'):
    build(name)
