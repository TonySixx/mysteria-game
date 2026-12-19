import { useEffect } from 'react';
import { isHiddenCard } from '../../domain/cards';
import { fullInteraction } from '../../match/interaction/machine';
import { useMatch } from '../../match/react/matchContext';
import { useBoardUi } from './hooks';

const RESERVED_GAP_MS = 2500;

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
    const offs = [
      controller.cues.on('unit.summon', (p, meta) => {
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
      controller.cues.on('board.resync', clearGap),
    ];
    const unsubscribe = controller.store.subscribe((next, prev) => {
      const was = fullInteraction(prev.interaction);
      const now = fullInteraction(next.interaction);
      if (was.mode !== 'pending' || now.mode === 'pending') return;
      const intent = was.intent;
      const bounced = next.feedback !== prev.feedback && next.feedback?.kind === 'bounce';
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
