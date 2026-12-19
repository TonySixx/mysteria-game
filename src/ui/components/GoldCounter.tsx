import { useEffect, useRef, useState } from 'react';
import coinUrl from '../art/coin.webp';
import { Pill } from './Pill';

export interface GoldCounterProps {
  amount: number;
  size?: 'lg' | 'md' | 'sm';
  /** Count up/down to a new amount (skipped with reduced motion). */
  animate?: boolean;
  className?: string;
}

const format = new Intl.NumberFormat('en-US');

function motionReduced(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduce';
}

/** Gold capsule with the coin and the player's gold (menu.png top-right "1,250"). */
export function GoldCounter({ amount, size = 'md', animate = true, className }: GoldCounterProps) {
  const [shown, setShown] = useState(amount);
  const from = useRef(amount);

  useEffect(() => {
    const start = from.current;
    from.current = amount;
    if (start === amount) return;
    if (!animate || motionReduced() || typeof requestAnimationFrame === 'undefined') {
      const id = setTimeout(() => setShown(amount), 0);
      return () => clearTimeout(id);
    }
    const t0 = performance.now();
    const duration = Math.min(900, 300 + Math.abs(amount - start) * 2);
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (amount - start) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [amount, animate]);

  return (
    <Pill size={size} lead={<img src={coinUrl} alt="" draggable={false} />} className={className} role="status" aria-label={`Gold: ${format.format(amount)}`}>
      <span aria-hidden="true">{format.format(shown)}</span>
    </Pill>
  );
}
