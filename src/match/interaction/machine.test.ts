import { describe, expect, it } from 'vitest';
import { heroRef, unitRef, type TargetRef } from '../../domain/entities';
import type { GameSnapshot, Targeting } from '../../domain/snapshot';
import { createPlayer, createSnapshot } from '../../domain/snapshot';
import { devCard, devUnit } from '../../dev/scripts/scriptBuilder';
import { unitFromCard } from '../../domain/reducer';
import { IDLE, highlightedTargets, interact, revalidate, type InteractionContext, type InteractionInput, type InteractionState } from './machine';

const recruit = devCard('Recruit', 'recruit', { cost: 2, attack: 2, health: 2 });
const bolt = devCard('Arcane Bolt', 'arcaneBolt', { cost: 1 });
const pricey = devCard('Big Spell', 'bigSpell', { cost: 9 });
const fireball = devCard('Fireball', 'fireball', { cost: 4 });
const healer = devCard('Healing Sentinel', 'healingSentinel', { cost: 3, attack: 2, health: 3 });
const mine = devUnit('Knight', 'knight', 3, 3);
const guard = devUnit('Guard', 'guard', 1, 5, { taunt: true });
const imp = devUnit('Imp', 'imp', 1, 1);

const chosen = (validTargets: TargetRef[]): Targeting => ({ mode: 'chosen', required: true, validTargets });
const enemies = [unitRef('opponent', guard.instanceId), unitRef('opponent', imp.instanceId), heroRef('opponent')];

function snapshot(partial: Partial<GameSnapshot> = {}): GameSnapshot {
  return createSnapshot({
    activeSide: 'self',
    players: {
      self: createPlayer('self', { mana: 5, maxMana: 5, hand: [recruit, bolt, pricey, fireball, healer], board: [unitFromCard(mine)] }),
      opponent: createPlayer('opponent', { board: [unitFromCard(guard), unitFromCard(imp)] }),
    },
    hints: {
      targeting: {
        [fireball.instanceId]: chosen(enemies),
        [healer.instanceId]: chosen([heroRef('self'), unitRef('self', mine.instanceId)]),
      },
    },
    ...partial,
  });
}

const ctx = (over: Partial<InteractionContext> = {}): InteractionContext => ({ snapshot: snapshot(), locked: false, now: 1000, ...over });

function run(inputs: InteractionInput[], context = ctx(), start: InteractionState = IDLE) {
  let state = start;
  const out = [];
  for (const input of inputs) {
    const r = interact(state, input, context);
    state = r.state;
    out.push(r);
  }
  return { state, out, last: out[out.length - 1] };
}

const press = (cardId: string): InteractionInput => ({ type: 'pressHandCard', cardId });
const releaseOn = (over: TargetRef | null, overBoard = true, slot: number | null = null): InteractionInput => ({ type: 'release', overBoard, slot, over, dragged: true });

