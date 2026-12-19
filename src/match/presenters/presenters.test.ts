import { beforeEach, describe, expect, it } from 'vitest';
import { cardRef, heroRef, unitRef, type EntityRef } from '../../domain/entities';
import { GAME_EVENT_TYPES, makeEvent, type GameEvent, type GameEventMap, type GameEventType } from '../../domain/events';
import { applyEvents } from '../../domain/reducer';
import { createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import { devCard, devUnit, withBoard } from '../../dev/scripts/scriptBuilder';
import type { Cue, CueName } from '../cues';
import { Director, type BeatInfo, type DesyncInfo } from '../director/Director';
import { DEFAULT_BEAT_RULES, TIMINGS } from './index';

// ── fixture board ────────────────────────────────────────────────────────────
const knight = devUnit('Knight', 'knight', 3, 3);
const golem = devUnit('Earth Golem', 'earthGolem', 2, 6);
const imp = devUnit('Imp', 'imp', 1, 1);
const ogre = devUnit('Ogre', 'ogre', 4, 4);
const wisp = devUnit('Wisp', 'wisp', 1, 2);
const archon = devUnit('Archon', 'archon', 8, 8, { rarity: 'legendary', cost: 8 });
const recruit = devUnit('Recruit', 'recruit', 2, 2, { cost: 2 });
const fireball = devCard('Fireball', 'fireball', { cost: 4 });
const flamestrike = devCard('Flamestrike', 'flamestrike', { cost: 7 });
const trap = devCard('Ice Trap', 'iceTrap', { type: 'secret', cost: 2 });

function base(): GameSnapshot {
  let s = createSnapshot({
    gameId: 'presenters',
    turn: 6,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { mana: 10, maxMana: 10, deckSize: 10, hand: [recruit, fireball, flamestrike, archon, trap] }),
      opponent: createPlayer('opponent', { mana: 6, maxMana: 6, deckSize: 10, hand: [{ instanceId: 'oh1', hidden: true }] }),
    },
  });
  s = withBoard(s, 'self', [knight, golem]);
  s = withBoard(s, 'opponent', [imp, ogre, wisp]);
  return s;
}

const K = unitRef('self', knight.instanceId);
const G = unitRef('self', golem.instanceId);
const I = unitRef('opponent', imp.instanceId);
const O = unitRef('opponent', ogre.instanceId);
const W = unitRef('opponent', wisp.instanceId);
const OH = heroRef('opponent');
const SH = heroRef('self');

interface Run {
  beats: BeatInfo[];
  cues: Array<{ cue: Cue; beatId: number; t: number }>;
  desyncs: DesyncInfo[];
  director: Director;
  final: GameSnapshot;
}

/** Plays events through the real director with the default rules until idle. */
function play(input: GameEvent[], initial: GameSnapshot = base(), opts: { reducedMotion?: boolean } = {}): Run {
  // One server push: consecutive seqs right after the snapshot (a gap would be held back, B2).
  const events = input.map((e, i) => ({ ...e, seq: initial.seq + 1 + i }));
  const beats: BeatInfo[] = [];
  const cues: Run['cues'] = [];
  const desyncs: DesyncInfo[] = [];
  let t = 0;
  const director = new Director({
    rules: DEFAULT_BEAT_RULES,
    initial,
    onBeatStart: (b) => beats.push(b),
    onCue: (cue, meta) => cues.push({ cue, beatId: meta.beatId, t }),
    onDesync: (d) => desyncs.push(d),
  });
  if (opts.reducedMotion) director.setReducedMotion(true);
  const final = applyEvents(initial, events);
  director.ingest(events, final);
  for (let i = 0; i < 60 * 30 && director.status.busy; i += 1) {
    director.tick(1 / 60);
    t += 1 / 60;
  }
  return { beats, cues, desyncs, director, final };
}

let seq = 0;
beforeEach(() => {
  seq = 0;
});
function ev<T extends GameEventType>(type: T, fields: GameEventMap[T]): GameEvent {
  seq += 1;
  return makeEvent(type, seq, fields) as unknown as GameEvent;
}
const names = (r: Run): CueName[] => r.cues.map((c) => c.cue.name);
const cuesOf = <N extends CueName>(r: Run, name: N) => r.cues.filter((c) => c.cue.name === name).map((c) => c.cue as Extract<Cue, { name: N }>);

