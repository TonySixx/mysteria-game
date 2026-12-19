import { beforeAll, describe, expect, it } from 'vitest';
import { GameClock } from '../../core/clock';
import { createHero, createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import type { CueMeta, CueName } from '../../match/cues';
import { createMatchStore } from '../../match/store/matchStore';
import { AudioManager } from '../AudioManager';
import { getSound, loadPack } from '../registry';
import { FakeBackend } from '../testing/fakeBackend';
import type { AudioLogEntry, BusVolumes } from '../types';
import { registerEffects } from '../../vfx/registry';
import { DOUBLE_START_MS, MatchAudio } from './MatchAudio';

const FRAME = 1 / 60;
const VOLUMES: BusVolumes = { master: 1, music: 1, sfx: 1, voice: 1, ui: 1, ambience: 1 };
const unit = (side: 'self' | 'opponent', id: string) => ({ kind: 'unit' as const, side, id });
const hero = (side: 'self' | 'opponent') => ({ kind: 'hero' as const, side });

class FakeCues {
  private handlers = new Set<(name: CueName, params: unknown, meta: CueMeta) => void>();
  onAny(handler: (name: CueName, params: unknown, meta: CueMeta) => void): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
  emit(name: string, params: unknown, meta: Partial<CueMeta> & { catchUp?: boolean } = {}): void {
    for (const handler of this.handlers) handler(name as CueName, params, { beatId: 1, rate: 1, ...meta });
  }
}

function harness(snapshot: GameSnapshot = createSnapshot()) {
  const clock = new GameClock();
  let realMs = 0;
  const backend = new FakeBackend({ now: () => realMs });
  const manager = new AudioManager(backend, getSound, VOLUMES, { now: () => realMs, random: () => 0.5 });
  const cues = new FakeCues();
  const store = createMatchStore(snapshot, { queued: 0, activeBeats: 0, busy: false, inputLocked: false, rate: 1, presentedSeq: 0, authoritativeSeq: 0, waitingForEvents: false });
  const director = { presented: snapshot };
  const audio = new MatchAudio({ cues, clock, store, director }, { sink: manager, now: () => realMs });
  const step = (seconds: number) => {
    const frames = Math.round(seconds / FRAME);
    for (let i = 0; i < frames; i += 1) {
      clock.advance(FRAME);
      realMs += 1000 * FRAME;
      audio.update();
    }
  };
  const played = (prefix = ''): AudioLogEntry[] => manager.log().filter((e) => e.outcome === 'played' && e.id.startsWith(prefix));
  const startClock = (id: string) => audio.timeline.log().filter((e) => e.id === id && e.outcome === 'started');
  return { clock, cues, store, director, manager, backend, audio, step, played, startClock, realMs: () => realMs };
}

beforeAll(async () => {
  await Promise.all([loadPack('match'), loadPack('ui'), loadPack('menu')]);
  // A descriptor that owns its sounds (the content engineer's side of the split).
  registerEffects([
    {
      id: 'test.owned.frostbolt',
      element: 'frost',
      impactAt: 0.5,
      duration: 1,
      hold: 0.5,
      layers: [{ kind: 'projectile', at: 0.1, from: 'source', to: 'target', travel: 0.4, arc: 0.5, model: 'shard' }],
      sound: { start: 'spell.frost.cast', impact: 'spell.frost.impact' },
    },
  ]);
}, 60_000);

describe('MatchAudio — bursts', () => {
  it('an area spell sounds as ONE area hit; its per-target hits do not stack on top', () => {
    const h = harness();
    const targets = ['a', 'b', 'c', 'd', 'e'].map((id) => unit('opponent', id));
    h.cues.emit('fx.effect', { effectId: 'spell.fireball', source: hero('self'), targets, element: 'fire' });
    h.step(0.75);
    targets.forEach((t, i) => {
      h.cues.emit('entity.hit', { target: t, amount: 3, health: 1, lethal: false, heavy: false, source: hero('self'), element: 'fire' });
      h.cues.emit('number.float', { target: t, value: -3, kind: 'damage' });
      h.step(0.045 + i * 0);
    });
    h.step(0.5);
    expect(h.played('spell.fire.aoe')).toHaveLength(1);
    expect(h.played('spell.fire.impact')).toHaveLength(0);
    expect(h.played('unit.impact')).toHaveLength(0);
    expect(h.manager.log().filter((e) => e.outcome === 'limited')).toHaveLength(0);
  });

  it('an area spell resolved as sub-cues per target ripples: clear first hit, decaying, capped — never clipped by the limiter', () => {
    const h = harness();
    const targets = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => unit('opponent', id));
    for (const t of targets) {
      h.cues.emit('fx.effect', { effectId: 'spell.fireball', source: hero('self'), targets: [t], element: 'fire' });
      h.step(0.045);
    }
    h.step(1.2);
    const impacts = h.played('spell.fire.impact');
    expect(impacts.length).toBe(4);
    const volumes = impacts.map((e) => e.volume ?? 0);
    for (let i = 1; i < volumes.length; i += 1) expect(volumes[i]).toBeLessThan(volumes[i - 1]);
    expect(volumes[3] / volumes[0]).toBeCloseTo(0.55, 1);
    expect(h.manager.log().filter((e) => e.outcome === 'limited' || e.outcome === 'dropped')).toHaveLength(0);
  });

  it('one hit reported by several cues in the same tick sounds once', () => {
    const h = harness();
    const target = unit('opponent', 'x');
    h.cues.emit('entity.hit', { target, amount: 2, health: 3, lethal: false, heavy: false, source: null, element: null });
    h.cues.emit('number.float', { target, value: -2, kind: 'damage' });
    h.step(0.1);
    expect(h.played('unit.impact.light')).toHaveLength(1);
    expect(h.played('unit.impact.heavy')).toHaveLength(0);
  });

  it('a shield pop replaces the hit it absorbed', () => {
    const h = harness();
    const target = unit('opponent', 'x');
    h.cues.emit('unit.shieldPop', { unit: target, source: null });
    h.cues.emit('entity.hit', { target, amount: 0, health: 3, lethal: false, heavy: false, source: null, element: null });
    h.step(0.1);
    expect(h.played('unit.shield.break')).toHaveLength(1);
    expect(h.played('unit.impact')).toHaveLength(0);
  });

  it('mass deaths: at most three shatters, staggered, decaying', () => {
    const h = harness();
    for (const id of ['a', 'b', 'c', 'd', 'e']) h.cues.emit('unit.die', { unit: unit('opponent', id), card: {}, cause: 'damage', crackFor: 0.3 });
    h.step(0.8);
    const deaths = h.played('unit.death');
    expect(deaths).toHaveLength(3);
    const starts = h.startClock('unit.death').map((e) => e.due);
    for (let i = 1; i < starts.length; i += 1) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(0.03 - 1e-9);
    const v = deaths.map((e) => e.volume ?? 0);
    expect(v[1]).toBeLessThan(v[0]);
    expect(v[2]).toBeLessThan(v[1]);
  });
});

