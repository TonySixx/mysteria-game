import { Emitter, type Unsubscribe } from '../core/emitter';
import type { CardFace, HandCard, UnitCard } from '../domain/cards';
import type { EntityRef, HeroRef, TargetRef, UnitRef } from '../domain/entities';
import type { GameResult } from '../domain/snapshot';
import type { TargetMode } from '../domain/events';
import type { EmoteId } from '../domain/intents';
import type { MatchRewards } from '../net/GameConnection';
import type { Element, GameOverReason, InstanceId, Keyword, Rarity, Side } from '../domain/types';
import type { EffectId } from '../vfx/types';

/**
 * Cues are TRANSIENT presentation instructions the director emits while it plays a beat
 * ("lunge this unit at that hero now", "pop a -6 here", "play effect spell.fireball").
 * Full reference with timing rules and examples: `src/match/CUES.md`.
 *
 * Rules:
 * 1. Persistent state (which units exist, their stats, the hand, mana, secrets) is NEVER carried
 *    by cues. The scene renders it declaratively from the PRESENTED snapshot (store). Cues only
 *    decorate the transition, so a dropped cue (skip, catch-up, reconnect, hidden tab) can never
 *    desync the board. Values in cues (`health`, `attack`…) are for labels and previews only.
 * 2. A cue is emitted at the moment it should START. Every duration inside a cue (`impactAt`,
 *    `duration`, `holdFor`…) is in seconds at 1× and relative to the emission; consumers divide
 *    by `meta.rate` (playback speed at emission) and advance with `controller.clock.delta` (which
 *    already includes hit-stop and slow motion).
 * 3. State changes the cue talks about are committed to the presented snapshot no later than the
 *    cue's impact time; a cue never arrives before the entity it references exists in the
 *    presented snapshot, EXCEPT removal cues (`unit.die`, `unit.remove`, `unit.toHand`,
 *    `unit.transform` for the old unit), which arrive right after the unit left the snapshot:
 *    the board keeps a ghost of the token for the cue's animation (anchors keep the last known
 *    position for 10 s). Other cues may also name a unit that has just left the presented board
 *    (a deathrattle's `unit.trigger` / `fx.effect trigger.pulse`, an impact on a unit killed by
 *    the same hit, the settle of an attacker that died to a secret). For every such unit
 *    `meta.ghosts[instanceId]` gives its last slot (`index` of `count` in its row), so it can be
 *    anchored at its former position even when no ghost is kept.
 * 4. Unknown or unhandled cues are harmless. New cue names are added here by WP-MATCH (owner) on
 *    request from WP-BOARD / WP-VFX-* / WP-AUDIO / WP-MATCH-HUD.
 * 5. With reduced motion the director does not emit `camera.*` moves, `time.hitStop` or
 *    `time.slowMotion`; everything else still arrives (information is never removed) and
 *    `meta.reducedMotion` tells consumers to calm particles and flashes.
 */
export interface CueMap {
  // ── game flow ──────────────────────────────────────────────────────────────────────────────
  /**
   * Game intro (once, from the join snapshot's intro events): heroes rise onto their medallions,
   * the first player's hero speaks first (`voice.line` cues follow). `duration` = whole intro.
   */
  'game.start': { firstSide: Side; duration: number };
  /** Turn change: "YOUR TURN" / "OPPONENT'S TURN" banner for `bannerFor`, ley-lines flow to `side`. */
  'turn.start': { side: Side; turn: number; bannerFor: number };
  'turn.end': { side: Side };
  /**
   * Game result. Arrives after the final blow has played out. `finalBlow` names what dealt the
   * lethal damage (B15) — null for surrender, disconnect or when unknown. The HUD shows the
   * result screen after `revealAt` (the hero-defeat animation plays first).
   */
  'game.over': { result: GameResult; finalBlow: FinalBlow | null; revealAt: number };
  /** Gold and challenge progress arrived after the game (`rewardEarned`): play the rewards on the result screen. */
  'game.rewards': { rewards: MatchRewards };
  /** A hero is defeated: medallion cracks and shatters (heroDefeated), dims (surrender, disconnect). */
  'hero.defeat': { side: Side; reason: GameOverReason; duration: number };