// ── a sample of every event type, on the fixture board ───────────────────────
function sample(type: GameEventType): GameEvent[] {
  const card = (id: string) => cardRef('self', id);
  switch (type) {
    case 'gameStarted':
      return [ev('gameStarted', { firstSide: 'self' })];
    case 'turnStarted':
      return [ev('turnStarted', { side: 'self', turn: 7 })];
    case 'turnEnded':
      return [ev('turnEnded', { side: 'self' })];
    case 'gameOver':
      return [ev('damage', { target: OH, amount: 30, health: 0, lethal: true, source: K }), ev('gameOver', { winner: 'self', reason: 'heroDefeated', surrenderedBy: null })];
    case 'manaChanged':
      return [ev('manaChanged', { side: 'self', mana: 9, maxMana: 10, delta: -1, pendingOverload: 0, reason: 'other', source: null })];
    case 'overloadScheduled':
      return [ev('overloadScheduled', { side: 'self', amount: 2, total: 2, source: null })];
    case 'bonusManaScheduled':
      return [ev('bonusManaScheduled', { side: 'self', amount: 1, total: 1, source: null })];
    case 'cardDrawn':
      return [ev('cardDrawn', { side: 'self', card: devCard('Drawn', 'drawn'), handIndex: 5, deckSize: 9, source: null })];
    case 'cardBurned':
      return [ev('cardBurned', { side: 'self', card: devCard('Burnt', 'burnt'), deckSize: 9, source: null })];
    case 'fatigue':
      return [ev('fatigue', { side: 'self', amount: 1 }), ev('damage', { target: SH, amount: 1, health: 29, lethal: false, source: null, cause: 'fatigue' })];
    case 'cardAddedToHand':
      return [ev('cardAddedToHand', { side: 'self', card: devCard('Coin', 'coin'), handIndex: 5, reason: 'generated', source: null })];
    case 'cardRemovedFromHand':
      return [ev('cardRemovedFromHand', { side: 'self', card: trap, reason: 'expired' })];
    case 'cardDiscarded':
      return [ev('cardDiscarded', { side: 'self', card: recruit, source: null })];
    case 'cardTransformed':
      return [ev('cardTransformed', { side: 'self', from: recruit, to: devCard('Fate Token', 'fateToken'), handIndex: 0 })];
    case 'cardStolen':
      return [ev('cardStolen', { from: 'opponent', to: 'self', card: devCard('Stolen', 'stolen'), handIndex: 5, burned: false, source: null })];
    case 'cardsShuffledIntoDeck':
      return [ev('cardsShuffledIntoDeck', { side: 'self', cards: [{ instanceId: 'x1', hidden: true }], deckSize: 11, source: null })];
    case 'handRedrawn':
      return [ev('handRedrawn', { side: 'self', returned: [recruit, fireball], kept: [], drawn: [devCard('A', 'a'), devCard('B', 'b')], deckSize: 10 })];
    case 'cardPlayed':
      return [
        ev('cardPlayed', { side: 'self', card: recruit, handIndex: 0, cost: 2, extraCost: 0 }),
        ev('manaChanged', { side: 'self', mana: 8, maxMana: 10, delta: -2, pendingOverload: 0, reason: 'cardPlayed', source: card(recruit.instanceId) }),
        ev('unitSummoned', { side: 'self', unit: recruit, position: 2, reason: 'played', source: null }),
      ];
    case 'unitSummoned':
      return [ev('unitSummoned', { side: 'self', unit: devUnit('Token', 'token', 1, 1), position: 0, reason: 'summoned', source: null })];
    case 'spellCast':
      return [
        ev('cardPlayed', { side: 'self', card: fireball, handIndex: 1, cost: 4, extraCost: 0, target: O, targetMode: 'chosen' }),
        ev('manaChanged', { side: 'self', mana: 6, maxMana: 10, delta: -4, pendingOverload: 0, reason: 'cardPlayed', source: card(fireball.instanceId) }),
        ev('spellCast', { side: 'self', card: fireball, targets: [O], target: O, targetMode: 'chosen' }),
        ev('damage', { target: O, amount: 6, health: -2, lethal: true, source: card(fireball.instanceId) }),
        ev('unitDied', { unit: O, card: ogre, cause: 'damage' }),
      ];
    case 'spellCountered':
      return [
        ev('cardPlayed', { side: 'opponent', card: devCard('Frostbolt', 'frostbolt', { cost: 2 }), handIndex: 0, cost: 2, extraCost: 0 }),
        ev('spellCountered', { side: 'opponent', cardId: null, by: null }),
      ];
    case 'secretSet':
      return [ev('secretSet', { side: 'opponent', secret: { instanceId: 'os1', hidden: true } })];
    case 'secretTriggered':
      return [
        ev('secretTriggered', { side: 'self', secret: trap, trigger: 'unit_attack', triggeredBy: I, targets: [I] }),
        ev('keywordGained', { unit: I, keyword: 'frozen', refreshed: false, source: card(trap.instanceId) }),
      ];
    case 'heroAbilityUsed':
      return [
        ev('heroAbilityUsed', { side: 'self', heroId: 1, abilityName: 'Fireblast', cost: 2, targets: [I], target: I, targetMode: 'chosen' }),
        ev('damage', { target: I, amount: 1, health: 0, lethal: true, source: SH }),
        ev('unitDied', { unit: I, card: imp, cause: 'damage' }),
        ev('manaChanged', { side: 'self', mana: 8, maxMana: 10, delta: -2, pendingOverload: 0, reason: 'heroAbility', source: SH }),
      ];
    case 'triggered':
      return [ev('triggered', { source: K, name: 'Knight', trigger: 'onTurnEnd' }), ev('heal', { target: SH, amount: 2, health: 30, source: K })];
    case 'attackDeclared':
      return [
        ev('attackDeclared', { attacker: K, target: I }),
        ev('damage', { target: I, amount: 3, health: -2, lethal: true, source: K }),
        ev('damage', { target: K, amount: 1, health: 2, lethal: false, source: I, counterAttack: true }),
        ev('unitDied', { unit: I, card: imp, cause: 'damage' }),
      ];
    case 'attackMissed':
      return [ev('attackDeclared', { attacker: K, target: I }), ev('attackMissed', { attacker: K, target: I, counterAttack: false, reason: 'blind' })];
    case 'attackCancelled':
      return [ev('attackDeclared', { attacker: K, target: I }), ev('attackCancelled', { attacker: K, reason: 'secret' })];
    case 'damage':
      return [ev('damage', { target: G, amount: 2, health: 4, lethal: false, source: null })];
    case 'heal':
      return [ev('heal', { target: G, amount: 0, health: 6, source: null })];
    case 'heroHealthSwapped':
      return [ev('heroHealthSwapped', { heroes: [{ side: 'self', health: 30, previousHealth: 30 }, { side: 'opponent', health: 30, previousHealth: 30 }], source: null })];
    case 'statsChanged':
      return [ev('statsChanged', { unit: K, attack: 5, health: 5, maxHealth: 5, attackDelta: 2, healthDelta: 2, reason: 'buff', source: null })];
    case 'keywordGained':
      return [ev('keywordGained', { unit: K, keyword: 'taunt', refreshed: false, source: null })];
    case 'keywordLost':
      return [ev('keywordLost', { unit: K, keyword: 'taunt', source: null })];
    case 'divineShieldBroken':
      return [ev('keywordGained', { unit: G, keyword: 'divineShield', refreshed: false, source: null }), ev('divineShieldBroken', { unit: G, source: null })];
    case 'unitDied':
      return [ev('unitDied', { unit: W, card: wisp, cause: 'destroyed' })];
    case 'unitRemoved':
      return [ev('unitRemoved', { unit: W, card: wisp, reason: 'noRoom' })];
    case 'controlChanged':
      return [ev('controlChanged', { unit: O, from: 'opponent', to: 'self', position: 2, temporary: false, reason: 'mindControl', source: null })];
    case 'unitTransformed':
      return [ev('unitTransformed', { unit: O, into: devUnit('Sheep', 'sheep', 1, 1), position: 1, source: null })];
    case 'unitReturnedToHand':
      return [ev('unitReturnedToHand', { unit: O, side: 'opponent', card: { instanceId: ogre.instanceId, hidden: true }, handIndex: 1, source: null })];
    case 'unknown':
      return [ev('unknown', { wireType: 'futureThing', raw: {} })];
  }
}

