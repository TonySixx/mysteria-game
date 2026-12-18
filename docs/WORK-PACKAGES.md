# Mysteria 2.0 — Work packages

Companion to `docs/ARCHITECTURE.md` (binding). Each work package (WP) has **owned paths**:
only that WP creates or edits files there. Paths are disjoint. When a WP needs a change in
someone else's path it asks the owner (through the orchestrator) or uses an extension point
(registries, ARCHITECTURE §2.2). Acceptance criteria cite `remake-design/PARITY.md` §8
checklist numbers (1–111) and bug ids (B1–B27).

Common rules for every WP:

- Branch `remake-2.0`, local commits only, stage files by explicit path (never `git add -A`),
  commit style = imperative subject + explanatory body + the attribution line. Never push or
  deploy.
- Gates before every commit: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Work behind the flag (`?v2=1`); never modify legacy 1.x files (`src/App.jsx`,
  `src/components/**`, `src/services/**`, `src/game/**`, `src/utils/**`, `src/styles/**`,
  `src/config.js`, `src/constants.js`) — WP-QA deletes them at the end (ARCHITECTURE §14).
- **Migration-owned files** (`vite.config.ts`, `eslint.config.js`, `tsconfig*.json`,
  `vercel.json`, `package.json`, `package-lock.json`, `src/index.jsx`, `src/vite-env.d.ts`,
  `src/lib/preloadRecovery.ts`): request changes via the orchestrator with the exact diff; new
  dependencies need a reason.
- Every visual feature ships with a dev-playground script or panel that shows it
  (`?v2=1&dev=playground`), and pure logic with unit tests.
- No runtime requests to third-party hosts; no `dangerouslySetInnerHTML`.

---

## 0. Scaffold (done — this commit)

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
| `docs/ARCHITECTURE.md`, `docs/WORK-PACKAGES.md` | orchestrator |

---

## 1. Start order

| Wave | Starts | WPs |
|---|---|---|
| **1 — now** | immediately, no blocking input | WP-NET, WP-MATCH, WP-RENDER, WP-BOARD, WP-VFX-CORE, WP-ASSET-PIPELINE, WP-CARDART, WP-UI, WP-DATA, WP-AUDIO, WP-LEGAL, WP-SRV-GAME, WP-SRV-META, WP-QA |
| **1b — now, blockout only** | modelling/blockout immediately; final export after WP-ASSET-PIPELINE v1 (shared bpy helpers + `assets:build`) | WP-ASSET-BATTLEFIELD, WP-ASSET-PIECES, WP-ASSET-CARDBACKS, WP-ASSET-MENU-PACK |
| **2 — after inputs** | WP-VFX-CONTENT after WP-VFX-CORE v1 (particles, projectile, shockwave, flash, decal primitives running in the playground); WP-MATCH-HUD after WP-BOARD v1 (pointer → `controller.input` wiring) and WP-UI v1 components; WP-MENUS-A, WP-MENUS-B, WP-DECKS, WP-STORE after WP-UI v1 (tokens, `Button`, `Panel`, `Modal`, `ScreenFrame`, router) and WP-DATA v1 (`getServices`, `useResource`) | WP-VFX-CONTENT, WP-MATCH-HUD, WP-MENUS-A, WP-MENUS-B, WP-DECKS, WP-STORE |
| **3 — end** | after all "keep"/"fix" PARITY items pass | WP-QA parity run, flag flip (owner), legacy deletion (WP-QA) |

Suggested staffing for wave 1 if fewer agents are available: combine WP-NET + WP-MATCH;
WP-RENDER + WP-ASSET-PIPELINE; WP-DATA + WP-LEGAL.

---

## 2. Client work packages

### WP-NET — socket session and protocol adapter

- **Goal:** real games over the real server: login handshake, matchmaking, AI games,
  reconnect, resync, all through `GameConnection`.
