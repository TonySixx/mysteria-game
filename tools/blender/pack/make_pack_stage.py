"""Pack-opening stage (WP-ASSET-MENU-PACK) — reference: remake-design/references/C/pack-opening.png.

A circular rune platform of dark slate with gold inlay and a ring of gold runes, a rim of heavy
blocks with two crystal niches on the front, crystal-lit plinths on the deck and broken rock
islands drifting in the void around it. Static light (the warm burst of the revealed cards
above, the teal glow of the opened pack, violet void light) is baked into COLOR_0 like the menu
sanctum; the runtime draws it as painted (`M_Unlit`).

    npm run assets:build -- pack [--only make_pack_stage]
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/pack/make_pack_stage.py -- \\
        [--samples 64] [--no-bake] [--no-export] [--preview out.png] [--res 960] [--projection]

Output `pack-stage.glb` (node prefix `pack-stage`, runtime contract in
src/scene/backdrops/pack/packSpec.ts):

    pack-stage__static     everything that never moves (baked; M_Unlit + M_Gold)
    pack-stage__runes      gold rune glyphs of the deck (M_Emissive_Gold, glyph mask texture)
    pack-stage__inlay      glowing amber inlay lines of the deck rings (M_Emissive_Amber)
    pack-stage__crystals   teal crystals of the niches and plinths (M_Crystal_Teal)
    pack-stage__shards     small violet crystals on the floating rocks (M_Crystal_Violet)
    anchors: pack (rest pose of the tome: the anchor's rotation tilts the tome's cover (+Y in the
             game) 40° toward the camera), cardEmit, slot0..slot4 (reveal positions: 0 = centre /
             legendary, 1/2 = left/right, 3/4 = far left/right backs; rotation = yaw only, a card
             with the anchor's rotation faces the camera), backDrop (front-centre presentation point
             of a dropped card back), camera
"""
from __future__ import annotations

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'menu'))
from _lib import Asset, begin  # noqa: E402
import common as C  # noqa: E402


def _extra_args(p):
    p.add_argument('--samples', type=int, default=96)
    p.add_argument('--no-bake', dest='bake', action='store_false')
    p.add_argument('--no-export', dest='export', action='store_false')
    p.add_argument('--preview', default='')
    p.add_argument('--res', type=int, default=960)
    p.add_argument('--projection', action='store_true')


ARGS_NS = begin(__file__, extra=_extra_args)
ARGS = vars(ARGS_NS)

# Camera (mirrored in src/scene/backdrops/pack/packSpec.ts)
CAM_LOC = (0.0, -20.85, 2.66)
CAM_TARGET = (0.0, 0.0, 3.13)
CAM_VFOV = 28.0
CAM_SHIFT_Y = 0.05   # lens shift in frame heights (content moves down), as PACK_CAMERA.shift
ASSET = 'pack-stage'

SLATE = (0.17, 0.18, 0.31)
SLATE_DARK = (0.11, 0.11, 0.21)
SLATE_BAND = (0.14, 0.14, 0.27)
ROCK = (0.11, 0.09, 0.22)
HAZE = (0.20, 0.10, 0.45)

R = C.rng(4242)
STATIC, RUNES, INLAY, CRYSTALS, SHARDS = [], [], [], [], []

# reveal slots (Blender coords; rotation = yaw only: at 0 a card faces the camera in the game)
SLOTS = [
    ((0.0, 0.6, 6.15), (0, 0, 0)),
    ((-4.3, 0.4, 5.6), (0, 0, 9)),
    ((4.3, 0.4, 5.6), (0, 0, -9)),
    ((-7.9, 1.2, 4.8), (0, 0, 28)),
    ((7.9, 1.2, 4.8), (0, 0, -28)),
]
BACK_DROP = (0.0, -7.2, 3.9)   # presentation point of a dropped card back (front-centre)
PACK_POSE = ((0.0, -4.4, 1.25), (18, 0, 0))   # tome origin; the runtime scales the tome by PACK_SCALE
PACK_SCALE = 1.4
CARD_EMIT = (0.0, -3.9, 2.6)