/** Event types that only change numbers the HUD reads from the snapshot (no cue of their own). */
const QUIET: ReadonlySet<GameEventType> = new Set<GameEventType>(['unknown', 'overloadScheduled', 'bonusManaScheduled']);

describe('presenters: every event type', () => {
  for (const type of GAME_EVENT_TYPES) {
    it(`${type} is presented, settles on the server state and never desyncs`, () => {
      const r = play(sample(type));
      expect(r.desyncs).toEqual([]);
      expect(r.director.presented).toBe(r.final);
      expect(r.beats.every((b) => b.rule !== 'none')).toBe(true);
      const own = r.beats.filter((b) => b.events.some((e) => e.type === type));
      expect(own.length).toBeGreaterThan(0);
      if (!QUIET.has(type)) expect(r.cues.filter((c) => own.some((b) => b.id === c.beatId)).length).toBeGreaterThan(0);
    });
  }
});

describe('presenters: grouping by cause (A6)', () => {
  it('a 4-target AoE in engine order with deaths and a deathrattle is ONE readable beat under 2.2 s', () => {
    const src = cardRef('self', flamestrike.instanceId);
    const events = [
      ev('cardPlayed', { side: 'self', card: flamestrike, handIndex: 2, cost: 7, extraCost: 0 }),
      ev('manaChanged', { side: 'self', mana: 3, maxMana: 10, delta: -7, pendingOverload: 0, reason: 'cardPlayed', source: src }),
      ev('spellCast', { side: 'self', card: flamestrike, targets: [I, O, W, OH] }),
      // Engine order (PROTOCOL §5.3): unit by unit, each hit followed by its death and on-death.
      ev('damage', { target: I, amount: 4, health: -3, lethal: true, source: src }),
      ev('unitDied', { unit: I, card: imp, cause: 'damage' }),
      ev('damage', { target: O, amount: 4, health: 0, lethal: true, source: src }),
      ev('unitDied', { unit: O, card: ogre, cause: 'damage' }),
      ev('triggered', { source: O, name: 'Ogre', trigger: 'onDeath' }),
      ev('damage', { target: SH, amount: 2, health: 28, lethal: false, source: O }),
      ev('damage', { target: W, amount: 4, health: -2, lethal: true, source: src }),
      ev('unitDied', { unit: W, card: wisp, cause: 'damage' }),
      ev('damage', { target: OH, amount: 4, health: 26, lethal: false, source: src }),
    ];
    const r = play(events);
    expect(r.desyncs).toEqual([]);
    const spell = r.beats.filter((b) => b.events.some((e) => e.type === 'spellCast'));
    expect(spell).toHaveLength(1);
    // The cast, every hit, every death and the deathrattle with its hit are in that beat.
    const inSpell = spell[0].events.map((e) => e.type);
    expect(inSpell.filter((t) => t === 'damage')).toHaveLength(5);
    expect(inSpell.filter((t) => t === 'unitDied')).toHaveLength(3);
    expect(inSpell).toContain('triggered');
    expect(spell[0].duration).toBeLessThan(2.2);
    // Each death shows a crack + rune collapse; the AoE gets an accent.
    expect(cuesOf(r, 'unit.die')).toHaveLength(3);
    expect(cuesOf(r, 'rune.collapse')).toHaveLength(3);
    expect(spell[0].accents).toContain('aoe');
  });

  it('a 4-target AoE in engine order with deaths but no reaction stays under 1.8 s', () => {
    const src = cardRef('self', flamestrike.instanceId);
    const r = play([
      ev('cardPlayed', { side: 'self', card: flamestrike, handIndex: 2, cost: 7, extraCost: 0 }),
      ev('spellCast', { side: 'self', card: flamestrike, targets: [I, O, W, OH] }),
      ev('damage', { target: I, amount: 4, health: -3, lethal: true, source: src }),
      ev('unitDied', { unit: I, card: imp, cause: 'damage' }),
      ev('damage', { target: O, amount: 4, health: 0, lethal: true, source: src }),
      ev('unitDied', { unit: O, card: ogre, cause: 'damage' }),
      ev('damage', { target: W, amount: 4, health: -2, lethal: true, source: src }),
      ev('unitDied', { unit: W, card: wisp, cause: 'damage' }),
      ev('damage', { target: OH, amount: 4, health: 26, lethal: false, source: src }),
    ]);
    const spell = r.beats.filter((b) => b.events.some((e) => e.type === 'spellCast'));
    expect(spell).toHaveLength(1);
    expect(spell[0].duration).toBeLessThan(1.8);
  });

  it('random missiles hitting the same target twice land one after another (review M1)', () => {
    const arrows = devCard('Magic Arrows', 'magicArrows', { cost: 1 });
    const src = cardRef('self', arrows.instanceId);
    const events = [
      ev('cardPlayed', { side: 'self', card: arrows, handIndex: 0, cost: 1, extraCost: 0 }),
      ev('spellCast', { side: 'self', card: arrows, targets: [O, W], targetMode: 'random' }),
      ev('damage', { target: O, amount: 1, health: 3, lethal: false, source: src }),
      ev('damage', { target: O, amount: 1, health: 2, lethal: false, source: src }),
      ev('damage', { target: W, amount: 1, health: 1, lethal: false, source: src }),
    ];
    const commits: number[] = [];
    const hits: Array<{ health: number; board: number; t: number }> = [];
    let t = 0;
    const initial = base();
    const seqd = events.map((e, i) => ({ ...e, seq: initial.seq + 1 + i }));
    const director: Director = new Director({
      rules: DEFAULT_BEAT_RULES,
      initial,
      onCommit: (e) => e.type === 'damage' && commits.push(t),
      onCue: (c) => {
        if (c.name === 'entity.hit' && c.params.target.kind === 'unit' && c.params.target.id === ogre.instanceId) {
          const unit = director.presented.players.opponent.board.find((u) => u.instanceId === ogre.instanceId);
          hits.push({ health: c.params.health, board: unit?.health ?? -1, t });
        }
      },
    });
    director.ingest(seqd, applyEvents(initial, seqd));
    for (let i = 0; i < 600 && director.status.busy; i += 1) {
      director.tick(1 / 120);
      t += 1 / 120;
    }
    expect(commits).toHaveLength(3);
    expect(commits[1] - commits[0]).toBeGreaterThan(0.2);
    // Each hit cue shows the health the board has at that moment.
    expect(hits.map((h) => h.health)).toEqual([3, 2]);
    for (const h of hits) expect(h.board).toBe(h.health);
  });

  it("a continuation beat finishes a cause whose effects came in a later push", () => {
    const src = cardRef('self', flamestrike.instanceId);
    const first = [
      ev('cardPlayed', { side: 'self', card: flamestrike, handIndex: 2, cost: 7, extraCost: 0 }),
      ev('spellCast', { side: 'self', card: flamestrike, targets: [I, OH] }),
      ev('damage', { target: I, amount: 4, health: -3, lethal: true, source: src }),
    ];
    const initial = base();
    const s1 = applyEvents(initial, first);
    const rest = [{ ...ev('unitDied', { unit: I, card: imp, cause: 'damage' }) }, { ...ev('damage', { target: OH, amount: 4, health: 26, lethal: false, source: src }) }];
    const beats: BeatInfo[] = [];
    const desyncs: DesyncInfo[] = [];
    const director = new Director({ rules: DEFAULT_BEAT_RULES, initial, onBeatStart: (b) => beats.push(b), onDesync: (d) => desyncs.push(d) });
    director.ingest(first, s1);
    for (let i = 0; i < 600 && director.status.busy; i += 1) director.tick(1 / 60);
    director.ingest(rest, applyEvents(s1, rest));
    for (let i = 0; i < 600 && director.status.busy; i += 1) director.tick(1 / 60);
    expect(desyncs).toEqual([]);
    expect(beats.map((b) => b.rule)).toContain('continuation');
  });

  it('the second intro line starts after the first one ended (injected voice lengths)', () => {
    const initial = base();
    initial.players.self.hero.image = 'mage';
    const events = [{ ...ev('gameStarted', { firstSide: 'self' }), seq: initial.seq + 1 }];
    const lines: Array<{ side: string; t: number }> = [];
    let t = 0;
    const director = new Director({ rules: DEFAULT_BEAT_RULES, initial, effects: { voiceSeconds: (image) => (image === 'mage' ? 3.84 : 2) }, onCue: (c) => c.name === 'voice.line' && lines.push({ side: c.params.side, t }) });
    director.ingest(events, applyEvents(initial, events));
    for (let i = 0; i < 600 && director.status.busy; i += 1) {
      director.tick(1 / 60);
      t += 1 / 60;
    }
    expect(lines.map((l) => l.side)).toEqual(['self', 'opponent']);
    expect(lines[1].t - lines[0].t).toBeGreaterThanOrEqual(3.84 + 0.2 - 1 / 60);
  });

  it('a 10-event chain commits strictly in server order', () => {
    const src = cardRef('self', flamestrike.instanceId);
    const commits: number[] = [];
    const initial = base();
    const events = [
      ev('cardPlayed', { side: 'self', card: flamestrike, handIndex: 2, cost: 7, extraCost: 0 }),
      ev('manaChanged', { side: 'self', mana: 3, maxMana: 10, delta: -7, pendingOverload: 0, reason: 'cardPlayed', source: src }),
      ev('spellCast', { side: 'self', card: flamestrike, targets: [I, O, W] }),
      ev('damage', { target: I, amount: 1, health: 0, lethal: true, source: src }),
      ev('damage', { target: O, amount: 1, health: 3, lethal: false, source: src }),
      ev('damage', { target: W, amount: 1, health: 1, lethal: false, source: src }),
      ev('unitDied', { unit: I, card: imp, cause: 'damage' }),
      ev('triggered', { source: O, name: 'Ogre', trigger: 'onUnitDeath' }),
      ev('statsChanged', { unit: O, attack: 5, health: 4, maxHealth: 5, attackDelta: 1, healthDelta: 1, reason: 'buff', source: O }),
      ev('triggered', { source: W, name: 'Wisp', trigger: 'onDamageTaken' }),
      ev('heal', { target: W, amount: 1, health: 2, source: W }),
    ];
    const director = new Director({ rules: DEFAULT_BEAT_RULES, initial, onCommit: (e) => commits.push(e.seq) });
    director.ingest(events, applyEvents(initial, events));
    for (let i = 0; i < 600 && director.status.busy; i += 1) director.tick(1 / 60);
    expect(commits).toEqual(events.map((e) => e.seq));
  });
});

