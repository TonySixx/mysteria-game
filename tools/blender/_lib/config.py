"""Paths, budgets and material-slot names shared by every pipeline module.

The same data drives `tools/build-assets.mjs check`, so a script that passes the in-Blender
validation also passes `npm run assets:check` (unless the set file declares a tighter budget).
"""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

LIB_DIR = Path(__file__).resolve().parent
BLENDER_TOOLS_DIR = LIB_DIR.parent
REPO_ROOT = BLENDER_TOOLS_DIR.parents[1]
MODELS_DIR = REPO_ROOT / "src" / "assets" / "models"
SLOTS_TS = REPO_ROOT / "src" / "scene" / "materials" / "slots.ts"

#: `<asset>__<part>` / `<asset>__<part>__outline`. Asset names are kebab-case (`token`,
#: `token-shatter`, `sandbox-gem`), parts lower camel case (`frame`, `gemAttack`, `chunk07`).
ASSET_NAME_RE = re.compile(r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$")
PART_NAME_RE = re.compile(r"^[a-z][a-zA-Z0-9]*$")
ANCHOR_PREFIX = "anchor__"
OUTLINE_SUFFIX = "__outline"
LOD_SUFFIX_RE = re.compile(r"-lod[0-9]$")


@lru_cache(maxsize=1)
def budgets() -> dict:
    with open(LIB_DIR / "budgets.json", encoding="utf-8") as fh:
        return json.load(fh)


def category(name: str) -> dict:
    data = budgets()
    cats = data["categories"]
    if name not in cats:
        raise ValueError(f"unknown asset category '{name}' (known: {', '.join(sorted(cats))})")
    merged = dict(data["defaults"])
    merged.update(cats[name])
    return merged


@lru_cache(maxsize=1)
def material_slots() -> dict[str, dict]:
    """Allowed material slots `{name: {"family": ..., "map": ...}}` from
    `src/scene/materials/slots.ts` (WP-RENDER, the single source of truth): the string literals
    of its `SLOT_NAMES` array, families/map modes from `SLOT_SPECS`."""
    if not SLOTS_TS.exists():
        raise SystemExit(f"material slot list not found: {SLOTS_TS} (merge remake-2.0)")
    text = SLOTS_TS.read_text(encoding="utf-8")
    block = re.search(r"SLOT_NAMES\s*=\s*\[(.*?)\]", text, re.S)
    if block is None:
        raise SystemExit(f"{SLOTS_TS}: SLOT_NAMES array not found")
    names = re.findall(r"""['"](M_[A-Za-z0-9_]+)['"]""", block.group(1))
    specs = {m.group(1): {"family": m.group(2), "map": m.group(3)}
             for m in re.finditer(r"(M_[A-Za-z0-9_]+):\s*\{\s*family:\s*'(\w+)',\s*map:\s*'(\w+)'", text)}
    out = {}
    for name in names:
        spec = specs.get(name)
        if spec is None:
            for prefix, family, mode in (("M_Crystal_", "crystal", "ignored"), ("M_Emissive_", "emissive", "albedo")):
                if name.startswith(prefix):
                    spec = {"family": family, "map": mode}
        out[name] = spec or {"family": "surface", "map": "albedo"}
    return out


def normalize_slot_name(material_name: str) -> str:
    """Name the runtime resolves: Blender duplicate suffixes go (`M_Stone.001` -> `M_Stone`) and
    so do pipeline variant suffixes (`M_Frame.gold` -> `M_Frame`)."""
    return material_name.split(".", 1)[0].strip()


def is_slot_name(name: str) -> bool:
    return name in material_slots()


slot_base_name = normalize_slot_name


def relpath(path) -> str:
    try:
        return Path(path).resolve().relative_to(REPO_ROOT).as_posix()
    except ValueError:
        return Path(path).as_posix()