def make_materials():
    stone_img = C.load_image(os.path.join(os.path.dirname(HERE), 'menu', 'textures', 'stone_detail.png'), 'stone_detail')  # shared with the sanctum
    glyph_img = C.rune_atlas_image('stage_glyphs', seed=23)
    return {
        'stone': C.slot_material('M_Unlit', image=stone_img),
        'gold': C.slot_material('M_Gold', color=(0.86, 0.42, 0.07), extras={'shine': 0.7}),
        'rune': C.slot_material('M_Emissive_Gold', image=glyph_img, alpha_image=True, use_vcol=False,
                                emission=(1.0, 0.7, 0.25), emission_strength=4.0, extras={'intensity': 1.6, 'pulse': 0.25}),
        'crystal': C.slot_material('M_Crystal_Teal', use_vcol=False, color=(0.2, 0.9, 0.85),
                                   emission=(0.2, 0.95, 0.9), emission_strength=12.0, extras={'intensity': 1.5}),
        'inlay': C.slot_material('M_Emissive_Amber', use_vcol=False, color=(1.0, 0.62, 0.2),
                                 emission=(1.0, 0.62, 0.2), emission_strength=4.0, extras={'intensity': 1.4}),
        'shard': C.slot_material('M_Crystal_Violet', use_vcol=False, color=(0.6, 0.3, 1.0),
                                 emission=(0.6, 0.3, 1.0), emission_strength=4.0, extras={'intensity': 1.2}),
    }


def tint(obj, base, var=0.06, seed=0):
    r = C.rng(seed)
    per = {}

    def fn(co, n, pi):
        if pi not in per:
            per[pi] = 1 + r.uniform(-var, var)
        k = per[pi] * (1.06 if n.z > 0.7 else 1.0)
        return (base[0] * k, base[1] * k, base[2] * k)
    C.paint_corners(obj, fn)


def add_static(obj, base, var=0.06, subdiv=0.9, uv=0.35):
    if subdiv:
        C.subdivide_obj(obj, subdiv)
    if not obj.data.uv_layers:
        C.box_uv(obj, uv, offset_seed=len(STATIC))
    tint(obj, base, var, seed=len(STATIC) * 5 + 3)
    STATIC.append(obj)
    return obj


def ring_of_slabs(name, r0, r1, z0, z1, n, mat, base, gap=0.03, phase=0.0, bevel=0.03, var=0.07):
    for i in range(n):
        a0 = phase + math.tau * i / n + gap / max(r1, 0.5)
        a1 = phase + math.tau * (i + 1) / n - gap / max(r1, 0.5)
        bm = C.annular_sector_bm(r0, r1, a0, a1, z0, z1 + R.uniform(-0.015, 0.015), seg=max(2, int((a1 - a0) * r1 / 0.5)), bevel=bevel)
        add_static(C.obj_from_bm(f'{name}_{i}', bm, [mat]), base, var=var)


def glyph_ring(name, radius, z, count, size, mat, phase=0.0):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    for i in range(count):
        a = phase + math.tau * i / count
        c, s = math.cos(a), math.sin(a)
        t, o = Vector((-s, c, 0)), Vector((c, s, 0))
        p = Vector((c * radius, s * radius, z))
        h = size / 2
        f = bm.faces.new([bm.verts.new(q) for q in (p - t * h - o * h, p + t * h - o * h, p + t * h + o * h, p - t * h + o * h)])
        cell = R.randrange(16)
        cu, cv = cell % 4, cell // 4
        for loop, uv in zip(f.loops, ((cu / 4, 1 - (cv + 1) / 4), ((cu + 1) / 4, 1 - (cv + 1) / 4), ((cu + 1) / 4, 1 - cv / 4), (cu / 4, 1 - cv / 4))):
            loop[uvl].uv = uv
    RUNES.append(C.obj_from_bm(name, bm, [mat]))


def gold_ring(name, r0, r1, z, m):
    add_static(C.obj_from_bm(name, C.ring_band_bm(r0, r1, z - 0.02, z + 0.025, seg=128), [m['gold']]), (1, 1, 1), 0, subdiv=0)


def inlay_ring(name, r0, r1, z, m, seg=128):
    """Thin glowing amber line in the deck (flat annulus just above the stone)."""
    bm = bmesh.new()
    prev = None
    first = None
    for k in range(seg):
        a = math.tau * k / seg
        c, s = math.cos(a), math.sin(a)
        pair = (bm.verts.new((r0 * c, r0 * s, z)), bm.verts.new((r1 * c, r1 * s, z)))
        if prev:
            bm.faces.new((prev[0], prev[1], pair[1], pair[0]))
        else:
            first = pair
        prev = pair
    bm.faces.new((prev[0], prev[1], first[1], first[0]))
    INLAY.append(C.obj_from_bm(name, bm, [m['inlay']]))


