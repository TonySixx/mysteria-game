// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { HandCard } from '../../../domain/cards';
import { createHero, createPlayer, createSnapshot, type GameSnapshot, type UnitState } from '../../../domain/snapshot';
import type { Feedback, InteractionState } from '../../../match/interaction/machine';
import type { Notice } from '../../../match/store/matchStore';
import {
  compactValues,
  costSlots,
  counterText,
  handCardCost,
  heldOf,
  isManaNotice,
  manaRefusalOf,
  MANA_SLOTS,
  previewCost,
  refusalSlots,
  slotKind,
  slotView,
  type ManaValues,
} from './manaState';

const values = (mana: number, maxMana: number, pendingOverload = 0, pendingBonusMana = 0): ManaValues => ({ mana, maxMana, pendingOverload, pendingBonusMana });
const kinds = (v: ManaValues) => slotView(v).kind.join(' ');
const indices = (flags: boolean[]) => flags.flatMap((on, i) => (on ? [i] : []));
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

const card = (instanceId: string, type: 'unit' | 'spell', manaCost: number, extra: Partial<HandCard> = {}): HandCard =>
  ({ instanceId, name: instanceId, type, rarity: 'common', manaCost, effect: '', image: instanceId, ...extra }) as HandCard;
const spellBreaker = { instanceId: 'breaker', card: { name: 'Spell Breaker' } } as unknown as UnitState;

function snap(mana: number, hand: HandCard[] = [], opts: { heroCost?: number; breakers?: number; result?: boolean } = {}): GameSnapshot {
  return createSnapshot({
    players: {
      self: createPlayer('self', { mana, maxMana: 10, hand, hero: createHero({ ability: { name: 'Fireblast', description: '', cost: opts.heroCost ?? 2, usedThisTurn: false } }) }),
      opponent: createPlayer('opponent', { board: Array.from({ length: opts.breakers ?? 0 }, () => spellBreaker) }),
    },
    result: opts.result ? ({ winner: 'self', reason: 'heroDied' } as unknown as GameSnapshot['result']) : null,
  });
}

const HAND = [card('bolt', 'spell', 2), card('nova', 'spell', 4), card('dragon', 'unit', 9), { instanceId: 'secret', hidden: true } as HandCard];

describe('socket kinds (state -> what each of the ten sockets shows)', () => {
  it('lights the spendable crystals from the left and darkens the spent ones', () => {
    expect(kinds(values(7, 10))).toBe('filled filled filled filled filled filled filled spent spent spent');
    expect(kinds(values(3, 5))).toBe('filled filled filled spent spent empty empty empty empty empty');
    expect(kinds(values(0, 0))).toBe(Array(MANA_SLOTS).fill('empty').join(' '));
    expect(kinds(values(10, 10))).toBe(Array(MANA_SLOTS).fill('filled').join(' '));
  });

  it('shows temporary mana above maxMana as bonus crystals (The Coin, Mana Fusion)', () => {
    expect(kinds(values(8, 7))).toBe('filled filled filled filled filled filled filled bonus empty empty');
    expect(kinds(values(1, 0))).toBe('bonus empty empty empty empty empty empty empty empty empty');
  });

  it('clamps out-of-range numbers to the ten sockets', () => {
    expect(kinds(values(15, 12))).toBe(Array(MANA_SLOTS).fill('filled').join(' '));
    expect(slotKind(values(Number.NaN, -3), 0)).toBe('empty');
    expect(slotKind(values(2.9, 4), 2)).toBe('spent');
  });

  it('locks the sockets the pending overload eats next turn', () => {
    // 3/6, Overload 2: next turn 7 crystals, refilled, 2 locked from the top.
    expect(indices(slotView(values(3, 6, 2)).locked)).toEqual([5, 6]);
    // Overload larger than the next turn's mana locks everything the turn brings.
    expect(indices(slotView(values(2, 2, 5)).locked)).toEqual([0, 1, 2]);
    expect(indices(slotView(values(10, 10, 3)).locked)).toEqual([7, 8, 9]);
    expect(indices(slotView(values(4, 4)).locked)).toEqual([]);
  });

  it('marks the sockets bonus mana fills next turn, capped at ten', () => {
    expect(indices(slotView(values(5, 5, 0, 2)).promised)).toEqual([6, 7]);
    expect(indices(slotView(values(9, 9, 0, 2)).promised)).toEqual([]);
    // Overload is taken off the top, after the bonus: the promised socket is also locked.
    const both = slotView(values(5, 5, 1, 2));
    expect(indices(both.promised)).toEqual([6, 7]);
    expect(indices(both.locked)).toEqual([7]);
  });
});

