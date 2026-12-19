"""Mysteria asset pipeline: shared helpers for headless Blender scripts (docs/ASSETS.md).

Scripts live in `tools/blender/<set>/make_<asset>.py` and start with::

    import sys, pathlib
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
    from _lib import *  # noqa: F401,F403  (Asset, begin, mesh, geo, materials, colors, uv, ...)

    args = begin(__file__)

Modules: `scene` (reset, args), `geo` (2D outlines/curves/profiles), `mesh` (modelling),
`materials` (M_* slots), `colors` (vertex colours, AO), `uv`, `bake` (Cycles texture bake),
`outline` (hulls), `lod`, `asset` (naming, anchors, validation, GLB export), `preview`
(contact-sheet renderer, run separately).
"""

from . import bake, colors, config, geo, lod, materials, mesh, outline, uv
from .asset import Asset, AssetError
from .materials import hex_color, slot
from .scene import begin, reset

__all__ = [
    "Asset",
    "AssetError",
    "bake",
    "begin",
    "colors",
    "config",
    "geo",
    "hex_color",
    "lod",
    "materials",
    "mesh",
    "outline",
    "reset",
    "slot",
    "uv",
]
