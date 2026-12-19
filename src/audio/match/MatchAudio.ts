import { log } from '../../core/log';
import type { EntityRef } from '../../domain/entities';
import type { GameSnapshot } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import type { CueBus } from '../../match/cues';
import type { MatchState, MatchStore } from '../../match/store/matchStore';
import { effectTiming, getEffect } from '../../vfx/registry';
import { audio } from '../index';
import { getSound, isSoundId } from '../registry';
import type { SoundId } from '../soundIds';
import type { PlayOptions } from '../types';
import { DECK_PAN, MANA_PAN, PanTracker } from './pan';
import {
  BURST_DECAY,
  BURST_GAP,
  DEATH_STAGGER,
  HEAVY_DAMAGE,
  HERO_POWER_SOUND,
  HERO_VOICE,
  LOW_HEALTH,
  MAX_DEATHS_PER_BURST,
  SFX_COVERED,
  isDirectorEffect,
  spellElement,
  spellImpact,
} from './sounds';
import { AudioTimeline, type Align, type TimelineClock, type TimelineSink } from './timeline';

/** What MatchAudio plays through (`AudioManager` satisfies it). */
export interface MatchAudioSink extends TimelineSink {
  stop(handle: number, fadeMs?: number): void;
  setPan(handle: number, pan: number): void;
  durationOf(id: string, variant: number | null): number;
}

/** The parts of a match MatchAudio listens to (a `MatchController` satisfies it). */
export interface MatchAudioSource {
  readonly cues: Pick<CueBus, 'onAny'>;
  readonly clock: TimelineClock;
  readonly store: MatchStore;
  /** Its `presented` snapshot is current when a cue fires (the store's lags one tick). */
  readonly director?: { readonly presented: GameSnapshot } | null;
}

export interface MatchAudioOptions {
  /** Where sounds go. Default: the app mixer (`audio().manager`), resolved on each play. */
  sink?: MatchAudioSink;
  /** Real-time clock (ms) for de-duplicating store-driven sounds. */
  now?: () => number;
}

interface Meta {
  beatId: number;
  rate: number;
  catchUp: boolean;
}

type Params = Record<string, unknown>;

type Fact =
  | { kind: 'hit'; target: EntityRef; amount: number; heavy: boolean; lethal: boolean; element: unknown; rich: boolean; at: number; beat: number }
  | { kind: 'heal'; target: EntityRef; at: number; beat: number }
  | { kind: 'shieldPop'; target: EntityRef; at: number; beat: number }
  | { kind: 'stats'; target: EntityRef; up: boolean; at: number; beat: number };

/** A fact whose target may be missing (malformed cue): dropped. */
type LooseFact = Fact extends infer F ? (F extends Fact ? Omit<F, 'target'> & { target: EntityRef | null } : never) : never;

/** A looping effect sound started by the VFX runtime (`sfx.loopStart` … `sfx.loopStop`). */
interface EffectLoop {
  key: string;
  handle: number | null;
  /** Clock time the pan glide starts / ends (`from` → `to` over `travel`). */
  start: number;
  end: number;
  from: number;
  to: number;
  /** Real ms after which a loop whose stop never came is faded out. */
  expires: number;
}

/**
 * The impact moment of an effect on its targets. If the effect sounds there (a `sfx.play` from
 * the VFX runtime at one of its targets, or without a position), that sound carries the hit and
 * the targets' damage / heal / stat ticks stay quiet; otherwise the ticks play.
 */
interface EffectWindow {
  targets: ReadonlySet<string>;
  from: number;
  until: number;
  sounded: boolean;
}

/** A tick inside an effect window, waiting to learn whether the effect sounded. */
interface HeldTick {
  key: string;
  list: Fact[];
  window: EffectWindow;
  decideAt: number;
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const sideOf = (v: unknown): Side | null => (v === 'self' || v === 'opponent' ? v : null);
const refOf = (v: unknown): EntityRef | null => {
  if (!v || typeof v !== 'object') return null;
  const kind = (v as { kind?: unknown }).kind;
  return kind === 'unit' || kind === 'hero' || kind === 'card' ? (v as EntityRef) : null;
};
const refsOf = (v: unknown): EntityRef[] => (Array.isArray(v) ? v.map(refOf).filter((r): r is EntityRef => r !== null) : []);
const keyOf = (ref: EntityRef): string => (ref.kind === 'hero' ? `hero:${ref.side}` : `${ref.kind}:${ref.id}`);

/** Real seconds the intro voices wait for a line still speaking before giving up. */
const VOICE_MAX_WAIT = 2.5;
const VOICE_GAP = 0.15;

/**
 * Turns the match into sound: subscribes to the director's cues (and the match store for the
 * player's own input, chat and the heartbeat) and schedules every sound on the game clock so
 * impacts, slams and shatters land on their visual frame — pre-rolled by each file's sync point,
 * stretched by hit-stop and slow motion like the animation. Bursts (area spells resolving target
 * by target, mass deaths, cascades) are thinned to a clear first hit and a decaying ripple.
 *
 * `update()` must run every frame (`bindMatchAudio` does it); cues arriving in a tick are
 * resolved together, so one hit reported by several cues sounds once.
 */
export class MatchAudio {
  readonly timeline: AudioTimeline;
  private readonly pan: PanTracker;
  private readonly sink: MatchAudioSink;
  private readonly now: () => number;
  private readonly unsubscribe: Array<() => void> = [];
  private facts: Fact[] = [];
  /** Targets about to take a heavy hit (attack ≥ 5, `impact.heavy`): clock time the hint expires. */
  private readonly heavyHint = new Map<string, number>();
  private windows: EffectWindow[] = [];
  private held: HeldTick[] = [];
  private readonly bursts = new Map<string, { count: number; last: number }>();
  private readonly once = new Map<string, number>();
  private loops = new Map<string, EffectLoop>();
  private readonly windups = new Map<string, number>();
  private heartbeat: number | null = null;
  private lowHealth = false;
  private sawDefeatCue = false;
  private over = false;
  private directorVoices = false;
  private voiceFreeAt = -Infinity;
  private lastDeathAt = -Infinity;
  private lastEmote = { at: -Infinity, side: '' };
  /** Last start (real ms) per sound id and target tag: the double-start guard. */
  private readonly recent = new Map<string, Array<{ tag: string | undefined; at: number }>>();
  /** Earliest clock time the post-game reward sounds may play (after the result sting). */
  private rewardsFrom = 0;
  private disposed = false;

