import { describe, expect, it } from 'vitest';
import type { InteractionState } from '../../../match/interaction/machine';
import { BACKS_LANDSCAPE, CARD_ASPECT, FAN_LANDSCAPE, FAN_PHONE, backPoses, castPose, fanPoses, fanSpecFor, handHitRects, liftPose } from './handFan';
import { heldAs } from './handState';

const toScreenX = (x: number, aspect: number) => x / aspect + 0.5;
const right = (p: { x: number; h: number }, aspect: number) => toScreenX(p.x + (p.h * CARD_ASPECT) / 2, aspect);
const left = (p: { x: number; h: number }, aspect: number) => toScreenX(p.x - (p.h * CARD_ASPECT) / 2, aspect);

describe('hand fan (battlefield.png)', () => {
  it('4 cards on 16:9 sit left of centre with their tops at ~84.5 % of the height', () => {
    const a = 16 / 9;
    const poses = fanPoses(4, a, FAN_LANDSCAPE);
    const mid = (left(poses[0], a) + right(poses[3], a)) / 2;
    expect(mid).toBeCloseTo(0.415, 2);
    const top = 0.5 - (poses[1].y + poses[1].h / 2);
    expect(top).toBeGreaterThan(0.84);
    expect(top).toBeLessThan(0.86);
    // Fan: outer cards lean outward and sink.
    expect(poses[0].roll).toBeGreaterThan(0);
    expect(poses[3].roll).toBeLessThan(0);
    expect(poses[0].y).toBeLessThan(poses[1].y);
  });

  it('a full hand of 10 stays clear of the mana bar (desktop and 844×390)', () => {
    for (const [w, h] of [
      [1920, 1080],
      [844, 390],
    ]) {
      const a = w / h;
      const spec = fanSpecFor(w, h);
      const poses = fanPoses(10, a, spec);
      expect(right(poses[9], a)).toBeLessThanOrEqual(spec.rightLimit + 1e-6);
      expect(left(poses[0], a)).toBeGreaterThanOrEqual(spec.leftLimit - 1e-6);
      // The mana bar plate starts at 65.6 % (desktop) / ~70 % (phone).
      expect(right(poses[9], a)).toBeLessThan(w === 844 ? 0.69 : 0.645);
    }
    expect(fanSpecFor(844, 390)).toBe(FAN_PHONE);
  });

  it('the lifted card is upright, bigger, fully on screen and in front', () => {
    const a = 844 / 390;
    const poses = fanPoses(10, a, FAN_PHONE, 9);
    const lifted = poses[9];
    expect(lifted.roll).toBe(0);
    expect(lifted.h).toBeGreaterThan(FAN_PHONE.cardH * 1.8);
    expect(lifted.y - lifted.h / 2).toBeGreaterThan(-0.5);
    expect(right(lifted, a)).toBeLessThan(1);
    expect(lifted.z).toBeGreaterThan(Math.max(...poses.slice(0, 9).map((p) => p.z)));
    // Neighbours make room.
    const rest = fanPoses(10, a, FAN_PHONE);
    expect(poses[8].x).toBeLessThan(rest[8].x);
  });

  it('pointer columns partition the resting fan from the screen bottom up', () => {
    const a = 16 / 9;
    const rects = handHitRects(6, a, FAN_LANDSCAPE, 2);
    for (let i = 1; i < rects.length; i += 1) expect(rects[i].left).toBeCloseTo(rects[i - 1].right, 9);
    expect(rects.every((r) => r.bottom === -0.5 && r.top > -0.5)).toBe(true);
    // The lifted card's column only grows a little: moving up onto the board lets it drop.
    expect(rects[2].top - rects[1].top).toBeLessThan(0.05);
  });

  it('the opponent backs hang from the top edge, ~6 % showing', () => {
    const poses = backPoses(6, 16 / 9, BACKS_LANDSCAPE);
    const centre = poses[2];
    const shown = 0.5 - (centre.y - centre.h / 2);
    expect(shown).toBeCloseTo(0.062, 2);
    expect(Math.abs((poses[2].x + poses[3].x) / 2 - (0.505 - 0.5) * (16 / 9))).toBeLessThan(1e-9);
  });

  it('a lifted or casting card keeps its pose on screen', () => {
    const lift = liftPose(-10, 16 / 9, FAN_LANDSCAPE, 4);
    expect(left(lift, 16 / 9)).toBeGreaterThan(0);
    const cast = castPose(16 / 9, FAN_LANDSCAPE);
    expect(cast.y + cast.h / 2).toBeLessThan(0.5);
  });
});

describe('heldAs (how the machine holds a hand card)', () => {
  const card = (over: Partial<Extract<InteractionState, { mode: 'card' }>>): InteractionState => ({
    mode: 'card',
    phase: 'place',
    cardId: 'c1',
    handIndex: 0,
    cardType: 'unit',
    armed: false,
    targets: [],
    aims: false,
    slot: null,
    position: null,
    overBoard: false,
    hoverTarget: null,
    ...over,
  });

  it('maps drag, tap-armed, aim, placed and sent', () => {
    expect(heldAs({ mode: 'idle' }, 'c1', false)).toBe('rest');
    expect(heldAs(card({}), 'c1', true)).toBe('drag');
    expect(heldAs(card({ armed: true }), 'c1', false)).toBe('armed');
    expect(heldAs(card({ phase: 'aim', cardType: 'spell' }), 'c1', true)).toBe('aim');
    expect(heldAs(card({ phase: 'aim', position: 2 }), 'c1', false)).toBe('slot');
    expect(heldAs(card({}), 'other', true)).toBe('rest');
    const intent = { type: 'playCard' as const, intentId: 'i', cardId: 'c1', handIndex: 0 };
    expect(heldAs({ mode: 'pending', intent, since: 0, queued: false }, 'c1', false)).toBe('sent');
    expect(heldAs({ mode: 'pending', intent: { ...intent, position: 1 }, since: 0, queued: false }, 'c1', false)).toBe('slot');
  });
});
