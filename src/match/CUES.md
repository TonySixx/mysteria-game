# Match cues — reference

Cues are the only channel from the match layer to everything that presents a match: the
board (WP-BOARD), VFX (WP-VFX-*), audio (WP-AUDIO) and the match HUD. The director emits them
while it plays a beat; `MatchController` adds the few that do not come from the event stream
(`emote.show`, `game.rewards`). The types are in `src/match/cues.ts` (`CueMap`): that file is
the source of truth for every field. This page covers the rules, the timing and which beat
emits what.

```ts
controller.cues.on('unit.attack', (params, meta) => { … });
controller.cues.onAny((name, params, meta) => { … });
```

## Contract

1. **Cues never carry persistent state.** Units, stats, hand, mana and secrets come from the
   *presented* snapshot (`store.presented`). A cue only decorates the transition. Dropping a
   cue (skip, catch-up, reconnect, hidden tab) can never desync the board. Values inside cues
   (`health`, `attack`, …) are for labels and previews only.
2. **A cue is emitted when it should start.** Every duration in it (`impactAt`, `duration`,
   `holdFor`, `crackFor`, …) is in seconds at 1×, relative to the emission. Divide it by
   `meta.rate` and advance with `controller.clock` (which already includes hit-stop and slow
   motion).
3. **Commit order.** The state change a cue describes is committed to the presented snapshot
   no later than the cue's impact time. Inside one instant, commits come before cues.
   **Removal cues** (`unit.die`, `unit.remove`, `unit.toHand`, `unit.transform` for the old
   unit, `rune.collapse`) arrive right after the unit left the snapshot: keep a ghost of the
   token where it was (anchors keep the last position for 10 s). Other cues can also name a
   unit that has just left: a deathrattle's `unit.trigger` and `fx.effect trigger.pulse`, an
   impact on a unit the same hit killed, `unit.attackCancel` for an attacker that died to a
   secret. For every such unit, `meta.ghosts[instanceId]` = `{ side, index, count }` is its
   last slot, so it can be anchored where it stood.
4. **Unknown cues are harmless.** New names are added only by WP-MATCH, on request.
5. **Reduced motion.** The director drops `camera.*`, `time.hitStop` and `time.slowMotion`.
   Everything else still arrives with `meta.reducedMotion = true`: calm the particles and
   flashes, but never remove information.

`meta` (`CueMeta`):

| field | meaning |
|---|---|
| `beatId` | the beat that emitted the cue; 0 = outside a beat (resync, emote, rewards) |
| `rate` | playback speed at emission (1 normal, up to 2.5 when hurried or catching up) |
| `reducedMotion?` | reduced motion is on (absent = false) |
| `catchUp?` | the director is racing through a backlog (rate ≥ 2): keep tails short (absent = false) |
| `ghosts?` | units the cue names that are no longer on the presented board, with their last slot (rule 3) |

## Beats and what they emit

A **beat** is one readable moment. Events are grouped **by cause up to the next root event**
(`cardPlayed`, `attackDeclared`, `heroAbilityUsed`, turn changes, game start/over). A spell's
hits, the deaths they cause and every reaction to those deaths (deathrattles, on-death buffs,
damage-taken triggers, Spirit Healer heals) play as **one** beat. Times below are for 1×.