  constructor(
    private readonly source: MatchAudioSource,
    opts: MatchAudioOptions = {},
  ) {
    this.sink = opts.sink ?? defaultSink();
    this.now = opts.now ?? (() => performance.now());
    const sink = this.sink;
    this.timeline = new AudioTimeline(source.clock, {
      play: (id, o) => this.guardedPlay(id, o),
      pickVariant: (id) => sink.pickVariant(id),
      syncOf: (id, variant) => sink.syncOf(id, variant),
    });
    this.pan = new PanTracker(() => this.presented());
    this.pan.remember(this.presented());
    this.unsubscribe.push(source.cues.onAny((name, params, meta) => this.onCue(name, (params ?? {}) as Params, meta)));
    this.unsubscribe.push(source.store.subscribe((state, prev) => this.onStore(state, prev)));
    this.checkHeartbeat(source.store.getState(), false);
  }

  /** Runs the scheduler: resolves this tick's hits, starts due sounds, moves travel loops. */
  update(): void {
    if (this.disposed) return;
    this.flushFacts();
    this.releaseHeld();
    this.timeline.update();
    this.updateLoops();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const fn of this.unsubscribe) fn();
    this.unsubscribe.length = 0;
    this.timeline.cancel();
    this.stopLoops(60);
    if (this.heartbeat !== null) this.sink.stop(this.heartbeat, 300);
    this.heartbeat = null;
    for (const handle of this.windups.values()) this.sink.stop(handle, 60);
    this.windups.clear();
  }

  // --- cues ---------------------------------------------------------------------------------------

  private onCue(name: string, p: Params, rawMeta: unknown): void {
    if (this.disposed) return;
    const m = (rawMeta ?? {}) as Partial<Meta>;
    const meta: Meta = { beatId: num(m.beatId, 0), rate: Math.max(0.1, num(m.rate, 1)), catchUp: m.catchUp === true };
    if (meta.catchUp && name !== 'board.resync' && name !== 'game.over') return;
    const handler = this.handlers[name];
    if (handler) handler(p, meta);
  }

  /** Clock time `seconds` (at 1×) after now, at the beat's playback rate. */
  private at(meta: Meta, seconds = 0): number {
    return this.source.clock.time + seconds / meta.rate;
  }

