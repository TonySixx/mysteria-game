# Mysteria 2.0 — 3D assets: Blender → GLB pipeline

Owner: WP-ASSET-PIPELINE (`tools/build-assets.mjs`, `tools/blender/_lib/**`,
`tools/blender/make_sandbox_gem.py`, `src/dev/models/**`, this file). Binding background:
ARCHITECTURE §6 (rendering, materials) and §9 (assets). Material slots:
`src/scene/materials/slots.ts` (WP-RENDER) is the single source of truth for slot names and
for how each slot uses your colours.

Every model in the game is the output of a Python script run headless by Blender 5.2. Nobody
exports by hand; the GLBs in `src/assets/models/` are build products and are committed.

## 1. Quick start (what an art team runs)

```bash
# 1. build your set: runs every tools/blender/<set>/make_*.py headless, then checks the outputs
npm run assets:build -- pieces
npm run assets:build -- pieces --only make_token          # one script
npm run assets:build -- pieces --preview                  # + a contact-sheet PNG per GLB

# 2. look at a model without the game (prints the PNG path; open it)
npm run assets:preview -- src/assets/models/pieces/token.glb
npm run assets:preview -- pieces --out D:/git/mysteria/remake-design/artgen/pieces/previews

# 3. validate (budgets, names, slots, anchors, hulls, embedded textures)
npm run assets:check
npm run assets:check -- pieces

# 4. look at it IN THE GAME - the look that counts. Register the model in
#    src/scene/assets/sets/<set>.ts, start your worktree's dev server, screenshot the viewer:
npx vite --port <yourPort> --strictPort
npm run shot -- "http://localhost:<yourPort>/?v2=1&dev=models&model=pieces.token" shots/token.png --wait 3000
npm run shot -- "http://localhost:<yourPort>/?v2=1&dev=models&model=pieces.token" shots/token-phone.png --viewport 844x390 --wait 3000
```

Then view the PNGs and compare them with `remake-design/references/C/*.png`. `npm run shot --
--help` and docs/DEV.md §5 explain the screenshot tool (headless Chromium on the real GPU;
first time: `npx playwright install chromium`).

Blender is found through `BLENDER_PATH`, else
`C:\Program Files\Blender Foundation\Blender 5.2\blender.exe`, else `blender` on `PATH`. A
single script can be run directly (that is all the build does):

```bash
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" -b --factory-startup --python-exit-code 1 \
  -P tools/blender/pieces/make_token.py -- [--out <dir>] [--only <asset>] [--keep-going]
```

Never use the interactive Blender MCP session or paid generators (TEAM-RULES §5). Library
self-test (builds sample assets twice, requires byte-identical output, runs the checks):
`node tools/build-assets.mjs selftest`.

## 2. Folders, sets and outputs

| Path | What | Owner |
|---|---|---|
| `tools/blender/_lib/` | shared bpy library, budgets, preview renderer, GLB checker | WP-ASSET-PIPELINE |
| `tools/blender/<set>/make_<asset>.py` | sources of the set's GLBs (one script may export several) | the set's WP |
| `src/assets/models/<set>/<asset>.glb` | build output, committed | the set's WP (through its scripts) |
| `src/scene/assets/sets/<set>.ts` | `models: ModelDef[]` registration (id, url, triangles) | the set's WP |
| `tools/blender/make_sandbox_gem.py` → `src/assets/models/sandbox-gem.glb` | worked example / pipeline check (set `sandbox`) | WP-ASSET-PIPELINE |

Sets: `board` (WP-ASSET-BATTLEFIELD), `pieces` (WP-ASSET-PIECES), `cardbacks`
(WP-ASSET-CARDBACKS), `menu` and `pack` (WP-ASSET-MENU-PACK), `sandbox`. A set exists as soon
as `tools/blender/<set>/` contains a `make_*.py`. After a full set build the tool warns about
GLBs in the set folder that no script produced (stale files: delete them). Keep painted source
textures a script needs inside the set folder (`tools/blender/<set>/textures/`) so the build
is reproducible from the repo.

## 3. Script skeleton

