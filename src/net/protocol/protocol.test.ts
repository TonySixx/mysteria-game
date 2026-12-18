import { describe, expect, it, vi } from 'vitest';
import { Director } from '../../match/director/Director';
import { DEFAULT_BEAT_RULES } from '../../match/presenters';
import type { MatchMessage } from '../GameConnection';
import { SocketGameConnection, type WireSocket } from './SocketGameConnection';
import { eventToDomain, messagesFromGameState, snapshotFromWire } from './toDomain';
import { intentToWire } from './toWire';
import type { WireEvent, WireGameState, WireUnit } from './wire';

// Fixtures shaped like mysteria-server game/playerView.js + game/events.js output (2026-12-18).
const dragon: WireUnit = {
  id: 12,
  instanceId: 'u_dragon_001',
  name: 'Fire Dragon',
  type: 'unit',
  manaCost: 7,
  attack: 6,
  health: 7,
  maxHealth: 7,
  effect: 'Taunt',
  image: 'fireDragon',
  rarity: 'Legendary',
  hasTaunt: true,
  hasDivineShield: false,
  frozen: false,
  canAttack: true,
  hasAttacked: false,
};

const knight: WireUnit = {
  id: 30,
  instanceId: 'u_knight_002',
  name: 'Shield Knight',
  type: 'unit',
  manaCost: 3,
  attack: 2,
  health: 3,
  maxHealth: 3,
  effect: 'Divine Shield',
  image: 'shieldKnight',
  rarity: 'rare',
  hasDivineShield: true,
  canAttack: true,
};

function gameState(partial: Partial<WireGameState> = {}): WireGameState {
  return {
    gameId: 'g1',
    currentPlayer: 1,
    turnNumber: 7,
    gameOver: false,
    winner: null,
    gameOverReason: null,
    surrenderedBy: null,
    playerIndex: 1,
    eventSeq: 0,
    events: [],
    player: {
      hero: { id: 1, name: 'Fire Mage', health: 24, maxHealth: 30, hasUsedAbility: false, abilityName: 'Fireblast', abilityCost: 2, image: 'mage' },
      hand: [
        { id: 5, instanceId: 'c_fireball_01', name: 'Fireball', type: 'spell', manaCost: 4, effect: 'Deal 6 damage', image: 'fireball', rarity: 'rare' },
      ],
      field: [dragon],
      deck: 17,
      mana: 7,
      maxMana: 7,
      overloadedMana: 1,
      nextTurnExtraMana: 0,
      username: 'alice',
      secrets: [],
    },
    opponent: {
      hero: { id: 5, name: 'Warrior', health: 18, maxHealth: 30, hasUsedAbility: true, image: 'warrior' },
      hand: [{ id: 'x81', instanceId: 'c_hidden_77', type: 'unknown', isHidden: true, name: 'Hidden Card', manaCost: 0 }],
      field: [knight],
      deckSize: 15,
      mana: 2,
      maxMana: 6,
      username: 'bob',
      secrets: [{ id: 's_1', instanceId: 's_1', type: 'secret', isRevealed: false, triggerType: null, name: 'Secret', image: 'secretCard' }],
    },
    notification: null,
    combatLogMessages: [],
    ...partial,
  };
}

