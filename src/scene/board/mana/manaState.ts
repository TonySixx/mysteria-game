/**
 * Mana state → what each of the ten sockets shows (pure, unit-tested). Only the states the game
 * has (domain `PlayerState`): `mana` (spendable now, may exceed `maxMana` after The Coin, Mana
 * Fusion or bonus mana), `maxMana` (crystals owned), `pendingOverload` (crystals locked next turn)
 * and `pendingBonusMana` (extra mana next turn). Spending always takes the rightmost lit crystals.
 */
import { isHiddenCard } from '../../../domain/cards';
import { MAX_MANA } from '../../../domain/constants';
import { effectiveCost } from '../../../domain/rules/targets';
import type { GameSnapshot } from '../../../domain/snapshot';
import type { BlockReason, Feedback, InteractionState } from '../../../match/interaction/machine';
import type { Notice } from '../../../match/store/matchStore';

export const MANA_SLOTS = MAX_MANA;

/**
 * - `empty`: socket without a crystal (not owned yet);
 * - `spent`: owned crystal already used this turn (dark);
 * - `filled`: owned crystal ready to spend (lit);
 * - `bonus`: temporary mana above `maxMana` (lit, gold-edged), gone at the end of the turn.
 */
export type SlotKind = 'empty' | 'spent' | 'filled' | 'bonus';

export interface ManaValues {
  mana: number;
  maxMana: number;
  pendingOverload: number;
  pendingBonusMana: number;
}

export interface SlotView {
  kind: SlotKind[];
  /** Socket carries a lock rune: overload keeps it locked next turn. */
  locked: boolean[];
  /** Socket fills with bonus mana next turn (Mana Benefactor). */
  promised: boolean[];
}

const clampSlots = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.min(MANA_SLOTS, Math.floor(n))) : 0);

/** Kind of socket `i` (0 = leftmost). */
export function slotKind(values: Pick<ManaValues, 'mana' | 'maxMana'>, i: number): SlotKind {
  const mana = clampSlots(values.mana);
  const max = clampSlots(values.maxMana);
  if (i < Math.min(mana, max)) return 'filled';
  if (i < mana) return 'bonus';
  if (i < max) return 'spent';
  return 'empty';
}

export function slotView(values: ManaValues): SlotView {
  // Next turn (server turn start): one more crystal (up to 10), refilled, the bonus mana on top
  // (capped at 10), then the overload taken off the top.
  const nextMax = Math.min(MANA_SLOTS, clampSlots(values.maxMana) + 1);
  const nextTotal = Math.min(MANA_SLOTS, nextMax + clampSlots(values.pendingBonusMana));
  const nextMana = Math.max(0, nextTotal - clampSlots(values.pendingOverload));
  const kind: SlotKind[] = [];
  const locked: boolean[] = [];
  const promised: boolean[] = [];
  for (let i = 0; i < MANA_SLOTS; i += 1) {
    kind.push(slotKind(values, i));
    // Every point of mana the overload will eat next turn: owned crystals or promised bonus.
    locked.push(i >= nextMana && i < nextTotal);
    promised.push(i >= nextMax && i < nextTotal);
  }
  return { kind, locked, promised };
}

/**
 * The compact plate's single socket: lit while any mana is left (gold-edged when it is only
 * temporary mana), dark once everything owned is spent, empty before the first crystal; it carries
 * the lock rune while an overload is pending. The counter beside it gives the numbers.
 */
export function compactValues(values: ManaValues): ManaValues {
  const mana = Math.min(1, clampSlots(values.mana));
  const maxMana = Math.min(1, clampSlots(values.maxMana));
  // slotView puts the lock on socket 0 when the overload eats everything the next turn brings.
  return { mana, maxMana, pendingOverload: clampSlots(values.pendingOverload) > 0 ? MANA_SLOTS : 0, pendingBonusMana: 0 };
}

