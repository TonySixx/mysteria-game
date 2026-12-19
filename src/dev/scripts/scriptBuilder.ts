import type { CardFace, HandCard, UnitCard } from '../../domain/cards';
import { cardRef, heroRef, unitRef, type EntityRef, type HeroRef, type TargetRef, type UnitRef } from '../../domain/entities';
import { makeEvent, type GameEvent, type GameEventMap, type GameEventType, type TargetMode } from '../../domain/events';
import { applyEvent, unitFromCard } from '../../domain/reducer';
import { findUnit, type GameSnapshot } from '../../domain/snapshot';
import type { GameOverReason, Keyword, Rarity, Side } from '../../domain/types';

import type { MatchScript, ScriptBatch } from '../../net/MockGameConnection';

/**
 * DSL for scripted matches used by the dev playground and tests. A script is an initial
 * snapshot plus "server pushes" (batches of events). The builder applies every event with the
 * real reducer, so each batch also carries the authoritative snapshot after it, and helpers like
 * `damage()` compute resulting health the way the server would report it.
 */
export type { MatchScript, ScriptBatch };

let idCounter = 0;
export function devId(prefix = 'dev'): string {
  idCounter += 1;
  return `${prefix}${idCounter.toString(36).padStart(4, '0')}`;
}

export interface CardOptions {
  type?: CardFace['type'];
  rarity?: Rarity | null;
  cost?: number;
  effect?: string;
  attack?: number;
  health?: number;
  taunt?: boolean;
  divineShield?: boolean;
}

/** A card face with a fresh instance id. `image` is the art key (camelCase card.image). */
export function devCard(name: string, image: string, opts: CardOptions = {}): CardFace & { instanceId: string } {
  return {
    instanceId: devId('c'),
    name,
    type: opts.type ?? (opts.attack !== undefined ? 'unit' : 'spell'),
    rarity: opts.rarity ?? 'common',
    manaCost: opts.cost ?? 1,
    effect: opts.effect ?? '',
    image,
    ...(opts.attack !== undefined ? { attack: opts.attack, health: opts.health, maxHealth: opts.health } : {}),
  };
}

export function devUnit(name: string, image: string, attack: number, health: number, opts: CardOptions = {}): UnitCard & { instanceId: string } {
  const face = devCard(name, image, { ...opts, type: 'unit', attack, health });
  return {
    ...face,
    attack,
    health,
    maxHealth: health,
    taunt: Boolean(opts.taunt),
    divineShield: Boolean(opts.divineShield),
    frozen: false,
  };
}

/** Puts units on a board in the initial snapshot. */
export function withBoard(snapshot: GameSnapshot, side: Side, units: UnitCard[]): GameSnapshot {
  return {
    ...snapshot,
    players: { ...snapshot.players, [side]: { ...snapshot.players[side], board: units.map((u) => unitFromCard(u)) } },
  };
}

export class BatchBuilder {
  readonly events: GameEvent[] = [];

  constructor(
    private state: GameSnapshot,
    private nextSeq: () => number,
  ) {}

  get snapshot(): GameSnapshot {
    return this.state;
  }

  push<T extends GameEventType>(type: T, fields: GameEventMap[T]): this {
    const event = makeEvent(type, this.nextSeq(), fields) as unknown as GameEvent;
    this.events.push(event);
    this.state = applyEvent(this.state, event);
    return this;
  }

  turn(side: Side, turn: number, mana: number): this {
    this.push('turnEnded', { side: side === 'self' ? 'opponent' : 'self' });
    this.push('turnStarted', { side, turn });
    return this.push('manaChanged', { side, mana, maxMana: mana, delta: mana, pendingOverload: 0, reason: 'turnStart', source: null });
  }

  draw(side: Side, card: HandCard): this {
    const p = this.state.players[side];
    return this.push('cardDrawn', { side, card, handIndex: p.hand.length, deckSize: Math.max(0, p.deckSize - 1), source: null });
  }

  /** Plays a unit from hand onto the board at `position`. */
  playUnit(side: Side, unit: UnitCard, position: number): this {
    const p = this.state.players[side];
    const handIndex = p.hand.findIndex((c) => c.instanceId === unit.instanceId);
    this.push('cardPlayed', { side, card: unit, handIndex, cost: unit.manaCost, extraCost: 0 });
    this.push('manaChanged', { side, mana: p.mana - unit.manaCost, maxMana: p.maxMana, delta: -unit.manaCost, pendingOverload: 0, reason: 'cardPlayed', source: null });
    return this.push('unitSummoned', { side, unit, position, reason: 'played', source: null });
  }