- **Owns:** `src/net/**` (incl. `net/protocol/**`, `net/session/**`, `MockGameConnection.ts`,
  `net/protocol/__fixtures__/**`).
- **Inputs:** `mysteria-server/docs/PROTOCOL.md` (§2, §3, §6, §10, §11), SECURITY-AUDIT §4.5
  (socket auth), legacy `src/services/socketService.js` for behaviour only.
- **Interfaces provided:** `GameConnection` (existing), `createGameSession(auth: AuthService):
  GameSession` with `status$`, `onlinePlayers$`, `findGame()`, `cancelSearch()`,
  `startAIGame(difficulty)`, `attemptReconnect()`, `onGameStart(cb: (conn, firstSnapshot) => void)`,
  `close()`. Buffers `gameState`s that arrive **before** `joinGameResponse` (AI games) and
  uses `gameState.gameId` (PvP `gameId` may be `{}`).
- **Depends on:** WP-DATA `AuthService` (token, session changes). Server: WP-SRV-GAME golden
  logs, WP-SRV-META socket auth (`auth` function, `auth:refresh`, version gate).
- **Acceptance:** 11, 13, 14, 16 (B11: emit `gameEnded`), 17–19, 81, 82 (B12), 83 (B12), 76
  (server `error` mapped to `rejected`, B3); golden logs replay with **0 desyncs**; adapter is
  still the only module with wire field names (WP-QA lint zone).

### WP-MATCH — domain, director, presenters, interaction

- **Goal:** every event type is presented as a readable beat with the right timing; input rules
  are correct; no desyncs.
- **Owns:** `src/core/**`, `src/domain/**`, `src/match/**`, `src/dev/scripts/**`.
- **Inputs:** PROTOCOL §5, §8 (40 event types), §9; PARITY §2, §3.6; TARGETING-PROPOSAL §6.
- **Interfaces provided:** `MatchController`, `Director`, `BeatRule`, cue map (`match/cues.ts`),
  interaction machine inputs/feedback, `useMatch`/`useMatchState`, `ScriptBuilder`.
  New cues are added here on request from WP-BOARD / WP-VFX-* / WP-MATCH-HUD.
- **Depends on:** nothing to start (scaffold). Effect timings from WP-VFX-CONTENT via the
  registry.
- **Acceptance:** a beat rule and a playground script for every event type and every visual
  group of PARITY §3.2; 20–35, 45, 50, 53–60, 63, 64, 66, 68, 69, 85 presented with the right
  data; B6 (own actions shown), B15 (final blow uses the right snapshot), B17 (targets only on
  my turn); reconnect mid-beat and hidden tab recover without desync; unit tests for every
  rule.

### WP-RENDER — canvas, camera, materials, textures, post, quality

- **Goal:** the rendering foundation every scene builds on, within the perf targets.
- **Owns:** `src/scene/canvas/**`, `src/scene/camera/**`, `src/scene/layout/**`,
  `src/scene/anchors/**`, `src/scene/materials/**` (incl. `slots.ts`, `shaders/**` except VFX
  shaders), `src/scene/text/**`, `src/scene/textures/**` (art cache, video pool),
  `src/scene/assets/modelRegistry.ts`, `src/scene/assets/useModel.ts`,
  `src/scene/assets/sets/sandbox.ts`, `src/scene/post/**`, `src/quality/**`,
  `src/dev/panels/perf.tsx`. Folds `src/three/sandbox/**` checks into the playground and asks
  the migration engineer to delete it.
- **Inputs:** style bible (references/C/notes.md §1.2–1.4, §2), ARCHITECTURE §6, §8.
- **Interfaces provided:** `CanvasHost`, `CameraRig`, `computeFraming`, layout functions,
  `createToonMaterial`, `createOutlineMaterial`, `materialForSlot(slot, side)`, unlit art
  material, `GameText`, `useCardArt`, `useCardVideo`, `useModel`, `PostFX`, `useQuality`,
  `perfMonitor`.
