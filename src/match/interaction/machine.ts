/**
 * Board interaction as a pure state machine: pointer/touch/keyboard inputs in, next state + at
 * most one intent out. The board translates raw pointer events into `InteractionInput` (it knows
 * what is under the pointer); this module knows what may happen. Rules come from the
 * AUTHORITATIVE snapshot (the latest server state, ARCHITECTURE §4.3), never the presented one.
 *
 * Gestures (mouse and touch run the same machine, TARGETING-PROPOSAL §6/§7):
 *   - hand card: press → drag. Untargeted card: release over the board plays it (a unit at the
 *     insertion slot). Targeted spell: once it leaves the hand the drag is an aiming arrow;
 *     release on a valid target casts it. Unit with a chosen battlecry: drop it on a slot
 *     (phase `place`), then aim from the placed ghost (phase `aim`, `position` fixed) and pick a
 *     target → ONE `playCard{position, target}`; with no valid target it is played at once.
 *   - tap-tap: press+release without dragging arms the card; taps on the board / a target /
 *     `pressUnit` / `pressHero` complete it; a tap on nothing cancels.
 *   - own unit: press → arrow → release/tap/press on a valid target attacks.
 *   - hero power: press → targeted? aim : use now.
 *   - keyboard: `cycleTarget` (Tab / arrows) moves the hot target, `confirm` (Enter / Space)
 *     completes, `cancel` (Esc / right click / Cancel button) returns everything.
 *   - End Turn works from every mode (it cancels what is held). Surrender always works.
 * While the director plays a blocking beat (`locked`) gestures still work; a completed action is
 * QUEUED (`pending.queued`) and MatchController sends it when the lock lifts, after re-checking it
 * against the authoritative snapshot (or bounces it).
 *
 * FROZEN (2026-12-20): `InteractionState`, `InteractionInput`, `Feedback` — the board and HUD bind
 * to them. Additions only, via the orchestrator.
 */
import { isHiddenCard } from '../../domain/cards';
import type { EntityRef, TargetRef } from '../../domain/entities';
import { sameEntity } from '../../domain/entities';
import { nextIntentId, type Intent, type IntentType, type RejectionCode } from '../../domain/intents';
import {
  attackTargets,
  canUnitAttack,
  cardAim,
  heroPowerAim,
  heroPowerBlockReason,
  isMyTurn,
  playBlockReason,
  validateIntent,
  type HeroPowerBlockReason,
  type PlayBlockReason,
} from '../../domain/rules/targets';
import type { GameSnapshot } from '../../domain/snapshot';
import type { InstanceId, Side } from '../../domain/types';

/** Something the player can point at. `hand` = a card in the own hand. */
export type Pointable = EntityRef | { kind: 'hand'; id: InstanceId };

export type CardKind = 'unit' | 'spell' | 'secret';

/** Card mode as the machine produces it: every field is always set. */
export interface CardInteraction {
  mode: 'card';
  /**
   * `place`: choosing where it goes (units: an insertion slot; untargeted spells/secrets:
   * anywhere on the board). `aim`: choosing a target — from the card (targeted spell) or
   * from the placed ghost at `position` (unit with a chosen battlecry).
   */
  phase: 'place' | 'aim';
  cardId: InstanceId;
  handIndex: number;
  cardType: CardKind;
  /** Tap-armed (no drag): the next tap completes. */
  armed: boolean;
  /** Valid targets when the card aims (server hint), else empty. */
  targets: TargetRef[];
  /** The card needs a target pick (spell with `chosen` targeting, battlecry with valid targets). */
  aims: boolean;
  /** Insertion slot under the pointer (units, phase `place`), else null. */
  slot: number | null;
  /** Slot a unit was dropped on (phase `aim`): keep the gap open, draw the arrow from it. */
  position: number | null;
  overBoard: boolean;
  /** Valid target under the pointer / picked by keyboard. */
  hoverTarget: TargetRef | null;
  /** @deprecated Never set any more; read `cardType`. Kept optional only until WP-BOARD's test fixture drops it. */
  isUnit?: boolean;
  /** @deprecated Never set any more; read `aims` / `phase`. Kept optional only until WP-BOARD's test fixture drops it. */
  requiresTarget?: boolean;
}