  // ── cards (hand, deck) ─────────────────────────────────────────────────────────────────────
  /**
   * Card flies from the deck to `handIndex` (`flight` s). `card` is the face when the viewer may
   * see it (own draws), else hidden. `fromDeck` false = conjured in place (Fate Token draw).
   */
  'card.draw': { side: Side; cardId: InstanceId | null; card: HandCard; handIndex: number; fromDeck: boolean; flight: number };
  /** Drawn with a full hand: the card flies out, shows its face for ~0.5 s, burns to ash. */
  'card.burn': { side: Side; card: HandCard; duration: number };
  /** Empty deck: dust puff from the deck, a skull rises; the fatigue `damage` lands at `impactAt`. */
  'hero.fatigue': { side: Side; amount: number; impactAt: number };
  /**
   * A card leaves the hand to be played. Own card that the player released (`fromPending`):
   * continue from where it was dropped. Otherwise it flies from `handIndex` to the reveal spot
   * above the board, faces the camera for `revealFor` (opponent cards: readable), then:
   * `as: 'unit'` → it will land at `position` (`unit.summon` follows), `'spell'` → it dissolves
   * into its cast, `'secret'` → it flies face down to the secret zone. `target`: the player's
   * chosen target (draw an `aim.show` arrow — the director emits that cue too).
   */
  'card.play': {
    side: Side;
    card: HandCard;
    handIndex: number;
    as: 'unit' | 'spell' | 'secret';
    fromPending: boolean;
    revealFor: number;
    position: number | null;
    target: TargetRef | null;
  };
  /** A card appears in a hand without a draw (generated, copied, returned by an effect). */
  'card.toHand': { side: Side; cardId: InstanceId | null; card: HandCard; handIndex: number; reason: string; source: EntityRef | null };
  /** Chaos Imp / Chaos Lord: the card rises out of the hand and burns. */
  'card.discard': { side: Side; card: HandCard; source: EntityRef | null };
  /** Fate Token used up at the turn start: it dissolves into light (a draw follows). */
  'card.expire': { side: Side; card: HandCard };
  /** A card in hand morphs into another (Hand of Fate → Fate Token). */
  'card.transform': { side: Side; from: HandCard; to: HandCard; handIndex: number };
  /** Mind Theft: the card flies from `from`'s hand to `to`'s hand (or burns when `burned`). */
  'card.steal': { from: Side; to: Side; card: HandCard; handIndex: number | null; burned: boolean };
  /** Cards fly into a deck and the deck shuffles. */
  'card.shuffleIntoDeck': { side: Side; count: number; cards: HandCard[]; source: EntityRef | null };
  /** Hand of Fate: `returned` fly into the deck, it shuffles, `drawn` come back one by one. */
  'hand.redraw': { side: Side; returned: Array<InstanceId | null>; kept: InstanceId[]; drawn: HandCard[]; duration: number };
  /** Counterspell: the cast card shatters with a counter rune. `by` = the secret that countered it. */
  'spell.countered': { side: Side; cardId: InstanceId | null; by: EntityRef | null };

