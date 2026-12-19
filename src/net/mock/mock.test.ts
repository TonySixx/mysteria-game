import { describe, expect, it } from 'vitest';
import type { TargetRef } from '../../domain/entities';
import type { Intent } from '../../domain/intents';
import { createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import type { MatchMessage } from '../GameConnection';
import { MockGameConnection, type MatchScript } from '../MockGameConnection';
import { snapshotFromWire } from '../protocol/toDomain';
import { REJECTION_REASONS } from '../rejections';
import { FakeClock } from '../testing/fakes';
import { wireHandCard, wireHero, wireState, wireUnit } from '../testing/wire';
import { MockGameSession } from './MockGameSession';
import { targetingOf, validateIntent, withServerHints } from './serverRules';

const ids = { fireball: 'fireball0001', golem: 'golem0000001', secret: 'secret000001', mine: 'mine00000001', taunt: 'taunt0000001', plain: 'plain0000001', frozen: 'frozen000001' };

function board(o: { mana?: number; current?: 0 | 1; over?: boolean; mine?: Record<string, unknown>; taunt?: boolean; abilityName?: string; used?: boolean; fullBoard?: boolean } = {}): GameSnapshot {
  const field = o.fullBoard ? Array.from({ length: 7 }, (_, i) => wireUnit({ instanceId: `full0000000${i}` })) : [wireUnit({ instanceId: ids.mine, ...o.mine })];
  return snapshotFromWire(
    wireState({
      current: o.current ?? 0,
      extra: o.over ? { gameOver: true, winner: 0, gameOverReason: 'heroDefeated' } : {},
      self: {
        mana: o.mana ?? 10,
        maxMana: 10,
        hand: [
          wireHandCard({ instanceId: ids.fireball, name: 'Fireball', manaCost: 4 }),
          wireHandCard({ instanceId: ids.golem, name: 'Earth Golem', type: 'unit', manaCost: 5, attack: 4, health: 8 }),
          wireHandCard({ instanceId: ids.secret, name: 'Counterspell', type: 'secret', manaCost: 3 }),
        ],
        field,
        secrets: [{ instanceId: 'oldsecret001', name: 'Counterspell', type: 'secret', manaCost: 3 }],
        hero: wireHero({ abilityName: o.abilityName ?? 'Fireblast', hasUsedAbility: o.used ?? false, abilityCost: 2 }),
      },
      opponent: { field: [wireUnit({ instanceId: ids.plain }), wireUnit({ instanceId: ids.taunt, hasTaunt: o.taunt ?? false }), wireUnit({ instanceId: ids.frozen, frozen: true })] },
    }),
  );
}

const play = (cardId: string, target?: TargetRef): Intent => ({
  type: 'playCard',
  intentId: 'p',
  cardId,
  handIndex: 0,
  ...(target ? { target } : {}),
});
const attack = (target: Extract<Intent, { type: 'attack' }>['target']): Intent => ({ type: 'attack', intentId: 'a', attackerId: ids.mine, target });

describe('mock server rules', () => {
  it('produces the server refusals', () => {
    expect(validateIntent(play(ids.fireball, { kind: 'hero', side: 'opponent' }), board())).toBeNull();
    expect(validateIntent(play(ids.fireball), board())).toBe('targetRequired');
    expect(validateIntent(play(ids.fireball, { kind: 'hero', side: 'self' }), board())).toBe('invalidTarget');
    expect(validateIntent(play(ids.fireball, { kind: 'hero', side: 'opponent' }), board({ mana: 3 }))).toBe('notEnoughMana');
    expect(validateIntent(play(ids.golem), board({ fullBoard: true }))).toBe('boardFull');
    expect(validateIntent(play(ids.secret), board())).toBe('secretActive');
    expect(validateIntent(play('gone00000001'), board())).toBe('stale');
    expect(validateIntent(play(ids.golem), board({ current: 1 }))).toBe('notYourTurn');
    expect(validateIntent(play(ids.golem), board({ over: true }))).toBe('gameOver');
    expect(validateIntent(attack({ kind: 'hero', side: 'opponent' }), board({ taunt: true }))).toBe('mustAttackTaunt');
    expect(validateIntent(attack({ kind: 'unit', side: 'opponent', id: ids.taunt }), board({ taunt: true }))).toBeNull();
    expect(validateIntent(attack({ kind: 'hero', side: 'opponent' }), board({ mine: { frozen: true } }))).toBe('frozen');
    // The engine's codes and order (game/combatLogic.js): frozen first, then "has attacked"
    // (UNIT_CANNOT_ATTACK, as for a unit that cannot attack at all).
    expect(validateIntent(attack({ kind: 'hero', side: 'opponent' }), board({ mine: { hasAttacked: true, attacksThisTurn: 1, canAttack: false } }))).toBe('cannotAttack');
    expect(validateIntent(attack({ kind: 'hero', side: 'opponent' }), board({ mine: { frozen: true, hasAttacked: true, attacksThisTurn: 1, canAttack: false } }))).toBe('frozen');
    expect(validateIntent(attack({ kind: 'hero', side: 'opponent' }), board({ mine: { canAttack: false } }))).toBe('cannotAttack');
    expect(validateIntent(attack({ kind: 'unit', side: 'self', id: ids.mine }), board())).toBe('invalidTarget');
    expect(validateIntent({ type: 'heroPower', intentId: 'h' }, board({ used: true }))).toBe('heroPowerUsed');
    expect(validateIntent({ type: 'heroPower', intentId: 'h' }, board({ mana: 1 }))).toBe('notEnoughMana');
    expect(validateIntent({ type: 'heroPower', intentId: 'h' }, board({ abilityName: 'Frost Nova' }))).toBe('targetRequired');
    expect(validateIntent({ type: 'heroPower', intentId: 'h', target: { kind: 'unit', side: 'opponent', id: ids.frozen } }, board({ abilityName: 'Frost Nova' }))).toBe('invalidTarget');
    expect(validateIntent({ type: 'chat', intentId: 'c', text: ' ' }, board())).toBe('invalid');
    // Emotes are not relayed after the end (GAME_OVER); chat still is.
    expect(validateIntent({ type: 'emote', intentId: 'm', emote: 'wow' }, board({ over: true }))).toBe('gameOver');
    expect(validateIntent({ type: 'chat', intentId: 'c', text: 'gg' }, board({ over: true }))).toBeNull();
  });

  it('refuses the Fate Token (cost 99) as mana, like the engine', () => {
    const s = board({ mana: 10 });
    const token = { ...s.players.self.hand[1], name: 'Fate Token', manaCost: 99 } as (typeof s.players.self.hand)[number];
    const withToken = { ...s, players: { ...s.players, self: { ...s.players.self, hand: [token] } } };
    expect(validateIntent(play(ids.golem), withToken)).toBe('notEnoughMana');
  });

  it('Mirror Entity: no enemy minion with its own Attack and Health; without targets the battlecry is skipped', () => {
    const s = board({ mana: 10 });
    const mirror = { ...s.players.self.hand[1], instanceId: 'mirror000001', name: 'Mirror Entity', type: 'unit', manaCost: 3, attack: 3, health: 3 } as (typeof s.players.self.hand)[number];
    const enemies = s.players.opponent.board;
    const same = { ...enemies[0], attack: 3, health: 3 };
    const other = { ...enemies[1], attack: 2, health: 3 };
    const at = (board: typeof enemies) => ({ ...s, players: { self: { ...s.players.self, hand: [mirror] }, opponent: { ...s.players.opponent, board } } });
    expect(targetingOf(at([same, other]), 'Mirror Entity', false)?.validTargets).toEqual([{ kind: 'unit', side: 'opponent', id: other.instanceId }]);
    expect(targetingOf(at([same]), 'Mirror Entity', false)).toMatchObject({ mode: 'chosen', required: false, validTargets: [] });
    expect(validateIntent({ type: 'playCard', intentId: 'p', cardId: 'mirror000001', handIndex: 0 }, at([same]))).toBeNull();
  });

  it('mirrors the server table: castable spells, battlecries that need a target only when there is one, random aims', () => {
    const empty = createSnapshot();
    expect(targetingOf(empty, 'Unity Strike', true)).toEqual({ mode: 'chosen', required: true, targetClass: 'enemyCharacter', validTargets: [] });
    expect(targetingOf(board(), 'Unity Strike', true)?.validTargets.length).toBeGreaterThan(0);
    expect(targetingOf(empty, 'Source Healing', true)?.validTargets).toEqual([]);
    expect(targetingOf(empty, 'Fire Elemental', false)).toMatchObject({ mode: 'chosen', required: true }); // the enemy hero
    expect(targetingOf(empty, 'Water Elemental', false)).toEqual({ mode: 'chosen', required: false, targetClass: 'enemyMinion', validTargets: [] }); // skipped
    expect(targetingOf(empty, 'Healing Touch', true)?.targetClass).toBe('friendlyCharacter');
    expect(targetingOf(empty, 'Protect', true)?.targetClass).toBe('friendlyMinion');
    expect(targetingOf(empty, 'Frostbolt', true)?.targetClass).toBe('enemyMinion');
    expect(targetingOf(board(), 'Water Elemental', false)?.required).toBe(true);
    expect(targetingOf(board(), 'Magic Arrows', true)).toEqual({ mode: 'random', required: false, targetClass: null, validTargets: [] });
    expect(targetingOf(board(), 'Earth Golem', false)).toBeUndefined();
  });

  it('adds server-style hints', () => {
    const s = withServerHints(board({ mana: 4 }));
    // Mana 4: Fireball yes; Earth Golem (5) no; the secret is already active.
    expect(Object.keys(s.hints?.playable ?? {})).toEqual([ids.fireball]);
    expect(s.hints?.targeting?.[ids.fireball]?.validTargets).toEqual([
      { kind: 'unit', side: 'opponent', id: ids.plain },
      { kind: 'unit', side: 'opponent', id: ids.taunt },
      { kind: 'unit', side: 'opponent', id: ids.frozen },
      { kind: 'hero', side: 'opponent' },
    ]);
    expect(s.hints?.heroPower).toEqual({ usable: true });
    const nova = withServerHints(board({ abilityName: 'Frost Nova' }));
    expect(nova.hints?.heroPower?.targets).toEqual([
      { kind: 'unit', side: 'opponent', id: ids.plain },
      { kind: 'unit', side: 'opponent', id: ids.taunt },
    ]);
  });
});

describe('MockGameConnection', () => {
  const script = (initial: GameSnapshot): MatchScript => ({ id: 's', title: 's', description: '', initial, batches: [] });

  it('keeps the record-only behaviour by default', () => {
    const conn = new MockGameConnection(script(board()), { setTimer: () => 0, clearTimer: () => undefined });
    const messages: MatchMessage[] = [];
    conn.subscribe((m) => messages.push(m));
    conn.start();
    conn.send(play(ids.fireball));
    expect(conn.sent).toHaveLength(1);
    expect(messages.map((m) => m.type)).toEqual(['snapshot']);
  });

  it('answers like the server in validate mode, with hints on every snapshot', () => {
    const clock = new FakeClock();
    const conn = new MockGameConnection(script(board({ mana: 3 })), { intents: 'validate', serverHints: true, setTimer: clock.setTimeout, clearTimer: clock.clearTimeout });
    const messages: MatchMessage[] = [];
    conn.subscribe((m) => messages.push(m));
    conn.start();
    expect((messages[0] as Extract<MatchMessage, { type: 'snapshot' }>).snapshot.hints?.playable).toBeDefined();
    conn.send({ ...play(ids.fireball, { kind: 'hero', side: 'opponent' }), intentId: 'x1' });
    clock.advance(100);
    expect(messages[1]).toEqual({ type: 'rejected', intentId: 'x1', code: 'NOT_ENOUGH_MANA', reason: 'notEnoughMana', message: 'Not enough mana!' });
    conn.setLink('reconnecting');
    conn.send({ type: 'endTurn', intentId: 'x2' });
    expect(messages.at(-1)).toMatchObject({ type: 'rejected', intentId: 'x2', code: 'UNKNOWN', reason: 'offline' });
  });

  it('can stay silent and time out, and push every message kind', () => {
    const clock = new FakeClock();
    const conn = new MockGameConnection(script(board()), { respond: () => 'silent', intentTimeoutMs: 5000, setTimer: clock.setTimeout, clearTimer: clock.clearTimeout });
    const messages: MatchMessage[] = [];
    conn.subscribe((m) => messages.push(m));
    conn.start();
    conn.send({ type: 'endTurn', intentId: 'e' });
    clock.advance(6000);
    expect(messages.at(-1)).toMatchObject({ type: 'rejected', intentId: 'e', code: 'TIMEOUT', reason: 'timeout' });
    conn.pushOpponent('disconnected', 30);
    conn.pushChat('Opponent', 'gg');
    conn.pushEmote('opponent', 'wow');
    conn.pushNotice('Card "X" was burned because your hand was full!');
    conn.pushRewards({ gold: 5, completedChallenges: [], challengeProgress: [] });
    for (const code of REJECTION_REASONS) conn.pushRejected(code);
    expect(new Set(messages.map((m) => m.type))).toEqual(new Set(['snapshot', 'rejected', 'opponentConnection', 'chat', 'emote', 'notice', 'rewards']));
  });
});

describe('MockGameSession', () => {
  it('plays the server-busy fault: a retrying banner until connect()', () => {
    const session = new MockGameSession({ createGame: () => ({ connection: new MockGameConnection({ id: 's', title: '', description: '', initial: board(), batches: [] }), snapshot: board() }) });
    session.serverBusy();
    session.serverBusy();
    expect(session.status$.get()).toMatchObject({ connection: 'reconnecting', problem: 'serverUnavailable', attempts: 2 });
    session.connect();
    expect(session.status$.get()).toMatchObject({ connection: 'connected', problem: null, attempts: 0 });
  });

  it('runs the lobby flows and hands games over', async () => {
    const clock = new FakeClock();
    const snapshot = board();
    const session = new MockGameSession({
      createGame: () => ({ connection: new MockGameConnection({ id: 's', title: '', description: '', initial: snapshot, batches: [] }), snapshot }),
      setTimer: clock.setTimeout,
      clearTimer: clock.clearTimeout,
      now: clock.now,
    });
    const starts: string[] = [];
    session.onGameStart((_c, _s, info) => starts.push(info.reason));
    const self = () => session.onlinePlayers$.get().find((p) => p.isSelf)?.status;
    const search = session.findGame();
    expect(session.status$.get().activity.kind).toBe('searching');
    expect(self()).toBe('searching');
    // PROTOCOL §3.1: an AI start while searching is refused (cancel the search first).
    expect(await session.startAIGame('easy')).toMatchObject({ ok: false, error: { code: 'busy' } });
    session.cancelSearch();
    expect(self()).toBe('online');
    expect(await search).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    const ai = session.startAIGame('hard');
    clock.advance(300);
    const result = await ai;
    expect(result).toMatchObject({ ok: true, start: { info: { isAIGame: true, reason: 'ai', difficulty: 'hard' } } });
    expect(self()).toBe('inGame');
    expect(await session.findGame()).toMatchObject({ ok: false, error: { code: 'alreadyInGame' } });
    expect(session.resumeGame()?.info.reason).toBe('resume');
    session.surrender();
    expect(session.surrenders).toBe(1);
    session.endGame();
    expect(self()).toBe('online');
    session.failWith = 'legalAcceptanceRequired';
    expect(await session.findGame()).toMatchObject({ ok: false, error: { code: 'legalAcceptanceRequired' } });
    expect(starts).toEqual(['ai', 'resume']);
  });
});