describe('presenters: attacks', () => {
  it('a normal attack is snappy: lunge, both hits at impact, the death after', () => {
    const r = play(sample('attackDeclared'));
    const beat = r.beats.find((b) => b.kind === 'attack');
    expect(beat).toBeDefined();
    expect(beat?.duration ?? 9).toBeLessThan(1.6);
    const attack = cuesOf(r, 'unit.attack')[0];
    expect(attack.params).toMatchObject({ attacker: K, target: I });
    expect(attack.params.impactAt).toBeCloseTo(TIMINGS.attack.self.impactAt, 5);
    expect(cuesOf(r, 'unit.die')).toHaveLength(1);
  });

  it('an attack whose hits arrive later winds up, holds, then resumes', () => {
    const initial = base();
    const declared = [ev('attackDeclared', { attacker: K, target: I })];
    const afterDeclare = applyEvents(initial, declared);
    const beats: BeatInfo[] = [];
    const director = new Director({ rules: DEFAULT_BEAT_RULES, initial, onBeatStart: (b) => beats.push(b) });
    director.ingest(declared, afterDeclare);
    for (let i = 0; i < 30; i += 1) director.tick(1 / 60);
    const hits = [ev('damage', { target: I, amount: 3, health: -2, lethal: true, source: K }), ev('unitDied', { unit: I, card: imp, cause: 'damage' })];
    director.ingest(hits, applyEvents(afterDeclare, hits));
    for (let i = 0; i < 300 && director.status.busy; i += 1) director.tick(1 / 60);
    expect(beats.map((b) => b.kind)).toEqual(['attack.windup', 'attack.resume']);
    expect(director.presented.players.opponent.board.some((u) => u.instanceId === imp.instanceId)).toBe(false);
  });

  it('a cancelled attack (secret) pulls back', () => {
    expect(names(play(sample('attackCancelled')))).toContain('unit.attackCancel');
  });

  it('a lethal blow to the hero gets the lethal accent and is remembered as the final blow', () => {
    const r = play(sample('gameOver'));
    expect(r.beats.some((b) => b.accents.includes('lethal'))).toBe(true);
    expect(names(r)).toEqual(expect.arrayContaining(['time.slowMotion', 'camera.focus', 'hero.defeat', 'game.over']));
    const over = cuesOf(r, 'game.over')[0];
    expect(over.params.finalBlow).toMatchObject({ target: 'opponent', source: K, amount: 30 });
    expect(r.director.finalBlow).toMatchObject({ target: 'opponent' });
  });
});

