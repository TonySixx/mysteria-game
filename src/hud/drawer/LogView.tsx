import { useEffect, useRef } from 'react';
import type { EntityRef } from '../../domain/entities';
import type { InspectTarget } from '../../match/interaction/machine';
import type { LogEntry, LogPart, LogSegment } from '../../match/log/combatLog';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { LOG_TEXT } from '../text';
import styles from './Drawer.module.css';

/** Closed list of styles the HUD colours; anything else renders plain (server may add styles). */
const STYLED = new Set(['selfName', 'opponentName', 'spellName', 'cardName', 'damage', 'heal', 'buff', 'draw', 'mana', 'freeze', 'attack', 'health']);

function styleOf(style: string | null | undefined): string | undefined {
  return style && STYLED.has(style) ? style : undefined;
}

function inspectOf(ref: EntityRef | null): InspectTarget | null {
  if (!ref) return null;
  if (ref.kind === 'unit') return { kind: 'unit', id: ref.id };
  if (ref.kind === 'hero') return { kind: 'hero', side: ref.side };
  return null;
}

/** A card name: hover / focus / tap shows it full size on the table (PARITY 74, 75). */
function CardName({ part }: { part: Extract<LogPart, { kind: 'card' }> }) {
  const controller = useMatch();
  const target = inspectOf(part.ref);
  const style = part.cardType === 'unit' ? 'cardName' : 'spellName';
  if (!target) return <span data-style={style}>{part.text}</span>;
  const show = () => controller.setInspect(target);
  const hide = () => controller.setInspect(null);
  return (
    <button type="button" className={styles.cardLink} data-style={style} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} onClick={show}>
      {part.text}
    </button>
  );
}

function Segments({ segments }: { segments: readonly LogSegment[] }) {
  return (
    <>
      {segments.map((s, i) => (
        <span key={i} data-style={styleOf(s.style)}>
          {s.text}
        </span>
      ))}
    </>
  );
}

/** One line from data: event-built parts (with card references), server segments, or plain text — never HTML. */
export function LogLine({ entry }: { entry: LogEntry }) {
  let body;
  if (entry.parts) {
    body = entry.parts.map((p, i) => {
      if (p.kind === 'card') return <CardName key={i} part={p} />;
      if (p.kind === 'player') return <span key={i} data-style={p.side === 'self' ? 'selfName' : 'opponentName'}>{p.text}</span>;
      if (p.kind === 'number') return <span key={i} data-style={p.style}>{p.text}</span>;
      return <span key={i}>{p.text}</span>;
    });
  } else if (entry.segments) {
    body = <Segments segments={entry.segments} />;
  } else {
    body = entry.text;
  }
  return (
    <li className={styles.logLine} data-side={entry.side ?? undefined} data-icon={entry.icon}>
      {body}
    </li>
  );
}

/** The combat log (PARITY 75): newest at the bottom, follows new lines while scrolled down. */
export function LogView() {
  const log = useMatchState((s) => s.log);
  const list = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);

  useEffect(() => {
    const el = list.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [log]);

  if (log.length === 0) return <p className={styles.empty}>{LOG_TEXT.empty}</p>;
  return (
    <ol
      ref={list}
      className={styles.list}
      aria-label={LOG_TEXT.title}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
    >
      {log.map((entry) => (
        <LogLine key={entry.id} entry={entry} />
      ))}
    </ol>
  );
}
