import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../domain/events';
import { hiddenHandCard, wev, wireHandCard, wireHero, wireState, wireUnit } from '../testing/wire';
import examples from './__fixtures__/protocol-examples.json';
import {
  DRAW_REASON,
  cardBackOf,
  eventToDomain,
  messagesFromGameState,
  notificationOf,
  readGameState,
  rewardsFromWire,
  serverError,
  snapshotFromWire,
  unitState,
} from './toDomain';
import { WIRE_EVENT_TYPES, type WireRewards } from './wire';

const exampleEvents = examples.events as Array<Record<string, unknown>>;

/** The three §8 types without a JSON example in PROTOCOL.md, built from their payload tables. */
const constructed: Array<Record<string, unknown>> = [
  wev(10, 'turnEnded', { player: 'self' }),
  wev(11, 'keywordLost', { unit: { kind: 'unit', instanceId: 'kKk9KOcLjnqj', owner: 'self' }, keyword: 'frozen', source: null }),
  wev(12, 'unitRemoved', {
    unit: { kind: 'unit', instanceId: 'EjpJmiV_AYGZ', owner: 'opponent' },
    card: { instanceId: 'EjpJmiV_AYGZ', name: 'Spirit Healer', type: 'unit', manaCost: 5, effect: '', image: 'spiritHealer', rarity: 'rare', attack: 4, health: 1, maxHealth: 4 },
    reason: 'noSpaceToReturn',
  }),
];

describe('wire events → domain (PROTOCOL §8)', () => {
  it('maps every §8 example to its domain type with its seq', () => {
    for (const wire of [...exampleEvents, ...constructed]) {
      const event = eventToDomain(wire);
      expect(event.type, JSON.stringify(wire)).toBe(wire.type);
      expect(event.seq).toBe(wire.seq);
    }
  });

  it('covers all 40 event types (examples + constructed)', () => {
    const covered = new Set([...exampleEvents, ...constructed].map((e) => e.type));
    expect(WIRE_EVENT_TYPES).toHaveLength(40);
    expect(WIRE_EVENT_TYPES.filter((t) => !covered.has(t))).toEqual([]);
  });

  it('turns unreadable events into `unknown` instead of throwing', () => {
    for (const bad of [null, 42, 'x', {}, { seq: 3, type: 'nonsense' }, { seq: 4, type: 'damage', target: { kind: 'unit', owner: 'self' } }, { seq: 5, type: 'turnStarted', player: 'left' }]) {
      const event = eventToDomain(bad);
      expect(event.type).toBe('unknown');
    }
  });

  it('reads sides, refs and card views exactly', () => {
    const damage = eventToDomain(exampleEvents.find((e) => e.type === 'damage')!);
    expect(damage.type).toBe('damage');
    if (damage.type !== 'damage') return;
    expect(damage.target.kind === 'hero' || damage.target.kind === 'unit').toBe(true);
    const summoned = eventToDomain(exampleEvents.find((e) => e.type === 'unitSummoned')!);
    if (summoned.type !== 'unitSummoned') throw new Error('type');
    expect(summoned.side).toBe('opponent');
    expect(summoned.unit).toMatchObject({ instanceId: 's2C2EudYDwi-', name: 'Death Prophet', attack: 2, health: 1, maxHealth: 1, taunt: false });
    const stolen = eventToDomain(exampleEvents.find((e) => e.type === 'cardStolen')!);
    if (stolen.type !== 'cardStolen') throw new Error('type');
    expect(stolen).toMatchObject({ from: 'opponent', to: 'self', handIndex: 3, burned: false });
  });

  it('maps cursed / blind of unit card views (WP-MATCH item 2)', () => {
    const card = { instanceId: 'cw0000000001', name: 'Cursed Warrior', type: 'unit', manaCost: 2, effect: '', image: 'cursedWarrior', rarity: 'rare', attack: 4, health: 4, maxHealth: 4, isCursed: true, isBlind: false };
    const event = eventToDomain(wev(5, 'unitSummoned', { player: 'self', unit: card, position: 0, reason: 'played', source: null }));
    if (event.type !== 'unitSummoned') throw new Error('type');
    expect((event.unit as unknown as Record<string, unknown>).cursed).toBe(true);
    expect('blind' in event.unit).toBe(false);
  });

  it('maps the target of cause events with how it was picked (A8, targetMode)', () => {
    const target = { kind: 'unit', instanceId: 'tg0000000001', owner: 'opponent' };
    const chosen = eventToDomain(wev(7, 'spellCast', { player: 'self', card: wireHandCard({ instanceId: 'sp0000000001' }), targets: [target], target, targetMode: 'chosen' }));
    expect(chosen).toMatchObject({ target: { kind: 'unit', side: 'opponent', id: 'tg0000000001' }, targetMode: 'chosen' });
    const random = eventToDomain(wev(8, 'heroAbilityUsed', { player: 'self', heroId: 5, abilityName: 'Battle Command', cost: 2, targets: [target], target, targetMode: 'random' }));
    expect(random).toMatchObject({ target: { kind: 'unit', side: 'opponent', id: 'tg0000000001' }, targetMode: 'random' });
    const none = eventToDomain(wev(9, 'cardPlayed', { player: 'self', card: wireHandCard(), handIndex: 0, cost: 4, extraCost: 0, target: null }));
    expect(none).toMatchObject({ target: null });
    expect('targetMode' in none).toBe(false);
    const old = eventToDomain(wev(10, 'triggered', { source: { kind: 'unit', instanceId: 'src000000001', owner: 'self' }, name: 'X', trigger: 'battlecry', targets: [] }));
    expect('target' in old || 'targetMode' in old).toBe(false);
  });

  it('maps attackReady and aiDifficulty into the domain (WP-MATCH b)', () => {
    const snap = snapshotFromWire(
      wireState({ extra: { aiDifficulty: 'hard' }, self: { field: [wireUnit({ instanceId: 'ready0000001', attackReady: true }), wireUnit({ instanceId: 'tired0000001', attackReady: false })] } }),
    );
    expect(snap.players.self.board.map((u) => u.attackReady)).toEqual([true, false]);
    expect(snap).toMatchObject({ isAIGame: true, aiDifficulty: 'hard' });
    expect('attackReady' in snapshotFromWire(wireState({ self: { field: [wireUnit()] } })).players.self.board[0]).toBe(false);
  });

  it('maps every draw spelling of gameOver to winner draw, reason draw (A4)', () => {
    const variants = [
      { winner: 'self', reason: 'heroDefeated', surrenderedBy: null, draw: true },
      { winner: null, reason: 'draw', surrenderedBy: null, isDraw: true },
      { winner: null, reason: 'heroDefeated', surrenderedBy: null },
    ];
    for (const fields of variants) {
      const event = eventToDomain(wev(90, 'gameOver', fields));
      expect(event).toMatchObject({ type: 'gameOver', winner: 'draw', reason: DRAW_REASON });
    }
    expect(eventToDomain(wev(91, 'gameOver', { winner: 'opponent', reason: 'surrender', surrenderedBy: 'self' }))).toMatchObject({
      winner: 'opponent',
      reason: 'surrender',
      surrenderedBy: 'self',
    });
  });
});