describe('MatchAudio — timing', () => {
  it('melee attack: wind-up peaks at the wind-up, the dash peaks at contact, heavy contact sounds heavy', () => {
    const h = harness();
    const attacker = unit('self', 'att');
    const target = unit('opponent', 'def');
    h.cues.emit('unit.attack', { attacker, target, windup: 0.14, impactAt: 0.34, duration: 0.8, heavy: true, lethal: false, resume: false });
    h.step(0.34);
    h.cues.emit('entity.hit', { target, amount: 6, health: 1, lethal: false, heavy: true, source: attacker, element: null });
    h.cues.emit('entity.hit', { target: attacker, amount: 2, health: 3, lethal: false, heavy: false, source: target, element: null });
    h.step(0.3);
    const log = h.audio.timeline.log();
    const windup = log.find((e) => e.id === 'unit.attack.windup');
    const dash = log.find((e) => e.id === 'unit.attack.dash');
    expect(windup?.due).toBeCloseTo(0.14, 5);
    expect(dash?.due).toBeCloseTo(0.34, 5);
    for (const e of [windup, dash]) {
      expect(e?.outcome).toBe('started');
      expect(Math.abs(e?.error ?? 1)).toBeLessThanOrEqual(0.0081);
    }
    expect(h.played('unit.impact.heavy')).toHaveLength(1);
    expect(h.played('unit.impact.light')).toHaveLength(1);
  });

  it('legendary summon: the arrival hit lands on the slam even though its pre-roll is longer', () => {
    const h = harness();
    h.cues.emit('unit.summon', { unit: unit('self', 'leg'), card: { cost: 8, rarity: 'legendary' }, position: 0, legendary: true, tier: 'legendary', rarity: 'legendary', reason: 'played', slamAt: 0.42 });
    h.step(1);
    const entry = h.startClock('unit.summon.legendary')[0];
    expect(entry.due).toBeCloseTo(0.42, 5);
    expect(entry.offset).toBeGreaterThan(0.3);
    expect(entry.error).toBe(0);
  });

  it('summon weight follows the card: cheap common light, expensive heavy, rare/epic sweetener', () => {
    const h = harness();
    h.cues.emit('unit.summon', { unit: unit('self', 'a'), card: { cost: 2, rarity: 'common' }, position: 0, legendary: false, tier: 'common', reason: 'played', slamAt: 0.16 });
    h.step(1);
    h.cues.emit('unit.summon', { unit: unit('self', 'b'), card: { cost: 6, rarity: 'rare' }, position: 1, legendary: false, tier: 'rare', reason: 'played', slamAt: 0.2 });
    h.step(1);
    expect(h.played('unit.summon.light')).toHaveLength(1);
    expect(h.played('unit.summon.heavy')).toHaveLength(1);
    expect(h.played('unit.summon.rare')).toHaveLength(1);
    expect(h.played('unit.summon.charge')).toHaveLength(2);
  });

  it('intro voices never overlap: the second line waits for the first', () => {
    const snapshot = createSnapshot({ players: { self: createPlayer('self', { hero: createHero({ image: 'mage' }) }), opponent: createPlayer('opponent', { hero: createHero({ image: 'priest', heroId: 2 }) }) } });
    const h = harness(snapshot);
    h.cues.emit('game.start', { firstSide: 'self', duration: 4.1 }, { beatId: 0 });
    h.step(0.8);
    h.cues.emit('voice.line', { side: 'self', heroImage: 'mage', line: 'intro' }, { beatId: 0 });
    h.step(1.6);
    h.cues.emit('voice.line', { side: 'opponent', heroImage: 'priest', line: 'intro' }, { beatId: 0 });
    h.step(4);
    const voices = h.startClock('voice.intro.mage').concat(h.startClock('voice.intro.priest'));
    expect(voices).toHaveLength(2);
    expect(voices[1].at - voices[0].at).toBeGreaterThanOrEqual(3.84);
    expect(h.played('match.start')).toHaveLength(1);
  });

  it('first-generation director (no voice.line): speaks both intro lines itself', () => {
    const h = harness();
    h.cues.emit('game.start', { firstSide: 'opponent' }, { beatId: 0 });
    h.step(6);
    expect(h.played('voice.intro.')).toHaveLength(2);
  });

  it('cues replayed during catch-up are silent; a resync drops what was scheduled', () => {
    const h = harness();
    h.cues.emit('card.draw', { side: 'self', fromDeck: true }, { catchUp: true });
    h.cues.emit('unit.die', { unit: unit('opponent', 'z'), card: {}, cause: 'damage', crackFor: 0.5 });
    h.cues.emit('board.resync', { reason: 'test' });
    h.step(1);
    expect(h.played()).toHaveLength(0);
  });

  it('unknown cues and malformed parameters are harmless', () => {
    const h = harness();
    h.cues.emit('something.new', { foo: 1 });
    h.cues.emit('unit.attack', {});
    h.cues.emit('entity.hit', { target: 'nope' });
    h.cues.emit('fx.effect', { effectId: 42 });
    h.cues.emit('sfx.play', { id: 'not.a.sound' });
    expect(() => h.step(0.5)).not.toThrow();
  });
});

