# Mysteria 2.0 — Client architecture

Status: **binding** for every work package in `docs/WORK-PACKAGES.md`. Change a decision here
only by editing this file in the same commit as the code that needs it, and say why in the commit
body. "Must" is binding, "should" is the default you may deviate from with a reason in the code.

**Amendment 1 (2026-12-19)** applies the accepted findings of the independent review of the
scaffold (`remake-design/handover/review-architecture.md`: A1–A10, B1–B4, R1–R3, L1–L3, F1, F2)
and the team decisions taken since; §15 lists what changed.

Inputs this document is built on (read them, do not copy them):

| Input | Where | Used for |
|---|---|---|
| Wire protocol | `mysteria-server/docs/PROTOCOL.md` (server branch `remake-2.0`, kept current by WP-SRV-GAME) | §4 — only `src/net/protocol/` knows it |
| Meta/economy API | `mysteria-server/docs/BACKEND-DESIGN.md` (§7.2 client RPCs, naming rules, legal records) | §10.6, §12 |
| Feature parity | `remake-design/PARITY.md` (§8 checklist items 1–111, bugs B1–B27) | acceptance criteria |
| Security target model | `remake-design/SECURITY-AUDIT.md` §4 | §12 data layer |
| Legal drafts and UI checklist | `remake-design/legal/` (`LEGAL-NOTES.md` §6, `registration-consent.md`) | §10.6 |
| Targeting rules and UX | `remake-design/TARGETING-PROPOSAL.md` §6 | §5 |
| Art direction C "Arcane Sanctum" | `remake-design/references/C/notes.md` (style bible §1, feasibility §2); target images `battlefield.png`, `menu.png`, `pack-opening.png` | §6, §7, §10 |
| Team workflow and tools | `remake-design/TEAM-RULES.md` (worktrees, ports, delivery), `docs/DEV.md` (ports, `npm run shot`, gates) | §1, §13 |
| Scaffold review | `remake-design/handover/review-architecture.md` | amendment 1 |

Owner rules that shape the code: the server is authoritative for everything; units **can attack
the turn they are played** (no summoning sickness, except cards whose text says otherwise —
PARITY 48/49); targeting comes from the server (never derived client-side); legacy 1.x stays
the default until 2.0 reaches parity.

---

## 1. Goals and hard constraints

- **Stack:** Vite 8, React 19.3, TypeScript 6 (strict), three r187, @react-three/fiber 9,
  drei 10, @react-three/postprocessing, zustand 5, howler, socket.io-client 4, supabase-js 2.
  No new runtime dependency without a line in the commit body saying why (WP-QA reviews).
- **Performance:** 60 fps on a mid desktop GPU (GTX 1060 / Iris Xe class) at tier `high`/`medium`;
  ≥ 30 fps on a mid phone (2021 Android, iPhone 11) at tier `low`. First menu paint must not
  load three.js (§2.3).
- **No third-party requests at runtime** (LEGAL-NOTES G2, privacy): no Google Fonts, no drei
  `Environment` presets, no drei default `Text` font, no CDN Draco/Basis/KTX2 decoders, no
  analytics. Fonts, decoders and textures are self-hosted. Allowed hosts: the app's own origin,
  the Supabase project, the game server (`*.onrender.com` today).
- **Server authoritative:** the client never decides game outcomes, prices, rewards or
  ownership. It renders snapshots and events, and sends intents.
- **Ports:** port 3000 belongs to another project of the owner — never use or stop it. Each
  engineer runs the client and server on the ports from their brief
  (`npx vite --port <port> --strictPort`, server with `PORT` / `CORS_ORIGIN`); see TEAM-RULES §3
  and `docs/DEV.md` §1.
- **Legacy coexistence:** 2.0 is the default app since the flip (§14). 1.x (`src/App.jsx`,
  `src/components`, `src/services`, …) is still in the repo, unchanged, reachable only with
  `?v2=0` until its removal.

---

## 2. Module map and dependency rules

### 2.1 Layers

```
            app ───────────────► screens ──► ui
             │                     │  │
             │                     │  └────► data ──► (supabase)
             ▼                     ▼
        match/react ◄── hud    scene ──► vfx/runtime ──► vfx (data)
             │                   │            │
             ▼                   ▼            ▼
           match ─────────────► (cues, store)        audio   quality   settings
             │
     ┌───────┴────────┐
     ▼                ▼
    net ───────────► domain ──► core
 (net/protocol is the only module that knows the wire format)
```

| Module | Contains | May import | Must not import |
|---|---|---|---|
| `core/` | emitter, clock, rng, log | nothing | anything |
| `domain/` | game types, snapshot, events, intents, pure reducer, rule helpers | `core` | React, three, net, data |
| `net/` | `GameConnection` interface, mock connection; `net/protocol/` wire mapping and socket connection; `net/session/` socket lifecycle | `domain`, `core` | React, three, `match` |
| `vfx/` (root, `effects/`, `catalog/`) | declarative effect descriptions, element themes, registry (`registry.ts` uses `import.meta.glob`) | `domain/types`, `core` | three, React |
| `match/` | director, presenters (beat rules), cues, interaction machine + highlight selector, match store, `MatchController` | `domain`, `net` (interfaces), `vfx/types` (types only), `core` | three, React (except `match/react/`), `scene`, `hud`, **`vfx/registry` or any other `import.meta.glob` module** (effect timings are injected, rule 3) |
| `scene/` | everything inside the canvas | `match`, `domain`, `vfx`, `quality`, `settings`, `ui/tokens`, `lib`, `core` | `net`, `data`, `screens`, `hud` |
| `vfx/runtime/` | three.js implementation of effect layers; persistent ribbon/decal primitives; low-tier glow sprites | `vfx`, `scene` (anchors, materials, layout), `quality`, `match/cues` (types), `match/react` (`useMatch` to subscribe to the cue bus) | other `match` internals |
| `hud/` | DOM over the match canvas (turn banner, end turn, chat, log, inspect panel, surrender, own-connection overlay) | `match`, `domain`, `ui` (incl. `ui/sound` for UI clicks), `scene/anchors` (read-only projection), `settings` | `net`, `data`, `audio` (match sounds are WP-AUDIO's, rule 6), three objects other than reading anchors |
| `screens/` | menus, deck builder, store, pack opening, profile, leaderboard, auth, settings | `data`, `ui`, `audio` (`useAudioScene`, `audio().play`), `settings`, `quality`, `legal`, `app` routing hooks; `net/session` (play screen: matchmaking, presence); lazy `scene/` backdrops | `net/protocol`, legacy `src/services`, Supabase directly |
| `data/` | service interfaces, Supabase implementations, naming rules (`rules.ts`); `data/react/` hooks (`useResource`) | `domain/types`, `core`, supabase-js | three; React outside `data/react/` |
| `ui/` | design tokens and DOM components | `core` | `data`, `net`, `match`, three |
| `audio/` | AudioManager, registry (lazy packs), `audio()` facade; `audio/match/` (cue → sound binding), `audio/react.ts`, `audio/dev/` | `settings`, `core`, howler; `audio/match/` also `match` (cue and store types), `domain`, `vfx` (registry/catalog, pure data), `scene/layout/dimensions` (stereo pan) | three; React outside `audio/react.ts` and `audio/dev/` |
| `settings/` | persisted settings store | `core` | `quality` and everything else |
| `quality/` | tiers, detection, quality store, perf monitor | `core`, `settings` (override, persisted tier floor) | the rest |
| `legal/` | version constants, links, `LegalFooter`, `ConsentCheckbox`, `LegalGate` | `ui`, `data` (interfaces via `getServices`) | `net`, Supabase directly |
| `lib/` | shared helpers kept from 1.x migration (`cardAssets`, `preloadRecovery`) | nothing app-specific | — |
| `app/` | V2 root, router, dev-tool loader, feature flag, error boundary, providers, loading / no-WebGL / app-error screens | everything above | legacy |
| `dev/` | dev tools (`dev/<name>/index.tsx`), scripted matches, debug panels | anything | — nothing imports `dev/` except the dev-tool loader in `app/` behind `__MYSTERIA_3D_SANDBOX__` |
| legacy (`App.jsx`, `components/`, `services/`, `game/`, `utils/`, `styles/`, `config.js`, `constants.js`, `three/sandbox/`) | 1.x | itself, `lib/` | any 2.0 folder |

Rules:

1. **Only `src/net/protocol/` reads or writes wire field names** (`playerIndex`, `cardIndex`,
   `isHeroTarget`, `hand[i].targeting`, …). Everything else speaks `domain`.
2. **Only `src/data/supabase/` imports `@supabase/supabase-js`** in 2.0 code (`net/session`
   receives the access token through `AuthService`).
3. `domain`, `match` (minus `match/react`), `net`, `data` (minus `data/react`) and the `vfx`
   data files (`types`, `themes`, `effects/`, `catalog/`) are framework-free and **must run in plain Node** (Vitest node environment, replay
   harnesses): no `import.meta.glob` modules (`vfx/registry`, `audio/registry`,
   `modelRegistry`), no DOM or three.js at import time. Effect timings reach the director
   through the `effectTiming` option, which the app and the playground fill from `vfx/registry`.
4. Shared files have exactly one owner WP (see `WORK-PACKAGES.md`); others extend through the
   registries below, never by editing the owner's file.
5. Enforcement: `no-restricted-imports` zones in `eslint.config.js` mirroring this table
   (WP-QA writes the zone list, the tooling engineer applies it). Scaffold drift to remove:
   `settings` ↔ `quality` cycle (WP-UI drops the import in `settings`), `Director` importing
   `vfx/registry` (WP-MATCH injects timings).
6. **In-match sounds are played only by `audio/match/`** (WP-AUDIO) reacting to cues and the
   match store. Scene, VFX and HUD never play match sounds; HUD and screens play UI sounds
   through `ui/sound.ts`.

### 2.2 Extension points (registries)

| Registry | Add a file | Exports | Read by | Who adds files |
|---|---|---|---|---|
| VFX effects | `src/vfx/effects/<group>.ts` | `effects: EffectDescriptor[]` | `vfx/registry.ts` (glob) | WP-VFX-CONTENT (WP-VFX-CORE demo effects live in `src/dev/vfx/`) |
| Card → effect mapping | `src/vfx/catalog/cardEffects.ts` today; split into `src/vfx/catalog/cards/<element>.ts` globbed by `cardEffects.ts` when it grows | `cardEffects: Record<cardName, CardEffects>` | presenters (injected lookup), runtime, `audio/match` | WP-VFX-CONTENT |
| Beat rules | `src/match/presenters/rules.ts` (may split into `rules/<name>.ts`) | `BeatRule`, listed in `DEFAULT_BEAT_RULES` (`presenters/index.ts`) | director | WP-MATCH only; others request (WORK-PACKAGES §5) |
| Cues | `src/match/cues.ts` (`CueMap`) | cue names and params | everyone presenting | WP-MATCH only; others request (WORK-PACKAGES §5) |
| GLB models | `src/scene/assets/sets/<set>.ts` | `models: ModelDef[]` | `modelRegistry.ts` (glob) | **each asset WP adds its own set file** (folder owned by WP-RENDER; the registry is designed for it) |
| Sound packs | `src/audio/packs/<pack>.ts` | pack definition (`ui`, `menu`, `match`, `store`, …) | `audio/registry.ts` (lazy glob) | WP-AUDIO only |
| Card backs | `src/scene/cardBacks/backs/<slug>.ts` | `CardBackDef` | `scene/cardBacks/registry.ts` (glob) | WP-ASSET-CARDBACKS only (slugs fixed by the catalogue, §10.5) |
| Screens/routes | `src/screens/<area>/routes.ts` | `routes: RouteDef[]` | `app/router.ts` (glob) | the WP that owns `screens/<area>` |
| Dev tools | `src/dev/<name>/index.tsx` | default export (React component) | dev-tool loader in `app/` (`?dev=<name>`, §13) | the WP that owns `src/dev/<name>/` (WORK-PACKAGES) |
| Dev scripts | `src/dev/scripts/<wp>-<name>.ts` | `script: MatchScript` | playground (glob) | **any WP** (folder owned by WP-MATCH; open registry — prefix the file with your WP name) |

Registries use `import.meta.glob(..., { eager: true })` for pure-data files and lazy glob for
code that pulls three.js or audio data. Tests (`*.test.ts`) are excluded from globs. Adding a file
to a registry folder you do not own is allowed **only** where the last column says so (model
sets, dev scripts); everything else goes to the owner (WORK-PACKAGES §5).

### 2.3 Chunks and loading

- `src/index.jsx` picks one app: 2.0 (`resolveAppVersion` = `v2`, the default) or legacy
  (`?v2=0`). Both apps are dynamic imports, so neither ships in the other's bundle and only one
  Supabase/GoTrue client exists per page.
- 2.0 entry chunk (`app/V2Root`) = React shell, tokens, router, auth screens, footer, legal.
  **No three.js in it.** `scene/canvas/CanvasHost` and everything under `scene/`, `vfx/runtime/`,
  postprocessing and drei load as a lazy chunk on the first screen that needs 3D (menu backdrop
  after first paint, match, pack opening).
- Lazy chunks rely on `lib/preloadRecovery.ts` (installed in `index.jsx`) for stale-deploy
  reloads; do not add another recovery path. The app-choosing dynamic imports in `index.jsx`
  must also handle a failed load with a minimal reload message (tooling engineer, review F1).
- While the 3D chunk loads, screens show WP-UI's loading state; if WebGL is unavailable, the
  match and pack-opening screens show WP-UI's no-WebGL screen (menus keep their painted
  backdrop). Uncaught errors end in WP-UI's app error screen.
