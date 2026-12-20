import { describe, expect, it } from 'vitest';
import { Object3D, Vector3 } from 'three';
import { heroRef, unitRef } from '../../domain/entities';
import type { InteractionState } from '../../match/interaction/machine';
import { handRefused, isAiming, markOf, ownRowGap, refusedOn, targetView } from './boardView';
import { aimPointPx, DRAG_THRESHOLD_PX, ignoreBoardKey, movedBeyond, nearestTarget, pickPriority, snapRadius, toInspectTarget, toPointable, TOUCH_AIM_OFFSET_PX } from './input/gesture';
import { heroPortraitKey } from './shared/heroArt';
import { createSnapshot } from '../../domain/snapshot';
import { isFallen } from './hero/useHeroDefeat';
import { idPhase } from './shared/hash';
import { keywordIcons } from './tokens/keywordIcons';
import { unitFromCard } from '../../domain/reducer';
import { devUnit } from '../../dev/scripts/scriptBuilder';
import { anchorPosition, clearAnchors, registerAnchor } from '../anchors/anchors';
import { unitPosition } from '../layout/boardLayout';
import { seedGhostAnchors } from './useBoardCues';
import { aimTone } from './aim/aimTone';
import { clamp01, damp, easeOutBack, spring, stepSpring, stepSpring3 } from './shared/springs';

describe('hero medallions after resync', () => {
  it('leaves only the defeated hero broken, even when the last health update was skipped', () => {
    const snapshot = createSnapshot({ result: { winner: 'opponent', reason: 'heroDefeated' } });
    expect(isFallen(snapshot, 'self')).toBe(true);
    expect(isFallen(snapshot, 'opponent')).toBe(false);
  });

  it('shatters both portraits on simultaneous lethal damage, only once the game ends', () => {
    const snapshot = createSnapshot();
    snapshot.players.self.hero.health = -3;
    snapshot.players.opponent.hero.health = 0;
    expect(isFallen(snapshot, 'self')).toBe(false);
    snapshot.result = { winner: 'draw', reason: 'draw' };
    expect(isFallen(snapshot, 'self')).toBe(true);
    expect(isFallen(snapshot, 'opponent')).toBe(true);
  });

  it.each(['surrender', 'disconnect', 'draw'] as const)('leaves a living hero intact on %s', (reason) => {
    const snapshot = createSnapshot({ result: { winner: reason === 'draw' ? 'draw' : 'self', reason } });
    expect(isFallen(snapshot, 'opponent')).toBe(false);
  });
});

