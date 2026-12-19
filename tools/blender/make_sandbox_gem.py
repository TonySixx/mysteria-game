"""Pipeline check model `sandbox.gem` - and the worked example of docs/ASSETS.md.

A teal crystal hovering over a hexagonal moonstone plinth with a gold rim. Exercises every
step an asset script normally has: scene reset, bmesh builders, slot materials (+ extras),
vertex-colour shading accents and baked AO, a baked outline hull, an anchor, validation and
the GLB export. Output: src/assets/models/sandbox-gem.glb (registered as `sandbox.gem` in
src/scene/assets/sets/sandbox.ts, budget 200 triangles).

    npm run assets:build -- sandbox
    # or directly:
    blender -b --factory-startup --python-exit-code 1 -P tools/blender/make_sandbox_gem.py
"""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))  # set scripts use .parents[1]

from _lib import Asset, begin, colors, materials, mesh  # noqa: E402

args = begin(__file__)

# 1. Materials: one per slot (src/scene/materials/slots.ts). Colours are the style-bible sRGB
#    hex values; for 'albedo' slots (M_Stone) the colour is what the game shows, for 'detail'
#    slots (M_Gold) the palette colour wins, 'ignored' slots (M_Crystal_*) only use extras.
stone = materials.slot("M_Stone", "#C9CEDC", roughness=0.85)
gold = materials.slot("M_Gold", "#E8B64A", roughness=0.3, metallic=1.0)
crystal_mat = materials.slot("M_Crystal_Teal", "#2EE6D6", roughness=0.15, emissive="#2EE6D6",
                             emissive_strength=2.0, extras={"intensity": 1.4})

# 2. Geometry. Blender is Z-up; -Y (Blender's Front view) faces the player in the game.
plinth = mesh.cylinder("plinth", radius=0.55, height=0.28, segments=6, bevel=0.03, bevel_segments=1, top_scale=0.92)
rim = mesh.ring("rim", outer=0.53, inner=0.43, height=0.035, segments=6)
mesh.translate(rim, (0.0, 0.0, 0.28))
crystal = mesh.lathe("crystal", [(0.0, 0.30), (0.30, 0.70), (0.0, 1.36)], segments=6)
mesh.place(crystal, rotation_deg=(0.0, 0.0, 15.0))

# 3. Hand-painted shading: darker foot, lighter crown, then AO from the parts (incl. the table).
colors.gradient(plinth, bottom=(0.62, 0.62, 0.72), top=(1.0, 1.0, 1.0))
colors.gradient(rim, bottom=(0.85, 0.8, 0.75), top=(1.0, 1.0, 1.0))
colors.bake_ao([plinth, rim], occluders=[plinth, rim, crystal], samples=32, distance=0.3, strength=0.7)

# 4. Assemble: node names become sandbox-gem__plinth, sandbox-gem__rim, sandbox-gem__crystal,
#    the hull sandbox-gem__plinth__outline, the empty anchor__fx.
gem = Asset("sandbox-gem", category="sandbox")
gem.add("plinth", plinth, stone, outline=True)
gem.add("rim", rim, gold)
gem.add("crystal", crystal, crystal_mat)
gem.anchor("fx", (0.0, 0.0, 0.83))

# 5. Validate + export (fails the build on any naming/slot/budget/anchor error).
gem.export(args)
