import { useEffect, useId, useRef, useState } from 'react';
import { AvatarBadge } from '../../ui/components/AvatarBadge';
import { Icon, type IconName } from '../../ui/components/Icon';
import { Panel } from '../../ui/components/Panel';
import { cx } from '../../ui/cx';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import styles from './Home.module.css';

export interface AccountMenuItem {
  id: string;
  label: string;
  icon: IconName;
  onSelect: () => void;
  /** Shown in red tones (log out). */
  danger?: boolean;
}

export interface AccountMenuProps {
  username: string;
  /** Rank points (PvP rating, starts at 1000); null while unknown. */
  rank: number | null;
  portraitUrl?: string;
  items: readonly AccountMenuItem[];
  className?: string;
}

const numbers = new Intl.NumberFormat('en-US');

/**
 * The avatar of menu.png (top right) as a disclosure button: name and rank, Profile, Card backs,
 * Log out. Esc or a click outside closes it and focus returns to the avatar.
 */
export function AccountMenu({ username, rank, portraitUrl, items, className }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const rankText = rank === null ? null : `${numbers.format(rank)} rank points`;

  return (
    <div ref={root} className={cx(styles.account, className)}>
      <button
        ref={button}
        type="button"
        className={styles.avatarButton}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Account: ${username}${rankText ? `, ${rankText}` : ''}`}
        title={username}
        onPointerEnter={(e) => e.pointerType === 'mouse' && playUiSound(UI_SOUNDS.hover)}
        onClick={() => {
          playUiSound(open ? UI_SOUNDS.panelClose : UI_SOUNDS.panelOpen);
          setOpen((v) => !v);
        }}
      >
        <AvatarBadge imageUrl={portraitUrl} name={username} level={rank} levelLabel="rank" />
      </button>
      <div id={id} className={styles.accountPopover} hidden={!open}>
        <Panel variant="plain" padding="sm" as="div" className={styles.accountPanel}>
          <div className={styles.accountHead}>
            <span className={styles.accountName}>{username}</span>
            {rankText && (
              <span className={styles.accountRank}>
                <Icon name="crown" tone="gold" /> {rankText}
              </span>
            )}
          </div>
          <ul className={styles.accountList}>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={cx(styles.accountItem, item.danger && styles.danger)}
                  onClick={() => {
                    playUiSound(UI_SOUNDS.click);
                    setOpen(false);
                    item.onSelect();
                  }}
                >
                  <Icon name={item.icon} tone={item.danger ? undefined : 'gold'} className={styles.accountIcon} />
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}