- Each screen area is its own lazy chunk (`screens/decks`, `screens/store`, …).
- Preloading: when matchmaking starts, the client preloads the match chunk, board GLBs and both
  heroes' art (`preloadModels`, `cardArtCache().preload`).

---

## 3. Folder layout and naming

```
src/
  app/            V2Root, router (route registry), dev-tool loader, featureFlag, ErrorBoundary,
                  providers, loading / no-WebGL / app-error screens, ShellPlaceholder (temp)
  core/           emitter, clock (GameClock), rng, log
  domain/         types, constants, cards, entities, snapshot, events, intents, reducer, compare, rules/
  net/            GameConnection, MockGameConnection
    protocol/     wire.ts (wire types), toDomain.ts, toWire.ts, SocketGameConnection.ts
    session/      (WP-NET) socket factory, auth handshake, matchmaking, reconnect, presence
  match/          MatchController, cues
    director/     Director, planner, policy
    presenters/   rules, timings, index (DEFAULT_BEAT_RULES)
    interaction/  machine (pure input state machine), highlight selector
    store/        matchStore
    react/        context + hooks
  scene/
    canvas/       CanvasHost (the one <Canvas>), FrameDriver, context-loss overlay
    camera/       framing (pure), CameraRig
    layout/       dimensions, boardLayout, handLayout
    anchors/      world anchors for HUD/VFX
    materials/    slots.ts (slot contract), toon, outline, art, shaders/ (incl. rune ring, ley link)
    text/         fonts, GameText
    textures/     cardArtCache, useCardArt, video
    assets/       modelRegistry, useModel, sets/
    board/        (WP-BOARD) Battlefield, Token, Hero, HandRig, Card3D, AimArrow, SlotGhost,
                  rune rings, ley links, blob shadows…
    environment/  (WP-ASSET-BATTLEFIELD) static board + void + ambient
    cardBacks/    (WP-ASSET-CARDBACKS) catalog, registry, backs/<slug>.ts, materials, aura, preview/
    backdrops/    (WP-ASSET-MENU-PACK) 3D menu/store backdrops
    packOpening/  (WP-STORE) pack-opening scene
    post/         (WP-RENDER) PostFX per tier
    placeholder/  scaffold scene (deleted when scene/board reaches parity)
  vfx/            types, registry, themes, effects/, catalog/, runtime/
  hud/            (WP-MATCH-HUD) DOM over the match canvas
  screens/        auth/, menu/, play/, decks/, collection/, store/, packs/, profile/,
                  leaderboard/, challenges/, settings/, legal/
  ui/             tokens, components/ (Button, Panel, Modal, Toast, Tooltip, …), fonts.css,
                  global.css, sound.ts (UI sound ids), art/, gallery/
  legal/          versions, links, LegalFooter, ConsentCheckbox, LegalGate
  data/           types, services, rules (naming rules), index, supabase/, react/
  audio/          AudioManager, registry (lazy packs), index (audio()), react.ts, match/, dev/, packs/
  quality/        tiers, detect, qualityStore, (WP-RENDER) perfMonitor
  settings/       settingsStore
  lib/            cardAssets (+ variants), preloadRecovery          ← shared with legacy
  assets/
    fonts/        <family>/ font files + OFL.txt (self-hosted, imported with ?url / CSS)
    models/<set>/ GLB outputs of tools/blender (committed)
    images/, videos/, sounds/, music/   ← existing 1.x assets (kept)
  dev/            <name>/index.tsx dev tools (playground, ui, models, cardbacks, render, backdrops,
                  vfx), scripts/, panels/
tools/
  blender/<set>/  make_*.py (sources of every GLB); blender/_lib/ shared helpers; build-assets.mjs
  legal/          Markdown → public/legal/*.html (DRAFT banner), release check
  audio/          (WP-AUDIO) SFX import and loudness/manifest checks
  cardart/        (WP-CARDART) art variant generation
  shot.mjs        (tooling) screenshot tool, `npm run shot`
docs/             ARCHITECTURE.md, WORK-PACKAGES.md, DEV.md (tooling), ASSETS.md (WP-ASSET-PIPELINE),
                  TESTING.md (WP-QA), legal/ (WP-LEGAL)
```

Naming:

- React components `PascalCase.tsx`, everything else `camelCase.ts`; one component per file;
  CSS Modules `Name.module.css`; tests colocated `name.test.ts(x)`.
- New 2.0 code is TypeScript only. No default exports except lazy-loaded route/screen modules.
- Ids are dotted lower camel: cues `unit.attack`, effects `spell.fireball`, sounds
  `unit.attack.heavy`, models `<set>.<name>` (`board.arena`, `token.frame`), routes `decks.edit`.
- Domain uses **viewer-relative sides** `'self' | 'opponent'`; seat numbers never leave
  `net/protocol`.
- Store selectors return primitives or stable references; components subscribe with
  `useMatchState(selector)`.

---

## 4. Match pipeline

```
socket.io ──wire JSON──► SocketGameConnection ──MatchMessage──► MatchController
                         (net/protocol: toDomain)               │
                                                                ├─ Director.ingest(events, snapshot)
                                                                │     ├─ authoritative snapshot ──► matchStore.authoritative (input + highlights)
                                                                │     ├─ queue → planner (BeatRules) → beats
                                                                │     ├─ commits → reducer → presented snapshot ──► matchStore.presented
                                                                │     └─ cues (transient) ───────────────────────► CueBus ──► scene / vfx / audio / hud
                                                                ├─ interaction machine ◄── pointer/keyboard (scene, hud)
                                                                │     └─ Intent + requestId ──► connection.send ──► toWire ──► socket
                                                                ├─ pending timer (tick) ──► bounce feedback on timeout
                                                                └─ matchStore (notices, chat, rewards, connection, feedback)
```

### 4.1 Domain types (`src/domain/`)

- `GameSnapshot` (`snapshot.ts`): `seq`, `turn`, `activeSide`, `self`/`opponent: PlayerState`
  (hero, mana, maxMana, pendingOverload, bonusMana, hand, deckSize, board units, secrets,
  `cardBack`), `result: GameResult | null` (`winner: Side | null`, `isDraw: boolean`,
  `reason: GameOverReason`, `surrenderedBy`), `hints: ViewerHints`, `isAIGame`.
- **Draw (A4):** a draw is `winner: null, isDraw: true` — on the wire as well (the server no longer
  reports a draw as a seat-0 win); the game-over screen shows "Draw".
- Cards are tracked by `instanceId` (PROTOCOL §1.4: stable across zones, copies/transforms get new
  ids). Hidden cards are `{ instanceId, hidden: true, type? }`; anonymous cards have
  `instanceId: null`.
- **Targeting contract (A8, decided).** The server's player view carries, per hand card,
  `playable: boolean` and `targeting: { mode: 'none' | 'random' | 'chosen', required: boolean,
  validTargets: TargetRef[] }`, and for the hero power `abilityUsable: boolean` and
  `abilityTargeting` (same shape) — PROTOCOL §9. The adapter maps them to
  `ViewerHints.playable[cardId]`, `ViewerHints.targeting[cardId]` and
  `ViewerHints.heroPower { usable, targeting }`. `domain/rules/targets.ts` never derives targets.
  Until the server sends these fields no card has a chosen target, and playability is a
  display-only estimate from turn, mana and the server's current cost.
- `GameEvent` (`events.ts`): discriminated union of the PROTOCOL §8 event types plus
  `unknown { wireType, raw }`. Every event has `seq`. Entity refs: `HeroRef { kind:'hero', side }`,
  `UnitRef { kind:'unit', side, id }`, `CardRef`. Effect events carry `targets?: EntityRef[]`
  (§5.7); `cardPlayed`, `spellCast`, `heroAbilityUsed` and `triggered` also carry an optional
  `target` (the chosen target, A8), so the opponent sees the aim (TARGETING-PROPOSAL §6.3) and
  VFX aim at the real entity even for random effects.
