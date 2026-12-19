import { useCallback, useRef, type CSSProperties, type PointerEvent } from 'react';
import { prefersReducedMotion, useSettings } from '../../../settings/settingsStore';
import type { CardBackRef } from '../catalog';
import { getCardBack } from '../registry';
import styles from './CardBackPreview.module.css';

export interface CardBackPreviewProps {
  slug: CardBackRef;
  /** CSS width (number = px). Height follows the 5:7 card aspect. Default 180 px. */
  width?: number | string;
  /** Use the 1024 painting (large showcase). Default: 512. */
  large?: boolean;
  /** Allow the CSS sheen / sparkle / foil animations (still honours reduced motion). Default true. */
  animated?: boolean;
  /** Tilt toward the pointer with a foil glint (cosmetics screen showcase). Default false. */
  interactive?: boolean;
  /** Greyed-out look for backs the player does not own yet. */
  locked?: boolean;
  className?: string;
}

/**
 * DOM preview of a card back for menus (cosmetics, profile, store): the painted back plus a CSS
 * sheen whose richness follows the rarity (rare: sheen; epic: + sparkles; legendary: + foil and
 * gold glow). No canvas and no three.js, so it is safe in any screen chunk.
 */
export function CardBackPreview({ slug, width = 180, large = false, animated = true, interactive = false, locked = false, className }: CardBackPreviewProps) {
  const def = getCardBack(slug);
  const reduced = prefersReducedMotion(useSettings((s) => s.reducedMotion));
  const motion = animated && !reduced && !locked;
  const ref = useRef<HTMLDivElement>(null);

  const onMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      const el = ref.current;
      if (!el || !interactive) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--cb-mx', x.toFixed(3));
      el.style.setProperty('--cb-my', y.toFixed(3));
      el.dataset.hover = 'true';
    },
    [interactive],
  );
  const onLeave = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--cb-mx', '0.5');
    el.style.setProperty('--cb-my', '0.5');
    delete el.dataset.hover;
  }, []);

  const style = {
    width: typeof width === 'number' ? `${width}px` : width,
    '--cb-accent': def.preview.accent,
    '--cb-glow': def.preview.glow,
  } as CSSProperties;

  return (
    <div
      ref={ref}
      className={[styles.root, className].filter(Boolean).join(' ')}
      style={style}
      data-rarity={def.rarity}
      data-motion={motion ? 'on' : 'off'}
      data-interactive={interactive && !reduced ? 'true' : undefined}
      data-locked={locked ? 'true' : undefined}
      onPointerMove={interactive ? onMove : undefined}
      onPointerLeave={interactive ? onLeave : undefined}
    >
      <div className={styles.card}>
        <img className={styles.art} src={def.textures.albedo[large ? 1024 : 512]} alt={def.name} draggable={false} decoding="async" />
        {def.rarity !== 'common' && <span className={styles.sheen} aria-hidden />}
        {(def.rarity === 'epic' || def.rarity === 'legendary') && <span className={styles.sparkles} aria-hidden />}
        {def.rarity === 'legendary' && <span className={styles.foil} aria-hidden />}
      </div>
    </div>
  );
}
