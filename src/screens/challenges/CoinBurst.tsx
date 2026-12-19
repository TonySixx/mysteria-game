import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import coinUrl from '../../ui/art/coin.webp';
import styles from './CoinBurst.module.css';

export interface CoinBurstRequest {
  /** Increasing id: a new value starts a new burst. */
  id: number;
  from: DOMRect;
  /** Where the coins land (the header gold counter); falls back to the top right corner. */
  to: DOMRect | null;
  coins: number;
}

const LIFETIME_MS = 1300;

function motionReduced(): boolean {
  const html = document.documentElement;
  if (html.dataset.motion === 'reduce') return true;
  return html.dataset.motion !== 'off' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Coins arcing from a claim button into the gold counter (skipped with reduced motion). */
export function CoinBurst({ burst }: { burst: CoinBurstRequest | null }) {
  const [shown, setShown] = useState<CoinBurstRequest | null>(null);

  useEffect(() => {
    if (!burst || motionReduced()) return;
    const start = window.setTimeout(() => setShown(burst), 0);
    const end = window.setTimeout(() => setShown((s) => (s?.id === burst.id ? null : s)), LIFETIME_MS);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(end);
    };
  }, [burst]);

  if (!shown) return null;
  const fromX = shown.from.left + shown.from.width / 2;
  const fromY = shown.from.top + shown.from.height / 2;
  const toX = shown.to ? shown.to.left + Math.min(40, shown.to.width / 4) : window.innerWidth - 120;
  const toY = shown.to ? shown.to.top + shown.to.height / 2 : 60;
  const count = Math.max(4, Math.min(14, shown.coins));

  return createPortal(
    <div className={styles.layer} aria-hidden="true" key={shown.id}>
      {Array.from({ length: count }, (_, i) => {
        const spread = (i / (count - 1) - 0.5) * 2;
        const style = {
          left: `${fromX}px`,
          top: `${fromY}px`,
          '--dx': `${toX - fromX}px`,
          '--dy': `${toY - fromY}px`,
          '--lift': `${-60 - Math.abs(spread) * 40 - (i % 3) * 18}px`,
          '--jitter': `${spread * 46}px`,
          '--delay': `${i * 45}ms`,
        } as CSSProperties;
        return (
          <span key={i} className={styles.coinX} style={style}>
            <span className={styles.coinY}>
              <img src={coinUrl} alt="" draggable={false} />
            </span>
          </span>
        );
      })}
    </div>,
    document.body,
  );
}
