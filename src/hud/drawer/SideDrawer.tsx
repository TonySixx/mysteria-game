import { useEffect, useRef, useState } from 'react';
import { useMatchState } from '../../match/react/matchContext';
import { useSettings } from '../../settings/settingsStore';
import { IconButton } from '../../ui';
import { CHAT_TEXT, DRAWER_TEXT, LOG_TEXT } from '../text';
import { ChatView } from './ChatView';
import styles from './Drawer.module.css';
import { LogView } from './LogView';

type Tab = 'log' | 'chat';

/**
 * Combat log and chat in one collapsible drawer on the left edge (closed by default; on desktop it
 * covers only the table's rim, never a unit). The opener shows unread opponent lines. The log tab
 * honours the `showCombatLog` setting.
 */
export function SideDrawer() {
  const showLog = useSettings((s) => s.showCombatLog);
  const chat = useMatchState((s) => s.chat);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(showLog ? 'log' : 'chat');
  const [seen, setSeen] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const current: Tab = showLog ? tab : 'chat';
  const chatVisible = open && current === 'chat';

  // Lines from the opponent since the chat was last looked at.
  const theirs = chat.filter((m) => !m.own).length;
  useEffect(() => {
    if (!chatVisible) return;
    const mark = setTimeout(() => setSeen(theirs), 0);
    return () => clearTimeout(mark);
  }, [chatVisible, theirs]);
  const unread = chatVisible ? 0 : Math.max(0, theirs - seen);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <div className={styles.opener}>
        <IconButton
          icon="scroll"
          className={styles.openerButton}
          label={unread > 0 ? DRAWER_TEXT.openUnread(unread) : DRAWER_TEXT.open}
          aria-expanded={open}
          pressed={open}
          badge={unread > 0 ? (unread > 9 ? '9+' : unread) : undefined}
          onClick={() => setOpen((o) => !o)}
        />
      </div>
      {open && (
        <div
          ref={panel}
          className={styles.drawer}
          role="dialog"
          aria-label={DRAWER_TEXT.title}
          data-hud-capture
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
        >
          <div className={styles.tabs} role="tablist">
            {showLog && (
              <button type="button" role="tab" aria-selected={current === 'log'} className={styles.tab} onClick={() => setTab('log')}>
                {LOG_TEXT.title}
              </button>
            )}
            <button type="button" role="tab" aria-selected={current === 'chat'} className={styles.tab} onClick={() => setTab('chat')}>
              {CHAT_TEXT.title}
              {unread > 0 && <span className={styles.tabBadge}>{unread}</span>}
            </button>
            <IconButton icon="close" label={DRAWER_TEXT.close} onClick={() => setOpen(false)} />
          </div>
          <div className={styles.body} role="tabpanel">
            {current === 'log' ? <LogView /> : <ChatView active={chatVisible} />}
          </div>
        </div>
      )}
    </>
  );
}
