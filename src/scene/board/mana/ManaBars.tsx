import { createPortal, useThree } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Side } from '../../../domain/types';
import { useMatch, useMatchState } from '../../../match/react/matchContext';
import { selectIsMyTurn } from '../../../match/selectors';
import type { MatchState } from '../../../match/store/matchStore';
import { useBoardUiState } from '../hooks';
import { useCameraInScene } from './cameraSpace';
import { ManaBar, type ManaRefusalSignal } from './ManaBar';
import { computeManaLayout, type ManaViewport } from './manaLayout';
import { heldOf, isManaNotice, manaRefusalOf, previewCost, type ManaValues } from './manaState';

/** A server notice and the bounce of the same refused play arrive together: one shake. */
const REFUSAL_DEDUPE_MS = 250;

/**
 * Both players' mana bars (WP-BOARD), mounted once in `MatchScene`. Driven by the match store:
 * the PRESENTED snapshot for what the bars show (they fill and drain with the animations), the
 * AUTHORITATIVE one for what a held card / power would cost, interaction feedback and server
 * notices for refusals, `board.resync` to snap. Drawn in camera space (`useCameraInScene`) at the
 * places `computeManaLayout` gives for the canvas size.
 */
export function ManaBars({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const controller = useMatch();
  const camera = useCameraInScene();
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const layout = useMemo(() => computeManaLayout({ width, height, safe: readSafeArea() }), [width, height]);
  const self = useManaValues('self');
  const opponent = useManaValues('opponent');
  const hoveredHand = useBoardUiState((s) => s.hoveredHand);
  const preview = useMatchState(
    useCallback((s: MatchState) => previewCost({ snapshot: s.authoritative, myTurn: selectIsMyTurn(s), held: heldOf(s.interaction), hoveredHand }), [hoveredHand]),
  );
  const [refusal, setRefusal] = useState<ManaRefusalSignal | null>(null);
  const [resyncAt, setResyncAt] = useState(0);
  const lastRefusal = useRef<{ at: number; known: boolean }>({ at: -Infinity, known: false });

  useEffect(() => {
    const refuse = (cost: number | null) => {
      const now = performance.now();
      const prev = lastRefusal.current;
      // Within one refusal: only a cost learnt after an unknown one replays it.
      if (now - prev.at < REFUSAL_DEDUPE_MS && (prev.known || cost === null)) return;
      lastRefusal.current = { at: now, known: cost !== null };
      setRefusal({ cost, at: now });
    };
    const offs = [
      controller.store.subscribe((next, prev) => {
        if (next.feedback && next.feedback !== prev.feedback) {
          const refused = manaRefusalOf(next.feedback, next.authoritative);
          if (refused) refuse(refused.cost);
        }
        if (next.notices !== prev.notices) {
          for (const notice of next.notices) if (!prev.notices.includes(notice) && isManaNotice(notice)) refuse(null);
        }
      }),
      controller.cues.on('board.resync', () => setResyncAt(performance.now())),
    ];
    return () => offs.forEach((off) => off());
  }, [controller]);

  return createPortal(
    <group name="mana-bars">
      <Suspense fallback={null}>
        <ManaBar side="self" values={self} placement={layout.self} previewCost={preview ?? undefined} refusal={refusal} resyncAt={resyncAt} reducedMotion={reducedMotion} clock={controller.clock} />
      </Suspense>
      <Suspense fallback={null}>
        <ManaBar side="opponent" values={opponent} placement={layout.opponent} resyncAt={resyncAt} reducedMotion={reducedMotion} clock={controller.clock} />
      </Suspense>
    </group>,
    camera,
  );
}

/** The presented mana of one side (re-renders only when one of the four numbers changes). */
function useManaValues(side: Side): ManaValues {
  const mana = useMatchState((s) => s.presented.players[side].mana);
  const maxMana = useMatchState((s) => s.presented.players[side].maxMana);
  const pendingOverload = useMatchState((s) => s.presented.players[side].pendingOverload);
  const pendingBonusMana = useMatchState((s) => s.presented.players[side].pendingBonusMana);
  return useMemo(() => ({ mana, maxMana, pendingOverload, pendingBonusMana }), [mana, maxMana, pendingOverload, pendingBonusMana]);
}

/** Safe-area insets (notches) as the HUD's `--safe-*` variables give them, in CSS px. */
function readSafeArea(): ManaViewport['safe'] {
  if (typeof document === 'undefined') return undefined;
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => {
    const v = Number.parseFloat(style.getPropertyValue(name));
    return Number.isFinite(v) ? v : 0;
  };
  return { top: read('--safe-top'), right: read('--safe-right'), bottom: read('--safe-bottom'), left: read('--safe-left') };
}
