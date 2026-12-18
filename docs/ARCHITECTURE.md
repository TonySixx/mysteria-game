# Mysteria 2.0 — Client architecture

Status: **binding** for every work package in `docs/WORK-PACKAGES.md`. Change a decision here
only by editing this file in the same commit as the code that needs it, and say why in the commit
body. "Must" is binding, "should" is the default you may deviate from with a reason in the code.

Inputs this document is built on (read them, do not copy them):

| Input | Where | Used for |
|---|---|---|
| Wire protocol | `mysteria-server/docs/PROTOCOL.md` (server branch `remake-2.0`, commit `f8b5e38`, under review) | §4 — only `src/net/protocol/` knows it |
| Feature parity | `remake-design/PARITY.md` (§8 checklist items 1–111, bugs B1–B27) | acceptance criteria |
| Security target model | `remake-design/SECURITY-AUDIT.md` §4 | §12 data layer |
| Legal drafts and UI checklist | `remake-design/legal/` (`LEGAL-NOTES.md` §6, `registration-consent.md`) | §10.6 |
| Targeting rules and UX | `remake-design/TARGETING-PROPOSAL.md` §6 | §5 |
| Art direction C "Arcane Sanctum" | `remake-design/references/C/notes.md` (style bible §1, feasibility §2) | §6, §7, §10 |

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
- **Dev/preview port 3000** (server CORS). `npm run dev` must keep using it.
- **Legacy coexistence:** 1.x (`src/App.jsx`, `src/components`, `src/services`, …) keeps working
  unchanged and stays the default until the flag flips (§14).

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
| `vfx/` (root, `effects/`, `catalog/`) | declarative effect descriptions, element themes, registry | `domain/types`, `core` | three, React |
| `match/` | director, presenters (beat rules), cues, interaction machine, match store, `MatchController` | `domain`, `net` (interfaces), `vfx` (timings only), `core` | three, React (except `match/react/`), `scene`, `hud` |
| `scene/` | everything inside the canvas | `match`, `domain`, `vfx`, `quality`, `settings`, `ui/tokens`, `lib`, `core` | `net`, `data`, `screens`, `hud` |
| `vfx/runtime/` | three.js implementation of effect layers | `vfx`, `scene` (anchors, materials), `quality` | `match` internals other than cues |
| `hud/` | DOM over the match canvas (turn banner, end turn, chat, log, inspect panel, surrender) | `match`, `domain`, `ui`, `scene/anchors` (read-only projection), `audio`, `settings` | `net`, `data`, three objects other than reading anchors |
| `screens/` | menus, deck builder, store, pack opening, profile, leaderboard, auth, settings | `data`, `ui`, `audio`, `settings`, `quality`, `app` routing hooks; lazy `scene/` backdrops | `net/protocol`, legacy `src/services`, Supabase directly |
| `data/` | service interfaces and Supabase implementations; `data/react/` hooks (`useResource`) | `domain/types`, `core`, supabase-js | three; React outside `data/react/` |
| `ui/` | design tokens and DOM components | `core` | `data`, `net`, `match`, three |
| `audio/` | AudioManager, registry, sound packs | `settings`, `core`, howler | three |
| `quality/`, `settings/` | tiers, detection, persisted settings stores | `core` | the rest |
| `legal/` | version constants, legal UI helpers | `ui` | `data` (the consent flow lives in `screens/auth` and calls `data`) |
| `lib/` | shared helpers kept from 1.x migration (`cardAssets`, `preloadRecovery`) | nothing app-specific | — |
| `app/` | V2 root, router, feature flag, error boundary, providers | everything above | legacy |
| `dev/` | playground, scripted matches, debug panels | anything | — nothing imports `dev/` except `app/` behind `__MYSTERIA_3D_SANDBOX__` |
| legacy (`App.jsx`, `components/`, `services/`, `game/`, `utils/`, `styles/`, `config.js`, `constants.js`, `three/sandbox/`) | 1.x | itself, `lib/` | any 2.0 folder |

Rules:

1. **Only `src/net/protocol/` reads or writes wire field names** (`playerIndex`, `cardIndex`,
   `isHeroTarget`, `hand[i].targeting`, …). Everything else speaks `domain`.
2. **Only `src/data/supabase/` imports `@supabase/supabase-js`** in 2.0 code (`net/session`
   receives the access token through `AuthService`).
3. `domain`, `match` (minus `match/react`), `net`, `data`, `vfx` data are framework-free and
   unit-testable in Node.
4. Shared files have exactly one owner WP (see `WORK-PACKAGES.md`); others extend through the
   registries below, never by editing the owner's file.
5. Enforcement: WP-QA adds `no-restricted-imports` zones to `eslint.config.js` mirroring the
   table (the file belongs to the migration engineer; one PR, listed in the report).

### 2.2 Extension points (registries)

