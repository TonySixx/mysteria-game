/**
 * Board interaction as a pure state machine: pointer/touch/keyboard inputs in, next state +
 * at most one intent out. The 3D layer translates raw pointer events into `InteractionInput`
 * (it knows what is under the pointer); this module knows the game rules for what may happen.
 *
 * Gestures (mouse and touch are the same machine):
 *   - hand card: press → drag. Released over the board → play (unit at the insertion slot).
 *     A card that needs a target turns the drag into an aiming arrow once it leaves the hand;
 *     release on a valid target plays it, anywhere else cancels.
 *   - tap-tap: press+release on a hand card without dragging "arms" it (same aiming/placing
 *     state); the next tap on the board/target completes, a tap elsewhere cancels. This is the
 *     touch-friendly path and also works with a mouse.
 *   - own unit: press → aiming arrow from the unit → release/tap on a valid target attacks.
 *   - hero power: press → targeted? aim : use immediately.
 *   - cancel: right click, Esc, two-finger tap, releasing over the hand or over nothing.
 *   - long-press / hover → inspect (never starts an action).
 * While the director holds the input lock, actions are refused with `locked` feedback
 * (hover and inspect still work).
 */
import type { EntityRef, TargetRef } from '../../domain/entities';
import { sameEntity } from '../../domain/entities';
import { nextIntentId, type Intent } from '../../domain/intents';
import {
  attackTargets,
  canUnitAttack,
  canUseHeroPower,
  cardTargets,
  heroPowerTargets,
  isMyTurn,
  playBlockReason,
  type PlayBlockReason,
} from '../../domain/rules/targets';
import type { GameSnapshot } from '../../domain/snapshot';
import type { InstanceId } from '../../domain/types';

/** Something the player can point at. `hand` = a card in the own hand. */
export type Pointable = EntityRef | { kind: 'hand'; id: InstanceId };

export type InteractionState =
  | { mode: 'idle' }
  /** Holding (or tap-armed) a hand card that needs a board slot and/or a target. */
  | {
      mode: 'card';
      cardId: InstanceId;
      handIndex: number;
      armed: boolean;
      isUnit: boolean;
      requiresTarget: boolean;
      targets: TargetRef[];
      /** Insertion slot on the own board while over it (units), else null. */
      slot: number | null;
      overBoard: boolean;
      hoverTarget: TargetRef | null;
    }
  | { mode: 'attack'; attackerId: InstanceId; armed: boolean; targets: TargetRef[]; hoverTarget: TargetRef | null }
  | { mode: 'heroPower'; targets: TargetRef[]; hoverTarget: TargetRef | null }
  /** Intent sent, waiting for the server; the UI shows the optimistic pose (card held over the board). */
  | { mode: 'pending'; intent: Intent; since: number };

export type InteractionInput =
  | { type: 'pressHandCard'; cardId: InstanceId }
  | { type: 'pressUnit'; id: InstanceId; side: 'self' | 'opponent' }
  | { type: 'pressHero'; side: 'self' | 'opponent' }
  | { type: 'pressHeroPower' }
  /** Pointer moved while something is held/armed. `slot` = own-board insertion index when over it. */
  | { type: 'move'; overBoard: boolean; slot: number | null; over: Pointable | null }
  /** Pointer released. `dragged` = it moved beyond the drag threshold since the press. */
  | { type: 'release'; overBoard: boolean; slot: number | null; over: Pointable | null; dragged: boolean }
  /** Tap on empty space / the board while armed. */
  | { type: 'tap'; overBoard: boolean; slot: number | null; over: Pointable | null }
  | { type: 'cancel' }
  | { type: 'endTurn' }
  | { type: 'surrender' }
  /** Server answered: the pending intent was applied (its events arrived) or refused. */
  | { type: 'resolved'; intentId: string }
  | { type: 'rejected'; intentId?: string };

export type Feedback =
  | { kind: 'blocked'; reason: PlayBlockReason | 'cannotAttack' | 'heroPowerUnavailable' | 'locked' | 'pending'; on?: Pointable }
  | { kind: 'invalidTarget'; on?: Pointable }
  | { kind: 'bounce'; cardId?: InstanceId }
  | { kind: 'cancelled' };

export interface InteractionContext {
  snapshot: GameSnapshot;
  /** Director is playing a blocking beat. */
  locked: boolean;
  now: number;
}

export interface InteractionResult {
  state: InteractionState;
  intent?: Intent;
  feedback?: Feedback;
}

export const IDLE: InteractionState = { mode: 'idle' };

/** Pending intents older than this are dropped (server silent) and the UI bounces back. */
export const PENDING_TIMEOUT_MS = 6000;