| beat (`BeatInfo.kind`) | events | cues, in order |
|---|---|---|
| `gameStart` | gameStarted | `game.start`, `voice.line` ×2 |
| `turnStart` | [turnEnded] turnStarted manaChanged(turnStart) [thaws] | `turn.start`, `ley.pulse{ready}` per unit of the starting side, `mana.change`, thaw `fx.effect keyword.thaw` + `unit.keyword` |
| `turnEnd` | lone turnEnded | `turn.end` |
| `play.unit` / `summon.<tier>` | cardPlayed mana unitSummoned | `card.play`, `mana.change`, `unit.summon` (+ `rune.ignite`, `ley.pulse{summon}`, `camera.shake` at `slamAt`); legendary adds `camera.focus` + `time.slowMotion` |
| `play.spell` → `spell` | cardPlayed mana spellCast effects… | `card.play` (+ `aim.show` for the opponent's targeted card), cast `fx.effect` (targets = every hit, `outcomes`, `targetMode`), then the chain (below) |
| `play.secret` / `secretSet` | cardPlayed mana secretSet | `card.play{as:'secret'}`, `secret.set` |
| `secret` | secretTriggered effects… | `secret.reveal` (holds `holdFor`), `fx.effect secret.reveal`, `camera.focus`, `time.slowMotion`, then the chain |
| `heroPower` | heroAbilityUsed effects… mana | `hero.ability` (+ `aim.show` for the opponent), cast `fx.effect`, chain, `mana.change` |
| `trigger` | triggered effects… | `unit.trigger`, `fx.effect trigger.pulse`, chain |
| `attack` | attackDeclared hits deaths reactions | `unit.attack` (windup → contact at `impactAt`), impact `fx.effect` (attacker element, outcomes per struck), hits, deaths, reactions; heavy/lethal accents |
| `attack.windup` | attackDeclared, hits not here yet (secret first) | `unit.attackWindup` (hold the pose) |
| `attack.resume` | the hits arriving later | `unit.attack{resume:true}` … |
| `attack.cancel` | attackCancelled | `unit.attackCancel` |
| `fatigue` | fatigue damage(fatigue) | `hero.fatigue`, `fx.effect deck.fatigue`, hit with `number.float{variant:'fatigue'}` |
| `effects` / `deaths` | effects or deaths outside any cause | as in the chain |
| `miss` | lone attackMissed | `unit.miss`, `number.float{variant:'miss'}` |
| `gameOver` | gameOver | `hero.defeat` per loser (both on a draw), `fx.effect hero.defeat` (heroDefeated), `camera.focus`, `game.over` (shows the result at `revealAt`) |
| `instant` | unknown, overload/bonus scheduling alone | nothing; the snapshot settles it |

### The chain (inside a beat)

`composeChain` lays a cause's consequences out on one timeline:

- **Outer hits** (the cause's own effects): `entity.hit` / `entity.heal` / `unit.stats` /
  `unit.keyword` / `unit.shieldPop` + `number.float`. Several targets ripple about 45 ms apart
  (AoE). A random-pick spell goes one by one (about 270 ms). Combat hits land together.
- **Deaths** come about 80 ms after the last hit. They emit `unit.die{crackFor 0.3, reflowAfter 0.5}`,
  `fx.effect unit.death` and `rune.collapse{death}` at +`crackFor`.
- **Reactions** (deathrattle, on-death, damage-taken, divine-shield-lost, on-kill, spell-cast,
  curse): `unit.trigger` + `trigger.pulse` on the reacting unit (or its ghost). Then a zap
  `fx.effect` (the unit's cast, ≥ 0.22 s) carries the reaction's effect to each target. Effects
  on itself follow after 0.16 s.
- Summons inside a chain: `unit.summon` + `fx.effect unit.summon.token` + `rune.ignite` +
  `ley.pulse{summon}`. Transform, bounce and control emit `unit.transform`, `unit.toHand` and
  `unit.controlChange` with their `rune.collapse` / `rune.ignite`.

Accents: a lethal hit on a hero adds `time.hitStop 140`, `time.slowMotion 1100 @0.3`,
`camera.focus strong`, `camera.shake heavy` and `sfx.play stinger.lethal`. An AoE hitting at
least 3 targets adds a 70 ms hit-stop and a shake (heavy from 10 total damage, else medium). A
heavy hit (≥ 5) adds a hit-stop and a shake (medium in combat, light elsewhere). A spell's own
killing hit on a unit adds `time.hitStop 60` and `camera.shake light` at that hit. A chain gets
at most one hit-stop: the first that applies of lethal hero, big AoE, heavy hit, spell kill.
Legendary summons add a camera push, a medium shake at the slam (0.42 s) and slow motion.

## Pacing

- A normal attack takes about 1.2 s (contact at 0.34 s for own units, 0.47 s for the
  opponent's). A turn start holds under 1.4 s. A 4-target AoE with deaths and a deathrattle
  stays under 1.8 s.
- The director speeds up by **queued actions** (root events only; one long chain never speeds
  itself up): 3 → 1.25×, 5 → 1.6×, 8 → 2.5×. Holding *hurry* (Space / pointer) gives 2.5×. 80
  queued events or a tab hidden for 2 s skip to the latest state with `board.resync`.
- An attack wound up for a secret whose hits never come is always settled: when the next
  action starts (or a skip), `unit.attackCancel { reason: 'interrupted' | <skip reason> }`.
- A join intro longer than 24 events is cut to its last action (or dropped); the snapshot is
  already shown.
- Nothing is emitted before the scene is ready (`MatchController` option `sceneReady: false`,
  then `setSceneReady(true)` from the scene's ready signal): the clock stands still and pushes
  wait. On ready the opening plays from its start. If more than 24 events piled up, the newest
  state is adopted like a join (the rule above).
- Same-target hits (Magic Arrows twice on one unit) are 0.27 s apart, each with its own number
  and flinch; a shield pop, stat change or keyword on the hit target follows its hit at once.
- Input during a blocking beat is not refused: the completed action is queued (`queued`
  feedback), re-checked against the newest server state when the lock lifts, then sent or
  bounced. A held gesture is re-checked on every server change and cancelled with `blocked`
  feedback when it became illegal (turn passed, game over, card gone, mana).
- `MatchController` rate-limits slow motion (at most one per 1.2 s). It drops slow motion
  above 1.5× and hit-stops above 2×.
- Own actions: the controller tells the director which action it sent. The confirming beat is
  emitted with `fromPending: true` (continue from the drop pose, no reveal).

## Effect ids

Per-card ids come from the injected lookup (`vfx/catalog/cardEffects`: `cast`, `summon`,
`attackImpact`, `death`). The director's own ids are listed in `DIRECTOR_EFFECTS`
(`src/match/cues.ts`): `impact.melee|heavy|<element>`, `projectile.<element>`, `cast.<element>`,
`unit.summon[.rare|.epic|.legendary|.token]`, `unit.death|transform|control|bounce|banish`,
`trigger.pulse`, `keyword.*`, `stat.buff|debuff`, `heal.generic`, `mana.gain|overload`,
`secret.reveal`, `hero.swap|defeat`, `deck.fatigue`, `card.burn`. Every `fx.effect` carries
`outcomes` aligned with `targets` (`damage`, `lethal`, `shieldPop`, `heal`, `buff`, `debuff`,
`freeze`, `keyword`, `summon`, `transform`, `control`, `bounce`, `mana`, `swap`, `none`, …).

## Sounds

The director does not play sounds through cues. WP-AUDIO maps the semantic cues (draw,
`card.play`, `unit.summon` with its card, hits, deaths, keywords, secrets, turn changes,
`hero.fatigue`, `spell.countered`, game over) itself. `sfx.play` is only for one-offs that no
semantic cue names (`stinger.lethal`) and for sounds named by effect descriptors.

## Seeing them

Playground: `?v2=1&dev=playground&script=<id>`. Scripts: `basic-combat`, `showcase-opening`,
`showcase-spells`, `showcase-secrets`, `showcase-control`, `showcase-stress`, `end-lethal`,
`end-defeat`, `end-surrender`, `end-disconnect`, `end-draw`, `end-fatigue`. Together they cover
every event type; `src/dev/scripts/scripts.test.ts` proves it.
