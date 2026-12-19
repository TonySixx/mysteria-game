# VFX — authoring guide and runtime contract

Owner: WP-VFX-CORE (runtime, primitives, this guide). Card effects: WP-VFX-CONTENT
(`effects/**`, `catalog/**`).

```
src/vfx/
  types.ts        EffectDescriptor + layer kinds (pure data, read by the director)
  themes.ts       element themes, side / rarity / number colours
  registry.ts     registration, validation (always on), timings for the director
  effects/*.ts    effect files, auto-registered (each exports `effects: EffectDescriptor[]`)
  catalog/        card → effect mapping (WP-VFX-CONTENT)
  custom/         named effects implemented in code (`kind: 'custom'`)
  runtime/        three.js runtime (VfxRuntime, VfxStage/VfxLayer, primitives, shaders)
src/dev/vfx/      gallery (`?v2=1&dev=vfx`) and `showcase.ts` (worked examples)
```

## 1. An effect is data

```ts
// effects/fire.ts
import type { EffectDescriptor } from '../types';

export const effects: EffectDescriptor[] = [
  {
    id: 'spell.fireball',
    element: 'fire',
    impactAt: 0.75, // state (damage) commits here; the director aligns it with the beat
    duration: 1.8, // including tails (embers, scorch)
    hold: 1.05, // when the timeline may continue
    layers: [
      { kind: 'castCircle', at: 0, on: 'source', duration: 0.6, scale: 1.2 },
      { kind: 'projectile', at: 0.2, from: 'source', to: 'target', travel: 0.55, arc: 2.2, model: 'orb', trail: 'ribbon', scale: 1.4 },
      { kind: 'flash', at: 0.75, on: 'target', style: 'starburst', size: 1.1 },
      { kind: 'burst', at: 0.75, on: 'target', particles: 'embers', count: 90, speed: 4 },
      { kind: 'shockwave', at: 0.75, on: 'target', radius: 2.0 },
      { kind: 'decal', at: 0.75, on: 'target', decal: 'scorch', fadeAfter: 0.9 },
    ],
    sound: { start: 'spell.fire.cast', impact: 'spell.fire.impact' },
  },
];
```

- Times are seconds at 1× from the effect start; the runtime divides by the director's rate.
- Colours are theme tokens (`core`, `highlight`, `trail`, `accent`, `dark`, `side`, `white`)
  resolved against the element, or literal `#RRGGBB`.
- Anchors: `source`, `target` (first target), `allTargets` (once per target, `stagger` apart),
  `sourceSide` / `targetSide`, `boardCenter`, `opposingHero` (the hero across from the source —
  plays with no target, e.g. Mind Theft), `{ world: [x, y, z] }`, `{ screen: [x, y] }`.
  A spell's source is its card; when the card has no anchor the caster's hero is used.
- Every registered effect is validated against the whole registry at start-up (unknown ids,
  cycles, caps, readability limits); problems are logged as `[vfx]` warnings and fail
  `src/vfx/registry.test.ts`.

More worked examples, one per showcase item (fireball, frost bolt + freeze, chain lightning,
arcane missiles, holy heal, shadow drain, AoE wave, summon per rarity, attack, shield,
death, buff / debuff): `src/dev/vfx/showcase.ts`. Open them in the gallery and scrub with
the speed buttons.

## 2. Layer kinds (primitives)

| kind | what | notes |
|---|---|---|
| `castCircle` | rotating rune sigil on the ground | radius follows what stands there (hero / unit / card) |
| `projectile` | curved flight + head (`orb`, `bolt`, `shard`, `arrow`, `skull`, `leaf`) + trail (`ribbon`, `sparks`, `runes`, `smoke`) | `impact` plays a nested effect where it lands |
| `beam` | `lightning`, `holy`, `arcane`, `shadow` | `chain: true` hops source → t1 → t2 … |
| `burst` | particles (18 presets) | `emitFor` streams; tuning fields override the preset |
| `shockwave` | expanding ring (`ground`, `upright`, `dome`) | |
| `decal` | `scorch`, `frost`, `rune`, `crack`, `holyGlyph`, `lightPool` | dissolves after `fadeAfter` |
| `flash` | inked: `starburst` (comic, ink rim), `rays` (ray fan / speed lines, `rays: n`), `cross`; light: `glow`, `ring` | light ≤ 1.2; inked ≤ 1.76 (2.2 token radii), above 1.2 only with `duration` ≤ 0.25 and one target |
| `column` | `light`, `fire`, `frost`, `shadow` pillar | radius ≤ 0.8 |
| `godRays` | radiating rays behind the anchor | radius ≤ 2.6; keeps the token itself clear |
| `ribbon` | helix of energy around a token | `direction: 'down'` for debuffs |
| `light` | the stone lights up (fake light) | radius ≤ 1.8 |
| `shatter` | token death: cracks, then the burst | the real burst comes with `unit.die` |
| `overlay` | tells the board's overlay (shield, frost, taunt, stealth, silence) to `gain` / `hit` / `pop` | `quiet: true` = board only |
| `screenShake`, `hitStop`, `slowMotion` | camera / time accents | skipped with reduced motion; content normally leaves them to the director |
| `sound` | one-shot sound at this moment | positioned at `on` when given |
| `effect` | composition: play another effect here | remaps `on` / `from` |
| `custom` | code effect from `custom/` (`tokenShatter`, `shieldShatter`, `iceShellGrow`, `godRays`) | |