def crystal(name, loc, height, radius, mat, target, rot=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=6, radius1=radius, radius2=0.0, depth=height * 0.62)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, height * 0.31))
    low = bmesh.new()
    bmesh.ops.create_cone(low, cap_ends=False, segments=6, radius1=0.0, radius2=radius, depth=height * 0.38)
    bmesh.ops.translate(low, verts=low.verts, vec=(0, 0, -height * 0.19))
    C.add_bm(bm, low)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    C.transform_bm(bm, loc=loc, rot=(0, 0, rot))
    target.append(C.obj_from_bm(name, bm, [mat]))


def build_deck(m):
    stone = m['stone']
    disk = C.disk_bm(1.6, 0.0, rings=3, seg=32)
    add_static(C.obj_from_bm('deck_core', disk, [stone]), SLATE)
    ring_of_slabs('deck_r1', 1.62, 3.18, -0.3, 0.0, 10, stone, SLATE_DARK, phase=0.2)
    ring_of_slabs('deck_r2', 3.24, 4.4, -0.3, 0.0, 14, stone, SLATE, phase=0.05)
    ring_of_slabs('deck_band', 4.46, 5.86, -0.3, -0.01, 18, stone, SLATE_BAND, phase=0.12, bevel=0.02)
    ring_of_slabs('deck_r3', 5.92, 6.5, -0.3, 0.0, 22, stone, SLATE_DARK, phase=0.0)
    for r0, r1 in ((1.55, 1.66), (3.16, 3.26), (4.38, 4.48), (5.84, 5.94)):
        gold_ring(f'gold_{r0}', r0, r1, 0.0, m)
    for r0, r1 in ((1.57, 1.64), (3.175, 3.245), (4.395, 4.465), (5.855, 5.925)):
        inlay_ring(f'inlay_{r0}', r0, r1, 0.028, m)
    for i in range(12):
        a = math.tau * i / 12 + 0.26
        bm = C.box_bm(1.38, 0.07, 0.04, bevel=0.01)
        C.transform_bm(bm, loc=(math.cos(a) * 5.16, math.sin(a) * 5.16, -0.015), rot=(0, 0, a))
        add_static(C.obj_from_bm(f'spoke_{i}', bm, [m['gold']]), (1, 1, 1), 0, subdiv=0)
    glyph_ring('runes_outer', 5.16, 0.035, 20, 0.78, m['rune'], phase=0.13)
    glyph_ring('runes_inner', 2.4, 0.035, 12, 0.62, m['rune'], phase=0.0)
    glyph_ring('runes_mid', 3.82, 0.035, 16, 0.55, m['rune'], phase=0.2)
    # rim wall: heavy blocks around the edge, a raised lip on top
    n = 26
    for i in range(n):
        a0 = math.tau * i / n + 0.012
        a1 = math.tau * (i + 1) / n - 0.012
        bm = C.annular_sector_bm(6.5, 7.35, a0, a1, -2.2, 0.32 + R.uniform(-0.05, 0.05), seg=3, bevel=0.05)
        add_static(C.obj_from_bm(f'rim_{i}', bm, [stone]), SLATE, var=0.09)
        if i % 3 == 0:
            cap = C.annular_sector_bm(6.48, 7.38, a0 + 0.06, a0 + 0.13, 0.28, 0.4, seg=1, bevel=0.015)
            add_static(C.obj_from_bm(f'rimcap_{i}', cap, [m['gold']]), (1, 1, 1), 0, subdiv=0)
    skirt = C.annular_sector_bm(4.8, 6.6, 0, math.tau, -3.4, -2.2, seg=48, bevel=0.0, bottom=True)
    add_static(C.obj_from_bm('skirt', skirt, [stone]), SLATE_DARK, subdiv=0)