  /** Casts a spell from hand; `effects` adds the events the spell causes (source = the card). */
  castSpell(side: Side, card: CardFace, effects: (b: this, source: EntityRef) => void): this {
    const p = this.state.players[side];
    const handIndex = p.hand.findIndex((c) => c.instanceId === card.instanceId);
    this.push('cardPlayed', { side, card, handIndex, cost: card.manaCost, extraCost: 0 });
    this.push('manaChanged', { side, mana: p.mana - card.manaCost, maxMana: p.maxMana, delta: -card.manaCost, pendingOverload: 0, reason: 'cardPlayed', source: null });
    this.push('spellCast', { side, card });
    effects(this, cardRef(side, card.instanceId ?? 'unknown'));
    return this.sweepDeaths();
  }

  /**
   * A spell as the server sends it (PROTOCOL §5.2): cardPlayed (+ target), mana, spellCast with
   * every unit/hero its effects land on, the effects (source = the card), then the death sweep.
   * `react` adds what happens after the deaths (deathrattles, on-death triggers…).
   */
  spell(
    side: Side,
    card: CardFace,
    opts: { target?: TargetRef | null; targetMode?: TargetMode; targets?: EntityRef[] },
    effects: (b: this, source: EntityRef) => void,
    react?: (b: this) => void,
  ): this {
    const p = this.state.players[side];
    const handIndex = p.hand.findIndex((c) => c.instanceId === card.instanceId);
    const source = cardRef(side, card.instanceId ?? 'unknown');
    const aimed = opts.target ? { target: opts.target, targetMode: opts.targetMode ?? 'chosen' } : {};
    this.push('cardPlayed', { side, card, handIndex, cost: card.manaCost, extraCost: 0, ...aimed });
    this.push('manaChanged', { side, mana: p.mana - card.manaCost, maxMana: p.maxMana, delta: -card.manaCost, pendingOverload: 0, reason: 'cardPlayed', source });
    this.push('spellCast', { side, card, targets: opts.targets ?? (opts.target ? [opts.target] : []), ...aimed });
    effects(this, source);
    this.sweepDeaths();
    react?.(this);
    return this;
  }

  /** A unit's ability fires (`triggered`), then its effects (source = the unit). */
  trigger(source: UnitRef, name: string, trigger: string, effects: (b: this, source: UnitRef) => void, targets?: EntityRef[]): this {
    this.push('triggered', { source, name, trigger, ...(targets ? { targets } : {}) });
    effects(this, source);
    return this.sweepDeaths();
  }

  /** Hero power: heroAbilityUsed, effects (source = the hero), deaths, then the mana change (§5.6). */
  heroPower(side: Side, target: TargetRef | null, effects: (b: this, source: HeroRef) => void): this {
    const p = this.state.players[side];
    const hero = heroRef(side);
    this.push('heroAbilityUsed', {
      side,
      heroId: p.hero.heroId,
      abilityName: p.hero.ability.name,
      cost: p.hero.ability.cost,
      ...(target ? { target, targetMode: 'chosen' as const, targets: [target] } : {}),
    });
    effects(this, hero);
    this.sweepDeaths();
    const after = this.state.players[side];
    return this.push('manaChanged', { side, mana: after.mana - p.hero.ability.cost, maxMana: after.maxMana, delta: -p.hero.ability.cost, pendingOverload: 0, reason: 'heroAbility', source: hero });
  }

  /** Plays a secret face down (the opponent's arrives hidden). */
  setSecret(side: Side, card: CardFace): this {
    const p = this.state.players[side];
    const handIndex = p.hand.findIndex((c) => c.instanceId === card.instanceId);
    const shown: HandCard = side === 'self' ? card : { instanceId: card.instanceId, hidden: true, type: 'secret' };
    this.push('cardPlayed', { side, card: shown, handIndex, cost: card.manaCost, extraCost: 0 });
    this.push('manaChanged', { side, mana: p.mana - card.manaCost, maxMana: p.maxMana, delta: -card.manaCost, pendingOverload: 0, reason: 'cardPlayed', source: null });
    return this.push('secretSet', { side, secret: shown });
  }

  /** A secret fires (revealed to both), then its effects (source = the secret card). */
  revealSecret(side: Side, card: CardFace, trigger: string, triggeredBy: EntityRef | null, effects: (b: this, source: EntityRef) => void, targets?: EntityRef[]): this {
    this.push('secretTriggered', { side, secret: card, trigger, triggeredBy, ...(targets ? { targets } : {}) });
    effects(this, cardRef(side, card.instanceId ?? 'unknown'));
    return this.sweepDeaths();
  }