Shared fields: `at`, `offset`, `follow`, `minTier` (`'medium'` / `'high'`: graceful
degradation), `reducedMotion: 'skip'`, `stagger`, and the per-play filters:

- `when: VfxOutcome[]` — fires for a target only when `fx.effect.outcomes[k]` matches
  (Holy Nova: damage layers `when: ['damage', 'lethal']`, heal layers `when: ['heal']`).
  Layers that are not per target fire when any target matches. No outcomes → every layer fires.
- `mode: 'chosen' | 'random'` — only for plays whose targets were picked by the player or
  by chance (`fx.effect.targetMode`). No mode → both fire.

## 3. Readability limits (owner review)

A hit reads as a SHAPE around the hit point, not as screen coverage. Tokens and numbers stay
legible through every effect. Enforced by the runtime (`VFX_LIMITS` in `VfxRuntime.ts`):

- light flashes (`glow`, `ring`) ≤ 1.2 world units; inked comic shapes (`starburst`, `rays`,
  `cross`: alpha-blended bodies with a dark ink edge) carry the scale: up to 1.76 (2.2 token
  radii) for ≤ 0.25 s on a single target (multi-target plays draw them at 1.2). Full brightness
  lasts a few frames (the hot core decays with a ~70 ms time constant), the shape ≤ 0.45 s;
- a hit of 0 shows no number (the shield pop is the feedback);
- god-rays ≤ 2.6, light pools ≤ 1.8, columns ≤ 0.8 radius;
- a flash from ANOTHER effect on the same point within 0.12 s is drawn at 45 % (stacked effects
  on one hit stay bounded); one effect's own layered hit (body, inner body, core, ray fan) keeps
  full opacity — its inked bodies carry the scale, its additive core stays a 1–2 frame accent;
- bodies are "painted": each layer covers part of the pixel with its hue at ≤ 1 and adds only a
  small hot core, so overlaps converge to the colour instead of washing to white;
- numbers are drawn last, never depth-tested, colours ≤ 1 (no bloom);
- damage / heal numbers pop 0.09 s (÷ rate) after the cue so the impact peak reads first, offset
  in camera space up (0.55) and to the side (0.45, above-left; a second number on the same target
  within 0.35 s takes the other side), flipped / lowered to stay inside the frame at the table
  edges and for heroes at the top edge; MISS and mana pop at once above the target. Pending
  numbers are dropped by `clear()`. The comic splash behind a number fades with its digits and
  settles into the ink colour (it only ever darkens while fading).

Check: the gallery's **Readability** group plays every registered effect from a token onto a
token with a "-6" at its impact; judge the `peak` frame (`window.__vfxGallery.peaks`).

## 4. Colour and brightness (frame pipeline)