def niche(m, name, angle):
    """Tall block on the rim with a gold-framed teal crystal facing outward."""
    c, s = math.cos(angle), math.sin(angle)
    loc = (c * 7.35, s * 7.35, -2.0)
    rot = angle + math.pi / 2
    bm = C.box_bm(1.5, 0.9, 2.9, bevel=0.07)
    C.transform_bm(bm, loc=loc, rot=(0, 0, rot))
    add_static(C.obj_from_bm(name, bm, [m['stone']]), SLATE_DARK, var=0.05)
    cap = C.box_bm(1.7, 1.05, 0.22, bevel=0.04)
    C.transform_bm(cap, loc=(loc[0], loc[1], 0.9), rot=(0, 0, rot))
    add_static(C.obj_from_bm(name + '_cap', cap, [m['stone']]), SLATE, var=0.04)
    out = Vector((c, s, 0))
    centre = Vector(loc) + out * 0.47 + Vector((0, 0, 1.45))
    frame = bmesh.new()
    for dz, w, h in ((0.95, 0.9, 0.08), (-0.95, 0.9, 0.08)):
        b = C.box_bm(w, 0.08, h, bevel=0.02)
        C.transform_bm(b, loc=(0, 0, dz))
        C.add_bm(frame, b)
    for dx in (-0.45, 0.45):
        b = C.box_bm(0.08, 0.08, 1.98, bevel=0.02)
        C.transform_bm(b, loc=(dx, 0, -0.99))
        C.add_bm(frame, b)
    C.transform_bm(frame, loc=centre, rot=(0, 0, rot))
    add_static(C.obj_from_bm(name + '_frame', frame, [m['gold']]), (1, 1, 1), 0, subdiv=0)
    gem = bmesh.new()
    bmesh.ops.create_icosphere(gem, subdivisions=1, radius=1.0)
    for v in gem.verts:
        v.co = Vector((v.co.x * 0.3, v.co.y * 0.12, v.co.z * 0.7))
    C.transform_bm(gem, loc=centre + out * 0.04, rot=(0, 0, rot))
    CRYSTALS.append(C.obj_from_bm(name + '_gem', gem, [m['crystal']]))


def build_props(m):
    stone = m['stone']
    # left plinth with a crystal
    for i, (w, h, z) in enumerate(((1.0, 0.5, 0.0), (0.72, 0.4, 0.5), (0.86, 0.12, 0.9))):
        bm = C.box_bm(w, w, h, bevel=0.05, jitter=0.02, r=R)
        C.transform_bm(bm, loc=(-6.0, -0.4, z), rot=(0, 0, 0.2))
        add_static(C.obj_from_bm(f'plinthL_{i}', bm, [stone if i < 2 else m['gold']]), SLATE if i < 2 else (1, 1, 1), subdiv=0.6 if i < 2 else 0)
    crystal('plinthL_crystal', (-6.0, -0.4, 1.36), 0.9, 0.26, m['crystal'], CRYSTALS, rot=0.3)
    # right broken pillar
    for i in range(3):
        bm = C.box_bm(0.9 - i * 0.02, 0.9 - i * 0.02, 0.55, bevel=0.05, jitter=0.03, r=R)
        C.transform_bm(bm, loc=(5.7, 1.9, i * 0.55), rot=(0, 0, 0.15 + R.uniform(-0.05, 0.05)))
        add_static(C.obj_from_bm(f'pillarR_{i}', bm, [stone]), SLATE, subdiv=0.6)
    band = C.box_bm(0.97, 0.97, 0.09, bevel=0.02)
    C.transform_bm(band, loc=(5.7, 1.9, 1.06), rot=(0, 0, 0.15))
    add_static(C.obj_from_bm('pillarR_band', band, [m['gold']]), (1, 1, 1), 0, subdiv=0)
    top = C.box_bm(0.95, 0.95, 0.3, bevel=0.06, jitter=0.12, r=R)
    C.transform_bm(top, loc=(5.7, 1.9, 1.78), rot=(0.12, -0.1, 0.3))
    add_static(C.obj_from_bm('pillarR_top', top, [stone]), SLATE, subdiv=0.6)
    # small crystal plinth right-front and rubble
    bm = C.box_bm(0.55, 0.55, 0.45, bevel=0.04)
    C.transform_bm(bm, loc=(4.5, 0.3, 0), rot=(0, 0, 0.4))
    add_static(C.obj_from_bm('plinthR', bm, [stone]), SLATE, subdiv=0)
    crystal('plinthR_crystal', (4.5, 0.3, 0.75), 0.6, 0.16, m['crystal'], CRYSTALS, rot=0.1)
    for i in range(10):
        a = R.uniform(0, math.tau)
        rr = R.uniform(6.0, 6.4)
        bm = C.box_bm(*(R.uniform(0.2, 0.45) for _ in range(3)), bevel=0.03, jitter=0.05, r=R)
        C.transform_bm(bm, loc=(math.cos(a) * rr, math.sin(a) * rr, 0), rot=(0, 0, R.uniform(0, 3)))
        add_static(C.obj_from_bm(f'rubble_{i}', bm, [stone]), SLATE_DARK, subdiv=0)
    niche(m, 'nicheL', math.radians(226))
    niche(m, 'nicheR', math.radians(314))


