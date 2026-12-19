import { describe, expect, it } from 'vitest';
import type { Intent } from '../../domain/intents';
import { wireHandCard, wireState, wireUnit } from '../testing/wire';
import { snapshotFromWire } from './toDomain';
import { CHAT_MAX_LENGTH, translateIntent, wireTarget, withRequestId } from './toWire';

const me = { mine: 'mine00000001', minion: 'minion000001', spell: 'spell0000001', enemy: 'enemy0000001' };

function snapshot(opts: { current?: 0 | 1; over?: boolean } = {}) {
  return snapshotFromWire(
    wireState({
      current: opts.current ?? 0,
      extra: opts.over ? { gameOver: true, winner: 0, gameOverReason: 'heroDefeated' } : {},
      self: {
        hand: [wireHandCard({ instanceId: me.spell }), wireHandCard({ instanceId: me.minion, type: 'unit', name: 'Earth Golem', attack: 4, health: 8 })],
        field: [wireUnit({ instanceId: me.mine })],
      },
      opponent: { field: [wireUnit({ instanceId: 'other0000001' }), wireUnit({ instanceId: me.enemy })] },
    }),
  );
}

const intent = <T extends Intent>(i: T) => i;

describe('intents → wire commands', () => {
  it('addresses cards and units by their index in the last view', () => {
    const s = snapshot();
    expect(translateIntent(intent({ type: 'playCard', intentId: 'i1', cardId: me.minion, handIndex: 0, position: 9 }), s)).toEqual({
      ok: true,
      command: { name: 'playCard', payload: { cardIndex: 1, destinationIndex: 1 } },
    });
    expect(translateIntent(intent({ type: 'playCard', intentId: 'i2', cardId: me.spell, handIndex: 1, position: 0 }), s)).toEqual({
      ok: true,
      command: { name: 'playCard', payload: { cardIndex: 0, destinationIndex: null } },
    });
    expect(translateIntent(intent({ type: 'attack', intentId: 'i3', attackerId: me.mine, target: { kind: 'unit', side: 'opponent', id: me.enemy } }), s)).toEqual({
      ok: true,
      command: { name: 'attack', payload: { attackerIndex: 0, targetIndex: 1, isHeroTarget: false } },
    });
    expect(translateIntent(intent({ type: 'attack', intentId: 'i4', attackerId: me.mine, target: { kind: 'hero', side: 'opponent' } }), s)).toEqual({
      ok: true,
      command: { name: 'attack', payload: { attackerIndex: 0, targetIndex: null, isHeroTarget: true } },
    });
  });

  it('sends targets in the exact §9 shape', () => {
    const s = snapshot();
    const result = translateIntent(intent({ type: 'playCard', intentId: 'i', cardId: me.spell, handIndex: 0, target: { kind: 'unit', side: 'opponent', id: me.enemy } }), s);
    expect(result).toEqual({ ok: true, command: { name: 'playCard', payload: { cardIndex: 0, destinationIndex: null, target: { kind: 'unit', owner: 'opponent', instanceId: me.enemy } } } });
    expect(wireTarget({ kind: 'hero', side: 'self' })).toEqual({ kind: 'hero', owner: 'self' });
    expect(translateIntent(intent({ type: 'heroPower', intentId: 'h', target: { kind: 'hero', side: 'self' } }), s)).toEqual({
      ok: true,
      command: { name: 'useHeroAbility', payload: { target: { kind: 'hero', owner: 'self' } } },
    });
    expect(translateIntent(intent({ type: 'heroPower', intentId: 'h2' }), s)).toEqual({ ok: true, command: { name: 'useHeroAbility', payload: undefined } });
  });

  it('refuses what cannot be sent', () => {
    const s = snapshot();
    expect(translateIntent(intent({ type: 'playCard', intentId: 'x', cardId: 'gone00000001', handIndex: 0 }), s)).toEqual({ ok: false, code: 'stale' });
    expect(translateIntent(intent({ type: 'attack', intentId: 'x', attackerId: me.mine, target: { kind: 'unit', side: 'self', id: me.mine } }), s)).toEqual({ ok: false, code: 'invalidTarget' });
    expect(translateIntent(intent({ type: 'attack', intentId: 'x', attackerId: me.mine, target: { kind: 'unit', side: 'opponent', id: 'gone00000001' } }), s)).toEqual({ ok: false, code: 'stale' });
    expect(translateIntent(intent({ type: 'playCard', intentId: 'x', cardId: me.spell, handIndex: 0, target: { kind: 'unit', side: 'opponent', id: 'gone00000001' } }), s)).toEqual({ ok: false, code: 'stale' });
    expect(translateIntent(intent({ type: 'chat', intentId: 'x', text: '   ' }), s)).toEqual({ ok: false, code: 'invalid' });
  });

  it('does not send turn actions out of turn or after the end (the server would stay silent, §2.2)', () => {
    const theirs = snapshot({ current: 1 });
    expect(translateIntent(intent({ type: 'endTurn', intentId: 'e' }), theirs)).toEqual({ ok: false, code: 'notYourTurn' });
    expect(translateIntent(intent({ type: 'heroPower', intentId: 'h' }), theirs)).toEqual({ ok: false, code: 'notYourTurn' });
    expect(translateIntent(intent({ type: 'chat', intentId: 'c', text: 'hi' }), theirs).ok).toBe(true);
    expect(translateIntent(intent({ type: 'surrender', intentId: 's' }), theirs).ok).toBe(true);
    const over = snapshot({ over: true });
    expect(translateIntent(intent({ type: 'attack', intentId: 'a', attackerId: me.mine, target: { kind: 'hero', side: 'opponent' } }), over)).toEqual({ ok: false, code: 'gameOver' });
  });

  it('trims and caps chat', () => {
    const long = 'x'.repeat(CHAT_MAX_LENGTH + 50);
    expect(translateIntent(intent({ type: 'chat', intentId: 'c', text: `  ${long}  ` }), snapshot())).toEqual({ ok: true, command: { name: 'chatMessage', payload: { message: 'x'.repeat(CHAT_MAX_LENGTH) } } });
  });

  it('adds the request id to every answered command (A2)', () => {
    expect(withRequestId({ name: 'playCard', payload: { cardIndex: 0, destinationIndex: null } }, 5)).toEqual({ name: 'playCard', payload: { cardIndex: 0, destinationIndex: null, requestId: 5 } });
    expect(withRequestId({ name: 'useHeroAbility', payload: undefined }, 6)).toEqual({ name: 'useHeroAbility', payload: { requestId: 6 } });
    expect(withRequestId({ name: 'endTurn', payload: undefined }, 7)).toEqual({ name: 'endTurn', payload: { requestId: 7 } });
    expect(withRequestId({ name: 'chatMessage', payload: { message: 'hi' } }, 8)).toEqual({ name: 'chatMessage', payload: { message: 'hi' } });
  });
});
