import type { CardFace, HandCard } from './cards';
import type { EntityRef, TargetRef } from './entities';
import { HERO_MAX_HEALTH } from './constants';
import type { GameOverReason, InstanceId, Side } from './types';

/** Extra per-unit rules the board must be able to show (PARITY §3.1). */
export interface UnitFlags {
  /** Blind Assassin: 50 % miss. */
  blind?: boolean;
  /** Cursed Warrior: takes double damage. */
  cursed?: boolean;
  /** Twin Blade, Swift Guardian. */
  attackTwice?: boolean;
  /** Ancient Guardian: never attacks. */
  cannotAttack?: boolean;
  /** Phantom Mirage: borrowed unit, goes back after this many of its controller's turns. */
  returnsInTurns?: number;
}

export interface UnitState {
  instanceId: InstanceId;
  /** Face used for art, name, rarity and inspect text. */
  card: CardFace;
  attack: number;
  health: number;
  maxHealth: number;
  /** Printed attack, to colour buffed/debuffed values. */
  baseAttack?: number;
  taunt: boolean;
  divineShield: boolean;
  frozen: boolean;
  /** Cannot attack this turn because it was just played with a "cannot attack the turn it is played" rule. */
  sleeping: boolean;
  /** Attacks already made this turn. */
  attacksMade: number;
  /**
   * Server-computed (snapshot only): it is the owner's turn and the engine would accept an attack
   * from this unit now. Drives the attack-ready glow and attack validation; absent from older
   * servers (then `rules/targets.ts` derives it).
   */
  attackReady?: boolean;
  flags: UnitFlags;
}

export interface HeroAbilityState {
  name: string;
  description: string;
  cost: number;
  usedThisTurn: boolean;
}

export interface HeroState {
  /** `heroes.id` (1 Fire Mage … 6 Frost Mage). */
  heroId: number;
  /** Hero image key (`mage`, `priest`, `seer`, `defender`, `warrior`, `frostmage`). */
  image: string;
  health: number;
  maxHealth: number;
  ability: HeroAbilityState;
}

export interface SecretState {
  instanceId: InstanceId | null;
  /** Null when the viewer may not see it (opponent's secret). */
  card: CardFace | null;
}

export interface PlayerState {
  side: Side;
  username: string;
  hero: HeroState;
  mana: number;
  maxMana: number;
  /** Overload that will lock mana crystals next turn (engine `overloadedMana`). */
  pendingOverload: number;
  /** Extra mana next turn (Mana Benefactor). */
  pendingBonusMana: number;
  deckSize: number;
  hand: HandCard[];
  board: UnitState[];
  secrets: SecretState[];
  /** Damage the next fatigue draw will deal minus one (0 = never fatigued). */
  fatigue: number;
  /** Equipped card-back id (cosmetic, new in 2.0). */
  cardBack: string;
}

export interface GameResult {
  winner: Side | 'draw';
  reason: GameOverReason;
  /** Set when the game ended by surrender. */
  surrenderedBy?: Side | null;
}

/** Who a chosen target may be (PROTOCOL.md §9 `targetClass`): colours the aim (enemy vs friendly). */
export type TargetClass = 'enemyMinion' | 'enemyCharacter' | 'friendlyMinion' | 'friendlyCharacter';

/** Server targeting hint (PROTOCOL.md §9: `player.hand[i].targeting`, `player.hero.abilityTargeting`). */
export interface Targeting {
  mode: 'none' | 'random' | 'chosen';
  required: boolean;
  validTargets: TargetRef[];
  /** Null / absent unless `mode` is 'chosen' (or on servers before protocol v2). */
  targetClass?: TargetClass | null;
}

/**
 * Optional per-viewer hints from the server. When absent the client pre-checks the simple
 * rules (src/domain/rules) and lets the server reject the rest; targeting is never guessed.
 */
export interface ViewerHints {
  /** Per hand card (by instanceId). Absent = play untargeted. */
  targeting?: Record<InstanceId, Targeting>;
  heroPowerTargeting?: Targeting;
  /** Hand cards that can be played now, with their valid targets when they need one. */
  playable?: Record<InstanceId, { targets?: TargetRef[]; requiresTarget?: boolean }>;
  /** Units that can attack now, with their legal targets. */
  attackers?: Record<InstanceId, TargetRef[]>;
  heroPower?: { usable: boolean; targets?: TargetRef[]; requiresTarget?: boolean };
}

export interface GameSnapshot {
  gameId: string;
  /** Sequence number of the last event reflected in this snapshot (0 = none). */
  seq: number;
  turn: number;
  activeSide: Side;
  players: Record<Side, PlayerState>;
  result: GameResult | null;
  /** What dealt the final blow, for the game-over screen. */
  finalBlow?: EntityRef | null;
  hints?: ViewerHints;
  isAIGame?: boolean;
  /** AI difficulty of an AI game (`easy` / `normal` / `hard`…), as the server names it. */
  aiDifficulty?: string;
}

export function createHero(partial: Partial<HeroState> = {}): HeroState {
  return {
    heroId: 1,
    image: 'mage',
    health: HERO_MAX_HEALTH,
    maxHealth: HERO_MAX_HEALTH,
    ability: { name: 'Fireblast', description: 'Deal 2 damage to enemy hero', cost: 2, usedThisTurn: false },
    ...partial,
  };
}

export function createPlayer(side: Side, partial: Partial<PlayerState> = {}): PlayerState {
  return {
    side,
    username: side === 'self' ? 'You' : 'Opponent',
    hero: createHero(),
    mana: 0,
    maxMana: 0,
    pendingOverload: 0,
    pendingBonusMana: 0,
    deckSize: 0,
    hand: [],
    board: [],
    secrets: [],
    fatigue: 0,
    cardBack: 'classic',
    ...partial,
  };
}

export function createSnapshot(partial: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    gameId: 'local',
    seq: 0,
    turn: 1,
    activeSide: 'self',
    players: { self: createPlayer('self'), opponent: createPlayer('opponent') },
    result: null,
    ...partial,
  };
}

export function findUnit(snapshot: GameSnapshot, id: InstanceId): { side: Side; index: number; unit: UnitState } | null {
  for (const side of ['self', 'opponent'] as const) {
    const index = snapshot.players[side].board.findIndex((u) => u.instanceId === id);
    if (index !== -1) return { side, index, unit: snapshot.players[side].board[index] };
  }
  return null;
}
