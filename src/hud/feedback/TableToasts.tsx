import { useEffect, useState, type ReactNode } from 'react';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { Icon } from '../../ui';
import { useAnchored } from '../hudContext';
import type { Tracked } from '../projection/tracker';
import { BLOCK_TEXT, COUNTERED_TEXT, NET_TEXT } from '../text';
import { placementFor, type Placement } from './placement';
import styles from './TableToasts.module.css';

/** How long a toast stays (ms at 1×). */
export const TOAST_MS = 2600;

type Tone = 'refused' | 'info';

interface LocalToast {
  id: string;
  text: string;
  tone: Tone;
  placement: Placement;
}

function ToastBody({ text, tone, index }: { text: string; tone: Tone; index: number }) {
  return (
    <div className={styles.toast} data-tone={tone} role="status" style={{ ['--stack' as string]: index }}>
      <Icon name={tone === 'refused' ? 'alert' : 'info'} size="1.1em" tone={tone === 'refused' ? 'current' : 'gold'} />
      <span>{text}</span>
    </div>
  );
}

function AnchoredToast({ spec, text, tone, index }: { spec: Tracked; text: string; tone: Tone; index: number }) {
  const anchor = useAnchored<HTMLDivElement>(spec);
  return (
    <div ref={anchor} className={styles.anchor} data-placement={spec.key}>
      <ToastBody text={text} tone={tone} index={index} />
    </div>
  );
}

/** Says a server notice once, then drops it from the store. */
function useExpire(onExpire: () => void, ms = TOAST_MS): void {
  useEffect(() => {
    const timer = setTimeout(onExpire, ms);
    return () => clearTimeout(timer);
    // Once per toast (the callback identity changes on every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function NoticeToast({ id, ...rest }: { id: number; spec: Placement; text: string; tone: Tone; index: number }) {
  const controller = useMatch();
  useExpire(() => controller.dismissNotice(id));
  return rest.spec ? <AnchoredToast {...rest} spec={rest.spec} /> : <ToastBody {...rest} />;
}

function LocalToastView({ toast, index, onDone }: { toast: LocalToast; index: number; onDone: (id: string) => void }) {
  useExpire(() => onDone(toast.id));
  return toast.placement ? <AnchoredToast spec={toast.placement} text={toast.text} tone={toast.tone} index={index} /> : <ToastBody text={toast.text} tone={toast.tone} index={index} />;
}

/**
 * Short table messages, each said once next to what it is about (PARITY 31, 39, 42, 43, 69):
 * the server's notices and refusals (by `code`), the client's own refusals (feedback, never sent)
 * and countered spells. Nothing here takes input.
 */
export function TableToasts() {
  const controller = useMatch();
  const notices = useMatchState((s) => s.notices);
  const feedback = useMatchState((s) => s.feedback);
  const over = useMatchState((s) => s.presented.result !== null);
  const [local, setLocal] = useState<LocalToast[]>([]);

  // Refusals the client decided itself (nothing was sent, so no server notice follows).
  useEffect(() => {
    if (!feedback || (feedback.kind !== 'blocked' && feedback.kind !== 'invalidTarget')) return;
    const reason = feedback.kind === 'blocked' ? feedback.reason : 'invalidTarget';
    const text = BLOCK_TEXT[reason];
    if (!text) return;
    const toast: LocalToast = { id: `fb-${feedback.at}`, text, tone: 'refused', placement: placementFor(reason, feedback.on) };
    const show = setTimeout(() => setLocal((list) => [...list.filter((t) => t.text !== text), toast].slice(-3)), 0);
    return () => clearTimeout(show);
  }, [feedback]);

  // A countered spell is said where it was cast (PARITY 69).
  useEffect(
    () =>
      controller.cues.on('spell.countered', ({ side, cardId }) => {
        const toast: LocalToast = { id: `ctr-${Date.now()}-${cardId ?? ''}`, text: COUNTERED_TEXT[side], tone: 'info', placement: { key: `hero:${side}`, lift: 0.3, dx: 0, dy: side === 'self' ? -170 : 150 } };
        setLocal((list) => [...list, toast].slice(-3));
      }),
    [controller],
  );

  const done = (id: string) => setLocal((list) => list.filter((t) => t.id !== id));
  if (over) return null;

  // Toasts that share a place stack downwards.
  const stackAt = new Map<string, number>();
  const nextIndex = (placement: Placement) => {
    const key = placement ? `${placement.key}:${placement.dx ?? 0}:${placement.dy ?? 0}` : 'centre';
    const index = stackAt.get(key) ?? 0;
    stackAt.set(key, index + 1);
    return index;
  };
  const centre: ReactNode[] = [];
  const anchored: ReactNode[] = [];
  for (const n of notices) {
    // The connection scrim says the game is gone. A move caught by a dropped link is a calm
    // connection notice (reason unconfirmed), not a refusal.
    if (n.text === NET_TEXT.gameGone) continue;
    const spec = placementFor(n.code);
    const tone = n.kind === 'rejected' ? 'refused' : 'info';
    const node = <NoticeToast key={`n-${n.id}`} id={n.id} spec={spec} text={n.text} tone={tone} index={spec ? nextIndex(spec) : 0} />;
    (spec ? anchored : centre).push(node);
  }
  for (const t of local) {
    const node = <LocalToastView key={t.id} toast={t} index={t.placement ? nextIndex(t.placement) : 0} onDone={done} />;
    (t.placement ? anchored : centre).push(node);
  }
  return (
    <div className={styles.layer}>
      {anchored}
      <div className={styles.centre}>{centre}</div>
    </div>
  );
}
