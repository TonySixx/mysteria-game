/**
 * Domain intents → wire commands (PROTOCOL §2, §9).
 *
 * The server still addresses cards and units by array index into the receiver's LAST
 * `gameState`, so every intent is translated against the authoritative snapshot at send time;
 * the intent's instanceIds make that lookup exact. An intent that no longer matches (card
 * played, unit dead) is not sent at all: the connection answers it with a `stale` rejection.
 */
import { isHiddenCard } from '../../domain/cards';
import type { TargetRef } from '../../domain/entities';
import type { Intent } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import { BOARD_LIMIT } from '../../domain/constants';
import type { RejectionReason } from '../rejections';
import { WIRE_EMOTES, type WireClientMessageName, type WireClientMessages, type WireTargetRequest } from './wire';

/** Longest chat line the server keeps (`GameManager.js` `CHAT_MAX_LENGTH`). */
export const CHAT_MAX_LENGTH = 200;

export type WireCommand = {
  [K in WireClientMessageName]: { name: K; payload: WireClientMessages[K] };
}[WireClientMessageName];

export type IntentTranslation = { ok: true; command: WireCommand } | { ok: false; code: RejectionReason };

/** Domain target → the exact §9 shape (the server refuses extra keys). */
export function wireTarget(target: TargetRef): WireTargetRequest {
  return target.kind === 'hero' ? { kind: 'hero', owner: target.side } : { kind: 'unit', owner: target.side, instanceId: target.id };
}

const fail = (code: RejectionReason): IntentTranslation => ({ ok: false, code });
const ok = (command: WireCommand): IntentTranslation => ({ ok: true, command });

/** Game actions; the server ignores some of them silently out of turn / after the end (§2.2). */
const TURN_ACTIONS = new Set<Intent['type']>(['playCard', 'attack', 'heroPower', 'endTurn']);

/**
 * Translates an intent against `snapshot` (the server's last view). Returns the command, or
 * why it cannot be sent (`gameOver` / `notYourTurn`: the server would ignore it without an
 * answer or refuse it, §2.2; `stale`: the card/unit is gone; `invalidTarget`: a target that
 * cannot exist; `invalid`: empty chat). Game rules (mana, Taunt, board space…) are NOT
 * pre-checked here — the interaction layer does that for feedback and the server decides.
 */
export function translateIntent(intent: Intent, snapshot: GameSnapshot): IntentTranslation {
  const me = snapshot.players.self;
  if (TURN_ACTIONS.has(intent.type)) {
    if (snapshot.result) return fail('gameOver');
    if (snapshot.activeSide !== 'self') return fail('notYourTurn');
  }
  switch (intent.type) {
    case 'playCard': {
      const cardIndex = me.hand.findIndex((c) => c.instanceId !== null && c.instanceId === intent.cardId);
      if (cardIndex === -1) return fail('stale');
      const card = me.hand[cardIndex];
      const isUnit = !isHiddenCard(card) && card.type === 'unit';
      let destinationIndex: number | null = null;
      if (isUnit && typeof intent.position === 'number' && Number.isFinite(intent.position)) {
        // The board may have shrunk since the player aimed; clamp into 0..length (inclusive).
        destinationIndex = Math.max(0, Math.min(Math.trunc(intent.position), Math.min(me.board.length, BOARD_LIMIT)));
      }
      if (intent.target && !targetExists(intent.target, snapshot)) return fail('stale');
      return ok({
        name: 'playCard',
        payload: { cardIndex, destinationIndex, ...(intent.target ? { target: wireTarget(intent.target) } : {}) },
      });
    }
    case 'attack': {
      const attackerIndex = me.board.findIndex((u) => u.instanceId === intent.attackerId);
      if (attackerIndex === -1) return fail('stale');
      if (intent.target.side !== 'opponent') return fail('invalidTarget');
      if (intent.target.kind === 'hero') return ok({ name: 'attack', payload: { attackerIndex, targetIndex: null, isHeroTarget: true } });
      const targetId = intent.target.id;
      const targetIndex = snapshot.players.opponent.board.findIndex((u) => u.instanceId === targetId);
      if (targetIndex === -1) return fail('stale');
      return ok({ name: 'attack', payload: { attackerIndex, targetIndex, isHeroTarget: false } });
    }
    case 'heroPower':
      if (intent.target && !targetExists(intent.target, snapshot)) return fail('stale');
      return ok({ name: 'useHeroAbility', payload: intent.target ? { target: wireTarget(intent.target) } : undefined });
    case 'endTurn':
      return ok({ name: 'endTurn', payload: undefined });
    case 'surrender':
      return ok({ name: 'surrender', payload: undefined });
    case 'chat': {
      const message = intent.text.trim().slice(0, CHAT_MAX_LENGTH);
      if (!message) return fail('invalid');
      return ok({ name: 'chatMessage', payload: { message } });
    }
    case 'emote':
      return ok({ name: 'emote', payload: { emote: WIRE_EMOTES[intent.emote] } });
  }
}

/**
 * Adds the request id (agreed contract, A2: echoed as `replyTo` / in `replies`) to an intent
 * command. Payload-less commands get `{ requestId }` (b2c036a reads no payload for them).
 */
export function withRequestId(command: WireCommand, requestId: number): WireCommand {
  switch (command.name) {
    case 'playCard':
    case 'attack':
      return { name: command.name, payload: { ...command.payload, requestId } } as WireCommand;
    case 'useHeroAbility':
      return { name: 'useHeroAbility', payload: { ...(command.payload ?? {}), requestId } };
    case 'endTurn':
    case 'surrender':
      return { name: command.name, payload: { requestId } };
    case 'emote':
      return { name: 'emote', payload: { ...command.payload, requestId } };
    default:
      return command;
  }
}

/** Kept for the scaffold's callers: the command, or null when it cannot be sent. */
export function intentToWire(intent: Intent, snapshot: GameSnapshot): WireCommand | null {
  const result = translateIntent(intent, snapshot);
  return result.ok ? result.command : null;
}

function targetExists(target: TargetRef, snapshot: GameSnapshot): boolean {
  if (target.kind === 'hero') return true;
  return snapshot.players[target.side].board.some((u) => u.instanceId === target.id);
}
