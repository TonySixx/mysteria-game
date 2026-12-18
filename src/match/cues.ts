import { Emitter, type Unsubscribe } from '../core/emitter';
import type { CardFace, HandCard } from '../domain/cards';
import type { EntityRef, TargetRef, UnitRef } from '../domain/entities';
import type { GameResult } from '../domain/snapshot';
import type { Element, InstanceId, Keyword, Side } from '../domain/types';
import type { EffectId } from '../vfx/types';

/**
 * Cues are TRANSIENT presentation instructions the director emits while it plays a beat
 * ("lunge this unit at that hero now", "pop a -6 here", "play effect spell.fireball").
 *
 * Rule: persistent state (which units exist, their stats, the hand) is NEVER carried by cues.
 * The scene renders that declaratively from the presented snapshot. Cues only decorate the
 * transition, so a dropped cue (skip, catch-up, tab in background) can never desync the board.
 *
 * Consumers (board objects, VFX runtime, audio, HUD) subscribe by name on the CueBus.
 * Unknown/unhandled cues are harmless. New cue names are added here by WP-MATCH (owner).
 */
export interface CueMap {
  /** Game intro: heroes say their lines, the active player's first. */
  'game.start': { firstSide: Side };
  'turn.start': { side: Side; turn: number };
  'turn.end': { side: Side };

  'card.draw': { side: Side; cardId: InstanceId | null; handIndex: number; fromDeck: boolean };
  'card.burn': { side: Side; card: HandCard };
  'card.play': { side: Side; card: HandCard; handIndex: number };
  'card.toHand': { side: Side; cardId: InstanceId | null; reason: string; source: EntityRef | null };
  'card.discard': { side: Side; card: HandCard };
  'card.shuffleIntoDeck': { side: Side; count: number };

  'unit.summon': { unit: UnitRef; position: number; legendary: boolean; reason: string };
  /** Attack animation: wind up, travel, impact at `impactAt`, back by `duration` (seconds at 1×). */
  'unit.attack': { attacker: UnitRef; target: TargetRef; impactAt: number; duration: number };
  'unit.die': { unit: UnitRef; card: CardFace; cause: string };
  'unit.remove': { unit: UnitRef; card: CardFace; reason: string };
  'unit.transform': { unit: UnitRef; into: InstanceId };
  'unit.toHand': { unit: UnitRef; side: Side };
  'unit.controlChange': { unit: UnitRef; from: Side; to: Side };
  'unit.keyword': { unit: UnitRef; keyword: Keyword; gained: boolean };
  'unit.shieldPop': { unit: UnitRef };
  'unit.stats': { unit: UnitRef; attackDelta: number; healthDelta: number };
  'unit.trigger': { unit: UnitRef; trigger: string };
  'unit.miss': { attacker: UnitRef; target: EntityRef };

  'hero.ability': { side: Side; heroId: number };
  'hero.healthSwap': Record<string, never>;

  /** Floating combat text. `kind` picks colour and motion. */
  'number.float': { target: EntityRef; value: number; kind: 'damage' | 'heal' | 'buff' | 'mana' };
  /** Play a VFX effect. `targets` may be several (AOE); `element` recolours generic effects. */
  'fx.effect': { effectId: EffectId; source: EntityRef | null; targets: EntityRef[]; element?: Element };

  'secret.set': { side: Side };
  'secret.reveal': { side: Side; card: CardFace };
  'mana.change': { side: Side; delta: number; reason: string };

  'camera.shake': { level: 'light' | 'medium' | 'heavy' };
  'time.hitStop': { ms: number };
  'time.slowMotion': { ms: number };
  'sfx.play': { id: string };

  /** The presented board jumped (skip, reconnect, desync): drop transient animations, snap to layout. */
  'board.resync': { reason: string };
  'game.over': { result: GameResult };
}

export type CueName = keyof CueMap;

export type Cue = { [K in CueName]: { name: K; params: CueMap[K] } }[CueName];

export function cue<K extends CueName>(name: K, params: CueMap[K]): { name: K; params: CueMap[K] } {
  return { name, params };
}

/** Delivery context: playback rate at emission (handlers shorten their animations by it). */
export interface CueMeta {
  beatId: number;
  rate: number;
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