| Registry | Add a file | Exports | Read by |
|---|---|---|---|
| VFX effects | `src/vfx/effects/<group>.ts` | `effects: EffectDescriptor[]` | `vfx/registry.ts` (glob) |
| Card → effect mapping | `src/vfx/catalog/cardEffects.ts` today (one table, WP-VFX-CONTENT); split into `src/vfx/catalog/cards/<element>.ts` globbed by `cardEffects.ts` when it grows | `cardEffects: Record<cardName, CardEffects>` | presenters, runtime |
| Beat rules | `src/match/presenters/rules.ts` (WP-MATCH; may split into `rules/<name>.ts`) | `BeatRule`, listed in `DEFAULT_BEAT_RULES` (`presenters/index.ts`) by WP-MATCH only | director |
| GLB models | `src/scene/assets/sets/<set>.ts` | `models: ModelDef[]` | `modelRegistry.ts` (glob) |
| Sounds | `src/audio/packs/<pack>.ts` | `sounds: SoundDef[]` | `audio/registry.ts` (glob) |
| Card backs | `src/scene/cardBacks/backs/<slug>.ts` | `cardBack: CardBackDef` | card-back renderer (WP-ASSET-CARDBACKS) |
| Screens/routes | `src/screens/<area>/routes.ts` | `routes: RouteDef[]` | `app/router.ts` (glob) |
| Dev scripts | `src/dev/scripts/<name>.ts` | `script: MatchScript` | playground (glob) |

Registries use `import.meta.glob(..., { eager: true })` for pure-data files and lazy glob for
code that pulls three.js. Tests (`*.test.ts`) are excluded from globs.

### 2.3 Chunks and loading

- `src/index.jsx` picks one app: dev sandbox (`?sandbox=3d`), 2.0 (`resolveAppVersion` = `v2`)
  or legacy. Both apps are dynamic imports, so neither ships in the other's bundle and only one
  Supabase/GoTrue client exists per page.
- 2.0 entry chunk (`app/V2Root`) = React shell, tokens, router, auth screens, footer, legal.
  **No three.js in it.** `scene/canvas/CanvasHost` and everything under `scene/`, `vfx/runtime/`,
  postprocessing and drei load as a lazy chunk on the first screen that needs 3D (menu backdrop
  after first paint, match, pack opening).
- Lazy chunks rely on `lib/preloadRecovery.ts` (installed in `index.jsx`) for stale-deploy
  reloads; do not add another recovery path.
- Each screen area is its own lazy chunk (`screens/decks`, `screens/store`, …).
- Preloading: when matchmaking starts, the client preloads the match chunk, board GLBs and both
  heroes' art (`preloadModels`, `cardArtCache().preload`).

---

## 3. Folder layout and naming

```
src/
  app/            V2Root, router, featureFlag, ErrorBoundary, providers, ShellPlaceholder (temp)
  core/           emitter, clock (GameClock), rng, log
  domain/         types, constants, cards, entities, snapshot, events, intents, reducer, compare, rules/
  net/            GameConnection, MockGameConnection
    protocol/     wire.ts (wire types), toDomain.ts, toWire.ts, SocketGameConnection.ts
    session/      (WP-NET) socket factory, auth handshake, matchmaking, reconnect, online players
  match/          MatchController, cues
    director/     Director, planner, policy
    presenters/   rules, timings, index (DEFAULT_BEAT_RULES)
    interaction/  machine (pure input state machine)
    store/        matchStore
    react/        context + hooks
  scene/
    canvas/       CanvasHost (the one <Canvas>), FrameDriver, context-loss overlay
    camera/       framing (pure), CameraRig
    layout/       dimensions, boardLayout, handLayout
    anchors/      world anchors for HUD/VFX
    materials/    toon, outline, art, shaders/
    text/         fonts, GameText
    textures/     cardArtCache, useCardArt, video
    assets/       modelRegistry, useModel, sets/
    board/        (WP-BOARD) Battlefield, Token, Hero, HandRig, Card3D, AimArrow, SlotGhost…
    environment/  (WP-ASSET-BATTLEFIELD) board + void + ambient
    cardBacks/    (WP-ASSET-CARDBACKS)
    backdrops/    (WP-MENUS-*) 3D menu/store backdrops
    post/         (WP-RENDER) PostFX per tier
    placeholder/  scaffold scene (deleted when scene/board reaches parity)
  vfx/            types, registry, themes, effects/, catalog/, runtime/
  hud/            (WP-MATCH-HUD) DOM over the match canvas
  screens/        auth/, menu/, play/, decks/, collection/, store/, packs/, profile/,
                  leaderboard/, challenges/, settings/, legal/
  ui/             tokens, components/ (Button, Panel, Modal, Toast, Tooltip, Footer, …), fonts.css
  legal/          versions.ts, links.ts
  data/           types, services, index, supabase/
  audio/          AudioManager, registry, types, howlerBackend, index, packs/
  quality/        tiers, detect, qualityStore, (WP-RENDER) perfMonitor
  settings/       settingsStore
  lib/            cardAssets (+ variants), preloadRecovery          ← shared with legacy
  assets/
    fonts/        <family>/ font files + OFL.txt (self-hosted, imported with ?url / CSS)
    models/<set>/ GLB outputs of tools/blender (committed)
    images/, videos/, sounds/, music/   ← existing 1.x assets (kept)
  dev/            playground/, scripts/
tools/
  blender/<set>/  make_*.py (sources of every GLB)          tools/build-assets.mjs (one command)
  legal/          build-legal.mjs (Markdown → public/legal/*.html + checks)
docs/             ARCHITECTURE.md, WORK-PACKAGES.md, ASSETS.md (WP-ASSET-*), TESTING.md (WP-QA)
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
                                                                │     ├─ queue → planner (BeatRules) → beats
                                                                │     ├─ commits → reducer → presented snapshot ──► matchStore.presented
                                                                │     └─ cues (transient) ───────────────────────► CueBus ──► scene / vfx / audio / hud
                                                                ├─ interaction machine ◄── pointer/keyboard (scene, hud)
                                                                │     └─ Intent ──► connection.send ──► toWire ──► socket
                                                                └─ matchStore (notices, chat, rewards, connection, feedback)
```

