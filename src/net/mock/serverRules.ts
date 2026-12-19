/**
 * A server stand-in for tests and the playground: checks an intent against a snapshot the way
 * the game server does (PROTOCOL §2.1/§2.2, engine notifications) and computes the per-viewer
 * hints the server sends with every state (`playable`, `targeting`, `heroPower`; agreed
 * contract, A8). The mock connection uses it so other teams get the same rejection codes and
 * targeting data as from the real server, without one.
 *
 * The target table mirrors the server's (`game/targeting.js`, server delivery 2: the same cards,
 * classes, filters and "castable" conditions). The server's table is the source of truth.
 */
import { isHiddenCard, type CardFace } from '../../domain/cards';
import { BOARD_LIMIT } from '../../domain/constants';
import { heroRef, unitRef, type TargetRef } from '../../domain/entities';
import type { Intent } from '../../domain/intents';
import type { GameSnapshot, PlayerState, TargetClass as DomainTargetClass, Targeting, UnitState, ViewerHints } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import type { RejectionReason } from '../rejections';

/** Target classes (TARGETING-PROPOSAL §1.1). */
export type TargetClass = 'ENEMY_MINION' | 'ENEMY_CHARACTER' | 'FRIENDLY_MINION' | 'FRIENDLY_CHARACTER' | 'ANY_MINION' | 'ANY_CHARACTER';

/** "An effect without effect is not a valid target" filters (§1.1). */
export type TargetFilter = 'notFrozen' | 'noTaunt' | 'damaged' | 'changesStats';

export interface TargetRule {
  class: TargetClass;
  filter?: TargetFilter;
  /** A spell without power is not castable at all (NO_VALID_TARGET): needs own / any units. */
  castable?: 'ownUnits' | 'anyUnits';
}

/** By card name (spells, battlecries) or hero ability name. */
export type TargetTable = Readonly<Record<string, TargetRule>>;

/** v1 targeted effects (TARGETING-PROPOSAL §2.1–§2.3). */
export const DEFAULT_TARGET_TABLE: TargetTable = {
  // Spells
  Frostbolt: { class: 'ENEMY_MINION' },
  'Holy Strike': { class: 'ENEMY_MINION' },
  'Lightning Bolt': { class: 'ENEMY_CHARACTER' },
  'Soothing Return': { class: 'ENEMY_MINION' },
  'Source Healing': { class: 'FRIENDLY_CHARACTER', filter: 'damaged', castable: 'anyUnits' },
  'Unity Strike': { class: 'ENEMY_CHARACTER', castable: 'ownUnits' },
  'Death Touch': { class: 'ENEMY_MINION' },
  'Healing Touch': { class: 'FRIENDLY_CHARACTER', filter: 'damaged' },
  Fireball: { class: 'ENEMY_CHARACTER' },
  'Mind Control': { class: 'ENEMY_MINION' },
  Hellfire: { class: 'ENEMY_CHARACTER' },
  // Hero abilities
  'Lesser Heal': { class: 'FRIENDLY_CHARACTER', filter: 'damaged' },
  Protect: { class: 'FRIENDLY_MINION', filter: 'noTaunt' },
  'Battle Command': { class: 'FRIENDLY_MINION' },
  'Frost Nova': { class: 'ENEMY_MINION', filter: 'notFrozen' },
  // Battlecries
  'Fire Elemental': { class: 'ENEMY_CHARACTER' },
  'Shadow Assassin': { class: 'ENEMY_CHARACTER' },
  'Lava Golem': { class: 'ENEMY_CHARACTER' },
  'Water Elemental': { class: 'ENEMY_MINION', filter: 'notFrozen' },
  'Frost Warden': { class: 'ENEMY_MINION', filter: 'notFrozen' },
  'Mirror Entity': { class: 'ENEMY_MINION', filter: 'changesStats' },
};

const other = (side: Side): Side => (side === 'self' ? 'opponent' : 'self');

/** The unit card whose battlecry aims (for `changesStats`). */
interface TargetSource {
  attack: number;
  health: number;
}

function passes(unit: UnitState, filter: TargetFilter | undefined, source?: TargetSource): boolean {
  if (filter === 'notFrozen') return !unit.frozen;
  if (filter === 'noTaunt') return !unit.taunt;
  if (filter === 'damaged') return unit.health < unit.maxHealth;
  // Mirror Entity: copying the same Attack and Health would change nothing.
  if (filter === 'changesStats') return !source || unit.attack !== source.attack || unit.health !== source.health;
  return true;
}

