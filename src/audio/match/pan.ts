import type { EntityRef } from '../../domain/entities';
import type { GameSnapshot } from '../../domain/snapshot';
import { BOARD, PROPS } from '../../scene/layout/dimensions';

/**
 * Stereo position of match sounds. Sounds follow where things are on the table, but only
 * gently: the widest pan is ±{@link PAN_WIDTH} so nothing ever sits in one ear.
 */
export const PAN_WIDTH = 0.55;

/** Pan for a world X (board units). */
export function panForX(x: number): number {
  const n = Math.max(-1, Math.min(1, x / BOARD.halfWidth));
  return Math.round(n * PAN_WIDTH * 1000) / 1000;
}

/** World X of slot `index` in a row of `count` units (matches the board layout). */
export function slotX(index: number, count: number): number {
  return (index - (count - 1) / 2) * BOARD.slotPitch;
}

/** Decks stand at the right edge of the table (landscape layout). */
export const DECK_PAN: Readonly<Record<'self' | 'opponent', number>> = { self: panForX(PROPS.deckX), opponent: panForX(PROPS.deckOpponentX) };
/** Mana is a screen-space HUD bar, not a table prop: crystals sound from the centre. */
export const MANA_PAN = 0;

/**
 * Optional precise source: the scene can install a resolver that projects the live anchor of an
 * entity (mid-animation positions) to a pan; null falls back to the layout estimate.
 */
export type PanResolver = (ref: EntityRef) => number | null;

let resolver: PanResolver | null = null;

export function setPanResolver(next: PanResolver | null): void {
  resolver = next;
}

/**
 * Pans by layout: heroes and cards in hand sit at the centre, units at their slot. Units that
 * already left the board (death, bounce) keep the last pan seen for them.
 */
export class PanTracker {
  private readonly last = new Map<string, number>();

  constructor(private readonly snapshot: () => GameSnapshot | null) {}

  of(ref: EntityRef | null | undefined): number {
    if (!ref) return 0;
    if (resolver) {
      const pan = resolver(ref);
      if (pan !== null && Number.isFinite(pan)) return Math.max(-1, Math.min(1, pan));
    }
    if (ref.kind !== 'unit') return 0;
    const board = this.snapshot()?.players[ref.side]?.board;
    const index = board ? board.findIndex((unit) => unit.instanceId === ref.id) : -1;
    if (board && index >= 0) {
      const pan = panForX(slotX(index, board.length));
      this.last.set(ref.id, pan);
      return pan;
    }
    return this.last.get(ref.id) ?? 0;
  }

  /** Remembers where every unit is now (call before a removal can hide it). */
  remember(snapshot: GameSnapshot | null): void {
    if (!snapshot) return;
    for (const side of ['self', 'opponent'] as const) {
      const board = snapshot.players[side]?.board ?? [];
      board.forEach((unit, i) => this.last.set(unit.instanceId, panForX(slotX(i, board.length))));
    }
  }

  clear(): void {
    this.last.clear();
  }
}