### 4.1 Domain types (`src/domain/`)

- `GameSnapshot` (`snapshot.ts`): `seq`, `turn`, `activeSide`, `self`/`opponent: PlayerState`
  (hero, mana, maxMana, pendingOverload, bonusMana, hand, deckSize, board units, secrets),
  `result: GameResult | null` (`winner: Side | 'draw'`, `reason: GameOverReason`,
  `surrenderedBy`), `hints: ViewerHints`, `isAIGame`.
- Cards are tracked by `instanceId` (PROTOCOL §1.4: stable across zones, copies/transforms get new
  ids). Hidden cards are `{ instanceId, hidden: true, type? }`; anonymous cards have
  `instanceId: null`.
- `ViewerHints.targeting[cardInstanceId]` and `heroPowerTargeting` are `Targeting`
  (`{ mode: 'none' | 'random' | 'chosen', required, validTargets: TargetRef[] }`), filled **only**
  from the server's reserved `hand[i].targeting` / `hero.abilityTargeting` (PROTOCOL §9).
  `domain/rules/targets.ts` never derives targets; while the server does not send them, every
  card is "no chosen target" (all 1.x effects are random/fixed).
- `GameEvent` (`events.ts`): discriminated union of the 40 PROTOCOL §8 event types plus
  `unknown { wireType, raw }`. Every event has `seq`. Entity refs: `HeroRef { kind:'hero', side }`,
  `UnitRef { kind:'unit', side, id }`, `CardRef`. Effect events carry `targets?: EntityRef[]`
  (§5.7) so VFX can aim at the real target even for random effects.
- `Intent` (`intents.ts`): `playCard { cardId, handIndex, position?, target? }`,
  `attack { attackerId, target }`, `heroPower { target? }`, `endTurn`, `surrender`,
  `chat { text }`, `emote { emote }`. Intents carry ids; `toWire` translates to indices against
  the **authoritative** snapshot at send time.
- `applyEvent(snapshot, event)` (`reducer.ts`) is pure and total: unknown events are no-ops.
  Its replay guarantee matches PROTOCOL §5.5; fields outside it (hand cost, canAttack,
  hasUsedAbility, overload) are taken from the snapshot at reconcile.

### 4.2 Protocol adapter (`src/net/protocol/`)

- `wire.ts` declares the wire shapes; `toDomain.ts` maps them (never throws: malformed input
  becomes `unknown` events or is dropped with `log.warn`); `toWire.ts` maps intents.
- `messagesFromGameState(state, lastSeq, reconnect)` turns every `gameState` into
  `MatchMessage`s:
  - **First state of a game** (`lastSeq === 0`, not a reconnect) → `snapshot { reason:'join',
    intro: events }`. The client adopts the snapshot as is (PROTOCOL §10.2) and only uses the
    intro events for cues (`gameStarted` → `game.start`); it does not replay them.
  - **Continuing** (`events[0].seq === lastSeq + 1`) → `batch { events, snapshot }`.
  - **Nothing new** → empty `batch` (refreshes hints such as hand costs).
  - **Gap or reconnect** → `snapshot { reason: 'resync' | 'reconnect' }`. Deviation from
    PROTOCOL §6 (which suggests a `resync` round trip): every `gameState` already carries the
    full view, so adopting it is equivalent and one round trip shorter. `resync` is still sent
    when the socket reconnects (`connection: 'connected'` → `requestResync(seq)`).
  - A `notification` for this player → `notice` (plain text, never HTML).
- Legacy fields `animation`, `secretAnimation`, `combatLogMessages` and legacy `id`s are
  ignored (PROTOCOL §10.6).
- `SocketGameConnection` owns the socket handlers for one match and `close()`s them; it maps
  `error` → `rejected`, `chatMessage` → `chat` (own = sender is me), `opponentDisconnected`/
  `Reconnected`/legacy `gameOver` → `opponentConnection`, `rewardEarned` → `rewards`.