All VFX shaders output linear HDR and end with `tonemapping_fragment` + `colorspace_fragment`
(`toneMapped: true`), so the same shader is right with the composer (medium / high: bloom at
threshold 1.0 + Arcane grade) and without it (low: CustomToneMapping on screen). Authoring
rule: hot cores 1.5–4, smoke ≤ 1, large additive areas ≤ 1.5. On low (no bloom,
`settings.bloom` false) the runtime adds glow cards (`runtime/glow/GlowCards.ts`, one instanced
draw, additive, alpha kept) behind impact flashes and shatters as the bloom stand-in (one card per
hit point — a hit's later flashes add theirs at 45 % — and ≤ 1.2 behind inked shapes, ≤ 1.5 otherwise); other code
may use the class directly. The shatter's art face stays unlit art (no curve, alpha 0 = the
grade's art marker).

Depth: standing cards (flashes, god-rays, columns, projectile heads) are depth-tested at a point
about a token radius nearer along the view ray (`uCameraBias`) and never below the table
(`uFloorY`), so they neither clip into the table nor into the token they belong to, but stay
hidden behind what really is in front. Columns fade in over their first 0.5 units (they rise out
of the token without a seam). Ground decals test plain depth.

## 5. Persistent overlays (board)

`runtime/persistent/overlayMaterials.ts`: `createDivineShieldMaterial`, `createFrostShellMaterial`,
`createStealthMaterial`, `createSilenceMaterial`, `createAuraMaterial(color, 'up' | 'down')` and
`overlayGeometry(kind)` (shared token-sized meshes). The board owns the meshes and their life and
drives four uniforms: `uAmount` 0…1 grow / collapse and 1…2 pop (animate 1 → 2 in ~0.35 s, then
hide), `uTime`, `uHit` (set 1 on a hit, let it decay), `uColor`. Runtime `overlay` layers only
notify the board (`quiet: true`: and draw nothing themselves). Gallery: Showcase → Overlays.

**Aim ribbon** (`runtime/aim/AimRibbon.ts`): the broad rune ribbon of the reference that arcs from
the caster up and over to the target with an ink edge and a hot leading head. The runtime plays
it for the `aim.show` cue (side colour: teal mine, magenta theirs; gold when the target was
picked at random; it draws in over ~0.25 s, holds, and clears from the caster end over the last
40 % of `duration`). The board reuses the class for the live drag-aim arrow: `new
AimRibbon(textures.sprites, color)`, add `.mesh`, then per frame `setPath(from, to)`,
`setDraw(1, 0)`, `update(dt)`. The curve is a GPU Bézier: moving it allocates nothing.

## 6. Sounds — one path

The runtime is the only emitter of descriptor sounds. It sends `sfx.play { id, at }` cues
through `VfxStage`:

- `sound.start` once when the effect starts (positioned at the source);
- `sound.impact` at `impactAt`, and again for staggered per-target impact layers, at most 4
  per play and 80 ms apart (a 16-target area sounds like a volley, not like 16 sounds);
- `sound.travel`: one loop per projectile in flight (max 3 per play), `sfx.loopStart { key, id,
  from: source, to: target, travel }` at launch and `sfx.loopStop { key, fadeMs: 90 }` when it
  lands;
- `sound.loop` for looping effects: `sfx.loopStart` when the effect starts, `sfx.loopStop` when it
  is stopped, cleared or evicted;
- `sound` layers at their time;
- nothing while the director catches up (`meta.catchUp`).

`audio/match` plays `sfx.play` and never reads `EffectDescriptor.sound` itself; the director
emits `sfx.play` only for `stinger.lethal`.

## 7. Budgets and overload

Per tier (low / medium / high): particles 1500 / 4000 / 10000, `maxEffects` 8 / 16 / 32, pools
of quads, strips, projectiles, beams, ribbons and instances (`POOLS`). Rules:

- impacts are never dropped. A full projectile pool lands the flight nearest its target early;
  a full quad pool takes lingering decals / light pools / build-ups, then fading flashes; a full
  beam pool reuses the most finished beam;
- over `maxEffects` the oldest finished tail makes room; with none, the new effect plays
  **lean** (cosmetic build-up layers skipped, impact layers kept);
- loops are never budget-evicted; parents are never evicted by their nested plays;
- a burst spawns at most 600 particles (validation warns above 400 per layer);
- reduced motion: particles × 0.3, no shake / hit-stop / slow motion, flashes become glows.

## 8. Using the runtime

```tsx
// In the match scene (WP-BOARD): cues and clock come from the match.
<VfxLayer reducedMotion={rm} colorBlind={cb} shatterTemplate={shatterScene} art={(key) => cardArtCache().acquire(key, 512)} />

// Elsewhere (menus, gallery): any cue bus + clock.
<VfxStage cues={cues} clock={clock} reducedMotion={rm} colorBlind={cb} onRuntime={setRuntime} />
runtime.play({ effect: 'spell.fireball', source, targets, element: 'fire' });
```

Cues it plays: `fx.effect` (with `outcomes`, `targetMode`), `unit.die` (shatter after the cue's
`crackFor`), `number.float` (comic numbers incl. `miss` / `debuff` / `fatigue`),
`board.resync` (clear).

## 9. Testing

- `src/vfx/registry.test.ts`: every registered effect validates against the registry.
- `src/vfx/runtime/runtime.review.test.ts`: soak, timing, A6 fan-out, eviction, budgets,
  determinism, reduced motion, allocation sampling (the independent review harness).
- Visuals: `npm run shot -- "http://localhost:<port>/?v2=1&dev=vfx&entry=<id>&t=<s>&hud=0" out.png`.
