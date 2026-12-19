# Materials (WP-RENDER)

The runtime look of every 3D object: the stylised Arcane material, slot materials for GLBs,
outlines, card art, glows and shadows. Look at them live in the render lab:
`?v2=1&dev=render&view=gallery` (every slot) and `?v2=1&dev=render` (battlefield test scene at
the match camera). Screenshot with `npm run shot` at 1920×1080.

## Using a GLB

```tsx
const token = useModel('pieces.token.rare', { side: 'self', rarity: 'rare' });
setArtTexture(token.art[0].material, useCardArt(card.image));   // M_Art windows
<primitive object={token.scene} />                              // slot materials + outlines
token.anchors.attackGem                                         // anchor__attackGem
```

`useModel(id, opts)` (scene/assets) returns this use's own prepared copy: `scene`, `nodes` (by
glTF name), `anchors` (`anchor__x` → `x`), `art` (meshes with their own art material),
`hulls`, `animations`, and `gltf` (the loader's shared raw result — never mutate it).
Options: `side` (owner rim), `rarity` (rarity gem colour), `frameByRarity` (frame too), `artShape`
(`circle` | `roundRect` | `rect`), `artAspect`, `outlines` (default: quality tier),
`outlineThickness`. Outside React: `prepareModelInstance(gltf, opts)` +
`disposeModelInstance(instance)`; on any object tree: `applySlotMaterials(root, opts)`.

## Slots (contract with Blender: docs/ASSETS.md §6, names in `slots.ts`)

| Family | Slots | Runtime look | Inputs used |
|---|---|---|---|
| surface | Stone, Rock, Enamel, Parchment, Leather, Cloth, Foliage, Toon | 3-band toon ramp; shadow and lit bands are hue-shifted palette tints of the albedo | albedo = Blender texture × colour, palette colour when neither is set; COLOR_0 multiplies |
| metal | Frame, Gold, Silver, Metal | toon ramp + painted highlight streak + key glint | palette colour (Frame: gold for every rarity, as in the reference; `frameByRarity: true` recolours it — common/uncommon silver, rare sapphire, epic amethyst, legendary sun gold); texture multiplies (greyscale detail); knob `shine` |
| gem | Gem_Attack, Gem_Health, Gem_Mana, Gem_Rarity | faceted (flat-shaded), glowing core, coloured fresnel edge, sparkle | palette only (Gem_Rarity: rarity); knob `intensity` = core glow |
| crystal | Crystal_<Color> | fake refraction, pale fresnel rim, blooming core | palette only; `_Self`/`_Opponent` follow the live side palette (colour-blind setting) |
| emissive | Emissive_<Color> | glowing accent ×2 (blooms), slow pulse | COLOR_1 masks the glow; a Blender texture is both albedo and glow mask; knobs `intensity`, `pulse`, `speed` |
| ley | Ley_Self, Ley_Opponent | side-coloured energy flowing along UV0.u, brighter on the side's turn | UV0 (u = 0 at the source); knobs `intensity`, `speed` |
| glass | Glass | translucent, bright fresnel edge | Blender base colour (moonstone when not set) |
| holo | Holo | iridescent bands sweeping with view angle and time | texture multiplies; knob `intensity` |
| glow | Glow | additive light card (blooms on medium/high, is the glow on low) | Blender colour × texture alpha (radial falloff when no texture) |
| shadow | Shadow | soft blob darkening toward Void Indigo | texture alpha (radial falloff when no texture) |
| unlit | Unlit | painted, no light | Blender colour × texture × COLOR_0 |
| art | Art | card illustration, unlit, never tone-mapped or graded, circle / rounded-rect mask, focus, vignette, bevel | UV0 maps the window to 0..1 in the glTF convention (export as usual: v = 0 at the image's top edge, i.e. the far side of a token/hero, the top of a card); texture set at runtime (`setArtTexture`) |
| cardBack | CardBack | placeholder (flat Deep Violet or the Blender texture); real backs come from `src/scene/cardBacks` | — |

Knobs are glTF material extras (Blender custom properties): `intensity` (0–4), `pulse` (0–1),
`speed` (0–8), `shine` (0–1). Unknown slot names render as `M_Toon` with a warning.

## Lighting

There are no three.js lights in the look. Every Arcane material reads the shared stage uniforms
(`stage.ts`) written by `<StageLights>` (mounted by `CanvasHost`): warm key from the upper front,
violet/indigo fill, teal rim from the player's side, magenta rim from the opponent's, the clock,
the drawing-buffer size and the side palette (colour-blind aware, live). Presets: `match`,
`showcase`. Adding a `<directionalLight>` changes nothing.

## Brightness rules (ARCHITECTURE §6.7)

Lit surfaces and art stay ≤ 1; emissive accents are authored at 1.5–4 and are the only thing
above the bloom threshold (1.0). The tone curve (`../post/toneCurve.ts`) is the identity up to
0.88 and compresses above, hue-preserving, on every tier. Art and text are never tone-mapped.

## Art orientation (one convention)

Art parts of GLBs use glTF UV0 as Blender exports it (paint the art upright in Blender's UV
editor). Runtime textures (art cache, video, canvas) keep three's default `flipY = true`. The art
material reconciles the two (`uvOrigin: 'gltf'`, set by `materialForSlot('M_Art')` and
`applySlotMaterials`), so art shows upright. Code-built geometry (three's `CircleGeometry`,
`PlaneGeometry`) uses `createArtMaterial` with the default `uvOrigin: 'three'`. Nobody flips
geometry or textures for art. Checked by `artOrientation.test.ts` against the real
`pieces.token` / `pieces.hero` / `pieces.card` GLBs.

## Frame pipeline (both paths)

- **medium / high:** the scene renders into a HalfFloat, linear render target (`PostFX`; while the
  composer is mounted the renderer's tone mapping is `NoToneMapping`) → bloom (threshold 1.0) and
  the Arcane grade (tone curve + vignette; pixels with alpha 0 = card art are skipped) → SMAA →
  sRGB on screen.
- **low:** no composer. The renderer draws straight to the sRGB canvas; each material applies
  `CustomToneMapping` (= the same Arcane curve) and the sRGB encode itself.

## How to author a custom shader (VFX, card backs, rune rings, backdrops)

One recipe is correct on both paths, because three decides per draw what the two closing
chunks do: into the composer's linear target they are no-ops (the grade tone-maps later), onto
the canvas (low tier) they apply the curve and the sRGB encode.

1. `ShaderMaterial` (not `RawShaderMaterial`), `toneMapped: true` (the default). Only art, text
   and UI use `toneMapped: false`, and they stay ≤ 1.
2. Work in **linear** colour, HDR allowed. Colour textures (sprites, gradients, albedo):
   `colorSpace = SRGBColorSpace` (decoded on sampling). Data textures (noise, masks, flow maps):
   `NoColorSpace`. Colour uniforms: `new Color('#RRGGBB')` (converted to linear); never raw sRGB
   numbers in a `vec3`.
3. End the fragment shader with exactly:

   ```glsl
   gl_FragColor = vec4( color, alpha );
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
   #include <premultiplied_alpha_fragment>  // only does something with premultipliedAlpha: true
   ```

4. Brightness: what should bloom (cores, sparks, runes) 1.5–4; smoke, dust, ash, dark magic ≤ 1.
   Low has no bloom: pair bloom-dependent looks with a glow card (`createGlowMaterial`) when
   `useBloomActive()` (`scene/post/postSettings.ts`) is false.
5. Alpha: opaque materials write alpha 1 (alpha 0 marks card art; the grade would skip the pixel).
   Smoke/dust: `NormalBlending` (dark colours darken). Light: `AdditiveBlending`. Both with
   `transparent: true, depthWrite: false`.
6. Time and screen: share `STAGE.uTime` / `STAGE.uResolution` and the side colours from
   `stage.ts` (`uniforms: { ...mine, uTime: STAGE.uTime }`) instead of a private clock.
7. Check both paths: `&tier=low` and `&tier=high` in your dev tool. The classic trap is
   `toneMapped: false` without `colorspace_fragment`: it looks right through the composer (the last
   pass encodes sRGB) and too dark on low (linear 0.2 shown as 0.2 instead of 0.48: smoke turns into
   black blobs).

## Outlines

Inverted hulls pushed along their normals in clip space: 1.75–3 px at 1080p (scaled with the
drawing buffer). GLB hulls are the `<prefix>__<part>__outline` nodes (welded, one normal per
vertex, no material) and get the outline colour of their part's slot. Code-made meshes:
`attachOutline(mesh, color)` (builds a smoothed hull). Toggle: `setOutlinesVisible(root, on)`.

## Code-made meshes

Prop materials (shared, cached per state: swap, never mutate): `endTurnCrystalMaterial(state)`
(End Turn face) and `manaCrystalMaterial('lit' | 'spent')` (mana bar: lit = faceted bright cyan
crystal whose core passes the bloom threshold a little, cyan-only halo; spent = an empty socket,
flat near-black navy, no facets; the instance colour multiplies the lit body, neutral at rest).

`createArcaneMaterial(opts)` (full control), `createToonMaterial({ color, map, emissive, rim })`
(simple), `createGlowMaterial`, `createShadowMaterial`, `createArtMaterial`. Slot materials and
outline materials are shared: never mutate or dispose them.