describe('presenters: plays', () => {
  it('a legendary summon gets the full treatment: slam, rune ignite, ley pulse, slow motion', () => {
    const src = cardRef('self', archon.instanceId);
    const r = play([
      ev('cardPlayed', { side: 'self', card: archon, handIndex: 3, cost: 8, extraCost: 0 }),
      ev('manaChanged', { side: 'self', mana: 2, maxMana: 10, delta: -8, pendingOverload: 0, reason: 'cardPlayed', source: src }),
      ev('unitSummoned', { side: 'self', unit: archon, position: 1, reason: 'played', source: null }),
    ]);
    expect(r.beats).toHaveLength(1);
    expect(r.beats[0].kind).toBe('summon.legendary');
    expect(r.beats[0].accents).toContain('legendary');
    const summon = cuesOf(r, 'unit.summon')[0];
    expect(summon.params).toMatchObject({ legendary: true, tier: 'legendary', rarity: 'legendary', card: { name: 'Archon' } });
    expect(names(r)).toEqual(expect.arrayContaining(['card.play', 'rune.ignite', 'ley.pulse', 'time.slowMotion', 'mana.change']));
  });

  it("the opponent's targeted spell shows a chosen aim arrow; a random one says so", () => {
    const bolt = devCard('Frostbolt', 'frostbolt', { cost: 2 });
    const src = cardRef('opponent', bolt.instanceId);
    const opp = (mode: 'chosen' | 'random') => [
      ev('cardPlayed', { side: 'opponent', card: bolt, handIndex: 0, cost: 2, extraCost: 0, target: K, targetMode: mode }),
      ev('manaChanged', { side: 'opponent', mana: 4, maxMana: 6, delta: -2, pendingOverload: 0, reason: 'cardPlayed', source: src }),
      ev('spellCast', { side: 'opponent', card: bolt, targets: [K], target: K, targetMode: mode }),
      ev('damage', { target: K, amount: 3, health: 0, lethal: true, source: src }),
      ev('unitDied', { unit: K, card: knight, cause: 'damage' }),
    ];
    expect(cuesOf(play(opp('chosen')), 'aim.show')[0]?.params).toMatchObject({ to: K, style: 'chosen' });
    expect(cuesOf(play(opp('random')), 'aim.show')[0]?.params).toMatchObject({ to: K, style: 'random' });
  });

  it('the own play the director was told to expect is claimed (played from the pending pose)', () => {
    const initial = base();
    const events = sample('cardPlayed');
    const met: string[] = [];
    const cues: Cue[] = [];
    const director = new Director({ rules: DEFAULT_BEAT_RULES, initial, onExpectationMet: (h) => met.push(h.kind), onCue: (c) => cues.push(c) });
    director.expectOwnAction({ kind: 'playCard', cardId: recruit.instanceId, position: 2 });
    director.ingest(events, applyEvents(initial, events));
    for (let i = 0; i < 300 && director.status.busy; i += 1) director.tick(1 / 60);
    expect(met).toEqual(['playCard']);
    const cardPlay = cues.find((c) => c.name === 'card.play') as Extract<Cue, { name: 'card.play' }>;
    expect(cardPlay.params.fromPending).toBe(true);
  });

  it('a secret is set face down; its reveal plays with a hold', () => {
    expect(names(play(sample('secretSet')))).toContain('secret.set');
    expect(names(play(sample('secretTriggered')))).toEqual(expect.arrayContaining(['secret.reveal', 'unit.keyword']));
  });
});

