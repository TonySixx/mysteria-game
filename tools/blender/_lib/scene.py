"""Command line, scene reset and unit setup for headless asset scripts.

Every `make_*.py` starts with::

    args = begin(__file__)

which parses the arguments after `--`, wipes Blender to an empty factory scene and sets
metric units (1 Blender metre = 1 world unit). Blender is Z-up; the exporter converts to the
game's Y-up (Blender -Y, the "Front" view side, becomes the game's +Z = toward the player).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import bpy

from . import config


def _script_argv() -> list[str]:
    argv = sys.argv
    return argv[argv.index("--") + 1:] if "--" in argv else []


def default_out_dir(script_file: str) -> Path:
    """`tools/blender/<set>/make_x.py` -> `src/assets/models/<set>/`."""
    script = Path(script_file).resolve()
    if script.parent == config.BLENDER_TOOLS_DIR:
        return config.MODELS_DIR
    return config.MODELS_DIR / script.parent.name


def parse_args(script_file: str, extra=None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog=Path(script_file).name, description="Mysteria asset script")
    parser.add_argument("--out", type=Path, default=default_out_dir(script_file), help="output directory for GLBs")
    parser.add_argument("--report", type=Path, default=None, help="append one JSON line per exported GLB")
    parser.add_argument("--only", action="append", default=None, help="export only these asset names (repeatable)")
    parser.add_argument("--keep-going", action="store_true", help="export even if validation finds errors")
    if extra is not None:
        extra(parser)
    args = parser.parse_args(_script_argv())
    args.script = Path(script_file).resolve()
    return args


def reset() -> None:
    """Empty factory scene with metric units. Deterministic starting point for every build."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    units = scene.unit_settings
    units.system = "METRIC"
    units.scale_length = 1.0
    units.length_unit = "METERS"
    scene.frame_start = 1
    scene.frame_current = 1
    scene.render.fps = 30


def begin(script_file: str, extra=None) -> argparse.Namespace:
    """Parse args, reset the scene. Returns the args (`args.out`, `args.report`, ...)."""
    args = parse_args(script_file, extra)
    reset()
    args.out.mkdir(parents=True, exist_ok=True)
    return args


def collection(name: str) -> bpy.types.Collection:
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    return coll


def link(obj: bpy.types.Object, coll: bpy.types.Collection | None = None) -> bpy.types.Object:
    """Links `obj` to exactly one collection (the scene root when `coll` is None)."""
    target = coll or bpy.context.scene.collection
    for c in list(obj.users_collection):
        if c != target:
            c.objects.unlink(obj)
    if obj.name not in target.objects:
        target.objects.link(obj)
    return obj