- `net/session/` (WP-NET) owns the socket itself: auth as a function (`auth: cb => cb({ token,
  clientVersion })`, SECURITY-AUDIT §4.5), `auth:refresh` on token refresh, matchmaking
  (`joinGame`, `cancelSearch`, `startAIGame { difficulty }`), online players,
  `attemptReconnect { lastEventSeq }`, and the AI-game quirk: **the first `gameState` arrives
  before `joinGameResponse`** — the session buffers game states per `gameId` from the moment
  a game is requested and hands them to the `SocketGameConnection` it creates (PvP
  `joinGameResponse.gameId` may be `{}` — use `gameState.gameId`).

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
    effectTiming?(id: string): EffectTiming; // from vfx registry (pure data)
    policy?: Partial<PlaybackPolicy>;
    now?(): number;
  });
  reset(snapshot, reason?): void;               // adopt (join, resync, reconnect)
  ingest(events, authoritative): void;          // queue events; gap → adopt + desync('gap')
  tick(dtSeconds): void;                        // called by the render loop via GameClock
  skipAll(reason?, reportMismatch?): void;      // jump to authoritative
  setHurry(b) / setReducedMotion(b) / setVisible(b): void;
  readonly presented / authoritative / status;
}
```

- **Two snapshots.** `authoritative` = last server snapshot (input validation uses it);
  `presented` = what the board shows = authoritative minus unplayed events. `presented` only
  advances by `applyEvent` in order, so it can never invent state.
- **Beats.** `planNextBeat` asks `BeatRule`s (in `presenters/rules.ts`, priority order:
  attack, spell, heroPower, playCard, summon, deaths, draw, effects, simple, generic) how many
  head events form one visual moment and gets a `BeatSpec { kind, duration, hold, commitAt[],
  cues[], blocksInput }`. Beats may overlap after `hold`. Commits always happen before the
  cues scheduled at the same time.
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
- **Input lock.** `status.inputLocked` is true while a blocking beat holds the timeline or events
  are queued. The interaction machine refuses new intents while locked (feedback `locked`),
  except `surrender` and `chat`.

### 4.4 MatchController and store

`MatchController` (`match/MatchController.ts`) is the single object a match screen creates:
`new MatchController({ connection, initial?, rules?, policy?, now?, onBeatStart? })` →
`store` (zustand vanilla), `cues`,
`clock`, `director`, `input(input)`, `tick(dt)`, `setVisible`, `setReducedMotion`,
`setHurry`, `dismissNotice`, `dispose`. React reaches it through `MatchContext`
(`match/react`). The store holds `presented`, `status`, `interaction`, `feedback`, `notices`
(max 4), `chat` (max 100), `emote`, `rewards`, `opponentConnection`, `connection`, `desyncs`.

### 4.5 Optimistic vs confirmed

- **Nothing that changes game state is optimistic.** A played card does not leave the hand in the
  presented snapshot until the server's `cardPlayed` arrives.
- **Visual pre-commit only:** while an intent is `pending`, the scene keeps the dragged card or
  aimed unit where the player released it (hovering ghost at the slot, arrow frozen on the
  target), so the confirmed beat continues from there. Typical latency is hidden by the beat's
  wind-up.
- **Rejection / timeout:** `rejected` (server `error` or a notification after an intent) or no
  events within `PENDING_TIMEOUT_MS` (6 s) → feedback `bounce`: the card flies back to its hand
  slot, a short toast explains (server text, English). No modal.

---

## 5. Interaction model

Pure state machine in `match/interaction/machine.ts` (unit-tested), fed by scene pointer
handlers and HUD/keyboard. Modes: `idle`, `card` (card picked from hand), `attack` (unit
picked), `heroPower`, `pending` (intent sent).

| Gesture | Desktop | Touch |
|---|---|---|
| Inspect | hover a hand card: it rises and enlarges (no delay); hover a unit/hero/secret for 350 ms: inspect panel with full card at 1024 px and keywords; right-click pins it | long-press 400 ms opens the inspect panel; tap outside closes |
| Play unit | drag from hand over own board half; a gap opens at `insertionIndex(x)` (`scene/layout/boardLayout.ts`), release drops (`playCard { position }`); release over the hand or off board cancels | same, or tap card (arms) → tap slot |
| Play untargeted spell/secret | drag above the hand line (whole board is a drop zone) and release | tap card → tap "Cast" on the enlarged card, or drag |
| Play targeted spell (server `targeting.mode === 'chosen'`) | once the card leaves the hand it shrinks into an orb over own side and an aiming arrow (element colour) follows the pointer; valid targets pulse, others dim; release on a valid target sends `playCard { target }` | tap card → tap target |
| Unit with targeted battlecry | drop at a slot → unit hovers translucent there and the arrow starts from it; pick target → one `playCard { position, target }`; cancel → unit returns to hand | same, Cancel button bottom |
| Attack | drag from own unit (or tap unit → tap target); arrow from unit; only `attackTargets()` (Taunt-aware, server `canAttack`) highlight | same |
| Hero power | click power (arrow if it targets) → target; or drag from the power | tap → tap |
| Cancel | right-click, `Esc`, release over the hand / outside the board | tap empty table, Cancel button |
| End turn | End Turn crystal (3D prop, HUD hit area) or `Space`/`E`; disabled while locked or not my turn; glows teal when I have no playable action | same |
| Hurry | hold `Space` during the opponent's turn or click-and-hold the table | press-and-hold table |
| Surrender | Settings/pause menu → "Concede" → confirm dialog; always allowed until the result | same |
| Emotes / chat | hero portrait click → emote wheel (6 emotes; server relay pending, see open questions); chat panel (100 chars typed) | same |

Rules:

- **Valid targets come only from `ViewerHints`** (server). Colours: enemy target ring
  red-orange with crosshair icon, friendly target gold with plus icon — shape carries meaning
  for colour-blind players (TARGETING-PROPOSAL §6.2).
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

- **1 world unit = 1 Blender metre**, at table scale ≈ 10 cm (a token is 1.6 u ≈ 16 cm).
- Right-handed, **Y up**, table top at `y = 0`. **+Z points toward the local player (camera
  side), +X to the player's right.** Self is always at +Z (`sideSign('self') = +1`), opponent at
  −Z, whatever the seat.
- Dimensions (single source, import them, never hard-code):
  - Token: diameter 1.6, height 0.22, hover lift 0.25, attack lift 0.6.
  - Hero medallion: diameter 2.2, height 0.3, at `z = ±4.0`; hero power at `x + 2.0`,
    diameter 1.0.
  - Board: slot pitch 1.9, unit rows at `z = ±1.35`, 7 slots per side, half width 7.4,
    half depth 5.6.
  - Props: decks at `x = 8.2, z = ±2.4`; End Turn at `x = 8.6, z = 0`; mana at `x = −8.2`.
  - Card (hand/inspect/pack): 1.5 × 2.1 × 0.03, corner radius 0.09 (5:7).
- **Board layout re-flow:** units of a side are centred: `slotX(i, n) = (i − (n−1)/2) × pitch`.
  While dragging a unit over the board, `rowWithGap(n, insertionIndex)` opens a gap; tokens
  slide (critically damped, ~0.18 s) on every change of `n`. Summon/death/control change
  animate the re-flow in the same beat.

### 6.2 Canvas host and lifecycle (`scene/canvas/`)

- **One `<Canvas>` for the whole 2.0 app** (`CanvasHost`), mounted once when 3D is first needed
  and kept alive across screens; screens swap the scene content (`<MatchScene>`,
  `<MenuBackdrop>`, `<PackOpeningScene>`), never the canvas, so GL context, shaders and
  textures survive navigation.
- `gl`: `antialias: false` (AA is a post pass), `alpha: false`, `stencil: false`,
  `powerPreference: 'high-performance'`; ACES Filmic tone mapping; sRGB output; DPR from tier.
  **No shadow maps** (blob shadows are textures); if a later WP needs shadows, use
  `shadows="percentage"` (three r187).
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
  distance (5 u), fanned by `handLayout({ count, viewWidth, cardWidth, hovered, maxFan })`, so
  it is the same size on every aspect ratio and never intersects the table. Hovered card
  rises and scales 1.35×, neighbours spread.
- On drag start the card leaves the rig and follows the pointer on a plane 1.2 u above the
  board (world space), shrinking toward token size over own board half.
- The opponent hand is a row of card backs in camera space at the top edge (partially off
  screen), showing the opponent's selected card back (§10.5, PARITY 105).
- Cards are one shared mesh (rounded box 1.5 × 2.1), front = composed card face texture
  (art + frame + text rendered with SDF text children), back = card back material.
- Mana cost on hand cards shows the **server's current price** (`hand[i].manaCost`); a cost
  differing from the base is coloured (green cheaper, red taxed — PARITY 40/41).

### 6.4 Camera rig and responsive framing (`scene/camera/`)

- `computeFraming(aspect)` (pure, unit-tested for 16:9, 16:10, 21:9, 32:9, 4:3 and 9:19.5
  portrait) returns `fov`, `elevation`, `distance`, `target`:
  - **Landscape (aspect ≥ 0.9):** fov 34°, elevation 55°, fits the half width of the props
    (End Turn + margin) and the depth from hero to hero; 16 % of the bottom reserved for the
    hand.
  - **Portrait (< 0.9):** fov 50°, elevation 66° (steeper), fits a full row of 7, 22 % hand
    reserve; hero powers/props move inward (layout reads the profile).
  - Ultra-wide never zooms in further than 16:9 (extra width shows environment).
- `CameraRig` applies the framing in `useFrame` (no React re-render) and implements
  trauma-based screen shake from `camera.shake` cues (disabled by tier or reduced motion).
  No user camera control in a match; small parallax on pointer (≤ 0.6°) on `high` only.
- Phone portrait is supported (PARITY 10); the hand becomes a bottom drawer when > 7 cards.

### 6.5 Render order and layers

| `renderOrder` band | Content | Depth |
|---|---|---|
| −100 | void backdrop (sky dome / painted panorama) | test off, write off |
| 0 | board mesh, environment | normal |
| 10 | board decals (scorch, frost, runes) | `polygonOffset`, write off |
| 20 | slot rings, target highlights, rune circles | write off |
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

- **Toon:** `createToonMaterial({ color, map, emissive, rim, rimStrength })` = `MeshToonMaterial`
  with the shared 3-band `toonGradient()` (70/160/255, nearest filtering) plus an
  `onBeforeCompile` fresnel rim coloured by owner (teal self `#2EE6D6`, magenta opponent
  `#E83FCB`). One material instance per (look, side); share them.