describe('presenters: turn flow and game over', () => {
  it('a normal turn start is snappy and pulses the ley lines to the units', () => {
    const r = play([
      ev('turnEnded', { side: 'opponent' }),
      ev('turnStarted', { side: 'self', turn: 7 }),
      ev('manaChanged', { side: 'self', mana: 7, maxMana: 7, delta: 7, pendingOverload: 0, reason: 'turnStart', source: null }),
    ]);
    expect(r.beats).toHaveLength(1);
    expect(r.beats[0].kind).toBe('turnStart');
    expect(r.beats[0].hold).toBeLessThan(1.4);
    expect(cuesOf(r, 'ley.pulse').map((c) => c.params.reason)).toEqual(['ready', 'ready']);
  });

  it.each([
    ['surrender', 'opponent'],
    ['disconnect', 'opponent'],
    ['heroDefeated', 'self'],
  ] as const)('game over by %s', (reason, loser) => {
    const winner = loser === 'self' ? 'opponent' : 'self';
    const r = play([ev('gameOver', { winner, reason, surrenderedBy: reason === 'surrender' ? loser : null })]);
    expect(cuesOf(r, 'hero.defeat').map((c) => c.params)).toEqual([expect.objectContaining({ side: loser, reason })]);
    expect(cuesOf(r, 'game.over')).toHaveLength(1);
  });

  it('a draw defeats both heroes', () => {
    const r = play([ev('gameOver', { winner: 'draw', reason: 'draw', surrenderedBy: null })]);
    expect(cuesOf(r, 'hero.defeat').map((c) => c.params.side).sort()).toEqual(['opponent', 'self']);
    expect(cuesOf(r, 'game.over')[0].params.result).toMatchObject({ winner: 'draw' });
  });

  it('fatigue shows the empty deck and the hit in one beat', () => {
    const r = play(sample('fatigue'));
    expect(cuesOf(r, 'hero.fatigue')[0].params).toMatchObject({ side: 'self', amount: 1 });
    expect(r.beats).toHaveLength(1);
  });
});