export type AttackInteraction = { mode: 'attack'; attackerId: InstanceId; armed: boolean; targets: TargetRef[]; hoverTarget: TargetRef | null };
export type HeroPowerInteraction = { mode: 'heroPower'; targets: TargetRef[]; hoverTarget: TargetRef | null };
/**
 * Intent completed. `queued`: waiting for the input lock to lift (not sent yet). Otherwise sent
 * and waiting for the server; the UI shows the optimistic pose (card held at the slot).
 */
export type PendingInteraction = { mode: 'pending'; intent: Intent; since: number; queued: boolean };

/** Card fields added at the freeze: optional in the STORED type only, while two other teams' test fixtures still build scaffold-era literals. */
type CardFieldsSinceFreeze = 'phase' | 'cardType' | 'aims' | 'position';

/**
 * Interaction state in the match store (FROZEN 2026-12-20). The machine always sets every field;
 * the card fields added at the freeze and `pending.queued` are optional here only for
 * scaffold-era literals in other teams' tests — read through `fullInteraction` to get them filled.
 */
export type InteractionState =
  | { mode: 'idle' }
  | (Omit<CardInteraction, CardFieldsSinceFreeze> & Partial<Pick<CardInteraction, CardFieldsSinceFreeze>>)
  | AttackInteraction
  | HeroPowerInteraction
  | (Omit<PendingInteraction, 'queued'> & { queued?: boolean });

/** The interaction as the machine produces it: every field set. */
export type FullInteractionState = { mode: 'idle' } | CardInteraction | AttackInteraction | HeroPowerInteraction | PendingInteraction;

/** Reads a stored state with every field set (no-op for states the machine produced). */
export function fullInteraction(state: InteractionState): FullInteractionState {
  if (state.mode === 'card') {
    if (state.phase !== undefined && state.cardType !== undefined && state.aims !== undefined && state.position !== undefined) return state as CardInteraction;
    return {
      ...state,
      phase: state.phase ?? (state.requiresTarget && !state.isUnit ? 'aim' : 'place'),
      cardType: state.cardType ?? (state.isUnit ? 'unit' : 'spell'),
      aims: state.aims ?? state.requiresTarget ?? false,
      position: state.position ?? null,
    };
  }
  if (state.mode === 'pending') return state.queued === undefined ? { ...state, queued: false } : (state as PendingInteraction);
  return state;
}

/** What the inspect view shows (large card / tooltip). */
export type InspectTarget =
  | { kind: 'hand'; id: InstanceId }
  | { kind: 'unit'; id: InstanceId }
  | { kind: 'hero'; side: Side }
  | { kind: 'heroPower'; side: Side }
  | { kind: 'secret'; side: Side; index: number };

export type InteractionInput =
  | { type: 'pressHandCard'; cardId: InstanceId }
  | { type: 'pressUnit'; id: InstanceId; side: Side }
  | { type: 'pressHero'; side: Side }
  | { type: 'pressHeroPower' }
  /** Pointer moved while something is held/armed. `slot` = own-board insertion index when over it. */
  | { type: 'move'; overBoard: boolean; slot: number | null; over: Pointable | null }
  /** Pointer released. `dragged` = it moved beyond the drag threshold since the press. */
  | { type: 'release'; overBoard: boolean; slot: number | null; over: Pointable | null; dragged: boolean }
  /** Tap on the board / a target / empty space while armed. */
  | { type: 'tap'; overBoard: boolean; slot: number | null; over: Pointable | null }
  /** Keyboard: move the hot target (Tab / arrows). */
  | { type: 'cycleTarget'; direction: 1 | -1 }
  /** Keyboard: complete with the hot target / at the current slot (Enter / Space). */
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'endTurn' }
  | { type: 'surrender' }
  /** Hold to speed up the opponent's turn (MatchController → director; no state change here). */
  | { type: 'hurry'; on: boolean }
  /** Show / hide the large card (MatchController → store `inspect`; no state change here). */
  | { type: 'inspect'; target: InspectTarget | null }
  /** Server answered: the pending intent was applied (its events arrived). */
  | { type: 'resolved'; intentId: string }
  /** Server refused the pending intent. */
  | { type: 'rejected'; intentId?: string; code?: RejectionCode; message?: string }
  /** The pending intent got no answer in time (MatchController's timer). */
  | { type: 'timeout'; intentId: string }
  /** A queued intent turned out invalid when the lock lifted (MatchController). */
  | { type: 'dropQueued'; intentId: string; reason: BlockReason };

