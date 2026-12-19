# Mysteria 2.0 — Work packages

Companion to `docs/ARCHITECTURE.md` (binding). Each work package (WP) has **owned paths**:
only that WP creates or edits files there. Paths are disjoint. When a WP needs a change in
someone else's path it asks the owner (through the orchestrator) or uses an extension point
(registries, ARCHITECTURE §2.2). Acceptance criteria cite `remake-design/PARITY.md` §8
checklist numbers (1–111) and bug ids (B1–B27). Amendment 1 (2026-12-19) follows ARCHITECTURE
amendment 1 (review findings and team decisions; see ARCHITECTURE §15).

Common rules for every WP:

- **Workflow = `remake-design/TEAM-RULES.md` §2:** never edit the main checkouts; work in your
  own worktree on branch `wp/<name>`, stage files by explicit path (never `git add -A`), commit
  style = imperative subject + explanatory body + the attribution line; deliver with
  `git merge remake-2.0` → gates → `git -C D:\git\mysteria\mysteria-game merge --no-ff wp/<name>`.
  Never push, deploy, rebase or reset the main checkout.
- **Ports** from your brief only; port 3000 belongs to another project (TEAM-RULES §3).
- Gates before every delivery: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`
  (`npm run gates`). On-screen work is checked with `npm run shot` against the reference images
  (TEAM-RULES §4).
- Work behind the flag (`?v2=1`); never modify legacy 1.x files (`src/App.jsx`,
  `src/components/**`, `src/services/**`, `src/game/**`, `src/utils/**`, `src/styles/**`,
  `src/config.js`, `src/constants.js`) — WP-QA deletes them at the end (ARCHITECTURE §14).
- **Tooling-owned files** (WP-TOOLING: `vite.config.ts`, `eslint.config.js`, `tsconfig*.json`,
  `vercel.json`, `package.json`, `package-lock.json`, `src/index.jsx`, `src/vite-env.d.ts`,
  `src/lib/preloadRecovery.ts`, `tools/shot.mjs`, `docs/DEV.md`): request changes via the
  orchestrator with the exact diff; new dependencies need a reason.
- Every visual feature ships with a dev-playground script (`src/dev/scripts/<wp>-<name>.ts`, an
  open registry) or a dev tool of its own (`?v2=1&dev=<name>`), and pure logic with unit tests.
- No runtime requests to third-party hosts; no `dangerouslySetInnerHTML`.

---

## 0. Scaffold (done — commit `e26fc4b`)

Delivered by the client architect; ownership of every scaffold path moves to the WPs below.

| Scaffold path | New owner |
|---|---|
| `src/core/**`, `src/domain/**`, `src/match/**`, `src/dev/scripts/**` | WP-MATCH |
| `src/net/**` | WP-NET |
| `src/scene/{canvas,camera,layout,anchors,materials,text,textures}/**`, `src/scene/assets/{modelRegistry.ts,useModel.ts,sets/sandbox.ts}`, `src/quality/**` | WP-RENDER |
| `src/scene/placeholder/**`, `src/dev/playground/**` | WP-BOARD |
| `src/vfx/{types.ts,registry.ts,themes.ts}`, `src/vfx/runtime/**` | WP-VFX-CORE |
| `src/vfx/effects/**`, `src/vfx/catalog/**` | WP-VFX-CONTENT |
| `src/app/**`, `src/ui/**`, `src/settings/**`, `src/assets/fonts/**` | WP-UI |
| `src/audio/**` | WP-AUDIO |
| `src/data/**` | WP-DATA |
| config files, `src/index.jsx`, `src/vite-env.d.ts`, `src/lib/preloadRecovery.ts` | WP-TOOLING |
| `docs/ARCHITECTURE.md`, `docs/WORK-PACKAGES.md` | orchestrator (edits by the client architect on request) |

---

## 1. Start order

| Wave | Starts | WPs |
|---|---|---|
| **1 — now** | immediately, no blocking input | WP-NET, WP-MATCH, WP-RENDER, WP-BOARD, WP-VFX-CORE, WP-ASSET-PIPELINE, WP-CARDART, WP-UI, WP-DATA, WP-AUDIO, WP-LEGAL, WP-TOOLING, WP-SRV-GAME, WP-SRV-META, WP-QA |
| **1b — now, blockout only** | modelling/blockout immediately; final export after WP-ASSET-PIPELINE v1 (shared bpy helpers + `assets:build`) | WP-ASSET-BATTLEFIELD, WP-ASSET-PIECES, WP-ASSET-CARDBACKS, WP-ASSET-MENU-PACK |
| **2 — after inputs** | WP-VFX-CONTENT after WP-VFX-CORE v1 (particles, projectile, shockwave, flash, decal primitives running in the playground); WP-MATCH-HUD after WP-BOARD v1 (pointer → `controller.input` wiring) and WP-UI v1 components; WP-MENUS-A, WP-MENUS-B, WP-DECKS, WP-STORE after WP-UI v1 (tokens, `Button`, `Panel`, `Modal`, `ScreenFrame`, router) and WP-DATA v1 (`getServices`, `useResource`) | WP-VFX-CONTENT, WP-MATCH-HUD, WP-MENUS-A, WP-MENUS-B, WP-DECKS, WP-STORE |
| **3 — end** | after all "keep"/"fix" PARITY items pass | WP-QA parity run, flag flip (owner), legacy deletion (WP-QA) |

Suggested staffing for wave 1 if fewer agents are available: combine WP-NET + WP-MATCH;
WP-RENDER + WP-ASSET-PIPELINE; WP-DATA + WP-LEGAL.

---

## 2. Client work packages

### WP-NET — socket session and protocol adapter

- **Goal:** real games over the real server: login handshake, matchmaking, AI games,
  presence, reconnect, resync, all through `GameConnection`.
- **Owns:** `src/net/**` (incl. `net/protocol/**`, `net/session/**`, `MockGameConnection.ts`,
  `net/protocol/__fixtures__/**`).
- **Inputs:** `mysteria-server/docs/PROTOCOL.md` (§2, §3, §6, §9, §10, §11), SECURITY-AUDIT §4.5
  (socket auth), ARCHITECTURE §4.1–4.2, legacy `src/services/socketService.js` for behaviour only.
- **Interfaces provided:** `GameConnection` (with `requestId` on `send`, `rejected { requestId,
  code, message }`, `notice { id, code?, text }`), `createGameSession(auth: AuthService):
  GameSession` with `status$`, `presence$` (online players and their status — **presence is
  WP-NET's, not WP-DATA's**), `findGame()`, `cancelSearch()`, `startAIGame(difficulty)`,
  `attemptReconnect()`, `onGameStart(cb: (conn, firstSnapshot) => void)`, `close()`. Buffers
  `gameState`s that arrive **before** `joinGameResponse` (AI games) and uses `gameState.gameId`
  (PvP `gameId` may be `{}`).
- **Must implement (review):** A1 (no base → snapshot), B2 (gap → `resync`, play the missing
  events, snapshot only as fallback), A2 (`requestId` on every intent, answers mapped), A3
  (notices deduped by id), A4 (draw `winner: null` + `isDraw`), A8 mapping (`playable`,
  `targeting`, `abilityUsable`, event `target`), B1 (no concurrent reconnect + resync), B3
  (malformed messages logged and counted), B4 (chat `own` from the sender id).
- **Depends on:** WP-DATA `AuthService` (token, session changes). Server: WP-SRV-GAME (wire
  names in PROTOCOL.md, golden logs), WP-SRV-META (socket auth function, `auth:refresh`,
  version gate).
- **Acceptance:** 11, 13, 14, 15, 16 (B11: emit `gameEnded`), 17–19, 81, 82 (B12), 83 (B12), 76
  (B3); golden logs replay with **0 desyncs**, including page-reload, reconnect and gap chaos runs
  (the review's replay harness, `remake-design/handover/review-architecture/`); the adapter is
  still the only module with wire field names.

### WP-MATCH — domain, director, presenters, interaction

- **Goal:** every event type is presented as a readable beat with the right timing; input rules
  are correct; no desyncs.
- **Owns:** `src/core/**`, `src/domain/**`, `src/match/**`, `src/dev/scripts/**` (an open
  registry: other WPs add `<wp>-<name>.ts` scripts there).
- **Inputs:** PROTOCOL §5, §8, §9; PARITY §2, §3.6; TARGETING-PROPOSAL §6; ARCHITECTURE §4, §5.
- **Interfaces provided:** `MatchController` (with `effectTiming` injection), `Director`,
  `BeatRule`, cue map (`match/cues.ts`), interaction machine inputs/feedback, highlight
  selector `selectInteractionView`, `useMatch`/`useMatchState`, `ScriptBuilder`. New cues and
  rules are added here on request (§5).
- **Must implement (review):** A5 (validate input and highlights against the authoritative
  snapshot; unlock input at the last commit), A6 (area effects one beat, grouped by cause, aimed
  at `spellCast.targets`, sub-cues per target), A7 (place → aim phase, presses in card mode,
  End Turn in every mode), A2 (pending timer in `tick`, bounce on timeout and on reset), A4
  (draw), B5 (no guessed fields), L1 (match code runs in plain Node: drop the `vfx/registry`
  import from `Director`).
- **Depends on:** nothing to start. Effect timings from WP-VFX-CONTENT via the injected registry.
- **Acceptance:** a beat rule and a playground script for every event type and every visual
  group of PARITY §3.2; 20–35, 45, 50, 53–60, 63, 64, 66, 68, 69, 85 presented with the right
  data; B6 (own actions shown), B15 (final blow uses the right snapshot), B17 (targets only on
  my turn); reconnect mid-beat and hidden tab recover without desync; the worst AoE in the
  review harness plays as one beat; unit tests for every rule.

### WP-RENDER — canvas, camera, materials, textures, post, quality

- **Goal:** the rendering foundation every scene builds on, within the perf targets and as
  close as possible to `references/C/battlefield.png`.
- **Owns:** `src/scene/canvas/**`, `src/scene/camera/**`, `src/scene/layout/**`,
  `src/scene/anchors/**`, `src/scene/materials/**` (incl. `slots.ts`, `shaders/**` such as the
  rune-ring and ley-link shaders; VFX shaders are WP-VFX-CORE's), `src/scene/text/**`,
  `src/scene/textures/**` (art cache, video pool), `src/scene/assets/modelRegistry.ts`,
  `src/scene/assets/useModel.ts`, `src/scene/assets/sets/sandbox.ts`, `src/scene/post/**`,
  `src/quality/**`, `src/dev/render/**` (material gallery, perf overlay; `?v2=1&dev=render`).
  Folds `src/three/sandbox/**` checks into its dev tool and asks the tooling engineer to delete it.
- **Inputs:** style bible (references/C/notes.md §1.2–1.4, §2), ARCHITECTURE §6, §8, review
  A9, A10, R1, R2.
- **Must implement:** re-fit `dimensions.ts` and `framing.ts` to the reference (tokens ≈ 210 px
  at 1920) and announce the values to the asset WPs and WP-BOARD; `NoToneMapping` + one tone
  curve on all tiers (composer pass / shader chunk); HalfFloat composer, bloom threshold ≥ 1.0;
  context MSAA on `low`; clip-space constant-width outline on pipeline `__outline` hulls;
  rune-ring and ley-link shaders for WP-BOARD.
- **Interfaces provided:** `CanvasHost`, `CameraRig`, `computeFraming`, layout functions,
  `materialForSlot` / `applySlotMaterials`, toon and outline materials, unlit art material,
  rune-ring / ley-link materials, `GameText`, `useCardArt`, `useCardVideo`, `useModel`, `PostFX`,
  `useQuality`, `perfMonitor`.
- **Depends on:** WP-CARDART for size variants (works with 256 px until then).
- **Acceptance:** 10 (portrait framing), 108 (art renders); perf targets ARCHITECTURE §8 on the
  stress script; context loss/restore recovers; tier step-down works; no third-party requests;
  bloom only on emissives (art and text never bloom); outline width constant on screen;
  screenshots side by side with the reference.

### WP-BOARD — battlefield objects and direct manipulation

- **Goal:** tokens, heroes, hand, cards, secrets, mana, decks and End Turn as interactive 3D
  objects driven by the presented snapshot, the highlight selector and cues; drag/aim/tap input
  wired to `controller.input`.
- **Owns:** `src/scene/board/**` (Battlefield, Token, HeroMedallion, HeroPowerButton, HandRig,
  OpponentHand, Card3D, SecretStack, ManaBar, DeckPile, EndTurnCrystal, AimArrow, SlotGhost,
  TargetRing, **per-token rune rings, hero → unit ley links, blob shadows** (`M_Shadow` quads
  placed under every token, hero and prop, scaled/faded with lift), token overlays DS/frozen/
  taunt using WP-VFX-CORE materials), `src/scene/placeholder/**` (delete when replaced),
  `src/dev/playground/**` (incl. its `index.tsx` for the dev-tool loader) and `src/dev/panels/**`.
- **Inputs:** ARCHITECTURE §5, §6 (A9, R3); WP-ASSET-PIECES GLBs (primitives until then);
  style bible §1.5, §1.6 (summon, attack); rune-ring/ley-link shaders (WP-RENDER) and
  ribbon/decal primitives (WP-VFX-CORE).
- **Interfaces provided:** `<MatchScene controller>`; pointer proxies; anchors for every entity;
  playground mounts WP-AUDIO's `AudioDevPanel` and `useMatchAudio`.
- **Depends on:** WP-RENDER (materials, layout, art), WP-MATCH (cues, machine, selector),
  WP-ASSET-PIECES (final models), WP-VFX-CORE (overlay materials, primitives).
- **Acceptance:** 36, 37 (insertion position), 38, 40, 41 (cost colours), 47, 50, 51, 52 (B17),
  54 (shield visible), 61, 62 (B4), 66 (B8), 70, 71, 72, 73, 74 (inspect hook), 10, B10 (no
  hand jitter); rune rings and ley links follow re-flowing rows; touch: tap-tap works on a phone
  viewport; 60 fps with 7 v 7 at medium; screenshots vs `battlefield.png`.

### WP-VFX-CORE — effect runtime

- **Goal:** the primitives of `EffectLayer` running on the GPU within budgets.
- **Owns:** `src/vfx/types.ts`, `src/vfx/registry.ts`, `src/vfx/themes.ts`,
  `src/vfx/runtime/**` (particles, projectiles, ribbons, beams, shockwaves, decals, flashes,
  columns, numbers, shatter, overlay materials, persistent ribbon/decal primitives, low-tier
  glow sprites, `shaders/**`), `src/vfx/custom/**`, `src/assets/textures/vfx/**`,
  `src/dev/vfx/**` (VFX gallery, `?v2=1&dev=vfx`).
- **Inputs:** style bible §1.6, §2; ARCHITECTURE §7; WP-ASSET-PIECES `token.shatter` GLB.
- **Interfaces provided:** `<VfxLayer>` (replaces the scaffold one), `spawnEffect(id, anchors)`,
  overlay materials (`createDivineShieldMaterial`, `createFrostShellMaterial`), particle
  presets atlas.
- **Depends on:** WP-RENDER (anchors, quality), WP-MATCH (cues).
- **Acceptance:** all layer kinds visible in the VFX gallery; ribbon and decal primitives used
  by WP-BOARD for ley links and rune rings; glow sprites stand in for bloom on `low`; particle
  and effect budgets enforced per tier; 54 (shield pop), 58 (shatter) primitives; reduced motion
  rules (ARCHITECTURE §6.12); zero per-frame allocations in the runtime (heap profile flat).

### WP-VFX-CONTENT — effects for every card, power and keyword

- **Goal:** every spell, power, battlecry, deathrattle, secret and keyword has its themed effect.
- **Owns:** `src/vfx/effects/**`, `src/vfx/catalog/**`.
- **Inputs:** PARITY §3 (catalogue, §3.4.1 elements, §3.6 targeting), style bible §1.6,
  TARGETING-PROPOSAL §6.3 (random vs chosen look).
- **Depends on:** WP-VFX-CORE v1; WP-MATCH for new cues; WP-AUDIO's published sound ids for
  `EffectDescriptor.sound` (e.g. `spell.fire.cast`).
- **Acceptance:** 24, 25, 27, 28, 29, 30, 33, 35, 45, 53, 55, 56, 57, 58, 59, 63, 67, 68 each
  visibly distinct in playground scripts; generic fallback per element for anything not
  listed.

### WP-MATCH-HUD — match screen and DOM HUD

- **Goal:** the match screen around the canvas: turn banner, End Turn label, mana/deck
  numbers, notices (by `code`, plain `text`), combat log, chat, emotes, inspect panel,
  surrender, opponent disconnect, **own-connection "Reconnecting…" overlay**, game over (incl.
  draw), rewards.
- **Owns:** `src/hud/**`, `src/screens/match/**`.
- **Inputs:** ARCHITECTURE §4.4, §5, §10.1; PARITY §2.10–2.18.
- **Depends on:** WP-BOARD v1, WP-UI v1, WP-NET session (start/leave), WP-AUDIO.
- **Acceptance:** 31, 32, 39, 42, 43, 65, 69, 74, 75 (B9, B1: plain text, built from events,
  never server HTML), 76 (B3), 77, 78, 79, 80, 81, 82, 83 (live countdown), 84 (surrender
  with confirm), 85, 86 (no reload), 89; in-match settings has the Legal section (WP-LEGAL
  `LegalLinks`).

### WP-ASSET-PIPELINE — Blender tooling

- **Goal:** one deterministic Blender → GLB pipeline every asset WP uses.
- **Owns:** `tools/build-assets.mjs`, `tools/blender/_lib/**` (export, naming, slot materials,
  **smooth-normal `__outline` hull generation**, bake, validation helpers),
  `tools/blender/make_sandbox_gem.py`, `docs/ASSETS.md`, `src/dev/models/**` (model viewer,
  `?v2=1&dev=models`). Requests `"assets:build"` and `"assets:check"` scripts in `package.json`.
- **Inputs:** ARCHITECTURE §9.
- **Acceptance:** `npm run assets:build -- <set>` rebuilds a set headless; `assets:check`
  fails on budget, naming, unknown slot (`slots.ts`) and external-file violations; outline hulls
  have smoothed normals; `docs/ASSETS.md` with a worked example.

### WP-ASSET-BATTLEFIELD — board and environment

- **Owns:** `tools/blender/board/**`, `src/assets/models/board/**`,
  `src/scene/assets/sets/board.ts`, `src/scene/environment/**`, `src/assets/textures/board/**`.
- **Goal:** the Arcane Sanctum board — **static decoration only**: moonstone slabs, carved
  grooves and ley-line channels with emissive mask, gold inlay, ornaments — plus the void
  backdrop and ambient motes; `lod0`/`lod1`. **No rune circles at slots and nothing tied to
  slot positions:** rows re-flow, so rune rings, ley links to units and blob shadows are drawn
  per token by WP-BOARD (ARCHITECTURE §6.6, A9).
- **Acceptance:** budgets (≤ 60k / 25k tris), painted light baked, readable art and numbers on
  top (style bible risk 2), matches the battlefield reference; ambient off on `low`.

### WP-ASSET-PIECES — tokens, heroes, cards, props

- **Owns:** `tools/blender/pieces/**`, `src/assets/models/pieces/**`,
  `src/scene/assets/sets/pieces.ts`.
- **Goal:** token seal (frame, art window, attack/health gems, outline hull, anchors),
  `token.shatter` (12–20 chunks), hero medallion, hero power button, card mesh, deck pile,
  mana crystal, End Turn crystal, secret sigil, taunt wall, frozen shell mesh.
- **Card contract:** ids `pieces.card`, `pieces.card.<rarity>.<type>`, `pieces.deck`; face
  toward +Z, top toward +Y; back nodes `card__back` / `deck__back` with slot `M_CardBack`
  (ARCHITECTURE §9).
- **Acceptance:** budgets ARCHITECTURE §9; sizes from `dimensions.ts`; anchor empties present;
  material slots from `slots.ts`; outline hulls via the pipeline; visible in the playground via
  WP-BOARD and in `?v2=1&dev=models`.

### WP-ASSET-CARDBACKS — nine card backs

- **Owns:** `tools/blender/cardbacks/**`, `src/assets/models/cardbacks/**`,
  `src/assets/images/card-backs/**`, `src/scene/assets/sets/cardbacks.ts`,
  `src/scene/cardBacks/**` (catalogue, registry, `backs/<slug>.ts`, materials, shaders, aura,
  DOM preview), `src/dev/cardbacks/**` (gallery, `?v2=1&dev=cardbacks`).
- **Goal:** the 9 designs of the server catalogue (migration a30; default `sanctum-seal`,
  aliases `classic` and ids 1–9) by rarity (common static … legendary animated: glow, particles,
  holographic sheen) — PARITY 105.
- **Interfaces provided:** `getCardBack`, `useCardBackMaterial`, `<CardBackAura>`,
  `<CardBackPreview>` (ARCHITECTURE §10.5).
- **Acceptance:** each back renders on `M_CardBack` in hand, deck pile, opponent hand and the DOM
  preview for menus; unknown ids fall back to `sanctum-seal`; epic/legendary animation reduced on
  `low` and under reduced motion.

### WP-ASSET-MENU-PACK — menu backdrop and card pack

- **Owns:** `tools/blender/menu/**`, `tools/blender/pack/**`, `src/assets/models/{menu,pack}/**`,
  `src/scene/assets/sets/{menu,pack}.ts`, `src/scene/backdrops/**`, `src/dev/backdrops/**`
  (`?v2=1&dev=backdrops`).
- **Goal:** 3D menu sanctum backdrop and the card pack model (Basic/Premium variants, tear-open
  parts) — references `menu.png`, `pack-opening.png`.
- **Acceptance:** menu backdrop ≤ 120k tris and loads after first paint; pack ≤ 5k tris.

### WP-CARDART — card art variants

- **Owns:** `src/lib/cardAssets.ts`, `src/lib/cardAssets.test.ts`, `src/lib/cardArtFocus.ts`,
  `src/assets/images/card-art/**`, `tools/cardart/**`.
- **Goal:** extend `getCardArtUrl(key, size?)` with 512/1024 px WebP variants generated from
  `remake-design/staging/card-art` (owner-approved upscale), `getCardArtFocus(key)` for round
  windows; legacy PNGs untouched (256 px variant).
- **Acceptance:** 108, 109, 110; every key resolves at every size; bundle size report;
  focal offsets for off-centre art (style bible risk 7).

### WP-UI — design system and app shell

- **Owns:** `src/ui/**`, `src/app/**`, `src/settings/**`, `src/screens/settings/**`,
  `src/assets/fonts/**`, `public/fonts/**` (troika unicode fallback set, legacy 1.x fonts),
  `index.html`, `src/dev/ui/**` (component gallery entry, `?v2=1&dev=ui`).
- **Goal:** tokens, components (ARCHITECTURE §10.2), self-hosted fonts (Cinzel, Ysabeau Office,
  Nunito, Lilita One; §10.3), router with lazy screens and route registry, **dev-tool loader**
  (`?v2=1&dev=<name>` → default export of `src/dev/<name>/index.tsx`, dev builds only),
  `ScreenFrame` with footer slot filled by `LegalFooter`, `LegalGate` mounted after sign-in,
  settings screen (volumes master/music/sfx/voice/ui/ambience, graphics tier, motion,
  colour-blind, animation speed, legal section), toast host, error boundary, 3D-backdrop host,
  and the previously unowned screens: **3D-chunk loading state, no-WebGL screen, app error
  screen**. Pre-flip gating of `?v2=1` (not sticky for real players, ARCHITECTURE §14, F2) in
  `featureFlag.ts`. Removes the Google Fonts link from `index.html` (legacy fonts self-hosted)
  before the flip; `settings` stops importing `quality`.
- **Depends on:** WP-LEGAL components (stub until delivered), WP-AUDIO (`audio()`,
  `useAudioScene`), WP-RENDER (quality store).
- **Acceptance:** 7 (chrome), 8 (with WP-AUDIO), 107, accessibility (44 px, focus, contrast,
  reduced motion); gallery and home-menu mock compared with `menu.png`; no third-party font
  requests; production build ignores `?v2=1` for real players.

### WP-MENUS-A — auth, home, play

- **Owns:** `src/screens/auth/**`, `src/screens/menu/**`, `src/screens/play/**`,
  `src/screens/tutorial/**`.
- **Goal:** login, register (WP-LEGAL `ConsentCheckbox` + `useConsentField`; submit stays
  enabled; username rules from `src/data/rules.ts` + `check_username`), home menu over the 3D
  backdrop, matchmaking, AI difficulty picker, online players (WP-NET presence), tutorial,
  community link, logout.
- **Depends on:** WP-UI v1, WP-DATA v1, WP-NET session and presence, WP-LEGAL,
  WP-ASSET-MENU-PACK backdrop.
- **Acceptance:** 1, 2 (+ consent required), 5, 6, 7, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19;
  legal-acceptance prompt on `legal_acceptance_required`.

### WP-MENUS-B — profile, heroes, leaderboard, challenges, card backs

- **Owns:** `src/screens/profile/**`, `src/screens/leaderboard/**`,
  `src/screens/challenges/**`, `src/screens/cosmetics/**`.
- **Acceptance:** 90, 91, 92, 93, 104, 105 (collection/equip/buy UI), account deletion entry
  (mailto until the RPC exists).

### WP-DECKS — collection and deck builder

- **Owns:** `src/screens/decks/**`, `src/screens/collection/**`.
- **Acceptance:** 4 (default deck shown active), 94, 95, 96, 97 (video hover), 98, 99; deck
  validation mirrors `save_deck` rules and the deck-name rule in `src/data/rules.ts` (UX only).

### WP-STORE — store and pack opening

- **Owns:** `src/screens/store/**`, `src/screens/packs/**`, `src/scene/packOpening/**`.
- **Acceptance:** 100, 101, 102, 103 (B27); pack opening is a 3D scene (tear, rarity light
  pillars, flip per card, legendary moment) with a skip; works on `low`.

### WP-AUDIO — sound

- **Owns:** `src/audio/**` (incl. `audio/match/`, `audio/react.ts`, `audio/dev/`, `packs/`),
  `src/assets/sounds/v2/**`, `tools/audio/**` (import and loudness/manifest checks; requests
  `audio:import` / `audio:check` scripts).
- **Goal:** buses master/music/sfx/voice/ui/ambience; lazy packs (`ui` at boot, `menu` in menus,
  `match` on matchmaking, `store` on the store); `audio().play/setScene/loadPack`,
  `useAudioScene`, `useMatchAudio`; **all in-match sounds played from cues by `audio/match/`**
  (damage tiers, heal, death, freeze, shield pop, summon by rarity, legendary, deny, turn, voice
  lines on `game.start`); UI and menu/store sounds; music crossfade between menu and match.
- **Inputs:** `remake-design/sfx-work`, `remake-design/staging/sfx`; ARCHITECTURE §11.
- **Depends on:** WP-MATCH cues (requests: `card` on `unit.summon`, `hero.fatigue`,
  `spell.countered`), WP-UI settings sliders, WP-BOARD playground mount.
- **Acceptance:** 8, 65, 106, 107; no stacking > 3 identical sounds per 100 ms; autoplay
  unlock works on iOS Safari; packs load lazily per scene.

### WP-DATA — data services

- **Owns:** `src/data/**` (incl. `data/rules.ts`, `data/react/**`).
- **Goal:** complete the services (ARCHITECTURE §12) on the BACKEND-DESIGN §7.2 RPCs as
  WP-SRV-META ships them; `ensure_my_profile` after every sign-in; legal status and acceptance
  through `ensure_my_profile().legal` / `accept_terms` (server `legal_acceptances`, never
  metadata); naming rules in `src/data/rules.ts` (username 3–20, `^[A-Za-z0-9][A-Za-z0-9_-]*$`,
  reserved names, unique ignoring case; deck name 1–40 trimmed, no control characters); caching
  and invalidation. **Online presence is not a data service** (WP-NET).
- **Acceptance:** 3, 4 (data present after registration), 86 (refresh after a match), 87–89
  (values displayed come from the DB), 99 and 103 (errors surfaced as messages); no Supabase
  import outside `src/data/supabase/`; no user id parameters on writes once RPCs exist (D2);
  atomic deck saves via `save_deck` (D1).

### WP-LEGAL — legal pages, footer, consent

- **Owns:** `src/legal/**` (`versions.ts`, `links.ts`, `LegalFooter.tsx` + `LegalLinks`,
  `ConsentCheckbox.tsx` + `useConsentField`, `LegalGate.tsx` / `LegalAcceptancePrompt.tsx`,
  `PrivacyNotice.tsx`), `src/screens/legal/**` (in-app viewers), `tools/legal/**`,
  `docs/legal/**`, `public/legal/**`. Requests `/privacy` and `/terms` rewrites in `vercel.json`,
  a `legal:build` script (part of the normal build, never failing on drafts) and
  `release:check` in `package.json`.
- **Inputs:** `remake-design/legal/*` (LEGAL-NOTES §6 checklist, registration-consent §5).
- **Acceptance:** every LEGAL-NOTES §6 item: pages reachable logged out at `/privacy` and
  `/terms`; everyday builds render a DRAFT banner with `[TO CONFIRM` highlighted, and only
  `npm run release:check` fails on them or on a version mismatch; footer on every menu screen
  logged out and in (phone landscape inside the menu panel); no footer over the battle (Legal
  section in match settings); exact consent copy, unchecked by default, native checkbox,
  **submit stays enabled** and an unchecked submit shows a `role="alert"` error
  (registration-consent §2); the gate reads `legal_acceptances` via `ensure_my_profile` /
  `accept_terms`, never user metadata; prompt for existing accounts; storage-key table matches
  ARCHITECTURE §10.6.

### WP-TOOLING — build configuration and developer tools (tooling engineer)

- **Owns:** `package.json`, `package-lock.json`, `vite.config.ts`, `eslint.config.js`,
  `tsconfig*.json`, `vercel.json`, `src/index.jsx`, `src/vite-env.d.ts`,
  `src/lib/preloadRecovery.ts`, `tools/shot.mjs`, `docs/DEV.md`.
- **Goal:** applies the configuration requests of every WP (scripts, dependencies, ESLint zones
  from WP-QA, CSP headers, `/privacy` and `/terms` rewrites, opt-in build flag for F2); keeps
  `npm run shot` and `npm run gates` working; `.catch` on the app-choosing dynamic imports in
  `index.jsx` (review F1); deletes `src/three/sandbox/**` when WP-RENDER has folded it in.
- **Acceptance:** gates green on `remake-2.0` after every delivery; requests answered with the
  exact diff applied or a reason.

### WP-QA — tests, tooling, parity, cleanup

- **Owns:** `e2e/**`, `playwright.config.ts`, `docs/TESTING.md`, `docs/PARITY-RESULTS.md`,
  `.github/**` (if CI is added). Specifies — and the tooling engineer applies — ESLint import
  zones (ARCHITECTURE §2.1), `no-restricted-syntax` for `dangerouslySetInnerHTML`,
  CSP/security headers in `vercel.json`, and the `e2e` script.
- **Goal:** e2e smoke on the playground (Chromium + WebKit + phone viewport), visual snapshots
  per tier/aspect, perf runs, the PARITY §8 run, then the flag flip checklist and legacy
  deletion (ARCHITECTURE §14.5).
- **Acceptance:** all 111 PARITY items recorded pass/fail with evidence; zero console errors
  and zero third-party requests in e2e; legacy deleted in the listed order with gates green.

---

## 3. Server and database work packages (`mysteria-server`, `remake-design/sql`)

### WP-SRV-GAME — engine and protocol

- **Owns (server repo):** `game/**` (incl. `game/ai/**`), `GameManager.js`, `test/**`,
  `docs/PROTOCOL.md`.
- **Goal:** the event stream and view contract in PROTOCOL.md, plus:
  - targeting (A8, decided): `hand[i].playable`, `hand[i].targeting { mode, required,
    validTargets }`, `hero.abilityUsable`, `hero.abilityTargeting`; optional `target` on
    `cardPlayed`, `spellCast`, `heroAbilityUsed`, `triggered`; chosen targets and rebalance per
    the approved TARGETING-PROPOSAL;
  - **every intent answered to its sender naming its `requestId`** (accepted state or rejection
    `{ requestId, code, text }`), including the paths that answer nothing today (A2);
  - notifications sent **once** as `{ id, code?, text }` and cleared after the broadcast (A3);
  - draw = `winner: null` + `isDraw: true` in view and records (A4, B20);
  - `resync { lastEventSeq }` answered with the missing events (`eventsSince`) when available
    (B2);
  - `player.cardBack` in the view, emote relay (`emote` → opponent, whitelist, rate-limited),
    surrender (§7), B1 (escape names in logs or drop HTML logs), B2, B9, B16, AI pacing
    (0.6–0.9 s per AI action), golden `gameState` logs exported to the client's
    `src/net/protocol/__fixtures__/` (handed to WP-NET).
- **Acceptance:** PROTOCOL.md matches the code (server tests) and names the wire fields above;
  21–35, 44, 46, 48, 49, 60, 63, 64, 84 on the server side.

### WP-SRV-META — accounts, economy, security

- **Owns (server repo):** `server.js` (socket auth handshake, version gate, legal gate, REST,
  match-result recording), `db/**` (migrations `db/migrations/*`, DB tests),
  `docs/BACKEND-DESIGN.md`. The owner runs the migrations.
- **Goal:** SECURITY-AUDIT §4 phases 1–4 as designed in BACKEND-DESIGN: client RPCs (§7.2:
  `ensure_my_profile`, `accept_terms`, `check_username`, `set_username`, `buy_pack`, challenges,
  `save_deck`, decks, `set_hero`, card backs), `legal_documents` / `legal_acceptances` (the
  authoritative legal record), `handle_new_user` (profile, 500 gold, starter collection,
  **default deck**, default back `sanctum-seal`), card-back catalogue (migration a30, 9 backs)
  with unlock rules, naming rules (username 3–20, `^[A-Za-z0-9][A-Za-z0-9_-]*$`, reserved
  names, unique ignoring case; deck name 1–40), `record_match_result` from the server, revoked
  direct writes, socket auth function + `auth:refresh` + `clientVersion` gate,
  `legal_acceptance_required` on `joinGame`/`startAIGame` (checked against
  `legal_acceptances`), account deletion.
- **Acceptance:** 3, 4, 84 (recorded like a loss), 87, 88, 100–105 server side; SECURITY-AUDIT
  verification queries pass on a local copy; 1.x keeps working until Phase 4.

---

## 4. Interfaces between packages (summary)

| Producer → consumer | Contract | Where |
|---|---|---|
| WP-NET → WP-MATCH | `GameConnection`, `MatchMessage` (`requestId`, `rejected`, `notice {id, code?, text}`) | `src/net/GameConnection.ts` |
| WP-NET → WP-MENUS-A | game session, matchmaking, **presence** | `src/net/session/*` |
| WP-MATCH → WP-BOARD / WP-VFX-* / WP-AUDIO / WP-MATCH-HUD | cues (`CueMap`), `MatchStore` (`presented`, `authoritative`), `InteractionInput`/`Feedback`, `selectInteractionView` | `src/match/cues.ts`, `store/matchStore.ts`, `interaction/*` |
| WP-VFX-CONTENT → WP-MATCH | effect timings (injected via `effectTiming`) | `src/vfx/registry.ts` |
| WP-VFX-CORE → WP-BOARD | overlay materials, ribbon/decal primitives | `src/vfx/runtime/*` |
| WP-RENDER → all 3D WPs | `dimensions.ts`, framing, slot materials, rune-ring/ley-link shaders, anchors, art, models, quality | `src/scene/*`, `src/quality/*` |
| WP-ASSET-* → WP-BOARD / WP-VFX-CORE / screens | GLBs + `ModelDef` ids (`pieces.card`, `pieces.deck`, …) | `src/scene/assets/sets/*.ts` |
| WP-ASSET-CARDBACKS → WP-BOARD / WP-MENUS-B / WP-STORE | `getCardBack`, `useCardBackMaterial`, `<CardBackAura>`, `<CardBackPreview>` | `src/scene/cardBacks/*` |
| WP-CARDART → WP-RENDER / WP-DECKS / WP-STORE | `getCardArtUrl(key, size)`, `getCardArtFocus` | `src/lib/cardAssets.ts` |
| WP-DATA → screens, WP-NET, WP-LEGAL | `Services`, naming rules | `src/data/services.ts`, `src/data/rules.ts` |
| WP-LEGAL → WP-UI / WP-MENUS-A / WP-MATCH-HUD | `LegalFooter`, `LegalLinks`, `ConsentCheckbox` + `useConsentField`, `LegalGate`, versions | `src/legal/*` |
| WP-UI → all screens | components, tokens, router registry, dev-tool loader, `ScreenFrame`, `playUiSound` | `src/ui/*`, `src/app/*` |
| WP-AUDIO → screens / WP-MATCH-HUD / WP-UI | `audio().play/setScene/loadPack`, `useAudioScene`, `useMatchAudio`, sound ids | `src/audio/*` |
| WP-TOOLING → everyone | scripts, config, `npm run shot`, `npm run gates` | config files, `tools/shot.mjs`, `docs/DEV.md` |
| WP-SRV-GAME → WP-NET | PROTOCOL.md, golden logs | server `docs/PROTOCOL.md` |
| WP-SRV-META → WP-DATA / WP-NET / WP-LEGAL | RPCs, legal records, socket auth | server `docs/BACKEND-DESIGN.md` §7.2, `db/migrations/*` |

---

## 5. Requests, registries and dev tools

**Requests to another WP (review L2).** You never edit a path you do not own. Send the exact
request to the orchestrator (`SendMessage` to `main`: which file, what change, why); the
orchestrator forwards it to the owner. Typical cases:

- a new cue, a cue parameter or a beat-rule change → WP-MATCH (name, params, who emits it, which
  beat); meanwhile prototype with a dev script in your own files;
- a sound id or pack change → WP-AUDIO; a slot or material → WP-RENDER; a config, script or
  dependency → WP-TOOLING; a wire field → WP-SRV-GAME via WP-NET; an RPC → WP-SRV-META via
  WP-DATA.

**Registry folders open to other WPs** (adding a file there is allowed because the registry is
designed for it; editing other files in the folder is not):

| Folder | Who may add files | File rule |
|---|---|---|
| `src/dev/scripts/` (owner WP-MATCH) | any WP | `<wp>-<name>.ts` exporting `script` |
| `src/scene/assets/sets/` (owner WP-RENDER) | each asset WP, one file per set it owns | `<set>.ts` exporting `models` |

All other registries (VFX effects, sound packs, card backs, routes, cues, beat rules) take files
only from their owner (ARCHITECTURE §2.2).

**Dev tools** (`?v2=1&dev=<name>` → default export of `src/dev/<name>/index.tsx`, dev builds
only; loader owned by WP-UI):

| Tool | Folder | Owner |
|---|---|---|
| `playground` | `src/dev/playground/**` | WP-BOARD |
| `ui` | `src/dev/ui/**` (gallery code in `src/ui/gallery/`) | WP-UI |
| `models` | `src/dev/models/**` | WP-ASSET-PIPELINE |
| `cardbacks` | `src/dev/cardbacks/**` | WP-ASSET-CARDBACKS |
| `render` | `src/dev/render/**` | WP-RENDER |
| `backdrops` | `src/dev/backdrops/**` | WP-ASSET-MENU-PACK |
| `vfx` | `src/dev/vfx/**` | WP-VFX-CORE |

**Formerly unowned areas (review L3):** 3D-chunk loading state, no-WebGL screen, app error
screen → WP-UI; own-connection "Reconnecting…" overlay → WP-MATCH-HUD; low-tier glow sprites →
WP-VFX-CORE; per-token rune rings, ley links and blob shadows → WP-BOARD (shaders WP-RENDER,
primitives WP-VFX-CORE).