ROCKS = [((-11.0, 3.0, -1.2), 1.7), ((-15.5, 9.5, 0.4), 1.4), ((-9.5, 14.0, 2.6), 0.9), ((11.0, 3.0, -1.4), 1.8),
         ((15.5, 10.0, 0.2), 1.5), ((10.0, 14.5, 3.0), 0.9), ((-17.5, 0.5, -3.0), 2.2), ((18.0, 2.5, -2.8), 2.0),
         ((-7.0, 22.0, 4.5), 1.1), ((6.5, 24.0, 5.8), 1.2), ((-20.0, 14.0, 6.5), 1.0), ((21.0, 15.0, 7.0), 1.1)]


def build_rocks(m):
    for i, (loc, rad) in enumerate(ROCKS):
        r = C.rng(100 + i)
        bm = C.rock_bm(r, rad, squash=(1.25, 1.0, 0.9), subdiv=2, noise=0.18)
        for v in bm.verts:  # flat top, pointed underside (floating island)
            if v.co.z > rad * 0.25:
                v.co.z = rad * 0.25 + (v.co.z - rad * 0.25) * 0.15
            else:
                v.co.z *= 1.6
        C.transform_bm(bm, loc=loc, rot=(0, 0, r.uniform(0, 3)))
        add_static(C.obj_from_bm(f'rock_{i}', bm, [m['stone']]), ROCK, var=0.1, subdiv=0)
        if i % 2 == 0:
            for k in range(3):
                crystal(f'rock_{i}_shard{k}', (loc[0] + r.uniform(-0.5, 0.5) * rad, loc[1] + r.uniform(-0.4, 0.4) * rad, loc[2] + rad * 0.25),
                        r.uniform(0.5, 1.0) * rad * 0.6, 0.12 * rad, m['shard'], SHARDS, rot=r.uniform(0, 3))


def make_camera():
    cam_data = bpy.data.cameras.new('cam')
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.angle_y = math.radians(CAM_VFOV)
    cam_data.shift_y = CAM_SHIFT_Y   # sensor_fit VERTICAL: shift in frame heights
    cam_data.clip_start, cam_data.clip_end = 0.5, 400
    cam = bpy.data.objects.new('camera', cam_data)
    C.link(cam)
    cam.location = CAM_LOC
    cam.rotation_euler = (Vector(CAM_TARGET) - Vector(CAM_LOC)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = cam


def make_bake_lights():
    scene = bpy.context.scene
    world = bpy.data.worlds.new('bakeWorld')
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.16, 0.09, 0.36, 1)
    bg.inputs['Strength'].default_value = 0.55

    def light(name, kind, loc, rot, color, energy, size=1.0):
        ld = bpy.data.lights.new(name, kind)
        ld.color, ld.energy = color, energy
        if kind == 'AREA':
            ld.size = size
        elif kind == 'SUN':
            ld.angle = math.radians(size)
        else:
            ld.shadow_soft_size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location, lo.rotation_euler = loc, rot
        C.link(lo)
    # the golden burst of the revealed cards above the deck
    light('burst', 'AREA', (0, 0.5, 9.0), (0, 0, 0), (1.0, 0.72, 0.35), 3800, 7)
    light('packGlow', 'POINT', PACK_POSE[0], (0, 0, 0), (0.3, 0.85, 1.0), 900, 0.8)
    light('moon', 'SUN', (0, 0, 30), (math.radians(40), 0, math.radians(-20)), (0.75, 0.72, 1.0), 0.6, 10)
    light('rimL', 'AREA', (-20, 2, 4), (math.radians(90), 0, math.radians(-90)), (0.7, 0.3, 1.0), 4000, 14)
    light('rimR', 'AREA', (20, 2, 4), (math.radians(90), 0, math.radians(90)), (0.4, 0.4, 1.0), 4000, 14)