- **Depends on:** WP-CARDART for size variants (works with 256 px until then).
- **Acceptance:** 10 (portrait framing), 108 (art renders); perf targets ARCHITECTURE §8 on the
  stress script; context loss/restore in the playground (`WEBGL_lose_context`) recovers;
  tier step-down works; no third-party requests (network log); bloom only on emissive.

### WP-BOARD — battlefield objects and direct manipulation

- **Goal:** tokens, heroes, hand, cards, secrets, mana, decks and End Turn as interactive 3D
  objects driven by the presented snapshot and cues; drag/aim/tap input wired to
  `controller.input`.
- **Owns:** `src/scene/board/**` (Battlefield, Token, HeroMedallion, HeroPowerButton, HandRig,
  OpponentHand, Card3D, SecretStack, ManaBar, DeckPile, EndTurnCrystal, AimArrow, SlotGhost,
  TargetRing, token overlays DS/frozen/taunt using WP-VFX-CORE materials), `src/scene/placeholder/**`
  (delete when replaced), `src/dev/playground/**` (+ `src/dev/panels/` glob registry).
- **Inputs:** ARCHITECTURE §5, §6; WP-ASSET-PIECES GLBs (primitives until then);
  style bible §1.5, §1.6 (summon, attack).
- **Interfaces provided:** `<MatchScene controller>`; pointer proxies; anchors for every entity.
- **Depends on:** WP-RENDER (materials, layout, art), WP-MATCH (cues, machine), WP-ASSET-PIECES
  (final models), WP-VFX-CORE (overlay materials).
- **Acceptance:** 36, 37 (insertion position), 38, 40, 41 (cost colours), 47, 50, 51, 52 (B17),
  54 (shield visible), 61, 62 (B4), 66 (B8), 70, 71, 72, 73, 74 (inspect hook), 10, B10 (no
  hand jitter); touch: tap-tap works on a phone viewport; 60 fps with 7 v 7 at medium.

### WP-VFX-CORE — effect runtime

- **Goal:** the primitives of `EffectLayer` running on the GPU within budgets.
- **Owns:** `src/vfx/types.ts`, `src/vfx/registry.ts`, `src/vfx/themes.ts`,
  `src/vfx/runtime/**` (particles, projectiles, ribbons, beams, shockwaves, decals, flashes,
  columns, numbers, shatter, overlay materials, `shaders/**`), `src/vfx/custom/**`,
  `src/assets/textures/vfx/**`.
- **Inputs:** style bible §1.6, §2; ARCHITECTURE §7; WP-ASSET-PIECES `token.shatter` GLB.
- **Interfaces provided:** `<VfxLayer>` (replaces the scaffold one), `spawnEffect(id, anchors)`,
  overlay materials (`createDivineShieldMaterial`, `createFrostShellMaterial`), particle
  presets atlas.
- **Depends on:** WP-RENDER (anchors, quality), WP-MATCH (cues).
- **Acceptance:** all layer kinds visible in a playground "VFX gallery" script; particle and
  effect budgets enforced per tier; 54 (shield pop), 58 (shatter) primitives; reduced motion
  rules (ARCHITECTURE §6.12); zero per-frame allocations in the runtime (heap profile flat).

### WP-VFX-CONTENT — effects for every card, power and keyword

- **Goal:** every spell, power, battlecry, deathrattle, secret and keyword has its themed effect.
- **Owns:** `src/vfx/effects/**`, `src/vfx/catalog/**`.
- **Inputs:** PARITY §3 (catalogue, §3.4.1 elements, §3.6 targeting), style bible §1.6,
  TARGETING-PROPOSAL §6.3 (random vs chosen look).
