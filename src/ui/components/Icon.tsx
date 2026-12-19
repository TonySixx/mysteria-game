import { useId } from 'react';
import styles from './Icon.module.css';

import { GLYPHS, type Glyph, type IconName } from './iconGlyphs';

export { ICON_NAMES, type IconName } from './iconGlyphs';

export interface IconProps {
  name: IconName;
  /** CSS size (default 1em). */
  size?: number | string;
  tone?: 'gold' | 'current' | 'teal';
  /** Accessible name; without it the icon is decorative (`aria-hidden`). */
  title?: string;
  className?: string;
}

export function Icon({ name, size = '1em', tone = 'current', title, className }: IconProps) {
  const id = `ic${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const glyph: Glyph = GLYPHS[name];
  const paint = tone === 'current' ? 'currentColor' : `url(#${id}g)`;
  return (
    <svg
      className={[styles.icon, tone === 'gold' && styles.gold, className].filter(Boolean).join(' ')}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {tone !== 'current' && (
        <defs>
          {/* user space: a straight stroke (plus, minus) has a zero-height box, where an objectBoundingBox gradient paints nothing */}
          <linearGradient id={`${id}g`} gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2="22">
            {tone === 'gold' ? (
              <>
                <stop offset="0" stopColor="#FFF3C8" />
                <stop offset="0.45" stopColor="#F5C451" />
                <stop offset="1" stopColor="#B87A26" />
              </>
            ) : (
              <>
                <stop offset="0" stopColor="#E8FFFC" />
                <stop offset="0.5" stopColor="#2EE6D6" />
                <stop offset="1" stopColor="#0E8C99" />
              </>
            )}
          </linearGradient>
        </defs>
      )}
      {glyph.fill?.map((d) => <path key={d} d={d} fill={paint} fillRule="evenodd" />)}
      {glyph.stroke?.map((d) => (
        <path key={d} d={d} fill="none" stroke={paint} strokeWidth={glyph.strokeWidth ?? 2.4} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  );
}