export type BlockReason = PlayBlockReason | HeroPowerBlockReason | 'cannotAttack' | 'invalidTarget' | 'locked' | 'pending';

export type Feedback =
  /** Refused locally before anything was sent: shake `on`, show the reason. */
  | { kind: 'blocked'; reason: BlockReason; on?: Pointable }
  /** Released / tapped on something that is not a valid target. */
  | { kind: 'invalidTarget'; on?: Pointable }
  /**
   * The action came back: the server refused it (`code`), it timed out (`TIMEOUT`) or a queued
   * action became invalid. The held card flies back to the hand / the unit settles.
   */
  | { kind: 'bounce'; intent: IntentType; code: RejectionCode | BlockReason; message: string | null; cardId?: InstanceId; attackerId?: InstanceId }
  /** The action waits for the current animation; it will be sent when it ends. */
  | { kind: 'queued'; intent: IntentType }
  | { kind: 'cancelled' };

export interface InteractionContext {
  /** AUTHORITATIVE snapshot (latest server state). */
  snapshot: GameSnapshot;
  /** Director is playing a blocking beat: completed actions are queued. */
  locked: boolean;
  now: number;
}

export interface InteractionResult {
  state: InteractionState;
  /** Intent to send NOW (never set for a queued intent). */
  intent?: Intent;
  feedback?: Feedback;
}

export const IDLE: InteractionState = { mode: 'idle' };

/** A sent intent with no answer after this long bounces back (MatchController enforces it). */
export const PENDING_TIMEOUT_MS = 5000;
/** A queued intent waits at most this long for the lock to lift. */
export const QUEUED_TIMEOUT_MS = 4000;

const isTarget = (p: Pointable | null): p is TargetRef => p !== null && (p.kind === 'unit' || p.kind === 'hero');

function pick(targets: readonly TargetRef[], over: Pointable | null): TargetRef | null {
  if (!isTarget(over)) return null;
  return targets.find((t) => sameEntity(t, over)) ?? null;
}

/** Where a refused intent is shown (the card in the hand, the attacker, the hero power). */
function pointOf(intent: Intent): Pointable | undefined {
  switch (intent.type) {
    case 'playCard':
      return { kind: 'hand', id: intent.cardId };
    case 'attack':
      return { kind: 'unit', side: 'self', id: intent.attackerId };
    case 'heroPower':
      return { kind: 'hero', side: 'self' };
    default:
      return undefined;
  }
}

/**
 * Completes a gesture. The intent is checked against the CURRENT authoritative snapshot first:
 * the gesture may have started before the turn passed, the game ended or mana changed (M4).
 */
function complete(intent: Intent, ctx: InteractionContext): InteractionResult {
  const reason = validateIntent(ctx.snapshot, intent);
  if (reason) return { state: IDLE, feedback: { kind: 'blocked', reason, on: pointOf(intent) } };
  if (ctx.locked) return { state: { mode: 'pending', intent, since: ctx.now, queued: true }, feedback: { kind: 'queued', intent: intent.type } };
  return { state: { mode: 'pending', intent, since: ctx.now, queued: false }, intent };
}

/** The `bounce` feedback for an intent that came back. */
export function bounceOf(intent: Intent, code: RejectionCode | BlockReason, message: string | null): Feedback {
  return {
    kind: 'bounce',
    intent: intent.type,
    code,
    message,
    ...(intent.type === 'playCard' ? { cardId: intent.cardId } : {}),
    ...(intent.type === 'attack' ? { attackerId: intent.attackerId } : {}),
  };
}

