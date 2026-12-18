import { describe, expect, it } from 'vitest';
import { heroRef, unitRef } from '../../domain/entities';
import type { GameSnapshot } from '../../domain/snapshot';
import { createPlayer, createSnapshot } from '../../domain/snapshot';
import { devCard, devUnit } from '../../dev/scripts/scriptBuilder';
import { unitFromCard } from '../../domain/reducer';
import { IDLE, PENDING_TIMEOUT_MS, highlightedTargets, interact, type InteractionContext, type InteractionState } from './machine';

const recruit = devCard('Recruit', 'recruit', { cost: 2, attack: 2, health: 2 });
const bolt = devCard('Arcane Bolt', 'arcaneBolt', { cost: 1 });
const pricey = devCard('Big Spell', 'bigSpell', { cost: 9 });
const mine = devUnit('Knight', 'knight', 3, 3);
const guard = devUnit('Guard', 'guard', 1, 5, { taunt: true });
const imp = devUnit('Imp', 'imp', 1, 1);

function snapshot(partial: Partial<GameSnapshot> = {}): GameSnapshot {
  return createSnapshot({
    activeSide: 'self',
    players: {
      self: createPlayer('self', { mana: 5, maxMana: 5, hand: [recruit, bolt, pricey], board: [unitFromCard(mine)] }),
      opponent: createPlayer('opponent', { board: [unitFromCard(guard), unitFromCard(imp)] }),
    },
    ...partial,
  });
}

const ctx = (over: Partial<InteractionContext> = {}): InteractionContext => ({ snapshot: snapshot(), locked: false, now: 1000, ...over });

function run(inputs: Parameters<typeof interact>[1][], context = ctx(), start: InteractionState = IDLE) {
  let state = start;
  const out = [];
  for (const input of inputs) {
    const r = interact(state, input, context);
    state = r.state;
    out.push(r);
  }
  return { state, out, last: out[out.length - 1] };
}

describe('interaction machine', () => {
  it('drags a unit card onto the board at the chosen slot', () => {
    const { last, state } = run([
      { type: 'pressHandCard', cardId: recruit.instanceId },
      { type: 'move', overBoard: true, slot: 0, over: null },
      { type: 'release', overBoard: true, slot: 0, over: null, dragged: true },
    ]);
    expect(last.intent).toMatchObject({ type: 'playCard', cardId: recruit.instanceId, handIndex: 0, position: 0 });
    expect(state.mode).toBe('pending');
  });

  it('tap-tap plays a card (touch path)', () => {
    const { out, last } = run([
      { type: 'pressHandCard', cardId: bolt.instanceId },
      { type: 'release', overBoard: false, slot: null, over: null, dragged: false },
      { type: 'tap', overBoard: true, slot: null, over: null },
    ]);
    expect(out[1].state).toMatchObject({ mode: 'card', armed: true });
    expect(last.intent).toMatchObject({ type: 'playCard', cardId: bolt.instanceId });
  });

  it('releasing outside the board cancels and sends nothing', () => {
    const { last } = run([
      { type: 'pressHandCard', cardId: recruit.instanceId },
      { type: 'release', overBoard: false, slot: null, over: null, dragged: true },
    ]);
    expect(last.intent).toBeUndefined();
    expect(last.state).toBe(IDLE);
    expect(last.feedback).toEqual({ kind: 'cancelled' });
  });

  it('refuses unaffordable cards, the opponent turn and locked input with feedback', () => {
    expect(run([{ type: 'pressHandCard', cardId: pricey.instanceId }]).last.feedback).toMatchObject({ kind: 'blocked', reason: 'notEnoughMana' });
    expect(run([{ type: 'pressHandCard', cardId: bolt.instanceId }], ctx({ snapshot: snapshot({ activeSide: 'opponent' }) })).last.feedback).toMatchObject({
      reason: 'notYourTurn',
    });
    expect(run([{ type: 'endTurn' }], ctx({ locked: true })).last.feedback).toMatchObject({ reason: 'locked' });
  });

  it('attacks must respect Taunt; invalid target gives feedback', () => {
    const start = run([{ type: 'pressUnit', id: mine.instanceId, side: 'self' }]);
    expect(highlightedTargets(start.state)).toEqual([unitRef('opponent', guard.instanceId)]);
    const wrong = interact(start.state, { type: 'release', overBoard: false, slot: null, over: heroRef('opponent'), dragged: true }, ctx());
    expect(wrong.intent).toBeUndefined();
    expect(wrong.feedback).toMatchObject({ kind: 'invalidTarget' });
    const right = interact(start.state, { type: 'release', overBoard: false, slot: null, over: unitRef('opponent', guard.instanceId), dragged: true }, ctx());
    expect(right.intent).toMatchObject({ type: 'attack', attackerId: mine.instanceId, target: { kind: 'unit', id: guard.instanceId } });
  });

  it('pending intents resolve, bounce on rejection and time out', () => {
    const played = run([
      { type: 'pressHandCard', cardId: bolt.instanceId },
      { type: 'release', overBoard: true, slot: null, over: null, dragged: true },
    ]);
    const intentId = played.last.intent?.intentId ?? '';
    expect(interact(played.state, { type: 'pressHandCard', cardId: recruit.instanceId }, ctx()).feedback).toMatchObject({ reason: 'pending' });
    expect(interact(played.state, { type: 'resolved', intentId }, ctx()).state).toBe(IDLE);
    expect(interact(played.state, { type: 'rejected', intentId }, ctx()).feedback).toEqual({ kind: 'bounce', cardId: bolt.instanceId });
    const late = interact(played.state, { type: 'pressHandCard', cardId: recruit.instanceId }, ctx({ now: 1000 + PENDING_TIMEOUT_MS + 1 }));
    expect(late.state.mode).toBe('card');
  });

  it('surrender is always available until the game is over', () => {
    expect(run([{ type: 'surrender' }], ctx({ locked: true, snapshot: snapshot({ activeSide: 'opponent' }) })).last.intent).toMatchObject({ type: 'surrender' });
    expect(run([{ type: 'surrender' }], ctx({ snapshot: snapshot({ result: { winner: 'self', reason: 'heroDefeated' } }) })).last.intent).toBeUndefined();
  });

  it('untargeted hero power fires immediately; Esc cancels aiming', () => {
    expect(run([{ type: 'pressHeroPower' }]).last.intent).toMatchObject({ type: 'heroPower' });
    const aiming = run([{ type: 'pressUnit', id: mine.instanceId, side: 'self' }, { type: 'cancel' }]);
    expect(aiming.state).toBe(IDLE);
  });
});