describe('protocol: wire → domain', () => {
  it('maps a gameState snapshot from the viewer seat', () => {
    const s = snapshotFromWire(gameState());
    expect(s.activeSide).toBe('self');
    expect(s.turn).toBe(7);
    expect(s.players.self.username).toBe('alice');
    expect(s.players.self.pendingOverload).toBe(1);
    expect(s.players.self.deckSize).toBe(17);
    expect(s.players.opponent.deckSize).toBe(15);
    expect(s.players.self.board[0]).toMatchObject({ instanceId: 'u_dragon_001', taunt: true, attack: 6, sleeping: false });
    expect(s.players.self.board[0].card.rarity).toBe('legendary');
    expect(s.players.opponent.board[0].divineShield).toBe(true);
    expect(s.players.opponent.hand[0]).toEqual({ instanceId: 'c_hidden_77', hidden: true });
    expect(s.players.opponent.secrets[0]).toEqual({ instanceId: 's_1', card: null });
    expect(s.players.opponent.hero.ability.usedThisTurn).toBe(true);
    expect(s.result).toBeNull();
  });

  it('maps game over with surrender relative to the viewer', () => {
    const s = snapshotFromWire(gameState({ gameOver: true, winner: 0, gameOverReason: 'surrender', surrenderedBy: 'self' }));
    expect(s.result).toEqual({ winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' });
  });

  it('maps events and their entity references', () => {
    const damage = eventToDomain({
      seq: 4,
      type: 'damage',
      target: { kind: 'unit', instanceId: 'u_knight_002', owner: 'opponent' },
      amount: 6,
      health: -3,
      lethal: true,
      source: { kind: 'card', instanceId: 'c_fireball_01', owner: 'self' },
    });
    expect(damage).toEqual({
      type: 'damage',
      seq: 4,
      target: { kind: 'unit', side: 'opponent', id: 'u_knight_002' },
      amount: 6,
      health: -3,
      lethal: true,
      source: { kind: 'card', side: 'self', id: 'c_fireball_01' },
    });
    const turn = eventToDomain({ seq: 9, type: 'turnStarted', player: 'opponent', turnNumber: 8 });
    expect(turn).toEqual({ type: 'turnStarted', seq: 9, side: 'opponent', turn: 8 });
    const over = eventToDomain({ seq: 10, type: 'gameOver', winner: 'self', reason: 'heroDefeated', surrenderedBy: null });
    expect(over).toEqual({ type: 'gameOver', seq: 10, winner: 'self', reason: 'heroDefeated', surrenderedBy: null });
    const swap = eventToDomain({
      seq: 11,
      type: 'heroHealthSwapped',
      heroes: [
        { hero: { kind: 'hero', owner: 'self' }, health: 18, previousHealth: 24 },
        { hero: { kind: 'hero', owner: 'opponent' }, health: 24, previousHealth: 18 },
      ],
      source: { kind: 'card', instanceId: 'c9', owner: 'self' },
    });
    expect(swap).toMatchObject({ heroes: [{ side: 'self', health: 18 }, { side: 'opponent', health: 24 }] });
  });

  it('turns unknown or malformed events into `unknown` instead of throwing', () => {
    expect(eventToDomain({ seq: 3, type: 'confetti' }).type).toBe('unknown');
    const bad = eventToDomain({ seq: 4, type: 'damage', target: { kind: 'unit', owner: 'nobody' } });
    expect(bad).toMatchObject({ type: 'unknown', wireType: 'damage', seq: 4 });
  });

  it('hidden draws stay hidden', () => {
    const e = eventToDomain({ seq: 2, type: 'cardDrawn', player: 'opponent', card: { instanceId: 'c1', hidden: true }, handIndex: 3, deckSize: 20, source: null });
    expect(e).toMatchObject({ type: 'cardDrawn', side: 'opponent', card: { instanceId: 'c1', hidden: true } });
  });
});

describe('protocol: gameState → match messages', () => {
  const events: WireEvent[] = [
    { seq: 6, type: 'cardPlayed', player: 'self', card: { instanceId: 'c_fireball_01', name: 'Fireball', type: 'spell', manaCost: 4, effect: 'Deal 6 damage', image: 'fireball', rarity: 'rare' }, handIndex: 0, cost: 4 },
  ];

  it('continuing events become one batch', () => {
    const out = messagesFromGameState(gameState({ eventSeq: 6, events }), 5);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: 'batch', events: [{ type: 'cardPlayed', seq: 6, extraCost: 0 }] });
  });

  it('a gap or a legacy server (no eventSeq) becomes a snapshot', () => {
    expect(messagesFromGameState(gameState({ eventSeq: 9, events: [{ ...events[0], seq: 9 }] }), 5)[0]).toMatchObject({
      type: 'snapshot',
      reason: 'resync',
    });
    expect(messagesFromGameState(gameState({ eventSeq: undefined, events: undefined }), 0)[0]).toMatchObject({ type: 'snapshot', reason: 'join' });
  });

  it('the first message is adopted as is; its events only feed the intro (§10.2)', () => {
    const opening: WireEvent[] = [
      { seq: 1, type: 'gameStarted', firstPlayer: 'self' },
      { seq: 2, type: 'turnStarted', player: 'self', turnNumber: 1 },
    ];
    const out = messagesFromGameState(gameState({ eventSeq: 2, events: opening, turnNumber: 1 }), 0);
    expect(out).toHaveLength(1);
    const join = out[0] as Extract<MatchMessage, { type: 'snapshot' }>;
    expect(join).toMatchObject({ type: 'snapshot', reason: 'join', snapshot: { seq: 2, turn: 1 } });
    expect(join.intro?.map((e) => e.type)).toEqual(['gameStarted', 'turnStarted']);
  });

  it('a reconnect with a valid lastEventSeq continues as a batch; without one it snaps', () => {
    const later: WireEvent[] = [{ seq: 6, type: 'turnEnded', player: 'self' }];
    expect(messagesFromGameState(gameState({ eventSeq: 6, events: later }), 5, true)[0]).toMatchObject({ type: 'batch' });
    expect(messagesFromGameState(gameState({ eventSeq: 6, events: [] }), 0, true)[0]).toMatchObject({ type: 'snapshot', reason: 'reconnect' });
  });

  it('a batch then plays through the real director and settles on the snapshot', () => {
    const base = snapshotFromWire(gameState({ eventSeq: 5 }));
    const desync = vi.fn();
    const director = new Director({ rules: DEFAULT_BEAT_RULES, initial: base, onDesync: desync });
    const next = gameState({
      eventSeq: 7,
      events: [
        { seq: 6, type: 'turnEnded', player: 'self' },
        { seq: 7, type: 'turnStarted', player: 'opponent', turnNumber: 8 },
      ],
      currentPlayer: 0,
      turnNumber: 8,
    });
    const [batch] = messagesFromGameState(next, 5) as [Extract<MatchMessage, { type: 'batch' }>];
    director.ingest(batch.events, batch.snapshot);
    for (let i = 0; i < 200; i++) director.tick(1 / 30);
    expect(director.status.busy).toBe(false);
    expect(director.presented.activeSide).toBe('opponent');
    expect(director.presented.seq).toBe(7);
    expect(desync).not.toHaveBeenCalled();
  });

  it('maps the reserved targeting fields to hints (§9) and leaves them absent otherwise', () => {
    expect(snapshotFromWire(gameState()).hints).toBeUndefined();
    const state = gameState();
    state.player.hand[0].targeting = {
      mode: 'chosen',
      required: true,
      validTargets: [{ kind: 'unit', instanceId: 'u_knight_002', owner: 'opponent' }, { kind: 'hero', owner: 'opponent' }],
    };
    state.player.hero.abilityTargeting = { mode: 'random', required: false, validTargets: [] };
    const hints = snapshotFromWire(state).hints;
    expect(hints?.targeting?.c_fireball_01).toEqual({
      mode: 'chosen',
      required: true,
      validTargets: [{ kind: 'unit', side: 'opponent', id: 'u_knight_002' }, { kind: 'hero', side: 'opponent' }],
    });
    expect(hints?.heroPowerTargeting?.mode).toBe('random');
  });

  it('keeps damage flags', () => {
    const e = eventToDomain({ seq: 3, type: 'damage', target: { kind: 'hero', owner: 'self' }, amount: 2, health: 0, lethal: true, source: null, cause: 'fatigue' });
    expect(e).toMatchObject({ type: 'damage', cause: 'fatigue', lethal: true });
  });

  it('per-player notifications become notices', () => {
    const out = messagesFromGameState(gameState({ notification: { message: 'Already attacked', forPlayer: 1 } }), 0);
    expect(out.find((m) => m.type === 'notice')).toEqual({ type: 'notice', message: 'Already attacked' });
    const other = messagesFromGameState(gameState({ notification: { message: 'Not for you', forPlayer: 0 } }), 0);
    expect(other.find((m) => m.type === 'notice')).toBeUndefined();
  });
});