- **Depends on:** WP-VFX-CORE v1; WP-MATCH for new cues.
- **Acceptance:** 24, 25, 27, 28, 29, 30, 33, 35, 45, 53, 55, 56, 57, 58, 59, 63, 67, 68 each
  visibly distinct in playground scripts; generic fallback per element for anything not
  listed.

### WP-MATCH-HUD — match screen and DOM HUD

- **Goal:** the match screen around the canvas: turn banner, End Turn label, mana/deck
  numbers, notices, combat log, chat, emotes, inspect panel, surrender, opponent disconnect,
  game over, rewards.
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
  bake, validation helpers), `tools/blender/make_sandbox_gem.py`, `docs/ASSETS.md`.
  Requests `"assets:build"` and `"assets:check"` scripts in `package.json`.
- **Inputs:** ARCHITECTURE §9.
- **Acceptance:** `npm run assets:build -- <set>` rebuilds a set headless; `assets:check`
  fails on budget/naming/external-file violations; `docs/ASSETS.md` with a worked example.

### WP-ASSET-BATTLEFIELD — board and environment

- **Owns:** `tools/blender/board/**`, `src/assets/models/board/**`,
  `src/scene/assets/sets/board.ts`, `src/scene/environment/**`, `src/assets/textures/board/**`.
- **Goal:** the Arcane Sanctum board (moonstone slabs, ley-line grooves with emissive mask,
  rune circles at 7+7 slots matching `dimensions.ts`), void backdrop, ambient motes;
  `lod0`/`lod1`.
- **Acceptance:** budgets (≤ 60k / 25k tris), painted light baked, readable art and numbers on
  top (style bible risk 2), matches the battlefield reference; ambient off on `low`.

### WP-ASSET-PIECES — tokens, heroes, cards, props

- **Owns:** `tools/blender/pieces/**`, `src/assets/models/pieces/**`,
  `src/scene/assets/sets/pieces.ts`.
- **Goal:** token seal (frame, art window, attack/health gems, outline hull, anchors),
  `token.shatter` (12–20 chunks), hero medallion, hero power button, card mesh, deck pile,
  mana crystal, End Turn crystal, secret sigil, taunt wall, frozen shell mesh.
- **Acceptance:** budgets ARCHITECTURE §9; anchor empties present; material slots mapped;
  visible in the playground via WP-BOARD.

### WP-ASSET-CARDBACKS — nine card backs

- **Owns:** `tools/blender/cardbacks/**`, `src/assets/models/cardbacks/**`,
  `src/assets/images/card-backs/**`, `src/scene/assets/sets/cardbacks.ts`,
  `src/scene/cardBacks/**` (`CardBackDef` registry, `CardBackMaterial`, animated shaders).
- **Goal:** 9 designs by rarity (common static … legendary animated: glow, particles,
  holographic sheen) — PARITY 105.
- **Acceptance:** each back renders in hand, deck pile, opponent hand and a 2D preview
  (`renderCardBackPreview(slug)` for menus); legendary effects off on `low`.

### WP-ASSET-MENU-PACK — menu backdrop and card pack

- **Owns:** `tools/blender/menu/**`, `tools/blender/pack/**`, `src/assets/models/{menu,pack}/**`,
  `src/scene/assets/sets/{menu,pack}.ts`, `src/scene/backdrops/**`.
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
  `src/assets/fonts/**`, `public/fonts/**` (troika unicode fallback set), `index.html`.
- **Goal:** tokens, components (ARCHITECTURE §10.2), self-hosted fonts, router with lazy
  screens and route registry, `ScreenFrame` with footer slot filled by `LegalFooter`,
  `LegalGate` mounted after login, settings screen (audio, graphics tier, motion,
  colour-blind, animation speed, legal section), toast host, error boundary, 3D-backdrop
  host. Removes the Google Fonts link from `index.html` (and moves legacy fonts to self-hosted
  files) before the flip.
- **Depends on:** WP-LEGAL components (stub until delivered), WP-AUDIO (volumes), WP-RENDER
  (quality store).