describe('interaction machine', () => {
  it('drags a unit card onto the board at the chosen slot', () => {
    const { last, state } = run([press(recruit.instanceId), { type: 'move', overBoard: true, slot: 0, over: null }, releaseOn(null, true, 0)]);
    expect(last.intent).toMatchObject({ type: 'playCard', cardId: recruit.instanceId, handIndex: 0, position: 0 });
    expect(state).toMatchObject({ mode: 'pending', queued: false });
  });

  it('tap-tap plays a card (touch path)', () => {
    const { out, last } = run([press(bolt.instanceId), { type: 'release', overBoard: false, slot: null, over: null, dragged: false }, { type: 'tap', overBoard: true, slot: null, over: null }]);
    expect(out[1].state).toMatchObject({ mode: 'card', armed: true, phase: 'place' });
    expect(last.intent).toMatchObject({ type: 'playCard', cardId: bolt.instanceId });
  });

  it('releasing outside the board cancels and sends nothing', () => {
    const { last } = run([press(recruit.instanceId), releaseOn(null, false)]);
    expect(last.intent).toBeUndefined();
    expect(last.state).toBe(IDLE);
    expect(last.feedback).toEqual({ kind: 'cancelled' });
  });

  it('refuses unaffordable cards and the opponent turn with feedback', () => {
    expect(run([press(pricey.instanceId)]).last.feedback).toMatchObject({ kind: 'blocked', reason: 'notEnoughMana', on: { kind: 'hand', id: pricey.instanceId } });
    expect(run([press(bolt.instanceId)], ctx({ snapshot: snapshot({ activeSide: 'opponent' }) })).last.feedback).toMatchObject({ reason: 'notYourTurn' });
    expect(run([{ type: 'endTurn' }], ctx({ snapshot: snapshot({ activeSide: 'opponent' }) })).last.feedback).toMatchObject({ reason: 'notYourTurn' });
  });

  it('a targeted spell aims from the start and casts on a valid target only', () => {
    const held = run([press(fireball.instanceId)]);
    expect(held.state).toMatchObject({ mode: 'card', phase: 'aim', aims: true });
    expect(highlightedTargets(held.state)).toEqual(enemies);
    const miss = interact(held.state, releaseOn(unitRef('self', mine.instanceId)), ctx());
    expect(miss).toMatchObject({ state: IDLE, feedback: { kind: 'invalidTarget' } });
    const hit = interact(held.state, releaseOn(heroRef('opponent')), ctx());
    expect(hit.intent).toMatchObject({ type: 'playCard', cardId: fireball.instanceId, target: heroRef('opponent') });
    expect(hit.intent).not.toHaveProperty('position');
  });

  it('a spell with chosen targeting and no valid target cannot be played', () => {
    const s = snapshot({ hints: { targeting: { [fireball.instanceId]: chosen([]) } } });
    expect(run([press(fireball.instanceId)], ctx({ snapshot: s })).last.feedback).toMatchObject({ kind: 'blocked', reason: 'noValidTarget' });
  });

  it('a battlecry unit is placed on a slot, then aims from it: one playCard{position,target}', () => {
    const placed = run([press(healer.instanceId), { type: 'move', overBoard: true, slot: 1, over: null }, releaseOn(null, true, 1)]);
    expect(placed.last.intent).toBeUndefined();
    expect(placed.state).toMatchObject({ mode: 'card', phase: 'aim', position: 1, cardType: 'unit' });
    // A tap on an invalid target keeps the unit on its slot, still aiming.
    const wrong = interact(placed.state, { type: 'pressUnit', id: guard.instanceId, side: 'opponent' }, ctx());
    expect(wrong.state).toMatchObject({ mode: 'card', phase: 'aim', position: 1 });
    expect(wrong.feedback).toMatchObject({ kind: 'invalidTarget' });
    // Touch: tap the target.
    const done = interact(placed.state, { type: 'pressHero', side: 'self' }, ctx());
    expect(done.intent).toMatchObject({ type: 'playCard', cardId: healer.instanceId, position: 1, target: heroRef('self') });
    // Cancel returns the card.
    expect(interact(placed.state, { type: 'cancel' }, ctx())).toMatchObject({ state: IDLE, feedback: { kind: 'cancelled' } });
  });

  it('a battlecry with no valid target is skipped: the unit is played at once', () => {
    const s = snapshot({ hints: { targeting: { [healer.instanceId]: chosen([]) } } });
    const { last } = run([press(healer.instanceId), releaseOn(null, true, 0)], ctx({ snapshot: s }));
    expect(last.intent).toMatchObject({ type: 'playCard', cardId: healer.instanceId, position: 0 });
    expect(last.intent).not.toHaveProperty('target');
  });

  it('keyboard: cycle targets and confirm', () => {
    const held = run([press(fireball.instanceId), { type: 'cycleTarget', direction: 1 }, { type: 'cycleTarget', direction: 1 }]);
    expect(held.state).toMatchObject({ hoverTarget: enemies[1] });
    const back = interact(held.state, { type: 'cycleTarget', direction: -1 }, ctx());
    expect(back.state).toMatchObject({ hoverTarget: enemies[0] });
    expect(interact(held.state, { type: 'confirm' }, ctx()).intent).toMatchObject({ type: 'playCard', target: enemies[1] });
    // Confirm on a placed unit card plays it at the end of the board.
    expect(run([press(recruit.instanceId), { type: 'confirm' }]).last.intent).toMatchObject({ type: 'playCard', position: 1 });
  });

  it('attacks must respect Taunt; tap-tap and pressUnit complete them', () => {
    const start = run([{ type: 'pressUnit', id: mine.instanceId, side: 'self' }]);
    expect(highlightedTargets(start.state)).toEqual([unitRef('opponent', guard.instanceId)]);
    const wrong = interact(start.state, releaseOn(heroRef('opponent'), false), ctx());
    expect(wrong.intent).toBeUndefined();
    expect(wrong.feedback).toMatchObject({ kind: 'invalidTarget' });
    const right = interact(start.state, { type: 'pressUnit', id: guard.instanceId, side: 'opponent' }, ctx());
    expect(right.intent).toMatchObject({ type: 'attack', attackerId: mine.instanceId, target: { kind: 'unit', id: guard.instanceId } });
  });

  it('a unit that cannot attack is refused (server attackReady wins)', () => {
    const s = snapshot();
    s.players.self.board[0] = { ...s.players.self.board[0], attackReady: false };
    expect(run([{ type: 'pressUnit', id: mine.instanceId, side: 'self' }], ctx({ snapshot: s })).last.feedback).toMatchObject({ kind: 'blocked', reason: 'cannotAttack' });
  });

  describe('End Turn from every mode', () => {
    const heroPowerAiming = snapshot({ hints: { heroPowerTargeting: chosen([heroRef('opponent')]) } });
    const modes: Array<[string, InteractionInput[], GameSnapshot?]> = [
      ['idle', []],
      ['holding a unit card', [press(recruit.instanceId)]],
      ['tap-armed spell', [press(bolt.instanceId), { type: 'release', overBoard: false, slot: null, over: null, dragged: false }]],
      ['aiming a spell', [press(fireball.instanceId)]],
      ['aiming a placed battlecry', [press(healer.instanceId), releaseOn(null, true, 0)]],
      ['attack armed', [{ type: 'pressUnit', id: mine.instanceId, side: 'self' }]],
      ['aiming the hero power', [{ type: 'pressHeroPower' }], heroPowerAiming],
    ];

    it.each(modes)('%s: drops what is held and ends the turn in one transition', (name, inputs, s) => {
      const context = ctx(s ? { snapshot: s } : {});
      const before = run(inputs, context);
      if (name !== 'idle') expect(before.state.mode).not.toBe('idle');
      const r = interact(before.state, { type: 'endTurn' }, context);
      expect(r.intent).toMatchObject({ type: 'endTurn' });
      expect(r.state).toMatchObject({ mode: 'pending', queued: false });
      if (name === 'idle') expect(r.feedback).toBeUndefined();
      else expect(r.feedback).toEqual({ kind: 'cancelled' });
    });

    it.each(modes)('%s while locked: queued, nothing sent yet', (_name, inputs, s) => {
      const before = run(inputs, ctx(s ? { snapshot: s } : {}));
      const r = interact(before.state, { type: 'endTurn' }, ctx({ locked: true, ...(s ? { snapshot: s } : {}) }));
      expect(r.intent).toBeUndefined();
      expect(r.state).toMatchObject({ mode: 'pending', queued: true, intent: { type: 'endTurn' } });
      expect(r.feedback).toEqual({ kind: 'queued', intent: 'endTurn' });
    });

    it('on the opponent turn or after the game: blocked with the reason', () => {
      const held = run([press(recruit.instanceId)]).state;
      expect(interact(held, { type: 'endTurn' }, ctx({ snapshot: snapshot({ activeSide: 'opponent' }) }))).toMatchObject({ state: IDLE, feedback: { kind: 'blocked', reason: 'notYourTurn' } });
      expect(interact(IDLE, { type: 'endTurn' }, ctx({ snapshot: snapshot({ result: { winner: 'self', reason: 'surrender' } }) })).feedback).toMatchObject({ reason: 'gameOver' });
    });
  });

  it('while locked, a completed action is queued instead of sent', () => {
    const { last, state } = run([press(recruit.instanceId), releaseOn(null, true, 0)], ctx({ locked: true }));
    expect(last.intent).toBeUndefined();
    expect(last.feedback).toEqual({ kind: 'queued', intent: 'playCard' });
    expect(state).toMatchObject({ mode: 'pending', queued: true });
    // Cancelling a queued action takes the card back.
    expect(interact(state, { type: 'cancel' }, ctx())).toMatchObject({ state: IDLE, feedback: { kind: 'bounce', cardId: recruit.instanceId } });
    // An invalid queued action is dropped with its reason.
    const id = state.mode === 'pending' ? state.intent.intentId : '';
    expect(interact(state, { type: 'dropQueued', intentId: id, reason: 'notEnoughMana' }, ctx()).feedback).toMatchObject({ kind: 'bounce', code: 'notEnoughMana' });
  });

  it('pending intents resolve, bounce on rejection with the server code, and time out', () => {
    const played = run([press(bolt.instanceId), releaseOn(null)]);
    const intentId = played.last.intent?.intentId ?? '';
    expect(interact(played.state, press(recruit.instanceId), ctx()).feedback).toMatchObject({ reason: 'pending' });
    expect(interact(played.state, { type: 'endTurn' }, ctx()).feedback).toMatchObject({ reason: 'pending' });
    expect(interact(played.state, { type: 'resolved', intentId }, ctx()).state).toBe(IDLE);
    expect(interact(played.state, { type: 'rejected', intentId, code: 'NOT_ENOUGH_MANA', message: 'Not enough mana' }, ctx()).feedback).toEqual({
      kind: 'bounce',
      intent: 'playCard',
      code: 'NOT_ENOUGH_MANA',
      message: 'Not enough mana',
      cardId: bolt.instanceId,
    });
    expect(interact(played.state, { type: 'rejected', intentId: 'other' }, ctx()).state).toBe(played.state);
    expect(interact(played.state, { type: 'timeout', intentId }, ctx()).feedback).toMatchObject({ kind: 'bounce', code: 'TIMEOUT' });
  });

  it('a move in flight when the link dropped leaves quietly (unconfirmed), never as a refusal', () => {
    const played = run([press(bolt.instanceId), releaseOn(null)]);
    const intentId = played.last.intent?.intentId ?? '';
    expect(interact(played.state, { type: 'unconfirmed', intentId }, ctx())).toEqual({ state: IDLE, feedback: { kind: 'unconfirmed', intent: 'playCard', cardId: bolt.instanceId } });
    expect(interact(played.state, { type: 'unconfirmed', intentId: 'other' }, ctx()).state).toBe(played.state);
    // A queued action was never sent: nothing to confirm.
    const queued = run([press(recruit.instanceId), releaseOn(null, true, 0)], ctx({ locked: true }));
    const queuedId = queued.state.mode === 'pending' ? queued.state.intent.intentId : '';
    expect(interact(queued.state, { type: 'unconfirmed', intentId: queuedId }, ctx()).state).toBe(queued.state);
  });

  it('surrender is always available until the game is over', () => {
    expect(run([{ type: 'surrender' }], ctx({ locked: true, snapshot: snapshot({ activeSide: 'opponent' }) })).last.intent).toMatchObject({ type: 'surrender' });
    expect(run([{ type: 'surrender' }], ctx({ snapshot: snapshot({ result: { winner: 'self', reason: 'heroDefeated' } }) })).last.intent).toBeUndefined();
  });

  it('untargeted hero power fires immediately; targeted aims; Esc cancels aiming', () => {
    expect(run([{ type: 'pressHeroPower' }]).last.intent).toMatchObject({ type: 'heroPower' });
    const s = snapshot({ hints: { heroPowerTargeting: chosen([heroRef('opponent')]) } });
    const aiming = run([{ type: 'pressHeroPower' }], ctx({ snapshot: s }));
    expect(aiming.state).toMatchObject({ mode: 'heroPower' });
    expect(interact(aiming.state, { type: 'pressHero', side: 'opponent' }, ctx({ snapshot: s })).intent).toMatchObject({ type: 'heroPower', target: heroRef('opponent') });
    expect(run([{ type: 'pressUnit', id: mine.instanceId, side: 'self' }, { type: 'cancel' }]).state).toBe(IDLE);
  });

  it('hurry and inspect never change the interaction state', () => {
    const held = run([press(recruit.instanceId)]);
    expect(interact(held.state, { type: 'hurry', on: true }, ctx()).state).toBe(held.state);
    expect(interact(held.state, { type: 'inspect', target: { kind: 'hand', id: bolt.instanceId } }, ctx()).state).toBe(held.state);
  });

  describe('held gestures against a newer authoritative snapshot (review M4)', () => {
    const theirTurn = () => snapshot({ activeSide: 'opponent' });
    const held: Array<[string, InteractionInput[]]> = [
      ['a unit card', [press(recruit.instanceId)]],
      ['an aimed spell', [press(fireball.instanceId)]],
      ['an armed attack', [{ type: 'pressUnit', id: mine.instanceId, side: 'self' }]],
    ];

    it.each(held)('completing %s after the turn passed sends nothing', (_name, inputs) => {
      const state = run(inputs).state;
      const r = interact(state, { type: 'pressUnit', id: guard.instanceId, side: 'opponent' }, ctx({ snapshot: theirTurn() }));
      expect(r.intent).toBeUndefined();
      expect(r.state).toBe(IDLE);
      expect(r.feedback).toMatchObject({ kind: 'blocked', reason: 'notYourTurn' });
    });

    it.each(held)('revalidate cancels %s when the turn passes or the game ends', (_name, inputs) => {
      const state = run(inputs).state;
      expect(revalidate(state, ctx({ snapshot: theirTurn() }))).toMatchObject({ state: IDLE, feedback: { kind: 'blocked', reason: 'notYourTurn' } });
      expect(revalidate(state, ctx({ snapshot: snapshot({ result: { winner: 'opponent', reason: 'heroDefeated' } }) }))).toMatchObject({ state: IDLE, feedback: { kind: 'blocked', reason: 'gameOver' } });
    });

    it('revalidate keeps an unchanged gesture as the same object and refreshes changed targets', () => {
      const aiming = run([press(fireball.instanceId)]).state;
      expect(revalidate(aiming, ctx()).state).toBe(aiming);
      const fewer = snapshot({ hints: { targeting: { [fireball.instanceId]: chosen([heroRef('opponent')]) } } });
      expect(revalidate(aiming, ctx({ snapshot: fewer })).state).toMatchObject({ mode: 'card', targets: [heroRef('opponent')] });
    });

    it('a card that became unaffordable or left the hand is cancelled; a used hero power too', () => {
      const holding = run([press(recruit.instanceId)]).state;
      const poor = snapshot();
      const broke = { ...poor, players: { ...poor.players, self: { ...poor.players.self, mana: 0 } } };
      expect(revalidate(holding, ctx({ snapshot: broke })).feedback).toMatchObject({ kind: 'blocked', reason: 'notEnoughMana' });
      const gone = { ...poor, players: { ...poor.players, self: { ...poor.players.self, hand: [] } } };
      expect(revalidate(holding, ctx({ snapshot: gone })).state).toBe(IDLE);
      const aimingPower = run([{ type: 'pressHeroPower' }], ctx({ snapshot: snapshot({ hints: { heroPowerTargeting: chosen([heroRef('opponent')]) } }) })).state;
      expect(aimingPower.mode).toBe('heroPower');
      const used = snapshot({ hints: { heroPowerTargeting: chosen([heroRef('opponent')]) } });
      used.players.self.hero.ability.usedThisTurn = true;
      expect(revalidate(aimingPower, ctx({ snapshot: used })).feedback).toMatchObject({ kind: 'blocked', reason: 'alreadyUsed' });
    });
  });

  describe('no input is silently ignored (review L9)', () => {
    it('cancel while a sent intent is pending says it cannot be taken back', () => {
      const pending = run([{ type: 'endTurn' }]).state;
      expect(interact(pending, { type: 'cancel' }, ctx())).toMatchObject({ state: pending, feedback: { kind: 'blocked', reason: 'pending' } });
    });

    it('confirm without a hot target, and cycling with nothing to cycle, give feedback', () => {
      const aiming = run([press(fireball.instanceId)]).state;
      expect(interact(aiming, { type: 'confirm' }, ctx()).feedback).toEqual({ kind: 'invalidTarget' });
      const attack = run([{ type: 'pressUnit', id: mine.instanceId, side: 'self' }]).state;
      expect(interact(attack, { type: 'confirm' }, ctx()).feedback).toEqual({ kind: 'invalidTarget' });
      const spell = run([press(bolt.instanceId)]).state;
      expect(interact(spell, { type: 'cycleTarget', direction: 1 }, ctx()).feedback).toEqual({ kind: 'invalidTarget' });
    });

    it('cycleTarget moves the insertion slot of a unit being placed', () => {
      const r = run([press(recruit.instanceId), { type: 'cycleTarget', direction: 1 }, { type: 'cycleTarget', direction: 1 }, { type: 'cycleTarget', direction: 1 }]);
      expect(r.out.map((x) => (x.state.mode === 'card' ? x.state.slot : null))).toEqual([null, 0, 1, 1]);
      expect(interact(r.state, { type: 'confirm' }, ctx()).intent).toMatchObject({ type: 'playCard', position: 1 });
    });
  });

  describe('server targeting details (PROTOCOL §9)', () => {
    it('a battlecry whose target is optional (required: false) may be played without one', () => {
      const optional = snapshot({ hints: { targeting: { [healer.instanceId]: { mode: 'chosen', required: false, validTargets: [heroRef('self')] } } } });
      const c = ctx({ snapshot: optional });
      const placed = run([press(healer.instanceId), releaseOn(null, true, 0)], c);
      expect(placed.state).toMatchObject({ mode: 'card', phase: 'aim', position: 0 });
      expect(interact(placed.state, { type: 'confirm' }, c).intent).toMatchObject({ type: 'playCard', cardId: healer.instanceId, position: 0 });
      expect(interact(placed.state, { type: 'confirm' }, c).intent).not.toHaveProperty('target');
    });

    it('a required target cannot be skipped', () => {
      const placed = run([press(healer.instanceId), releaseOn(null, true, 0)]);
      const r = interact(placed.state, { type: 'confirm' }, ctx());
      expect(r.intent).toBeUndefined();
      expect(r.feedback).toEqual({ kind: 'invalidTarget' });
    });

    it('the insertion slot is clamped to the board', () => {
      const r = run([press(recruit.instanceId), releaseOn(null, true, 9)]);
      expect(r.last.intent).toMatchObject({ type: 'playCard', position: 1 });
    });
  });
});
