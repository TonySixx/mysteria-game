import type { Side } from '../../domain/types';
import { useMatchState } from '../../match/react/matchContext';
import { cx, Icon } from '../../ui';
import { PlateEmotes } from '../emotes/EmotePicker';
import { useAnchored, useHud } from '../hudContext';
import { aiLabel } from '../text';
import { PLATE_OFFSET } from './layout';
import styles from './NamePlates.module.css';

function Plate({ side }: { side: Side }) {
  const { info } = useHud();
  const name = useMatchState((s) => s.presented.players[side].username);
  const over = useMatchState((s) => s.presented.result !== null);
  const active = useMatchState((s) => s.presented.activeSide === side && s.presented.result === null && s.presented.gameId !== 'pending');
  const ref = useAnchored<HTMLDivElement>({ key: `hero:${side}`, lift: 0.3, ...PLATE_OFFSET[side] });

  let detail: string | null = null;
  if (side === 'opponent') {
    if (info.isAIGame) detail = aiLabel(info.aiDifficulty);
    else if (info.opponentRank != null) detail = `Rank ${info.opponentRank}`;
  } else if (info.selfRank != null) {
    detail = `Rank ${info.selfRank}`;
  }
  const opponentMuted = useMatchState((s) => s.opponentMuted);
  const muted = side === 'opponent' && opponentMuted && !info.isAIGame;

  return (
    <div ref={ref} className={styles.anchor} data-testid={`plate-${side}`}>
      <div className={cx(styles.plate, styles[side], active && styles.active, over && styles.gone)}>
        <span className={styles.gem} aria-hidden="true" />
        <span className={styles.text}>
          <span className={styles.name}>{name}</span>
          {detail && <span className={styles.detail}>{detail}</span>}
          {active && <span className="v2-visually-hidden">{side === 'self' ? 'Your turn' : 'Their turn'}</span>}
        </span>
        {muted && (
          <span className={styles.muted} title="Muted">
            <Icon name="soundOff" size="100%" title="Muted" />
          </span>
        )}
        {side === 'self' && !over && <PlateEmotes />}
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
