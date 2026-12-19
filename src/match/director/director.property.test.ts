import { describe, expect, it } from 'vitest';
import { createRng, type Rng } from '../../core/rng';
import { diffSnapshots } from '../../domain/compare';
import { heroRef, unitRef, type TargetRef } from '../../domain/entities';
import type { GameEvent } from '../../domain/events';
import { createHero, createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import { BatchBuilder, devCard, devUnit, type ScriptBatch } from '../../dev/scripts/scriptBuilder';
import { DEFAULT_BEAT_RULES } from '../presenters';
import { Director, type DesyncInfo } from './Director';

/**
 * Property tests: random but legal-looking games (summons, attacks, aimed / random / area spells,
 * deathrattles, buffs, freezes, hero powers, turn changes, fatigue), split into random server
 * pushes and played with random frame times, hurry, reduced motion, hidden tabs and skips. The
 * presented board must always end exactly on the server state, commit every event once and in
 * order, and never report a desync.
 */

const other = (side: Side): Side => (side === 'self' ? 'opponent' : 'self');

function initial(): GameSnapshot {
  return createSnapshot({
    gameId: 'property',
    turn: 1,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { hero: createHero({ heroId: 1 }), maxMana: 10, mana: 10, deckSize: 4 }),
      opponent: createPlayer('opponent', { hero: createHero({ heroId: 2 }), maxMana: 10, mana: 10, deckSize: 4 }),
    },
  });
}

/** One random action on the current state (returns false when the game is over). */
function randomAction(b: BatchBuilder, rng: Rng, turn: { side: Side; n: number }): boolean {
  const s = b.snapshot;
  if (s.result) return false;
  const side = turn.side;
  const foe = other(side);
  const mine = s.players[side].board;
  const theirs = s.players[foe].board;
  const roll = rng.next();
  const targetsOf = (who: Side): TargetRef[] => [...s.players[who].board.map((u) => unitRef(who, u.instanceId)), heroRef(who)];

  if (roll < 0.2 && mine.length < 7) {
    const unit = devUnit('Unit', 'recruit', 1 + Math.floor(rng.next() * 5), 1 + Math.floor(rng.next() * 5), { rarity: rng.pick(['common', 'rare', 'epic', 'legendary'] as const) });
    b.push('cardDrawn', { side, card: unit, handIndex: s.players[side].hand.length, deckSize: s.players[side].deckSize, source: null });
    b.playUnit(side, unit, Math.floor(rng.next() * (mine.length + 1)));
    if (rng.next() < 0.3 && theirs.length > 0) {
      const src = unitRef(side, unit.instanceId);
      const target = rng.pick(targetsOf(foe));
      b.trigger(src, 'Unit', 'battlecry', (t, me) => t.damage(target, 2, me), [target]);
    }
  } else if (roll < 0.45 && mine.length > 0) {
    const attacker = rng.pick(mine);
    const target = rng.pick(targetsOf(foe));
    b.attack(unitRef(side, attacker.instanceId), target);
    // Deathrattles of whatever died.
    for (const e of b.events.slice(-4)) {
      if (e.type === 'unitDied' && rng.next() < 0.5) {
        b.trigger(e.unit, 'Unit', 'deathrattle', (t, me) => {
          if (t.snapshot.players[e.unit.side].board.length < 7) t.summon(e.unit.side, devUnit('Token', 'recruit', 1, 1), 0, me);
          t.damage(heroRef(other(e.unit.side)), 1, me);
        });
      }
    }
  } else if (roll < 0.7) {
    const spell = devCard('Spell', 'fireball', { cost: 1 });
    b.push('cardDrawn', { side, card: spell, handIndex: s.players[side].hand.length, deckSize: s.players[side].deckSize, source: null });
    const kind = rng.next();
    if (kind < 0.4) {
      const target = rng.pick(targetsOf(foe));
      b.spell(side, spell, { target, targetMode: rng.next() < 0.5 ? 'chosen' : 'random' }, (x, src) => {
        x.damage(target, 1 + Math.floor(rng.next() * 6), src);
        if (target.kind === 'unit' && rng.next() < 0.3 && x.snapshot.players[target.side].board.some((u) => u.instanceId === target.id && u.health > 0)) x.keyword(target, 'frozen', true, src);
      });
    } else if (kind < 0.7) {
      const targets = targetsOf(foe);
      b.spell(side, spell, { targets }, (x, src) => {
        for (const t of targets) x.damage(t, 2, src);
      });
    } else {
      const friend = rng.pick(targetsOf(side));
      b.spell(side, spell, { target: friend }, (x, src) => {
        if (friend.kind === 'unit') x.buff(friend, 1, 1, src);
        else x.heal(friend, 2, src);
      });
    }
  } else if (roll < 0.8) {
    const target = rng.pick(targetsOf(foe));
    b.heroPower(side, target, (x, hero) => x.damage(target, 1, hero));
  } else {
    // End of turn.
    turn.side = foe;
    turn.n += 1;
    b.turn(foe, turn.n, Math.min(10, turn.n));
    const p = b.snapshot.players[foe];
    if (p.deckSize > 0) b.draw(foe, { instanceId: `draw-${turn.n}`, hidden: true });
    else b.fatigue(foe, Math.min(5, turn.n));
  }
  // A hero at 0 ends the game, like the server.
  const after = b.snapshot;
  const dead = (['self', 'opponent'] as const).filter((x) => after.players[x].hero.health <= 0);
  if (dead.length > 0) {
    b.gameOver(dead.length === 2 ? 'draw' : other(dead[0]), dead.length === 2 ? 'draw' : 'heroDefeated');
    return false;
  }
  return true;
}