  /** A unit summoned by an effect (not played). */
  summon(side: Side, unit: UnitCard, position: number, source: EntityRef | null): this {
    return this.push('unitSummoned', { side, unit, position, reason: 'summoned', source });
  }

  keyword(unit: UnitRef, keyword: Keyword, gained: boolean, source: EntityRef | null): this {
    return gained ? this.push('keywordGained', { unit, keyword, refreshed: false, source }) : this.push('keywordLost', { unit, keyword, source });
  }

  /** Attack / health change with the resulting values computed from the current state. */
  buff(unit: UnitRef, attackDelta: number, healthDelta: number, source: EntityRef | null, reason = 'buff'): this {
    const u = findUnit(this.state, unit.id)?.unit;
    if (!u) return this;
    return this.push('statsChanged', {
      unit,
      attack: Math.max(0, u.attack + attackDelta),
      health: u.health + healthDelta,
      maxHealth: u.maxHealth + Math.max(0, healthDelta),
      attackDelta,
      healthDelta,
      reason,
      source,
    });
  }

  /** Empty deck: fatigue + its damage to the hero. */
  fatigue(side: Side, amount: number): this {
    this.push('fatigue', { side, amount });
    return this.damage(heroRef(side), amount, null);
  }

  gameOver(winner: Side | 'draw', reason: GameOverReason): this {
    return this.push('gameOver', { winner, reason, surrenderedBy: reason === 'surrender' && winner !== 'draw' ? (winner === 'self' ? 'opponent' : 'self') : null });
  }

  /** Damage with resulting health computed from the current state (Divine Shield is NOT applied). */
  damage(target: UnitRef | HeroRef, amount: number, source: EntityRef | null): this {
    const current = this.healthOf(target);
    const health = current - amount;
    return this.push('damage', { target, amount, health, lethal: health <= 0, source });
  }

  heal(target: UnitRef | HeroRef, amount: number, source: EntityRef | null): this {
    const current = this.healthOf(target);
    return this.push('heal', { target, amount, health: current + amount, source });
  }

  /** Attack with simultaneous damage; Divine Shield on either side pops instead of taking damage. */
  attack(attacker: UnitRef, target: TargetRef): this {
    this.push('attackDeclared', { attacker, target });
    const a = findUnit(this.state, attacker.id)?.unit;
    if (!a) return this;
    const defender = target.kind === 'unit' ? findUnit(this.state, target.id)?.unit : null;
    const hit = (who: UnitRef | HeroRef, amount: number, from: EntityRef) => {
      if (amount <= 0) return;
      const unit = who.kind === 'unit' ? findUnit(this.state, who.id)?.unit : null;
      if (unit?.divineShield) this.push('divineShieldBroken', { unit: who as UnitRef, source: from });
      else this.damage(who, amount, from);
    };
    hit(target, a.attack, attacker);
    if (defender) hit(attacker, defender.attack, target);
    return this.sweepDeaths();
  }

  /** Announces deaths of every unit at 0 health, like the server's sweep. */
  sweepDeaths(): this {
    for (const side of ['self', 'opponent'] as const) {
      for (const unit of this.state.players[side].board) {
        if (unit.health <= 0) this.push('unitDied', { unit: unitRef(side, unit.instanceId), card: unit.card, cause: 'damage' });
      }
    }
    return this;
  }

  private healthOf(target: UnitRef | HeroRef): number {
    if (target.kind === 'hero') return this.state.players[target.side].hero.health;
    return findUnit(this.state, target.id)?.unit.health ?? 0;
  }
}

export class ScriptBuilder {
  private readonly initial: GameSnapshot;
  private seq: number;
  private state: GameSnapshot;
  private batches: ScriptBatch[] = [];

  constructor(initial: GameSnapshot) {
    this.initial = initial;
    this.state = initial;
    this.seq = initial.seq;
  }

  batch(delayMs: number, fill: (b: BatchBuilder) => void): this {
    const builder = new BatchBuilder(this.state, () => {
      this.seq += 1;
      return this.seq;
    });
    fill(builder);
    this.state = builder.snapshot;
    this.batches.push({ delayMs, events: builder.events, snapshot: this.state });
    return this;
  }

  get current(): GameSnapshot {
    return this.state;
  }

  build(id: string, title: string, description: string): MatchScript {
    return { id, title, description, initial: this.initial, batches: this.batches };
  }
}

export { heroRef, unitRef };
