import { useEffect } from 'react';
import { Object3D, Vector3 } from 'three';
import { isHiddenCard } from '../../domain/cards';
import type { CueMeta, CueName } from '../../match/cues';
import type { Side } from '../../domain/types';
import { fullInteraction } from '../../match/interaction/machine';
import { useMatch } from '../../match/react/matchContext';
import { anchorPosition, registerAnchor } from '../anchors/anchors';
import { unitPosition } from '../layout/boardLayout';
import { useBoardUi } from './hooks';

const RESERVED_GAP_MS = 2500;

/** Cues that can name a unit which already left the presented board (cue rule 3, `meta.ghosts`). */
const GHOST_CUES = [
  'unit.attack',
  'unit.attackWindup',
  'unit.attackCancel',
  'unit.miss',
  'unit.die',
  'unit.remove',
  'unit.transform',
  'unit.toHand',
  'unit.controlChange',
  'unit.keyword',
  'unit.shieldPop',
  'unit.stats',
  'unit.trigger',
  'rune.ignite',
  'rune.collapse',
  'ley.pulse',
  'entity.hit',
  'entity.heal',
  'number.float',
  'aim.show',
  'fx.effect',
  'sfx.play',
  'camera.focus',
] as const satisfies readonly CueName[];

const probe = new Vector3();

/**
 * A unit a cue names that left the board before this client ever placed (or still remembers)
 * its token: anchor it at its last slot so effects land where it stood, not on a fallback.
 * Registering and releasing at once leaves it as a "last known" anchor (~10 s).
 */
export function seedGhostAnchors(meta: CueMeta): void {
  if (!meta.ghosts) return;
  for (const [id, slot] of Object.entries(meta.ghosts)) {
    const key = `unit:${id}`;
    if (anchorPosition(key, probe)) continue;
    const at = new Object3D();
    at.position.set(...unitPosition(slot.side, slot.index, slot.count));
    at.updateMatrixWorld(true);
    registerAnchor(key, at)();
  }
}

/**
 * A unit that enters with this cue (summon, transform) has no token yet: the token mounts on the
 * next React commit, but the same instant's effects (summon circle, ley pulse, rune) resolve its
 * anchor now. Seed a "last known" anchor at its slot in the presented row; the token's own anchor
 * takes over as soon as it mounts.
 */
export function seedEntryAnchor(id: string, side: Side, position: number, count: number): void {
  const key = `unit:${id}`;
  if (anchorPosition(key, probe)) return;
  const at = new Object3D();
  at.position.set(...unitPosition(side, Math.max(0, Math.min(position, count - 1)), Math.max(1, count)));
  at.updateMatrixWorld(true);
  registerAnchor(key, at)();
}

/**
 * Bridges cues to the board UI bookkeeping that pieces read when they mount: a token that
 * appears with a `unit.summon` cue slams in, a hand card that appears with `card.draw` flies in
 * from the deck. Also keeps the own-row gap open between an accepted unit play and its summon.
 */
export function useBoardCues(): void {
  const controller = useMatch();
  const ui = useBoardUi();

  useEffect(() => {
    let gapTimer: ReturnType<typeof setTimeout> | null = null;
    // Expiry timers of the per-unit / per-card entry notes, cleared on unmount (review L2).
    const expiries = new Set<ReturnType<typeof setTimeout>>();
    const expire = (fn: () => void, ms: number) => {
      const t = setTimeout(() => {
        expiries.delete(t);
        fn();
      }, ms);
      expiries.add(t);
    };
    const clearGap = () => {
      if (gapTimer) clearTimeout(gapTimer);
      gapTimer = null;
      if (ui.store.getState().reservedGap !== null) ui.store.setState({ reservedGap: null });
    };
    // Subscribed before the VFX layer (MatchScene mounts this bridge first), so the anchor
    // exists when the effect of the same cue resolves it.
    const ghostOffs = GHOST_CUES.map((name) => controller.cues.on(name, (_p, meta) => seedGhostAnchors(meta)));
    const offs = [
      ...ghostOffs,
      controller.cues.on('unit.summon', (p, meta) => {
        seedEntryAnchor(p.unit.id, p.unit.side, p.position, controller.store.getState().presented.players[p.unit.side].board.length);
        ui.summons.set(p.unit.id, { legendary: p.legendary, rate: meta.rate });
        if (p.unit.side === 'self') clearGap();
        // Stale entries (unit never mounted, e.g. skipped) must not slam later.
        expire(() => ui.summons.delete(p.unit.id), 3000);
      }),
      // Read by hand cards when they mount; notes nobody consumed expire instead of piling up.
      controller.cues.on('card.draw', (p) => {
        const id = p.cardId;
        if (!id) return;
        ui.entries.set(id, 'deck');
        expire(() => ui.entries.delete(id), 3000);
      }),
      controller.cues.on('card.toHand', (p) => {
        const id = p.cardId;
        if (!id) return;
        ui.entries.set(id, 'other');
        expire(() => ui.entries.delete(id), 3000);
      }),
      controller.cues.on('card.play', (p) => {
        if (p.side === 'self' && !isHiddenCard(p.card) && p.card.type !== 'unit') clearGap();
      }),
      controller.cues.on('unit.transform', (p) => {
        seedEntryAnchor(p.into, p.unit.side, p.position, controller.store.getState().presented.players[p.unit.side].board.length);
      }),
      controller.cues.on('board.resync', clearGap),
    ];
    const unsubscribe = controller.store.subscribe((next, prev) => {
      const was = fullInteraction(prev.interaction);
      const now = fullInteraction(next.interaction);
      if (was.mode !== 'pending' || now.mode === 'pending') return;
      const intent = was.intent;
      // Bounced or unconfirmed (link dropped): the card is back in the hand, no slot is held.
      const bounced = next.feedback !== prev.feedback && (next.feedback?.kind === 'bounce' || next.feedback?.kind === 'unconfirmed');
      if (intent.type !== 'playCard' || intent.position === undefined || bounced) return;
      ui.store.setState({ reservedGap: intent.position });
      if (gapTimer) clearTimeout(gapTimer);
      gapTimer = setTimeout(clearGap, RESERVED_GAP_MS);
    });
    return () => {
      offs.forEach((off) => off());
      unsubscribe();
      if (gapTimer) clearTimeout(gapTimer);
      expiries.forEach((t) => clearTimeout(t));
      expiries.clear();
    };
  }, [controller, ui]);
}