  // ── units ──────────────────────────────────────────────────────────────────────────────────
  /**
   * A unit lands at `position`. `reason: 'played'` from hand (rune circle, column of light, slam
   * at `slamAt`, dust ring, light shake), anything else is conjured by an effect (`source`).
   * `tier` picks the extra layers (style bible §1.6): rare sparkle, epic rune ring, legendary
   * god-rays + video + camera push (the director adds `camera.focus` / `time.slowMotion`).
   */
  'unit.summon': {
    unit: UnitRef;
    /** The unit's card (name, rarity, cost, stats) — audio picks the landing weight from it. */
    card: UnitCard;
    position: number;
    legendary: boolean;
    tier: SummonTier;
    rarity: Rarity | null;
    reason: string;
    source: EntityRef | null;
    fromPending: boolean;
    slamAt: number;
    duration: number;
  };
  /**
   * Attack animation, whole: wind up (tilt back) until `windup`, lunge, contact at `impactAt`
   * (state commits there), return by `duration`. `heavy` (≥ 5 damage) / `lethal` scale the
   * impact. `resume` = the attacker was already holding a wind-up (`unit.attackWindup`).
   */
  'unit.attack': {
    attacker: UnitRef;
    target: TargetRef;
    windup: number;
    impactAt: number;
    duration: number;
    heavy: boolean;
    lethal: boolean;
    resume: boolean;
  };
  /** The attack is interrupted by a secret: wind up and HOLD the pose until `unit.attack` (resume) or `unit.attackCancel`. */
  'unit.attackWindup': { attacker: UnitRef; target: TargetRef | null; windup: number };
  /** The interrupted attack does not happen (attacker died, got frozen…): settle back. */
  'unit.attackCancel': { attacker: UnitRef | null; reason: string };
  /** Blind Assassin: the swing whiffs past the target; "MISS" label. */
  'unit.miss': { attacker: UnitRef; target: EntityRef; counterAttack: boolean };
  /**
   * The unit died. It already left the presented board: keep a ghost of the token where it
   * was, let it crack for `crackFor` (violet light leaking), then shatter; close the board gap
   * after `reflowAfter`.
   */
  'unit.die': { unit: UnitRef; card: CardFace; cause: string; crackFor: number; reflowAfter: number };
  /** Gone without dying (Phantom Mirage could not return): fade/banish the ghost. */
  'unit.remove': { unit: UnitRef; card: CardFace; reason: string; reflowAfter: number };
  /** Polymorph: the old token (ghost) poofs, the new unit `into` grows in its slot. */
  'unit.transform': { unit: UnitRef; into: InstanceId; intoCard: CardFace; position: number; duration: number };
  /** Soothing Return: the token lifts, turns into its card and flies to `side`'s hand at `handIndex`. */
  'unit.toHand': { unit: UnitRef; side: Side; card: HandCard; handIndex: number; duration: number };
  /** Mind Control / Phantom Mirage: a chain/tether pulls the unit across to `to`'s board at `position`. */
  'unit.controlChange': { unit: UnitRef; from: Side; to: Side; position: number; temporary: boolean; reason: string; duration: number };
  /** Keyword appears/disappears with its transition (taunt wall rises/crumbles, ice shell grows/melts, bubble forms). */
  'unit.keyword': { unit: UnitRef; keyword: Keyword; gained: boolean; refreshed: boolean };
  /** Divine Shield absorbed a hit: the bubble cracks along hex edges and shatters into gold shards. */
  'unit.shieldPop': { unit: UnitRef; source?: EntityRef | null };
  /** Stats changed: gems flash and tick with a bounce; buff ribbon up / debuff drip down. */
  'unit.stats': { unit: UnitRef; attackDelta: number; healthDelta: number; attack: number; health: number; maxHealth: number; reason: string };
  /** An ability fires (battlecry, deathrattle, end of turn…): rune pulse on the unit (or its ghost). */
  'unit.trigger': { unit: UnitRef; trigger: string; name: string };

  // ── rune circles and ley lines (A9: per-token circles that re-flow with the row) ───────────
  /** The rune circle under a unit lights up (with `unit.summon`, at the slam). */
  'rune.ignite': { unit: UnitRef; tier: SummonTier };
  /** The rune circle under a unit collapses (with `unit.die` / `unit.remove` / `unit.toHand`). */
  'rune.collapse': { unit: UnitRef; reason: 'death' | 'removed' | 'bounce' | 'transform' | 'control' };
  /** Energy runs along the ley line from a hero to one of its units (summon, readying at turn start, hero-power buff). */
  'ley.pulse': { from: HeroRef; to: UnitRef; reason: 'summon' | 'ready' | 'heroPower' | 'control' };

