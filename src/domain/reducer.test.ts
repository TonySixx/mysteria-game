import { describe, expect, it } from 'vitest';
import { devCard, devUnit, withBoard } from '../dev/scripts/scriptBuilder';
import { diffSnapshots } from './compare';
import { heroRef, unitRef } from './entities';
import { makeEvent } from './events';
import { applyEvent, applyEvents } from './reducer';
import { createSnapshot } from './snapshot';

describe('applyEvent', () => {
  it('never mutates its input', () => {
    const s = createSnapshot();
    const frozen = JSON.stringify(s);
    applyEvent(s, makeEvent('damage', 1, { target: heroRef('self'), amount: 3, health: 27, lethal: false, source: null }));
    expect(JSON.stringify(s)).toBe(frozen);
  });

  it('draws into the given hand index and plays out of the hand', () => {
    const fireball = devCard('Fireball', 'fireball', { cost: 4 });
    const coin = devCard('The Coin', 'coinImage', { cost: 0 });
    let s = createSnapshot();
    s = applyEvent(s, makeEvent('cardDrawn', 1, { side: 'self', card: coin, handIndex: 0, deckSize: 20, source: null }));
    s = applyEvent(s, makeEvent('cardDrawn', 2, { side: 'self', card: fireball, handIndex: 0, deckSize: 19, source: null }));
    expect(s.players.self.hand.map((c) => c.instanceId)).toEqual([fireball.instanceId, coin.instanceId]);
    expect(s.players.self.deckSize).toBe(19);
    s = applyEvent(s, makeEvent('cardPlayed', 3, { side: 'self', card: fireball, handIndex: 0, cost: 4, extraCost: 0 }));
    expect(s.players.self.hand.map((c) => c.instanceId)).toEqual([coin.instanceId]);
    expect(s.seq).toBe(3);
  });

  it('summons at a position, damages, pops shields and removes the dead', () => {
    const a = devUnit('A', 'fireDragon', 2, 2);
    const b = devUnit('B', 'earthGolem', 3, 3, { divineShield: true });
    let s = withBoard(createSnapshot(), 'self', [a]);
    s = applyEvent(s, makeEvent('unitSummoned', 1, { side: 'self', unit: b, position: 0, reason: 'played', source: null }));
    expect(s.players.self.board.map((u) => u.card.name)).toEqual(['B', 'A']);
    s = applyEvents(s, [
      makeEvent('divineShieldBroken', 2, { unit: unitRef('self', b.instanceId), source: null }),
      makeEvent('damage', 3, { target: unitRef('self', a.instanceId), amount: 5, health: -3, lethal: true, source: null }),
      makeEvent('unitDied', 4, { unit: unitRef('self', a.instanceId), card: a, cause: 'damage' }),
    ]);
    expect(s.players.self.board).toHaveLength(1);
    expect(s.players.self.board[0].divineShield).toBe(false);
  });

  it('moves a unit across the board on a control change', () => {
    const u = devUnit('Stolen', 'shadowAssassin', 4, 2);
    let s = withBoard(createSnapshot(), 'opponent', [u]);
    s = applyEvent(
      s,
      makeEvent('controlChanged', 1, {
        unit: unitRef('self', u.instanceId),
        from: 'opponent',
        to: 'self',
        position: 0,
        temporary: true,
        reason: 'phantomMirage',
        source: null,
      }),
    );
    expect(s.players.opponent.board).toHaveLength(0);
    expect(s.players.self.board[0].instanceId).toBe(u.instanceId);
  });

  it('starts a turn: active side, ability reset, attacks reset for that side only', () => {
    const u = devUnit('U', 'fireDragon', 1, 1);
    let s = withBoard(createSnapshot({ activeSide: 'opponent' }), 'self', [u]);
    s = { ...s, players: { ...s.players, self: { ...s.players.self, board: [{ ...s.players.self.board[0], attacksMade: 1 }] } } };
    s = applyEvent(s, makeEvent('turnStarted', 1, { side: 'self', turn: 4 }));
    expect(s.activeSide).toBe('self');
    expect(s.turn).toBe(4);
    expect(s.players.self.board[0].attacksMade).toBe(0);
  });

  it('records the result on game over', () => {
    const s = applyEvent(createSnapshot(), makeEvent('gameOver', 1, { winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' }));
    expect(s.result).toEqual({ winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' });
  });
});

describe('diffSnapshots', () => {
  it('reports visible differences only', () => {
    const a = createSnapshot();
    expect(diffSnapshots(a, { ...a, hints: { heroPower: { usable: false } } })).toEqual([]);
    const b = applyEvent(a, makeEvent('damage', 1, { target: heroRef('opponent'), amount: 2, health: 28, lethal: false, source: null }));
    expect(diffSnapshots(a, b)).toEqual(['opponent.hero.health 30 != 28']);
  });
});