  private readonly handlers: Record<string, (p: Params, meta: Meta) => void> = {
    'game.start': (p, meta) => {
      this.over = false;
      this.schedule('match.start', this.at(meta), 'start', { pan: 0 });
      // The current director announces the intro lines with `voice.line`; the first-generation
      // one (no `duration` on game.start) did not, so speak them here at the same times.
      this.directorVoices = typeof p.duration === 'number';
      if (this.directorVoices) return;
      const first = sideOf(p.firstSide) ?? 'self';
      const second: Side = first === 'self' ? 'opponent' : 'self';
      this.voice(this.heroImage(first), this.at(meta, 0.8));
      this.voice(this.heroImage(second), this.at(meta, 2.4));
    },
    'voice.line': (p, meta) => {
      this.directorVoices = true;
      this.voice(str(p.heroImage) ?? this.heroImage(sideOf(p.side) ?? 'self'), this.at(meta));
    },
    'turn.start': (p, meta) => {
      this.schedule(sideOf(p.side) === 'self' ? 'turn.start.self' : 'turn.start.opponent', this.at(meta));
    },
    'turn.end': (p, meta) => {
      if (sideOf(p.side) === 'self') this.schedule('turn.end', this.at(meta), 'start', { volume: 0.8 });
    },

    // cards
    'card.draw': (p, meta) => {
      const own = sideOf(p.side) === 'self';
      this.schedule('card.draw', this.at(meta), 'start', { pan: DECK_PAN[own ? 'self' : 'opponent'], volume: own ? 1 : 0.6 });
    },
    'card.burn': (p, meta) => this.schedule('card.burn', this.at(meta, Math.min(num(p.duration, 1.25) * 0.4, 0.5)), 'start', { pan: this.deckPan(p) }),
    'hero.fatigue': (p, meta) => this.schedule('hero.fatigue', this.at(meta, num(p.impactAt, 0.6)), 'sync', { pan: this.deckPan(p) }),
    'card.fatigue': (p, meta) => this.schedule('hero.fatigue', this.at(meta, num(p.impactAt, 0.6)), 'sync', { pan: this.deckPan(p) }),
    'card.play': (p, meta) => {
      const own = sideOf(p.side) === 'self';
      this.schedule('card.play.whoosh', this.at(meta), 'start', { volume: own ? (p.fromPending === true ? 0.75 : 1) : 0.85 });
    },
    'card.toHand': (p, meta) => this.schedule('card.draw', this.at(meta), 'start', { volume: sideOf(p.side) === 'self' ? 0.8 : 0.5 }),
    'card.discard': (_p, meta) => this.schedule('card.discard', this.at(meta)),
    'card.expire': (_p, meta) => this.schedule('card.discard', this.at(meta), 'start', { volume: 0.5 }),
    'card.transform': (_p, meta) => this.schedule('unit.transform', this.at(meta), 'start', { volume: 0.6 }),
    'card.steal': (p, meta) => this.schedule(p.burned === true ? 'card.burn' : 'unit.steal', this.at(meta), 'start', { volume: 0.8 }),
    'card.shuffleIntoDeck': (p, meta) => this.schedule('card.shuffle', this.at(meta), 'start', { pan: this.deckPan(p) }),
    'hand.redraw': (p, meta) => this.schedule('card.shuffle', this.at(meta), 'start', { pan: this.deckPan(p) }),
    'spell.countered': (_p, meta) => this.schedule('spell.fizzle', this.at(meta)),
    'card.countered': (_p, meta) => this.schedule('spell.fizzle', this.at(meta)),

    // units
    'unit.summon': (p, meta) => this.onSummon(p, meta),
    'unit.attackWindup': (p, meta) => {
      const attacker = refOf(p.attacker);
      if (!attacker) return;
      this.schedule('unit.attack.windup', this.at(meta, num(p.windup, 0.24)), 'sync', { ...this.on(attacker) }, (handle) => {
        if (handle !== null) this.windups.set(keyOf(attacker), handle);
      });
    },
    'unit.attackCancel': (p) => {
      const attacker = refOf(p.attacker);
      const handle = attacker ? this.windups.get(keyOf(attacker)) : undefined;
      if (attacker && handle !== undefined) {
        this.sink.stop(handle, 80);
        this.windups.delete(keyOf(attacker));
      }
    },
    'unit.attack': (p, meta) => this.onAttack(p, meta),
    'unit.miss': (p, meta) => this.schedule('unit.miss', this.at(meta), 'start', { ...this.on(refOf(p.target)) }),
    'unit.die': (p, meta) => this.onDeath(p, meta),
    'unit.remove': (p, meta) => this.schedule('unit.stealth', this.at(meta), 'start', { ...this.on(refOf(p.unit)), volume: 0.8 }),
    'unit.transform': (p, meta) => this.schedule('unit.transform', this.at(meta), 'start', { ...this.on(refOf(p.unit)) }),
    'unit.toHand': (p, meta) => this.schedule('unit.bounce', this.at(meta), 'start', { ...this.on(refOf(p.unit)) }),
    'unit.controlChange': (p, meta) => this.schedule('unit.steal', this.at(meta), 'start', { ...this.on(refOf(p.unit)) }),
    'unit.keyword': (p, meta) => this.onKeyword(p, meta),
    'unit.shieldPop': (p, meta) => this.fact({ kind: 'shieldPop', target: refOf(p.unit), at: this.at(meta), beat: meta.beatId }),
    'unit.stats': (p, meta) => {
      const delta = num(p.attackDelta, 0) + num(p.healthDelta, 0);
      if (delta !== 0) this.fact({ kind: 'stats', target: refOf(p.unit), up: delta > 0, at: this.at(meta), beat: meta.beatId });
    },
    'unit.trigger': (p, meta) => {
      const deathrattle = /death/i.test(str(p.trigger) ?? '');
      this.schedule(deathrattle ? 'unit.deathrattle' : 'unit.trigger', this.at(meta), 'start', { ...this.on(refOf(p.unit)), volume: deathrattle ? 1 : 0.85 });
    },

    // any character
    'entity.hit': (p, meta) => {
      const amount = num(p.amount, 0);
      this.fact({
        kind: 'hit',
        target: refOf(p.target),
        amount,
        heavy: p.heavy === true || amount >= HEAVY_DAMAGE,
        lethal: p.lethal === true,
        element: p.element,
        rich: true,
        at: this.at(meta),
        beat: meta.beatId,
      });
    },
    'entity.heal': (p, meta) => this.fact({ kind: 'heal', target: refOf(p.target), at: this.at(meta), beat: meta.beatId }),
    'number.float': (p, meta) => {
      const target = refOf(p.target);
      if (p.variant === 'miss' || p.variant === 'fatigue' || p.kind === 'miss' || p.kind === 'fatigue') return;
      const value = Math.abs(num(p.value, 0));
      if (p.kind === 'damage' && value > 0) {
        this.fact({ kind: 'hit', target, amount: value, heavy: value >= HEAVY_DAMAGE, lethal: false, element: p.element, rich: false, at: this.at(meta), beat: meta.beatId });
      } else if (p.kind === 'heal' && value > 0) this.fact({ kind: 'heal', target, at: this.at(meta), beat: meta.beatId });
    },

    // heroes
    // The activation (button press); the power's effect sounds through its descriptor (`sfx.play`).
    'hero.ability': (p, meta) => {
      const sound = HERO_POWER_SOUND[num(p.heroId, 0)] ?? 'hero.power.generic';
      this.schedule(sound, this.at(meta), 'start', { pan: 0, tag: `hero:${sideOf(p.side) ?? 'self'}` });
    },
    'hero.healthSwap': (p, meta) => this.schedule('spell.shadow.impact', this.at(meta, num(p.swapAt, 0.5)), 'sync', { pan: 0 }),
    'hero.defeat': (p, meta) => {
      this.sawDefeatCue = true;
      this.over = true;
      if (p.reason === undefined || p.reason === 'heroDefeated') this.schedule('hero.death', this.at(meta), 'start', { pan: 0 });
      this.stopHeartbeat(500);
    },

    // secrets
    'secret.set': (p, meta) => this.schedule('secret.set', this.at(meta), 'start', { volume: sideOf(p.side) === 'self' ? 1 : 0.8 }),
    'secret.reveal': (_p, meta) => this.schedule('secret.trigger', this.at(meta), 'start'),

    // mana
    'mana.change': (p, meta) => this.onMana(p, meta),
    'mana.overload': (p, meta) => {
      if (this.onceIn(`overload:${meta.beatId}`, 0.5)) this.schedule('mana.overload', this.at(meta), 'start', { pan: MANA_PAN, volume: sideOf(p.side) === 'self' ? 1 : 0.7 });
    },
    'mana.bonus': (p, meta) => {
      if (this.onceIn(`bonus:${meta.beatId}`, 0.5)) this.schedule('mana.bonus', this.at(meta), 'start', { pan: MANA_PAN, volume: sideOf(p.side) === 'self' ? 1 : 0.7 });
    },

    // targeting shown by the director (opponent picks, random picks)
    'aim.show': (p, meta) => {
      const target = refOf(p.to);
      // The player's own pick already locked with a sound while aiming.
      if (p.style !== 'random' && refOf(p.from)?.side === 'self') return;
      if (p.style === 'random') this.schedule('ui.target.start', this.at(meta), 'start', { volume: 0.7 });
      this.schedule('ui.target.lock', this.at(meta, Math.min(num(p.duration, 0.6) * 0.5, 0.3)), 'start', { ...this.on(target), volume: 0.7 });
    },

    // Rune circles and ley lines ride on the summon slam / hero power / steal sounds; only the
    // turn-start "board wakes up" pulse (one cue per unit) gets a sound, once per beat.
    'ley.pulse': (p, meta) => {
      if (p.reason !== 'ready' || !this.onceIn('ley:ready', 1)) return;
      this.schedule('unit.trigger', this.at(meta), 'start', { volume: 0.3, rate: 1.25, tag: 'ley' });
    },

    'fx.effect': (p, meta) => this.onEffect(p, meta),
    'sfx.play': (p) => this.onSfx(p),
    'sfx.loopStart': (p) => this.onLoopStart(p),
    'sfx.loopStop': (p) => this.onLoopStop(p),
    'game.rewards': (p, meta) => this.onRewards(p, meta),
    'emote.show': (p) => this.emote(sideOf(p.side) ?? 'opponent'),
    'board.resync': () => this.resync(),
    'game.over': (p, meta) => this.onGameOver(p, meta),
  };

