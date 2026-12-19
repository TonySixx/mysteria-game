import { heroRef, unitRef } from '../../domain/entities';
import { makeEvent, type GameEvent } from '../../domain/events';
import type { EmoteId } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import type { GameOverReason, Side } from '../../domain/types';
import type { MatchRewards } from '../../net/GameConnection';
import { BatchBuilder } from '../scripts/scriptBuilder';
import { BOARD_SCENARIOS } from '../playground/scenarios';
import type { GalleryConnection } from './galleryConnection';

/**
 * HUD states for the gallery (`?v2=1&dev=hud&state=<id>`). Each one plays the server's side of a
 * moment through the gallery connection, so the HUD reacts exactly as it would in a game.
 */
export class Story {
  state: GameSnapshot;
  private seq: number;
  private at = 0;

  constructor(
    readonly conn: GalleryConnection,
    base: GameSnapshot,
  ) {
    this.state = base;
    this.seq = base.seq;
  }

  /** The join snapshot (optionally with intro events that are already reflected in it). */
  join(intro: GameEvent[] = []): this {
    this.conn.emit({ type: 'snapshot', snapshot: this.state, reason: 'join', intro });
    return this;
  }

  introEvents(firstSide: Side): GameEvent[] {
    return [makeEvent('gameStarted', this.state.seq, { firstSide })];
  }

  /** Waits `ms` after the previous step, then pushes the events `fill` adds. */
  batch(ms: number, fill: (b: BatchBuilder) => void): this {
    const b = new BatchBuilder(this.state, () => {
      this.seq += 1;
      return this.seq;
    });
    fill(b);
    this.state = b.snapshot;
    this.at += ms;
    this.conn.later(this.at, { type: 'batch', events: b.events, snapshot: this.state });
    return this;
  }

  then(ms: number, run: () => void): this {
    this.at += ms;
    this.conn.later(this.at, run);
    return this;
  }

  rewards(ms: number, rewards: Partial<MatchRewards> & Record<string, unknown>): this {
    return this.then(ms, () => this.conn.emit({ type: 'rewards', rewards: { gold: 0, completedChallenges: [], challengeProgress: [], ...rewards } as MatchRewards }));
  }

  chat(ms: number, text: string, own = false): this {
    const sender = own ? this.state.players.self.username : this.state.players.opponent.username;
    return this.then(ms, () => this.conn.emit({ type: 'chat', sender, text, own, timestamp: Date.now() }));
  }

  emote(ms: number, side: Side, emote: EmoteId): this {
    return this.then(ms, () => this.conn.emit({ type: 'emote', side, emote }));
  }

  over(ms: number, winner: Side | 'draw', reason: GameOverReason, surrenderedBy: Side | null = null): this {
    return this.batch(ms, (b) => b.push('gameOver', { winner, reason, surrenderedBy }));
  }
}

export const WIN_REWARDS = {
  gold: 50,
  goldBalance: 1300,
  result: 'win' as const,
  countsForRewards: true,
  blockedReason: null,
  rank: { before: 1225, after: 1250, delta: 25 },
  completedChallenges: [{ name: 'Win 3 games', rewardGold: 100 }],
  challengeProgress: [
    { name: 'Cast 10 spells', progress: 7, target: 10 },
    { name: 'Win with the Mage', progress: 2, target: 3 },
  ],
  unlockedCardBacks: [{ id: 4, slug: 'starfall', name: 'Starfall', rarity: 'epic' }],
};

export const LOSS_REWARDS = {
  gold: 0,
  result: 'loss' as const,
  countsForRewards: true,
  blockedReason: null,
  rank: { before: 1250, after: 1225, delta: -25 },
  completedChallenges: [],
  challengeProgress: [{ name: 'Play 5 games', progress: 4, target: 5 }],
};

export interface GalleryState {
  id: string;
  title: string;
  ai?: boolean;
  /** The board it starts from; default the battlefield.png composition. */
  base?: () => GameSnapshot;
  run(story: Story): void;
}

function scenario(id: string): GameSnapshot {
  return (BOARD_SCENARIOS.find((s) => s.id === id) ?? BOARD_SCENARIOS[0]).initial;
}

/** The snapshot a state starts from. */
export function baseOf(state: GalleryState): GameSnapshot {
  return state.base?.() ?? scenario('board-reference');
}

/**
 * Worst case for the per-tier performance readings (WP-RENDER): own turn, 7 v 7 in mixed rarities,
 * a full hand of 10, secrets on both sides, taunts, divine shields, and frozen units.
 */
function crowded(): GameSnapshot {
  const full = scenario('board-full');
  const freeze = (side: Side, index: number) => ({
    ...full.players[side],
    board: full.players[side].board.map((u, i) => (i === index ? { ...u, frozen: true } : u)),
  });
  return { ...full, gameId: 'crowded', players: { self: freeze('self', 3), opponent: freeze('opponent', 5) } };
}

const lethal = (story: Story, target: Side, cause?: string) => {
  const board = story.state.players[target === 'self' ? 'opponent' : 'self'].board;
  const attacker = board[0];
  story.batch(900, (b) => {
    const source = cause === 'fatigue' || !attacker ? null : unitRef(target === 'self' ? 'opponent' : 'self', attacker.instanceId);
    if (source) b.push('attackDeclared', { attacker: source, target: heroRef(target) });
    const health = story.state.players[target].hero.health;
    b.push('damage', { target: heroRef(target), amount: health, health: 0, lethal: true, source, ...(cause ? { cause } : {}) });
  });
};

