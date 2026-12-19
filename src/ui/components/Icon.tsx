import { useId } from 'react';
import styles from './Icon.module.css';

/**
 * Hand-built 24×24 glyphs (made for Mysteria, no third-party icon set). Filled, chunky shapes
 * like the gold glyphs in menu.png / battlefield.png; `tone="gold"` paints them with the
 * gilded gradient, `tone="current"` uses the text colour.
 */
interface Glyph {
  /** Filled paths (evenodd). */
  fill?: string[];
  /** Stroked paths (round caps/joins). */
  stroke?: string[];
  strokeWidth?: number;
}

function gearPath(teeth = 8, outer = 10.4, root = 7.9, hole = 3.4): string {
  const pts: string[] = [];
  const step = (Math.PI * 2) / teeth;
  const tooth = step * 0.26;
  const flank = step * 0.1;
  for (let i = 0; i < teeth; i++) {
    const a = i * step - Math.PI / 2;
    const seq: Array<[number, number]> = [
      [a - tooth - flank, root],
      [a - tooth, outer],
      [a + tooth, outer],
      [a + tooth + flank, root],
    ];
    for (const [ang, r] of seq) pts.push(`${(12 + r * Math.cos(ang)).toFixed(2)} ${(12 + r * Math.sin(ang)).toFixed(2)}`);
  }
  const ring = `M${pts.join('L')}Z`;
  const h = `M${12 + hole} 12a${hole} ${hole} 0 1 0 ${-2 * hole} 0a${hole} ${hole} 0 1 0 ${2 * hole} 0Z`;
  return `${ring}${h}`;
}

const SPEAKER = 'M2.5 9h4.2L12 4.6v14.8L6.7 15H2.5Z';

