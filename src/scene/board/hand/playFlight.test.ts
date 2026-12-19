import { describe, expect, it } from 'vitest';
import type { HandCard } from '../../../domain/cards';
import { cardRef, entityKey, unitRef } from '../../../domain/entities';
import { makeEvent, type GameEvent, type GameEventMap, type GameEventType } from '../../../domain/events';
import { applyEvents } from '../../../domain/reducer';
import { createPlayer, createSnapshot, type GameSnapshot } from '../../../domain/snapshot';
import { devCard, devUnit, withBoard } from '../../../dev/scripts/scriptBuilder';
import type { Cue, CueMap } from '../../../match/cues';
import { Director } from '../../../match/director/Director';
import { DEFAULT_BEAT_RULES } from '../../../match/presenters';
import { manaBarRect } from '../mana/manaLayout';
import { ribbonScale, ribbonText } from '../shared/cardNameFit';
import { CARD_ASPECT, fanPoses, fanSpecFor, fitFanToBar, revealPose, type CardPose } from './handFan';
import { HandPoses } from './handPoses';
import { flightFrame, flightPlan, newFlightFrame } from './playFlight';

const knight = devUnit('Knight', 'knight', 3, 3);
const ogre = devUnit('Ogre', 'ogre', 4, 4);
const golem = devUnit('Earth Golem', 'earthGolem', 2, 6, { cost: 4 });
const dragon = devUnit('Fire Dragon', 'fireDragon', 8, 12, { rarity: 'legendary', cost: 8 });
const fireball = devCard('Fireball', 'fireball', { cost: 4, effect: 'Deal 6 damage.' });
const nova = devCard('Arcane Burst', 'arcaneBurst', { cost: 2 });
const trap = devCard('Ice Trap', 'iceTrap', { type: 'secret', cost: 2 });
const hidden = (id: string, type?: 'secret'): HandCard => ({ instanceId: id, hidden: true, ...(type ? { type } : {}) }) as HandCard;

function base(): GameSnapshot {
  let s = createSnapshot({
    gameId: 'flights',
    turn: 6,
    activeSide: 'opponent',
    players: {
      self: createPlayer('self', { mana: 10, maxMana: 10, deckSize: 10, hand: [nova] }),
      opponent: createPlayer('opponent', {
        mana: 10,
        maxMana: 10,
        deckSize: 10,
        hand: [hidden(golem.instanceId), hidden(dragon.instanceId), hidden(fireball.instanceId as string), hidden(trap.instanceId as string, 'secret')],
      }),
    },
  });
  s = withBoard(s, 'self', [knight]);
  s = withBoard(s, 'opponent', [ogre]);
  return s;
}

let seq = 0;
function ev<T extends GameEventType>(type: T, fields: GameEventMap[T]): GameEvent {
  seq += 1;
  return makeEvent(type, seq, fields) as unknown as GameEvent;
}

/** Plays one server push through the real director; every cue with its time since the push. */
function run(input: GameEvent[]): Array<{ cue: Cue; t: number }> {
  const initial = base();
  const events = input.map((e, i) => ({ ...e, seq: initial.seq + 1 + i }));
  const out: Array<{ cue: Cue; t: number }> = [];
  let t = 0;
  const director = new Director({ rules: DEFAULT_BEAT_RULES, initial, onCue: (cue) => out.push({ cue, t }) });
  director.ingest(events, applyEvents(initial, events));
  for (let i = 0; i < 60 * 20 && director.status.busy; i += 1) {
    director.tick(1 / 120);
    t += 1 / 120;
  }
  return out;
}

const STEP = 1 / 120 + 1e-6;
const playOf = (cues: Array<{ cue: Cue; t: number }>) => cues.find((c) => c.cue.name === 'card.play') as { cue: Extract<Cue, { name: 'card.play' }>; t: number };
const timeOf = (cues: Array<{ cue: Cue; t: number }>, pick: (c: Cue) => boolean) => cues.find((c) => pick(c.cue))?.t;