describe('presenters: spell kills and the legendary slam (accents)', () => {
  const spell = (targets: Array<ReturnType<typeof unitRef>>, hits: Array<{ target: ReturnType<typeof unitRef>; amount: number; health: number; card: ReturnType<typeof devUnit> }>) => {
    const src = cardRef('self', flamestrike.instanceId);
    return [
      ev('cardPlayed', { side: 'self', card: flamestrike, handIndex: 2, cost: 7, extraCost: 0 }),
      ev('manaChanged', { side: 'self', mana: 3, maxMana: 10, delta: -7, pendingOverload: 0, reason: 'cardPlayed', source: src }),
      ev('spellCast', { side: 'self', card: flamestrike, targets, ...(targets.length === 1 ? { target: targets[0], targetMode: 'chosen' as const } : {}) }),
      ...hits.map((h) => ev('damage', { target: h.target, amount: h.amount, health: h.health, lethal: h.health <= 0, source: src })),
      ...hits.filter((h) => h.health <= 0).map((h) => ev('unitDied', { unit: h.target, card: h.card, cause: 'damage' })),
    ];
  };
  const hitStops = (r: Run) => cuesOf(r, 'time.hitStop').map((c) => c.params.ms);

  it("a spell's killing hit on a unit gets a 60 ms hit-stop and a light shake at the hit", () => {
    const r = play(spell([I], [{ target: I, amount: 2, health: -1, card: imp }]));
    expect(hitStops(r)).toEqual([TIMINGS.accents.spellKillHitStopMs]);
    const stop = r.cues.find((c) => c.cue.name === 'time.hitStop')!;
    const hit = r.cues.find((c) => c.cue.name === 'entity.hit')!;
    expect(stop.t).toBeCloseTo(hit.t, 1);
    expect(r.cues.filter((c) => c.cue.name === 'camera.shake' && Math.abs(c.t - stop.t) < 0.02).map((c) => c.cue.params)).toEqual([{ level: 'light' }]);
    expect(r.desyncs).toEqual([]);
  });

  it('a hit that does not kill, or a kill by an attack, gets no spell accent', () => {
    expect(hitStops(play(spell([O], [{ target: O, amount: 2, health: 2, card: ogre }])))).toEqual([]);
    const attack = play([
      ev('attackDeclared', { attacker: K, target: I }),
      ev('damage', { target: I, amount: 3, health: -2, lethal: true, source: K }),
      ev('damage', { target: K, amount: 1, health: 2, lethal: false, source: I }),
      ev('unitDied', { unit: I, card: imp, cause: 'damage' }),
    ]);
    expect(hitStops(attack)).not.toContain(TIMINGS.accents.spellKillHitStopMs);
  });

  it('an area spell killing several units gets ONE hit-stop', () => {
    const two = play(spell([I, W], [{ target: I, amount: 2, health: -1, card: imp }, { target: W, amount: 2, health: 0, card: wisp }]));
    expect(hitStops(two)).toEqual([TIMINGS.accents.spellKillHitStopMs]);
    const three = play(spell([I, O, W], [{ target: I, amount: 4, health: -3, card: imp }, { target: O, amount: 4, health: 0, card: ogre }, { target: W, amount: 4, health: -2, card: wisp }]));
    expect(hitStops(three)).toEqual([TIMINGS.accents.aoeHitStopMs]);
  });

  it('reduced motion drops the spell-kill accent', () => {
    const r = play(spell([I], [{ target: I, amount: 2, health: -1, card: imp }]), base(), { reducedMotion: true });
    expect(names(r).some((n) => n.startsWith('camera.') || n.startsWith('time.'))).toBe(false);
    expect(names(r)).toContain('entity.hit');
  });

  it('the legendary summon shakes the camera at its slam', () => {
    const src = cardRef('self', archon.instanceId);
    const r = play([
      ev('cardPlayed', { side: 'self', card: archon, handIndex: 3, cost: 8, extraCost: 0 }),
      ev('manaChanged', { side: 'self', mana: 2, maxMana: 10, delta: -8, pendingOverload: 0, reason: 'cardPlayed', source: src }),
      ev('unitSummoned', { side: 'self', unit: archon, position: 1, reason: 'played', source: null }),
    ]);
    const summon = r.cues.find((c) => c.cue.name === 'unit.summon')!;
    const shakes = r.cues.filter((c) => c.cue.name === 'camera.shake');
    expect(shakes).toHaveLength(1);
    expect(shakes[0].t - summon.t).toBeCloseTo(TIMINGS.summon.legendary.slamAt, 1);
    expect(play([
      ev('cardPlayed', { side: 'self', card: archon, handIndex: 3, cost: 8, extraCost: 0 }),
      ev('unitSummoned', { side: 'self', unit: archon, position: 1, reason: 'played', source: null }),
    ], base(), { reducedMotion: true }).cues.some((c) => c.cue.name === 'camera.shake')).toBe(false);
  });
});