```python
"""make_token.py - unit token seal (frame, art window, stat gems). Budget 3k tris."""
import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))  # tools/blender

from _lib import Asset, begin, colors, geo, materials, mesh, uv  # noqa: E402

args = begin(__file__)          # parses args after `--`, empty factory scene, metric units
# ... build meshes with the library (section 8) ...
token = Asset("token", category="token")        # kebab-case asset name -> token.glb
token.add("frame", frame, "M_Frame", outline=True)
token.add("art", art_disc, "M_Art")
token.anchor("attackGem", (-0.55, -0.55, 0.3))
# ... the other required anchors ...
token.export(args)              # validates, writes <out>/token.glb, fails the build on errors
```

`begin()` resets Blender completely, so a script never depends on what ran before it.
**Determinism:** seed all randomness (`random.Random(seed)`, `mesh.rock(seed=…)`,
`mesh.crystal(seed=…)`), never read the clock or list directories for content, avoid viewport
operators (the library is bmesh/data based; `uv.smart`, `uv.lightmap` and `bake` use
operators that are deterministic). Same script → byte-identical GLB (verified by `selftest` on
Blender 5.2.1, including a baked WebP texture).
Some bmesh operators (`bisect_plane`, `holes_fill`, `remove_doubles`, …) return elements in an
order that depends on memory addresses, so the same triangles can come out permuted between
runs. The library fixes this for you: `mesh.object_from_bmesh`, the outline hulls and
`Asset.export` (every mesh part) put vertices and faces in `mesh.canonical_order` (by rounded
position, normal, material and centroid). Building your own mesh from a BMesh? Go through
`mesh.object_from_bmesh`, or call `mesh.canonical_order(bm)` before `bm.to_mesh`. The
`selftest-chipped` sample in `selftest` guards this.

## 4. Units, axes, pivots

- **1 Blender metre = 1 world unit.** A unit token is 1.6 across, a card 1.5 × 2.1 × 0.03
  (ARCHITECTURE §6.1, `src/scene/layout/dimensions.ts` - read the numbers there).
- Model in Blender's **Z-up**; the exporter writes the game's **Y-up**:

  | Blender | Game (three.js) | Meaning in a match |
  |---|---|---|
  | +X | +X | player's right |
  | +Z (up) | +Y (up) | up from the table |
  | **−Y** (Front view, numpad 1) | **+Z** | toward the player / camera |
  | +Y | −Z | toward the opponent |

  The side of a model that faces the player faces Blender **−Y** (what Front view shows). A
  picture lying on the table reads upright for the player when its top points to Blender +Y
  (`uv.planar(obj, "Z", …)` maps it that way).
- **Pivot** (the GLB origin): tokens, heroes, props and crystals stand on `z = 0` centred on
  X/Y (`pivot: base`); cards and card backs are centred (`pivot: center`); board, menu scene,
  pack and VFX meshes are not checked (`pivot: any`). `mesh.drop_to_base(objs)` fixes a group.
- `Asset.add` bakes transforms into the meshes: nodes export with identity transforms, except
  anchors and parts added with `keep_transform=True` (parts that animate around their own
  pivot, e.g. pack cover halves). Negative scale is an error.

## 5. Naming

| Thing | Rule | Example |
|---|---|---|
| asset / file | kebab-case, file = `<asset>.glb` | `token`, `token-shatter`, `token-legendary` |
| mesh node | `<prefix>__<part>`, part lowerCamel | `token__frame`, `token__gemAttack` |
| outline hull | `<prefix>__<part>__outline`, no material | `token__frame__outline` |
| anchor | empty `anchor__<name>`, lowerCamel | `anchor__attackGem`, `anchor__fx` |
| LOD | separate asset `<asset>-lod1`; the `-lodN` suffix is dropped from the prefix, so lod1 has **the same node names as lod0** | `board-lod1.glb` containing `board__slabs` |
| model id (runtime) | `<set>.<name>` in the set file | `pieces.token`, `board.arena.lod1` |

The node `<prefix>` is the asset name by default (minus `-lodN`). **Variants of one object**
(one token GLB per rarity, one card GLB per rarity × type) pass a shared prefix so consumers
find the same part names in every file:

```python
Asset("token-legendary", "token", node_prefix="token")   # token-legendary.glb with token__frame, token__art, ...
Asset("card-spell-epic", "card", node_prefix="card")     # card-spell-epic.glb with card__back, card__art, ...
```

The prefix is stored in the GLB (`nodePrefix` in the pipeline metadata) and `assets:check`
validates node names against it.

`Asset.add(part, obj, …)` and `Asset.anchor(name, …)` produce the names; you never type the
prefixes. Several assets may live in one script (nine card backs, rarity variants, lod0 +
lod1): export names are claimed only while each asset is exported, so `token__frame`,
`anchor__fx` or `M_Frame` can exist in many assets of one Blender session.

**Required anchors** come from the category (`token`: `attackGem`, `healthGem`, `art`, `fx`)
plus whatever you pass `Asset(..., anchors=[...])`. Board, VFX and HUD code read them through
`useModel(id)` (`anchors`). Add an anchor wherever code needs a point on your model: gem
centres for numbers, the art centre, the FX origin, where an aim arrow starts.

## 6. Material slots

Every material is one **slot** from `SLOT_NAMES` in `src/scene/materials/slots.ts`: `M_Stone`,
`M_Rock`, `M_Enamel`, `M_Parchment`, `M_Leather`, `M_Cloth`, `M_Foliage`, `M_Toon`, `M_Unlit`,
`M_Frame`, `M_Gold`, `M_Silver`, `M_Metal`, `M_Gem_Attack`, `M_Gem_Health`, `M_Gem_Mana`,
`M_Gem_Rarity`, `M_Crystal_<Color>`, `M_Emissive_<Color>`, `M_Ley_Self`, `M_Ley_Opponent`,
`M_Glass`, `M_Holo`, `M_Glow`, `M_Shadow`, `M_Art`, `M_CardBack` (`<Color>` = Teal, Magenta,
Violet, Cyan, Blue, Gold, Amber, Ruby, Green, White, Self, Opponent). Read the `look` line of a
slot in `SLOT_SPECS` before choosing it. The runtime **replaces the shader** with the slot's
stylised material; what survives from Blender depends on the slot's `map` mode:

| `map` | Slots | What Blender contributes |
|---|---|---|
| `albedo` | Stone, Rock, Enamel, Parchment, Leather, Cloth, Foliage, Toon, Unlit, Glow, Shadow, Emissive_*, CardBack | base texture × base colour **is** the surface colour (palette colour if neither is set) |
| `detail` | Frame, Gold, Silver, Metal, Holo | the palette colour is used; a base texture **multiplies** it → author those textures **greyscale** (engraving, grain, wear) |
| `ignored` | Gem_*, Crystal_*, Ley_*, Glass, Art | nothing: colour and texture are ignored (a texture there is wasted bytes - warning) |

- `COLOR_0` (vertex colour layer `Col`) always multiplies; `COLOR_1` (layer `Emissive`) is the
  emissive mask (white = glows).
- `M_Frame` is recoloured by rarity at runtime and gets the owner rim: use it for the
  rarity-dependent gilding of tokens, cards and hero medallions; `M_Gold` for gold that does
  not depend on rarity.
- `M_Ley_*` flows along **UV0.u** (u = 0 at the source): unwrap ley-line grooves as strips.
- `M_Art` faces need UV0 that maps the art window to 0..1 (`uv.planar(..., bounds=window)`);
  the runtime puts the card art there with a circular mask and `getCardArtFocus` offsets.
- **Knobs** (glTF material extras, all optional): `intensity` (emissive/glow/ley/crystal
  brightness, clamped to 4), `pulse` (0..1), `speed`, `shine` (metals, 0..1):
  `materials.slot("M_Emissive_Teal", extras={"intensity": 1.5, "pulse": 0.2})`.
- One material per slot per asset. To give different assets different looks of one slot in a
  single script, use Blender variants `M_Frame.gold`, `M_Frame.silver`: the exporter writes
  the bare slot name.
- Unknown names fail (`materials.slot` raises, `assets:check` rejects). Need a slot that does
  not exist? Ask WP-RENDER through the orchestrator.