describe('compact plate (one crystal and the counter)', () => {
  it('lights its crystal while any mana is left and keeps it dark once all is spent', () => {
    expect(slotKind(compactValues(values(7, 10)), 0)).toBe('filled');
    expect(slotKind(compactValues(values(0, 10)), 0)).toBe('spent');
    expect(slotKind(compactValues(values(0, 0)), 0)).toBe('empty');
    expect(slotKind(compactValues(values(1, 0)), 0)).toBe('bonus');
  });

  it('carries the lock rune on its crystal while an overload is pending', () => {
    expect(slotView(compactValues(values(3, 6, 1))).locked[0]).toBe(true);
    expect(slotView(compactValues(values(3, 6))).locked[0]).toBe(false);
  });

  it('prints spendable / owned', () => {
    expect(counterText(values(7, 10))).toBe('7/10');
    expect(counterText(values(8, 7))).toBe('8/7');
    expect(counterText(values(Number.NaN, 3))).toBe('0/3');
  });
});

describe('cost -> sockets (preview and refusal)', () => {
  it('spends the rightmost lit crystals', () => {
    expect(costSlots(7, 3)).toEqual({ spend: [4, 5, 6], missing: [] });
    expect(costSlots(7, 7)).toEqual({ spend: range(0, 7), missing: [] });
  });

  it('marks what an unaffordable cost is missing, never past ten', () => {
    expect(costSlots(4, 9)).toEqual({ spend: [], missing: range(4, 9) });
    expect(costSlots(4, 14)).toEqual({ spend: [], missing: range(4, 10) });
    expect(costSlots(0, 1)).toEqual({ spend: [], missing: [0] });
  });

  it('touches nothing for free or unknown costs', () => {
    for (const cost of [0, null, undefined, Number.NaN, -2]) expect(costSlots(5, cost)).toEqual({ spend: [], missing: [] });
  });

  it('flashes the missing sockets on a refusal, or the next socket when the cost is unknown', () => {
    expect(refusalSlots(4, 9)).toEqual(range(4, 9));
    expect(refusalSlots(4, null)).toEqual([4]);
    // A stale refusal whose cost fits again still points at the next socket.
    expect(refusalSlots(4, 2)).toEqual([4]);
    expect(refusalSlots(10, null)).toEqual([]);
  });
});

describe('what the player is about to pay for', () => {
  it('reads a hand card cost with the Spell Breaker tax on spells', () => {
    expect(handCardCost(snap(5, HAND), 'nova')).toBe(4);
    expect(handCardCost(snap(5, HAND, { breakers: 2 }), 'nova')).toBe(6);
    expect(handCardCost(snap(5, HAND, { breakers: 2 }), 'dragon')).toBe(9);
    // The server already taxed it when it sends the base cost.
    expect(handCardCost(snap(5, [card('taxed', 'spell', 5, { baseManaCost: 4 })], { breakers: 1 }), 'taxed')).toBe(5);
  });

  it('has no cost for hidden, unknown or missing cards', () => {
    expect(handCardCost(snap(5, HAND), 'secret')).toBeNull();
    expect(handCardCost(snap(5, HAND), 'gone')).toBeNull();
    expect(handCardCost(snap(5, HAND), null)).toBeNull();
  });

  it('follows the interaction machine: held card, armed power, action in flight', () => {
    const at = (state: unknown) => heldOf(state as InteractionState);
    expect(at({ mode: 'idle' })).toBeNull();
    expect(at({ mode: 'card', cardId: 'nova' })).toEqual({ kind: 'card', cardId: 'nova' });
    expect(at({ mode: 'heroPower', targets: [], hoverTarget: null })).toEqual({ kind: 'heroPower' });
    expect(at({ mode: 'pending', intent: { type: 'playCard', cardId: 'bolt' } })).toEqual({ kind: 'card', cardId: 'bolt' });
    expect(at({ mode: 'pending', intent: { type: 'heroPower' } })).toEqual({ kind: 'heroPower' });
    expect(at({ mode: 'pending', intent: { type: 'attack', attackerId: 'u1' } })).toBeNull();
    expect(at({ mode: 'attack', attackerId: 'u1' })).toBeNull();
  });

  it('previews the held card or power first, then the lifted hand card, on the own turn only', () => {
    const s = snap(5, HAND, { heroCost: 3 });
    expect(previewCost({ snapshot: s, myTurn: true, held: null, hoveredHand: 'nova' })).toBe(4);
    expect(previewCost({ snapshot: s, myTurn: true, held: { kind: 'card', cardId: 'bolt' }, hoveredHand: 'nova' })).toBe(2);
    expect(previewCost({ snapshot: s, myTurn: true, held: { kind: 'heroPower' }, hoveredHand: 'nova' })).toBe(3);
    expect(previewCost({ snapshot: s, myTurn: true, held: null, hoveredHand: null })).toBeNull();
    expect(previewCost({ snapshot: s, myTurn: false, held: { kind: 'card', cardId: 'bolt' }, hoveredHand: null })).toBeNull();
    expect(previewCost({ snapshot: snap(5, HAND, { result: true }), myTurn: true, held: null, hoveredHand: 'nova' })).toBeNull();
  });
});