describe('card.play flights follow the play presenter', () => {
  it('an opponent unit lands on its slot exactly when unit.summon drops the token (common and legendary)', () => {
    for (const unit of [golem, dragon]) {
      const cues = run([
        ev('cardPlayed', { side: 'opponent', card: unit, handIndex: unit === golem ? 0 : 1, cost: unit.manaCost, extraCost: 0 }),
        ev('manaChanged', { side: 'opponent', mana: 10 - unit.manaCost, maxMana: 10, delta: -unit.manaCost, pendingOverload: 0, reason: 'cardPlayed', source: null }),
        ev('unitSummoned', { side: 'opponent', unit, position: 1, reason: 'played', source: null }),
      ]);
      const play = playOf(cues);
      const plan = flightPlan(play.cue.params);
      expect(plan).not.toBeNull();
      const summonAt = timeOf(cues, (c) => c.name === 'unit.summon')! - play.t;
      expect(Math.abs(plan!.end - summonAt)).toBeLessThanOrEqual(STEP);
      expect(plan!.exit).toBe('slot');
      // Readable: face up and still at the reveal spot for a good part of the reveal.
      expect(plan!.exitAt - plan!.flyIn).toBeGreaterThanOrEqual(0.25);
    }
  });

  it("an opponent's aimed spell waits for its arrow and dissolves as the cast leaves from it", () => {
    const K = unitRef('self', knight.instanceId);
    const source = cardRef('opponent', fireball.instanceId as string);
    const cues = run([
      ev('cardPlayed', { side: 'opponent', card: fireball, handIndex: 2, cost: 4, extraCost: 0, target: K, targetMode: 'chosen' }),
      ev('manaChanged', { side: 'opponent', mana: 6, maxMana: 10, delta: -4, pendingOverload: 0, reason: 'cardPlayed', source }),
      ev('spellCast', { side: 'opponent', card: fireball, targets: [K], target: K, targetMode: 'chosen' }),
      ev('damage', { target: K, amount: 6, health: -3, lethal: true, source }),
      ev('unitDied', { unit: K, card: knight, cause: 'damage' }),
    ]);
    const play = playOf(cues);
    const plan = flightPlan(play.cue.params)!;
    const aim = cues.find((c) => c.cue.name === 'aim.show') as { cue: Extract<Cue, { name: 'aim.show' }>; t: number };
    expect(entityKey(aim.cue.params.from)).toBe(`card:${fireball.instanceId}`);
    // The arrow is drawn while the card stands at the reveal spot.
    expect(aim.t - play.t).toBeGreaterThanOrEqual(plan.flyIn - STEP);
    expect(aim.t - play.t + aim.cue.params.duration).toBeLessThanOrEqual(plan.exitAt + STEP);
    const castAt = timeOf(cues, (c) => c.name === 'fx.effect' && c.params.source !== null && entityKey(c.params.source) === `card:${fireball.instanceId}`)! - play.t;
    expect(Math.abs(plan.exitAt - castAt)).toBeLessThanOrEqual(2 * STEP);
    expect(plan.exit).toBe('dissolve');
  });

  it('a hidden opponent secret reaches the secret zone face down when secret.set shows it', () => {
    const shown = hidden(trap.instanceId as string, 'secret');
    const cues = run([
      ev('cardPlayed', { side: 'opponent', card: shown, handIndex: 3, cost: 2, extraCost: 0 }),
      ev('manaChanged', { side: 'opponent', mana: 8, maxMana: 10, delta: -2, pendingOverload: 0, reason: 'cardPlayed', source: null }),
      ev('secretSet', { side: 'opponent', secret: shown }),
    ]);
    const play = playOf(cues);
    const plan = flightPlan(play.cue.params)!;
    const setAt = timeOf(cues, (c) => c.name === 'secret.set')! - play.t;
    expect(Math.abs(plan.end - setAt)).toBeLessThanOrEqual(STEP);
    expect(plan.exit).toBe('secret');
  });

  it('an own card played without a drag takes the short path; its cast starts when the beat lets go', () => {
    const source = cardRef('self', nova.instanceId as string);
    const cues = run([
      ev('cardPlayed', { side: 'self', card: nova, handIndex: 0, cost: 2, extraCost: 0 }),
      ev('manaChanged', { side: 'self', mana: 8, maxMana: 10, delta: -2, pendingOverload: 0, reason: 'cardPlayed', source }),
      ev('spellCast', { side: 'self', card: nova, targets: [unitRef('opponent', ogre.instanceId)] }),
      ev('damage', { target: unitRef('opponent', ogre.instanceId), amount: 2, health: 2, lethal: false, source }),
    ]);
    const play = playOf(cues);
    const plan = flightPlan(play.cue.params)!;
    const castAt = timeOf(cues, (c) => c.name === 'fx.effect' && c.params.source !== null && entityKey(c.params.source) === `card:${nova.instanceId}`)! - play.t;
    expect(Math.abs(plan.exitAt - castAt)).toBeLessThanOrEqual(2 * STEP);
    expect(plan.end).toBeLessThan(0.7);
  });

  it('a released own spell pauses where it was dropped; a released unit needs no flight', () => {
    const cue = (as: CueMap['card.play']['as']) => ({ side: 'self' as const, as, fromPending: true, revealFor: 0, target: null });
    expect(flightPlan(cue('unit'))).toBeNull();
    const spell = flightPlan(cue('spell'))!;
    expect(spell.reveal).toBe(false);
    expect(spell.flyIn).toBe(0);
    expect(spell.exitAt).toBeGreaterThan(0.1);
  });
});

