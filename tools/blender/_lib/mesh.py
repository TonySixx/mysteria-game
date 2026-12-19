"""Deterministic modelling helpers (bmesh based, no viewport operators).

Every builder creates a new mesh object linked to the scene root and returns it. Coordinates
are Blender's: Z up, the side facing the player is -Y (Front view). Sizes are metres = world
units (a unit token is 1.6 across). Builders with `base=True` stand on z = 0.

Shading: builders leave faces flat; call `shade_smooth(obj, angle)` to smooth everything
below `angle` degrees (sharp edges above it are kept and exported as split normals).
"""

from __future__ import annotations

import math
import random
from typing import Callable, Iterable, Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

from . import geo
from .scene import link

Point2 = geo.Point2
EPS = 1e-6


# --------------------------------------------------------------------------- object plumbing

def _rounded(co, nd: int = 5) -> tuple[float, float, float]:
    return (round(co.x, nd), round(co.y, nd), round(co.z, nd))


def canonical_order(bm: bmesh.types.BMesh) -> None:
    """Sorts vertices and faces by geometry so the exported index buffers are reproducible.

    Under Blender 5.2, `bisect_plane`, `holes_fill` and `remove_doubles` (and other topology
    operators) return elements in an order that depends on memory addresses: the same triangles
    come out permuted from run to run. Ranking vertices by rounded position/normal (exact
    position breaks ties) and faces by material, centroid and vertex set makes two builds byte-
    identical. Adopted from the battlefield set (`tools/blender/board/board_geo.py`). Called by
    `object_from_bmesh`, `outline.hull` and `canonicalize`, and for every part at export.
    """
    bm.normal_update()

    def sort_seq(seq, key) -> None:  # BMesh sequences sort by a number: rank by the tuple key first
        seq.index_update()
        rank = {e.index: r for r, e in enumerate(sorted(seq, key=key))}
        seq.sort(key=lambda e: rank[e.index])
        seq.index_update()

    sort_seq(bm.verts, lambda v: (_rounded(v.co), _rounded(v.normal, 3), tuple(v.co)))
    sort_seq(
        bm.faces,
        lambda f: (f.material_index, _rounded(f.calc_center_median()), len(f.verts), tuple(sorted(v.index for v in f.verts))),
    )
    sort_seq(bm.edges, lambda e: tuple(sorted(v.index for v in e.verts)))


def canonicalize(obj: bpy.types.Object) -> bool:
    """Puts a mesh object's vertices and faces in `canonical_order` (in place). Skipped (False)
    for meshes with custom split normals or shape keys, which a BMesh round trip could alter."""
    me = obj.data
    if obj.type != "MESH" or me is None or me.shape_keys is not None or getattr(me, "has_custom_normals", False):
        return False
    bm = bmesh.new()
    bm.from_mesh(me)
    canonical_order(bm)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return True


def object_from_bmesh(name: str, bm: bmesh.types.BMesh, *, canonical: bool = True) -> bpy.types.Object:
    """Mesh object from a BMesh (welds exact duplicates, then `canonical_order` unless disabled)."""
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-7)
    if canonical:
        canonical_order(bm)
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    return link(obj)


def _bevel(bm, edges, width: float, segments: int, profile: float = 0.5) -> None:
    if width <= 0 or not edges:
        return
    bmesh.ops.bevel(
        bm, geom=list(edges), offset=width, offset_type="OFFSET", segments=max(1, segments),
        profile=profile, affect="EDGES", clamp_overlap=True,
    )


def duplicate(obj: bpy.types.Object, name: str) -> bpy.types.Object:
    copy = bpy.data.objects.new(name, obj.data.copy() if obj.data is not None else None)
    if copy.data is not None:
        copy.data.name = name
    copy.matrix_world = obj.matrix_world.copy()
    return link(copy)


def remove(obj: bpy.types.Object) -> None:
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if isinstance(data, bpy.types.Mesh) and data.users == 0:
        bpy.data.meshes.remove(data)


# --------------------------------------------------------------------------- transforms