export function interact(stored: InteractionState, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  const s = ctx.snapshot;
  const state = fullInteraction(stored);

  // Inputs with the same meaning in every mode.
  switch (input.type) {
    case 'hurry':
    case 'inspect':
      return { state };
    case 'cancel':
      // A sent intent cannot be taken back: say so instead of ignoring the key (L9).
      if (state.mode === 'pending' && !state.queued) return { state, feedback: { kind: 'blocked', reason: 'pending' } };
      return state.mode === 'idle'
        ? { state }
        : state.mode === 'pending'
          ? { state: IDLE, feedback: bounceOf(state.intent, 'locked', null) }
          : { state: IDLE, feedback: { kind: 'cancelled' } };
    case 'resolved':
      return state.mode === 'pending' && !state.queued && state.intent.intentId === input.intentId ? { state: IDLE } : { state };
    case 'rejected':
      if (state.mode !== 'pending' || state.queued || (input.intentId !== undefined && input.intentId !== state.intent.intentId)) return { state };
      return { state: IDLE, feedback: bounceOf(state.intent, input.code ?? 'UNKNOWN', input.message ?? null) };
    case 'timeout':
      if (state.mode !== 'pending' || state.intent.intentId !== input.intentId) return { state };
      return { state: IDLE, feedback: bounceOf(state.intent, state.queued ? 'locked' : 'TIMEOUT', null) };
    case 'dropQueued':
      if (state.mode !== 'pending' || !state.queued || state.intent.intentId !== input.intentId) return { state };
      return { state: IDLE, feedback: bounceOf(state.intent, input.reason, null) };
    case 'surrender':
      // Always allowed (mid-animation and on the opponent's turn); the confirmation is the HUD's job.
      if (s.result) return { state };
      return { state: IDLE, intent: { type: 'surrender', intentId: nextIntentId() } };
    case 'endTurn': {
      if (state.mode === 'pending') return { state, feedback: { kind: 'blocked', reason: 'pending' } };
      // From any other mode, as one transition: drop what is held (the card goes back to the hand,
      // the arrow disappears) and end the turn. Locked → queued; not our turn → blocked.
      const result = endTurn(ctx);
      if (state.mode !== 'idle' && result.intent) return { ...result, feedback: { kind: 'cancelled' } };
      return result;
    }
    default:
      break;
  }

  if (state.mode === 'pending') {
    if (input.type === 'move' || input.type === 'release' || input.type === 'tap' || input.type === 'cycleTarget') return { state };
    return { state, feedback: { kind: 'blocked', reason: 'pending' } };
  }

  switch (state.mode) {
    case 'idle':
      return fromIdle(input, ctx);
    case 'card':
      return fromCard(state, input, ctx);
    case 'attack':
      return fromAttack(state, input, ctx);
    case 'heroPower':
      return fromHeroPower(state, input, ctx);
  }
}

function endTurn(ctx: InteractionContext): InteractionResult {
  const s = ctx.snapshot;
  if (s.result) return { state: IDLE, feedback: { kind: 'blocked', reason: 'gameOver' } };
  if (!isMyTurn(s)) return { state: IDLE, feedback: { kind: 'blocked', reason: 'notYourTurn' } };
  return complete({ type: 'endTurn', intentId: nextIntentId() }, ctx);
}

function turnGuard(ctx: InteractionContext, on?: Pointable): Feedback | null {
  if (ctx.snapshot.result) return { kind: 'blocked', reason: 'gameOver', on };
  if (!isMyTurn(ctx.snapshot)) return { kind: 'blocked', reason: 'notYourTurn', on };
  return null;
}