## 7. Vertex colours, UVs, textures

- **Vertex colours** (linear RGB; `materials.hex_color("#RRGGBB")` converts style-bible sRGB):
  `colors.gradient` (darker foot, lighter crown), `colors.paint` (any function of world
  position/normal), `colors.bake_ao` (deterministic ray-cast AO into COLOR_0; the table plane
  counts as an occluder), `colors.emissive_mask` (COLOR_1). Keep COLOR_0 light: it only darkens.
- **UVs**: UV0 `UVMap` (albedo, art window, ley flow), UV1 `UVMap.ao` (lightmap/AO texture).
  `uv.planar` (art windows, decals), `uv.box` (tiling stone), `uv.cylindrical`, `uv.smart`
  (bake targets), `uv.lightmap` (UV1).
- **Textures** are embedded in the GLB (never external files), PNG or WebP
  (`asset.export(args, image_format="WEBP")` writes `EXT_texture_webp`, which three.js reads).
  Max 1024 px (board/menu 2048, `board-lod1` 1024). Sources: `bake.bake_texture` (Cycles CPU,
  fixed seed: procedural shading or painted light baked into a texture) or painted images
  loaded with `materials.load_image(path)`. GPT-image prompts and raw outputs live under
  `D:\git\mysteria\remake-design\artgen\<name>\` (TEAM-RULES §5); copy the final image into
  `tools/blender/<set>/textures/` so the script builds from the repo alone.
- No Draco, meshopt, KTX2/Basis or mesh quantization in v1 (no decoder may be fetched).

## 8. Library reference (`tools/blender/_lib`)

| Module | Functions |
|---|---|
| `scene` | `begin(__file__)`, `reset()`, `collection(name)`, `link(obj, coll)` |
| `geo` (pure Python, 2D) | `circle_points`, `arc_points`, `star_points`, `rounded_rect_points`, `bezier2d`, `bezier_path`, `spiral_points`, `resample`, `stroke_outline`, `transform2d`, `mirror_x`, `profile_round_bevel`, `ensure_ccw`, `signed_area` |
| `mesh` (bmesh builders) | `box`/`slab` (bevelled), `extrude_polygon` (any outline, tapered top), `cylinder`, `rounded_rect` (cards), `lathe` (profiles, poles, twisted rings), `ring`, `torus`, `gem` (faceted brilliant), `cabochon`, `crystal` (seeded jitter), `rock` (seeded noise), `sweep` (profile along a path, mitred corners: frame mouldings), `tube`, `filigree` (raised ornament strokes from 2D curves), `curve_to_mesh`, `join`, `radial_array`, `mirror`, `boolean` (exact), `bevel_modifier`, `subdivide`, `displace_noise`, `place`, `apply_transform`, `translate`, `bounds`, `drop_to_base`, `shade_flat`, `shade_smooth(angle)`, `apply_modifiers`, `duplicate`, `remove`, `triangles` |
| `materials` | `slot(name, color, *, roughness, metallic, emissive, emissive_strength, alpha, texture, double_sided, extras)`, `hex_color`, `set_base_texture`, `load_image`, `assign(obj, *mats, faces_fn)` |
| `colors` | `layer`, `paint`, `gradient`, `emissive_mask`, `bake_ao` |
| `uv` | `planar`, `box`, `cylindrical`, `smart`, `lightmap`, `bounds_of` |
| `bake` | `bake_texture(objs, name, size, bake_type)` (`DIFFUSE`, `COMBINED`, `AO`, `EMIT`, `NORMAL`), `set_occlusion_texture` |
| `outline` | `hull(obj, decimate)` (normally through `Asset.add(..., outline=True)`) |
| `lod` | `decimate(obj, ratio, planar_deg)`, `copies(objs, ratio)` |
| `asset` | `Asset(name, category, triangles=, anchors=, animations=, node_prefix=)`, `.add`, `.anchor`, `.validate`, `.triangles`, `.export(args, image_format)` |
| `preview.py` | contact-sheet renderer (run by `assets:preview`) |
| `glb.mjs` | GLB reader and the rules of `assets:check` |
| `selftest.py` | exercises every helper (run by `node tools/build-assets.mjs selftest`) |

Every function has a docstring with units and conventions; read `mesh.py` once.

## 9. Outline hulls (contract with the runtime outline pass)

Inverted-hull outlines (ARCHITECTURE §6.6) are drawn only where the GLB ships a hull. The
runtime pushes each hull vertex along its **normal** by a constant width in clip space (a fixed
pixel width at any distance). A plain duplicate of a hard-edged toon mesh would tear open at
every sharp edge, because its corners carry several normals. The contract:

- `asset.add("frame", obj, "M_Frame", outline=True)` adds `token__frame__outline`: the part's
  surface with vertices **welded** (1e-4 m) and **one averaged (smooth) normal per vertex**
  across hard edges, no UVs, no vertex colours, **no material**.
- The runtime (`applySlotMaterials`, WP-RENDER) gives every `__outline` node the outline
  material in the colour of the part's slot (`SLOT_SPECS[slot].outline`); it needs nothing but
  `POSITION` and `NORMAL`.
- `assets:check` **fails** a hull that has a material, lacks `NORMAL`, has no matching part, or
  carries more than one normal at any position (split normals = cracks). The in-Blender
  validation also rejects flat faces or sharp edges on a hull.
- Use hulls on chunky silhouettes only: token frame and base, hero medallion, cards, props.
  Never on art planes, gem text or the board. `outline_decimate=0.5` halves a dense hull (only
  the silhouette matters). Hull triangles are reported separately and may not exceed the
  asset's render triangles.

## 10. Budgets and checks

Categories live in `tools/blender/_lib/budgets.json` (read by the in-Blender validation and by
`assets:check`). The effective budget is the smallest of: the category, `Asset(triangles=…)`,
and the `triangles` you declare for the model in `src/scene/assets/sets/<set>.ts`.

| Category | Triangles | Pivot | Max texture | Source |
|---|---|---|---|---|
| `token` | 3,000; anchors attackGem, healthGem, art, fx | base | 1024 | ARCHITECTURE §9 |
| `token-shatter` | 4,000; 12–20 chunks | base | 1024 | §9 |
| `hero` | 8,000 | base | 1024 | §9 |
| `card` | 1,500 | center | 1024 | §9 |
| `cardback` | 1,000 | center | 1024 | §9 |
| `board` / `board-lod1` | 60,000 / 25,000 | any | 2048 / 1024 | §9 |
| `menu` | 120,000 | any | 2048 | §9 |
| `pack` | 5,000 | any | 1024 | §9 |
| `end-turn` | 2,000 | base | 1024 | §9 |
| `mana-crystal` | 300 | base | 1024 | §9 |
| `hero-power`, `prop` | 3,000 | base | 1024 | pipeline default |
| `overlay` (taunt wall, frozen shell) | 2,000 | base | 1024 | pipeline default |
| `env-piece` | 20,000 | any | 2048 | pipeline default |
| `vfx` | 1,500 | any | 1024 | pipeline default |
| `sandbox` | 200 | base | 1024 | pipeline |

Triangles exclude outline hulls. A file above the category's size guideline (1 MiB; board and
menu 8 MiB; env pieces and `board-lod1` 4 MiB) is a warning. No category fits your model? Ask
WP-ASSET-PIPELINE.

`assets:check` **fails** on: a GLB without pipeline metadata (hand export) or whose source
script is gone; file or node names off the rules (node prefix from the metadata); duplicate
node names; empties that are not anchors; anchors with meshes; missing required anchors;
materials that are not slots, or a slot used twice; parts without material; hull violations
(section 9); `M_Art` without UV0; external or data-URI images/buffers; textures above the
limit; Draco/meshopt/Basis/quantization; point/line primitives; negative scale; triangles over
budget; wrong chunk count; pivot off (`base`: min y ≠ 0; `center`: centre ≠ origin). It
**warns** on: a texture on an `ignored` slot, unknown material extras, COLOR_2+, an off-centre
base pivot, the size guideline, extensions not on the allowed list, models not registered in a
set file yet, a set entry without `triangles`.

Report columns: GLB, category, triangles/budget, outline triangles, materials, texture sizes,
KiB, bounding box (width × height × depth in metres, y range), status.

## 11. Register and check in the game

```ts
// src/scene/assets/sets/pieces.ts (owned by WP-ASSET-PIECES)
import type { ModelDef } from '../modelRegistry';
import token from '../../../assets/models/pieces/token.glb';