  private onSummon(p: Params, meta: Meta): void {
    const unit = refOf(p.unit);
    const at = this.on(unit);
    const card = this.unitCard(p, unit);
    const tier = str(p.tier);
    const legendary = p.legendary === true || tier === 'legendary' || card.rarity === 'legendary';
    const played = p.reason === undefined || p.reason === 'played';
    const slamAt = num(p.slamAt, legendary ? effectImpact('unit.summon.legendary', 0.9) : effectImpact('unit.summon', 0.35));
    const slam = this.at(meta, slamAt);
    if (legendary) {
      this.schedule('unit.summon.legendary', slam, 'sync', { ...at });
      return;
    }
    if (!played || tier === 'token') {
      const volume = this.burst(`summon:${meta.beatId}`, slam);
      if (volume > 0) this.schedule('unit.summon.light', slam, 'sync', { ...at, volume: 0.75 * volume });
      return;
    }
    const heavy = card.cost >= 5 || card.rarity === 'epic';
    this.schedule('unit.summon.charge', slam, 'sync', { ...at });
    this.schedule(heavy ? 'unit.summon.heavy' : 'unit.summon.light', slam, 'sync', { ...at });
    if (card.rarity === 'rare' || card.rarity === 'epic') this.schedule(card.rarity === 'rare' ? 'unit.summon.rare' : 'unit.summon.epic', slam, 'sync', { ...at, volume: 0.85 });
  }

  private onAttack(p: Params, meta: Meta): void {
    const attacker = refOf(p.attacker);
    const target = refOf(p.target);
    if (!attacker) return;
    const impactAt = num(p.impactAt, 0.45);
    const impact = this.at(meta, impactAt);
    const pan = this.pan.of(attacker);
    const tag = keyOf(attacker);
    const held = this.windups.get(keyOf(attacker));
    if (held !== undefined) this.windups.delete(keyOf(attacker));
    else if (p.resume !== true) {
      // Current director: the tilt-back peaks at `windup`. First generation: no wind-up time,
      // the file starts with the attack and peaks ~0.33 s in, before the dash.
      if (typeof p.windup === 'number') this.schedule('unit.attack.windup', this.at(meta, p.windup), 'sync', { pan, tag, volume: 0.85 });
      else if (this.timeline.realUntil(impact) >= 0.3) this.schedule('unit.attack.windup', this.at(meta), 'start', { pan, tag, volume: 0.85 });
    }
    this.schedule('unit.attack.dash', impact, 'sync', { pan: (pan + this.pan.of(target)) / 2, tag });
    if (target && p.heavy === true) this.heavyHint.set(keyOf(target), impact + 0.2);
  }

  private onDeath(p: Params, meta: Meta): void {
    const unit = refOf(p.unit);
    let due = this.at(meta, num(p.crackFor, effectImpact('unit.death', 0.3)));
    const volume = this.burst(`death:${meta.beatId}`, due, MAX_DEATHS_PER_BURST);
    if (volume <= 0) return;
    if (due < this.lastDeathAt + DEATH_STAGGER) due = this.lastDeathAt + DEATH_STAGGER;
    this.lastDeathAt = due;
    this.schedule('unit.death', due, 'sync', { ...this.on(unit), volume });
  }

