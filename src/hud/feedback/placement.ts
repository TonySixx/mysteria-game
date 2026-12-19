import { entityKey } from '../../domain/entities';
import type { RejectionCode } from '../../domain/intents';
import type { Pointable } from '../../match/interaction/machine';
import type { Tracked } from '../projection/tracker';

/**
 * Where a refusal is said (owner: "every action shown on the table"): next to what it is about —
 * the mana and the hand by the own hero, "not your turn" by the End Turn crystal, a unit's
 * problem at the unit — never in the middle of the screen when there is a better place.
 * `null` = the table centre line (no better place).
 */
export type Placement = Tracked | null;

/** Codes (server) and block reasons (client) share the same places. */
const BY_CODE: Readonly<Record<string, Placement>> = {
  // The pill ends just left of the crystal (right-aligned to this point: TableToasts.module.css).
  NOT_YOUR_TURN: { key: 'prop:endTurn', dx: -150, dy: 0 },
  notYourTurn: { key: 'prop:endTurn', dx: -150, dy: 0 },
  NOT_ENOUGH_MANA: { key: 'hero:self', lift: 0.3, dx: 360, dy: -150 },
  notEnoughMana: { key: 'hero:self', lift: 0.3, dx: 360, dy: -150 },
  BOARD_FULL: { key: 'hero:self', lift: 0.3, dx: 0, dy: -190 },
  boardFull: { key: 'hero:self', lift: 0.3, dx: 0, dy: -190 },
  SECRET_ALREADY_ACTIVE: { key: 'hero:self', lift: 0.3, dx: -360, dy: -150 },
  ABILITY_ALREADY_USED: { key: 'heroPower:self', lift: 0.3, dx: 0, dy: -110 },
  alreadyUsed: { key: 'heroPower:self', lift: 0.3, dx: 0, dy: -110 },
  unavailable: { key: 'heroPower:self', lift: 0.3, dx: 0, dy: -110 },
  GAME_OVER: null,
};

/** Placement of a refusal: at the piece it is about when known, else by its code. */
export function placementFor(code: RejectionCode | string | undefined, on?: Pointable | null): Placement {
  if (on && on.kind !== 'hand') return { key: entityKey(on), lift: 0.4, dx: 0, dy: -95 };
  if (code && code in BY_CODE) return BY_CODE[code];
  return null;
}