  // ── any character (unit or hero) ───────────────────────────────────────────────────────────
  /** Something got hit: white flash + recoil away from `source`; `lethal` adds the crack start. */
  'entity.hit': { target: UnitRef | HeroRef; amount: number; health: number; lethal: boolean; heavy: boolean; source: EntityRef | null; element: Element | null };
  /** Healed: green-gold motes spiral up, health gem pulses. */
  'entity.heal': { target: UnitRef | HeroRef; amount: number; health: number; source: EntityRef | null };
  /**
   * Floating combat text (Lilita One). `kind` picks colour and motion: damage red, heal green,
   * buff gold, mana cyan. `variant` refines it: `fatigue` (red with a skull), `miss` (white
   * "MISS", value 0), `debuff` (violet). Consumers that do not know a variant use `kind`.
   */
  'number.float': { target: EntityRef; value: number; kind: 'damage' | 'heal' | 'buff' | 'mana'; variant?: 'fatigue' | 'miss' | 'debuff'; element?: Element | null };

  // ── heroes ─────────────────────────────────────────────────────────────────────────────────
  /** Hero power used: the power button flips/glows, the hero gestures. Its effect cues follow. */
  'hero.ability': { side: Side; heroId: number; abilityName: string | null; target: TargetRef | null };
  /** Soul Exchange: a beam links both heroes and their health values swap at `swapAt`. */
  'hero.healthSwap': { heroes: Array<{ side: Side; health: number; previousHealth: number }>; swapAt: number };
  /** Hero voice line (audio + speech bubble). `line: 'intro'` = the PARITY §2.16 intro line. */
  'voice.line': { side: Side; heroImage: string; line: 'intro' };

  // ── secrets ────────────────────────────────────────────────────────────────────────────────
  /** A secret goes into `side`'s secret zone (face down for the opponent). */
  'secret.set': { side: Side; secretId: InstanceId | null; card: CardFace | null };
  /**
   * Secret revealed: the secret prop bursts open, the card rises large and faces the camera for
   * `holdFor`, then dissolves (its effects follow). `triggeredBy` = the card/unit that sprang it.
   */
  'secret.reveal': { side: Side; secretId: InstanceId | null; card: CardFace; trigger: string; triggeredBy: EntityRef | null; holdFor: number };

  // ── mana ───────────────────────────────────────────────────────────────────────────────────
  /** Crystals fill / drain / appear (`delta` may be 0 at a turn start). */
  'mana.change': { side: Side; delta: number; reason: string; mana: number; maxMana: number };
  /** Overload scheduled: `total` crystals get a lock rune for next turn. */
  'mana.overload': { side: Side; amount: number; total: number };
  /** Mana Benefactor: `total` bonus crystals promised for next turn. */
  'mana.bonus': { side: Side; amount: number; total: number };

  // ── targeting display ──────────────────────────────────────────────────────────────────────
  /**
   * Show where an effect goes BEFORE it lands (TARGETING-PROPOSAL §6.3): an arrow from `from`
   * to `to` for `duration`, ring on the target. `style: 'chosen'` = player-picked (curved arrow
   * in the element colour); `'random'` = picked by chance (sparkling "dice" start).
   */
  'aim.show': { from: EntityRef; to: TargetRef; duration: number; style: 'chosen' | 'random'; element: Element | null };

  // ── VFX ────────────────────────────────────────────────────────────────────────────────────
  /**
   * Play a VFX effect (registry id, `src/vfx`). Layers anchored at `target` are instanced per
   * target at the same times; `allTargets` covers all once. `outcomes[i]` is what happens to
   * `targets[i]` (always the same length; e.g. Holy Nova: damage on enemies, heal on friends).
   * `targetMode`: how the target was picked — chosen casts read as deliberate, random ones as a
   * roll (TARGETING-PROPOSAL §6.3); absent for untargeted effects. The director aligns the
   * effect's `impactAt` with the state commit.
   */
  'fx.effect': { effectId: EffectId; source: EntityRef | null; targets: EntityRef[]; element?: Element; outcomes?: FxOutcome[]; targetMode?: TargetMode };