  private onKeyword(p: Params, meta: Meta): void {
    if (p.refreshed === true) return;
    const unit = refOf(p.unit);
    const gained = p.gained === true;
    const opts: PlayOptions = { ...this.on(unit) };
    switch (p.keyword) {
      case 'taunt':
        this.schedule(gained ? 'unit.taunt.gain' : 'unit.taunt.lose', this.at(meta), 'start', opts);
        break;
      case 'divineShield':
        // Losing it to a hit is the shield pop; losing it otherwise (silence) is a soft break.
        if (gained) this.schedule('unit.shield.gain', this.at(meta), 'start', opts);
        else if (unit) this.fact({ kind: 'shieldPop', target: unit, at: this.at(meta), beat: meta.beatId });
        break;
      case 'frozen':
        this.schedule(gained ? 'unit.freeze' : 'unit.thaw', this.at(meta, gained ? 0.05 : 0), 'start', { ...opts, volume: this.burst(`freeze:${meta.beatId}`, this.at(meta)) });
        break;
      default:
        if (gained) this.schedule('unit.buff', this.at(meta), 'start', { ...opts, volume: 0.6 });
    }
  }

  private onMana(p: Params, meta: Meta): void {
    const own = sideOf(p.side) === 'self';
    const delta = num(p.delta, 0);
    switch (p.reason) {
      case 'turnStart': {
        if (!own) return;
        const count = Math.max(1, Math.min(4, num(p.mana, Math.max(delta, 1))));
        for (let i = 0; i < count; i += 1) this.schedule('mana.fill', this.at(meta, 0.06 * i), 'start', { pan: MANA_PAN, rate: 1 + 0.035 * i, volume: 1 - 0.08 * i, tag: `crystal:${i}` });
        return;
      }
      case 'cardPlayed':
      case 'heroAbility':
        if (own && delta < 0) this.schedule('mana.spend', this.at(meta), 'start', { pan: MANA_PAN, volume: 0.8 });
        return;
      case 'overload':
        if (this.onceIn(`overload:${meta.beatId}`, 0.5)) this.schedule('mana.overload', this.at(meta), 'start', { pan: MANA_PAN, volume: own ? 1 : 0.7 });
        return;
      case 'bonusMana':
        if (this.onceIn(`bonus:${meta.beatId}`, 0.5)) this.schedule('mana.bonus', this.at(meta), 'start', { pan: MANA_PAN, volume: own ? 1 : 0.7 });
        return;
      default:
        if (delta > 0) this.schedule('mana.bonus', this.at(meta), 'start', { pan: MANA_PAN, volume: own ? 0.8 : 0.55 });
        else if (delta < 0 && own) this.schedule('mana.spend', this.at(meta), 'start', { pan: MANA_PAN, volume: 0.8 });
    }
  }

  /**
   * Effects make no sound here: their sounds arrive as `sfx.play` / `sfx.loopStart` from the VFX
   * runtime at the moment each sounding layer fires (README: one path). An effect only opens an
   * impact window on its targets so a sounding effect carries their hits.
   */
  private onEffect(p: Params, meta: Meta): void {
    const effectId = str(p.effectId);
    if (!effectId) return;
    const targets = refsOf(p.targets);
    if (effectId === 'impact.heavy') {
      for (const t of targets) this.heavyHint.set(keyOf(t), this.at(meta, 0.1));
      return;
    }
    if (isDirectorEffect(effectId) || targets.length === 0) return;
    const impact = this.at(meta, effectTiming(effectId).impactAt);
    this.windows.push({
      targets: new Set(targets.map(keyOf)),
      from: impact - WINDOW_BEFORE,
      until: impact + WINDOW_AFTER + WINDOW_PER_TARGET * targets.length,
      sounded: false,
    });
  }

  /**
   * One-shots by id: the lethal stinger from the director (silent here), and effect sounds the
   * VFX runtime sends when a layer fires. They play from the file start, panned to `at`; repeats
   * of one id in a burst (an area effect's per-target instances) thin out like hits.
   */
  private onSfx(p: Params): void {
    const id = str(p.id);
    if (!id || SFX_COVERED.has(id)) return;
    if (!isSoundId(id)) {
      log.warnOnce('audio', `sfx:${id}`, `sfx.play "${id}" is not a sound id (see src/audio/soundIds.ts)`);
      return;
    }
    if (getSound(id)?.loop) {
      log.warnOnce('audio', `sfx-loop:${id}`, `sfx.play "${id}" is a loop; start it with sfx.loopStart`);
      return;
    }
    const at = refOf(p.at);
    const now = this.source.clock.time;
    this.markSounded(at, now);
    const volume = this.burst(`sfx:${id}`, now);
    if (volume > 0) this.schedule(id, now, 'start', { ...this.on(at), volume });
  }

  private markSounded(at: EntityRef | null, now: number): void {
    const key = at ? keyOf(at) : null;
    for (const w of this.windows) if (now >= w.from && now <= w.until && (key === null || w.targets.has(key))) w.sounded = true;
  }

  // --- effect loops ---------------------------------------------------------------------------------

  /** `sfx.loopStart { key, id, from?, to?, travel? }`: a loop that glides its pan from → to. */
  private onLoopStart(p: Params): void {
    const key = str(p.key);
    const id = str(p.id);
    if (!key || !id) return;
    if (!isSoundId(id) || !getSound(id)?.loop) {
      log.warnOnce('audio', `loop:${id}`, `sfx.loopStart "${id}" is not a looping sound id`);
      return;
    }
    this.stopLoop(key, 60);
    const now = this.source.clock.time;
    const from = this.pan.of(refOf(p.from));
    const to = p.to === undefined ? from : this.pan.of(refOf(p.to));
    const loop: EffectLoop = { key, handle: null, start: now, end: now + Math.max(num(p.travel, 0), 0), from, to, expires: this.now() + LOOP_MAX_MS };
    this.loops.set(key, loop);
    this.timeline.schedule({
      id,
      at: now,
      tag: `loop:${key}`,
      opts: { pan: from, fadeInMs: 60 },
      onStart: (handle) => {
        if (this.loops.get(key) === loop) loop.handle = handle;
        else if (handle !== null) this.sink.stop(handle, 0);
      },
    });
  }