const isTarget = (p: Pointable | null): p is TargetRef => p !== null && (p.kind === 'unit' || p.kind === 'hero');

function pick(targets: TargetRef[], over: Pointable | null): TargetRef | null {
  if (!isTarget(over)) return null;
  return targets.find((t) => sameEntity(t, over)) ?? null;
}

function send(intent: Intent, now: number): InteractionResult {
  return { state: { mode: 'pending', intent, since: now }, intent };
}

export function interact(state: InteractionState, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  const s = ctx.snapshot;

  // Inputs valid in any mode.
  switch (input.type) {
    case 'cancel':
      return state.mode === 'idle' || state.mode === 'pending' ? { state } : { state: IDLE, feedback: { kind: 'cancelled' } };
    case 'resolved':
      return state.mode === 'pending' && state.intent.intentId === input.intentId ? { state: IDLE } : { state };
    case 'rejected':
      if (state.mode !== 'pending' || (input.intentId && input.intentId !== state.intent.intentId)) return { state };
      return {
        state: IDLE,
        feedback: { kind: 'bounce', ...(state.intent.type === 'playCard' ? { cardId: state.intent.cardId } : {}) },
      };
    case 'surrender':
      // Always allowed (also mid-animation and on the opponent's turn); confirmation is UI's job.
      if (s.result) return { state };
      return { state: IDLE, intent: { type: 'surrender', intentId: nextIntentId() } };
    default:
      break;
  }

  if (state.mode === 'pending') {
    if (ctx.now - state.since > PENDING_TIMEOUT_MS) return interact(IDLE, input, ctx);
    if (input.type === 'move' || input.type === 'release' || input.type === 'tap') return { state };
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

function startGuard(ctx: InteractionContext, at?: Pointable): Feedback | null {
  if (ctx.snapshot.result) return { kind: 'blocked', reason: 'gameOver', on: at };
  if (!isMyTurn(ctx.snapshot)) return { kind: 'blocked', reason: 'notYourTurn', on: at };
  if (ctx.locked) return { kind: 'blocked', reason: 'locked', on: at };
  return null;
}

function fromIdle(input: InteractionInput, ctx: InteractionContext): InteractionResult {
  const s = ctx.snapshot;
  switch (input.type) {
    case 'pressHandCard': {
      const at: Pointable = { kind: 'hand', id: input.cardId };
      const guard = startGuard(ctx, at);
      if (guard) return { state: IDLE, feedback: guard };
      const reason = playBlockReason(s, input.cardId);
      if (reason) return { state: IDLE, feedback: { kind: 'blocked', reason, on: at } };
      const handIndex = s.players.self.hand.findIndex((c) => c.instanceId === input.cardId);
      const card = s.players.self.hand[handIndex];
      const { requiresTarget, targets } = cardTargets(s, input.cardId);
      return {
        state: {
          mode: 'card',
          cardId: input.cardId,
          handIndex,
          armed: false,
          isUnit: !('hidden' in card) && card.type === 'unit',
          requiresTarget,
          targets,
          slot: null,
          overBoard: false,
          hoverTarget: null,
        },
      };
    }
    case 'pressUnit': {
      if (input.side !== 'self') return { state: IDLE };
      const at: Pointable = { kind: 'unit', side: 'self', id: input.id };
      const guard = startGuard(ctx, at);
      if (guard) return { state: IDLE, feedback: guard };
      const unit = s.players.self.board.find((u) => u.instanceId === input.id);
      if (!unit || !canUnitAttack(unit, s)) return { state: IDLE, feedback: { kind: 'blocked', reason: 'cannotAttack', on: at } };
      return { state: { mode: 'attack', attackerId: input.id, armed: false, targets: attackTargets(s, input.id), hoverTarget: null } };
    }
    case 'pressHeroPower': {
      const at: Pointable = { kind: 'hero', side: 'self' };
      const guard = startGuard(ctx, at);
      if (guard) return { state: IDLE, feedback: guard };
      if (!canUseHeroPower(s)) return { state: IDLE, feedback: { kind: 'blocked', reason: 'heroPowerUnavailable', on: at } };
      const { requiresTarget, targets } = heroPowerTargets(s);
      if (!requiresTarget) return send({ type: 'heroPower', intentId: nextIntentId() }, ctx.now);
      return { state: { mode: 'heroPower', targets, hoverTarget: null } };
    }
    case 'endTurn': {
      const guard = startGuard(ctx);
      if (guard) return { state: IDLE, feedback: guard };
      return send({ type: 'endTurn', intentId: nextIntentId() }, ctx.now);
    }
    default:
      return { state: IDLE };
  }
}

function fromCard(state: Extract<InteractionState, { mode: 'card' }>, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  switch (input.type) {
    case 'move':
      return {
        state: {
          ...state,
          overBoard: input.overBoard,
          slot: state.isUnit && input.overBoard ? input.slot : null,
          hoverTarget: state.requiresTarget ? pick(state.targets, input.over) : null,
        },
      };
    case 'release':
    case 'tap': {
      // A press+release without dragging arms the card (tap-tap); the next tap completes it.
      if (input.type === 'release' && !input.dragged && !state.armed) return { state: { ...state, armed: true } };
      if (ctx.locked) return { state: IDLE, feedback: { kind: 'blocked', reason: 'locked' } };
      if (state.requiresTarget) {
        const target = pick(state.targets, input.over);
        if (!target) return { state: IDLE, feedback: isTarget(input.over) ? { kind: 'invalidTarget', on: input.over } : { kind: 'cancelled' } };
        return send(
          { type: 'playCard', intentId: nextIntentId(), cardId: state.cardId, handIndex: state.handIndex, target, ...(state.isUnit && state.slot !== null ? { position: state.slot } : {}) },
          ctx.now,
        );
      }
      if (!input.overBoard) return { state: IDLE, feedback: { kind: 'cancelled' } };
      const position = state.isUnit ? (input.slot ?? ctx.snapshot.players.self.board.length) : undefined;
      return send(
        { type: 'playCard', intentId: nextIntentId(), cardId: state.cardId, handIndex: state.handIndex, ...(position !== undefined ? { position } : {}) },
        ctx.now,
      );
    }
    case 'pressHandCard':
      // Tapping another hand card while armed switches to it.
      return state.cardId === input.cardId ? { state: IDLE, feedback: { kind: 'cancelled' } } : fromIdle(input, ctx);
    default:
      return { state };
  }
}

function fromAttack(state: Extract<InteractionState, { mode: 'attack' }>, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  switch (input.type) {
    case 'move':
      return { state: { ...state, hoverTarget: pick(state.targets, input.over) } };
    case 'release':
    case 'tap': {
      if (input.type === 'release' && !input.dragged && !state.armed) return { state: { ...state, armed: true } };
      const target = pick(state.targets, input.over);
      if (!target) return { state: IDLE, feedback: isTarget(input.over) ? { kind: 'invalidTarget', on: input.over } : { kind: 'cancelled' } };
      if (ctx.locked) return { state: IDLE, feedback: { kind: 'blocked', reason: 'locked' } };
      return send({ type: 'attack', intentId: nextIntentId(), attackerId: state.attackerId, target }, ctx.now);
    }
    case 'pressUnit':
      if (input.side === 'self') return input.id === state.attackerId ? { state: IDLE, feedback: { kind: 'cancelled' } } : fromIdle(input, ctx);
      return fromAttack(state, { type: 'tap', overBoard: false, slot: null, over: { kind: 'unit', side: 'opponent', id: input.id } }, ctx);
    case 'pressHero':
      return fromAttack(state, { type: 'tap', overBoard: false, slot: null, over: { kind: 'hero', side: input.side } }, ctx);
    default:
      return { state };
  }
}

function fromHeroPower(state: Extract<InteractionState, { mode: 'heroPower' }>, input: InteractionInput, ctx: InteractionContext): InteractionResult {
  switch (input.type) {
    case 'move':
      return { state: { ...state, hoverTarget: pick(state.targets, input.over) } };
    case 'release':
      if (!input.dragged) return { state };
      return finishHeroPower(state, input.over, ctx);
    case 'tap':
      return finishHeroPower(state, input.over, ctx);
    case 'pressUnit':
      return finishHeroPower(state, { kind: 'unit', side: input.side, id: input.id }, ctx);
    case 'pressHero':
      return finishHeroPower(state, { kind: 'hero', side: input.side }, ctx);
    case 'pressHeroPower':
      return { state: IDLE, feedback: { kind: 'cancelled' } };
    default:
      return { state };
  }
}

function finishHeroPower(state: Extract<InteractionState, { mode: 'heroPower' }>, over: Pointable | null, ctx: InteractionContext): InteractionResult {
  const target = pick(state.targets, over);
  if (!target) return { state: IDLE, feedback: isTarget(over) ? { kind: 'invalidTarget', on: over } : { kind: 'cancelled' } };
  if (ctx.locked) return { state: IDLE, feedback: { kind: 'blocked', reason: 'locked' } };
  return send({ type: 'heroPower', intentId: nextIntentId(), target }, ctx.now);
}

/** Targets to highlight for the current state (valid-target glow). */
export function highlightedTargets(state: InteractionState): TargetRef[] {
  switch (state.mode) {
    case 'card':
      return state.requiresTarget ? state.targets : [];
    case 'attack':
    case 'heroPower':
      return state.targets;
    default:
      return [];
  }
}