export const models: ModelDef[] = [{ id: 'pieces.token', url: token, triangles: 2600, preload: true }];
```

The registry picks the file up by glob. `useModel(id)` (WP-RENDER) returns the prepared
instance with slot materials, outlines and anchors. The dev model viewer `?v2=1&dev=models`
(`src/dev/models/`) lists every registered model and renders the selected one under the match
lights on a board-stone disc (lowered to the model's base for centre-pivot models), showing
the GLB metadata, triangles against the budget, outline hulls, materials (non-slot names in
red) and anchors. URL options:

| Option | Values |
| --- | --- |
| `model` | a registered id, e.g. `pieces.token.epic` |
| `view` | `orbit` (default), `front`, `game` (match camera), `top` |
| `mode` | `toon` (panel: "runtime", default): the game's own materials via WP-RENDER `applySlotMaterials` (Arcane slots, art material, outline); `gltf`: materials as exported |
| `rarity` | `auto` (from the id/asset name), `none`, `common` … `legendary`: colours `M_Gem_Rarity` (`M_Frame` stays gold) |
| `side` | `self`, `opponent`: owner rim colour |
| `art` | card key or asset name for the art window, e.g. `battleMage` (default `fireElemental`), with its round-window focus |
| `outlines`, `anchors`, `wire`, `spin` | `0` / `1` |
| `ui` | `0` hides the panel (clean screenshots) |

```bash
npm run shot -- "http://localhost:3119/?v2=1&dev=models&model=pieces.card.rare.spell&view=front" out.png --wait-for "[data-testid=models-status]" --wait 4000
```

Screenshot it at 1920×1080 and a phone viewport (`--viewport 844x390`) and compare with
`remake-design/references/C/battlefield.png` / `menu.png` / `pack-opening.png`: that in-game
look, not the Blender preview, is what the owner judges.

## 12. Worked example: `tools/blender/make_sandbox_gem.py`

The pipeline check model is the complete example (60 lines; read it):

1. `args = begin(__file__)` - clean scene.
2. Materials from slots: `M_Stone` (albedo - the moonstone colour is what the game shows),
   `M_Gold` (detail - the palette gold wins), `M_Crystal_Teal` (colour ignored; `extras`
   intensity 1.4).
3. Geometry: `mesh.cylinder(segments=6, bevel=0.03, top_scale=0.92)` hexagonal plinth,
   `mesh.ring(...)` gold rim moved onto it, `mesh.lathe([(0, 0.30), (0.30, 0.70), (0, 1.36)], 6)`
   crystal turned 15°.
4. Hand-painted shading: `colors.gradient` on plinth and rim, then `colors.bake_ao` with the
   crystal as an extra occluder.
5. `Asset("sandbox-gem", category="sandbox")`, `.add("plinth", plinth, stone, outline=True)`,
   `.add("rim", …)`, `.add("crystal", …)`, `.anchor("fx", (0, 0, 0.83))`.
6. `.export(args)`.

```text
$ npm run assets:build -- sandbox --preview
assets:build: 1 script(s) with C:\Program Files\Blender Foundation\Blender 5.2\blender.exe, 4 job(s)
[sandbox/make_sandbox_gem.py] ok in 3.9s
    [asset] sandbox-gem: src/assets/models/sandbox-gem.glb  104 tris (budget 200), outline 44, 11.2 KiB