/** Spells and battlecries the server aims at random (mode `random`: no target is sent). */
export const RANDOM_TARGET_CARDS: ReadonlySet<string> = new Set(['Magic Arrows', 'Mind Copy', 'Mind Theft', 'Chaos Imp', 'Chaos Lord', 'Mind Mimic', 'Spell Seeker', 'Arcane Scholar']);

/** Legal targets of a rule for `side` (the caster). */
export function legalTargets(s: GameSnapshot, rule: TargetRule, side: Side = 'self', source?: TargetSource): TargetRef[] {
  if (rule.castable === 'ownUnits' && s.players[side].board.length === 0) return [];
  if (rule.castable === 'anyUnits' && s.players.self.board.length + s.players.opponent.board.length === 0) return [];
  const units = (owner: Side) =>
    s.players[owner].board.filter((u) => passes(u, rule.filter, source)).map((u) => unitRef(owner, u.instanceId));
  const hero = (owner: Side): TargetRef[] => {
    const h = s.players[owner].hero;
    return rule.filter === 'damaged' && h.health >= h.maxHealth ? [] : [heroRef(owner)];
  };
  const enemy = other(side);
  switch (rule.class) {
    case 'ENEMY_MINION':
      return units(enemy);
    case 'ENEMY_CHARACTER':
      return [...units(enemy), ...hero(enemy)];
    case 'FRIENDLY_MINION':
      return units(side);
    case 'FRIENDLY_CHARACTER':
      return [...units(side), ...hero(side)];
    case 'ANY_MINION':
      return [...units(side), ...units(enemy)];
    case 'ANY_CHARACTER':
      return [...units(side), ...hero(side), ...units(enemy), ...hero(enemy)];
  }
}

/**
 * Server-style targeting of a hand card or the hero power. `spellOrAbility`: always needs a
 * target; a battlecry needs one only when there is one (otherwise it is skipped).
 */
export function targetingOf(s: GameSnapshot, name: string, spellOrAbility: boolean, table: TargetTable = DEFAULT_TARGET_TABLE): Targeting | undefined {
  const rule = table[name];
  if (!rule) return RANDOM_TARGET_CARDS.has(name) ? { mode: 'random', required: false, targetClass: null, validTargets: [] } : undefined;
  const card = rule.filter === 'changesStats' ? s.players.self.hand.find((c) => !isHiddenCard(c) && c.name === name) : undefined;
  const source = card && !isHiddenCard(card) && card.type === 'unit' ? { attack: card.attack ?? 0, health: card.health ?? 0 } : undefined;
  const validTargets = legalTargets(s, rule, 'self', source);
  return { mode: 'chosen', required: spellOrAbility || validTargets.length > 0, targetClass: DOMAIN_CLASS[rule.class] ?? null, validTargets };
}

/** The server sends only the four directed classes (§9); ANY_* have no domain value. */
const DOMAIN_CLASS: Partial<Record<TargetClass, DomainTargetClass>> = {
  ENEMY_MINION: 'enemyMinion',
  ENEMY_CHARACTER: 'enemyCharacter',
  FRIENDLY_MINION: 'friendlyMinion',
  FRIENDLY_CHARACTER: 'friendlyCharacter',
};

const sameTarget = (a: TargetRef, b: TargetRef) => a.kind === b.kind && a.side === b.side && (a.kind === 'hero' || (b.kind === 'unit' && a.id === b.id));

/** Spell Breaker tax on spells, not secrets (engine `getSpellTax`). */
function spellCost(card: CardFace, enemy: PlayerState): number {
  if (card.type !== 'spell') return card.manaCost;
  return card.manaCost + enemy.board.filter((u) => u.card.name === 'Spell Breaker').length;
}

/** Engine `checkTarget` (game/targeting.js): no targets first, then a missing one, then a wrong one. */
function checkTarget(targeting: Targeting | undefined, target: TargetRef | undefined): RejectionReason | null {
  if (!targeting || targeting.mode !== 'chosen') return null; // untargeted: the server ignores `target`
  // Nothing to aim at: a spell or ability cannot be cast; a battlecry plays without (target ignored).
  if (targeting.validTargets.length === 0) return targeting.required ? 'noValidTarget' : null;
  if (!target) return targeting.required ? 'targetRequired' : null;
  return targeting.validTargets.some((t) => sameTarget(t, target)) ? null : 'invalidTarget';
}

/**
 * Why the server would refuse `intent` in state `s` (the sender's view), or null when it would
 * accept it. Same codes as the real connection produces.
 */