- **Outline:** inverted hull `createOutlineMaterial(color, thickness)` — back faces, vertices
  pushed along normals, ~2 px at 1080p (thickness 0.035 u at token scale). Colour is a darkened
  saturated hue of the object (gold frame → `#5B3A10`, teal → `#0B4F5A`, magenta → `#4E0F47`,
  default `#1A1240`). Only on chunky meshes (token frame, hero medallion, cards, props) via a
  separate `__outline` mesh in the GLB or generated at load; never on art planes, gems' text or
  the board. Can be turned off per tier.
- **Card art is unlit:** `MeshBasicMaterial({ map, toneMapped: false })` so tone mapping and
  scene light never shift the painting (style bible §1.2). The art window uses a circular
  alpha mask on tokens and per-card focal offset/scale (`getCardArtFocus`, §6.9).
- **Gems/crystals:** toon + emissive core + rim; emissive above 0.8 luminance blooms.
- Custom shaders (WP-RENDER / WP-VFX-CORE): board ley-line flow + pulse, rune circle (polar UV,
  dissolve), Divine Shield (fresnel + scrolling hex + hit ripple), token dissolve/crack,
  ribbon trails. GLSL in `scene/materials/shaders/*.glsl` imported with `?raw`.

### 6.7 Lighting and post

- Lights: one warm key directional from upper front (intensity ≈ 2.2), two coloured rim
  directionals (teal from +Z, magenta from −Z, ≈ 0.8), hemisphere fill (violet sky / slate
  ground, ≈ 0.5). No environment map (no `Environment` presets — third-party fetch). Painted
  light is baked into the board texture in Blender.
- Post (`scene/post/PostFX.tsx`, `@react-three/postprocessing`):
  - `high`: SMAA, mipmap Bloom (threshold 0.8, 6 levels), Vignette; DPR up to 2.
  - `medium`: SMAA, Bloom half resolution (4 levels), Vignette; DPR up to 1.5.
  - `low`: no composer at all (direct render); emissive objects carry pre-baked additive glow
    sprites so the look survives without bloom.