def place(obj, location=None, rotation_deg=None, scale=None, apply: bool = True) -> bpy.types.Object:
    """Sets location / rotation (XYZ Euler, degrees) / scale and bakes them into the mesh."""
    if scale is not None:
        obj.scale = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
    if rotation_deg is not None:
        obj.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
    if location is not None:
        obj.location = location
    if apply:
        apply_transform(obj)
    return obj


def apply_transform(obj: bpy.types.Object) -> bpy.types.Object:
    """Bakes the object transform into its mesh (handles negative scale by flipping faces)."""
    if obj.type != "MESH":
        return obj
    m = obj.matrix_basis.copy()
    obj.data.transform(m)
    if m.determinant() < 0:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        bm.to_mesh(obj.data)
        bm.free()
    obj.matrix_basis = Matrix.Identity(4)
    obj.data.update()
    return obj


def bounds(objs: Iterable[bpy.types.Object]) -> tuple[Vector, Vector]:
    """World-space AABB (min, max) of mesh objects (modifiers not evaluated)."""
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for obj in objs:
        if obj.type != "MESH":
            continue
        for v in obj.data.vertices:
            w = obj.matrix_world @ v.co
            lo = Vector(map(min, lo, w))
            hi = Vector(map(max, hi, w))
    return lo, hi


def translate(obj: bpy.types.Object, offset) -> None:
    obj.data.transform(Matrix.Translation(Vector(offset)))
    obj.data.update()


def drop_to_base(objs: Sequence[bpy.types.Object], center_xy: bool = True) -> Vector:
    """Moves the meshes so the group stands on z = 0 (and is centred on X/Y). Returns the offset."""
    lo, hi = bounds(objs)
    offset = Vector((-(lo.x + hi.x) / 2 if center_xy else 0.0, -(lo.y + hi.y) / 2 if center_xy else 0.0, -lo.z))
    for obj in objs:
        if obj.type == "MESH":
            apply_transform(obj)
            translate(obj, offset)
    return offset


# --------------------------------------------------------------------------- shading

def shade_flat(obj: bpy.types.Object) -> bpy.types.Object:
    for poly in obj.data.polygons:
        poly.use_smooth = False
    return obj


def shade_smooth(obj: bpy.types.Object, angle_deg: float = 35.0) -> bpy.types.Object:
    """Smooth faces; edges whose dihedral angle exceeds `angle_deg` stay sharp (split normals)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    limit = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = (not e.is_boundary) and e.is_manifold and e.calc_face_angle(math.pi) <= limit
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return obj


# --------------------------------------------------------------------------- primitives

def box(name: str, size=(1.0, 1.0, 1.0), bevel: float = 0.0, bevel_segments: int = 1, base: bool = True) -> bpy.types.Object:
    """Bevelled slab / box. `size` = (x, y, z) extents."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if base:
        bmesh.ops.translate(bm, vec=(0.0, 0.0, size[2] / 2.0), verts=bm.verts)
    _bevel(bm, bm.edges[:], bevel, bevel_segments)
    return object_from_bmesh(name, bm)


slab = box


def extrude_polygon(
    name: str,
    outline: Sequence[Point2],
    height: float,
    bevel: float = 0.0,
    bevel_segments: int = 1,
    bevel_edges: str = "caps",
    base: bool = True,
    top_scale: float = 1.0,
) -> bpy.types.Object:
    """Prism from a 2D outline (any simple polygon, concave allowed). `top_scale` < 1 tapers
    the top (plinths, bezels). `bevel_edges`: 'caps' (top and bottom rims), 'top', 'all'."""
    pts = geo.ensure_ccw(outline)
    n = len(pts)
    bm = bmesh.new()
    z0 = 0.0 if base else -height / 2.0
    bottom = [bm.verts.new((x, y, z0)) for x, y in pts]
    top = [bm.verts.new((x * top_scale, y * top_scale, z0 + height)) for x, y in pts]
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    bm.edges.ensure_lookup_table()
    if bevel > 0:
        top_set, bottom_set = set(top), set(bottom)
        if bevel_edges == "all":
            edges = bm.edges[:]
        else:
            edges = [e for e in bm.edges if set(e.verts) <= top_set or (bevel_edges == "caps" and set(e.verts) <= bottom_set)]
        _bevel(bm, edges, bevel, bevel_segments)
    return object_from_bmesh(name, bm)


