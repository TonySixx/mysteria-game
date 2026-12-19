# `src/audio/match` — match cues → sound

`bindMatchAudio(controller)` (or `useMatchAudio(controller)` from `audio/react`) subscribes
`MatchAudio` to the controller's cue bus, clock and match store. Every sound is scheduled on the
game clock: `sync` sounds are pre-rolled by the file's sync point (the transient) so impacts,
slams and shatters land on the visual frame, and hit-stop / slow motion stretch the schedule like
the animation (`AudioTimeline`, `GameClock.realSecondsUntil`).

## Who owns which sound (decision of 2026-12, coordinator)

Two paths can start a sound during a match. Each moment belongs to exactly one of them:

| Path | Owns |
|---|---|
| **Effect descriptors** (`src/vfx/effects`, `src/vfx/catalog`; the VFX runtime sends their ids back as `sfx.play`) | Spell and hero-power **cast** and **impact** one-shots; keyword effects that have **no semantic cue** of their own |
| **`audio/match` semantic mapping** (this folder) | Everything else: card draw/play/burn/discard, summon by tier, attack wind-up/dash, damage and heal ticks, death shatter, shield gain/pop, taunt, freeze/thaw (`unit.keyword`), triggers and deathrattles, rune / ley, turn start/end, mana, fatigue, secrets, countered spells, emotes, voice lines, low-health heartbeat, game over, rewards, own input feedback, **travel loops** |

How the two meet:

- **A descriptor names a sound** (`sound.start`, `sound.impact` or a `{ kind: 'sound' }` layer
  with a real id from `src/audio/soundIds.ts`): `audio/match` does not play that effect's element
  cast / impact / area sound, and keeps the generic hit and heal ticks of its targets quiet around
  its impact. It still plays the **travel loop** for the effect's projectile or beam (one-shot
  `sfx.play` requests cannot be stopped or follow a moving projectile, so loops are refused there).
- **A descriptor names no sound** (or an id that is not a sound id): `audio/match` plays the
  element family — `spell.<element>.cast` at the effect start, `spell.<element>.travel` over the
  flight, `spell.<element>.impact` per target (two at most) or one `spell.<element>.aoe` for
  three or more targets — timed from the descriptor's layers and `impactAt`.
- **Hero powers**: `hero.power.<theme>` at `hero.ability`, unless the hero power's cast effect
  (`heroPowerEffects(heroId).cast`) names a sound — then the descriptor owns it.
- **Double-start guard**: one sound id never starts twice within 80 ms (`DOUBLE_START_MS`) for the
  same target, whichever path asked. `sfx.play` without `at` matches every target.
- **Areas**: repeated `sfx.play` of one id (an area effect's per-target instances, ≤ 60 ms
  apart) thin out like hits — 1, 0.8, 0.65, 0.55, then silent — and pan per target when the
  request carries `at`.

### Ids a descriptor may name

`spell.{fire,frost,lightning,arcane,holy,shadow,nature}.{cast,impact,aoe}`, `spell.physical.cast`,
`hero.power.{generic,fire,holy,arcane,earth,war,frost}`, and for visuals without a cue of their
own: `unit.silence`, `unit.copy`.

Descriptor sounds play from the start of the file at the moment the runtime fires them. Almost
all of the ids above have their transient at the file start; two have a build-up first:
`spell.shadow.impact` (0.32 s) and `secret.trigger` (0.30 s). Put those in a `sound` layer at
`impactAt − 0.32` rather than in `sound.impact`.

### Ids a descriptor must not name

Owned by the semantic mapping (a descriptor naming them would double or be guarded away):
`card.*`, `turn.*`, `mana.*`, `unit.summon.*`, `unit.attack.*`, `unit.impact.*`, `unit.miss`,
`unit.death`, `unit.deathrattle`, `unit.trigger`, `unit.shield.*`, `unit.taunt.*`, `unit.freeze`,
`unit.thaw`, `unit.buff`, `unit.debuff`, `unit.heal`, `unit.stealth`, `unit.bounce`,
`unit.transform`, `unit.steal`, `hero.damage.*`, `hero.heal`, `hero.death`,
`hero.fatigue`, `hero.lowHealth.*`, `secret.set`, `secret.trigger`, `spell.fizzle`, `match.*`,
`voice.*`, `ui.*`, `meta.*`, `amb.*`, `music.*`, and every loop (`*.travel`).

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
(`ready` only, once per turn start), `fx.effect`, `sfx.play`, `emote.show`, `game.over` (every
reason, draw included), `game.rewards`, `board.resync`.

Silent on purpose: `rune.ignite` / `rune.collapse` (the summon slam, the shatter, the bounce and
the steal carry them), `ley.pulse` other than `ready` (the summon / hero power / steal carry
them), `camera.*`, `time.*`, `card.hover`. Cues with `meta.catchUp` play nothing; `board.resync`
cancels everything queued and rebuilds the heartbeat from the new state.