function fromIdle(input: InteractionInput, ctx: InteractionContext): InteractionResult {
  const s = ctx.snapshot;
  switch (input.type) {
    case 'pressHandCard': {
      const on: Pointable = { kind: 'hand', id: input.cardId };
      const guard = turnGuard(ctx, on);
      if (guard) return { state: IDLE, feedback: guard };
      const reason = playBlockReason(s, input.cardId);
      if (reason) return { state: IDLE, feedback: { kind: 'blocked', reason, on } };
      const handIndex = s.players.self.hand.findIndex((c) => c.instanceId === input.cardId);
      const card = s.players.self.hand[handIndex];
      const cardType: CardKind = isHiddenCard(card) ? 'spell' : card.type;
      const aim = cardAim(s, input.cardId);
      // A battlecry with nothing to aim at is skipped (TARGETING-PROPOSAL §1.3): play it plainly.
      const aims = aim.chosen && aim.targets.length > 0;
      return {
        state: {
          mode: 'card',
          phase: aims && cardType !== 'unit' ? 'aim' : 'place',
          cardId: input.cardId,
          handIndex,
          cardType,
          armed: false,
          targets: aims ? aim.targets : [],
          aims,
          slot: null,
          position: null,
          overBoard: false,
          hoverTarget: null,
        },
      };
    }
    case 'pressUnit': {
      if (input.side !== 'self') return { state: IDLE };
      const on: Pointable = { kind: 'unit', side: 'self', id: input.id };
      const guard = turnGuard(ctx, on);
      if (guard) return { state: IDLE, feedback: guard };
      const unit = s.players.self.board.find((u) => u.instanceId === input.id);
      const targets = unit && canUnitAttack(unit, s) ? attackTargets(s, input.id) : [];
      if (targets.length === 0) return { state: IDLE, feedback: { kind: 'blocked', reason: 'cannotAttack', on } };
      return { state: { mode: 'attack', attackerId: input.id, armed: false, targets, hoverTarget: null } };
    }
    case 'pressHeroPower': {
      const on: Pointable = { kind: 'hero', side: 'self' };
      const reason = heroPowerBlockReason(s);
      if (reason) return { state: IDLE, feedback: { kind: 'blocked', reason, on } };
      const aim = heroPowerAim(s);
      if (!aim.chosen) return complete({ type: 'heroPower', intentId: nextIntentId() }, ctx);
      return { state: { mode: 'heroPower', targets: aim.targets, hoverTarget: null } };
    }
    default:
      return { state: IDLE };
  }
}

type CardState = CardInteraction;

function playIntent(state: CardState, position: number | null, target: TargetRef | null, ctx: InteractionContext): Intent {
  const board = ctx.snapshot.players.self.board.length;
  const slot = position === null ? null : Math.min(Math.max(0, Math.round(position)), board);
  return {
    type: 'playCard',
    intentId: nextIntentId(),
    cardId: state.cardId,
    handIndex: state.handIndex,
    ...(state.cardType === 'unit' && slot !== null ? { position: slot } : {}),
    ...(target ? { target } : {}),
  };
}

/** The unit / card lands at `position`: play it, or start aiming its battlecry from there. */
function place(state: CardState, position: number | null, ctx: InteractionContext): InteractionResult {
  if (state.cardType === 'unit' && state.aims) {
    return { state: { ...state, phase: 'aim', armed: true, position, slot: null, hoverTarget: null } };
  }
  return complete(playIntent(state, position, null, ctx), ctx);
}

/** The card's target may be left out (PROTOCOL §9 `required: false`). */
const optionalAim = (state: CardState, ctx: InteractionContext): boolean => !cardAim(ctx.snapshot, state.cardId).required;

function aimAt(state: CardState, over: Pointable | null, ctx: InteractionContext): InteractionResult {
  const target = pick(state.targets, over);
  if (!target) {
    // Optional target: a tap on nothing plays it without one.
    if (!isTarget(over) && optionalAim(state, ctx)) return complete(playIntent(state, state.position, null, ctx), ctx);
    // Unit already placed: a miss keeps aiming (the card stays on its slot); cancel takes it back.
    if (state.cardType === 'unit') return { state: { ...state, hoverTarget: null }, feedback: isTarget(over) ? { kind: 'invalidTarget', on: over } : undefined };
    return { state: IDLE, feedback: isTarget(over) ? { kind: 'invalidTarget', on: over } : { kind: 'cancelled' } };
  }
  return complete(playIntent(state, state.position, target, ctx), ctx);
}