export function validateIntent(intent: Intent, s: GameSnapshot, table: TargetTable = DEFAULT_TARGET_TABLE): RejectionReason | null {
  const me = s.players.self;
  const enemy = s.players.opponent;
  if (intent.type === 'chat') return intent.text.trim() ? null : 'invalid';
  if (s.result) return 'gameOver'; // emotes too: not relayed after the end (PROTOCOL §2.4)
  if (intent.type === 'emote') return null;
  if (intent.type === 'surrender') return null;
  if (s.activeSide !== 'self') return 'notYourTurn';
  switch (intent.type) {
    case 'endTurn':
      return null;
    case 'playCard': {
      // Engine `getPlayError` (game/gameLogic.js), in its order.
      const card = me.hand.find((c) => c.instanceId !== null && c.instanceId === intent.cardId);
      if (!card || isHiddenCard(card)) return 'stale';
      if (card.name === 'Hand of Fate') return null; // always playable in your turn
      if (card.manaCost > me.mana) return 'notEnoughMana'; // also the Fate Token (cost 99)
      if (card.type === 'secret') return me.secrets.some((x) => x.card?.name === card.name) ? 'secretActive' : null;
      const targeting = targetingOf(s, card.name, card.type !== 'unit', table);
      if (card.type === 'unit') return me.board.length >= BOARD_LIMIT ? 'boardFull' : checkTarget(targeting, intent.target);
      if (card.name === 'Mind Control' && me.board.length >= BOARD_LIMIT) return 'boardFull';
      if (card.name === 'Mind Control' && enemy.board.length === 0) return 'noValidTarget';
      if (card.name === 'Mirror Image' && me.board.length >= BOARD_LIMIT) return 'boardFull';
      if (spellCost(card, enemy) > me.mana) return 'notEnoughMana';
      return checkTarget(targeting, intent.target);
    }
    case 'attack': {
      // Engine `getAttackerError` (game/combatLogic.js): a unit that never attacks, frozen, then
      // "has attacked" (which also covers a unit played this turn); an attack of 0 is allowed.
      const attacker = me.board.find((u) => u.instanceId === intent.attackerId);
      if (!attacker) return 'stale';
      if (attacker.flags.cannotAttack) return 'cannotAttack';
      if (attacker.frozen) return 'frozen';
      const allowed = attacker.flags.attackTwice ? 2 : 1;
      if (attacker.attacksMade >= allowed || attacker.sleeping) return 'cannotAttack';
      const target = intent.target;
      if (target.side !== 'opponent') return 'invalidTarget';
      if (target.kind === 'unit' && !enemy.board.some((u) => u.instanceId === target.id)) return 'stale';
      const taunts = enemy.board.filter((u) => u.taunt);
      if (taunts.length > 0 && !(target.kind === 'unit' && taunts.some((u) => u.instanceId === target.id))) return 'mustAttackTaunt';
      return null;
    }
    case 'heroPower': {
      if (me.hero.ability.usedThisTurn) return 'heroPowerUsed';
      if (me.mana < me.hero.ability.cost) return 'notEnoughMana';
      return checkTarget(targetingOf(s, me.hero.ability.name, true, table), intent.target);
    }
  }
}

/**
 * The hints the server sends with a state for its receiver (agreed contract, A8): `playable` per
 * hand card (with its targets), `targeting` for targeted cards, the hero power's usability and
 * targeting. Returns a copy of `s` with them.
 */
export function withServerHints(s: GameSnapshot, table: TargetTable = DEFAULT_TARGET_TABLE): GameSnapshot {
  const me = s.players.self;
  const hints: ViewerHints = { playable: {}, targeting: {} };
  for (const card of me.hand) {
    if (isHiddenCard(card) || card.instanceId === null) continue;
    const targeting = targetingOf(s, card.name, card.type !== 'unit', table);
    if (targeting) hints.targeting![card.instanceId] = targeting;
    const probe: Intent = { type: 'playCard', intentId: 'hint', cardId: card.instanceId, handIndex: 0 };
    const reason = validateIntent(probe, s, table);
    if (reason === null || reason === 'targetRequired') {
      hints.playable![card.instanceId] = targeting ? { targets: targeting.validTargets, requiresTarget: targeting.required } : {};
    }
  }
  const ability = targetingOf(s, me.hero.ability.name, true, table);
  if (ability) hints.heroPowerTargeting = ability;
  const abilityReason = validateIntent({ type: 'heroPower', intentId: 'hint' }, s, table);
  hints.heroPower = {
    usable: abilityReason === null || abilityReason === 'targetRequired',
    ...(ability ? { targets: ability.validTargets, requiresTarget: ability.required } : {}),
  };
  return { ...s, hints };
}