const GLYPHS = {
  gear: { fill: [gearPath()] },
  sound: { fill: [SPEAKER], stroke: ['M15.2 8.6a4.8 4.8 0 0 1 0 6.8', 'M17.9 5.9a8.6 8.6 0 0 1 0 12.2'], strokeWidth: 2.2 },
  soundOff: { fill: [SPEAKER], stroke: ['M15.5 9.5l5 5', 'M20.5 9.5l-5 5'], strokeWidth: 2.4 },
  music: { fill: ['M9.5 5.6 20 3.5v11.3a3 3 0 1 1-2-2.83V8.1l-6.5 1.3v7.4a3 3 0 1 1-2-2.83Z'] },
  flag: { fill: ['M4.6 2.5h2.1v19H4.6Z', 'M6.7 3.6c2.6-1.3 4.8-.2 6.9.6 2 .8 3.9 1.3 6.6.1v9.3c-2.7 1.2-4.6.7-6.6-.1-2.1-.8-4.3-1.9-6.9-.6Z'] },
  arrowLeft: { fill: ['M10.6 4.2 2.8 12l7.8 7.8v-5h10.6V9.2H10.6Z'] },
  arrowRight: { fill: ['M13.4 4.2 21.2 12l-7.8 7.8v-5H2.8V9.2h10.6Z'] },
  close: { stroke: ['M5.5 5.5l13 13', 'M18.5 5.5l-13 13'], strokeWidth: 3.2 },
  check: { stroke: ['M4 12.6l5.1 5.1L20.2 6.4'], strokeWidth: 3.4 },
  plus: { stroke: ['M12 4.5v15', 'M4.5 12h15'], strokeWidth: 3.2 },
  minus: { stroke: ['M4.5 12h15'], strokeWidth: 3.2 },
  chevronDown: { stroke: ['M5.5 9l6.5 6.5L18.5 9'], strokeWidth: 3 },
  chevronUp: { stroke: ['M5.5 15l6.5-6.5 6.5 6.5'], strokeWidth: 3 },
  chevronLeft: { stroke: ['M15 5.5 8.5 12l6.5 6.5'], strokeWidth: 3 },
  chevronRight: { stroke: ['M9 5.5l6.5 6.5L9 18.5'], strokeWidth: 3 },
  info: { fill: ['M12 1.8a10.2 10.2 0 1 1 0 20.4 10.2 10.2 0 0 1 0-20.4ZM10.6 10.2v7.6h2.8v-7.6ZM12 5.4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z'] },
  alert: { fill: ['M12 2.2 23 21.4H1ZM10.6 9v6.6h2.8V9Zm1.4 8.2a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2Z'] },
  success: { fill: ['M12 1.8a10.2 10.2 0 1 1 0 20.4 10.2 10.2 0 0 1 0-20.4Zm4.6 5.8-6.1 6.1-3-3-2 2 5 5 8.1-8.1Z'] },
  lock: { fill: ['M5 10.5h14v11H5Zm6 3.5v4h2v-4Z'], stroke: ['M8 10.5V7.6a4 4 0 0 1 8 0v2.9'], strokeWidth: 2.4 },
  cards: { fill: ['M8.6 3.2h10.2a1.6 1.6 0 0 1 1.6 1.6v12.8a1.6 1.6 0 0 1-1.6 1.6H8.6A1.6 1.6 0 0 1 7 17.6V4.8a1.6 1.6 0 0 1 1.6-1.6Z', 'M3.6 6.6l2.2-.6v12.6a2.6 2.6 0 0 0 2.6 2.6h7.5l-.2.4a1.6 1.6 0 0 1-2 1.1L4.7 20.5a1.6 1.6 0 0 1-1.1-2Z'] },
  store: { fill: ['M4.2 8h15.6l-1.3 13.5H5.5Z'], stroke: ['M8.4 10.5V7a3.6 3.6 0 0 1 7.2 0v3.5'], strokeWidth: 2.2 },
  user: { fill: ['M12 2.6a4.9 4.9 0 1 1 0 9.8 4.9 4.9 0 0 1 0-9.8ZM3 21.4c0-4.6 4-7.4 9-7.4s9 2.8 9 7.4Z'] },
  trophy: { fill: ['M6.5 3h11v6.2a5.5 5.5 0 0 1-4.1 5.3v3.3h3.4v3H7.2v-3h3.4v-3.3a5.5 5.5 0 0 1-4.1-5.3Z'], stroke: ['M6.5 5.2H3.4v1.6a3.4 3.4 0 0 0 3.4 3.4', 'M17.5 5.2h3.1v1.6a3.4 3.4 0 0 1-3.4 3.4'], strokeWidth: 1.8 },
  scroll: { fill: ['M6 3h12.4a2.6 2.6 0 0 1 0 5.2H17v10.2A2.6 2.6 0 0 1 14.4 21H5.6a2.6 2.6 0 0 1 0-5.2H7V5.6A2.6 2.6 0 0 0 6 3Zm3.4 5.2v1.9h5.2V8.2Zm0 3.8v1.9h5.2V12Z'] },
  logout: { fill: ['M3.5 3h9.5v4h-2.4V5.4H5.9v13.2h4.7V17H13v4H3.5Z', 'M15.4 7.4 20.8 12l-5.4 4.6v-3.2H8.6v-2.8h6.8Z'] },
  community: { fill: ['M3 4h12.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8.2L4.4 17v-3H3a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 3 4Z', 'M18.6 8h2a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 20.6 18h-1.2v3l-3.8-3H9.8a1.5 1.5 0 0 1-1.5-1.5v-1h8.8a1.5 1.5 0 0 0 1.5-1.5Z'] },
  sparkle: { fill: ['M12 1.5c.8 5.6 4.9 9.7 10.5 10.5-5.6.8-9.7 4.9-10.5 10.5C11.2 16.9 7.1 12.8 1.5 12 7.1 11.2 11.2 7.1 12 1.5Z'] },
  eye: { fill: ['M12 5c5.2 0 9 4.3 10.4 7-1.4 2.7-5.2 7-10.4 7S3 14.7 1.6 12C3 9.3 6.8 5 12 5Zm0 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z'] },
  eyeOff: { fill: ['M12 5c5.2 0 9 4.3 10.4 7-1.4 2.7-5.2 7-10.4 7S3 14.7 1.6 12C3 9.3 6.8 5 12 5Zm0 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z'], stroke: ['M3.5 3.5l17 17'], strokeWidth: 2.6 },
  pack: { fill: ['M5 2.8h12.6A1.6 1.6 0 0 1 19.2 4.4v15.2a1.6 1.6 0 0 1-1.6 1.6H5A1.6 1.6 0 0 1 3.4 19.6V4.4A1.6 1.6 0 0 1 5 2.8Zm6.3 4.4-3.4 4.8 3.4 4.8 3.4-4.8Z', 'M20.2 5h.4a1.2 1.2 0 0 1 1.2 1.2v13.6a1.2 1.2 0 0 1-1.2 1.2h-.4Z'] },
  refresh: { stroke: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3'], fill: ['M21 2.8v7.4h-7.4Z'], strokeWidth: 2.8 },
  search: { fill: ['M10 2.5a7.5 7.5 0 0 1 6.1 11.9l5.2 5.2-2.1 2.1-5.2-5.2A7.5 7.5 0 1 1 10 2.5Zm0 3a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z'] },
  crown: { fill: ['M2.5 7.5 7.2 11 12 4l4.8 7 4.7-3.5-1.8 11H4.3ZM4.6 20h14.8v1.8H4.6Z'] },
  play: { fill: ['M6 3.5 20 12 6 20.5Z'] },
  sword: { fill: ['M19.8 2.3h1.9v1.9L11 14.9l-1.9-1.9Z', 'M6.6 12.2l5.2 5.2-1.6 1.6-1.6-1.6-2.9 2.9a1.6 1.6 0 0 1-2.3-2.3l2.9-2.9-1.6-1.6Z'] },
  heart: { fill: ['M12 21.2 3.4 12.6a5.2 5.2 0 0 1 7.4-7.4L12 6.4l1.2-1.2a5.2 5.2 0 1 1 7.4 7.4Z'] },
} satisfies Record<string, Glyph>;

export type IconName = keyof typeof GLYPHS;
export const ICON_NAMES = Object.keys(GLYPHS) as IconName[];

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
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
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