def cylinder(name: str, radius: float, height: float, segments: int = 32, bevel: float = 0.0, bevel_segments: int = 2,
             base: bool = True, top_scale: float = 1.0) -> bpy.types.Object:
    """Disc / cylinder / tapered plinth (`top_scale`)."""
    return extrude_polygon(name, geo.circle_points(radius, segments), height, bevel, bevel_segments, "caps", base, top_scale)


def rounded_rect(name: str, width: float, depth: float, height: float, radius: float, corner_segments: int = 4,
                 bevel: float = 0.0, bevel_segments: int = 1, base: bool = True) -> bpy.types.Object:
    """Card-shaped slab (e.g. 1.5 x 2.1 x 0.03, r 0.09). Lies flat: width on X, depth on Y."""
    return extrude_polygon(name, geo.rounded_rect_points(width, depth, radius, corner_segments), height, bevel, bevel_segments, "caps", base)


def lathe(name: str, profile: Sequence[Sequence[float]], segments: int = 32, angle_deg: float = 360.0,
          closed_profile: bool = False, start_deg: float = 90.0) -> bpy.types.Object:
    """Revolves a profile around Z. Points are (r, z) or (r, z, twist_deg); r = 0 makes a pole.

    Walk the profile counter-clockwise in the (r, z) half-plane (e.g. inner-bottom -> outer-bottom
    -> outer-top -> inner-top) and the normals point outward. `twist_deg` rotates one ring
    (faceted gem crowns). Low `segments` gives faceted solids (gems, crystals).
    """
    full = abs(angle_deg - 360.0) < 1e-9
    cols = segments if full else segments + 1
    bm = bmesh.new()
    rings: list[list] = []
    for p in profile:
        r, z = float(p[0]), float(p[1])
        twist = float(p[2]) if len(p) > 2 else 0.0
        if r < EPS:
            pole = bm.verts.new((0.0, 0.0, z))
            rings.append([pole] * cols)
            continue
        ring = []
        for j in range(cols):
            a = math.radians(start_deg + twist + angle_deg * j / segments)
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    count = len(rings)
    spans = count if closed_profile else count - 1
    for i in range(spans):
        a_ring, b_ring = rings[i], rings[(i + 1) % count]
        for j in range(segments):
            k = (j + 1) % cols
            quad = [a_ring[j], a_ring[k], b_ring[k], b_ring[j]]
            face = []
            for v in quad:
                if v not in face:
                    face.append(v)
            if len(face) >= 3:
                try:
                    bm.faces.new(face)
                except ValueError:
                    pass  # duplicate face at a degenerate pole
    return object_from_bmesh(name, bm)


def ring(name: str, outer: float, inner: float, height: float, segments: int = 48, bevel: float = 0.0,
         bevel_segments: int = 2, base: bool = True) -> bpy.types.Object:
    """Flat ring (frame band, rune circle rim) with optional rounded edges."""
    w = outer - inner
    z0 = 0.0 if base else -height / 2
    if bevel > 0:
        prof = [(inner + x, z0 + z) for x, z in _rounded_band(w, height, bevel, bevel_segments)]
    else:
        prof = [(inner, z0), (outer, z0), (outer, z0 + height), (inner, z0 + height)]
    return lathe(name, prof, segments, closed_profile=True)


def _rounded_band(width: float, height: float, r: float, segs: int) -> list[Point2]:
    r = min(r, width / 2, height / 2)
    pts: list[Point2] = []
    pts += geo.arc_points(r, 180.0, 270.0, segs, (r, r))
    pts += geo.arc_points(r, 270.0, 360.0, segs, (width - r, r))
    pts += geo.arc_points(r, 0.0, 90.0, segs, (width - r, height - r))
    pts += geo.arc_points(r, 90.0, 180.0, segs, (r, height - r))
    return pts


