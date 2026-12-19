import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { Button, Toggle } from '../../ui';
import { useHud } from '../hudContext';
import { CHAT_TEXT, socialRefusalText } from '../text';
import styles from './Drawer.module.css';

/** Typed length limit (PARITY 78; the server allows more). */
export const CHAT_MAX_LENGTH = 100;
/** The server's chat rate: 5 lines per 10 s. */
export const CHAT_BURST = 5;
export const CHAT_WINDOW_MS = 10_000;

/** Chat with the opponent (PARITY 76–79): plain text, typed limit, rate feedback, mute. */
export function ChatView({ active }: { active: boolean }) {
  const controller = useMatch();
  const { info } = useHud();
  const chat = useMatchState((s) => s.chat);
  const muted = useMatchState((s) => s.opponentMuted);
  const refused = useMatchState((s) => (s.socialFeedback?.intent === 'chat' ? s.socialFeedback : null));
  const over = useMatchState((s) => s.presented.result !== null);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const sentAt = useRef<number[]>([]);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat, active]);

  useEffect(() => {
    if (active) input.current?.focus({ preventScroll: true });
  }, [active]);

  // The server refused a line (rate limit, game over…): say why, in place.
  useEffect(() => {
    if (!refused) return;
    const show = setTimeout(() => setNote(socialRefusalText(refused.code, refused.message)), 0);
    return () => clearTimeout(show);
  }, [refused]);

  const send = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const now = Date.now();
    sentAt.current = sentAt.current.filter((t) => now - t < CHAT_WINDOW_MS);
    if (sentAt.current.length >= CHAT_BURST) {
      setNote(CHAT_TEXT.tooFast);
      return;
    }
    if (controller.sendChat(text) === null) return;
    sentAt.current.push(now);
    setDraft('');
    setNote(null);
  };

  return (
    <div className={styles.chat}>
      {info.isAIGame === false && (
        <div className={styles.chatBar}>
          <Toggle label={CHAT_TEXT.mute} checked={muted} onChange={(on) => controller.setOpponentMuted(on)} />
        </div>
      )}
      {chat.length === 0 ? (
        <p className={styles.empty}>{muted ? CHAT_TEXT.mutedEmpty : CHAT_TEXT.empty}</p>
      ) : (
        <ol ref={list} className={styles.list} aria-label={CHAT_TEXT.title} aria-live="polite">
          {chat.map((m) => (
            <li key={m.id} className={styles.chatLine} data-own={m.own || undefined}>
              <span className={styles.sender} data-style={m.own ? 'selfName' : 'opponentName'}>
                {m.sender}
              </span>
              <span className={styles.message}>{m.text}</span>
            </li>
          ))}
        </ol>
      )}
      <form className={styles.compose} onSubmit={send}>
        <input
          ref={input}
          className={styles.input}
          value={draft}
          maxLength={CHAT_MAX_LENGTH}
          disabled={over}
          placeholder={over ? CHAT_TEXT.closed : CHAT_TEXT.placeholder}
          aria-label={CHAT_TEXT.placeholder}
          onChange={(e) => {
            setDraft(e.target.value);
            if (note) setNote(null);
          }}
        />
        <Button variant="plain" size="sm" type="submit" disabled={over || !draft.trim()}>
          {CHAT_TEXT.send}
        </Button>
      </form>
      <p className={styles.note} role="status">
        {note ?? `${draft.length}/${CHAT_MAX_LENGTH}`}
      </p>
    </div>
  );
}
