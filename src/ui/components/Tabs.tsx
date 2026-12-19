import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '../cx';
import { playUiSound, UI_SOUNDS } from '../sound';
import styles from './Tabs.module.css';

export interface TabItem<T extends string = string> {
  id: T;
  label: ReactNode;
  /** Small count or marker after the label. */
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  /** Selected tab; `null` (or an id no tab has) = none selected, e.g. a list sorted by a column
   *  without a tab. The first enabled tab then stays in the tab order. */
  value: T | null;
  onChange: (id: T) => void;
  /** Accessible name of the tab list. */
  label: string;
  /** Prefix of the tab panels' ids (`${idPrefix}-${id}`) for aria-controls. */
  idPrefix?: string;
  size?: 'md' | 'sm';
  className?: string;
}

/** Gilded tab bar: arrow keys / Home / End move between tabs (WAI-ARIA tabs pattern). */
export function Tabs<T extends string>({ items, value, onChange, label, idPrefix, size = 'md', className }: TabsProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = items.map((item, i) => (item.disabled ? -1 : i)).filter((i) => i >= 0);
  const selectedIndex = items.findIndex((item) => item.id === value && !item.disabled);
  /** Roving tabindex: the selected tab, or the first enabled one when nothing is selected. */
  const tabStop = selectedIndex >= 0 ? selectedIndex : (enabled[0] ?? -1);

  const select = (index: number) => {
    const item = items[index];
    if (!item || item.disabled) return;
    refs.current[index]?.focus();
    if (item.id !== value) {
      playUiSound(UI_SOUNDS.tab);
      onChange(item.id);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const pos = enabled.indexOf(selectedIndex);
    let next: number | undefined;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = enabled[(pos + 1) % enabled.length];
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = pos < 0 ? enabled[enabled.length - 1] : enabled[(pos - 1 + enabled.length) % enabled.length];
    else if (event.key === 'Home') next = enabled[0];
    else if (event.key === 'End') next = enabled[enabled.length - 1];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
  };

  return (
    <div role="tablist" aria-label={label} className={cx(styles.tabs, styles[size], className)} onKeyDown={onKeyDown}>
      {items.map((item, i) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={idPrefix ? `${idPrefix}-tab-${item.id}` : undefined}
            aria-controls={idPrefix ? `${idPrefix}-${item.id}` : undefined}
            aria-selected={selected}
            tabIndex={i === tabStop ? 0 : -1}
            disabled={item.disabled}
            className={cx(styles.tab, selected && styles.selected)}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse' && !selected && !item.disabled) playUiSound(UI_SOUNDS.hover);
            }}
            onClick={() => select(i)}
          >
            <span className={styles.label}>{item.label}</span>
            {item.badge !== undefined && item.badge !== null && <span className={styles.badge}>{item.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}