- **Acceptance:** 7 (chrome), 8 (with WP-AUDIO), 107, accessibility (44 px, focus, contrast,
  reduced motion); a component gallery at `?v2=1&dev=ui`; no third-party font requests.

### WP-MENUS-A — auth, home, play

- **Owns:** `src/screens/auth/**`, `src/screens/menu/**`, `src/screens/play/**`,
  `src/screens/tutorial/**`.
- **Goal:** login, register (with WP-LEGAL `ConsentCheckbox`), home menu over the 3D backdrop,
  matchmaking, AI difficulty picker, online players, tutorial, community link, logout.
- **Depends on:** WP-UI v1, WP-DATA v1, WP-NET session, WP-LEGAL, WP-ASSET-MENU-PACK backdrop.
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
  validation mirrors `save_deck` rules (UX only).

### WP-STORE — store and pack opening

- **Owns:** `src/screens/store/**`, `src/screens/packs/**`, `src/scene/packOpening/**`.
- **Acceptance:** 100, 101, 102, 103 (B27); pack opening is a 3D scene (tear, rarity light
  pillars, flip per card, legendary moment) with a skip; works on `low`.

### WP-AUDIO — sound

- **Owns:** `src/audio/**`, `src/assets/sounds/v2/**`.
- **Goal:** packs for all new SFX (damage tiers, heal, death, freeze, shield pop, summon by
  rarity, legendary, deny, hover, flip, pack stages, turn), voice lines on `game.start`,
  music crossfade between menu and match.
- **Inputs:** `remake-design/sfx-work`, `remake-design/staging/sfx`.
- **Acceptance:** 8, 65, 106, 107; no stacking > 3 identical sounds per 100 ms; autoplay
  unlock works on iOS Safari.

### WP-DATA — data services

- **Owns:** `src/data/**` (incl. `data/react/useResource.ts`).
- **Goal:** complete the services (ARCHITECTURE §12) and switch each method to its
  SECURITY-AUDIT §4.4 RPC as WP-SRV-META ships them; caching/invalidation helper.
- **Acceptance:** 3, 4 (data present after registration), 86 (refresh after a match), 87–89
  (values displayed come from the DB), 99 and 103 (errors surfaced as messages); no Supabase
  import outside `src/data/supabase/`; no user id parameters on writes once RPCs exist.

### WP-LEGAL — legal pages, footer, consent

- **Owns:** `src/legal/**` (`versions.ts`, `links.ts`, `LegalFooter.tsx` + `LegalLinks`,
  `ConsentCheckbox.tsx`, `LegalGate.tsx` / `LegalAcceptancePrompt.tsx`, `PrivacyNotice.tsx`),
  `src/screens/legal/**` (in-app viewers), `tools/legal/**`, `docs/legal/**`,
  `public/legal/**`. Requests `/privacy` and `/terms` rewrites in `vercel.json` and a
  `"legal:build"`/`"legal:check"` script (prebuild) in `package.json`.
- **Inputs:** `remake-design/legal/*` (LEGAL-NOTES §6 checklist, registration-consent §5).
- **Acceptance:** every LEGAL-NOTES §6 item: pages reachable logged out at `/privacy` and
  `/terms`; build fails on `[TO CONFIRM` or version mismatch; footer on every menu screen
  logged out and in (phone landscape inside the menu panel); no footer over the battle (Legal
  section in match settings); exact consent copy, unchecked by default, native checkbox,
  `role="alert"` errors; acceptance record in `user_metadata.legal`; prompt for existing
  accounts; storage-key table matches ARCHITECTURE §10.6.

### WP-QA — tests, tooling, parity, cleanup