  /** `sfx.loopStop { key, fadeMs? }`. */
  private onLoopStop(p: Params): void {
    const key = str(p.key);
    if (key) this.stopLoop(key, num(p.fadeMs, 90));
  }

  private stopLoop(key: string, fadeMs: number): void {
    const loop = this.loops.get(key);
    if (!loop) return;
    this.loops.delete(key);
    this.timeline.cancel(`loop:${key}`);
    if (loop.handle !== null) this.sink.stop(loop.handle, fadeMs);
  }

  private updateLoops(): void {
    if (this.loops.size === 0) return;
    const now = this.source.clock.time;
    const real = this.now();
    for (const loop of [...this.loops.values()]) {
      if (real >= loop.expires) {
        log.warnOnce('audio', `loop-expired:${loop.key}`, `effect loop "${loop.key}" got no sfx.loopStop; faded out`);
        this.stopLoop(loop.key, 300);
        continue;
      }
      if (loop.handle === null || loop.end <= loop.start) continue;
      const k = Math.min(1, Math.max(0, (now - loop.start) / (loop.end - loop.start)));
      this.sink.setPan(loop.handle, loop.from + (loop.to - loop.from) * k);
    }
  }

  private stopLoops(fadeMs: number): void {
    for (const key of [...this.loops.keys()]) this.stopLoop(key, fadeMs);
  }

  /** Gold and completed challenges, after the result sting. */
  private onRewards(p: Params, meta: Meta): void {
    const rewards = (p.rewards ?? {}) as { gold?: unknown; completedChallenges?: unknown };
    const start = Math.max(this.at(meta, 0.2), this.rewardsFrom);
    let t = start;
    if (num(rewards.gold, 0) > 0) {
      this.schedule('meta.gold', t, 'start', { tag: 'reward:gold' });
      t += 0.6;
    }
    const completed = Array.isArray(rewards.completedChallenges) ? rewards.completedChallenges.length : 0;
    for (let i = 0; i < Math.min(completed, 3); i += 1) {
      this.schedule('meta.challenge', t, 'start', { tag: `reward:challenge:${i}` });
      t += 0.7;
    }
  }

  private onGameOver(p: Params, meta: Meta): void {
    const result = (p.result ?? {}) as { winner?: unknown; reason?: unknown; surrenderedBy?: unknown };
    this.over = true;
    this.stopHeartbeat(600);
    if (!this.sawDefeatCue && result.reason === 'heroDefeated') this.schedule('hero.death', this.at(meta), 'start', { pan: 0 });
    let sting = num(p.revealAt, 1.6);
    if (result.reason === 'surrender' && sideOf(result.surrenderedBy) === 'self') {
      this.schedule('match.surrender', this.at(meta), 'start');
      sting = Math.max(sting, 1.2);
    }
    const id: SoundId = result.winner === 'draw' ? 'match.draw' : result.winner === 'self' ? 'match.victory' : 'match.defeat';
    this.schedule(id, this.at(meta, sting), 'start');
    this.rewardsFrom = this.at(meta, sting + 1.6);
  }

  private resync(): void {
    this.timeline.cancel();
    this.stopLoops(80);
    this.facts = [];
    this.windows = [];
    this.held = [];
    this.bursts.clear();
    this.heavyHint.clear();
    this.pan.remember(this.presented());
    this.checkHeartbeat(this.source.store.getState(), false);
  }

  // --- hits: one sound per target per tick ---------------------------------------------------------

  private fact(f: LooseFact): void {
    if (!f.target) return;
    this.facts.push(f as Fact);
  }

  private flushFacts(): void {
    if (this.facts.length === 0) return;
    const facts = this.facts;
    this.facts = [];
    const byTarget = new Map<string, Fact[]>();
    for (const f of facts) {
      const key = keyOf(f.target);
      const list = byTarget.get(key);
      if (list) list.push(f);
      else byTarget.set(key, [f]);
    }
    for (const [key, list] of byTarget) {
      // A shield pop is its own moment (semantic cue); hits, heals and stat changes inside an
      // effect's impact window wait to learn whether the effect sounded there.
      const window = list.some((f) => f.kind === 'shieldPop') ? undefined : this.windowFor(key, list[0].at);
      if (window?.sounded) continue;
      if (window) this.held.push({ key, list, window, decideAt: this.now() + EFFECT_GRACE_MS });
      else this.tick(key, list, null);
    }
    const now = this.source.clock.time;
    for (const [key, until] of this.heavyHint) if (until < now) this.heavyHint.delete(key);
    if (this.windows.length > 0) this.windows = this.windows.filter((w) => w.until > now - 1);
  }

  /** Held ticks: dropped once their effect sounded, played (now) when it stayed silent. */
  private releaseHeld(): void {
    if (this.held.length === 0) return;
    const real = this.now();
    this.held = this.held.filter((h) => {
      if (h.window.sounded) return false;
      if (real < h.decideAt) return true;
      this.tick(h.key, h.list, this.source.clock.time);
      return false;
    });
  }

  private windowFor(key: string, at: number): EffectWindow | undefined {
    for (let i = this.windows.length - 1; i >= 0; i -= 1) {
      const w = this.windows[i];
      if (w.targets.has(key) && at >= w.from && at <= w.until) return w;
    }
    return undefined;
  }