def build():
    m = make_materials()
    build_deck(m)
    build_props(m)
    build_rocks(m)
    make_camera()
    return m


def report_projection():
    from bpy_extras.object_utils import world_to_camera_view
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = 1672, 941
    bpy.context.view_layer.update()
    pts = {'deck_front': (0, -6.5, 0), 'deck_back': (0, 6.5, 0), 'deck_left': (-6.5, 0, 0), 'centre': (0, 0, 0),
           'nicheL': (math.cos(math.radians(222)) * 7.8, math.sin(math.radians(222)) * 7.8, -0.5),
           'pack': PACK_POSE[0], 'slot0': SLOTS[0][0], 'slot1': SLOTS[1][0], 'slot3': SLOTS[3][0], 'backDrop': BACK_DROP, 'plinthL': (-6.0, -0.4, 1.75)}
    for name, p in pts.items():
        v = world_to_camera_view(scene, scene.camera, Vector(p))
        print(f'[proj] {name:12s} x={v.x:6.3f} y={1 - v.y:6.3f} d={v.z:6.1f}')


def main():
    build_ = build()
    if ARGS['projection']:
        report_projection()
        return
    C.tag_islands(STATIC)
    static = C.join(STATIC, f'{ASSET}__static')
    if ARGS['bake']:
        make_bake_lights()
        C.set_bake_emission(bpy.data.materials, True)
        C.bake_vertex_light([static], samples=ARGS['samples'])
        C.fill_occluded_islands(static)
        C.combine_light(static, exposure=1.0, gamma=1.15, floor=(0.04, 0.03, 0.1), sat=0.75)
        C.apply_haze(static, CAM_LOC, HAZE, start=22, span=20, max_amount=0.6)
        C.set_bake_emission(bpy.data.materials, False)
    runes = C.join(RUNES, f'{ASSET}__runes')
    inlay = C.join(INLAY, f'{ASSET}__inlay')
    crystals = C.join(CRYSTALS, f'{ASSET}__crystals')
    shards = C.join(SHARDS, f'{ASSET}__shards')
    parts = [('static', static), ('runes', runes), ('inlay', inlay), ('crystals', crystals), ('shards', shards)]
    for _, o in parts:
        C.strip_extra_colors(o)
        C.remove_unused_uvs(o)
    print(f'[stage] triangles: {C.tri_count([o for _, o in parts])}')
    if ARGS['export']:
        asset = Asset(ASSET, category='env-piece')
        for part, o in parts:
            asset.add(part, o)
        asset.anchor('pack', PACK_POSE[0], PACK_POSE[1])
        asset.anchor('cardEmit', CARD_EMIT)
        asset.anchor('backDrop', BACK_DROP)
        for i, (loc, rot) in enumerate(SLOTS):
            asset.anchor(f'slot{i}', loc, rot)
        asset.anchor('camera', CAM_LOC)
        asset.export(ARGS_NS, image_format='WEBP')
    if ARGS['preview']:
        scene = bpy.context.scene
        for lo in [o for o in scene.objects if o.type == 'LIGHT']:
            bpy.data.objects.remove(lo)
        for mat in bpy.data.materials:
            nodes, links = mat.node_tree.nodes, mat.node_tree.links
            bsdf = next((n for n in nodes if n.type == 'BSDF_PRINCIPLED'), None)
            out = next((n for n in nodes if n.type == 'OUTPUT_MATERIAL'), None)
            if bsdf is None or out is None:
                continue
            em = nodes.new('ShaderNodeEmission')
            if bsdf.inputs['Base Color'].is_linked and not mat.name.startswith(('M_Crystal', 'M_Emissive')):
                links.new(bsdf.inputs['Base Color'].links[0].from_socket, em.inputs['Color'])
            else:
                em.inputs['Color'].default_value = bsdf.inputs['Emission Color'].default_value
            links.new(em.outputs[0], out.inputs['Surface'])
        for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
            try:
                scene.render.engine = eng
                break
            except TypeError:
                continue
        scene.render.resolution_x = ARGS['res']
        scene.render.resolution_y = int(ARGS['res'] * 941 / 1672)
        scene.render.film_transparent = True
        scene.view_settings.view_transform = 'Standard'
        scene.render.filepath = ARGS['preview']
        bpy.ops.render.render(write_still=True)
        print(f"[preview] {ARGS['preview']}")


main()
