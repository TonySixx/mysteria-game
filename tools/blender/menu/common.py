"""Shared helpers for the WP-ASSET-MENU-PACK Blender scripts (menu sanctum, pack stage, card pack).

Headless and deterministic: every random choice goes through `rng(seed)`. Geometry is built with
bmesh, materials are named after the runtime slots (`src/scene/materials/slots.ts`), baked light is
stored in the COLOR_0 vertex colour (the slot contract multiplies it into every material), and the
result is exported as a self-contained GLB (+Y up, transforms applied, textures embedded as WebP).

Conventions (ARCHITECTURE §9): 1 Blender metre = 1 world unit; objects `<asset>__<part>`; anchors
are empties `anchor__<name>`.
"""
from __future__ import annotations

import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.dont_write_bytecode = True
if os.path.dirname(HERE) not in sys.path:
    sys.path.insert(0, os.path.dirname(HERE))  # tools/blender -> shared pipeline library `_lib`
from _lib import materials as lib_materials  # noqa: E402
from _lib import scene as lib_scene  # noqa: E402


# --------------------------------------------------------------------------------------------
# CLI and scene
# --------------------------------------------------------------------------------------------

def parse_args(defaults: dict) -> dict:
    """`blender -b -P script.py -- --out DIR --preview PNG --samples 64 --no-bake`."""
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = dict(defaults)
    i = 0
    while i < len(argv):
        key = argv[i].lstrip('-').replace('-', '_')
        if i + 1 < len(argv) and not argv[i + 1].startswith('--'):
            val = argv[i + 1]
            i += 2
        else:
            val = True
            i += 1
        if key.startswith('no_'):
            out[key[3:]] = False
            continue
        if key in out and isinstance(out[key], bool) and isinstance(val, str):
            val = val.lower() in ('1', 'true', 'yes')
        elif key in out and isinstance(out[key], int) and not isinstance(out[key], bool):
            val = int(val)
        elif key in out and isinstance(out[key], float):
            val = float(val)
        out[key] = val
    return out


def reset_scene():
    """Empty factory scene, metric units (the shared pipeline's reset)."""
    lib_scene.reset()
    return bpy.context.scene


def rng(seed: int) -> random.Random:
    return random.Random(seed)


def link(obj, collection=None):
    (collection or bpy.context.scene.collection).objects.link(obj)
    return obj


def obj_from_bm(name: str, bm: bmesh.types.BMesh, mats=(), smooth=False):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = smooth
    obj = bpy.data.objects.new(name, me)
    link(obj)
    return obj


def empty(name: str, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, size=0.25):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = size
    e.location = loc
    e.rotation_euler = rot
    link(e)
    if parent is not None:
        e.parent = parent
    return e


def join(objs, name):
    """Joins meshes into the first one (materials merged) and renames it."""
    objs = [o for o in objs if o is not None and o.type == 'MESH']
    if not objs:
        return None
    if len(objs) == 1:
        objs[0].name = name
        objs[0].data.name = name
        return objs[0]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o