describe('flight frames', () => {
  const from: CardPose = { x: 0.2, y: 0.55, roll: 0.05, h: 0.12, z: 0.1 };
  const to: CardPose = { x: 0.1, y: 0.1, roll: 0, h: 0.1, z: 0.5 };
  const reveal = revealPose(16 / 9, 'opponent', fanSpecFor(1920, 1080));
  const plan = flightPlan({ side: 'opponent', as: 'spell', fromPending: false, revealFor: 0.88, target: null })!;

  it('leaves face down from the back, turns over, holds readable, then dissolves to nothing', () => {
    const out = newFlightFrame();
    flightFrame(plan, 0, from, reveal, to, false, true, false, out);
    expect(out.flip).toBe(1);
    expect(out.pose.x).toBeCloseTo(from.x, 6);
    flightFrame(plan, (plan.flyIn + plan.exitAt) / 2, from, reveal, to, false, true, false, out);
    expect(out.flip).toBe(0);
    expect(out.pose).toEqual(reveal);
    expect(out.scale).toBe(1);
    flightFrame(plan, plan.end, from, reveal, to, false, true, false, out);
    expect(out.scale).toBeCloseTo(0, 6);
  });

  it('reduced motion cuts: no travel, the card stands at its spot until its exit, then it is gone', () => {
    const out = newFlightFrame();
    flightFrame(plan, 0, from, reveal, to, false, true, true, out);
    expect(out.pose).toEqual(reveal);
    expect(out.flip).toBe(0);
    flightFrame(plan, plan.exitAt + 0.01, from, reveal, to, false, true, true, out);
    expect(out.scale).toBe(0);
  });

  it('the reveal is big enough to read name and cost (1920×1080 and 844×390) and stays on screen', () => {
    for (const [w, h] of [
      [1920, 1080],
      [844, 390],
    ]) {
      const p = revealPose(w / h, 'opponent', fanSpecFor(w, h));
      // Card height in CSS px: ≥ 150 px on a phone, ≥ 400 px on desktop.
      expect(p.h * h).toBeGreaterThanOrEqual(h < 560 ? 150 : 400);
      expect(p.x - (p.h * CARD_ASPECT) / 2).toBeGreaterThan(-(w / h) / 2);
      expect(Math.abs(p.y) + p.h / 2).toBeLessThan(0.5);
    }
  });

  it('hand poses keep the last drawn pose (own by id, backs by index, the roll of a back mirrored)', () => {
    const poses = new HandPoses();
    poses.setOwn('a', 1, 2, 0.1, 0.3, 0.2);
    poses.setBack(2, 0.5, 0.45, 0.02, 0.12, 0.06);
    const out: CardPose = { x: 0, y: 0, roll: 0, h: 0, z: 0 };
    expect(poses.ownPose('a', out)).toBe(true);
    expect(out).toEqual({ x: 1, y: 2, roll: 0.1, h: 0.3, z: 0.2 });
    expect(poses.backPose(2, out)).toBe(true);
    expect(out.roll).toBe(-0.02);
    expect(poses.ownPose('missing', out)).toBe(false);
  });
});

describe('the fan stays left of the own mana bar', () => {
  it('a full hand of 10 never runs under the bar on phones (667×375, 844×390) or desktop', () => {
    for (const [w, h] of [
      [667, 375],
      [844, 390],
      [1366, 768],
      [1920, 1080],
    ]) {
      const bar = manaBarRect(w, h);
      const spec = fitFanToBar(fanSpecFor(w, h), bar.left / w);
      const a = w / h;
      for (const p of fanPoses(10, a, spec)) {
        // Rightmost corner of the rolled card, in CSS px.
        const half = (p.h * CARD_ASPECT) / 2;
        const right = p.x + half * Math.cos(p.roll) + (p.h / 2) * Math.abs(Math.sin(p.roll));
        expect((right / a + 0.5) * w).toBeLessThan(bar.left);
      }
    }
  });
});

describe('card names on the ribbon', () => {
  it('stay one line: real long names are kept whole and shrunk to fit; only absurd ones get an ellipsis', () => {
    for (const name of ['Ancient Colossus', 'Celestial Healer', 'Mystic Chronicler', 'Elven Commander Spell']) expect(ribbonText(name)).toBe(name);
    expect(ribbonText('A Name Far Too Long To Ever Fit The Ribbon')).toMatch(/\u2026$/);
    expect(ribbonScale(0.8)).toBe(1);
    expect(ribbonScale(1.6)).toBeCloseTo(1.12 / 1.6, 6);
    expect(ribbonScale(5)).toBe(0.62);
  });
});