function fromCard(state: CardState, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  const board = ctx.snapshot.players.self.board.length;
  switch (input.type) {
    case 'move':
      if (state.phase === 'place') return { state: { ...state, overBoard: input.overBoard, slot: state.cardType === 'unit' && input.overBoard ? input.slot : null } };
      return { state: { ...state, overBoard: input.overBoard, hoverTarget: pick(state.targets, input.over) } };
    case 'release':
    case 'tap': {
      // A press+release without dragging arms the card (tap-tap); the next tap completes it.
      if (input.type === 'release' && !input.dragged && !state.armed) return { state: { ...state, armed: true } };
      if (state.phase === 'aim') return aimAt(state, input.over, ctx);
      if (!input.overBoard) return { state: IDLE, feedback: { kind: 'cancelled' } };
      return place(state, state.cardType === 'unit' ? (input.slot ?? board) : null, ctx);
    }
    case 'pressUnit':
    case 'pressHero': {
      const over: Pointable = input.type === 'pressUnit' ? { kind: 'unit', side: input.side, id: input.id } : { kind: 'hero', side: input.side };
      if (state.phase === 'aim') return aimAt(state, over, ctx);
      // Placing: a tap on a unit / hero of the board puts the card on the board (at the end).
      return place(state, state.cardType === 'unit' ? (state.slot ?? board) : null, ctx);
    }
    case 'cycleTarget':
      if (state.phase === 'place') {
        // Keyboard placement: move the insertion slot of a unit; nothing to cycle for a spell (L9).
        if (state.cardType !== 'unit') return { state, feedback: { kind: 'invalidTarget' } };
        const current = state.slot ?? (input.direction === 1 ? -1 : board + 1);
        return { state: { ...state, overBoard: true, slot: Math.min(Math.max(0, current + input.direction), board) } };
      }
      if (state.targets.length === 0) return { state, feedback: { kind: 'invalidTarget' } };
      return { state: { ...state, hoverTarget: cycle(state.targets, state.hoverTarget, input.direction) } };
    case 'confirm':
      if (state.phase === 'aim') {
        if (state.hoverTarget) return aimAt(state, state.hoverTarget, ctx);
        if (optionalAim(state, ctx)) return complete(playIntent(state, state.position, null, ctx), ctx);
        return { state, feedback: { kind: 'invalidTarget' } };
      }
      return place(state, state.cardType === 'unit' ? (state.slot ?? board) : null, ctx);
    case 'pressHandCard':
      // Tapping the same card again puts it back; another card switches to it.
      return state.cardId === input.cardId ? { state: IDLE, feedback: { kind: 'cancelled' } } : fromIdle(input, ctx);
    case 'pressHeroPower':
      return fromIdle(input, ctx);
    default:
      return { state };
  }
}

function cycle(targets: readonly TargetRef[], current: TargetRef | null, direction: 1 | -1): TargetRef {
  const index = current ? targets.findIndex((t) => sameEntity(t, current)) : -1;
  const next = index === -1 ? (direction === 1 ? 0 : targets.length - 1) : (index + direction + targets.length) % targets.length;
  return targets[next];
}

type AttackState = Extract<InteractionState, { mode: 'attack' }>;

function strike(state: AttackState, over: Pointable | null, ctx: InteractionContext): InteractionResult {
  const target = pick(state.targets, over);
  if (!target) return { state: IDLE, feedback: isTarget(over) ? { kind: 'invalidTarget', on: over } : { kind: 'cancelled' } };
  return complete({ type: 'attack', intentId: nextIntentId(), attackerId: state.attackerId, target }, ctx);
}

function fromAttack(state: AttackState, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  switch (input.type) {
    case 'move':
      return { state: { ...state, hoverTarget: pick(state.targets, input.over) } };
    case 'release':
    case 'tap':
      if (input.type === 'release' && !input.dragged && !state.armed) return { state: { ...state, armed: true } };
      return strike(state, input.over, ctx);
    case 'pressUnit':
      if (input.side === 'self') return input.id === state.attackerId ? { state: IDLE, feedback: { kind: 'cancelled' } } : fromIdle(input, ctx);
      return strike(state, { kind: 'unit', side: input.side, id: input.id }, ctx);
    case 'pressHero':
      return strike(state, { kind: 'hero', side: input.side }, ctx);
    case 'cycleTarget':
      return { state: { ...state, hoverTarget: cycle(state.targets, state.hoverTarget, input.direction) } };
    case 'confirm':
      return state.hoverTarget ? strike(state, state.hoverTarget, ctx) : { state, feedback: { kind: 'invalidTarget' } };
    case 'pressHandCard':
    case 'pressHeroPower':
      return fromIdle(input, ctx);
    default:
      return { state };
  }
}

type HeroPowerState = Extract<InteractionState, { mode: 'heroPower' }>;

function castHeroPowerOn(state: HeroPowerState, over: Pointable | null, ctx: InteractionContext): InteractionResult {
  const target = pick(state.targets, over);
  if (!target) return { state: IDLE, feedback: isTarget(over) ? { kind: 'invalidTarget', on: over } : { kind: 'cancelled' } };
  return complete({ type: 'heroPower', intentId: nextIntentId(), target }, ctx);
}