  // ── camera, time, audio ────────────────────────────────────────────────────────────────────
  'camera.shake': { level: 'light' | 'medium' | 'heavy' };
  /** Push the camera toward `on` (`strength` subtle ≈ 4 %, strong ≈ 10 % closer) for `duration`, then ease back. */
  'camera.focus': { on: EntityRef | 'board'; strength: 'subtle' | 'strong'; duration: number };
  /** Freeze-frame (game clock ~0) for `ms` real milliseconds. Applied by MatchController to the clock. */
  'time.hitStop': { ms: number };
  /** Slow motion (`scale`, default 0.35) for `ms` real milliseconds. Applied by MatchController. */
  'time.slowMotion': { ms: number; scale?: number };
  /** One-shot sound by id (catalogue: `SOUNDS` below). `at` lets the audio pan/position it. */
  'sfx.play': { id: SoundId; at?: EntityRef | null };
  /** A looping effect sound (VFX runtime only): pan glides from → to over `travel` game seconds. `key` is unique per running loop. */
  'sfx.loopStart': { key: string; id: SoundId; from?: EntityRef | null; to?: EntityRef | null; travel?: number };
  /** Ends the loop started with the same key. */
  'sfx.loopStop': { key: string; fadeMs?: number };

  // ── social ─────────────────────────────────────────────────────────────────────────────────
  /**
   * A player sent an emote (relayed by the server, outside the event stream; arrives at once,
   * not paced by beats): speech bubble at the hero + voice line. While the opponent is muted
   * (`controller.setOpponentMuted`), their emotes and chat produce no cue and no store update.
   */
  'emote.show': { side: Side; emote: EmoteId; heroImage: string };

  // ── system ─────────────────────────────────────────────────────────────────────────────────
  /** The presented board jumped (skip, reconnect, desync): drop transient animations, snap to layout. */
  'board.resync': { reason: string };
}

export type SummonTier = 'token' | 'common' | 'rare' | 'epic' | 'legendary';

/** What happened to one target of an effect (VFX may pick a sub-effect per outcome). */
export type FxOutcome = 'damage' | 'lethal' | 'shieldPop' | 'heal' | 'buff' | 'debuff' | 'freeze' | 'keyword' | 'summon' | 'transform' | 'control' | 'bounce' | 'draw' | 'mana' | 'swap' | 'counter' | 'none';

/** What dealt the lethal blow (game-over screen, B15). */
export interface FinalBlow {
  /** The hero that fell. */
  target: Side;
  source: EntityRef | null;
  /** Face of the source when it is a card or unit (name, art), or null (hero power, fatigue…). */
  card: CardFace | null;
  /** Hero power name when the source is a hero. */
  abilityName: string | null;
  amount: number;
  cause: string | null;
}

/**
 * One-off sounds the director asks for with `sfx.play` — only for moments that no semantic cue
 * names. Everything else (draws, plays, summons, hits, deaths, keywords, secrets, turn changes,
 * game over…) WP-AUDIO maps from the semantic cues itself (`audio/` cue → sound table).
 */
export const SOUNDS = {
  'stinger.lethal': 'The lethal blow lands (under the slow motion).',
} as const satisfies Record<string, string>;

/** A director one-off (`SOUNDS`) or a sound an effect descriptor names (`EffectDescriptor.sound`). */
export type SoundId = keyof typeof SOUNDS | (string & {});

/**
 * Effect ids the director itself asks for (besides the per-card ids from
 * `vfx/catalog/cardEffects`). WP-VFX-CONTENT provides one descriptor per id; until it exists the
 * registry falls back to a default timing and the runtime skips it.
 */
