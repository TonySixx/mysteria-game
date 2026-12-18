import type { InstanceId, Side } from './types';

/** A unit on the board. `side` is its controller at the time of the reference. */
export interface UnitRef {
  kind: 'unit';
  side: Side;
  id: InstanceId;
}

export interface HeroRef {
  kind: 'hero';
  side: Side;
}

/** A card that is not on the board (hand, being cast, secret). */
export interface CardRef {
  kind: 'card';
  side: Side;
  id: InstanceId;
}

/** Anything an event can point at as a source or target. */
export type EntityRef = UnitRef | HeroRef | CardRef;

/** What the player may aim at (spell, hero power, battlecry, attack). */
export type TargetRef = UnitRef | HeroRef;

export const heroRef = (side: Side): HeroRef => ({ kind: 'hero', side });
export const unitRef = (side: Side, id: InstanceId): UnitRef => ({ kind: 'unit', side, id });
export const cardRef = (side: Side, id: InstanceId): CardRef => ({ kind: 'card', side, id });

/**
 * Stable string key of an entity, also used as the anchor id in the scene
 * (`hero:self`, `unit:<id>`, `card:<id>`). Units and cards are keyed by id only,
 * so a unit keeps its key when it changes sides (Mind Control, Phantom Mirage).
 */
export function entityKey(ref: EntityRef): string {
  switch (ref.kind) {
    case 'hero':
      return `hero:${ref.side}`;
    case 'unit':
      return `unit:${ref.id}`;
    case 'card':
      return `card:${ref.id}`;
  }
}

export function sameEntity(a: EntityRef | null | undefined, b: EntityRef | null | undefined): boolean {
  if (!a || !b) return false;
  return entityKey(a) === entityKey(b);
}
