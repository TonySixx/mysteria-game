import { useEffect, useRef, useState } from 'react';
import type { EmoteId } from '../../domain/intents';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { IconButton } from '../../ui';
import { useAnchored } from '../hudContext';
import { EMOTE_LABELS, EMOTE_ORDER, EMOTE_TEXT, socialRefusalText } from '../text';
import styles from './EmotePicker.module.css';

/** The server's emote rate: 3 at once, then one per 2 s. */
export const EMOTE_BURST = 3;
export const EMOTE_REFILL_MS = 2000;

/** Token bucket like the server's, so the player hears "slow down" before a refusal. */
function useEmoteBucket() {
  const bucket = useRef({ tokens: EMOTE_BURST, at: 0 });
  return () => {
    const now = Date.now();
    const b = bucket.current;
    if (b.at) b.tokens = Math.min(EMOTE_BURST, b.tokens + (now - b.at) / EMOTE_REFILL_MS);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  };
}

/**
 * Emotes (PARITY 76, 77): a button between the own plate and the own hero opens the six emotes;
 * the hero then says it in a bubble (SpeechBubbles). Too fast → a short note, nothing sent.
 */
export function EmotePicker() {
  const controller = useMatch();
  const over = useMatchState((s) => s.presented.result !== null);
  const refused = useMatchState((s) => (s.socialFeedback?.intent === 'emote' ? s.socialFeedback : null));
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const take = useEmoteBucket();
  const anchor = useAnchored<HTMLDivElement>({ key: 'hero:self', lift: 0.3, dx: -190, dy: 40 });

  useEffect(() => {
    if (!refused) return;
    const show = setTimeout(() => setNote(socialRefusalText(refused.code, refused.message)), 0);
    return () => clearTimeout(show);
  }, [refused]);

  useEffect(() => {
    if (!note) return;
    const hide = setTimeout(() => setNote(null), 2200);
    return () => clearTimeout(hide);
  }, [note]);

  if (over) return null;

  const send = (emote: EmoteId) => {
    if (!take()) {
      setNote(EMOTE_TEXT.tooFast);
      return;
    }
    controller.sendEmote(emote);
    setOpen(false);
  };

  return (
    <div ref={anchor} className={styles.anchor}>
      <div
        className={styles.root}
        data-hud-capture
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        {open && (
          <div className={styles.menu} role="menu" aria-label={EMOTE_TEXT.title}>
            {EMOTE_ORDER.map((id) => (
              <button key={id} type="button" role="menuitem" className={styles.emote} onClick={() => send(id)}>
                {EMOTE_LABELS[id]}
              </button>
            ))}
          </div>
        )}
        {note && (
          <p className={styles.note} role="status">
            {note}
          </p>
        )}
        <IconButton icon="sparkle" className={styles.button} label={EMOTE_TEXT.open} aria-expanded={open} pressed={open} onClick={() => setOpen((o) => !o)} />
      </div>
    </div>
  );
}