  /** The one sound of a target this tick: shield pop > hit > heal > stat change. `late` = now. */
  private tick(key: string, list: Fact[], late: number | null): void {
    const pop = list.find((f) => f.kind === 'shieldPop');
    const hits = list.filter((f): f is Extract<Fact, { kind: 'hit' }> => f.kind === 'hit');
    const hit = hits.find((f) => f.rich) ?? hits[0];
    const heal = list.find((f) => f.kind === 'heal');
    const stats = list.find((f): f is Extract<Fact, { kind: 'stats' }> => f.kind === 'stats');
    const pan = this.pan.of(list[0].target);
    const tag = key;
    if (pop) {
      const at = late ?? pop.at;
      const volume = this.burst(`hit:${pop.beat}`, at);
      if (volume > 0) this.schedule('unit.shield.break', at, 'start', { pan, tag, volume });
    } else if (hit) {
      const at = late ?? hit.at;
      this.impact({ ...hit, at }, (this.heavyHint.get(key) ?? -Infinity) >= hit.at, pan, tag);
    } else if (heal) {
      const at = late ?? heal.at;
      const volume = this.burst(`heal:${heal.beat}`, at);
      if (volume > 0) this.schedule(heal.target.kind === 'hero' ? 'hero.heal' : 'unit.heal', at, 'start', { pan, tag, volume });
    } else if (stats) {
      const at = late ?? stats.at;
      const volume = this.burst(`stats:${stats.beat}`, at);
      if (volume > 0) this.schedule(stats.up ? 'unit.buff' : 'unit.debuff', at, 'start', { pan, tag, volume: 0.9 * volume });
    }
  }

  private impact(hit: Extract<Fact, { kind: 'hit' }>, heavyHint: boolean, pan: number, tag: string): void {
    const volume = this.burst(`hit:${hit.beat}`, hit.at);
    if (volume <= 0) return;
    const element = spellElement(hit.element);
    const heavy = hit.heavy || heavyHint;
    if (element) {
      // An elemental hit whose effect made no sound (reaction, effect without sounds).
      this.schedule(spellImpact(element), hit.at, 'sync', { pan, tag, volume: 0.9 * volume });
      return;
    }
    const hero = hit.target.kind === 'hero';
    const id: SoundId = hero ? (heavy || hit.lethal ? 'hero.damage.heavy' : 'hero.damage.light') : heavy ? 'unit.impact.heavy' : 'unit.impact.light';
    this.schedule(id, hit.at, 'start', { pan, tag, volume });
  }

  /**
   * Volume factor of the next member of a burst (`BURST_DECAY`), 0 once the burst is full. A
   * burst ends when nothing joined it for `BURST_GAP` game seconds.
   */
  private burst(key: string, at: number, cap = BURST_DECAY.length): number {
    const b = this.bursts.get(key);
    if (!b || at - b.last > BURST_GAP) {
      this.bursts.set(key, { count: 1, last: at });
      if (this.bursts.size > 64) this.pruneBursts(at);
      return BURST_DECAY[0];
    }
    b.count += 1;
    b.last = Math.max(b.last, at);
    return b.count <= cap ? (BURST_DECAY[b.count - 1] ?? 0) : 0;
  }

  private pruneBursts(at: number): void {
    for (const [key, b] of this.bursts) if (at - b.last > 2) this.bursts.delete(key);
  }

  /** True the first time `key` is seen within `window` game seconds. */
  private onceIn(key: string, window: number): boolean {
    const now = this.source.clock.time;
    const last = this.once.get(key);
    if (last !== undefined && now - last < window) return false;
    this.once.set(key, now);
    if (this.once.size > 128) for (const [k, t] of this.once) if (now - t > 5) this.once.delete(k);
    return true;
  }

  // --- voices ---------------------------------------------------------------------------------------

  /** Hero intro line at clock time `at`; waits for a line still speaking so two never overlap. */
  private voice(image: string | null, at: number): void {
    const id = image ? HERO_VOICE[image] : undefined;
    if (!id) return;
    const start = Math.max(at, this.voiceFreeAt + VOICE_GAP);
    if (start - at > VOICE_MAX_WAIT) return;
    const variant = this.sink.pickVariant(id);
    this.voiceFreeAt = start + (this.sink.durationOf(id, variant) || 2);
    this.timeline.schedule({ id, at: start, tag: 'voice', opts: { pan: 0, variant: variant ?? undefined } });
  }

  private emote(side: Side): void {
    const now = this.now();
    if (side === this.lastEmote.side && now - this.lastEmote.at < 400) return;
    this.lastEmote = { at: now, side };
    this.schedule('ui.notify', this.source.clock.time, 'start', { volume: side === 'self' ? 0.6 : 0.8 });
  }

  // --- store-driven: own input, chat, connection, heartbeat ------------------------------------------

  private onStore(state: MatchState, prev: MatchState): void {
    if (this.disposed) return;
    if (state.presented !== prev.presented) {
      this.pan.remember(state.presented);
      this.checkHeartbeat(state, true);
    }
    if (state.interaction !== prev.interaction) this.onInteraction(state, prev);
    if (state.feedback && state.feedback !== prev.feedback) this.onFeedback(state, prev);
    if (state.chat.length > prev.chat.length) {
      const line = state.chat[state.chat.length - 1];
      if (line && !line.own) this.play('ui.chat', { volume: 0.8 });
    }
    if (state.emote && state.emote !== prev.emote) this.emote(state.emote.side);
    const conn = state.opponentConnection;
    if (conn && conn !== prev.opponentConnection && conn.status !== prev.opponentConnection?.status) {
      if (conn.status === 'disconnected') this.play('match.opponent.disconnected');
      else if (conn.status === 'reconnected') this.play('match.opponent.reconnected');
    }
  }

  private onInteraction(state: MatchState, prev: MatchState): void {
    const next = state.interaction;
    const before = prev.interaction;
    if (next.mode === 'card' && before.mode !== 'card') this.play('card.pickup');
    if ((next.mode === 'attack' || next.mode === 'heroPower') && before.mode !== next.mode) this.play('ui.target.start', { volume: 0.8 });
    if (next.mode === 'card' && before.mode === 'card' && next.requiresTarget && next.overBoard && !before.overBoard) this.play('ui.target.start', { volume: 0.7 });
    const hover = 'hoverTarget' in next ? next.hoverTarget : null;
    const hoverBefore = 'hoverTarget' in before ? before.hoverTarget : null;
    if (hover && (!hoverBefore || keyOf(hover) !== keyOf(hoverBefore))) this.play('ui.target.lock', { volume: 0.6, pan: this.pan.of(hover) });
  }