- `Intent` (`intents.ts`): `playCard { cardId, handIndex, position?, target? }`,
  `attack { attackerId, target }`, `heroPower { target? }`, `endTurn`, `surrender`,
  `chat { text }`, `emote { emote }`. Intents carry ids; `toWire` translates to indices against
  the **authoritative** snapshot at send time and attaches the `requestId` (§4.2).
- `applyEvent(snapshot, event)` (`reducer.ts`) is pure and total: unknown events are no-ops.
  Its replay guarantee matches PROTOCOL §5.5; fields outside it (hand cost, playable/targeting,
  canAttack, hasUsedAbility, overload, fatigue) are taken from the snapshot at reconcile and are
  never guessed (review B5).
- **Notices (A3):** server notifications arrive **once** as `{ id, code?, text }`. The adapter
  drops an id it has already delivered; `code` (e.g. `notEnoughMana`, `boardFull`,
  `legal_acceptance_required`) lets HUD and interaction react without parsing text; `text` is
  shown as plain English text.

### 4.2 Protocol adapter (`src/net/protocol/`)

- `wire.ts` declares the wire shapes; `toDomain.ts` maps them (never throws: malformed input
  becomes `unknown` events or is dropped — always logged and counted, never silently, B3);
  `toWire.ts` maps intents.
- `messagesFromGameState(state, base)` turns every `gameState` into `MatchMessage`s:
  - **No base → snapshot (A1).** The first state of a game, the first state after a page
    reload and the answer to `attemptReconnect` — i.e. whenever `lastSeq === 0` or the client
    holds no snapshot of this game — become `snapshot { reason: 'join' | 'reconnect', intro? }`.
    The client adopts it as is (PROTOCOL §10.2); intro events (join only) feed cues
    (`gameStarted` → `game.start`) and are not replayed. A state without a base is **never**
    treated as a batch.
  - **Continuing** (`events[0].seq === lastSeq + 1`) → `batch { events, snapshot, requestId? }`.
  - **Nothing new** → empty `batch` (refreshes hints; may answer a request).
  - **Gap (B2):** the events start after `lastSeq + 1`. The adapter holds the state, sends
    `resync { lastEventSeq }`, and the server replies with the missing events (`eventsSince`);
    if they connect, the missing and the held events play as normal batches. Only when the
    reply still leaves a gap, or nothing arrives within 2 s, does the client adopt the latest
    snapshot (`snapshot { reason: 'resync' }`, desync `gap` logged).
  - A notification for this player → `notice { id, code?, text }`, once per id (A3).
- **Intent correlation (A2).** `send(intent)` attaches a `requestId` (per-connection counter).
  The server answers **every** intent to its sender and names the `requestId`: accepted → the
  resulting `gameState` carries it; refused → a rejection `{ requestId, code, text }` (exact wire
  names in PROTOCOL.md, WP-SRV-GAME). The adapter emits `batch { …, requestId }` or
  `rejected { requestId, code, message }`. Requests that are never answered are handled by the
  controller's timeout (§4.5).
- Legacy fields `animation`, `secretAnimation`, `combatLogMessages` and legacy `id`s are
  ignored (PROTOCOL §10.6).
