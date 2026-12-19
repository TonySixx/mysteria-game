import { useEffect, useRef, type CSSProperties } from 'react';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import type { SceneCard, SceneCardBack, ScenePhase } from '../../scene/packOpening/types';
import { cx } from '../../ui/cx';
import { CardFace2D } from './CardFace2D';
import { screenOrder } from './openingCards';
import { packArtUrl, type PackVariant } from './packVariant';
import styles from './FlatReveal.module.css';

/** How long a flip takes in the 2D view (ms, before the speed setting). */
const FLIP_MS: Record<SceneCard['rarity'], number> = { common: 450, uncommon: 450, rare: 600, epic: 750, legendary: 1300 };
const BURST_MS = 650;

export interface FlatRevealProps {
  variant: PackVariant;
  cards: readonly SceneCard[];
  cardBackSlug: string;
  drop: SceneCardBack | null;
  phase: ScenePhase;
  revealed: readonly boolean[];
  focus: number | null;
  reducedMotion: boolean;
  speed: number;
  onOpen: () => void;
  onFlip: (index: number) => void;
  onSettled: () => void;
  onFaceShown: (index: number) => void;
  onFlipsDone: () => void;
}

/**
 * The opening without WebGL: the pack bursts into the same fan of cards in 2D, each flips on
 * click, the same state machine drives it. Timers stand in for the scene's milestones.
 */
export function FlatReveal({ variant, cards, cardBackSlug, drop, phase, revealed, focus, reducedMotion, speed, onOpen, onFlip, onSettled, onFaceShown, onFlipsDone }: FlatRevealProps) {
  const scale = (ms: number) => (reducedMotion ? Math.min(ms, 200) : ms) / Math.max(0.5, speed);
  const done = useRef<boolean[]>(cards.map(() => false));
  const timers = useRef(new Map<number, number>());
  const callbacks = useRef({ onSettled, onFaceShown, onFlipsDone });
  useEffect(() => {
    callbacks.current = { onSettled, onFaceShown, onFlipsDone };
  });
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  // burst → settled
  useEffect(() => {
    if (phase !== 'opening') return;
    const id = window.setTimeout(() => callbacks.current.onSettled(), scale(BURST_MS));
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- timing only depends on the phase
  }, [phase]);

  // flips → faceShown per card, flipsDone after the last one (a running flip is never cancelled)
  const revealedKey = revealed.map((r) => (r ? 1 : 0)).join('');
  useEffect(() => {
    if (phase !== 'revealing' && phase !== 'opening') return;
    let delay = phase === 'opening' ? scale(BURST_MS) : 0;
    revealed.forEach((r, i) => {
      if (!r || done.current[i] || timers.current.has(i)) return;
      const ms = scale(FLIP_MS[cards[i].rarity]);
      const id = window.setTimeout(() => {
        timers.current.delete(i);
        done.current[i] = true;
        callbacks.current.onFaceShown(i);
        if (done.current.every(Boolean)) callbacks.current.onFlipsDone();
      }, delay + ms);
      timers.current.set(i, id);
      delay += scale(160);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the revealed flags
  }, [revealedKey, phase]);

  const order = screenOrder(cards.length);
  const sealed = phase === 'sealed' || phase === 'tearing';

  return (
    <div className={cx(styles.flat, reducedMotion && styles.reduced, phase === 'summary' && styles.atSummary)} style={{ '--speed': String(speed) } as CSSProperties}>
      {sealed ? (
        <button type="button" className={styles.pack} onClick={onOpen} aria-label="Open the pack">
          <span className={styles.packGlow} aria-hidden="true" />
          <img src={packArtUrl(variant)} alt="" draggable={false} />
        </button>
      ) : (
        <ol className={styles.fan} aria-label="Cards in this pack">
          {order.map((slot, pos) => {
            const card = cards[slot];
            const up = revealed[slot] || phase === 'summary' || phase === 'backDrop';
            return (
              <li key={slot} className={cx(styles.slot, slot === 0 && styles.centre)} style={{ '--i': pos } as CSSProperties}>
                <button
                  type="button"
                  className={cx(styles.flip, up && styles.up, styles[card.rarity], focus === slot && styles.focused)}
                  style={{ '--flip-ms': `${scale(FLIP_MS[card.rarity])}ms` } as CSSProperties}
                  onClick={() => onFlip(slot)}
                  disabled={up}
                  aria-label={up ? `${card.name}, ${card.rarity}` : `Card ${pos + 1}, face down. Flip it`}
                >
                  <span className={styles.glow} aria-hidden="true" />
                  <span className={styles.inner}>
                    <span className={styles.back}>
                      <CardBackPreview slug={cardBackSlug} width="100%" animated={!reducedMotion} />
                    </span>
                    <span className={styles.front}>
                      <CardFace2D card={card} width="var(--card-w)" marker={phase === 'summary'} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {drop && (phase === 'backDrop' || phase === 'summary') && (
        <div className={cx(styles.drop, phase === 'summary' && styles.dropRest)}>
          <CardBackPreview slug={drop.slug} width="100%" large animated={!reducedMotion} />
        </div>
      )}
    </div>
  );
}