  private onFeedback(state: MatchState, prev: MatchState): void {
    const feedback = state.feedback;
    if (!feedback) return;
    switch (feedback.kind) {
      case 'cancelled':
        this.play(prev.interaction.mode === 'card' ? 'card.dropCancel' : 'ui.target.cancel');
        break;
      case 'bounce':
        this.play('card.dropCancel');
        break;
      case 'blocked':
      case 'invalidTarget':
        this.play('ui.invalid');
        break;
    }
  }

  private checkHeartbeat(state: MatchState, announce: boolean): void {
    const hero = state.presented.players.self?.hero;
    const over = state.presented.result !== null && state.presented.result !== undefined;
    const low = !over && !this.over && hero !== undefined && hero.health > 0 && hero.health <= LOW_HEALTH;
    if (low === this.lowHealth) return;
    this.lowHealth = low;
    if (low) {
      if (announce) this.play('hero.lowHealth.warning');
      this.heartbeat = this.sink.play('hero.lowHealth.loop', { fadeInMs: 900, pan: 0 });
    } else this.stopHeartbeat(800);
  }

  private stopHeartbeat(fadeMs: number): void {
    if (this.heartbeat !== null) this.sink.stop(this.heartbeat, fadeMs);
    this.heartbeat = null;
    this.lowHealth = false;
  }

  // --- helpers ----------------------------------------------------------------------------------------

  private schedule(id: SoundId, at: number, align: Align = 'start', opts: PlayOptions = {}, onStart?: (handle: number | null) => void): boolean {
    if (opts.volume !== undefined && opts.volume <= 0) return false;
    this.timeline.schedule({ id, at, align, opts, onStart });
    return true;
  }

  /** Immediate sound outside the beat timeline (player input, chat). */
  private play(id: SoundId, opts: PlayOptions = {}): void {
    this.guardedPlay(id, opts);
  }

  /**
   * Never starts one sound id twice within {@link DOUBLE_START_MS} for the same target, whichever
   * path asked (semantic cue, effect descriptor, store): `tag` is the target key; an untagged
   * request matches any target. Intentional repeats carry distinct tags (mana crystals).
   */
  private guardedPlay(id: string, opts: PlayOptions = {}): number | null {
    const now = this.now();
    const list = (this.recent.get(id) ?? []).filter((r) => now - r.at < DOUBLE_START_MS);
    if (list.some((r) => r.tag === undefined || opts.tag === undefined || r.tag === opts.tag)) {
      this.recent.set(id, list);
      return null;
    }
    const handle = this.sink.play(id, opts);
    if (handle !== null) list.push({ tag: opts.tag, at: now });
    this.recent.set(id, list);
    return handle;
  }

  /** Pan and double-start guard tag of a sound that belongs to an entity. */
  private on(ref: EntityRef | null | undefined): { pan: number; tag?: string } {
    return ref ? { pan: this.pan.of(ref), tag: keyOf(ref) } : { pan: this.pan.of(ref) };
  }

  private deckPan(p: Params): number {
    return DECK_PAN[sideOf(p.side) ?? 'self'];
  }

  private presented(): GameSnapshot | null {
    return this.source.director?.presented ?? this.source.store.getState().presented ?? null;
  }

  private heroImage(side: Side): string | null {
    return this.presented()?.players[side]?.hero.image ?? null;
  }

  private unitCard(p: Params, unit: EntityRef | null): { cost: number; rarity: string | null } {
    const card = (p.card ?? null) as { cost?: unknown; rarity?: unknown } | null;
    if (card && typeof card.cost === 'number') return { cost: card.cost, rarity: str(card.rarity) ?? str(p.rarity) };
    if (unit?.kind === 'unit') {
      const state = this.presented()?.players[unit.side]?.board.find((u) => u.instanceId === unit.id);
      const face = state?.card as { cost?: unknown; rarity?: unknown } | undefined;
      if (face) return { cost: num(face.cost, 0), rarity: str(face.rarity) ?? str(p.rarity) };
    }
    return { cost: 0, rarity: str(p.rarity) };
  }
}

/** Same id, same target, within this many real ms = one sound. */
export const DOUBLE_START_MS = 80;

/** An effect's impact window on its targets (clock seconds around `impactAt`, + per target for staggers). */
const WINDOW_BEFORE = 0.15;
const WINDOW_AFTER = 0.3;
const WINDOW_PER_TARGET = 0.06;
/** Real ms a tick inside an effect window waits for the effect's own sound before it plays. */
export const EFFECT_GRACE_MS = 50;
/** An effect loop without its stop cue is faded out after this long (real ms). */
const LOOP_MAX_MS = 8000;

function effectImpact(id: string, fallback: number): number {
  return getEffect(id)?.impactAt ?? fallback;
}

/** The app mixer (`audio()`), looked up on every call: it boots lazily. */
function defaultSink(): MatchAudioSink {
  const manager = () => audio().manager;
  return {
    play: (id, opts) => (isSoundId(id) ? audio().play(id, opts) : null),
    pickVariant: (id) => manager()?.pickVariant(id) ?? null,
    syncOf: (id, variant) => manager()?.syncOf(id, variant) ?? 0,
    durationOf: (id, variant) => manager()?.durationOf(id, variant) ?? 0,
    stop: (handle, fadeMs) => manager()?.stop(handle, fadeMs),
    setPan: (handle, pan) => manager()?.setPan(handle, pan),
  };
}