def torus(name: str, major: float, minor: float, major_segments: int = 48, minor_segments: int = 12) -> bpy.types.Object:
    prof = [(major + minor * math.cos(2 * math.pi * i / minor_segments - math.pi / 2),
             minor * math.sin(2 * math.pi * i / minor_segments - math.pi / 2)) for i in range(minor_segments)]
    return lathe(name, prof, major_segments, closed_profile=True)


def gem(name: str, radius: float, height: float, facets: int = 8, table: float = 0.55, crown: float = 0.4,
        girdle: float = 0.08, star: bool = True, base: bool = False) -> bpy.types.Object:
    """Faceted brilliant-style gem: table on top, crown (with offset star facets), girdle band,
    pavilion to a point. `crown` = fraction of `height` above the girdle. Pivot: girdle centre
    (or the culet with `base=True`)."""
    crown_h = height * crown
    girdle_h = height * girdle
    pav_h = height - crown_h - girdle_h
    z = 0.0 if base else -pav_h - girdle_h / 2
    half_step = 180.0 / facets
    prof = [
        (0.0, z),
        (radius, z + pav_h),
        (radius, z + pav_h + girdle_h),
    ]
    if star:
        prof.append((radius * (table + (1 - table) * 0.45), z + pav_h + girdle_h + crown_h * 0.6, half_step))
    prof += [(radius * table, z + height), (0.0, z + height)]
    return lathe(name, prof, facets)


def cabochon(name: str, radius: float, height: float, segments: int = 24, rings: int = 5, base_height: float = 0.0) -> bpy.types.Object:
    """Smooth domed gem (stat gems). Base on z = 0."""
    prof: list[Point2] = [(0.0, 0.0), (radius, 0.0)]
    if base_height > 0:
        prof.append((radius, base_height))
    for i in range(1, rings + 1):
        a = (math.pi / 2) * i / rings
        prof.append((radius * math.cos(a), base_height + height * math.sin(a)))
    obj = lathe(name, prof, segments)
    return shade_smooth(obj, 60.0)


def crystal(name: str, radius: float, length: float, sides: int = 6, tip: float = 0.3, bottom_tip: float = 0.0,
            seed: int | None = None, jitter: float = 0.0) -> bpy.types.Object:
    """Prismatic crystal along +Z with a pointed tip (fraction `tip` of the length). `seed` and
    `jitter` perturb the vertices deterministically for hand-made looking shards."""
    t = length * tip
    b = length * bottom_tip
    prof: list[Sequence[float]] = [(0.0, 0.0)] if b > 0 else [(0.0, 0.0), (radius, 0.0)]
    if b > 0:
        prof.append((radius, b))
    prof += [(radius, length - t), (0.0, length)]
    obj = lathe(name, prof, sides)
    if seed is not None and jitter > 0:
        rng = random.Random(seed)
        for v in obj.data.vertices:
            v.co += Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * (jitter * radius)
        obj.data.update()
    return obj


def rock(name: str, radius: float, seed: int, detail: int = 2, roughness: float = 0.3, noise_scale: float = 1.6,
         squash=(1.0, 1.0, 0.75), flat_bottom: float | None = None) -> bpy.types.Object:
    """Seeded noise-displaced icosphere (rocks, floating shards). Same seed -> same rock.
    `flat_bottom` clamps vertices below that z (fraction of radius, e.g. -0.3) for rocks that sit."""
    rng = random.Random(seed)
    offset = Vector((rng.uniform(-50, 50), rng.uniform(-50, 50), rng.uniform(-50, 50)))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1.0)
    sx, sy, sz = squash
    for v in bm.verts:
        n = v.co.normalized()
        d = 0.0
        amp, freq = 1.0, noise_scale
        for _ in range(3):
            d += amp * noise.noise(n * freq + offset, noise_basis="PERLIN_ORIGINAL")
            amp *= 0.5
            freq *= 2.0
        r = radius * (1.0 + roughness * d)
        v.co = Vector((n.x * r * sx, n.y * r * sy, n.z * r * sz))
        if flat_bottom is not None and v.co.z < flat_bottom * radius:
            v.co.z = flat_bottom * radius
    return object_from_bmesh(name, bm)