- Per-effect intensity clamp (emissive ≤ 4) to avoid blow-outs (style bible risk 6).

### 6.8 Text

- In-canvas text uses drei `<Text>` (troika SDF) **only through `scene/text/GameText`**, which
  sets a self-hosted font (`FONTS.numbers` = Lilita One, `FONTS.body` = Nunito when WP-UI adds
  it) and `unicodeFontsURL` pointing at `/fonts/unicode/` (self-hosted fallback set, WP-UI) so
  troika never fetches its CDN fallback. Outline 8 % in `#1A1240`.
- Numbers on gems are SDF text children of the gem; damage numbers are billboards (§7).
- Long text (card effect, tooltips, log, chat) is DOM, not SDF.
- **Lilita One has no Czech diacritics** — use it only for digits and English labels; any
  user-generated text (names, chat) renders in Nunito.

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
- **Timing contract:** the director reads `impactAt`/`hold` from the registry (no three.js
  needed) and commits the beat's state changes at impact. The runtime plays the layers scaled by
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
| AA | none | SMAA | SMAA |
| Bloom / vignette | off (glow sprites) | half-res, 4 levels / on | 6 levels / on |
| Outlines | on | on | on |
| Particles / effects | 1500 / 8 | 4000 / 16 | 10000 / 32 |
| Art board / inspect | 512 / 512 | 512 / 1024 | 512 / 1024 |
| Art budget | 32 MB | 48 MB | 64 MB |
| Videos | 0 | 1 | 2 |
| Ambient FX / env LOD | off / lod1 | on / lod1 | on / lod0 |

- **Detection** (`detect.ts`, unit-tested): Save-Data → low; renderer string from a throwaway
  WebGL context (`WEBGL_debug_renderer_info`) against weak/strong GPU lists; mobile UA,
  `deviceMemory ≤ 3` or `≤ 4` cores → low; strong desktop GPU → high; else medium.
- **Runtime guard** (`perfMonitor`, WP-RENDER): rolling 5 s frame-time average during a match;
  below 45 fps (high/medium) or 26 fps (low) for 2 consecutive windows → `stepDown()` once per
  session; the floor is persisted (`settings.autoTierFloor`) so the next session starts lower.
  Never step up automatically.
- User override in Settings (`auto` / low / medium / high). Every system reads
  `useQuality().settings`; nothing checks the device itself.
- **Measurement** (WP-QA): the dev playground has a perf overlay (fps, frame ms, draw calls,
  triangles, textures, geometries, JS heap) and a "stress" script (7 v 7 board, AoE spell,
  10 deaths). Acceptance runs on: a mid desktop (Chrome, 1080p), a 4K/HiDPI laptop, a
  mid Android phone and an iPhone (Safari) via Chrome remote debugging / Safari Web
  Inspector; record p50/p95 frame time in `docs/TESTING.md`.

---

## 9. Assets: Blender → GLB

- **Sources** are Python scripts: `tools/blender/<set>/make_<asset>.py` (Blender ≥ 4.2,
  headless: `blender -b -P tools/blender/<set>/make_<asset>.py -- --out src/assets/models/<set>/`).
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
- **Naming:** objects `<asset>__<part>` (`token__frame`, `token__art`, `token__gemAttack`),
  outline hulls `<asset>__<part>__outline`, empties for anchors `anchor__<name>`
  (`anchor__attackGem`, `anchor__healthGem`, `anchor__art`, `anchor__fx`).
- **Material slots** (names map to runtime toon materials in `scene/materials/slots.ts`):
  `M_Frame`, `M_Stone`, `M_Gem_Attack`, `M_Gem_Health`, `M_Gem_Mana`, `M_Art` (replaced by the
  unlit art material), `M_Emissive_<Color>`, `M_Glass`. Blender colours/textures on the slot
  are kept as the base map; the runtime replaces the shader, not the texture.
- **Vertex colours:** `COLOR_0` multiplies the base colour (hand-painted shading accents);
  `COLOR_1` (optional) is an emissive mask for shaders.
- **UVs:** `UV0` albedo/art (art window mapped to a unit square, circular mask in shader),
  `UV1` lightmap/AO when baked.
- **Poly budgets (triangles):** token ≤ 3k (frame + gems), hero medallion ≤ 8k, card ≤ 1.5k,
  card back variant ≤ 1k, board ≤ 60k (`lod1` ≤ 25k), menu scene ≤ 120k, card pack ≤ 5k,
  End Turn crystal ≤ 2k, mana crystal ≤ 300, shatter token ≤ 4k (12–20 chunks).
