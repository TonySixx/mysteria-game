import { useMemo, useState } from 'react';
import { Button } from '../../ui/components/Button';
import { IconButton } from '../../ui/components/IconButton';
import { Icon } from '../../ui/components/Icon';
import { Skeleton } from '../../ui/components/Skeleton';
import { cx } from '../../ui/cx';
import { PLAYERS_PAGE, PRESENCE_ICONS, PRESENCE_LABELS, sortPlayers } from './presence';
import type { OnlinePlayer } from './sessionTypes';
import styles from './Play.module.css';

const numbers = new Intl.NumberFormat('en-US');

export interface OnlinePlayersProps {
  players: readonly OnlinePlayer[];
  /** Connected to the game server (else the list is not live). */
  connected: boolean;
  onRefresh?: () => void;
  className?: string;
}

/** Who is online, with rank and status (Online / Searching for game / In game), live. */
export function OnlinePlayers({ players, connected, onRefresh, className }: OnlinePlayersProps) {
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => sortPlayers(players), [players]);
  const shown = all ? sorted : sorted.slice(0, PLAYERS_PAGE);
  const searching = players.filter((p) => p.status === 'searching' && !p.isSelf).length;

  let body;
  if (!connected) {
    body = <p className={styles.listEmpty}>Connect to the game server to see who is online.</p>;
  } else if (players.length === 0) {
    body = (
      <div className={styles.listLoading} aria-busy="true">
        <span className="v2-visually-hidden">Loading players…</span>
        <Skeleton shape="text" lines={4} />
      </div>
    );
  } else {
    body = (
      <>
        <div className={styles.table} role="table" aria-label="Online players" aria-rowcount={players.length + 1}>
          <div className={cx(styles.tr, styles.th)} role="row">
            <span role="columnheader">Player</span>
            <span role="columnheader" className={styles.num}>
              Rank
            </span>
            <span role="columnheader">Status</span>
          </div>
          <div className={styles.tbody} role="rowgroup">
            {shown.map((p) => (
              <div key={p.userId} className={cx(styles.tr, p.isSelf && styles.self)} role="row">
                <span role="cell" className={styles.player} title={p.username}>
                  {p.username}
                  {p.isSelf && <span className={styles.you}> (you)</span>}
                </span>
                <span role="cell" className={styles.num}>
                  {numbers.format(p.rank)}
                </span>
                <span role="cell" className={cx(styles.presence, styles[p.status])} title={PRESENCE_LABELS[p.status]}>
                  <Icon name={PRESENCE_ICONS[p.status]} className={styles.presenceIcon} />
                  <span className={styles.presenceLabel}>{PRESENCE_LABELS[p.status]}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        {players.length === 1 && <p className={styles.listEmpty}>No other players are online right now.</p>}
        {!all && sorted.length > PLAYERS_PAGE && (
          <Button variant="plain" size="sm" onClick={() => setAll(true)}>
            Show all {numbers.format(sorted.length)} players
          </Button>
        )}
      </>
    );
  }

  return (
    <section className={cx(styles.players, className)} aria-labelledby="online-players-title">
      <header className={styles.playersHead}>
        <h2 id="online-players-title" className={styles.playersTitle}>
          Online Players
          {connected && players.length > 0 && <span className={styles.count}> · {numbers.format(players.length)}</span>}
        </h2>
        {onRefresh && connected && <IconButton icon="refresh" label="Refresh the list" size="sm" onClick={onRefresh} />}
      </header>
      {connected && searching > 0 && (
        <p className={styles.searchingNote}>
          {searching === 1 ? 'One player is' : `${numbers.format(searching)} players are`} looking for a game now.
        </p>
      )}
      {body}
    </section>
  );
}