describe('protocol: intents → wire', () => {
  const snapshot = snapshotFromWire(gameState());

  it('addresses cards and units by their current index', () => {
    expect(intentToWire({ type: 'playCard', intentId: 'i1', cardId: 'c_fireball_01', handIndex: 0, target: { kind: 'unit', side: 'opponent', id: 'u_knight_002' } }, snapshot)).toEqual({
      name: 'playCard',
      payload: { cardIndex: 0, destinationIndex: null, target: { kind: 'unit', owner: 'opponent', instanceId: 'u_knight_002' } },
    });
    expect(intentToWire({ type: 'attack', intentId: 'i2', attackerId: 'u_dragon_001', target: { kind: 'unit', side: 'opponent', id: 'u_knight_002' } }, snapshot)).toEqual({
      name: 'attack',
      payload: { attackerIndex: 0, targetIndex: 0, isHeroTarget: false },
    });
    expect(intentToWire({ type: 'attack', intentId: 'i3', attackerId: 'u_dragon_001', target: { kind: 'hero', side: 'opponent' } }, snapshot)?.payload).toEqual({
      attackerIndex: 0,
      targetIndex: null,
      isHeroTarget: true,
    });
    expect(intentToWire({ type: 'surrender', intentId: 'i4' }, snapshot)).toEqual({ name: 'surrender', payload: undefined });
  });

  it('returns null when the unit is gone', () => {
    expect(intentToWire({ type: 'attack', intentId: 'i5', attackerId: 'nope', target: { kind: 'hero', side: 'opponent' } }, snapshot)).toBeNull();
  });
});

