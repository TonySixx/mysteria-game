"""`Asset`: naming, anchors, validation and GLB export for one model.

    a = Asset("token", category="token")
    a.add("frame", frame_obj, "M_Frame", outline=True)    # -> node token__frame (+ token__frame__outline)
    a.add("art", art_obj, "M_Art")                          # -> node token__art
    a.anchor("attackGem", (-0.55, -0.55, 0.25))             # -> empty anchor__attackGem
    a.export(args)                                          # -> src/assets/models/<set>/token.glb

Several assets may be built in one script (lod0 + lod1, nine card backs): Blender needs unique
object/material names, so the export names (`token__frame`, `anchor__fx`, `M_Frame`) are only
claimed for the duration of each export and restored afterwards.
"""

from __future__ import annotations

import json
from contextlib import contextmanager
from pathlib import Path

import bpy
from mathutils import Matrix

from . import config, materials, mesh
from . import outline as outline_mod
from .scene import collection as get_collection, link

PIPELINE_VERSION = 1


class AssetError(SystemExit):
    pass


class Asset:
    def __init__(self, name: str, category: str, *, triangles: int | None = None, anchors=(), animations: bool = False,
                 node_prefix: str | None = None):
        """`name` = file name (`<name>.glb`). `node_prefix` = the `<asset>` part of node names;
        default: the name without a `-lodN` suffix. Variants of one object (one token GLB per
        rarity) share a prefix so consumers find the same nodes in every file:
        `Asset("token-legendary", "token", node_prefix="token")` -> `token__frame`."""
        if not config.ASSET_NAME_RE.match(name):
            raise ValueError(f"asset name '{name}' must be kebab-case: [a-z][a-z0-9]*(-[a-z0-9]+)*")
        if node_prefix is not None and not config.ASSET_NAME_RE.match(node_prefix):
            raise ValueError(f"node_prefix '{node_prefix}' must be kebab-case")
        self.name = name
        self.base_name = node_prefix or config.LOD_SUFFIX_RE.sub("", name)
        self.category = category
        self.spec = config.category(category)
        self.budget = min(self.spec["triangles"], triangles) if triangles else self.spec["triangles"]
        self.required_anchors = list(dict.fromkeys([*self.spec.get("anchors", []), *anchors]))
        self.animations = animations
        self.collection = get_collection(f"asset:{name}")
        self.entries: list[tuple[bpy.types.Object, str]] = []

    # ------------------------------------------------------------------ building

    def add(self, part: str, obj: bpy.types.Object, material=None, *, outline: bool = False,
            outline_decimate: float = 1.0, keep_transform: bool = False) -> bpy.types.Object:
        """Registers a mesh part as node `<asset>__<part>`.

        `material`: a slot name ('M_Stone', 'M_Frame.gold'), a Material, or a list of them
        (then faces keep their material_index). Transforms are baked into the mesh unless
        `keep_transform` (parts that animate around their own pivot). `outline=True` also bakes
        `<asset>__<part>__outline`.
        """
        if not config.PART_NAME_RE.match(part):
            raise ValueError(f"part name '{part}' must be lower camel case: [a-z][a-zA-Z0-9]*")
        if obj.type != "MESH":
            raise ValueError(f"part '{part}': only mesh objects can be parts (got {obj.type}); use anchor() for empties")
        if material is not None:
            mats = material if isinstance(material, (list, tuple)) else [material]
            resolved = [materials.slot(m) if isinstance(m, str) else m for m in mats]
            if len(obj.data.materials) == 0 or len(resolved) != len(obj.data.materials) or list(obj.data.materials) != resolved:
                obj.data.materials.clear()
                for m in resolved:
                    obj.data.materials.append(m)
        if not keep_transform:
            mesh.apply_transform(obj)
        export_name = f"{self.base_name}__{part}"
        self._register(obj, export_name)
        if outline:
            h = outline_mod.hull(obj, outline_decimate, name=f"{obj.name}{config.OUTLINE_SUFFIX}")
            h.matrix_world = obj.matrix_world.copy()
            self._register(h, export_name + config.OUTLINE_SUFFIX)
        return obj

    def anchor(self, name: str, location, rotation_deg=(0.0, 0.0, 0.0), size: float = 0.15) -> bpy.types.Object:
        """Empty `anchor__<name>` (lower camel case) at `location` (Blender coordinates)."""
        if not config.PART_NAME_RE.match(name):
            raise ValueError(f"anchor name '{name}' must be lower camel case")
        import math

        empty = bpy.data.objects.new(f"{config.ANCHOR_PREFIX}{name}", None)
        empty.empty_display_type = "PLAIN_AXES"
        empty.empty_display_size = size
        empty.location = location
        empty.rotation_euler = tuple(math.radians(a) for a in rotation_deg)
        self._register(empty, f"{config.ANCHOR_PREFIX}{name}")
        return empty

    def _register(self, obj: bpy.types.Object, export_name: str) -> None:
        if any(n == export_name for _, n in self.entries):
            raise ValueError(f"asset '{self.name}': duplicate node name '{export_name}'")
        if bpy.data.objects.get(export_name) is None:
            obj.name = export_name
        if obj.type == "MESH" and obj.data.users == 1 and bpy.data.meshes.get(export_name) is None:
            obj.data.name = export_name
        link(obj, self.collection)
        self.entries.append((obj, export_name))

    # ------------------------------------------------------------------ queries

    @property
    def objects(self) -> list[bpy.types.Object]:
        return [o for o, _ in self.entries]

    def parts(self, include_outline: bool = False) -> list[tuple[bpy.types.Object, str]]:
        return [(o, n) for o, n in self.entries if o.type == "MESH" and (include_outline or not n.endswith(config.OUTLINE_SUFFIX))]

    def triangles(self) -> tuple[int, int]:
        render = sum(mesh.triangles(o) for o, n in self.entries if o.type == "MESH" and not n.endswith(config.OUTLINE_SUFFIX))
        hull = sum(mesh.triangles(o) for o, n in self.entries if o.type == "MESH" and n.endswith(config.OUTLINE_SUFFIX))
        return render, hull

    # ------------------------------------------------------------------ validation

    def validate(self) -> tuple[list[str], list[str]]:
        errors: list[str] = []
        warnings: list[str] = []
        names = {n for _, n in self.entries}
        for obj in self.collection.all_objects:
            if obj not in self.objects:
                errors.append(f"object '{obj.name}' is in the asset collection but was not added with add()/anchor()")
        slot_variants: dict[str, set[str]] = {}
        for obj, n in self.entries:
            if obj.type == "EMPTY":
                if not n.startswith(config.ANCHOR_PREFIX):
                    errors.append(f"empty '{n}' must be an anchor (anchor__<name>)")
                continue
            if obj.type != "MESH":
                errors.append(f"'{n}': only meshes and anchor empties are exported (got {obj.type})")
                continue
            if obj.matrix_world.determinant() < 0:
                errors.append(f"'{n}': negative scale (flipped normals) - use mesh.apply_transform")
            me = obj.data
            if len(me.polygons) == 0:
                errors.append(f"'{n}': mesh has no faces")
            if n.endswith(config.OUTLINE_SUFFIX):
                if n[: -len(config.OUTLINE_SUFFIX)] not in names:
                    errors.append(f"'{n}': outline hull without its part")
                if len(me.materials):
                    errors.append(f"'{n}': outline hulls must have no material")
                sharp = me.attributes.get("sharp_edge")
                if any(not p.use_smooth for p in me.polygons) or (sharp is not None and any(d.value for d in sharp.data)):
                    errors.append(f"'{n}': outline hulls need averaged normals (all faces smooth, no sharp edges) - build them with outline.hull")
                continue
            if len(me.materials) == 0:
                errors.append(f"'{n}': no material (assign a slot, e.g. 'M_Stone')")
            used = {p.material_index for p in me.polygons}
            for idx, mat in enumerate(me.materials):
                if mat is None:
                    if idx in used:
                        errors.append(f"'{n}': empty material slot {idx} is used by faces")
                    continue
                base = config.normalize_slot_name(mat.name)
                if not config.is_slot_name(base):
                    errors.append(f"'{n}': material '{mat.name}' is not a slot from src/scene/materials/slots.ts")
                    continue
                slot_variants.setdefault(base, set()).add(mat.name)
                spec = config.material_slots()[base]
                if spec["map"] == "ignored" and _base_image(mat) is not None:
                    warnings.append(f"'{n}': {base} ignores textures at runtime - the embedded image is wasted bytes")
                if base == "M_Art":
                    if "UVMap" not in me.uv_layers and len(me.uv_layers) == 0:
                        errors.append(f"'{n}': M_Art faces need UV0 mapping the art window to 0..1")
            if obj.rotation_euler[:] != (0.0, 0.0, 0.0) or tuple(obj.scale) != (1.0, 1.0, 1.0):
                warnings.append(f"'{n}': unapplied rotation/scale (fine only for parts that animate around their pivot)")
        for base, variants in slot_variants.items():
            if len(variants) > 1:
                errors.append(f"slot {base} is used by several Blender materials in one asset ({', '.join(sorted(variants))}); one variant per asset")
        for img, users in _images(self.objects).items():
            w, h = img.size
            if w == 0 or h == 0:
                errors.append(f"image '{img.name}' has no pixels (missing file?)")
            if max(w, h) > self.spec["maxTexture"]:
                errors.append(f"image '{img.name}' is {w}x{h}, limit {self.spec['maxTexture']} px for category {self.category}")
        anchors = {n[len(config.ANCHOR_PREFIX):] for o, n in self.entries if o.type == "EMPTY"}
        for a in self.required_anchors:
            if a not in anchors:
                errors.append(f"required anchor 'anchor__{a}' missing (category {self.category})")
        render, hull = self.triangles()
        if render > self.budget:
            errors.append(f"{render} triangles > budget {self.budget} ({self.category})")
        if hull > render:
            errors.append(f"outline hulls have {hull} triangles, more than the parts ({render}) - decimate them")
        if "minChunks" in self.spec:
            chunks = len(self.parts())
            if not self.spec["minChunks"] <= chunks <= self.spec["maxChunks"]:
                errors.append(f"{chunks} chunks, expected {self.spec['minChunks']}-{self.spec['maxChunks']}")
        if not self.parts():
            errors.append("asset has no mesh parts")
        return errors, warnings

    # ------------------------------------------------------------------ export

    @contextmanager
    def _claim_names(self):
        changes: list[tuple] = []

        def claim(coll, block, target: str) -> None:
            if block.name == target:
                return
            holder = coll.get(target)
            if holder is not None and holder != block:
                changes.append((holder, holder.name))
                holder.name = f"__parked_{len(changes)}__"
            changes.append((block, block.name))
            block.name = target
            if block.name != target:
                raise AssetError(f"could not name '{block.name}' as '{target}' for export")

        try:
            for obj, n in self.entries:
                claim(bpy.data.objects, obj, n)
                if obj.type == "MESH" and obj.data.users == 1:
                    claim(bpy.data.meshes, obj.data, n)
            for mat in _materials(self.objects):
                claim(bpy.data.materials, mat, config.normalize_slot_name(mat.name))
            yield
        finally:
            for block, original in reversed(changes):
                block.name = original

    def export(self, args, image_format: str = "AUTO") -> Path | None:
        """Validates and writes `<out>/<asset>.glb`. `image_format`: 'AUTO' (keeps PNG/JPEG),
        'WEBP' (smaller, EXT_texture_webp). Returns the path, or None when skipped by --only."""
        if getattr(args, "only", None) and self.name not in args.only:
            print(f"[asset] {self.name}: skipped (--only)")
            return None
        errors, warnings = self.validate()
        for w in warnings:
            print(f"[asset] {self.name}: warning: {w}")
        if errors:
            msg = "\n".join(f"  - {e}" for e in errors)
            if not getattr(args, "keep_going", False):
                raise AssetError(f"[asset] {self.name}: validation failed:\n{msg}")
            print(f"[asset] {self.name}: validation errors (exporting anyway, --keep-going):\n{msg}")
        # Reproducible index buffers whatever operators built the parts (mesh.canonical_order).
        for obj in self.objects:
            if obj.type == "MESH":
                mesh.canonicalize(obj)
        out_dir = Path(args.out)
        out_dir.mkdir(parents=True, exist_ok=True)
        path = out_dir / f"{self.name}.glb"
        scene = bpy.context.scene
        script = getattr(args, "script", None)
        meta = {
            "pipeline": PIPELINE_VERSION,
            "asset": self.name,
            "category": self.category,
            "budget": self.budget,
            "anchors": ",".join(self.required_anchors),
            "animations": bool(self.animations),
            "nodePrefix": self.base_name,
            "source": config.relpath(script) if script else "",
        }
        render, hull = self.triangles()
        view_layer = bpy.context.view_layer
        layer_coll = _find_layer_collection(view_layer.layer_collection, self.collection.name)
        previous = view_layer.active_layer_collection
        with self._claim_names():
            scene["mysteria"] = meta
            view_layer.active_layer_collection = layer_coll
            try:
                bpy.ops.export_scene.gltf(
                    filepath=str(path),
                    check_existing=False,
                    export_format="GLB",
                    use_active_collection=True,
                    use_active_collection_with_nested=True,
                    use_selection=False,
                    use_visible=False,
                    use_renderable=False,
                    export_yup=True,
                    export_apply=True,
                    export_extras=True,
                    export_cameras=False,
                    export_lights=False,
                    export_animations=self.animations,
                    export_materials="EXPORT",
                    export_image_format=image_format,
                    export_texcoords=True,
                    export_normals=True,
                    export_tangents=False,
                    export_vertex_color="ACTIVE",
                    export_all_vertex_colors=True,
                    export_active_vertex_color_when_no_material=True,
                    export_attributes=False,
                    export_unused_images=False,
                    export_unused_textures=False,
                    export_draco_mesh_compression_enable=False,
                    export_meshopt_compression_enable=False,
                    export_use_gltfpack=False,
                    export_gpu_instances=False,
                    export_shared_accessors=False,
                    will_save_settings=False,
                )
            finally:
                del scene["mysteria"]
                view_layer.active_layer_collection = previous
        size = path.stat().st_size
        print(f"[asset] {self.name}: {config.relpath(path)}  {render} tris (budget {self.budget}), outline {hull}, {size / 1024:.1f} KiB")
        report = getattr(args, "report", None)
        if report:
            with open(report, "a", encoding="utf-8") as fh:
                fh.write(json.dumps({"glb": config.relpath(path), "asset": self.name, "category": self.category,
                                     "triangles": render, "outlineTriangles": hull, "budget": self.budget,
                                     "warnings": warnings, "errors": errors}) + "\n")
        return path


def _find_layer_collection(layer_coll, name):
    if layer_coll.collection.name == name:
        return layer_coll
    for child in layer_coll.children:
        found = _find_layer_collection(child, name)
        if found is not None:
            return found
    return None


def _materials(objs) -> list[bpy.types.Material]:
    seen: list = []
    for obj in objs:
        if obj.type != "MESH":
            continue
        for m in obj.data.materials:
            if m is not None and m not in seen:
                seen.append(m)
    return seen


def _base_image(mat: bpy.types.Material):
    if mat.node_tree is None:
        return None
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.image is not None and any(l.is_linked for l in node.outputs):
            return node.image
    return None


def _images(objs) -> dict:
    out: dict = {}
    for mat in _materials(objs):
        if mat.node_tree is None:
            continue
        for node in mat.node_tree.nodes:
            if node.type == "TEX_IMAGE" and node.image is not None and any(l.is_linked for l in node.outputs):
                out.setdefault(node.image, []).append(mat.name)
    return out