export const GALLERY_STATES: readonly GalleryState[] = [
  { id: 'default', title: 'Board, own turn', run: (s) => s.join() },
  { id: 'crowded', title: 'Crowded: 7 v 7, full hand (perf)', base: crowded, run: (s) => s.join() },
  { id: 'opponent-turn', title: 'Opponent to move', run: (s) => s.join().batch(600, (b) => b.turn('opponent', 15, 10)) },
  {
    id: 'victory',
    title: 'Victory (final blow) + rewards',
    run: (s) => {
      s.join().chat(300, 'gg, well played');
      lethal(s, 'opponent');
      s.over(200, 'self', 'heroDefeated').rewards(800, WIN_REWARDS);
    },
  },
  {
    id: 'defeat',
    title: 'Defeat (final blow)',
    run: (s) => {
      s.join();
      lethal(s, 'self');
      s.over(200, 'opponent', 'heroDefeated').rewards(800, LOSS_REWARDS);
    },
  },
  {
    id: 'defeat-fatigue',
    title: 'Defeat by fatigue',
    run: (s) => {
      s.join();
      lethal(s, 'self', 'fatigue');
      s.over(200, 'opponent', 'heroDefeated').rewards(800, LOSS_REWARDS);
    },
  },
  { id: 'draw', title: 'Draw', run: (s) => s.join().over(600, 'draw', 'draw').rewards(800, { result: 'draw', challengeProgress: [{ name: 'Play 5 games', progress: 5, target: 5 }] }) },
  {
    id: 'surrender-win',
    title: 'Opponent surrendered early (did not count)',
    run: (s) => s.join().over(600, 'self', 'surrender', 'opponent').rewards(600, { result: 'win', countsForRewards: false, blockedReason: 'opponentLeftEarly' }),
  },
  { id: 'surrender-loss', title: 'You surrendered', run: (s) => s.join().over(600, 'opponent', 'surrender', 'self').rewards(600, LOSS_REWARDS) },
  {
    id: 'disconnect-win',
    title: 'Opponent did not come back',
    run: (s) =>
      s
        .join()
        .then(300, () => s.conn.emit({ type: 'opponentConnection', status: 'disconnected', secondsLeft: 3 }))
        .then(3200, () => s.conn.emit({ type: 'opponentConnection', status: 'abandoned' }))
        .over(100, 'self', 'disconnect')
        .rewards(700, { ...WIN_REWARDS, completedChallenges: [], unlockedCardBacks: [] }),
  },
  {
    id: 'rewards-late',
    title: 'Rewards recorded late',
    run: (s) =>
      s
        .join()
        .over(400, 'self', 'surrender', 'opponent')
        .rewards(600, { recorded: false })
        .rewards(5000, { ...WIN_REWARDS, delayed: true }),
  },
  { id: 'rewards-pending', title: 'Rewards not arrived', run: (s) => s.join().over(400, 'opponent', 'surrender', 'self') },
  {
    id: 'same-opponent',
    title: 'Same opponent cap',
    run: (s) => s.join().over(400, 'self', 'heroDefeated').rewards(600, { countsForRewards: false, blockedReason: 'sameOpponentCap' }),
  },
  {
    id: 'ai-win',
    title: 'AI win',
    ai: true,
    run: (s) => s.join().over(400, 'self', 'heroDefeated').rewards(600, { gold: 40, challengeProgress: [{ name: 'Beat the AI on Hard', progress: 1, target: 3 }] }),
  },
  { id: 'opponent-dc', title: 'Opponent disconnected (countdown)', run: (s) => s.join().then(300, () => s.conn.emit({ type: 'opponentConnection', status: 'disconnected', secondsLeft: 30 })) },
  {
    id: 'opponent-back',
    title: 'Opponent came back',
    run: (s) =>
      s
        .join()
        .then(300, () => s.conn.emit({ type: 'opponentConnection', status: 'disconnected', secondsLeft: 30 }))
        .then(2500, () => s.conn.emit({ type: 'opponentConnection', status: 'reconnected' })),
  },
  { id: 'reconnecting', title: 'Own connection lost (shell banner; table stays)', run: (s) => s.join().then(300, () => s.conn.emit({ type: 'connection', status: 'reconnecting' })) },
  { id: 'reconnect-failed', title: 'Reconnect failed', run: (s) => s.join().then(300, () => s.conn.emit({ type: 'connection', status: 'reconnectFailed' })) },
  {
    id: 'game-gone',
    title: 'Game ended while away',
    run: (s) =>
      s
        .join()
        .then(300, () => s.conn.emit({ type: 'notice', message: 'The game ended while you were away.' }))
        .then(20, () => s.conn.emit({ type: 'connection', status: 'reconnectFailed' })),
  },
];

/** Plays the server for the intents the HUD sends (surrender, chat, emotes). */
export function answerIntents(story: Story): void {
  story.conn.onIntent = (intent) => {
    if (intent.type === 'surrender') story.over(500, 'opponent', 'surrender', 'self').rewards(700, { countsForRewards: false, blockedReason: 'leftEarly' });
    if (intent.type === 'chat') story.chat(50, intent.text, true).chat(1200, 'Nice try!');
    if (intent.type === 'emote') story.emote(50, 'self', intent.emote);
  };
}

export function findState(id: string | null): GalleryState {
  return GALLERY_STATES.find((s) => s.id === id) ?? GALLERY_STATES[0];
}