describe('SocketGameConnection', () => {
  function fakeSocket() {
    const handlers = new Map<string, (payload: never) => void>();
    const emitted: Array<[string, unknown]> = [];
    const socket: WireSocket = {
      emit: (event, payload) => emitted.push(payload === undefined ? [event, undefined] : [event, payload]),
      on: (event, handler) => handlers.set(event, handler),
      off: (event) => handlers.delete(event),
    };
    const fire = (event: string, payload?: unknown) => handlers.get(event)?.(payload as never);
    return { socket, handlers, emitted, fire };
  }

  it('reads server messages and sends intents', () => {
    const { socket, emitted, fire, handlers } = fakeSocket();
    let snapshot = snapshotFromWire(gameState());
    const conn = new SocketGameConnection(socket, { getSnapshot: () => snapshot, getLastSeq: () => snapshot.seq });
    const got: MatchMessage[] = [];
    conn.subscribe((m) => got.push(m));

    fire('gameState', gameState({ eventSeq: 1, events: [{ seq: 1, type: 'gameStarted', firstPlayer: 'self' }] }));
    expect(got.map((m) => m.type)).toEqual(['snapshot']);
    fire('error', 'Not enough mana!');
    expect(got.at(-1)).toEqual({ type: 'rejected', message: 'Not enough mana!' });
    fire('chatMessage', { sender: 'alice', message: 'gl hf', timestamp: 5 });
    expect(got.at(-1)).toMatchObject({ type: 'chat', own: true, text: 'gl hf' });
    fire('gameState', { broken: true });
    expect(got).toHaveLength(3);

    snapshot = snapshotFromWire(gameState());
    conn.send({ type: 'endTurn', intentId: 'i1' });
    conn.requestResync(12);
    expect(emitted).toEqual([
      ['endTurn', undefined],
      ['resync', { lastEventSeq: 12 }],
    ]);

    conn.close();
    expect(handlers.size).toBe(0);
  });
});