describe('springs (B10: no jitter, frame-rate independent)', () => {
  it('settles on the target without overshoot', () => {
    const s = spring(0);
    let max = 0;
    for (let i = 0; i < 120; i += 1) max = Math.max(max, stepSpring(s, 1, 20, 1 / 60));
    expect(s.x).toBeCloseTo(1, 4);
    expect(max).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('gives the same result for one big step as for many small ones', () => {
    const a = spring(0);
    const b = spring(0);
    stepSpring(a, 1, 14, 0.1);
    for (let i = 0; i < 10; i += 1) stepSpring(b, 1, 14, 0.01);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.v).toBeCloseTo(b.v, 6);
  });

  it('follows the critically damped closed form exactly', () => {
    // x(t) = 1 - (1 + ωt)e^(-ωt), v(t) = ω²t e^(-ωt) from rest at 0 toward 1.
    const s = spring(0);
    stepSpring(s, 1, 10, 0.1);
    expect(s.x).toBeCloseTo(1 - 2 * Math.exp(-1), 9);
    expect(s.v).toBeCloseTo(10 * Math.exp(-1), 9);
  });

  it('does not move on a zero time step and stays finite on a huge one', () => {
    const s = spring(0.3);
    stepSpring(s, 1, 22, 0);
    expect(s.x).toBe(0.3);
    stepSpring(s, 1, 22, 10);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(s.x).toBeCloseTo(1, 3);
  });

  it('moves vectors the same way per axis', () => {
    const p = new Vector3(0, 0, 0);
    const v = new Vector3();
    stepSpring3(p, v, new Vector3(2, 0, -2), 22, 0.05);
    expect(p.x).toBeCloseTo(-p.z, 9);
    expect(p.x).toBeGreaterThan(0);
  });

  it('damp, clamp and easing helpers stay in range', () => {
    expect(damp(0, 1, 10, 0)).toBe(0);
    expect(damp(0, 1, 10, 10)).toBeCloseTo(1, 6);
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(easeOutBack(0)).toBeCloseTo(0, 9);
    expect(easeOutBack(1)).toBeCloseTo(1, 9);
  });
});

describe('gesture rules', () => {
  it('uses a larger drag threshold for touch than for the mouse', () => {
    expect(movedBeyond('mouse', 7, 0)).toBe(true);
    expect(movedBeyond('touch', 7, 0)).toBe(false);
    expect(movedBeyond('touch', 10, 10)).toBe(true);
  });

  it('a move of exactly the threshold is still a press, not a drag', () => {
    expect(movedBeyond('mouse', DRAG_THRESHOLD_PX.mouse, 0)).toBe(false);
    expect(movedBeyond('mouse', DRAG_THRESHOLD_PX.mouse + 0.01, 0)).toBe(true);
    expect(movedBeyond('touch', 0, DRAG_THRESHOLD_PX.touch)).toBe(false);
  });

  it('aims above the finger only while a touch drags, and snaps from further away (review H1)', () => {
    expect(aimPointPx('touch', 100, 300, true)).toEqual({ x: 100, y: 300 - TOUCH_AIM_OFFSET_PX });
    expect(aimPointPx('touch', 100, 300, false)).toEqual({ x: 100, y: 300 });
    expect(aimPointPx('touch', 100, 300)).toEqual({ x: 100, y: 300 });
    expect(aimPointPx('mouse', 100, 300, true)).toEqual({ x: 100, y: 300 });
    expect(snapRadius('touch')).toBeGreaterThan(snapRadius('mouse'));
  });

  it('picks the nearest candidate inside the radius', () => {
    const a = unitRef('opponent', 'a');
    const b = heroRef('opponent');
    const candidates = [
      { ref: a, x: 100, y: 100 },
      { ref: b, x: 140, y: 100 },
    ];
    expect(nearestTarget(candidates, 132, 100, 20)).toEqual(b);
    expect(nearestTarget(candidates, 110, 100, 20)).toEqual(a);
    expect(nearestTarget(candidates, 300, 300, 20)).toBeNull();
  });

  it('counts a candidate exactly on the snap radius', () => {
    const a = unitRef('opponent', 'a');
    expect(nearestTarget([{ ref: a, x: 100, y: 100 }], 100, 120, 20)).toEqual(a);
    expect(nearestTarget([{ ref: a, x: 100, y: 100 }], 100, 120.01, 20)).toBeNull();
  });

  it('ranks units and heroes above the hero power, secrets and the side props (review H3)', () => {
    const unit = pickPriority({ kind: 'unit', side: 'self', id: 'u' });
    expect(pickPriority({ kind: 'hero', side: 'opponent' })).toBe(unit);
    expect(pickPriority({ kind: 'hand', id: 'h' })).toBeLessThan(unit);
    expect(pickPriority({ kind: 'cancel' })).toBeLessThan(unit);
    expect(pickPriority({ kind: 'heroPower', side: 'self' })).toBeGreaterThan(unit);
    expect(pickPriority({ kind: 'secret', side: 'opponent', index: 0 })).toBeGreaterThan(pickPriority({ kind: 'heroPower', side: 'self' }));
    expect(pickPriority({ kind: 'deck', side: 'self' })).toBeGreaterThan(pickPriority({ kind: 'secret', side: 'self', index: 0 }));
    expect(pickPriority({ kind: 'endTurn' })).toBe(pickPriority({ kind: 'deck', side: 'opponent' }));
  });

  it('ignores keys with modifiers or aimed at focused controls (review H2)', () => {
    const canvas = document.createElement('canvas');
    const wrapper = document.createElement('div');
    wrapper.tabIndex = -1;
    wrapper.appendChild(canvas);
    const button = document.createElement('button');
    document.body.append(wrapper, button);
    const ev = (target: Element, mods: Partial<KeyboardEvent> = {}) => ({ ctrlKey: false, altKey: false, metaKey: false, defaultPrevented: false, target, ...mods });
    expect(ignoreBoardKey(ev(document.body), canvas)).toBe(false);
    expect(ignoreBoardKey(ev(canvas), canvas)).toBe(false);
    expect(ignoreBoardKey(ev(wrapper), canvas)).toBe(false);
    expect(ignoreBoardKey(ev(button), canvas)).toBe(true);
    expect(ignoreBoardKey(ev(document.body, { ctrlKey: true }), canvas)).toBe(true);
    expect(ignoreBoardKey(ev(document.body, { defaultPrevented: true }), canvas)).toBe(true);
    wrapper.remove();
    button.remove();
  });

  it('maps proxies to pointables and inspect targets', () => {
    expect(toPointable({ kind: 'unit', side: 'self', id: 'u1' })).toEqual({ kind: 'unit', side: 'self', id: 'u1' });
    expect(toPointable({ kind: 'endTurn' })).toBeNull();
    expect(toInspectTarget({ kind: 'secret', side: 'opponent', index: 1 })).toEqual({ kind: 'secret', side: 'opponent', index: 1 });
    expect(toInspectTarget({ kind: 'deck', side: 'self' })).toBeNull();
  });
});

describe('board view', () => {
  const cardState = (over: Partial<Extract<InteractionState, { mode: 'card' }>>): InteractionState => ({
    mode: 'card',
    cardId: 'c1',
    handIndex: 0,
    armed: false,
    phase: 'place',
    cardType: 'unit',
    aims: false,
    position: null,
    targets: [],
    slot: null,
    overBoard: false,
    hoverTarget: null,
    ...over,
  });

  it('opens the own row at the insertion slot only while a unit is over the board (PARITY 37)', () => {
    expect(ownRowGap(cardState({ slot: 2, overBoard: true }), null)).toBe(2);
    expect(ownRowGap(cardState({ slot: 2, overBoard: false }), null)).toBeNull();
    expect(ownRowGap(cardState({ cardType: 'spell', slot: 2, overBoard: true }), null)).toBeNull();
    expect(ownRowGap({ mode: 'idle' }, 3)).toBe(3);
  });

  it('keeps the dropped slot open while a placed unit aims its battlecry (phase aim)', () => {
    expect(ownRowGap(cardState({ phase: 'aim', aims: true, position: 1, slot: null, overBoard: false }), null)).toBe(1);
    expect(isAiming(cardState({ phase: 'aim', aims: true, position: 1 }))).toBe(true);
    expect(isAiming(cardState({ phase: 'place' }))).toBe(false);
  });

  it('keeps the gap while the unit play is pending', () => {
    const pending: InteractionState = { mode: 'pending', since: 0, queued: false, intent: { type: 'playCard', intentId: 'i1', cardId: 'c1', handIndex: 0, position: 1 } };
    expect(ownRowGap(pending, null)).toBe(1);
  });

  it('highlights only valid targets and marks the hovered one hot', () => {
    const target = unitRef('opponent', 'u9');
    const state: InteractionState = { mode: 'attack', attackerId: 'a1', armed: false, targets: [target, heroRef('opponent')], hoverTarget: target };
    const view = targetView({ valid: [target, heroRef('opponent')], hot: target }, state);
    expect(view.aiming).toBe(true);
    expect(markOf(view, 'unit:u9')).toBe('hot');
    expect(markOf(view, 'hero:opponent')).toBe('valid');
    expect(markOf(view, 'unit:zz')).toBe('none');
    expect(targetView({ valid: [], hot: null }, { mode: 'idle' }).aiming).toBe(false);
  });
});

describe('hero art keys', () => {
  it('maps hero images to the 1.x portrait and power files', () => {
    expect(heroPortraitKey('mage')).toBe('fire-mage-hero');
    expect(heroPortraitKey('frostmage')).toBe('frost-mage-hero');
    expect(heroPortraitKey('mage')).toBe('fire-mage-hero');
    expect(heroPortraitKey('unknown')).toBe('unknown-hero');
  });
});

describe('token keyword badges (review M4)', () => {
  const unit = (patch: Partial<ReturnType<typeof unitFromCard>> = {}, flags = {}) => ({ ...unitFromCard(devUnit('U', 'u', 1, 1)), ...patch, flags });

  it('shows every state the board must read', () => {
    expect(keywordIcons(unit())).toEqual([]);
    expect(keywordIcons(unit({ sleeping: true }))).toEqual(['sleeping']);
    expect(keywordIcons(unit({ sleeping: true }, { cannotAttack: true }))).toEqual(['cannotAttack']);
    expect(keywordIcons(unit({}, { attackTwice: true }))).toEqual(['attackTwice']);
    expect(keywordIcons(unit({ attacksMade: 1 }, { attackTwice: true }))).toEqual(['attackOnceMore']);
    expect(keywordIcons(unit({ attacksMade: 2 }, { attackTwice: true }))).toEqual([]);
    expect(keywordIcons(unit({}, { cursed: true, blind: true, returnsInTurns: 1 }))).toEqual(['cursed', 'blind', 'stolen']);
  });
});

describe('id phase seeds (review L1)', () => {
  it('differ for ids that share a first character and stay in 0…1', () => {
    const a = idPhase('c1');
    const b = idPhase('c2');
    expect(a).not.toBe(b);
    for (const v of [a, b, idPhase(''), idPhase('card-123456')]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('ghost anchors (cue rule 3, meta.ghosts)', () => {
  it('anchors a unit that already left at its last slot, and never moves a known one', () => {
    clearAnchors();
    const out = new Vector3();
    seedGhostAnchors({ beatId: 1, rate: 1, ghosts: { g1: { side: 'opponent', index: 2, count: 3 } } });
    expect(anchorPosition('unit:g1', out)).toBe(true);
    const [x, , z] = unitPosition('opponent', 2, 3);
    expect(out.x).toBeCloseTo(x);
    expect(out.z).toBeCloseTo(z);

    const live = new Object3D();
    live.position.set(9, 0, 9);
    live.updateMatrixWorld(true);
    const off = registerAnchor('unit:g2', live);
    seedGhostAnchors({ beatId: 1, rate: 1, ghosts: { g2: { side: 'self', index: 0, count: 1 } } });
    expect(anchorPosition('unit:g2', out)).toBe(true);
    expect(out.x).toBeCloseTo(9);
    off();
    seedGhostAnchors({ beatId: 1, rate: 1 });
    clearAnchors();
  });
});

describe('refused-action feedback on pieces', () => {
  it('fires once per new blocked / invalid-target feedback on the named piece', () => {
    const u = unitRef('self', 'u1');
    const blocked = { kind: 'blocked' as const, reason: 'pending' as const, on: u, at: 1 };
    expect(refusedOn(blocked, null, u)).toBe(true);
    expect(refusedOn(blocked, blocked, u)).toBe(false);
    expect(refusedOn(blocked, null, unitRef('self', 'u2'))).toBe(false);
    expect(refusedOn({ kind: 'invalidTarget', on: heroRef('opponent'), at: 2 }, blocked, heroRef('opponent'))).toBe(true);
    expect(refusedOn({ kind: 'blocked', reason: 'notYourTurn', at: 3 }, null, u)).toBe(false);
    expect(refusedOn({ kind: 'queued', intent: 'attack', at: 4 }, null, u)).toBe(false);
    // The link dropped while a move was in flight: quiet, the piece just returns to rest.
    expect(refusedOn({ kind: 'unconfirmed', intent: 'attack', attackerId: 'u1', at: 5 }, null, u)).toBe(false);
    expect(handRefused({ kind: 'unconfirmed', intent: 'playCard', cardId: 'c1', at: 6 }, null, 'c1')).toBe(false);
  });
});

describe('aim ribbon tone', () => {
  it('is grey over nothing valid, else the highlight tone (teal for own actions)', () => {
    const from = { kind: 'unit' as const, side: 'self' as const, id: 'a' };
    expect(aimTone({ from, to: null }, 'enemy')).toBe('none');
    expect(aimTone({ from, to: heroRef('opponent') }, 'enemy')).toBe('enemy');
    expect(aimTone({ from, to: unitRef('self', 'b') }, 'friendly')).toBe('friendly');
    expect(aimTone({ from, to: unitRef('self', 'b') }, null)).toBe('friendly');
  });
});
