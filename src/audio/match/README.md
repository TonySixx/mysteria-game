# `src/audio/match` — match cues → sound

`bindMatchAudio(controller)` (or `useMatchAudio(controller)` from `audio/react`) subscribes
`MatchAudio` to the controller's cue bus, clock and match store. Every sound is scheduled on the
game clock: `sync` sounds are pre-rolled by the file's sync point (the transient) so impacts,
slams and shatters land on the visual frame, and hit-stop / slow motion stretch the schedule like
the animation (`AudioTimeline`, `GameClock.realSecondsUntil`).

## Who owns which sound (coordinator decision, final)

There is ONE path for effect sounds: the VFX runtime sends a cue at the real time each sounding
layer of an effect fires (start, impact; per staggered target, with a per-effect cap), and
`audio/match` plays it. `audio/match` never reads `EffectDescriptor.sound` and plays nothing of
its own for `fx.effect`.

| Path | Owns |
|---|---|
| **Effect descriptors** (`src/vfx/effects`, `src/vfx/catalog`) → VFX runtime → `sfx.play` / `sfx.loopStart` … `sfx.loopStop` | Spell and hero-power effect sounds: cast, travel loops, impact, area; keyword visuals that have **no semantic cue** of their own |
| **`audio/match` semantic mapping** (this folder) | Everything that is not an effect: card draw/play/burn/discard, summon by tier, attack wind-up/dash, damage / heal / stat ticks, death shatter, shield gain/pop, taunt, freeze/thaw (`unit.keyword`), triggers and deathrattles, hero-power activation (`hero.ability` → `hero.power.*`), ley pulse, turn start/end, mana, fatigue, secrets, countered spells, emotes, voice lines, low-health heartbeat, game over, rewards, own input feedback |

How the two meet:

- **Impact windows.** `fx.effect` opens a window on its targets around the effect's `impactAt`
  (timing from the VFX registry; −0.15 s … +0.3 s, +0.06 s per target for staggers). If the
  effect sounds inside it (a `sfx.play` at one of the targets, or without a position), that sound
  carries the moment and the targets' damage / heal / stat ticks stay quiet. A tick inside a
  window waits at most `EFFECT_GRACE_MS` (50 ms) for that sound; if none comes (an effect without
  sounds) the tick plays — an elemental hit as `spell.<element>.impact`, otherwise the physical
  hit. Hits outside any effect (melee, fatigue) are never held.
- **Double-start guard.** One sound id never starts twice within 80 ms (`DOUBLE_START_MS`) for
  the same target, whichever path asked. `sfx.play` without `at` matches every target.
- **Areas.** Repeated `sfx.play` of one id (an area effect's per-target instances, ≤ 60 ms apart)
  thin out like hits — 1, 0.8, 0.65, 0.55, then silent — and pan per target when the request
  carries `at`. An area that plays one `spell.<element>.aoe` is one event.
- **Loops** are refused through `sfx.play` (a one-shot cannot be stopped). Proposed cue pair,
  handled already: `sfx.loopStart { key, id, from?, to?, travel? }` — `key` unique per running
  instance (e.g. `${instance}:${layer}:${target}`), pan glides from `from` to `to` over `travel`
  game seconds — and `sfx.loopStop { key, fadeMs? }`. A loop without its stop fades out after
  8 s; `board.resync` and unbinding stop all loops.

### Ids a descriptor may name

`spell.{fire,frost,lightning,arcane,holy,shadow,nature}.{cast,impact,aoe}`, `spell.physical.cast`,
`spell.<element>.travel` (loops, via `sfx.loopStart` only), and for visuals without a cue of their
own: `unit.silence`, `unit.copy`.

Effect sounds play from the start of the file at the moment the runtime fires them. Almost all
of the ids above have their transient at the file start; `spell.shadow.impact` has a 0.32 s
build-up first — fire it 0.32 s before the impact (a `sound` layer at `impactAt − 0.32`).

### Ids a descriptor must not name

Owned by the semantic mapping (a descriptor naming them would double, or be guarded away):
`card.*`, `turn.*`, `mana.*`, `unit.summon.*`, `unit.attack.*`, `unit.impact.*`, `unit.miss`,
`unit.death`, `unit.deathrattle`, `unit.trigger`, `unit.shield.*`, `unit.taunt.*`, `unit.freeze`,
`unit.thaw`, `unit.buff`, `unit.debuff`, `unit.heal`, `unit.stealth`, `unit.bounce`,
`unit.transform`, `unit.steal`, `hero.power.*`, `hero.damage.*`, `hero.heal`, `hero.death`,
`hero.fatigue`, `hero.lowHealth.*`, `secret.set`, `secret.trigger`, `spell.fizzle`, `match.*`,
`voice.*`, `ui.*`, `meta.*`, `amb.*`, `music.*`.

`sfx.play` from the director itself is only `stinger.lethal`, which is intentionally silent here:
the lethal hit and the hero's death carry that moment.

## Cue coverage

Mapped: `game.start`, `voice.line` (queued, never overlapping), `turn.start/end`, `card.draw`,
`card.burn`, `hero.fatigue`, `card.play`, `card.toHand/discard/expire/transform/steal`,
`card.shuffleIntoDeck`, `hand.redraw`, `spell.countered`, `unit.summon` (tier and rarity),
`unit.attackWindup` → `unit.attack {resume}` / `unit.attackCancel`, `unit.attack`, `unit.miss`,
`unit.die` (shatter at `crackFor`, three per burst at most), `unit.remove`, `unit.transform`,
`unit.toHand`, `unit.controlChange`, `unit.keyword`, `unit.shieldPop`, `unit.stats`,
`unit.trigger`, `entity.hit`, `entity.heal`, `number.float`, `hero.ability`, `hero.healthSwap`,
`hero.defeat`, `secret.set/reveal`, `mana.change/overload/bonus`, `aim.show`, `ley.pulse`
(`ready` only, once per turn start), `fx.effect` (impact windows only), `sfx.play`,
`sfx.loopStart/loopStop`, `emote.show`, `game.over` (every reason, draw included),
`game.rewards`, `board.resync`.

Silent on purpose: `rune.ignite` / `rune.collapse` (the summon slam, the shatter, the bounce and
the steal carry them), `ley.pulse` other than `ready` (the summon / hero power / steal carry
them), `camera.*`, `time.*`, `card.hover`. Cues with `meta.catchUp` play nothing; `board.resync`
cancels everything queued and rebuilds the heartbeat from the new state.