/** A random game, split into random pushes. */
function randomGame(seed: number): { start: GameSnapshot; pushes: ScriptBatch[] } {
  const rng = createRng(seed);
  const start = initial();
  let state = start;
  let seq = start.seq;
  const pushes: ScriptBatch[] = [];
  const turn = { side: 'self' as Side, n: 1 };
  let alive = true;
  for (let i = 0; i < 60 && alive; i += 1) {
    const b = new BatchBuilder(state, () => ++seq);
    const actions = 1 + Math.floor(rng.next() * 3);
    for (let a = 0; a < actions && alive; a += 1) alive = randomAction(b, rng, turn);
    state = b.snapshot;
    if (b.events.length > 0) pushes.push({ delayMs: 0, events: b.events, snapshot: state });
  }
  return { start, pushes };
}

function play(seed: number) {
  const { start, pushes } = randomGame(seed);
  const rng = createRng(seed ^ 0x5bd1e995);
  const desyncs: DesyncInfo[] = [];
  const commits: number[] = [];
  const misaligned: string[] = [];
  let now = 0;
  const director = new Director({
    rules: DEFAULT_BEAT_RULES,
    initial: start,
    onDesync: (d) => desyncs.push(d),
    onCommit: (e: GameEvent) => commits.push(e.seq),
    onCue: (c) => {
      if (c.name === 'fx.effect' && c.params.outcomes?.length !== c.params.targets.length) misaligned.push(c.params.effectId);
    },
    now: () => now,
  });
  const frames = (n: number) => {
    for (let i = 0; i < n; i += 1) {
      const dt = rng.pick([1 / 144, 1 / 60, 1 / 30, 0.1, 0.3]);
      now += dt * 1000;
      director.tick(dt);
    }
  };
  for (const push of pushes) {
    director.ingest(push.events, push.snapshot);
    const r = rng.next();
    if (r < 0.1) director.setHurry(rng.next() < 0.5);
    else if (r < 0.15) director.setReducedMotion(rng.next() < 0.5);
    else if (r < 0.18) {
      director.setVisible(false);
      now += 5000;
      director.setVisible(true);
    }
    frames(Math.floor(rng.next() * 40));
  }
  for (let i = 0; i < 20_000 && director.status.busy; i += 1) {
    now += 1000 / 60;
    director.tick(1 / 60);
  }
  const final = pushes.length > 0 ? pushes[pushes.length - 1].snapshot : start;
  const all = pushes.flatMap((p) => p.events.map((e) => e.seq));
  return { director, desyncs, commits, final, all, events: all.length, misaligned };
}

describe('director properties (generated games)', () => {
  const SEEDS = Array.from({ length: 40 }, (_, i) => 1000 + i * 7919);

  it('the generator produces long, varied games', () => {
    const games = SEEDS.slice(0, 10).map((seed) => randomGame(seed));
    const events = games.flatMap((g) => g.pushes.flatMap((p) => p.events));
    expect(events.length).toBeGreaterThan(500);
    const types = new Set(events.map((e) => e.type));
    for (const t of ['attackDeclared', 'spellCast', 'unitDied', 'triggered', 'heroAbilityUsed', 'turnStarted', 'gameOver'] as const) expect(types).toContain(t);
  });

  it.each(SEEDS)('seed %i: ends on the server state, commits every event once in order, never desyncs', (seed) => {
    const r = play(seed);
    expect(r.events).toBeGreaterThan(0);
    expect(r.director.status.busy).toBe(false);
    expect(r.desyncs).toEqual([]);
    expect(diffSnapshots(r.director.presented, r.final)).toEqual([]);
    // Skips (hidden tab, huge backlog) apply events without beats but still in order, once.
    expect(r.commits).toEqual(r.all);
    // Every effect names one outcome per target.
    expect(r.misaligned).toEqual([]);
  });
});