def apply_transforms(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def tri_count(objs=None) -> int:
    total = 0
    deps = bpy.context.evaluated_depsgraph_get()
    for o in objs or bpy.context.scene.objects:
        if o.type != 'MESH':
            continue
        me = o.evaluated_get(deps).to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        o.evaluated_get(deps).to_mesh_clear()
    return total


# --------------------------------------------------------------------------------------------
# Geometry builders (all return bmesh-built objects with flat shading)
# --------------------------------------------------------------------------------------------

def _bevel(bm, offset, segments=1, edges=None):
    if offset <= 0:
        return
    edges = edges if edges is not None else list(bm.edges)
    bmesh.ops.bevel(bm, geom=edges, offset=offset, offset_type='OFFSET', segments=segments,
                    profile=0.5, affect='EDGES', clamp_overlap=True)


def box_bm(sx, sy, sz, bevel=0.0, jitter=0.0, r=None, bottom=True):
    """Box centred on x/y with its base at z=0."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z = (v.co.z + 0.5) * sz
    if jitter and r is not None:
        for v in bm.verts:
            v.co += Vector((r.uniform(-1, 1) * jitter, r.uniform(-1, 1) * jitter, r.uniform(-0.6, 0.6) * jitter))
    if not bottom:
        bottom_faces = [f for f in bm.faces if f.normal.z < -0.9]
        bmesh.ops.delete(bm, geom=bottom_faces, context='FACES_ONLY')
    _bevel(bm, bevel)
    return bm


def transform_bm(bm, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    from mathutils import Euler
    m = Matrix.Translation(Vector(loc)) @ Euler(rot, 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return bm


def add_bm(dst, src):
    """Appends src geometry into dst (keeps material indices)."""
    me = bpy.data.meshes.new('_tmp')
    src.to_mesh(me)
    src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)


def box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, bevel=0.0, jitter=0.0, r=None, bottom=True):
    bm = box_bm(*size, bevel=bevel, jitter=jitter, r=r, bottom=bottom)
    transform_bm(bm, loc, rot)
    return obj_from_bm(name, bm, [mat] if mat else [])


def annular_sector_bm(r0, r1, a0, a1, z0, z1, seg=4, bevel=0.0, bottom=False):
    """Prism over an annular sector (angles in radians, z0 bottom, z1 top)."""
    bm = bmesh.new()
    rings = []
    for k in range(seg + 1):
        a = a0 + (a1 - a0) * k / seg
        c, s = math.cos(a), math.sin(a)
        rings.append((
            bm.verts.new((r0 * c, r0 * s, z0)), bm.verts.new((r1 * c, r1 * s, z0)),
            bm.verts.new((r1 * c, r1 * s, z1)), bm.verts.new((r0 * c, r0 * s, z1)),
        ))
    for k in range(seg):
        a, b = rings[k], rings[k + 1]
        bm.faces.new((a[3], a[2], b[2], b[3]))  # top
        bm.faces.new((a[1], b[1], b[2], a[2]))  # outer
        bm.faces.new((a[0], a[3], b[3], b[0]))  # inner
        if bottom:
            bm.faces.new((a[0], b[0], b[1], a[1]))
    bm.faces.new((rings[0][0], rings[0][1], rings[0][2], rings[0][3]))
    bm.faces.new((rings[-1][3], rings[-1][2], rings[-1][1], rings[-1][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        top_edges = [e for e in bm.edges if all(abs(v.co.z - z1) < 1e-5 for v in e.verts)]
        side_edges = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-5
                      and (_on_end(e, a0) or _on_end(e, a1))]
        _bevel(bm, bevel, edges=top_edges + side_edges)
    return bm


def _on_end(edge, angle):
    for v in edge.verts:
        a = math.atan2(v.co.y, v.co.x)
        if abs(math.remainder(a - angle, math.tau)) > 1e-4:
            return False
    return True


def disk_bm(radius, z, rings=8, seg=48, r_inner=0.0):
    """Flat subdivided disk/annulus (dense enough for baked vertex light)."""
    bm = bmesh.new()
    grid = []
    for i in range(rings + 1):
        rr = r_inner + (radius - r_inner) * i / rings
        row = []
        for k in range(seg):
            a = math.tau * k / seg
            if rr == 0 and k > 0:
                row.append(row[0])
                continue
            row.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)))
        grid.append(row)
    for i in range(rings):
        for k in range(seg):
            a, b = grid[i][k], grid[i][(k + 1) % seg]
            c, d = grid[i + 1][(k + 1) % seg], grid[i + 1][k]
            vs = [d, c, b, a] if a is not b else [d, c, a]
            vs = list(dict.fromkeys(vs))
            if len(vs) >= 3:
                bm.faces.new(vs)
    return bm


def ring_band_bm(r0, r1, z0, z1, seg=96):
    """Thin raised band (e.g. a gold inlay ring): top + both side walls."""
    return annular_sector_bm(r0, r1, 0, math.tau * (seg - 1) / seg + math.tau / seg - 1e-6, z0, z1, seg=seg)


def rock_bm(r, radius, squash=(1, 1, 0.7), subdiv=1, noise=0.25):
    """Faceted low-poly rock (icosphere with deterministic displacement)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    for v in bm.verts:
        n = v.co.normalized()
        d = 1 + r.uniform(-noise, noise)
        v.co = Vector((n.x * radius * d * squash[0], n.y * radius * d * squash[1], n.z * radius * d * squash[2]))
    return bm


def subdivide_obj(obj, max_len):
    """Splits long edges of a mesh object (more vertices = finer baked vertex light)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    subdivide_long_edges(bm, max_len)
    bm.to_mesh(obj.data)
    bm.free()


def subdivide_long_edges(bm, max_len):
    """Splits faces until no edge is longer than max_len (vertex-light resolution)."""
    for _ in range(6):
        long = [e for e in bm.edges if e.calc_length() > max_len]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])


# --------------------------------------------------------------------------------------------
# UVs and vertex colours
# --------------------------------------------------------------------------------------------

def box_uv(obj, scale=0.4, layer='UVMap', offset_seed=0):
    """World-space tri-planar UV (projects each face on its dominant axis)."""
    me = obj.data
    uv = me.uv_layers.get(layer) or me.uv_layers.new(name=layer)
    mw = obj.matrix_world
    r = rng(offset_seed)
    ox, oy = r.random(), r.random()
    for poly in me.polygons:
        n = (mw.to_3x3() @ poly.normal)
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            if ax == 2:
                u, v = co.x, co.y
            elif ax == 0:
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            uv.data[li].uv = (u * scale + ox, v * scale + oy)


def planar_uv(obj, axis='Y', rect=(0, 0, 1, 1), layer='UVMap'):
    """Front projection (x/z for axis Y) mapped so rect (x0, z0, x1, z1) → 0..1."""
    me = obj.data
    uv = me.uv_layers.get(layer) or me.uv_layers.new(name=layer)
    x0, z0, x1, z1 = rect
    for li, loop in enumerate(me.loops):
        co = me.vertices[loop.vertex_index].co
        a, b = (co.x, co.z) if axis == 'Y' else (co.x, co.y)
        uv.data[li].uv = ((a - x0) / (x1 - x0), (b - z0) / (z1 - z0))


def ensure_color(obj, name='Col'):
    me = obj.data
    attr = me.color_attributes.get(name)
    if attr is None:
        attr = me.color_attributes.new(name=name, type='FLOAT_COLOR', domain='CORNER')
    me.color_attributes.active_color = attr
    try:
        me.color_attributes.render_color_index = list(me.color_attributes).index(attr)
    except Exception:
        pass
    return attr


def paint_corners(obj, fn, name='Col'):
    """fn(world_co, world_normal, poly_index) -> (r,g,b) per face corner."""
    attr = ensure_color(obj, name)
    me = obj.data
    mw = obj.matrix_world
    nm = mw.to_3x3()
    for poly in me.polygons:
        n = (nm @ poly.normal).normalized()
        for li in poly.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            c = fn(co, n, poly.index)
            attr.data[li].color = (c[0], c[1], c[2], 1.0)


def fill_color(obj, rgb, name='Col'):
    paint_corners(obj, lambda co, n, i: rgb, name)


def color_array(obj, name='Col') -> np.ndarray:
    attr = obj.data.color_attributes[name]
    arr = np.empty(len(attr.data) * 4, dtype=np.float32)
    attr.data.foreach_get('color', arr)
    return arr.reshape(-1, 4)


def set_color_array(obj, arr: np.ndarray, name='Col'):
    attr = obj.data.color_attributes[name]
    attr.data.foreach_set('color', np.ascontiguousarray(arr, dtype=np.float32).ravel())


# --------------------------------------------------------------------------------------------
# Materials (named after runtime slots)
# --------------------------------------------------------------------------------------------

def _nodes(mat):
    try:
        mat.use_nodes = True
    except Exception:
        pass
    return mat.node_tree.nodes, mat.node_tree.links


def load_image(path, name=None, colorspace='sRGB'):
    img = bpy.data.images.load(path, check_existing=True)
    if name:
        img.name = name
    img.colorspace_settings.name = colorspace
    return img


def slot_material(slot, color=(1, 1, 1), image=None, emission=None, emission_strength=0.0,
                  alpha_image=False, extras=None, use_vcol=True, uv_layer='UVMap'):
    """Principled material named after a slot. Base colour = image × colour × COLOR_0.

    The glTF exporter writes base colour texture/factor and vertex colours; the runtime replaces
    the shader by slot (slots.ts) and keeps those inputs. `extras` become glTF material extras.
    """
    lib_materials.check_slot_name(slot)  # only slots from src/scene/materials/slots.ts
    mat = bpy.data.materials.get(slot)
    if mat is not None:
        return mat
    mat = bpy.data.materials.new(slot)
    nodes, links = _nodes(mat)
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = 0.8
    base = None
    if image is not None:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        uvn = nodes.new('ShaderNodeUVMap')
        uvn.uv_map = uv_layer
        links.new(uvn.outputs['UV'], tex.inputs['Vector'])
        base = tex.outputs['Color']
        if alpha_image:
            links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
            mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else None
    mix_src = base
    if color != (1, 1, 1) and base is not None:
        mul = nodes.new('ShaderNodeMix')
        mul.data_type = 'RGBA'
        mul.blend_type = 'MULTIPLY'
        mul.inputs['Factor'].default_value = 1.0
        links.new(base, mul.inputs['A'])
        mul.inputs['B'].default_value = (*color, 1)
        mix_src = mul.outputs['Result']
    if use_vcol:
        vc = nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        mul2 = nodes.new('ShaderNodeMix')
        mul2.data_type = 'RGBA'
        mul2.blend_type = 'MULTIPLY'
        mul2.inputs['Factor'].default_value = 1.0
        if mix_src is not None:
            links.new(mix_src, mul2.inputs['A'])
        else:
            mul2.inputs['A'].default_value = (*color, 1)
        links.new(vc.outputs['Color'], mul2.inputs['B'])
        mix_src = mul2.outputs['Result']
    if mix_src is not None:
        links.new(mix_src, bsdf.inputs['Base Color'])
    if emission is not None:
        bsdf.inputs['Emission Color'].default_value = (*emission, 1)
        bsdf.inputs['Emission Strength'].default_value = emission_strength
        if image is not None and alpha_image:
            pass
    for k, v in (extras or {}).items():
        mat[k] = v
    _BAKE_EMISSION[mat.name] = emission_strength
    return mat


_BAKE_EMISSION: dict[str, float] = {}   # material name -> emission strength used by the light bake


def set_bake_emission(mats, on: bool, scale=1.0):
    """Turns emission on for the light bake (emissive slots light the scene) and off for export."""
    for m in mats:
        if m is None or not m.node_tree:
            continue
        bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf is None:
            continue
        strength = float(_BAKE_EMISSION.get(m.name, 0.0))
        bsdf.inputs['Emission Strength'].default_value = strength * scale if on else min(strength, 1.0)


# --------------------------------------------------------------------------------------------
# Procedural textures (numpy) — rune glyph atlas, radial glow
# --------------------------------------------------------------------------------------------

def _seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy + 1e-9
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1)
    qx, qy = ax + t * dx - px, ay + t * dy - py
    return np.sqrt(qx * qx + qy * qy)


def rune_glyphs(seed=7, count=16):
    """Deterministic angular rune glyphs: lists of segments in a unit cell (0..1)."""
    r = rng(seed)
    glyphs = []
    pts = [(0.5, 0.12), (0.5, 0.88), (0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75),
           (0.5, 0.5), (0.3, 0.5), (0.7, 0.5), (0.5, 0.3), (0.5, 0.7)]
    for _ in range(count):
        segs = [((0.5, 0.12), (0.5, 0.88))] if r.random() < 0.7 else [((0.3, 0.15), (0.3, 0.85))]
        for _ in range(r.randint(2, 3)):
            a, b = r.sample(pts, 2)
            if abs(a[0] - b[0]) + abs(a[1] - b[1]) < 0.25:
                continue
            segs.append((a, b))
        glyphs.append(segs)
    return glyphs


def rune_atlas_image(name, cols=4, rows=4, cell=128, width=0.075, seed=7, color=(1, 1, 1)):
    """RGBA atlas of glowing glyphs (white with soft halo in alpha)."""
    glyphs = rune_glyphs(seed, cols * rows)
    W, H = cols * cell, rows * cell
    alpha = np.zeros((H, W), dtype=np.float32)
    ys, xs = np.mgrid[0:cell, 0:cell].astype(np.float32)
    u = (xs + 0.5) / cell
    v = (ys + 0.5) / cell
    for gi, segs in enumerate(glyphs):
        d = np.full((cell, cell), 9.0, dtype=np.float32)
        for (a, b) in segs:
            d = np.minimum(d, _seg_dist(u, v, a[0], a[1], b[0], b[1]))
        core = np.clip((width - d) / 0.012, 0, 1)
        halo = np.clip(1 - d / (width * 3.2), 0, 1) ** 2 * 0.45
        val = np.maximum(core, halo)
        cx, cy = gi % cols, gi // cols
        alpha[cy * cell:(cy + 1) * cell, cx * cell:(cx + 1) * cell] = val
    img = bpy.data.images.new(name, W, H, alpha=True)
    px = np.zeros((H, W, 4), dtype=np.float32)
    for ch in range(3):
        px[..., ch] = alpha * color[ch]
    px[..., 3] = alpha
    img.pixels.foreach_set(px[::-1].ravel())
    img.pack()
    return img


def radial_image(name, size=128, power=2.0):
    ys, xs = np.mgrid[0:size, 0:size].astype(np.float32)
    d = np.sqrt(((xs + 0.5) / size - 0.5) ** 2 + ((ys + 0.5) / size - 0.5) ** 2) * 2
    a = np.clip(1 - d, 0, 1) ** power
    img = bpy.data.images.new(name, size, size, alpha=True)
    px = np.ones((size, size, 4), dtype=np.float32)
    px[..., 3] = a
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


# --------------------------------------------------------------------------------------------
# Light bake into COLOR_0
# --------------------------------------------------------------------------------------------

def setup_cycles(samples=64, gpu=True):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    if gpu:
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            for t in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
                try:
                    prefs.compute_device_type = t
                    prefs.get_devices()
                    gpus = [d for d in prefs.devices if d.type == t]
                    if gpus:
                        for d in prefs.devices:
                            d.use = d.type == t
                        scene.cycles.device = 'GPU'
                        print(f'[bake] cycles device {t}: {[d.name for d in gpus]}')
                        return
                except TypeError:
                    continue
        except Exception as exc:  # noqa: BLE001
            print('[bake] no GPU, CPU fallback', exc)
    scene.cycles.device = 'CPU'


def bake_vertex_light(objs, samples=64, name='Light'):
    """Bakes DIFFUSE direct+indirect irradiance (no albedo) into colour attribute `name`."""
    setup_cycles(samples)
    scene = bpy.context.scene
    scene.render.bake.target = 'VERTEX_COLORS'
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        ensure_color(o, name)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS',
                        use_clear=True, margin=0)


def tag_islands(objs, attr='island'):
    """Writes the object index into a FACE int attribute (survives join; used per-part later)."""
    for i, o in enumerate(objs):
        me = o.data
        a = me.attributes.get(attr) or me.attributes.new(attr, 'INT', 'FACE')
        a.data.foreach_set('value', np.full(len(me.polygons), i + 1, dtype=np.int32))


def fill_occluded_islands(obj, name='Light', keep=0.5, attr='island'):
    """`fill_occluded` per tagged part of a joined mesh."""
    me = obj.data
    l = color_array(obj, name)
    fa = np.empty(len(me.polygons), dtype=np.int32)
    me.attributes[attr].data.foreach_get('value', fa)
    starts = np.empty(len(me.polygons), dtype=np.int32)
    totals = np.empty(len(me.polygons), dtype=np.int32)
    me.polygons.foreach_get('loop_start', starts)
    me.polygons.foreach_get('loop_total', totals)
    within = np.arange(totals.sum()) - np.repeat(np.cumsum(totals) - totals, totals)
    loop_island = np.empty(len(me.loops), dtype=np.int32)
    loop_island[np.repeat(starts, totals) + within] = np.repeat(fa, totals)
    lum = l[:, :3].mean(axis=1)
    for isl in np.unique(loop_island):
        idx = np.nonzero(loop_island == isl)[0]
        li = lum[idx]
        mx = li.max() if len(li) else 0
        if mx <= 0:
            continue
        bad = li < 0.015 * mx
        if bad.any() and (~bad).any():
            l[idx[bad], :3] = l[idx[~bad], :3].mean(axis=0) * keep
    set_color_array(obj, l, name)
    me.attributes.remove(me.attributes[attr])


def fill_occluded(obj, name='Light', keep=0.5):
    """Corners whose vertex sits inside other geometry bake to ~0 and would darken whole faces:
    give them a fraction of the object's lit mean instead (reads as contact shadow)."""
    l = color_array(obj, name)
    lum = l[:, :3].mean(axis=1)
    mx = float(lum.max()) if len(lum) else 0.0
    if mx <= 0:
        return
    bad = lum < 0.015 * mx
    if bad.any() and (~bad).any():
        l[bad, :3] = l[~bad, :3].mean(axis=0) * keep
        set_color_array(obj, l, name)


def apply_haze(obj, cam_loc, color, start, span, max_amount, name='Col'):
    """Distance haze baked into COLOR_0 (the menu camera barely moves)."""
    c = color_array(obj, name)
    me = obj.data
    mw = obj.matrix_world
    cam = Vector(cam_loc)
    pos = np.empty((len(me.loops), 3), dtype=np.float32)
    vco = [mw @ v.co for v in me.vertices]
    for li, loop in enumerate(me.loops):
        pos[li] = vco[loop.vertex_index]
    d = np.linalg.norm(pos - np.array(cam, dtype=np.float32), axis=1)
    f = np.clip((d - start) / span, 0, 1) ** 0.85 * max_amount
    c[:, :3] = c[:, :3] * (1 - f[:, None]) + np.array(color, dtype=np.float32) * f[:, None]
    set_color_array(obj, c, name)


def combine_light(obj, exposure=1.0, gamma=1.0, floor=(0, 0, 0), sat=1.0, light='Light', albedo='Col'):
    """COLOR_0 := albedo × f(irradiance), clamped to 0..1 (final painted colour multiplier)."""
    a = color_array(obj, albedo)
    l = color_array(obj, light)[:, :3] * exposure
    l = np.maximum(l, np.array(floor, dtype=np.float32))
    if gamma != 1.0:
        lum = l.mean(axis=1, keepdims=True) + 1e-6
        l = l / lum * lum ** gamma
    if sat != 1.0:
        lum = l.mean(axis=1, keepdims=True)
        l = lum + (l - lum) * sat
    out = a.copy()
    out[:, :3] = np.clip(a[:, :3] * l, 0, 1)
    set_color_array(obj, out, albedo)
    obj.data.color_attributes.remove(obj.data.color_attributes[light])
    ensure_color(obj, albedo)


# --------------------------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------------------------

def export_glb(path, objs, extras=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        for c in o.children_recursive:
            c.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_normals=True, export_materials='EXPORT',
        export_vertex_color='ACTIVE', export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=True,
        export_image_format='WEBP', export_image_quality=88, export_extras=True,
        export_cameras=False, export_lights=False, export_animations=False,
    )
    print(f'[export] {path} ({os.path.getsize(path) / 1024:.0f} KB)')


def remove_unused_uvs(obj, keep=('UVMap',)):
    me = obj.data
    for uv in list(me.uv_layers):
        if uv.name not in keep:
            me.uv_layers.remove(uv)


def strip_extra_colors(obj, keep='Col'):
    me = obj.data
    for a in list(me.color_attributes):
        if a.name != keep:
            me.color_attributes.remove(a)