export const DIRECTOR_EFFECTS = {
  'impact.melee': 'Unit attack contact.',
  'impact.heavy': 'Unit attack contact, ≥ 5 damage.',
  'impact.<element>': 'Small per-target impact of an element (continuation hits after an interruption).',
  'projectile.<element>': 'Generic projectile of an element (fallback cast for any card / ability).',
  'cast.<element>': 'Cast flourish at the caster for an effect without a board target (draw, summon, mana).',
  'unit.summon': 'Common landing: rune circle + column + dust ring.',
  'unit.summon.rare': 'Rare landing layers.',
  'unit.summon.epic': 'Epic landing layers.',
  'unit.summon.legendary': 'Legendary landing: god-rays, shock ring.',
  'unit.summon.token': 'Conjured unit (effect summon).',
  'unit.death': 'Crack + shatter into star motes.',
  'unit.transform': 'Polymorph poof.',
  'unit.control': 'Mind-control tether.',
  'unit.bounce': 'Lift and fly to hand.',
  'unit.banish': 'Fade-out of a removed unit.',
  'trigger.pulse': 'Rune pulse on a unit whose ability fires.',
  'keyword.freeze': 'Ice shell grows.',
  'keyword.thaw': 'Ice shell melts.',
  'keyword.divineShield.pop': 'Shield bubble shatters.',
  'keyword.divineShield.gain': 'Shield bubble forms.',
  'keyword.taunt.gain': 'Shield-wall ring rises.',
  'keyword.taunt.lose': 'Shield-wall crumbles.',
  'stat.buff': 'Upward ribbon.',
  'stat.debuff': 'Downward drip.',
  'heal.generic': 'Healing motes.',
  'mana.gain': 'Crystal sparkle at the mana bar.',
  'mana.overload': 'Lock runes on crystals.',
  'secret.reveal': 'Secret prop bursts open.',
  'hero.swap': 'Soul Exchange beam.',
  'hero.defeat': 'Hero medallion shatter.',
  'deck.fatigue': 'Dust puff + skull from the empty deck.',
  'card.burn': 'Card burns to ash.',
} as const;

export type CueName = keyof CueMap;

export type Cue = { [K in CueName]: { name: K; params: CueMap[K] } }[CueName];

export function cue<K extends CueName>(name: K, params: CueMap[K]): { name: K; params: CueMap[K] } {
  return { name, params };
}

/** Delivery context of a cue. */
export interface CueMeta {
  /** Beat that emitted the cue (0 = outside a beat: resync, intro). */
  beatId: number;
  /** Playback rate at emission (1 = normal; 2.5 = hurry). Divide cue durations by it. */
  rate: number;
  /** Reduced motion is on: fewer particles, fades instead of flashes (ARCHITECTURE §6.12). Absent = false. */
  reducedMotion?: boolean;
  /** The director is racing through a backlog (rate ≥ 2): keep tails short. Absent = false. */
  catchUp?: boolean;
  /**
   * Units named by the cue that are no longer on the presented board, with their last slot
   * (rule 3). Absent when every unit the cue names is on the board.
   */
  ghosts?: Readonly<Record<InstanceId, GhostSlot>>;
}

/** Where a unit stood when it left the board: slot `index` in a row of `count` units on `side`. */
export interface GhostSlot {
  side: Side;
  index: number;
  count: number;
}

type CuePayloads = { [K in CueName]: { params: CueMap[K]; meta: CueMeta } };

/** Typed pub/sub for cues. One bus per match (the dev playground creates its own). */
export class CueBus {
  private emitter = new Emitter<CuePayloads>();

  emit(cue: Cue, meta: CueMeta): void {
    this.emitter.emit(cue.name, { params: cue.params, meta } as CuePayloads[typeof cue.name]);
  }

  on<K extends CueName>(name: K, handler: (params: CueMap[K], meta: CueMeta) => void): Unsubscribe {
    return this.emitter.on(name, (payload) => handler(payload.params, payload.meta));
  }

  onAny(handler: (name: CueName, params: unknown, meta: CueMeta) => void): Unsubscribe {
    return this.emitter.onAny((name, payload) => handler(name, payload.params, payload.meta));
  }
}

/** Default meta for cues emitted outside the director (tests, dev tools). */
export const NEUTRAL_META: CueMeta = { beatId: 0, rate: 1, reducedMotion: false, catchUp: false };