def sweep(name: str, profile: Sequence[Point2], path: Sequence[Sequence[float]], closed_path: bool = False,
          closed_profile: bool = True, up=(0.0, 0.0, 1.0), scale: Callable[[float], float] | None = None,
          caps: bool = True) -> bpy.types.Object:
    """Sweeps a 2D profile (x = outward/right of travel, y = up) along a 3D path.

    Mouldings and frame bands: sweep a `geo.profile_round_bevel(...)` along
    `geo.rounded_rect_points(...)` (closed). Profiles are CCW for outward normals on a CCW path.
    Corners are mitred so the band keeps its width.
    """
    pts = [Vector((p[0], p[1], p[2] if len(p) > 2 else 0.0)) for p in path]
    n = len(pts)
    upv = Vector(up).normalized()
    frames = []
    for i in range(n):
        prev_i = (i - 1) % n if closed_path else max(i - 1, 0)
        next_i = (i + 1) % n if closed_path else min(i + 1, n - 1)
        seg_in = (pts[i] - pts[prev_i]) if prev_i != i else (pts[next_i] - pts[i])
        seg_out = (pts[next_i] - pts[i]) if next_i != i else (pts[i] - pts[prev_i])
        n_in = seg_in.cross(upv).normalized()
        n_out = seg_out.cross(upv).normalized()
        side = (n_in + n_out)
        side = side.normalized() if side.length > EPS else n_out
        miter = 1.0 / max(0.25, side.dot(n_out))
        frames.append((side * miter, upv))
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        side, upv_i = frames[i]
        s = scale(i / max(1, n - 1)) if scale else 1.0
        rings.append([bm.verts.new(p + side * (x * s) + upv_i * (y * s)) for x, y in profile])
    m = len(profile)
    spans = n if closed_path else n - 1
    pspans = m if closed_profile else m - 1
    for i in range(spans):
        a, b = rings[i], rings[(i + 1) % n]
        for j in range(pspans):
            k = (j + 1) % m
            bm.faces.new((a[j], b[j], b[k], a[k]))
    if caps and closed_profile and not closed_path:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    obj = object_from_bmesh(name, bm)
    return obj


def tube(name: str, path: Sequence[Sequence[float]], radius: float, sides: int = 8, closed: bool = False,
         taper: Callable[[float], float] | None = None) -> bpy.types.Object:
    """Round tube along a path (wire filigree, chains). `taper(t)` scales the radius along it."""
    return sweep(name, geo.circle_points(radius, sides, 0.0), path, closed_path=closed, scale=taper)


def filigree(name: str, stroke: Sequence[Point2], width: float, height: float, width_end: float | None = None,
             bevel: float = 0.0, z: float = 0.0) -> bpy.types.Object:
    """Raised ornament stroke (scroll, rune, crescent) from a 2D centre line - gold inlays and
    relief ornaments. The stroke lies in the XY plane at height `z`."""
    obj = extrude_polygon(name, geo.stroke_outline(stroke, width, width_end), height, bevel, 1, "top")
    if z:
        translate(obj, (0, 0, z))
    return obj