describe('refusals for lack of mana', () => {
  const s = snap(3, HAND, { heroCost: 2 });
  const refusal = (feedback: Feedback | null, snapshot = s) => manaRefusalOf(feedback, snapshot);

  it('catches the client pre-check with the cost of what was refused', () => {
    expect(refusal({ kind: 'blocked', reason: 'notEnoughMana', on: { kind: 'hand', id: 'dragon' } })).toEqual({ cost: 9 });
    expect(refusal({ kind: 'blocked', reason: 'notEnoughMana', on: { kind: 'hero', side: 'self' } })).toEqual({ cost: 2 });
    expect(refusal({ kind: 'blocked', reason: 'notEnoughMana' })).toEqual({ cost: null });
  });

  it('catches hint refusals only when the cost is above the spendable mana', () => {
    expect(refusal({ kind: 'blocked', reason: 'unplayable', on: { kind: 'hand', id: 'nova' } })).toEqual({ cost: 4 });
    expect(refusal({ kind: 'blocked', reason: 'unplayable', on: { kind: 'hand', id: 'bolt' } })).toBeNull();
    expect(refusal({ kind: 'blocked', reason: 'unavailable', on: { kind: 'hero', side: 'self' } }, snap(1, HAND, { heroCost: 2 }))).toEqual({ cost: 2 });
    expect(refusal({ kind: 'blocked', reason: 'unavailable', on: { kind: 'hero', side: 'self' } })).toBeNull();
  });

  it('catches server refusals and dropped queued actions with the mana code', () => {
    expect(refusal({ kind: 'bounce', intent: 'playCard', code: 'NOT_ENOUGH_MANA', message: null, cardId: 'nova' })).toEqual({ cost: 4 });
    expect(refusal({ kind: 'bounce', intent: 'playCard', code: 'notEnoughMana', message: null })).toEqual({ cost: null });
    expect(refusal({ kind: 'bounce', intent: 'heroPower', code: 'NOT_ENOUGH_MANA', message: null })).toEqual({ cost: 2 });
  });

  it('ignores every other feedback', () => {
    const others: Feedback[] = [
      { kind: 'blocked', reason: 'boardFull', on: { kind: 'hand', id: 'dragon' } },
      { kind: 'blocked', reason: 'notYourTurn', on: { kind: 'hand', id: 'dragon' } },
      { kind: 'bounce', intent: 'playCard', code: 'BOARD_FULL', message: null, cardId: 'dragon' },
      { kind: 'invalidTarget' },
      { kind: 'queued', intent: 'playCard' },
      { kind: 'cancelled' },
      // In flight when the link dropped: not a refusal.
      { kind: 'unconfirmed', intent: 'playCard', cardId: 'dragon' },
    ];
    for (const f of others) expect(refusal(f)).toBeNull();
    expect(refusal(null)).toBeNull();
  });

  it('recognises the server notice that says not enough mana', () => {
    const notice = (code?: string, reason?: string): Notice => ({ id: 1, kind: 'rejected', text: 'Not enough mana', code: code as Notice['code'], reason: reason as Notice['reason'], at: 0 });
    expect(isManaNotice(notice('NOT_ENOUGH_MANA'))).toBe(true);
    expect(isManaNotice(notice('UNKNOWN', 'notEnoughMana'))).toBe(true);
    expect(isManaNotice(notice('BOARD_FULL'))).toBe(false);
    expect(isManaNotice(notice(undefined, 'unconfirmed'))).toBe(false);
    expect(isManaNotice(notice())).toBe(false);
  });
});