function fromHeroPower(state: HeroPowerState, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  switch (input.type) {
    case 'move':
      return { state: { ...state, hoverTarget: pick(state.targets, input.over) } };
    case 'release':
      return input.dragged ? castHeroPowerOn(state, input.over, ctx) : { state };
    case 'tap':
      return castHeroPowerOn(state, input.over, ctx);
    case 'pressUnit':
      return castHeroPowerOn(state, { kind: 'unit', side: input.side, id: input.id }, ctx);
    case 'pressHero':
      return castHeroPowerOn(state, { kind: 'hero', side: input.side }, ctx);
    case 'cycleTarget':
      return { state: { ...state, hoverTarget: cycle(state.targets, state.hoverTarget, input.direction) } };
    case 'confirm':
      return state.hoverTarget ? castHeroPowerOn(state, state.hoverTarget, ctx) : { state, feedback: { kind: 'invalidTarget' } };
    case 'pressHeroPower':
      return { state: IDLE, feedback: { kind: 'cancelled' } };
    case 'pressHandCard':
      return fromIdle(input, ctx);
    default:
      return { state };
  }
}

const sameTargets = (a: readonly TargetRef[], b: readonly TargetRef[]): boolean => a.length === b.length && a.every((t, i) => sameEntity(t, b[i]));
const keepHover = (hover: TargetRef | null, targets: readonly TargetRef[]): TargetRef | null => (hover && targets.some((t) => sameEntity(t, hover)) ? hover : null);

/**
 * Re-checks a held gesture (card, attack, hero-power aim) against a NEW authoritative snapshot
 * (MatchController calls it on every change, review M4). An action that became illegal (the turn
 * passed, the game ended, the card or attacker is gone, mana changed) is cancelled with `blocked`
 * feedback; changed valid targets are refreshed. Returns the same state object when nothing changed.
 */
export function revalidate(stored: InteractionState, ctx: InteractionContext): InteractionResult {
  const s = ctx.snapshot;
  const state = fullInteraction(stored);
  switch (state.mode) {
    case 'card': {
      const on: Pointable = { kind: 'hand', id: state.cardId };
      const reason = playBlockReason(s, state.cardId);
      if (reason) return { state: IDLE, feedback: { kind: 'blocked', reason, on } };
      if (!state.aims) return { state: stored };
      const aim = cardAim(s, state.cardId);
      const targets = aim.chosen ? aim.targets : [];
      if (targets.length === 0) {
        // A battlecry with nothing left to aim at is played plainly: back to placing it.
        return { state: { ...state, phase: 'place', aims: false, targets: [], hoverTarget: null, slot: state.position ?? state.slot } };
      }
      if (sameTargets(targets, state.targets)) return { state: stored };
      return { state: { ...state, targets, hoverTarget: keepHover(state.hoverTarget, targets) } };
    }
    case 'attack': {
      const on: Pointable = { kind: 'unit', side: 'self', id: state.attackerId };
      const guard = turnGuard(ctx, on);
      if (guard) return { state: IDLE, feedback: guard };
      const targets = attackTargets(s, state.attackerId);
      if (targets.length === 0) return { state: IDLE, feedback: { kind: 'blocked', reason: 'cannotAttack', on } };
      if (sameTargets(targets, state.targets)) return { state: stored };
      return { state: { ...state, targets, hoverTarget: keepHover(state.hoverTarget, targets) } };
    }
    case 'heroPower': {
      const reason = heroPowerBlockReason(s);
      if (reason) return { state: IDLE, feedback: { kind: 'blocked', reason, on: { kind: 'hero', side: 'self' } } };
      const targets = heroPowerAim(s).targets;
      if (sameTargets(targets, state.targets)) return { state: stored };
      return { state: { ...state, targets, hoverTarget: keepHover(state.hoverTarget, targets) } };
    }
    default:
      return { state: stored };
  }
}

/**
 * Targets of the current state (valid-target glow).
 * @deprecated use `selectHighlights` (src/match/selectors.ts): it re-derives them from the
 * authoritative snapshot every frame.
 */
export function highlightedTargets(state: InteractionState): TargetRef[] {
  switch (state.mode) {
    case 'card':
      return state.phase === 'aim' ? state.targets : [];
    case 'attack':
    case 'heroPower':
      return state.targets;
    default:
      return [];
  }
}