def curve_to_mesh(curve_obj: bpy.types.Object, name: str | None = None) -> bpy.types.Object:
    """Converts a Blender curve object (bevel/extrude set by the caller) into a mesh object."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(curve_obj.evaluated_get(dg))
    nm = name or curve_obj.name
    me.name = nm
    data = curve_obj.data
    bpy.data.objects.remove(curve_obj, do_unlink=True)
    if data.users == 0:
        bpy.data.curves.remove(data)
    obj = bpy.data.objects.new(nm, me)
    return link(obj)


# --------------------------------------------------------------------------- combining

def join(name: str, objs: Sequence[bpy.types.Object]) -> bpy.types.Object:
    """Joins mesh objects into one (world transforms baked, material slots merged, sources removed)."""
    bm = bmesh.new()
    materials: list = []
    for obj in objs:
        local_map = []
        for mat in obj.data.materials:
            if mat not in materials:
                materials.append(mat)
            local_map.append(materials.index(mat))
        tmp = obj.data.copy()
        tmp.transform(obj.matrix_world)
        if obj.matrix_world.determinant() < 0:
            tmp.flip_normals()
        start = len(bm.faces)
        bm.from_mesh(tmp)
        bm.faces.ensure_lookup_table()
        for i in range(start, len(bm.faces)):
            f = bm.faces[i]
            f.material_index = local_map[f.material_index] if local_map else 0
        bpy.data.meshes.remove(tmp)
    for obj in list(objs):
        remove(obj)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for mat in materials:
        me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    return link(obj)


def radial_array(obj: bpy.types.Object, count: int, name: str | None = None, start_deg: float = 0.0) -> bpy.types.Object:
    """Repeats a mesh `count` times around Z and joins the copies (ornament rings, gem settings)."""
    copies = []
    for i in range(count):
        c = duplicate(obj, f"{obj.name}_r{i}")
        c.matrix_world = Matrix.Rotation(math.radians(start_deg + 360.0 * i / count), 4, "Z") @ obj.matrix_world
        copies.append(c)
    nm = name or obj.name
    remove(obj)
    return join(nm, copies)


def mirror(obj: bpy.types.Object, axis: str = "X", name: str | None = None) -> bpy.types.Object:
    """Adds a mirrored copy across the plane through the origin and joins it (symmetric ornaments)."""
    c = duplicate(obj, f"{obj.name}_m")
    s = {"X": (-1, 1, 1), "Y": (1, -1, 1), "Z": (1, 1, -1)}[axis.upper()]
    c.matrix_world = Matrix.Diagonal((*s, 1.0)) @ obj.matrix_world
    return join(name or obj.name, [obj, c])


def apply_modifiers(obj: bpy.types.Object) -> bpy.types.Object:
    """Bakes the modifier stack into the mesh (export does this too; use it before AO/UV work)."""
    if not obj.modifiers:
        return obj
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    old = obj.data
    obj.modifiers.clear()
    nm = old.name
    obj.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    me.name = nm
    return obj


def boolean(obj: bpy.types.Object, cutter: bpy.types.Object, operation: str = "DIFFERENCE", keep_cutter: bool = False) -> bpy.types.Object:
    """Exact boolean (engraved grooves, sockets for gems), applied immediately."""
    mod = obj.modifiers.new("bool", "BOOLEAN")
    mod.operation = operation
    mod.solver = "EXACT"
    mod.object = cutter
    cutter.hide_render = True
    apply_modifiers(obj)
    if not keep_cutter:
        remove(cutter)
    return obj


def bevel_modifier(obj: bpy.types.Object, width: float, segments: int = 2, angle_deg: float = 30.0) -> bpy.types.Object:
    """Angle-limited bevel modifier (applied at export, or call `apply_modifiers`)."""
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    mod.harden_normals = False
    return obj


def subdivide(obj: bpy.types.Object, levels: int = 1, smooth: bool = True) -> bpy.types.Object:
    mod = obj.modifiers.new("subd", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    mod.subdivision_type = "CATMULL_CLARK" if smooth else "SIMPLE"
    return apply_modifiers(obj)


def displace_noise(obj: bpy.types.Object, seed: int, amount: float, scale: float = 2.0, axis=None) -> bpy.types.Object:
    """Seeded noise displacement along vertex normals (or a fixed `axis`) - worn stone, uneven slabs."""
    rng = random.Random(seed)
    offset = Vector((rng.uniform(-50, 50), rng.uniform(-50, 50), rng.uniform(-50, 50)))
    me = obj.data
    me.update()
    for v in me.vertices:
        d = noise.noise(v.co * scale + offset, noise_basis="PERLIN_ORIGINAL") * amount
        v.co += (Vector(axis) if axis is not None else v.normal) * d
    me.update()
    return obj


def triangles(obj: bpy.types.Object) -> int:
    """Triangle count after modifiers (what the exporter writes)."""
    if obj.type != "MESH":
        return 0
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    try:
        me.calc_loop_triangles()
        return len(me.loop_triangles)
    finally:
        ev.to_mesh_clear()