- **Registration:** each set has `src/scene/assets/sets/<set>.ts` exporting
  `models: ModelDef[] { id, url, preload?, triangles? }`; `useModel(id)` loads via `useGLTF`
  without Draco; `preloadModels(ids)` before a scene needs them. The build check fails if a
  GLB exceeds its declared triangle budget or references an external file.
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
- Components (WP-UI): `Button` (crystal-in-bezel: idle violet, primary teal, hover sparkle
  1.04 scale, pressed −2 px), `IconButton`, `Panel` (gilded frame), `Modal` (focus trap,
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

- Cinzel Decorative (logo/headings), Lilita One (numbers, buttons, banners — Latin only),
  Nunito (body, card text, all user text). Files under `src/assets/fonts/<family>/` with
  `OFL.txt`, declared in `ui/fonts.css` with `font-display: swap`; troika gets the same files.
- Lilita One is vendored by this scaffold (`src/assets/fonts/lilita-one/`). WP-UI adds the rest
  and removes the Google Fonts `<link>` from `index.html` when 2.0 becomes default (legacy uses
  MedievalSharp/Cinzel/Crimson Pro from it today).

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

- `CardBackDef { slug, rarity, model?, material params, animated: boolean }` registered in
  `scene/cardBacks/backs/<slug>.ts` (9 designs, WP-ASSET-CARDBACKS). The renderer
  `CardBackMaterial` takes a slug; unknown → `classic`.
- Ownership/equip from `CosmeticsService` (§12); the opponent's equipped back must come from the
  game view (`player.cardBack` — not in PROTOCOL.md yet, open question) and falls back to
  `classic`.

### 10.6 Legal pages, footer, consent (owner: WP-LEGAL)

Implements `remake-design/legal/LEGAL-NOTES.md` §6 and `registration-consent.md`:

- **Static pages:** `tools/legal/build-legal.mjs` converts `remake-design/legal/privacy-policy.md`
  and `terms-of-service.md` (copied into `docs/legal/` as the source of truth in this repo)
  into `public/legal/privacy-policy.html` and `public/legal/terms-of-service.html`
  (self-contained, no external CSS/fonts). It **fails the build** on any `[TO CONFIRM` marker
  or when the version in the document differs from `src/legal/versions.ts`.
- `src/legal/versions.ts`: `TERMS_VERSION`, `PRIVACY_VERSION`, `LEGAL_EFFECTIVE_DATE`,
  `CONTACT_EMAIL`. `src/legal/links.ts`: `/privacy`, `/terms`, contact `mailto:`.
- **Routes:** `/privacy` and `/terms` reachable logged out (vercel.json rewrites to the static
  HTML — the change is requested from the migration engineer / WP-QA owner of `vercel.json`).
- **Footer** (`src/legal/LegalFooter.tsx`): "Privacy Policy · Terms of Service · Contact" on
  every menu screen, logged out and in (the app shell puts it in `ScreenFrame`'s footer slot);
  inside the menu panel on phone landscape. **No footer over the 3D battle** — the in-match
  settings menu shows `LegalLinks` (same file) in a "Legal" section.
- **Registration consent:** `src/legal/ConsentCheckbox.tsx` — the unchecked native checkbox
  with the exact copy from `registration-consent.md`, embedded by the register form
  (WP-MENUS-A); submit disabled until checked; `AuthService.signUp` stores
  `user_metadata.legal { terms_version, privacy_version, age_confirmed, accepted_at,
  source: 'registration' }` and `privacy_version_seen`.
- **Existing accounts / new terms version:** after login, if
  `session.acceptedTermsVersion !== TERMS_VERSION`, a blocking `LegalGate` /
  `LegalAcceptancePrompt` (`src/legal/`, mounted by the app shell) with the same checkbox calls `AuthService.acceptLegal` (`source: 'login_prompt'`) and refreshes the
  session. A changed privacy version only shows a dismissible notice
  (`markPrivacySeen`). If the server refuses `joinGame`/`startAIGame` with
  `legal_acceptance_required`, the play screen opens the same prompt.
- **Storage disclosure (LEGAL-NOTES C11):** 2.0 writes only `mysteria.settings.v1`,
  `mysteria.v2` (flag), Supabase `sb-<project>-auth-token`, and legacy
  `tutorial_completed_<userId>`. Any new key must be added to the privacy policy table by the WP
  that introduces it.
- **Account deletion** UI comes with SECURITY-AUDIT Phase 3 (`delete_my_account()`); until the
  RPC exists the profile shows "Contact us to delete your account" (mailto).

---

## 11. Audio (`src/audio/`)

- `AudioManager` with an injected backend (`howlerBackend` in the app, fake in tests):
  buses `master`, `music`, `sfx`, `voice`, `ui` with volumes and mute from `settings`;
  `play(id, { rate? })`, `playMusic(id)` (crossfade 1.2 s), `stopMusic`, `preload(ids)`.
- Sound definitions are data: `SoundDef { id, bus, variants[], volume?, pitchJitter?, loop?,
  cooldownMs?, duck?, preload? }` registered by packs (`audio/packs/*.ts`, glob). Variants are
  chosen without immediate repeat; `cooldownMs` stops machine-gun stacking (a 10-unit AoE plays
  ≤ 3 impact sounds); `duck` lowers music for voice lines / big moments.
- Triggering: scene/VFX never call howler. Cues `sfx.play` and `EffectDescriptor.sound`
  → `audio().play()`; UI components play `ui.*` ids; hero intro lines on `game.start`.
- Music: menu and match tracks kept (owner); new SFX (damage, heal, death, freeze, shield pop,
  summon by rarity, legendary, deny, hover, flip, pack open stages) are delivered by WP-AUDIO
  into `src/assets/sounds/v2/` from `remake-design/sfx-work` / `staging/sfx`.
- Autoplay: audio unlocks on the first user gesture (howler `autoUnlock`); before that, music
  is queued.

---

## 12. Data layer and security boundary (`src/data/`)

- Screens use **only** `getServices()` (`data/index.ts`) and the interfaces in
  `data/services.ts`: `AuthService`, `ProfileService`, `CatalogService`, `CollectionService`,
  `DeckService`, `StoreService`, `ChallengeService`, `LeaderboardService`,
  `CosmeticsService`. Types are camelCase domain types (`data/types.ts`); database rows stay in
  `data/supabase/`.
- **Target model = SECURITY-AUDIT §4:** clients read; every valuable write is an RPC that takes
  the user from `auth.uid()` (no user id parameter), validates server-side and is the only
  write path: `buy_pack(p_pack_id)`, `accept_challenge`, `get_my_challenges()`,
  `claim_challenge`, `save_deck(p_deck_id, p_name, p_cards)` (30 cards, ≤ 2 copies,
  legendary ≤ 1, ≤ owned, ≤ 20 decks), `delete_deck`, `set_active_deck`, `set_hero`,
  `equip_card_back`, `buy_card_back`, `delete_my_account()`. Rewards, rank, stats and match
  results are written only by the game server (service role: `record_match_result`,
  `grant_card_back`).
- The interfaces already have that shape (no user ids on writes). The Supabase implementation
  is **transitional**: it wraps today's queries/RPCs (marked `TRANSITIONAL` in code) and
  switches each method to its §4.4 RPC when Phase 2 migrations are live — screens do not change.
- New accounts: the `handle_new_user` trigger (§4.6) creates profile, 500 gold, starter
  collection, **default deck** and default card back; 2.0 registration therefore only calls
  `auth.signUp` (legacy `create_profile` stays only for 1.x until Phase 4).
- Socket auth: the access token from `AuthService.getSession()`; `net/session` refreshes it
  on `onSessionChange` (`auth:refresh`), and handles the server's version gate
  (`clientVersion`, "please reload" screen).
- Client-side validation (username 3–20 `[A-Za-z0-9_]`, deck names ≤ 30 chars, chat 100
  chars) is UX only; the server/RPC is the authority.
- CSP and security headers (`connect-src 'self' <supabase> <game server>`, no inline
  scripts, `frame-ancestors 'none'`) are added to `vercel.json` by WP-QA with the migration
  engineer.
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
- **Dev playground** (`?v2=1&dev=playground`, dev server or `VITE_ENABLE_3D_SANDBOX=true`
  builds only): scripted matches (`src/dev/scripts/*.ts`, `ScriptBuilder`) drive the **real**
  `MatchController` + director + scene through `MockGameConnection`; controls for pause, next
  push, skip, restart, server pace, time scale (to 0.05× for frame-by-frame VFX review), hurry;
  status panel `data-testid="director-status"`. Every new beat rule / effect ships with a
  script that shows it.
- **E2E (Playwright, WP-QA):** `e2e/` with Chromium + WebKit + a mobile viewport: playground
  smoke (canvas renders, a scripted match reaches the end, 0 desyncs, no console errors, no
  third-party requests), auth flows against a local/staging stack with test accounts,
  a full AI match on the real server (smoke, nightly). Claude-in-Chrome checks are for
  ad-hoc review only, not CI.
- **Visual checks:** Playwright screenshots of the playground at fixed script steps and time
  scale 0 (deterministic RNG `core/rng.ts`), compared with a tolerance (`toHaveScreenshot`,
  WebGL in headless Chromium with SwiftShader); per tier and per aspect (16:9, 21:9, 4:3,
  portrait).
- **Gates for every commit:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
  Gates added by WPs: `npm run assets:check` (GLB budgets), `npm run legal:check`, `npm run
  e2e` (WP-QA, not required locally).

---

## 14. Migration plan

1. **Now (scaffold):** `src/index.jsx` boots legacy by default; `?v2=1` (sticky in
   `localStorage['mysteria.v2']`, `?v2=0` clears) or `VITE_DEFAULT_APP=v2` boots 2.0.
   2.0 shows a placeholder shell; the dev playground proves the pipeline.
2. **Build-out:** WPs deliver 2.0 behind the flag. Production builds contain 2.0 code but the
   flag stays opt-in; test accounts use `?v2=1`.
3. **Parity:** WP-QA runs the PARITY §8 checklist (1–111) on 2.0 and records results in
   `docs/PARITY-RESULTS.md`. All "keep" and "fix" items pass; owner signs off.
4. **Flip:** `VITE_DEFAULT_APP=v2` in Vercel production env (owner action); `?v2=0` remains an
   escape hatch for one release. SECURITY-AUDIT Phase 3 (new RPCs, revoked direct writes) ships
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

Decided here (see sections): single canvas; director with authoritative/presented snapshots
and declarative beat rules; cues as the only presentation channel; adopt-snapshot on gap
instead of a resync round trip; no optimistic state; server-only targeting; camera-space hand;
unlit card art; no shadows/Draco/KTX2/env maps in v1; GPU instanced particles; one
pre-fractured shatter mesh; `cardAssets` kept and extended; data services with
SECURITY-AUDIT-shaped interfaces over transitional Supabase calls; WP-LEGAL owns legal
pages, footer and consent.

Open (owner or server engineer):

1. `player.cardBack` (equipped back id) and an `emote` relay are not in PROTOCOL.md; WP-SRV-GAME
   to add (client ignores until present).
2. `hand[i].targeting` / `hero.abilityTargeting` timing: client is ready; targeted spells
   stay random until the server sends `mode: 'chosen'` (TARGETING-PROPOSAL approval).
3. Draw rule (PARITY B20/60): show "Draw" (`winner: 'draw'`) — server records seat 0.
4. AI pacing: the AI's whole turn may arrive in one burst; the director paces it, but the
   server should not end the AI turn faster than ~0.6 s per action (WP-SRV-GAME).
5. Lilita One lacks Czech glyphs (fine while UI is English-only).
6. PROTOCOL.md is under review; adapter changes stay inside `src/net/protocol/`.
