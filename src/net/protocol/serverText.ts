/**
 * Server texts → rejection codes and English display text.
 *
 * The server refuses moves in three ways (PROTOCOL §2, server review fixes): an `error`
 * message (string), a `gameState` without new events whose `notification` explains why, or a
 * `gameState` without events and without a reason (strict request validation). A few of its
 * texts are still Czech; the 2.0 UI is English (PARITY 76, B3), so they are translated here.
 * Unknown texts keep their wording and get no specific code.
 */
import { REJECTION_MESSAGES, type RejectionCode } from '../rejections';

interface TextRule {
  pattern: RegExp;
  code: RejectionCode;
  /** Replacement text (translation); omitted = keep the server's English wording. */
  english?: string;
}

const RULES: readonly TextRule[] = [
  { pattern: /^nejste na tahu/i, code: 'notYourTurn', english: REJECTION_MESSAGES.notYourTurn },
  { pattern: /not your turn/i, code: 'notYourTurn' },
  { pattern: /costs \d+ more due to enemy spell breaker/i, code: 'notEnoughMana' },
  { pattern: /not enough mana/i, code: 'notEnoughMana' },
  { pattern: /field is full|no space on the field/i, code: 'boardFull' },
  { pattern: /ability already used/i, code: 'heroPowerUsed' },
  { pattern: /již v tomto kole útočila/i, code: 'alreadyAttacked', english: REJECTION_MESSAGES.alreadyAttacked },
  { pattern: /already attacked/i, code: 'alreadyAttacked' },
  { pattern: /frozen unit cannot attack/i, code: 'frozen' },
  { pattern: /taunt/i, code: 'mustAttackTaunt' },
  { pattern: /no enemy minions/i, code: 'noValidTarget' },
  { pattern: /already have this secret/i, code: 'secretActive' },
  { pattern: /does not exist/i, code: 'stale' },
  { pattern: /^unauthorized$/i, code: 'invalid', english: 'You are not allowed to do that.' },
  { pattern: /^nepodařilo se spojit hráče/i, code: 'invalid', english: 'Could not match the players. Please search again.' },
];

export interface ServerText {
  code: RejectionCode | null;
  message: string;
}

/** Classifies a server text. Never returns HTML: the text is shown as is (plain text). */
export function readServerText(text: string): ServerText {
  const trimmed = text.trim();
  for (const rule of RULES) {
    if (rule.pattern.test(trimmed)) return { code: rule.code, message: rule.english ?? trimmed };
  }
  return { code: null, message: trimmed };
}

/** True when a notification text means "your move was refused" (not an informational toast). */
export function isRejectionText(text: string): boolean {
  return readServerText(text).code !== null;
}