- `SocketGameConnection` owns the socket handlers for one match and `close()`s them; it maps
  `chatMessage` → `chat` (`own` from the server's sender id, never by comparing usernames, B4),
  `opponentDisconnected`/`Reconnected`/legacy `gameOver` → `opponentConnection`,
  `rewardEarned` → `rewards`.
- `net/session/` (WP-NET) owns the socket itself: auth as a function (`auth: cb => cb({ token,
  clientVersion })`, SECURITY-AUDIT §4.5), `auth:refresh` on token refresh, matchmaking
  (`joinGame`, `cancelSearch`, `startAIGame { difficulty }`), **online presence** (who is online,
  searching, in game — socket state, not a data service), `attemptReconnect { lastEventSeq }`
  (after a reconnect it sends either `attemptReconnect` or `resync`, never both at once, B1),
  and the AI-game quirk: **the first `gameState` arrives before `joinGameResponse`** — the
  session buffers game states per `gameId` from the moment a game is requested and hands them
  to the `SocketGameConnection` it creates (PvP `joinGameResponse.gameId` may be `{}` — use
  `gameState.gameId`).

### 4.3 Director (`src/match/director/`)

The director turns the event stream into a paced show while guaranteeing the board ends exactly
where the server says.

```ts
class Director {
  constructor(opts: {
    rules: readonly BeatRule[];          // presenters, priority order
    initial: GameSnapshot;
    onPresented?(s: GameSnapshot): void; // presented board changed
    onCue?(cue: Cue, meta: CueMeta): void;
    onStatus?(s: DirectorStatus): void;  // queued, activeBeats, busy, inputLocked, rate, seqs
    onDesync?(d: DesyncInfo): void;      // 'gap' | 'mismatch' + diffs
    onBeatStart?(b): void;
    effectTiming?(id: string): EffectTiming; // injected (the app passes vfx/registry's); never imported
    policy?: Partial<PlaybackPolicy>;
    now?(): number;
  });
  reset(snapshot, reason?): void;               // adopt (join, resync, reconnect)
  ingest(events, authoritative): void;          // queue events; a gap that still reaches it
                                                //   (adapter fetch failed, §4.2) → adopt + desync('gap')
  tick(dtSeconds): void;                        // called by the render loop via GameClock
  skipAll(reason?, reportMismatch?): void;      // jump to authoritative
  setHurry(b) / setReducedMotion(b) / setVisible(b): void;
  readonly presented / authoritative / status;
}
```

- **Two snapshots.** `authoritative` = last server snapshot; **all input validation, playable
  and valid-target highlights read it** (A5). `presented` = what the board shows =
  authoritative minus unplayed events; it only advances by `applyEvent` in order, so it can never
  invent state, and it is **display-only** — nothing decides legality from it.
- **Highlight selector (A5).** `selectInteractionView(state)` (`match/interaction/`) =
  f(`store.authoritative` hints, `store.interaction`, `status.inputLocked`) →
  `{ playable, attackers, validTargets, heroPowerUsable }`. Scene and HUD draw highlights only
  from this selector and draw none while `inputLocked`. Input unlocks only after the **last
  commit** of the queued events (the board then shows every authoritative entity; cosmetic tails
  may still play), so a highlight never points at something the board does not show yet.
- **Beats.** `planNextBeat` asks `BeatRule`s (in `presenters/rules.ts`, priority order:
  attack, spell, heroPower, playCard, summon, deaths, draw, effects, simple, generic) how many
  head events form one visual moment and gets a `BeatSpec { kind, duration, hold, commitAt[],
  cues[], blocksInput }`. Beats may overlap after `hold`. Commits always happen before the
  cues scheduled at the same time.
- **Area effects are one beat (A6).** After a root event (`cardPlayed`, `spellCast`,
  `heroAbilityUsed`, `attack`, `secretTriggered`, turn events) the planner takes every following
  event caused by it — grouped by cause/source until the next root event, whatever the
  interleaving of damage, shield pops, stat changes, triggers and deaths — and aims at
  `spellCast.targets` (or the event's `target`). Inside that beat each target gets its own
  sub-cues (projectile, impact, number; staggered ≤ 60 ms), state changes commit at each
  sub-impact, and deaths resolve together at the end of the beat.
- **Cues** (`match/cues.ts`) are transient, typed presentation messages (`unit.attack`,
  `fx.effect`, `number.float`, `camera.shake`, `time.hitStop`, `sfx.play`, `game.over`, …)
  with `CueMeta { beatId, rate }`. Scene, VFX, audio and HUD subscribe to the `CueBus`; they
  never read events.
- **Reconcile.** When the queue drains, `presented` is replaced by `authoritative`; a visible
  difference (`domain/compare.ts`, the §5.5 field set) is a `mismatch` desync: logged, counted
  in the store, and the scene snaps via `board.resync`. Fields outside §5.5 update silently.
- **Policy** (`policy.ts`): rate by backlog (≥12 events 1.6×, ≥25 2.5×), hurry 2.5×, reduced
  motion ×1.25 (shorter, not skipped), skip at ≥80 queued events or after the tab was hidden
  > 2 s with work queued; `maxTickSeconds` 0.25.
- **Time.** `MatchController.tick(realDt)` advances `GameClock` (`core/clock.ts`), which applies
  hit-stop and slow-motion requested by cues, and feeds the director. Animations read
  `clock.delta × meta.rate`.
- **Input lock.** `status.inputLocked` is true while events are queued or a blocking beat has not
  reached its last commit. The interaction machine refuses new intents while locked (feedback
  `locked`), except `surrender` and `chat`.

### 4.4 MatchController and store

`MatchController` (`match/MatchController.ts`) is the single object a match screen creates:
`new MatchController({ connection, initial?, rules?, policy?, effectTiming?, now?, onBeatStart? })`
→ `store` (zustand vanilla), `cues`, `clock`, `director`, `input(input)`, `tick(dt)`,
`setVisible`, `setReducedMotion`, `setHurry`, `dismissNotice`, `dispose`. React reaches it
through `MatchContext` (`match/react`). The store holds `presented`, `authoritative`, `status`,
`interaction`, `feedback`, `notices` (max 4, deduped by id), `chat` (max 100), `emote`,
`rewards`, `opponentConnection`, `connection`, `desyncs`. `tick` also runs the pending-intent
timer (§4.5).

### 4.5 Optimistic vs confirmed

- **Nothing that changes game state is optimistic.** A played card does not leave the hand in the
  presented snapshot until the server's `cardPlayed` arrives.
- **Visual pre-commit only:** while an intent is `pending`, the scene keeps the dragged card or
  aimed unit where the player released it (hovering ghost at the slot, arrow frozen on the
  target), so the confirmed beat continues from there. Typical latency is hidden by the beat's
  wind-up.
- **Answers and timeout (A2).** An intent stays `pending` with its `requestId` until the server
  names it: accepted → pending ends when its beat starts (immediately for an empty batch);
  rejected → feedback `bounce` (the card flies back to its hand slot, the arrow retracts) and a
  short toast with the server text. The **controller** enforces `PENDING_TIMEOUT_MS` (6 s) in
  `tick`, not on the next input: on expiry it emits `bounce`, a "No answer from the server"
  notice and a resync. A snapshot reset (reconnect, resync) also ends a pending intent with
  `bounce`. No modal.

---

## 5. Interaction model

Pure state machine in `match/interaction/machine.ts` (unit-tested), fed by scene pointer
handlers and HUD/keyboard. Modes: `idle`, `card` (card picked from hand; phases `drag`,
`armed` and `place` — a unit placed at a slot while its battlecry is aimed), `attack` (unit
picked), `heroPower`, `pending` (intent sent, waiting for its `requestId`).

| Gesture | Desktop | Touch |
|---|---|---|
| Inspect | hover a hand card: it rises and enlarges (no delay); hover a unit/hero/secret for 350 ms: inspect panel with full card at 1024 px and keywords; right-click pins it | long-press 400 ms opens the inspect panel; tap outside closes |
| Play unit | drag from hand over own board half; a gap opens at `insertionIndex(x)` (`scene/layout/boardLayout.ts`), release drops (`playCard { position }`); release over the hand or off board cancels | same, or tap card (arms) → tap slot |
| Play untargeted spell/secret | drag above the hand line (whole board is a drop zone) and release | tap card → tap "Cast" on the enlarged card, or drag |
| Play targeted spell (server `targeting.mode === 'chosen'`) | once the card leaves the hand it shrinks into an orb over own side and an aiming arrow (element colour) follows the pointer; valid targets pulse, others dim; release on a valid target sends `playCard { target }` | tap card → tap target |
| Unit with targeted battlecry (**place → aim**, A7) | drop at a slot → phase `place`: the unit hovers translucent at that slot (position fixed) and the arrow starts from it; pick a target → one `playCard { position, target }`; cancel → the unit returns to the hand; nothing is sent before the target is chosen | same, Cancel button bottom |
| Attack | drag from own unit (or tap unit → tap target); arrow from unit; only `attackTargets()` (Taunt-aware, server `canAttack`) highlight | same |
| Hero power | click power (arrow if it targets) → target; or drag from the power | tap → tap |
| Cancel | right-click, `Esc`, release over the hand / outside the board | tap empty table, Cancel button |
| End turn | End Turn crystal (3D prop, HUD hit area) or `Space`/`E`; **defined in every mode** (A7): in `card`/`attack`/`heroPower` it cancels the gesture first, then ends the turn; while `pending` or locked it is refused with feedback; disabled when it is not my turn; glows teal when I have no playable action | same |
| Hurry | hold `Space` during the opponent's turn or click-and-hold the table | press-and-hold table |
| Surrender | Settings/pause menu → "Concede" → confirm dialog; always allowed until the result | same |
| Emotes / chat | hero portrait click → emote wheel (6 emotes; relayed by the server, WP-SRV-GAME); chat panel (100 chars typed) | same |

Rules:

- **Valid targets and playability come only from the authoritative `ViewerHints`** (server),
  through the highlight selector (§4.3). Colours: enemy target ring red-orange with crosshair
  icon, friendly target gold with plus icon — shape carries meaning for colour-blind players
  (TARGETING-PROPOSAL §6.2).
- **Presses are inputs in every mode (A7).** In `card` mode, pressing a valid unit or hero picks
  the target (tap-tap), pressing another hand card switches to it, pressing anything invalid
  gives `invalidTarget` feedback; `endTurn` as in the table. No input is silently ignored.
- Blocked attempts give immediate, local feedback (`Feedback.blocked` with reason:
  `notYourTurn`, `notEnoughMana`, `boardFull`, `cannotAttack`, `heroPowerUnavailable`,
  `locked`): card shakes, a short label near the card, a soft "deny" sound. Nothing is sent.
- Keyboard: `Tab`/arrows cycle valid targets while aiming, `Enter` confirms, `Esc` cancels.
- Pointer events use R3F event handlers on **invisible proxy colliders** (cylinder per token,
  box per hand card) — never on detailed meshes. Drag projects the pointer on the plane
  `y = 0` (board) or the hand plane (camera space).
- One pointer at a time; a second touch cancels the gesture (no pinch zoom in a match).
- The opponent never sees our aiming live (TARGETING-PROPOSAL §6.3); their targeted plays are
  shown by the beat (card reveal → arrow to target for ~0.5 s → effect).

---

## 6. Rendering

### 6.1 World units, coordinates, dimensions (`scene/layout/dimensions.ts`)

- **`src/scene/layout/dimensions.ts` is the single source of truth** for every size and
  position: tokens, heroes, hero powers, unit rows, slot pitch, props, cards, lifts. Import it;
  never restate its numbers in code, assets or documents. WP-RENDER is re-fitting
  `dimensions.ts` and the camera framing (§6.4) to the reference image
  (`references/C/battlefield.png`: a token is ≈ 210 px tall in a 1920 px wide frame); asset WPs
  take the current values from the file and `docs/ASSETS.md`.
- **1 world unit = 1 Blender metre.**
- Right-handed, **Y up**, table top at `y = 0`. **+Z points toward the local player (camera
  side), +X to the player's right.** Self is always at +Z (`sideSign('self') = +1`), opponent at
  −Z, whatever the seat.
- Cards keep the 5:7 proportion of the 1.x cards (`CARD` in `dimensions.ts`).
- **Board layout re-flow:** units of a side are centred: `slotX(i, n) = (i − (n−1)/2) × slotPitch`.
  While dragging a unit over the board, `rowWithGap(n, insertionIndex)` opens a gap; tokens
  slide (critically damped, ~0.18 s) on every change of `n`. Summon/death/control change
  animate the re-flow in the same beat. Because rows re-flow, nothing on the board may assume
  fixed slot positions (rune rings and ley links are per token, §6.6).

### 6.2 Canvas host and lifecycle (`scene/canvas/`)

- **One `<Canvas>` for the whole 2.0 app** (`CanvasHost`), mounted once when 3D is first needed
  and kept alive across screens; screens swap the scene content (`<MatchScene>`,
  `<MenuBackdrop>`, `<PackOpeningScene>`), never the canvas, so GL context, shaders and
  textures survive navigation.
- `gl`: `antialias` = context MSAA **on for `low`** (no composer there, R1) and off for
  `medium`/`high` (the composer does AA); `alpha: false`, `stencil: false`,
  `powerPreference: 'high-performance'`; **renderer tone mapping `NoToneMapping`** (one tone
  curve, §6.7); sRGB output; DPR from tier. Switching to or from `low` remounts the canvas
  (context attributes cannot change at runtime).
- **No shadow maps** — blob shadows (§6.6); if a later WP needs shadows, use
  `shadows="percentage"` (three r187).
- **No WebGL:** if the context cannot be created, the match and pack-opening screens show
  WP-UI's no-WebGL screen and the director does not run (review B6).
- `frameloop="always"` in a match; menus may switch to `"demand"` when idle.
- **WebGL context loss:** `webglcontextlost` → `preventDefault`, show the DOM overlay "Restoring
  graphics…"; `webglcontextrestored` → dispose the art cache and bump an epoch key that
  remounts the scene (implemented in `CanvasHost`). The match state (controller, director,
  store) lives outside the canvas, so nothing is lost; the remounted scene renders the current
  presented snapshot. WP-MATCH-HUD additionally calls `controller.setVisible(false)` while the
  overlay is up so the director catches up instead of playing beats nobody sees.
- `FrameDriver` calls `controller.tick(dt)` from `useFrame` — the director runs on the render
  loop (paused tab = paused director; `visibilitychange` handles catch-up).

### 6.3 Hand and cards (`scene/layout/handLayout.ts`, `scene/board/HandRig`)

- The **own hand lives in camera space**: a `HandRig` group parented to the camera at a fixed
  distance (from `dimensions.ts`), fanned by `handLayout({ count, viewWidth, cardWidth,
  hovered, maxFan })`, so it is the same size on every aspect ratio and never intersects the
  table. The hovered card rises and enlarges, neighbours spread.
- On drag start the card leaves the rig and follows the pointer on a drag plane above the
  board (world space), shrinking toward token size over own board half.
- The opponent hand is a row of card backs in camera space at the top edge (partially off
  screen), showing the opponent's selected card back (§10.5, PARITY 105).
- Cards use the shared card models (`pieces.card`, `pieces.card.<rarity>.<type>`, §9): front =
  card face (art + frame + SDF text children), back node `card__back` = card-back material
  (§10.5).
- Mana cost on hand cards shows the **server's current price** (`hand[i].manaCost`); a cost
  differing from the base is coloured (green cheaper, red taxed — PARITY 40/41).

### 6.4 Camera rig and responsive framing (`scene/camera/`)

- `computeFraming(aspect)` (pure, unit-tested for 16:9, 16:10, 21:9, 32:9, 4:3 and 9:19.5
  portrait) returns `fov`, `elevation`, `distance`, `target`. It has a **landscape** profile and
  a steeper **portrait** profile (fits a full row of 7 with a larger hand reserve; hero powers and
  props move inward). Its constants live in `framing.ts` and are being re-fitted by WP-RENDER to
  the reference framing together with `dimensions.ts` (§6.1) — read them there. Ultra-wide
  never zooms in further than 16:9 (extra width shows environment).
- `CameraRig` applies the framing in `useFrame` (no React re-render) and implements
  trauma-based screen shake from `camera.shake` cues (disabled by tier or reduced motion).
  No user camera control in a match; small parallax on pointer (≤ 0.6°) on `high` only.
- Phone portrait is supported (PARITY 10); the hand becomes a bottom drawer when > 7 cards.

### 6.5 Render order and layers

| `renderOrder` band | Content | Depth |
|---|---|---|
| −100 | void backdrop (sky dome / painted panorama) | test off, write off |
| 0 | board mesh (static decoration only), environment | normal |
| 5 | blob shadows (`M_Shadow`) under tokens, heroes, props | `polygonOffset`, write off |
| 10 | board decals (scorch, frost, runes from VFX) | `polygonOffset`, write off |
| 20 | per-token rune rings, hero → unit ley links, slot ghost, target highlights | write off |
| 30 | tokens, heroes, props, cards on board (opaque) + their outlines | normal |
| 40 | token overlays (Divine Shield bubble, frozen shell, taunt wall) | transparent, write off |
| 50 | VFX (additive particles, ribbons, beams) | test on, write off |
| 60 | world-space numbers and labels (damage, mana) | test off |
| 70 | aiming arrow, drag ghost | test off |
| 80 | camera-space hand, dragged card | normal (own depth range, in front of all) |

- three.js `layers`: 0 = render, 1 = raycast proxies only (invisible colliders), so raycasting
  never touches VFX or decor.
- Transparent objects inside one band are sorted by three as usual; within the VFX band
  additive blending makes order irrelevant.

### 6.6 Materials (`scene/materials/`)

- **Slot materials:** GLB materials are named after the slots in `src/scene/materials/slots.ts`
  (source of truth: names, families, map modes, outline colours, owner rim, extras);
  `materialForSlot` / `applySlotMaterials` replace them at load (§9).
- **Toon:** `createToonMaterial({ color, map, emissive, rim, rimStrength })` = `MeshToonMaterial`
  with the shared 3-band `toonGradient()` (nearest filtering) plus an `onBeforeCompile` fresnel
  rim coloured by owner (teal self `#2EE6D6`, magenta opponent `#E83FCB`). One material instance
  per (look, side); share them.
- **Outline (R2):** inverted hull with a **constant screen-space width** — the vertex shader
  offsets the hull in clip space along the projected normal (width in pixels per tier, ≈ 2 px at
  1080p), so the line neither changes with distance nor cracks at hard edges. The hull is a
  separate `<prefix>__<part>__outline` node generated by the pipeline (`tools/blender/_lib`) with
  **smoothed (averaged) normals**; its colour comes from the slot's `outline` (`slots.ts`). Only on
  chunky meshes (token frame, hero medallion, cards, props); never on art planes, text or the
  board. Can be turned off per tier.
- **Card art is unlit** (slot `M_Art`): `MeshBasicMaterial({ map, toneMapped: false })`, output
  ≤ 1.0, so lights and the tone curve never shift the painting (style bible §1.2). The art window
  uses a circular alpha mask on tokens and per-card focal offset/scale (`getCardArtFocus`, §6.9).
- **Brightness ranges (A10):** emissive, glow, ley and crystal slots output HDR 1.5–4 (slot
  extras `intensity`, clamped to 4) and are the only things that bloom; lit surfaces, card art
  and text stay ≤ 1.0.
- **Blob shadows (R3):** every token, hero and prop has a soft blob-shadow quad (slot
  `M_Shadow`), placed by WP-BOARD and scaled/faded with the object's lift (hover, attack
  lunge, summon drop).
- **Rune rings and ley links (A9):** the rune ring under each unit and the hero → unit ley links
  are **dynamic per token** (they follow the re-flowing rows): WP-BOARD owns them, WP-RENDER
  provides their shader (`scene/materials/shaders/`), WP-VFX-CORE the ribbon and decal
  primitives. The board mesh carries only static decoration (grooves, inlay, ornaments) — no
  rune circles at fixed slots.
- Custom shaders: WP-RENDER — ley-line flow, rune ring (polar UV, dissolve), outline, tone curve;
  WP-VFX-CORE — Divine Shield (fresnel + scrolling hex + hit ripple), frost shell, token
  dissolve/crack, ribbons, particles (`vfx/runtime/shaders/`). GLSL files imported with `?raw`.

### 6.7 Lighting and post

- Lights: one warm key directional from upper front, two coloured rim directionals (teal from +Z,
  magenta from −Z), hemisphere fill (violet sky / slate ground). No environment map (no
  `Environment` presets — third-party fetch). Painted light is baked into the board texture in
  Blender.
- **Tone (A10):** the renderer uses `NoToneMapping`. **One tone curve on every tier:** identity
  up to ≈ 0.88, smooth compression above, so art and text (≤ 1) are practically untouched and
  HDR emissives roll off. On `medium`/`high` it is the last pass of the composer; on `low` (no
  composer) the same curve is applied through three's custom tone-mapping shader chunk. Never
  renderer ACES (the scaffold's ACES setting is replaced by WP-RENDER).
- Post (`scene/post/PostFX.tsx`, `@react-three/postprocessing`): **HalfFloat** composer
  (`frameBufferType: HalfFloatType`) so HDR survives to the bloom pass; **bloom threshold ≥ 1.0**
  (only the 1.5–4 emissives bloom).
  - `high`: mipmap bloom (6 levels), vignette, SMAA (or composer MSAA); DPR up to 2.
  - `medium`: bloom at half resolution (4 levels), vignette, SMAA; DPR up to 1.5.
  - `low`: no composer; context MSAA (R1); emissive objects carry pre-baked additive glow
    sprites (WP-VFX-CORE) so the look survives without bloom.
- Per-effect intensity clamp (emissive ≤ 4) to avoid blow-outs (style bible risk 6).

### 6.8 Text

- In-canvas text uses drei `<Text>` (troika SDF) **only through `scene/text/GameText`**, which
  sets a self-hosted font (`FONTS.numbers` = Lilita One, `FONTS.display` = Cinzel,
  `FONTS.body` = Nunito — static .woff/.ttf, troika cannot read woff2) and `unicodeFontsURL`
  pointing at `/fonts/unicode/` (self-hosted fallback set, WP-UI) so troika never fetches its
  CDN fallback. Outline 8 % in `#1A1240`.
- Numbers on gems are SDF text children of the gem; damage numbers are billboards (§7).
- Long text (card effect, tooltips, log, chat) is DOM, not SDF.
- **Lilita One has no Czech diacritics** — use it only for digits and English labels; any
  user-generated text (names, chat) renders in Nunito (§10.3).

### 6.9 Card-art textures and memory (`scene/textures/`, `lib/cardAssets.ts`)

- **Decision on `src/lib/cardAssets.ts` (commit `f10afd5`): KEEP it in `src/lib` as the single
  name → URL resolver for both apps, and EXTEND it** (WP-CARDART) with size variants and focal
  data:
  `getCardArtUrl(key, size?: 256 | 512 | 1024)`, `getCardVideoUrl(key)`,
  `getCardArtFocus(key): { x, y, scale }`. Upscaled art (1024 px, owner-approved) and 512 px
  downsizes are generated into `src/assets/images/card-art/{512,1024}/` (WebP) by WP-CARDART
  from `remake-design/staging/card-art`; legacy PNGs stay where they are and remain the
  256 px variant. Unknown keys return the placeholder URL and `log.warnOnce` (PARITY 110).
- `CardArtCache` (`cardArtCache.ts`): ref-counted textures keyed by `url`; idle textures are
  evicted LRU when the estimated GPU size (`textureBytes`, mips included) exceeds the tier
  budget (32/48/64 MB); `preload`, `stats`, `disposeAll` (context restore). sRGB, mipmaps,
  anisotropy 4–8. `useCardArt(key, size)` returns the texture (or `null` while loading) and
  releases on unmount.
- Sizes: board tokens and hand cards 512 px on every tier; inspect/pack reveal 1024 px on
  `medium`/`high`. A board of 14 units + 10 hand cards + heroes ≈ 30 × 1.4 MB ≈ 42 MB at 512.
- KTX2/Basis is **not** used in v1 (needs a self-hosted transcoder; revisit if memory on
  phones is a problem — the cache API does not change).

### 6.10 Video on cards

- The 24 legendary videos (`getCardVideoUrl`) play: on legendary summon (inside the summon
  column, 2–3 s, muted), in the inspect panel, and on deck-builder hover (DOM `<video>`).
- In 3D: one shared `HTMLVideoElement` pool (`scene/textures/video.ts`) of size
  `tier.maxVideos` (0/1/2); `VideoTexture` on the art plane; on `low` show the still.
  Videos are `muted`, `playsInline`, `preload="metadata"`, started only by a beat.

### 6.11 HUD projection of world anchors (`scene/anchors/`)

- Scene objects register anchors: `useAnchor('unit:<id>' | 'hero:self' | 'hero:opponent' |
  'heroPower:<side>' | 'prop:deck:<side>' | 'prop:endTurn' | 'secret:<side>:<i>')`.
- `anchorPosition(key)` returns the live world position, else the last known one (10 s, for
  dying units), else the layout fallback. VFX and DOM HUD both use it.
- DOM elements that follow the board (speech bubbles, emote bubbles, inspect pin) are
  positioned by one `useFrame` projector writing `transform: translate3d()` to refs — never
  via React state per frame.

### 6.12 Reduced motion and colour-blind

- `settings.reducedMotion` (`system` | `on` | `off`) → director rate ×1.25, no screen shake,
  no hit-stop/slow-mo, no camera parallax, particle counts ×0.3, flashes replaced by fades.
  Information is never removed (numbers, highlights and arrows stay).
- `settings.colorBlind` swaps side colours to `COLOR_BLIND` (blue self / orange opponent) and
  target rings to white/orange; every coloured signal also has a shape/icon (crosshair vs
  plus, ally/enemy ring patterns, keyword icons).
- `settings.animationSpeed` 1 / 1.5 / 2 multiplies the base rate.

---

## 7. VFX system (`src/vfx/`)

- **Declarative effects:** `EffectDescriptor { id, element, impactAt, duration, hold?, layers,
  sound? }` (pure data, `vfx/types.ts`). Layers are a closed set of primitives:
  `castCircle`, `projectile` (model orb/bolt/shard/arrow/skull/leaf, arc, trail ribbon/sparks/
  runes/smoke), `beam` (lightning/holy/arcane/shadow), `burst` (particle preset × count),
  `shockwave`, `decal` (scorch/frost/rune/crack/holyGlyph), `flash`, `column`,
  `screenShake`, `hitStop`, `slowMotion`, and `custom { impl }` (escape hatch,
  `vfx/custom/<impl>.ts`). Anchors: `source`, `target`, `allTargets`, `sourceSide`,
  `targetSide`, `boardCenter`.
- **Timing contract:** the director gets `impactAt`/`hold` through its injected `effectTiming`
  (the app passes the registry's; match code never imports the registry, §2.1 rule 3) and commits
  the beat's state changes at impact. The runtime plays the layers scaled by
  `meta.rate`. Damage numbers, health changes and deaths therefore line up with hits.
- **Catalog:** `vfx/catalog/cardEffects.ts` maps card names / hero ids to `{ cast, impact,
  element }`; unknown cards fall back to `projectile.<element>` + `impact.<element>` by the
  card's element (PARITY §3.4.1 element index). Element themes (`themes.ts`) give colours per
  element; side colours teal/magenta.
- **Runtime (`vfx/runtime/`, WP-VFX-CORE):**
  - One **GPU particle system**: a single `InstancedMesh` of camera-facing quads per blend mode
    with a ring-buffer of instances, attributes (start time, velocity, colour, size, life),
    and motion computed in the vertex shader — zero per-particle CPU work after spawn.
    Presets in a texture atlas (`embers`, `sparks`, `snow`, `iceShards`, `starMotes`,
    `feathers`, `smoke`, `leaves`, `dust`, `runes`, `crystalShards`, `lightningSparks`).
  - Pools for projectiles (mesh + ribbon trail), beams (strip regenerated ≤ 150 ms),
    shockwaves (ring shader), decals (quad pool on the board, fade), flashes.
  - **Shatter:** one pre-fractured token GLB (`token.shatter`, 12–20 chunks) whose art chunks
    sample the dying unit's art texture; chunks are animated by the vertex shader (one draw
    call), then turn into star motes.
  - **Divine Shield**, **frozen shell**, **taunt wall** are persistent token overlays owned by
    WP-BOARD with their shaders from WP-VFX-CORE.
  - **Persistent primitives for WP-BOARD:** the ribbon (hero → unit ley links) and decal (rune
    rings) primitives are exported for long-lived use, not only inside effects (§6.6).
  - **Low-tier glow sprites:** additive glow cards behind emissive objects when bloom is off
    (WP-VFX-CORE).
  - **Sound:** `EffectDescriptor.sound` ids are resolved and played by `audio/match/`
    (WP-AUDIO, §11), not by the VFX runtime.
  - **Screen shake** = `camera.shake` cue (CameraRig); **hit-stop / slow-mo** = `GameClock`.
  - **Damage numbers:** pooled billboards (Lilita One, red/green/gold/cyan, overshoot pop,
    float, fade), one per `number.float` cue.
- **Budgets per tier:** `particleBudget` 1500/4000/10000 live particles, `maxEffects` 8/16/32
  simultaneous effect instances; over budget the runtime drops the oldest tails first,
  never impacts. No full-screen flashes (vignette tint instead).

---

## 8. Quality tiers (`src/quality/`)

| | low | medium | high |
|---|---|---|---|
| DPR clamp | 1–1.5 | 1–1.5 | 1–2 |
| AA | context MSAA | SMAA | SMAA (or composer MSAA) |
| Tone curve | shader chunk | composer pass | composer pass |
| Bloom / vignette | off (glow sprites) | half-res, 4 levels, threshold ≥ 1 / on | 6 levels, threshold ≥ 1 / on |
| Outlines | on | on | on |
| Particles / effects | 1500 / 8 | 4000 / 16 | 10000 / 32 |
| Art board / inspect | 512 / 512 | 512 / 1024 | 512 / 1024 |
| Art budget | 32 MB | 48 MB | 64 MB |
| Videos | 0 | 1 | 2 |
| Ambient FX / env LOD | off / lod1 | on / lod1 | on / lod0 |

- `src/quality/tiers.ts` holds the numbers (source of truth); this table summarises them.
- **Detection** (`detect.ts`, unit-tested): Save-Data → low; renderer string from a throwaway
  WebGL context (`WEBGL_debug_renderer_info`) against weak/strong GPU lists; mobile UA,
  `deviceMemory ≤ 3` or `≤ 4` cores → low; strong desktop GPU → high; else medium.
- **Runtime guard** (`perfMonitor`, WP-RENDER): rolling 5 s frame-time average during a match;
  below 45 fps (high/medium) or 26 fps (low) for 2 consecutive windows → `stepDown()` once per
  session; the floor is persisted (`settings.autoTierFloor`) so the next session starts lower.
  Never step up automatically.
- User override in Settings (`auto` / low / medium / high). Every system reads
  `useQuality().settings`; nothing checks the device itself.
- **Measurement** (WP-QA with WP-RENDER): `?v2=1&dev=render` (WP-RENDER) has the perf
  overlay (fps, frame ms, draw calls, triangles, textures, geometries, JS heap); the playground
  has a "stress" script (7 v 7 board, AoE spell, 10 deaths); `npm run shot` captures real-GPU
  frames (`docs/DEV.md` §5). Acceptance runs on: a mid desktop (Chrome, 1080p), a 4K/HiDPI laptop, a
  mid Android phone and an iPhone (Safari) via Chrome remote debugging / Safari Web
  Inspector; record p50/p95 frame time in `docs/TESTING.md`.

---

## 9. Assets: Blender → GLB

- **Sources** are Python scripts: `tools/blender/<set>/make_<asset>.py` (Blender 5.2, always
  headless: `blender -b -P tools/blender/<set>/make_<asset>.py -- --out src/assets/models/<set>/`;
  TEAM-RULES §5), using the shared helpers in `tools/blender/_lib/`.
  Scripts are deterministic (fixed seeds), build geometry, UVs, vertex colours and materials,
  bake textures when needed, and export.
- **One command:** `npm run assets:build` (WP-ASSET-PIPELINE adds `tools/build-assets.mjs`;
  finds Blender via `BLENDER_PATH`, runs every script or `-- <set>`, validates outputs).
  Outputs are committed (`src/assets/models/<set>/<asset>.glb`); CI never runs Blender.
- **Export:** glTF binary (`.glb`, self-contained — `vite.config.ts` only includes `.glb`),
  +Y up, 1 Blender m = 1 world unit, apply transforms, **no Draco/meshopt compression in v1**
  (no decoder fetch; GLBs are small low-poly), textures embedded as WebP/PNG ≤ 1024 (board
  ≤ 2048, `lod1` ≤ 1024).
- **Pivot:** at the object's base centre (tokens, heroes, props stand on `y = 0`), cards at the
  geometric centre, VFX meshes at the emission origin.
- **Naming** (details in `docs/ASSETS.md`): objects `<prefix>__<part>` (`token__frame`,
  `token__art`, `token__gemAttack`; the prefix is the asset name, shared by variants of one object
  via `node_prefix`, e.g. every card GLB has `card__back`), outline hulls
  `<prefix>__<part>__outline` (generated by `_lib` with welded, averaged normals, §6.6),
  empties for anchors `anchor__<name>` (`anchor__attackGem`, `anchor__healthGem`,
  `anchor__art`, `anchor__fx`).
- **Material slots: `src/scene/materials/slots.ts` is the source of truth** (slot names,
  families, how the Blender colour/texture is used, outline colours, owner rim, extras);
  `npm run assets:check` rejects unknown names, Blender's `.NNN` suffix is ignored. Rules for
  authors:
  - `albedo` slots: the texture (× base colour factor) is the albedo; `detail` slots: the palette
    colour is the albedo and a greyscale texture multiplies it (engraving, grain); `ignored`
    slots are fully procedural.
  - Vertex colours: `COLOR_0` multiplies the base colour (painted shading accents); `COLOR_1` is
    the emissive mask of emissive slots.
  - Material `extras` (Blender custom properties on the material): `intensity` (clamped to 4),
    `pulse` (0–1), `speed`, `shine` (`SlotExtras`).
  - Special slots: `M_Art` card-art window, `M_Shadow` blob-shadow quad, `M_CardBack` back face
    of cards and decks (runtime material from `src/scene/cardBacks`, §10.5).
- **Cards and decks:** model ids `pieces.card` (generic), `pieces.card.<rarity>.<type>` (frame
  variants) and `pieces.deck` (deck pile). Orientation: card face toward **+Z**, top edge toward
  **+Y**, pivot at the geometric centre; the back face is its own node, `card__back` /
  `deck__back`, with slot `M_CardBack`.
- **UVs:** `UV0` albedo/art (art window mapped to a unit square, circular mask in shader),
  `UV1` lightmap/AO when baked.
- **Poly budgets (triangles):** token ≤ 3k (frame + gems), hero medallion ≤ 8k, card ≤ 1.5k,
  card back variant ≤ 1k, board ≤ 60k (`lod1` ≤ 25k), menu scene ≤ 120k, card pack ≤ 5k,
  End Turn crystal ≤ 2k, mana crystal ≤ 300, shatter token ≤ 4k (12–20 chunks).
- **Registration:** each asset WP adds its own `src/scene/assets/sets/<set>.ts` exporting
  `models: ModelDef[] { id, url, preload?, triangles? }`; `useModel(id)` loads via `useGLTF`
  without Draco; `preloadModels(ids)` before a scene needs them. `npm run assets:check` fails if
  a GLB exceeds its declared triangle budget, uses an unknown slot or references an external
  file. Model viewer: `?v2=1&dev=models` (WP-ASSET-PIPELINE).
- Images: `src/assets/images/...` imported by URL; KTX2 not used (§6.9).
- `docs/ASSETS.md` (WP-ASSET-PIPELINE) documents the Blender conventions with a sample script
  (`tools/blender/make_sandbox_gem.py` is the existing pipeline check).

---

## 10. UI: design system, screens, legal

### 10.1 HTML over canvas

- Menus, HUD, dialogs and all text-heavy UI are **DOM** (React + CSS Modules) layered over the
  single canvas (`Z` tokens: canvas 0, hud 10, overlay 20, modal 30, toast 40, debug 50).
- The canvas never handles DOM-shaped UI; DOM never draws game objects. Pointer events pass
  through transparent DOM (`pointer-events: none` on containers, `auto` on controls).
- Screens = route modules (`screens/<area>/`), each lazy; menus show a 3D backdrop
  (`scene/backdrops/`) when the 3D chunk is loaded and a static painted image before that
  (and on `low` if the backdrop costs too much).

### 10.2 Tokens and components (`src/ui/`)

- `ui/tokens.ts` is the single source of colours (palette of the style bible, rarity colours,
  colour-blind set), fonts, radii, spacing, z-order and `TOUCH_TARGET_PX = 44`;
  `applyTokens()` exposes them as CSS custom properties (`--color-arcane-teal`, …) at boot.
- Components (WP-UI): `Button` (menu / CTA / plain variants; crystal-in-bezel look: idle
  violet, primary teal, hover sparkle 1.04 scale, pressed −2 px), `IconButton`, `Panel` (gilded frame), `Modal` (focus trap,
  `Esc`), `ConfirmDialog`, `Toast`/`ToastHost`, `Tooltip`, `Tabs`, `Slider`, `Toggle`,
  `Select`, `TextField` (with validation message, `role="alert"`), `Checkbox` (native input),
  `Badge`/`RarityGem`, `GoldCounter`, `ProgressBar`, `CardTile` (2D card for builder/
  collection), `Spinner`, `ScreenFrame` (header/back/footer slots; the app shell fills the
  footer slot with WP-LEGAL's `LegalFooter`).
- **Accessibility:** native elements, visible focus ring, 44 px targets, `prefers-reduced-motion`
  respected via settings, text contrast ≥ 4.5:1 on panels.
- **Security rule:** no `dangerouslySetInnerHTML` anywhere in 2.0 (ESLint `react/no-danger`
  equivalent via `no-restricted-syntax`, WP-QA); server strings (notifications, chat, names)
  are plain text.

### 10.3 Fonts (self-hosted only)

- All fonts are self-hosted, SIL OFL, subset to Latin + Latin Extended (Czech), woff2 for CSS
  (troika gets static .woff/.ttf):
  - **Cinzel** — display lettering: titles, CTA and big labels such as END TURN, gold UI numbers;
  - **Ysabeau Office** — menu button labels (as "PLAY VS AI" in `menu.png`);
  - **Nunito** — body, card text and all user-generated text (names, chat);
  - **Lilita One** — numbers on gems and damage numbers (digits and English labels only; it has
    no Czech glyphs).
- Files under `src/assets/fonts/<family>/` with `OFL.txt`, declared in `ui/fonts.css`
  (`font-display: swap`). WP-UI removes the Google Fonts `<link>` from `index.html` and serves
  the 1.x fonts (MedievalSharp, Cinzel, Crimson Pro) from `public/fonts/legacy/`.

### 10.4 Screens (areas)

`auth` (login, register with consent, legal-acceptance prompt), `menu` (home: play, decks,
store, profile, leaderboard, challenges, community link, settings, logout, gold),
`play` (matchmaking, AI difficulty picker, online players), `match` (canvas + HUD + game over
+ rewards), `decks`/`collection` (deck list, builder, abilities guide), `store`/`packs`
(store, pack opening 3D), `profile` (stats, history, hero picker, card backs),
`leaderboard`, `challenges`, `cosmetics` (card backs), `tutorial`, `settings` (audio,
graphics tier, motion, colour-blind, animation speed, legal section), `legal` (in-app viewers
for `/privacy`, `/terms`).

### 10.5 Card backs

- **Catalogue = the nine rows of server migration a30** (`card_backs`): `sanctum-seal` (default),
  `moonstone-ward`, `frostglass-lattice`, `ember-sigil` (common), `ley-line-conduit`,
  `astral-astrolabe` (rare), `amethyst-eclipse`, `phoenix-pyre` (epic), `crown-of-the-sanctum`
  (legendary). `src/scene/cardBacks/catalog.ts` mirrors it (slug, id, name, rarity).
- **Resolution:** `getCardBack(idOrSlug)` accepts a slug, the numeric ids 1–9, `{ id, slug }`
  objects and the alias `classic`; anything unknown resolves to the default **`sanctum-seal`**.
- **API (WP-ASSET-CARDBACKS):** `useCardBackMaterial(slug, opts)` (shared, ref-counted material
  per slug/size/mode: full, still, low), `<CardBackAura>` (rarity aura around a featured back),
  `<CardBackPreview>` (DOM preview for menus), `getCardBack`. Definitions in
  `scene/cardBacks/backs/<slug>.ts`; gallery `?v2=1&dev=cardbacks`. Animated features of
  epic/legendary backs are reduced on `low` and under reduced motion.
- Ownership and equip come from `CosmeticsService` (BACKEND-DESIGN `get_my_card_backs`,
  `buy_card_back`, `equip_card_back`); the opponent's equipped back comes from the game view
  (`player.cardBack`, WP-SRV-GAME) and falls back to `sanctum-seal`.

### 10.6 Legal pages, footer, consent (owner: WP-LEGAL)

Implements `remake-design/legal/LEGAL-NOTES.md` §6 and `registration-consent.md`:

- **Static pages:** `tools/legal/` converts `remake-design/legal/privacy-policy.md` and
  `terms-of-service.md` (copied into `docs/legal/` as the source of truth in this repo) into
  `public/legal/privacy-policy.html` and `public/legal/terms-of-service.html` (self-contained, no
  external CSS/fonts). **Everyday builds never fail on legal drafts:** the pages render with a
  DRAFT banner and every `[TO CONFIRM` marker highlighted. Only **`npm run release:check`**
  (run before a production release) fails on a `[TO CONFIRM` marker or when a document version
  differs from `src/legal/versions.ts`.
- `src/legal/versions.ts`: `TERMS_VERSION`, `PRIVACY_VERSION`, `LEGAL_EFFECTIVE_DATE`,
  `CONTACT_EMAIL`. `src/legal/links.ts`: `/privacy`, `/terms`, contact `mailto:`.
- **Routes:** `/privacy` and `/terms` reachable logged out (vercel.json rewrites to the static
  HTML — requested from the tooling engineer, who owns `vercel.json`).
- **Footer** (`src/legal/LegalFooter.tsx`): "Privacy Policy · Terms of Service · Contact" on
  every menu screen, logged out and in (the app shell puts it in `ScreenFrame`'s footer slot);
  inside the menu panel on phone landscape. **No footer over the 3D battle** — the in-match
  settings menu shows `LegalLinks` (same file) in a "Legal" section.
- **Registration consent:** `ConsentCheckbox` + `useConsentField()` (`src/legal/`) — the
  unchecked native checkbox with the exact copy from `registration-consent.md`, embedded by the
  register form (WP-MENUS-A). **The submit button stays enabled** (registration-consent §2):
  submitting with the box unchecked shows an accessible error (`role="alert"`, focus moves to the
  checkbox) through `useConsentField().validate()`. `AuthService.signUp` puts the acceptance
  (`terms_version`, `privacy_version`, `age_confirmed`, `source: 'registration'`) into the
  sign-up metadata; the server records it in `legal_acceptances` (`ensure_my_profile`,
  BACKEND-DESIGN §7.2).
- **The legal gate reads the server's record, never user-editable metadata:** after every
  sign-in or session restore the app calls `ensure_my_profile()`; its `legal` object
  (`needsAcceptance`, current versions) comes from `legal_acceptances`. If `needsAcceptance`,
  the blocking `LegalGate` / `LegalAcceptancePrompt` (`src/legal/`, mounted by the app shell)
  with the same checkbox calls `accept_terms` (via `AuthService.acceptLegal`) and uses the
  returned `legal` object. A copy in user metadata may exist for display, but nothing reads it
  to decide access. A privacy-only change is a dismissible notice
  (`privacy_version_seen`). If the server refuses `joinGame`/`startAIGame` with
  `legal_acceptance_required`, the play screen opens the same prompt and retries.
- **Storage disclosure (LEGAL-NOTES C11):** 2.0 writes only `mysteria.settings.v1`, Supabase
  `sb-<project>-auth-token`, legacy `tutorial_completed_<userId>` and the session-storage keys
  `mysteria:preload-reload:<file>` and `mysteria.packs.v1` (the flag stores nothing since the
  flip; `legal/legalPages.test.tsx` checks the policy against the code). Any new key must be added to the privacy policy table by the WP
  that introduces it.
- **Account deletion** UI comes with SECURITY-AUDIT Phase 3 (`delete_my_account()`); until the
  RPC exists the profile shows "Contact us to delete your account" (mailto).

---

## 11. Audio (`src/audio/`)

- `AudioManager` (`audio/AudioManager.ts`, injected backend: `howlerBackend` in the app, fake in
  tests): buses **`master`, `music`, `sfx`, `voice`, `ui`, `ambience`** with volumes and mute from
  `settings`; variants without immediate repeat, pitch/volume jitter, per-id limits and
  cooldowns (≤ 3 identical sounds per 100 ms), priority stealing, ducking, crossfades, an unlock
  queue until the first user gesture, hidden-tab handling.
- **Lazy packs:** `audio/packs/<pack>.ts` are loaded on demand — `ui` at boot, `menu` in the
  menus, `match` when matchmaking starts, `store` on the store and pack opening.
- **API:** `audio().play(id, opts?)`, `audio().setScene(scene)` (music/ambience of a scene and its
  packs), `audio().loadPack(name)` (preload); React hooks in `audio/react.ts`:
  `useAudioScene(scene)` (screens), `useMatchAudio(controller)` (match screen). UI components
  play `ui.*` ids through `ui/sound.ts` (`playUiSound`), which the app shell binds to
  `audio().play`.
- **In-match sounds are played only by WP-AUDIO** (`audio/match/`): it subscribes to the cue bus
  and the match store and schedules sounds against beat timing (impact sync, per-frame dedupe,
  stereo pan from `scene/layout/dimensions`, hero voice lines on `game.start`);
  `EffectDescriptor.sound` ids are resolved there. Scene, VFX and HUD never trigger match sounds;
  the `sfx.play` cue is only for sounds that have no semantic cue.
- Content: menu and match music kept (owner); new SFX are delivered by WP-AUDIO into
  `src/assets/sounds/v2/` with `tools/audio/` (import, loudness and manifest checks) from
  `remake-design/sfx-work` / `staging/sfx`. `audio/dev/AudioDevPanel` is mounted in the
  playground.

---

## 12. Data layer and security boundary (`src/data/`)

- Screens use **only** `getServices()` (`data/index.ts`) and the interfaces in
  `data/services.ts`: `AuthService`, `ProfileService`, `CatalogService`, `CollectionService`,
  `DeckService`, `StoreService`, `ChallengeService`, `LeaderboardService`,
  `CosmeticsService`. Types are camelCase domain types (`data/types.ts`); database rows stay in
  `data/supabase/`.
- **Target model = SECURITY-AUDIT §4:** clients read; every valuable write is an RPC that takes
  the user from `auth.uid()` (no user id parameter), validates server-side and is the only
  write path. **The RPC list and return shapes are `mysteria-server/docs/BACKEND-DESIGN.md` §7.2**
  (source of truth): `ensure_my_profile` (after every sign-in and session restore),
  `accept_terms`, `check_username`, `set_username`, `buy_pack`, `get_my_challenges`,
  `accept_challenge`, `claim_challenge`, `save_deck` (atomic), `delete_deck`, `set_active_deck`,
  `set_hero`, `get_my_card_backs`, `buy_card_back`, `equip_card_back`, plus account deletion.
  Rewards, rank, stats and match results are written only by the game server (service role).
- The interfaces already have that shape (no user ids on writes). The Supabase implementation
  is **transitional**: it wraps today's queries/RPCs (marked `TRANSITIONAL` in code) and
  switches each method to its §4.4 RPC when Phase 2 migrations are live — screens do not change.
- New accounts: the `handle_new_user` trigger creates profile, 500 gold, starter collection,
  **default deck** and default card back, and `ensure_my_profile` repairs anything missing;
  2.0 registration therefore only calls `auth.signUp` (legacy `create_profile` stays only for
  1.x until Phase 4).
- **Legal status** comes from `ensure_my_profile().legal` / `accept_terms` (server
  `legal_acceptances`), never from user metadata (§10.6).
- **Online presence** (who is online, searching, in game) is socket state owned by WP-NET
  (`net/session`, §4.2), not a data service.
- Socket auth: the access token from `AuthService.getSession()`; `net/session` refreshes it
  on `onSessionChange` (`auth:refresh`), and handles the server's version gate
  (`clientVersion`, "please reload" screen).
- **Naming rules** (BACKEND-DESIGN, mirrored client-side in `src/data/rules.ts` for instant
  feedback): username 3–20 characters, `^[A-Za-z0-9][A-Za-z0-9_-]*$`, not on the reserved-names
  list, unique ignoring case (availability via `check_username`); deck name 1–40 characters after
  trimming, no control characters; chat ≤ 100 typed characters. The server/RPC stays the
  authority; its error codes (`too_short`, `invalid_characters`, `reserved`, `taken`, …) map to
  messages.
- `getSession()` is not validated by the server; never base an authorization decision on it in
  the client — identity checks happen server-side (review D5).
- CSP and security headers (`connect-src 'self' <supabase> <game server>`, no inline
  scripts, `frame-ancestors` limited to the site itself, itch.io and Game Jolt — the game's
  store pages embed it; no `X-Frame-Options`, which cannot express an allow-list) are added to `vercel.json` by the tooling engineer from
  WP-QA's specification.
- Caching: TanStack-style caching is not used; each screen loads through a tiny
  `useResource(fn, deps)` hook (WP-DATA) with stale-while-revalidate in memory; mutations
  return fresh data or invalidate by key (`gold`, `cards`, `decks`, `profile`,
  `challenges`).

---

## 13. Testing and tooling

- **Unit (Vitest, jsdom):** everything pure — domain reducer/compare, protocol mapping
  (fixtures from PROTOCOL.md examples and recorded server logs), director/planner/policy,
  interaction machine, layout/framing math, quality detection, art cache, audio manager,
  data mappers. Rule: every bug fixed in a pure module gets a regression test.
- **Golden event logs:** WP-SRV-GAME exports recorded `gameState` sequences
  (`mysteria-server` test harness) into `src/net/protocol/__fixtures__/*.json`; a test replays
  each through `SocketGameConnection` → `MatchController` and asserts **0 desyncs**.
- **Dev tools** (dev server or `VITE_ENABLE_3D_SANDBOX=true` builds only): `?dev=<name>`
  lazy-loads the default export of `src/dev/<name>/index.tsx` (loader in `src/app`, WP-UI).
  Tools: `playground` (WP-BOARD), `ui` (component gallery, WP-UI), `models` (WP-ASSET-PIPELINE),
  `cardbacks` (WP-ASSET-CARDBACKS), `render` (materials, perf, WP-RENDER), `backdrops`
  (WP-ASSET-MENU-PACK), `vfx` (VFX gallery, WP-VFX-CORE). Never shipped in production builds.
- **Dev playground** (`?v2=1&dev=playground`): scripted matches (`src/dev/scripts/*.ts`, `ScriptBuilder`) drive the **real**
  `MatchController` + director + scene through `MockGameConnection`; controls for pause, next
  push, skip, restart, server pace, time scale (to 0.05× for frame-by-frame VFX review), hurry;
  status panel `data-testid="director-status"`. Every new beat rule / effect ships with a
  script that shows it.
- **E2E (Playwright, WP-QA):** `e2e/` with Chromium + WebKit + a mobile viewport: playground
  smoke (canvas renders, a scripted match reaches the end, 0 desyncs, no console errors, no
  third-party requests), auth flows against a local/staging stack with test accounts,
  a full AI match on the real server (smoke, nightly). Claude-in-Chrome checks are for
  ad-hoc review only, not CI.
- **Looking at the work:** every on-screen change is checked with real rendered pixels via
  `npm run shot` (headless Chromium with GPU WebGL; `docs/DEV.md` §5) at 1920×1080 and a phone
  viewport, side by side with the matching reference image (TEAM-RULES §1, §4).
- **Visual regression (WP-QA):** Playwright screenshots of the playground at fixed script steps
  and time scale 0 (deterministic RNG `core/rng.ts`), compared with a tolerance; per tier and
  per aspect (16:9, 21:9, 4:3, portrait).
- **Gates for every delivery:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`
  (`npm run gates` runs all four). Added by WPs: `npm run assets:check` (GLB budgets, slots),
  `npm run release:check` (legal, before a production release only), `npm run e2e` (WP-QA, not
  required locally).

---

## 14. Migration plan

1. **Scaffold (done):** `src/index.jsx` boots legacy by default; `?v2=1` or
   `VITE_DEFAULT_APP=v2` boots 2.0; the dev playground proves the pipeline.
2. **Build-out:** WPs deliver 2.0 behind the flag. **Before the flip `?v2=1` is not sticky for
   real players (review F2):** it is honoured — and remembered in `mysteria.v2`, `?v2=0`
   clears — only where the build allows opt-in (dev server, preview/staging builds with an
   opt-in build flag; an account allowlist checked after sign-in may be added). In a normal
   production build a real player's `?v2=1` is ignored and a stored opt-in cleared. WP-UI
   implements it in `src/app/featureFlag.ts`; the build flag comes from the tooling engineer.
3. **Parity:** WP-QA runs the PARITY §8 checklist (1–111) on 2.0 and records results in
   `docs/PARITY-RESULTS.md`. All "keep" and "fix" items pass; owner signs off.
4. **Flip (done, wp/release):** 2.0 is the default in every build; `?v2=1` still boots 2.0
   (old links), `?v2=0` boots legacy 1.x for that page load only (nothing is stored) and remains
   an escape hatch until legacy deletion. The build switches `VITE_DEFAULT_APP`,
   `VITE_V2_OPT_IN` / `__MYSTERIA_V2_OPT_IN__` and the `mysteria.v2` key are gone; internal
   navigation carries no query parameter. SECURITY-AUDIT Phase 3 (new RPCs, revoked direct writes) ships
   together with this flip; the server's version gate rejects 1.x clients after Phase 4.
5. **Legacy deletion order** (one commit each, gates green after each):
   1. `src/components/GameScene` + `inGameComponents/` + `CombatLog` + `Animation` overlay;
   2. menus, deck builder, store, profile, leaderboard, challenges components;
   3. `src/services/*` (supabaseService, deckService, socketService, pingService, …) and
      `config.js`, `constants.js`, `utils/`, `game/`;
   4. `App.jsx`, `App.css`, `index.css` legacy rules, `styles/`, legacy deps
      (`styled-components`, `framer-motion` if unused, `@hello-pangea/dnd`, `use-sound`,
      `react-icons`, `prop-types`, `gsap` if unused);
   5. `three/sandbox/` (after WP-RENDER folds its checks into the playground), `scene/placeholder/`,
      `app/ShellPlaceholder.tsx`, the flag branch in `index.jsx` and `featureFlag.ts`;
   6. Google Fonts `<link>` in `index.html`; legacy assets that nothing imports.
   `src/lib/cardAssets.ts` and `preloadRecovery.ts` stay.

---

## 15. Decisions log and open questions

Decided (see sections): single canvas; director with authoritative and presented snapshots and
declarative beat rules; cues as the only presentation channel; no-base states always adopt a
snapshot, seq gaps fetch the missing events first; intents correlated by `requestId` with a
controller-enforced timeout; no optimistic state; input and highlights from the authoritative
snapshot; server-only targeting (`playable` / `targeting` / `abilityUsable`); camera-space hand;
unlit card art; one tone curve, HDR bloom on emissives only; no shadow maps/Draco/KTX2/env maps
in v1; GPU instanced particles; one pre-fractured shatter mesh; dynamic per-token rune rings and
ley links; `cardAssets` kept and extended; data services shaped by SECURITY-AUDIT / BACKEND-DESIGN
over transitional Supabase calls; WP-LEGAL owns legal pages, footer and consent; match sounds
only from `audio/match`.

**Amendment 1 (2026-12-19) — what changed**

| Section | Change | Source |
|---|---|---|
| header, §1 | inputs (BACKEND-DESIGN, TEAM-RULES, DEV.md, review); ports rule (3000 is not ours) | team rules |
| §2.1–2.3 | audio and legal import rules; match code runnable in plain Node (timings injected); `settings` must not import `quality`; `vfx/runtime` may use `match/react`; rule 6 (match sounds); registry table with "who adds files"; dev-tool registry; F1 import failure, loading / no-WebGL / error screens | L1, L2, L3, F1 |
| §3 | folder tree updated (dev tools, audio, legal, data rules, tools) | — |
| §4.1 | draw = `winner: null` + `isDraw`; targeting contract incl. `playable` / `abilityUsable` and optional `target` on events; notices `{id, code?, text}` once | A4, A8, A3 |
| §4.2 | no base → snapshot; gap → fetch missing events, snapshot as fallback (replaces "adopt on every gap"); `requestId` correlation; presence in WP-NET; B1/B3/B4 | A1, B2, A2 |
| §4.3–4.5 | input validated against authoritative, `presented` display-only, highlight selector; area effects = one beat with sub-cues; controller-enforced pending timeout with bounce | A5, A6, A2 |
| §5 | place → aim phase, presses accepted in card mode, End Turn defined in every mode | A7 |
| §6 | `dimensions.ts` / `framing.ts` single source (re-fit to the reference in progress); NoToneMapping + one tone curve, HalfFloat composer, bloom ≥ 1, emissive 1.5–4, art/text ≤ 1; MSAA on low; clip-space outline from smooth-normal hulls; blob shadows; dynamic rune rings and ley links; no-WebGL screen | A10, R1, R2, R3, A9, B6 |
| §7, §8 | timings injected; persistent ribbon/decal primitives; low-tier glow sprites; effect sounds via `audio/match`; tier table | A9, A10, L3 |
| §9 | slot contract = `slots.ts`; card mesh ids, back nodes and orientation; model viewer | R2 |
| §10.3, §10.5, §10.6 | fonts Cinzel / Ysabeau Office / Nunito / Lilita One; card-back catalogue a30, default `sanctum-seal`, API; consent submit stays enabled with `role="alert"` error; legal gate from `legal_acceptances`; DRAFT banner, `release:check` | team decisions |
| §11 | audio buses incl. ambience, lazy packs, API, `audio/match` | WP-AUDIO |
| §12 | RPCs from BACKEND-DESIGN §7.2; naming rules (`src/data/rules.ts`); presence in WP-NET; legal status from the server | team decisions, D5 |
| §13, §14 | dev tools, `npm run shot`, gates; `?v2=1` not sticky for real players before the flip | F2 |

**Closed since the scaffold:** card back in the game view and emote relay (WP-SRV-GAME adds
them); targeting wire shape (A8); draw handling (A4 — "Draw", nobody wins); AI pacing (0.6–0.9 s
per AI action, WP-SRV-GAME).

**Open:**

1. Camera and scale re-fit to `battlefield.png` (WP-RENDER; asset WPs follow `dimensions.ts`).
2. Exact wire names for `requestId`, rejections, notification `id`/`code` and the
   `eventsSince` reply — WP-SRV-GAME publishes them in PROTOCOL.md; only `src/net/protocol/`
   changes.
3. Phone portrait support level (PARITY 10): planned as fully supported with its own framing —
   owner to confirm.
4. The `[TO CONFIRM]` items of the legal documents (owner) — they block only `release:check`.
5. Whether the pre-flip opt-in also needs an account allowlist (F2) — optional.