describe('presenters: policy and safety', () => {
  it('reduced motion drops camera and time cues but keeps everything else', () => {
    const r = play(sample('gameOver'), base(), { reducedMotion: true });
    expect(names(r).some((n) => n.startsWith('camera.') || n.startsWith('time.'))).toBe(false);
    expect(names(r)).toContain('game.over');
  });

  it('every fx.effect carries one outcome per target', () => {
    for (const type of GAME_EVENT_TYPES) {
      for (const fxCue of cuesOf(play(sample(type)), 'fx.effect')) {
        expect(fxCue.params.outcomes?.length, `${fxCue.params.effectId} (${type})`).toBe(fxCue.params.targets.length);
      }
    }
    const spell = cuesOf(play(sample('spellCast')), 'fx.effect').find((c) => c.params.targets.some((t) => t.kind === 'unit' && t.id === ogre.instanceId));
    expect(spell?.params).toMatchObject({ outcomes: ['lethal'], targetMode: 'chosen' });
    const hit = cuesOf(play(sample('attackDeclared')), 'fx.effect').find((c) => c.params.source?.kind === 'unit');
    expect(hit?.params.outcomes).toEqual(['lethal', 'damage']);
  });

  it('no cue points at a unit that never existed', () => {
    const known = new Set<string>([knight, golem, imp, ogre, wisp, archon, recruit].map((u) => u.instanceId));
    for (const type of GAME_EVENT_TYPES) {
      const events = sample(type);
      for (const e of events) {
        if (e.type === 'unitSummoned' && e.unit.instanceId) known.add(e.unit.instanceId);
        if (e.type === 'unitTransformed' && e.into.instanceId) known.add(e.into.instanceId);
      }
      const r = play(events);
      for (const { cue } of r.cues) {
        const refs: EntityRef[] = [];
        JSON.stringify(cue.params, (_key, value: unknown) => {
          if (value && typeof value === 'object' && (value as { kind?: unknown }).kind === 'unit' && 'id' in value) refs.push(value as EntityRef);
          return value;
        });
        for (const ref of refs) if (ref.kind === 'unit') expect(known.has(ref.id), `${cue.name} → ${ref.id} (${type})`).toBe(true);
      }
    }
  });
});