describe('snapshot (§4)', () => {
  it('maps the receiver-relative view', () => {
    const own = wireHandCard({ instanceId: 'own000000001', name: 'Fireball' });
    const s = snapshotFromWire(
      wireState({
        seat: 1,
        current: 0,
        seq: 12,
        turnNumber: 4,
        self: { hand: [own], deck: 17, mana: 2, maxMana: 4, overloadedMana: 1, nextTurnExtraMana: 2, cardBack: 'moonstone-ward' },
        opponent: { hand: [hiddenHandCard('opp000000001')], deckSize: 19 },
      }),
    );
    expect(s).toMatchObject({ gameId: 'game-1', seq: 12, turn: 4, activeSide: 'opponent', result: null });
    expect(s.players.self).toMatchObject({ mana: 2, maxMana: 4, pendingOverload: 1, pendingBonusMana: 2, deckSize: 17, cardBack: 'moonstone-ward' });
    expect(s.players.self.hand[0]).toMatchObject({ instanceId: 'own000000001', name: 'Fireball', type: 'spell' });
    expect(s.players.opponent.hand[0]).toEqual({ instanceId: 'opp000000001', hidden: true });
    expect(s.players.opponent.deckSize).toBe(19);
    expect(s.players.opponent.cardBack).toBe('sanctum-seal');
  });

  it('reads unit readiness from the agreed fields, then from the engine flags (B5)', () => {
    expect(unitState(wireUnit({ canAttack: false, hasAttacked: false })).sleeping).toBe(true);
    expect(unitState(wireUnit({ canAttack: false, hasAttacked: true, attacksThisTurn: 1 })).sleeping).toBe(false);
    expect(unitState(wireUnit({ canAttack: false, frozen: true })).sleeping).toBe(false);
    expect(unitState(wireUnit({ canAttack: false, sleeping: false })).sleeping).toBe(false);
    expect(unitState(wireUnit({ canAttack: true, summonedThisTurn: true })).sleeping).toBe(true);
    const guardian = unitState(wireUnit({ name: 'Ancient Guardian', canAttack: false, hasAttacked: true }));
    expect(guardian.flags.cannotAttack).toBe(true);
    expect(guardian.sleeping).toBe(false);
    expect(unitState(wireUnit({ cannotAttack: true })).flags.cannotAttack).toBe(true);
    expect(unitState(wireUnit({ canAttackTwice: true, attacksThisTurn: 1, isCursed: true, isBlind: true })).flags).toMatchObject({ attackTwice: true, cursed: true, blind: true });
  });

  it('settles readiness of the active side from attackReady', () => {
    const fresh = wireUnit({ instanceId: 'ready0000001', canAttack: true, attackReady: false });
    const ready = wireUnit({ instanceId: 'ready0000002', canAttack: false, attackReady: true });
    const s = snapshotFromWire(wireState({ self: { field: [fresh, ready] } }));
    expect(s.players.self.board.map((u) => u.sleeping)).toEqual([true, false]);
  });

  it('takes fatigue from the view, else from fatigue events', () => {
    expect(snapshotFromWire(wireState({ self: { fatigueDamage: 3 } })).players.self.fatigue).toBe(3);
    const read = readGameState(wireState({ seq: 6, events: [wev(6, 'fatigue', { player: 'opponent', amount: 2 })] }), { lastSeq: 5 });
    expect(read.snapshot?.players.opponent.fatigue).toBe(2);
    const later = readGameState(wireState({ seq: 7, events: [wev(7, 'turnEnded', { player: 'self' })] }), { lastSeq: 6, context: read.context });
    expect(later.snapshot?.players.opponent.fatigue).toBe(2);
  });

  it('reads the card back in every tolerated shape', () => {
    expect(cardBackOf('sanctum-seal')).toBe('sanctum-seal');
    expect(cardBackOf({ id: 2, slug: 'moonstone-ward', name: 'Moonstone Ward' })).toBe('moonstone-ward');
    expect(cardBackOf(4)).toBe('4');
    expect(cardBackOf(null)).toBe('sanctum-seal');
  });

  it('maps targeting, playable and abilityUsable into hints (A8)', () => {
    const fireball = wireHandCard({
      instanceId: 'fb0000000001',
      playable: true,
      targeting: {
        mode: 'chosen',
        required: true,
        targetClass: 'ENEMY_CHARACTER',
        validTargets: [{ kind: 'hero', owner: 'opponent' }, { kind: 'unit', owner: 'opponent', instanceId: 'en0000000001' }],
      },
    });
    const golem = wireHandCard({ instanceId: 'gl0000000001', type: 'unit', name: 'Earth Golem', playable: false });
    const s = snapshotFromWire(
      wireState({ self: { hand: [fireball, golem], hero: wireHero({ abilityUsable: true, abilityTargeting: { mode: 'none', required: false, validTargets: [] } }) } }),
    );
    expect(s.hints?.targeting?.fb0000000001).toEqual({
      mode: 'chosen',
      required: true,
      targetClass: 'enemyCharacter',
      validTargets: [
        { kind: 'hero', side: 'opponent' },
        { kind: 'unit', side: 'opponent', id: 'en0000000001' },
      ],
    });
    expect(Object.keys(s.hints?.playable ?? {})).toEqual(['fb0000000001']);
    expect(s.hints?.playable?.fb0000000001.requiresTarget).toBe(true);
    expect(s.hints?.heroPower).toEqual({ usable: true });
    expect(snapshotFromWire(wireState()).hints).toBeUndefined();
    // An unknown class (or one on an untargeted card) has no domain value.
    const odd = wireHandCard({ instanceId: 'od0000000001', targeting: { mode: 'chosen', required: true, targetClass: 'ANY_MINION', validTargets: [] } });
    const none = wireHandCard({ instanceId: 'no0000000001', targeting: { mode: 'none', required: false, targetClass: null, validTargets: [] } });
    const hints = snapshotFromWire(wireState({ self: { hand: [odd, none] } })).hints?.targeting;
    expect([hints?.od0000000001?.targetClass, hints?.no0000000001?.targetClass]).toEqual([null, null]);
  });

  it('logs an unknown targeting shape instead of guessing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const odd = wireHandCard({ instanceId: 'odd000000001', targeting: { class: 'ENEMY_MINION', validTargets: [] } });
    const s = snapshotFromWire(wireState({ self: { hand: [odd] } }));
    expect(s.hints).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('marks every draw spelling of the final state as a draw (A4)', () => {
    const over = { gameOver: true, gameOverReason: 'heroDefeated' };
    expect(snapshotFromWire(wireState({ extra: { ...over, winner: null, isDraw: true, gameOverReason: 'draw' } })).result).toEqual({ winner: 'draw', reason: DRAW_REASON, surrenderedBy: null });
    expect(snapshotFromWire(wireState({ extra: { ...over, winner: null, draw: true } })).result?.winner).toBe('draw');
    // b2c036a: winner 0 in the view, the draw is known from the gameOver event.
    const read = readGameState(wireState({ seq: 9, extra: { ...over, winner: 0 }, events: [wev(9, 'gameOver', { winner: 'self', reason: 'heroDefeated', surrenderedBy: null, draw: true })] }), { lastSeq: 8 });
    expect(read.snapshot?.result).toMatchObject({ winner: 'draw', reason: DRAW_REASON });
    expect(snapshotFromWire(wireState({ seat: 1, extra: { ...over, winner: 1 } })).result?.winner).toBe('self');
    expect(snapshotFromWire(wireState({ seat: 1, extra: { gameOver: true, winner: 0, gameOverReason: 'surrender', surrenderedBy: 'self' } })).result).toEqual({
      winner: 'opponent',
      reason: 'surrender',
      surrenderedBy: 'self',
    });
  });

  it('takes the AI flag from the view when present', () => {
    expect(snapshotFromWire(wireState({ extra: { isAIGame: true } })).isAIGame).toBe(true);
    expect(snapshotFromWire(wireState({ extra: { aiDifficulty: 'hard' } })).isAIGame).toBe(true);
    expect(snapshotFromWire(wireState(), { isAIGame: false }).isAIGame).toBe(false);
  });
});

describe('notifications (A3)', () => {
  it('reads the legacy string, the per-player object and the agreed shape', () => {
    expect(notificationOf(wireState({ extra: { notification: ' Not enough mana! ' } }))).toEqual({ id: null, code: null, text: 'Not enough mana!' });
    expect(notificationOf(wireState({ seat: 1, extra: { notification: { message: 'x', forPlayer: 1 } } }))?.text).toBe('x');
    expect(notificationOf(wireState({ seat: 0, extra: { notification: { message: 'x', forPlayer: 1 } } }))).toBeNull();
    expect(notificationOf(wireState({ extra: { notification: { id: 7, code: 'NOT_ENOUGH_MANA', text: 'Not enough mana!' } } }))).toEqual({ id: '7', code: 'NOT_ENOUGH_MANA', text: 'Not enough mana!' });
    expect(notificationOf(wireState({ extra: { notification: '' } }))).toBeNull();
  });
});

describe('readGameState (§10)', () => {
  const started = [wev(1, 'gameStarted', { firstPlayer: 'self' }), wev(2, 'turnStarted', { player: 'self', turnNumber: 1 })];

  it('adopts the first state with its intro only for a fresh game', () => {
    const fresh = readGameState(wireState({ seq: 2, events: started }), { lastSeq: null });
    expect(fresh.kind).toBe('adopt');
    expect(fresh.messages[0]).toMatchObject({ type: 'snapshot', reason: 'join' });
    expect((fresh.messages[0] as { intro?: GameEvent[] }).intro).toHaveLength(2);

    // A first state from the middle of a game (another tab, an unexpected game) is no join:
    // a mid-game snapshot without intro, even when it carries the whole history (item 7).
    const resumed = readGameState(wireState({ seq: 40, events: [wev(40, 'turnEnded', { player: 'self' })] }), { lastSeq: null });
    expect(resumed.messages[0]).toMatchObject({ type: 'snapshot', reason: 'reconnect' });
    expect('intro' in resumed.messages[0]).toBe(false);
    const history = [...started, ...Array.from({ length: 298 }, (_, i) => wev(i + 3, 'turnEnded', { player: i % 2 ? 'self' : 'opponent' }))];
    const longJoin = readGameState(wireState({ seq: 300, events: history }), { lastSeq: null });
    expect(longJoin.messages).toEqual([expect.objectContaining({ type: 'snapshot', reason: 'reconnect' })]);
    expect('intro' in longJoin.messages[0]).toBe(false);

    const reconnect = readGameState(wireState({ seq: 2, events: started }), { lastSeq: null, reconnect: true });
    expect(reconnect.messages[0]).toMatchObject({ type: 'snapshot', reason: 'reconnect' });
    expect('intro' in reconnect.messages[0]).toBe(false);
  });

  it('never applies a first state with lastSeq 0 as a batch (A1)', () => {
    const messages = messagesFromGameState(wireState({ seq: 534, events: [wev(534, 'turnEnded', { player: 'self' })] }), 0, true);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ type: 'snapshot', reason: 'reconnect' });
  });

  it('continues the stream as one batch, dropping the overlap', () => {
    const read = readGameState(
      wireState({ seq: 12, events: [wev(9, 'turnEnded', { player: 'self' }), wev(10, 'turnEnded', { player: 'self' }), wev(11, 'turnEnded', { player: 'self' }), wev(12, 'turnEnded', { player: 'self' })] }),
      { lastSeq: 10 },
    );
    expect(read.kind).toBe('batch');
    expect(read.newEvents.map((e) => e.seq)).toEqual([11, 12]);
    expect(read.lastSeq).toBe(12);
  });

  it('flags unchanged, late and gap states', () => {
    expect(readGameState(wireState({ seq: 10 }), { lastSeq: 10 })).toMatchObject({ kind: 'unchanged', unchanged: true });
    expect(readGameState(wireState({ seq: 8 }), { lastSeq: 10 })).toMatchObject({ kind: 'late', messages: [] });
    const gap = readGameState(wireState({ seq: 14, events: [wev(13, 'turnEnded', { player: 'self' }), wev(14, 'turnEnded', { player: 'self' })] }), { lastSeq: 10 });
    expect(gap.kind).toBe('gap');
    expect(gap.messages[0]).toMatchObject({ type: 'snapshot', reason: 'resync' });
    expect(readGameState(wireState({ seq: 14 }), { lastSeq: 10 }).kind).toBe('gap');
  });

  it('counts unreadable events of the message', () => {
    const read = readGameState(wireState({ seq: 11, events: [wev(11, 'mystery', {})] }), { lastSeq: 10 });
    expect(read.kind).toBe('batch');
    expect(read.unreadable).toHaveLength(1);
  });
});

