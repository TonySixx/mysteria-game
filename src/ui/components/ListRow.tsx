import type { ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import styles from './ListRow.module.css';

export interface ListRowProps {
  /** Left visual: avatar, icon, card thumbnail. */
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Right side: badges, buttons, counts. */
  trailing?: ReactNode;
  /** Makes the whole row a button. */
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Row in a gilded list (friends, decks, challenges, history). Clickable when `onClick` is set. */
export function ListRow({ leading, title, subtitle, trailing, onClick, selected, disabled, className }: ListRowProps) {
  const body = (
    <>
      {leading && <span className={styles.leading}>{leading}</span>}
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
      </span>
      {trailing && <span className={styles.trailing}>{trailing}</span>}
    </>
  );
  const cls = cx(styles.row, onClick && styles.interactive, selected && styles.selected, disabled && styles.disabled, className);
  if (!onClick) return <div className={cls}>{body}</div>;
  return (
    <button
      type="button"
      className={cls}
      disabled={disabled}
      aria-pressed={selected === undefined ? undefined : selected}
      onPointerEnter={(e) => e.pointerType === 'mouse' && !disabled && playUiSound(UI_SOUNDS.hover)}
      onClick={() => {
        playUiSound(UI_SOUNDS.click);
        onClick();
      }}
    >
      {body}
    </button>
  );
}
