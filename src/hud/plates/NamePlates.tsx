import { useRef } from 'react';
import type { Side } from '../../domain/types';
import { useMatchState } from '../../match/react/matchContext';
import { cx, Icon } from '../../ui';
import { PlateEmotes } from '../emotes/EmotePicker';
import { useAnchored, useHud } from '../hudContext';
import { plainName } from '../text';
import { HAND_FOCUS_ANCHOR, PLATE_OFFSET, plateDetail } from './layout';
import styles from './NamePlates.module.css';

function Plate({ side }: { side: Side }) {
  const { info } = useHud();
  const root = useRef<HTMLDivElement | null>(null);
  const username = useMatchState((s) => s.presented.players[side].username);
  const over = useMatchState((s) => s.presented.result !== null);
  // The server relays no emotes once the game has ended (even while the board still plays the end).
  const ended = useMatchState((s) => s.authoritative.result !== null);
  const active = useMatchState((s) => s.presented.activeSide === side && s.presented.result === null && s.presented.gameId !== 'pending');
  const ref = useAnchored<HTMLDivElement>({
    key: `hero:${side}`,
    lift: 0.3,
    ...PLATE_OFFSET[side],
    // Phones: the opponent plate ends before the mana bar in the corner (CSS reads its left edge).
    onMove: side === 'opponent' ? (x) => root.current?.style.setProperty('--plate-left', `${x}px`) : undefined,
  });
  // The own plate gives way while a hand card is lifted or held: that card reaches over it.
  // Until the board registers `hand:focus`, the hand card's rules box (inspect) stands for "lifted".
  const holding = useMatchState((s) => side === 'self' && (s.interaction.mode === 'card' || s.inspect?.kind === 'hand'));
  const focus = useAnchored<HTMLSpanElement>(
    side === 'self'
      ? {
          key: HAND_FOCUS_ANCHOR,
          onPresence: (present) => {
            if (root.current) root.current.dataset.handFocus = present ? 'true' : 'false';
          },
        }
      : null,
  );

  // The AI's name carries " (AI)" from the server; the sub-line (on phones the hero's inspect card) says it.
  const name = side === 'opponent' ? plainName(username, info.isAIGame) : username;
  const detail = plateDetail(side, info);
  const opponentMuted = useMatchState((s) => s.opponentMuted);
  const muted = side === 'opponent' && opponentMuted && !info.isAIGame;

  return (
    <div
      ref={(el) => {
        root.current = el;
        ref(el);
      }}
      className={cx(styles.anchor, holding && styles.yield)}
      data-testid={`plate-${side}`}
    >
      {side === 'self' && <span ref={focus} className={styles.focusProbe} aria-hidden="true" />}
      <div className={cx(styles.plate, styles[side], active && styles.active, over && styles.gone)}>
        <span className={styles.gem} aria-hidden="true" />
        <span className={styles.text}>
          <span className={styles.name}>{name}</span>
          {detail && <span className={cx(styles.detail, side === 'opponent' && info.isAIGame && styles.phoneHidden)}>{detail}</span>}
          {active && <span className="v2-visually-hidden">{side === 'self' ? 'Your turn' : 'Their turn'}</span>}
        </span>
        {muted && (
          <span className={styles.muted} title="Muted">
            <Icon name="soundOff" size="100%" title="Muted" />
          </span>
        )}
        {side === 'self' && !ended && <PlateEmotes />}
      </div>
    </div>
  );
}

/** Player names (and rank or AI difficulty) beside both heroes; the active side glows. The own plate opens the emotes. */
export function NamePlates() {
  return (
    <>
      <Plate side="opponent" />
      <Plate side="self" />
    </>
  );
}