/** The counter text: spendable / owned (battlefield.png "7/10"). */
export function counterText(values: Pick<ManaValues, 'mana' | 'maxMana'>): string {
  const fmt = (n: number) => String(Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
  return `${fmt(values.mana)}/${fmt(values.maxMana)}`;
}

export interface CostSlots {
  /** Lit crystals that paying `cost` would spend (the rightmost ones). */
  spend: number[];
  /** Sockets the cost reaches beyond the spendable mana (not affordable). */
  missing: number[];
}

/** Which sockets a cost touches: what it would spend, and what is missing when it is too dear. */
export function costSlots(mana: number, cost: number | null | undefined): CostSlots {
  const have = clampSlots(mana);
  const need = cost === null || cost === undefined || !Number.isFinite(cost) ? 0 : Math.max(0, Math.floor(cost));
  const spend: number[] = [];
  const missing: number[] = [];
  if (need <= 0) return { spend, missing };
  if (need <= have) {
    for (let i = have - need; i < have; i += 1) spend.push(i);
    return { spend, missing };
  }
  for (let i = have; i < Math.min(MANA_SLOTS, need); i += 1) missing.push(i);
  return { spend, missing };
}

/**
 * Sockets that flash red when a play is refused for lack of mana: from the spendable mana up to
 * the cost (at least the next socket when the cost is unknown).
 */
export function refusalSlots(mana: number, cost: number | null): number[] {
  const have = clampSlots(mana);
  const missing = costSlots(have, cost).missing;
  if (missing.length > 0) return missing;
  return have < MANA_SLOTS ? [have] : [];
}

/** Effective cost of an own hand card in the snapshot (Spell Breaker tax included), or null. */
export function handCardCost(snapshot: GameSnapshot, cardId: string | null | undefined): number | null {
  if (!cardId) return null;
  const card = snapshot.players.self.hand.find((c) => c.instanceId === cardId);
  if (!card || isHiddenCard(card) || !Number.isFinite(card.manaCost)) return null;
  return effectiveCost(card, snapshot);
}

/** What the player is about to pay for, as the board shows it. */
export interface PreviewInput {
  snapshot: GameSnapshot;
  myTurn: boolean;
  /** Interaction machine: a held card, an armed hero power, or nothing. */
  held: { kind: 'card'; cardId: string } | { kind: 'heroPower' } | null;
  /** Hand card lifted under the pointer / touch (board UI store). */
  hoveredHand: string | null;
}

/**
 * What the interaction machine holds: a card being placed / aimed, an armed hero power, or an
 * action sent and waiting for the server (its crystals keep pulsing until the spend arrives).
 */
export function heldOf(interaction: InteractionState): PreviewInput['held'] {
  switch (interaction.mode) {
    case 'card':
      return { kind: 'card', cardId: interaction.cardId };
    case 'heroPower':
      return { kind: 'heroPower' };
    case 'pending':
      if (interaction.intent.type === 'playCard') return { kind: 'card', cardId: interaction.intent.cardId };
      if (interaction.intent.type === 'heroPower') return { kind: 'heroPower' };
      return null;
    default:
      return null;
  }
}

/** Cost the bar previews (crystals that would be spent pulse), or null. Own turn only. */
export function previewCost({ snapshot, myTurn, held, hoveredHand }: PreviewInput): number | null {
  if (!myTurn || snapshot.result) return null;
  if (held?.kind === 'heroPower') return snapshot.players.self.hero.ability.cost;
  if (held?.kind === 'card') return handCardCost(snapshot, held.cardId);
  return handCardCost(snapshot, hoveredHand);
}

const MANA_CODES: ReadonlySet<string> = new Set(['NOT_ENOUGH_MANA', 'notEnoughMana']);
/** Refusals the hints give for a card / power the player cannot pay (`playable: false`). */
const UNPAYABLE: ReadonlySet<BlockReason> = new Set(['unplayable', 'unavailable']);

/** A refused play for lack of mana: what it would have cost (null = unknown). */
export interface ManaRefusal {
  cost: number | null;
}

/**
 * Was this new interaction feedback a play refused for lack of mana? Client pre-check
 * (`blocked notEnoughMana`), a server refusal / dropped queued action (`bounce` with the mana
 * code), or a hint refusal (`unplayable` / `unavailable`) of a card or power that costs more than
 * the spendable mana. Reads the AUTHORITATIVE snapshot (what the player could pay).
 */
export function manaRefusalOf(feedback: Feedback | null | undefined, snapshot: GameSnapshot): ManaRefusal | null {
  if (!feedback) return null;
  const mana = snapshot.players.self.mana;
  const heroCost = snapshot.players.self.hero.ability.cost;
  if (feedback.kind === 'blocked') {
    const on = feedback.on;
    // The machine points a hero-power refusal at the own hero.
    const cost = on?.kind === 'hand' ? handCardCost(snapshot, on.id) : on?.kind === 'hero' && on.side === 'self' ? heroCost : null;
    if (feedback.reason === 'notEnoughMana') return { cost };
    if (UNPAYABLE.has(feedback.reason) && cost !== null && cost > mana) return { cost };
    return null;
  }
  if (feedback.kind === 'bounce') {
    if (!MANA_CODES.has(feedback.code)) return null;
    if (feedback.intent === 'heroPower') return { cost: heroCost };
    return { cost: feedback.cardId ? handCardCost(snapshot, feedback.cardId) : null };
  }
  return null;
}

/**
 * A server notice that says "not enough mana" (no intent attached: cost unknown), by its code or
 * the connection's reason.
 */
export function isManaNotice(notice: Notice): boolean {
  return (notice.code !== undefined && MANA_CODES.has(notice.code)) || notice.reason === 'notEnoughMana';
}