- **Owns:** `e2e/**`, `playwright.config.ts`, `docs/TESTING.md`, `docs/PARITY-RESULTS.md`,
  `.github/**` (if CI is added). Requests ESLint import zones (ARCHITECTURE §2.1),
  `no-restricted-syntax` for `dangerouslySetInnerHTML`, CSP/security headers in
  `vercel.json`, and the `e2e` script.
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
- **Goal:** the event stream and view contract in PROTOCOL.md, plus: targeting hints
  (`hand[i].targeting`, `hero.abilityTargeting`, §9) and chosen targets per
  TARGETING-PROPOSAL (after owner approval, with the spell rebalance), `player.cardBack` in the
  view, emote relay (`emote` → opponent, rate-limited), surrender (§7), draw handling (B20),
  B1 (escape names in logs or drop HTML logs), B2, B9, B16, AI pacing (≥ 0.6 s per AI
  action), golden `gameState` logs exported to the client's
  `src/net/protocol/__fixtures__/` (handed to WP-NET).
- **Acceptance:** PROTOCOL.md matches the code (server tests); 21–35, 44, 46, 48, 49, 60, 63,
  64, 84 on the server side.

### WP-SRV-META — accounts, economy, security

- **Owns:** `server.js` (socket auth handshake, version gate, legal gate, REST, match-result
  recording) and server `db/**` in `mysteria-server`; new SQL files
  `remake-design/sql/02_*.sql` onward (the owner runs them).
- **Goal:** SECURITY-AUDIT §4 phases 1–4: RPCs (§4.4), `handle_new_user` (profile, 500 gold,
  starter collection, **default deck**, default back), card-back tables and seed of the 9
  backs with unlock rules, `record_match_result` from the server, revoked direct writes,
  socket auth function + `auth:refresh` + `clientVersion` gate, `legal_acceptance_required`
  on `joinGame`/`startAIGame`, `delete_my_account()`.
- **Acceptance:** 3, 4, 84 (recorded like a loss), 87, 88, 100–105 server side; SECURITY-AUDIT
  verification queries pass on a local copy; 1.x keeps working until Phase 4.

---

## 4. Interfaces between packages (summary)

| Producer → consumer | Contract | Where |
|---|---|---|
| WP-NET → WP-MATCH | `GameConnection`, `MatchMessage` | `src/net/GameConnection.ts` |
| WP-MATCH → WP-BOARD / WP-VFX-* / WP-AUDIO / WP-MATCH-HUD | cues (`CueMap`), `MatchStore`, `InteractionInput`/`Feedback` | `src/match/cues.ts`, `store/matchStore.ts`, `interaction/machine.ts` |
| WP-VFX-CONTENT → WP-MATCH | effect timings | `src/vfx/registry.ts` (`effectTiming`) |
| WP-RENDER → all 3D WPs | layout, materials, anchors, art, models, quality | `src/scene/*`, `src/quality/*` |
| WP-ASSET-* → WP-BOARD / WP-VFX-CORE / screens | GLBs + `ModelDef` ids | `src/scene/assets/sets/*.ts` |
| WP-CARDART → WP-RENDER / WP-DECKS / WP-STORE | `getCardArtUrl(key, size)`, `getCardArtFocus` | `src/lib/cardAssets.ts` |
| WP-DATA → screens, WP-NET | `Services` | `src/data/services.ts` |
| WP-LEGAL → WP-UI / WP-MENUS-A / WP-MATCH-HUD | `LegalFooter`, `LegalLinks`, `ConsentCheckbox`, `LegalGate`, versions | `src/legal/*` |
| WP-UI → all screens | components, tokens, router registry, `ScreenFrame` | `src/ui/*`, `src/app/*` |
| WP-AUDIO → everyone | `audio().play(id)`, sound ids | `src/audio/*` |
| WP-SRV-GAME → WP-NET | PROTOCOL.md, golden logs | server `docs/PROTOCOL.md` |
| WP-SRV-META → WP-DATA / WP-NET | RPC names/params, socket auth | `remake-design/SECURITY-AUDIT.md` §4, SQL files |