assets:build: 1/1 script(s) ok in 3.9s
[preview] C:\Users\<you>\AppData\Local\Temp\mysteria-asset-previews\sandbox\sandbox-gem.png

GLB                                category  tris/budget  outline  mats  tex px  KiB   bbox w x h x d (m)             status
---------------------------------  --------  -----------  -------  ----  ------  ----  -----------------------------  ------
src/assets/models/sandbox-gem.glb  sandbox   104/200      44       3     -       11.2  0.94x1.36x1.09 (y 0.00..1.36)  ok
```

What the GLB contains: nodes `anchor__fx`, `sandbox-gem__crystal`, `sandbox-gem__plinth`,
`sandbox-gem__plinth__outline` (welded, averaged normals, no material), `sandbox-gem__rim`;
materials `M_Crystal_Teal` (extras `{intensity: 1.4}`), `M_Stone`, `M_Gold`; `COLOR_0` on
plinth and rim; scene extras `mysteria {pipeline, asset, category, budget, anchors,
animations, nodePrefix, source}` (provenance for the check). It is registered as `sandbox.gem`
(`src/scene/assets/sets/sandbox.ts`) and shown at `?v2=1&dev=models&model=sandbox.gem`.

## 13. Card art variants and round-window focus (WP-CARDART)

Card art is 2D, not a Blender asset, but it ships next to the models:

- `node tools/cardart/sync.mjs` copies the owner-approved upscaled art from
  `remake-design/staging/card-art/{512,1024}/*.webp` (with `manifest.json`) into
  `src/assets/images/card-art/{512,1024}/` (byte-exact, stale files removed; masters are not
  shipped). `--check` only reports and exits 1 when the client is out of date. The legacy files
  in `src/assets/images/` stay untouched and are the 256 variant.
- Runtime: `getCardArtUrl(key, 256 | 512 | 1024)` in `src/lib/cardAssets.ts` (no size = legacy
  lookup), plus `getHeroPortraitUrl(heroImage, size)`, `getHeroPowerIconUrl`, `getPackImageUrl`,
  `getCardBackUrl`, `pickCardArtSize(devicePixels)` and `getCardArtUrlOrPlaceholder` (unknown
  key → visible placeholder + one warning). Only URL strings are bundled (≈ 21 KB raw / 5 KB
  gzip in the lazy 3D chunk); each image is fetched when its URL is loaded.
- Round windows (tokens, hero medallion, power buttons) crop the square art to a circle.
  `getCardArtFocus(key)` / `getHeroPortraitFocus(heroImage)` in `src/lib/cardArtFocus.ts`
  return `{ x, y, scale }` in texture UV (y up) for the art shader. The table stores image
  coordinates (y down) and has a reviewed entry for every art; a test fails for new art without
  one. Choose values on the review sheet and check the result on the QA sheet:

```bash
python tools/cardart/qa_sheet.py --mode review [--only earth-golem,zoxus]   # window, safe circle, gem zones, 0.1 grid
python tools/cardart/qa_sheet.py                                            # full art + token as the shader draws it
```

Sheets go to `remake-design/qa/cardart/` (`--out` to change). Keep heads inside the white
"safe" circle (86 % of the radius, inside the rim bevel) and clear of the gem zones.

## 14. Troubleshooting

| Symptom | Fix |
|---|---|
| `material 'X' is not a material slot` | use a `SLOT_NAMES` entry (section 6) |
| `required anchor 'anchor__fx' missing` | `asset.anchor("fx", (x, y, z))` |
| `pivot: should stand on y = 0` | `mesh.drop_to_base(parts)` before `add()` |
| `N triangles > budget` | fewer `segments` / `bevel_segments`, `lod.decimate`, delete hidden faces |
| `outline hull … split normals` | build hulls with `Asset.add(..., outline=True)`, never by duplicating a part |
| `outline hulls have more triangles than the parts` | `outline_decimate=0.5`, or hull only the frame |
| `node 'x' expected <prefix>__<part>` | name parts through `Asset.add`; variants need the same `node_prefix` |
| `no pipeline metadata` | the GLB was exported by hand: build it with `Asset.export` |
| `source script '…' does not exist` | the script was renamed or deleted: rebuild, or delete the GLB |
| Blender not found | set `BLENDER_PATH` |
| a script fails only inside the build | `npm run assets:build -- <set> --only make_x --verbose` |
| need to inspect an export despite errors | `-- --keep-going` on a direct Blender run (never commit that GLB) |