describe('MatchAudio — store driven', () => {
  it('heartbeat below 11 health, warning when crossing, stops when healed or the match ends', () => {
    const h = harness();
    const setHealth = (health: number, result: GameSnapshot['result'] = null) => {
      const s = h.store.getState().presented;
      const presented = { ...s, result, players: { ...s.players, self: { ...s.players.self, hero: { ...s.players.self.hero, health } } } };
      h.store.setState({ presented });
    };
    setHealth(12);
    expect(h.played('hero.lowHealth')).toHaveLength(0);
    setHealth(9);
    expect(h.played('hero.lowHealth.warning')).toHaveLength(1);
    expect(h.played('hero.lowHealth.loop')).toHaveLength(1);
    const loop = h.played('hero.lowHealth.loop')[0].handle ?? -1;
    setHealth(8);
    expect(h.played('hero.lowHealth.loop')).toHaveLength(1);
    setHealth(15);
    expect(h.backend.stops.some((s) => s.handle === loop)).toBe(true);
    setHealth(5);
    expect(h.played('hero.lowHealth.loop')).toHaveLength(2);
    setHealth(5, { winner: 'opponent', reason: 'heroDefeated' } as GameSnapshot['result']);
    expect(h.manager.activeVoices().some((v) => v.id === 'hero.lowHealth.loop')).toBe(false);
  });

  it('own input: pickup, target lock, invalid, cancel', () => {
    const h = harness();
    const target = unit('opponent', 't');
    h.store.setState({ interaction: { mode: 'attack', attackerId: 'a', armed: true, targets: [target], hoverTarget: null } });
    h.store.setState({ interaction: { mode: 'attack', attackerId: 'a', armed: true, targets: [target], hoverTarget: target } });
    h.store.setState({ interaction: { mode: 'idle' }, feedback: { kind: 'cancelled', at: 1 } });
    h.store.setState({ feedback: { kind: 'blocked', reason: 'locked', at: 2 } });
    h.store.setState({ interaction: { mode: 'card', cardId: 'c', handIndex: 0, armed: false, isUnit: true, requiresTarget: false, targets: [], slot: null, overBoard: false, hoverTarget: null } });
    expect(h.played().map((e) => e.id)).toEqual(['ui.target.start', 'ui.target.lock', 'ui.target.cancel', 'ui.invalid', 'card.pickup']);
  });
});