describe('other server messages', () => {
  it('maps rewards, 1.x and 2.0 summary', () => {
    const legacy = rewardsFromWire({ gold: 50, completedChallenges: [{ challengeName: 'Daily Player', reward: 100 }], challengeProgress: [{ challengeName: 'Weekly', currentProgress: 4, targetProgress: 10 }] });
    expect(legacy).toEqual({ gold: 50, completedChallenges: [{ name: 'Daily Player', rewardGold: 100 }], challengeProgress: [{ name: 'Weekly', progress: 4, target: 10 }] });
    const full = rewardsFromWire({
      result: 'draw',
      gold: 10,
      goldBalance: 1234,
      message: 'Draw reward',
      countsForRewards: false,
      countsForStats: true,
      rewardBlockedReason: 'left_early',
      rankBefore: 1000,
      rankAfter: 1000,
      completedChallenges: [],
      challengeProgress: [],
      unlockedCardBacks: [{ id: 9, slug: 'crown-of-the-sanctum', name: 'Crown of the Sanctum', rarity: 'legendary' }],
      recorded: false,
    } as WireRewards);
    expect(full).toMatchObject({ result: 'draw', goldBalance: 1234, countsForRewards: false, countsForStats: true, blockedReason: 'leftEarly', rank: { before: 1000, after: 1000, delta: 0 }, recorded: false });
    // §3.3 per-player codes; anything else (including the old game-level short_game) is null.
    const reason = (code: unknown) => rewardsFromWire({ gold: 0, completedChallenges: [], challengeProgress: [], rewardBlockedReason: code } as WireRewards).blockedReason;
    expect(['left_early', 'opponent_left_early', 'same_opponent_cap', 'ai_daily_cap', null, 'short_game', 'new_code'].map(reason)).toEqual([
      'leftEarly',
      'opponentLeftEarly',
      'sameOpponentCap',
      'aiDailyCap',
      null,
      null,
      null,
    ]);
    expect(rewardsFromWire({ gold: 0, completedChallenges: [], challengeProgress: [], recorded: false }).recorded).toBe(false);
    expect(full.unlockedCardBacks?.[0].slug).toBe('crown-of-the-sanctum');
  });

  it('reads server errors with codes, details and the request echo', () => {
    expect(serverError('Nejste na tahu!')).toMatchObject({ code: 'notYourTurn', message: 'Not your turn!' });
    expect(serverError({ message: 'Failed to start AI game', details: 'Player already in game' })).toMatchObject({ details: 'Player already in game', code: null });
    expect(serverError({ message: 'Not your turn', code: 'NOT_YOUR_TURN', replyTo: 12 })).toMatchObject({ code: 'notYourTurn', replyTo: 12 });
    expect(serverError(undefined)).toMatchObject({ message: 'Action rejected', code: null });
  });
});