describe('MatchAudio — ownership split and double-start guard', () => {
  it('an effect whose descriptor names sounds plays them via sfx.play; the semantic side adds only the travel loop', () => {
    const h = harness();
    const target = unit('opponent', 'x');
    h.cues.emit('fx.effect', { effectId: 'test.owned.frostbolt', source: hero('self'), targets: [target], element: 'frost' });
    h.cues.emit('sfx.play', { id: 'spell.frost.cast' }, { beatId: -1 }); // the VFX runtime, effect start
    h.step(0.5);
    h.cues.emit('sfx.play', { id: 'spell.frost.impact', at: target }, { beatId: -1 }); // effect impact
    h.cues.emit('entity.hit', { target, amount: 3, health: 1, lethal: false, heavy: false, source: hero('self'), element: 'frost' });
    h.step(0.5);
    expect(h.played('spell.frost.cast')).toHaveLength(1);
    expect(h.played('spell.frost.impact')).toHaveLength(1);
    expect(h.played('spell.frost.travel')).toHaveLength(1);
    expect(h.played('unit.impact')).toHaveLength(0);
  });

  it('a descriptor id that is not a sound id does not silence the element sounds', () => {
    const h = harness();
    // spell.fireball names 'fx.fire.cast' / 'fx.fire.impact' (not sound ids) at the time of writing.
    h.cues.emit('fx.effect', { effectId: 'spell.fireball', source: hero('self'), targets: [unit('opponent', 'x')], element: 'fire' });
    h.step(1.2);
    expect(h.played('spell.fire.cast')).toHaveLength(1);
    expect(h.played('spell.fire.impact')).toHaveLength(1);
  });

  it(`never starts one id twice within ${DOUBLE_START_MS} ms for the same target, whichever source asked`, () => {
    const h = harness();
    const a = unit('opponent', 'a');
    const b = unit('opponent', 'b');
    h.cues.emit('unit.keyword', { unit: a, keyword: 'frozen', gained: true, refreshed: false });
    h.step(0.1);
    h.cues.emit('sfx.play', { id: 'unit.freeze', at: a }, { beatId: -1 }); // same target, 50 ms later: guarded
    h.cues.emit('sfx.play', { id: 'unit.freeze', at: b }, { beatId: -1 }); // other target: plays
    h.step(0.05);
    expect(h.played('unit.freeze')).toHaveLength(2);
    h.step(0.1);
    h.cues.emit('sfx.play', { id: 'unit.freeze', at: a }, { beatId: -1 }); // later than the guard window
    h.step(0.05);
    expect(h.played('unit.freeze')).toHaveLength(3);
  });

  it('an area effect fired per target by the VFX runtime ripples (≤ 4, decaying, panned), never 14 full hits', () => {
    const h = harness();
    for (let i = 0; i < 14; i += 1) {
      h.cues.emit('sfx.play', { id: 'spell.frost.impact', at: unit(i % 2 ? 'self' : 'opponent', `u${i}`) }, { beatId: -1 });
      h.step(0.03);
    }
    h.step(0.5);
    const impacts = h.played('spell.frost.impact');
    expect(impacts.length).toBe(4);
    for (let i = 1; i < impacts.length; i += 1) expect(impacts[i].volume ?? 0).toBeLessThan(impacts[i - 1].volume ?? 0);
    expect(h.manager.log().filter((e) => e.outcome === 'limited' || e.outcome === 'dropped')).toHaveLength(0);
  });

  it('loops are not startable through sfx.play', () => {
    const h = harness();
    h.cues.emit('sfx.play', { id: 'spell.fire.travel' }, { beatId: -1 });
    h.step(0.2);
    expect(h.played('spell.fire.travel')).toHaveLength(0);
  });

  it('the turn-start ley pulses of a full board make one soft sound', () => {
    const h = harness();
    for (let i = 0; i < 7; i += 1) {
      h.cues.emit('ley.pulse', { from: hero('self'), to: unit('self', `u${i}`), reason: 'ready' }, { beatId: 10 + i });
      h.step(0.04);
    }
    h.cues.emit('ley.pulse', { from: hero('self'), to: unit('self', 'n'), reason: 'summon' });
    h.step(0.3);
    expect(h.played('unit.trigger')).toHaveLength(1);
  });

  it('rewards play after the result sting: gold, then each completed challenge', () => {
    const h = harness();
    h.cues.emit('game.over', { result: { winner: 'self', reason: 'heroDefeated' }, finalBlow: null, revealAt: 1.6 });
    h.cues.emit('game.rewards', { rewards: { gold: 30, completedChallenges: [{ name: 'a', rewardGold: 50 }, { name: 'b', rewardGold: 50 }], challengeProgress: [] } });
    h.step(6);
    const victory = h.startClock('match.victory')[0]?.at ?? 0;
    const gold = h.startClock('meta.gold')[0]?.at ?? 0;
    const challenges = h.startClock('meta.challenge').map((e) => e.at);
    expect(victory).toBeGreaterThan(1.5);
    expect(gold).toBeGreaterThanOrEqual(victory + 1.5);
    expect(challenges).toHaveLength(2);
    expect(challenges[0]).toBeGreaterThan(gold);
  });
});
