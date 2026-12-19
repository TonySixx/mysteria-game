import { useState, type CSSProperties } from 'react';
import { back } from '../../app/router';
import type { RouteComponentProps } from '../../app/routeTypes';
import { useAudioScene } from '../../audio/react';
import type { HeroDef, LeaderboardEntry, LeaderboardSort } from '../../data';
import { useHeroes, useLeaderboard, useMyProfile } from '../../data/react/hooks';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import { Button, cx, EmptyState, Icon, IconButton, Panel, ProgressBar, ScreenFrame, Skeleton, Tabs } from '../../ui';
import { formatNumber, formatRate, plural } from '../profile/shared/format';
import { HeaderGold } from '../profile/shared/HeaderGold';
import { HeroPortrait } from '../profile/shared/HeroPortrait';
import styles from './LeaderboardScreen.module.css';

type Direction = 'asc' | 'desc';

interface Column {
  sort: LeaderboardSort;
  label: string;
  /** Shown on narrow screens too. */
  essential?: boolean;
}

/** PARITY 93 columns (position and player come first). */
const COLUMNS: readonly Column[] = [
  { sort: 'rank', label: 'Points', essential: true },
  { sort: 'wins', label: 'Wins' },
  { sort: 'losses', label: 'Losses' },
  { sort: 'winRate', label: 'Win rate' },
];

const VIEWS = [
  { id: 'rank', label: 'Rank points' },
  { id: 'wins', label: 'Wins' },
  { id: 'winRate', label: 'Win rate' },
] as const satisfies readonly { id: LeaderboardSort; label: string }[];

const SORT_NAMES: Readonly<Record<LeaderboardSort, string>> = {
  rank: 'rank points',
  wins: 'wins',
  losses: 'losses',
  totalGames: 'games played',
  winRate: 'win rate',
  username: 'name',
};

/** Views whose server positions are real places (medals, podium, "#n"). */
const RANKED_SORTS: ReadonlySet<LeaderboardSort> = new Set<LeaderboardSort>(['rank', 'wins', 'winRate']);

/** Places mean something only for points, wins or win rate, best first (review H2). */
const isRanked = (sort: LeaderboardSort, direction: Direction) => direction === 'desc' && RANKED_SORTS.has(sort);

const isSortName = (value: string): value is LeaderboardSort => Object.hasOwn(SORT_NAMES, value);

/** Natural first direction of a column: names A→Z, numbers high → low. */
const defaultDirection = (sort: LeaderboardSort): Direction => (sort === 'username' ? 'asc' : 'desc');

function metric(entry: LeaderboardEntry, sort: LeaderboardSort): string {
  switch (sort) {
    case 'wins':
      return plural(entry.wins, 'win');
    case 'winRate':
      return entry.winRate === null ? '—' : formatRate(entry.winRate);
    case 'losses':
      return plural(entry.losses, 'loss', 'losses');
    case 'totalGames':
      return plural(entry.totalGames, 'game');
    default:
      return `${formatNumber(entry.rank)} pts`;
  }
}

function heroOf(heroes: readonly HeroDef[], id: number | null | undefined): HeroDef | null {
  return id == null ? null : (heroes.find((h) => h.id === id) ?? null);
}

function Medal({ position }: { position: number }) {
  if (position > 3) return <span className={styles.posNumber}>{formatNumber(position)}</span>;
  const names = ['Gold', 'Silver', 'Bronze'];
  return (
    <span className={cx(styles.medal, styles[`medal${position}`])} role="img" aria-label={`${names[position - 1]} medal, place ${position}`}>
      {position}
    </span>
  );
}

function PlayerCell({ entry, heroes }: { entry: LeaderboardEntry; heroes: readonly HeroDef[] }) {
  const hero = heroOf(heroes, entry.heroId);
  return (
    <span className={styles.player}>
      <HeroPortrait image={hero?.image ?? null} size="max(34px, calc(58 * var(--u)))" label={hero ? hero.name : undefined} />
      <span className={styles.playerName}>
        <bdi>{entry.username}</bdi>
        {entry.isMe && <span className={styles.youTag}>You</span>}
      </span>
      {entry.cardBackId != null && <CardBackPreview slug={entry.cardBackId} width="max(20px, calc(32 * var(--u)))" animated={false} className={styles.miniBack} />}
    </span>
  );
}

function Row({ entry, heroes, sort, ranked, pinned = false }: { entry: LeaderboardEntry; heroes: readonly HeroDef[]; sort: LeaderboardSort; ranked: boolean; pinned?: boolean }) {
  const cell = (s: LeaderboardSort, content: string) => (
    <span role="cell" className={cx(styles.num, s === sort && styles.active, !COLUMNS.find((c) => c.sort === s)?.essential && styles.optional)}>
      {content}
    </span>
  );
  // A place exists only in a ranking (the server sends null otherwise); never an invented row number.
  const place = ranked ? entry.position : null;
  return (
    <div role="row" className={cx(styles.row, entry.isMe && styles.me, place !== null && place <= 3 && styles.top, pinned && styles.pinned)} aria-current={entry.isMe ? 'true' : undefined}>
      <span role="cell" className={styles.pos}>
        {place !== null ? <Medal position={place} /> : <span className={styles.posNumber}>—</span>}
      </span>
      <span role="cell" className={styles.playerCell}>
        <PlayerCell entry={entry} heroes={heroes} />
      </span>
      {cell('rank', formatNumber(entry.rank))}
      {cell('wins', formatNumber(entry.wins))}
      {cell('losses', formatNumber(entry.losses))}
      {cell('winRate', entry.winRate === null ? '—' : formatRate(entry.winRate))}
    </div>
  );
}

function SortHeader({ column, sort, direction, onSort }: { column: { sort: LeaderboardSort; label: string; essential?: boolean }; sort: LeaderboardSort; direction: Direction; onSort: (s: LeaderboardSort) => void }) {
  const active = column.sort === sort;
  return (
    <span
      role="columnheader"
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cx(column.sort === 'username' ? styles.playerHead : styles.numHead, !column.essential && column.sort !== 'username' && styles.optional)}
    >
      <button type="button" className={cx(styles.sortButton, active && styles.sortActive)} onClick={() => onSort(column.sort)}>
        {column.label}
        <span className={styles.sortIcon} aria-hidden="true">
          {active ? <Icon name={direction === 'asc' ? 'chevronUp' : 'chevronDown'} /> : null}
        </span>
      </button>
    </span>
  );
}

function Podium({ entries, heroes, sort }: { entries: LeaderboardEntry[]; heroes: readonly HeroDef[]; sort: LeaderboardSort }) {
  const byPlace = [2, 1, 3].map((p) => entries.find((e) => e.position === p) ?? null);
  return (
    <ol className={styles.podium} aria-label="Top three">
      {byPlace.map((entry, i) => {
        const place = [2, 1, 3][i];
        if (!entry) return <li key={place} className={cx(styles.step, styles[`step${place}`], styles.vacant)} aria-hidden="true" />;
        const hero = heroOf(heroes, entry.heroId);
        return (
          <li key={place} className={cx(styles.step, styles[`step${place}`], entry.isMe && styles.me)} style={{ '--place': place } as CSSProperties}>
            <span className={styles.champion}>
              {place === 1 && <Icon name="crown" className={styles.crown} tone="gold" />}
              <HeroPortrait image={hero?.image ?? null} size={place === 1 ? 'max(72px, calc(168 * var(--u)))' : 'max(54px, calc(124 * var(--u)))'} aura={place === 1} label={hero ? hero.name : undefined} />
            </span>
            <span className={styles.champName}>
              <bdi>{entry.username}</bdi>
            </span>
            <span className={styles.champValue}>{metric(entry, sort)}</span>
            <span className={styles.plinth}>
              <Medal position={place} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PodiumSkeleton() {
  return (
    <div className={styles.podium} aria-hidden="true">
      {[2, 1, 3].map((place) => (
        <span key={place} className={cx(styles.step, styles[`step${place}`], styles.vacant)} />
      ))}
    </div>
  );
}

/** Sparse win-rate board: how far the player is from entering it. */
function JoinRanking({ games, min, compact = false }: { games: number; min: number; compact?: boolean }) {
  const left = Math.max(0, min - games);
  return (
    <div className={cx(styles.join, compact && styles.joinCompact)}>
      <span className={styles.joinTitle}>{compact ? 'Not ranked yet' : `Play ${plural(min, 'game')} to enter the win-rate ranking`}</span>
      <ProgressBar value={games} max={min} label="Games towards the win-rate ranking" text={`${formatNumber(games)} / ${formatNumber(min)}`} tone="teal" size="sm" className={styles.joinBar} />
      {!compact && <span className={styles.joinHint}>{left === 1 ? 'One more game and you are in.' : `${formatNumber(left)} more games and you are in.`}</span>}
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className={styles.rows} aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={styles.row}>
          <Skeleton shape="round" width="max(28px, calc(48 * var(--u)))" height="max(28px, calc(48 * var(--u)))" />
          <Skeleton shape="text" width="60%" />
          <Skeleton shape="text" width="70%" />
          <Skeleton shape="text" width="60%" />
          <Skeleton shape="text" width="60%" />
          <Skeleton shape="text" width="60%" />
          <Skeleton shape="text" width="60%" />
        </div>
      ))}
    </div>
  );
}

/**
 * Leaderboard (PARITY 93): top 100 by points, wins or win rate with the server's positions, a
 * podium for the top three, sortable columns, the player's own row highlighted and pinned when
 * outside the top 100.
 */
export default function LeaderboardScreen({ query }: Partial<RouteComponentProps>) {
  useAudioScene('menu');
  // `?sort=wins|winRate|…` opens a view directly (links from elsewhere, gallery).
  const [sort, setSort] = useState<LeaderboardSort>(() => {
    const requested = query?.get('sort');
    return requested && isSortName(requested) ? requested : 'rank';
  });
  const [direction, setDirection] = useState<Direction>(() => defaultDirection(sort));
  const board = useLeaderboard({ sort, direction });
  const heroes = useHeroes();
  const profile = useMyProfile();
  const heroList = heroes.data ?? [];
  const data = board.data;

  const view = VIEWS.find((v) => v.id === sort)?.id ?? null;

  const choose = (next: LeaderboardSort) => {
    if (next === sort) setDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(next);
      setDirection(defaultDirection(next));
    }
  };

  // The layout follows the view, not the data, so it holds while a view loads (review M4).
  const ranked = isRanked(sort, direction);
  const listedMe = data?.entries.find((e) => e.isMe) ?? null;
  const meListed = listedMe !== null;
  const pinned = data && !meListed ? data.me : null;
  const mine = listedMe ?? pinned;
  const myGames = profile.data?.totalGames ?? null;
  const min = data?.minGamesForWinRate ?? 10;

  // The win-rate board is short (few players reach the minimum): show the way in.
  const needsGames = sort === 'winRate' && myGames !== null && myGames < min && !meListed && !pinned;
  // Only a ranking has a "top 100" to be in (not losses or names).
  const note = ranked && data && !meListed && !pinned && !needsGames ? "You're not in the top 100 yet. Keep playing!" : null;

  let table;
  if (board.loading) table = <TableSkeleton />;
  else if (board.error && !data)
    table = (
      <div className={styles.problem} role="alert">
        <p>{board.error.message}</p>
        <Button variant="cta" size="sm" icon={<Icon name="refresh" />} onClick={() => void board.reload()}>
          Try again
        </Button>
      </div>
    );
  else if (!data || data.entries.length === 0)
    table = (
      <div className={styles.rows}>
        <EmptyState
          icon="trophy"
          title="No players ranked yet"
          message={sort === 'winRate' ? `Players enter the win-rate ranking after ${plural(min, 'game')}.` : 'Win a match to claim the first place.'}
        />
        {needsGames && myGames !== null && <JoinRanking games={myGames} min={min} />}
      </div>
    );
  else
    table = (
      <div role="rowgroup" className={styles.rows}>
        {data.entries.map((entry) => (
          <Row key={entry.username} entry={entry} heroes={heroList} sort={sort} ranked={ranked} />
        ))}
        {needsGames && myGames !== null && (
          <div role="row" className={styles.joinRow}>
            <span role="cell">
              <JoinRanking games={myGames} min={min} />
            </span>
          </div>
        )}
      </div>
    );

  return (
    <ScreenFrame title="Leaderboard" onBack={() => back('menu.home')} actions={<HeaderGold />} width="wide" layout="fill">
      <div className={cx(styles.layout, !ranked && styles.noPodium)}>
        {ranked && (
          <Panel variant="ornate" padding="lg" className={styles.hall} aria-label="Champions" aria-busy={board.loading || undefined}>
            <h2 className={styles.hallTitle}>Champions</h2>
            {data ? <Podium entries={data.entries} heroes={heroList} sort={sort} /> : <PodiumSkeleton />}
            <div className={styles.standing} aria-label="Your place">
              <span className={styles.standingLabel}>Your place</span>
              {!data ? (
                board.loading ? <Skeleton shape="text" width="60%" /> : null
              ) : mine && mine.position !== null ? (
                <span className={styles.standingValue}>
                  <span className={styles.standingPos}>#{formatNumber(mine.position)}</span>
                  <span className={styles.standingMetric}>{metric(mine, sort)}</span>
                </span>
              ) : needsGames && myGames !== null ? (
                <JoinRanking games={myGames} min={min} compact />
              ) : (
                <span className={styles.standingNote}>{note}</span>
              )}
            </div>
          </Panel>
        )}

        <Panel variant="ornate" padding="md" className={styles.boardPanel} aria-busy={board.fetching || undefined}>
          <div className={styles.toolbar}>
            {/* After a header sort (losses, name) no view is selected; the first tab keeps the Tab stop (review M8). */}
            <Tabs label="Rank by" items={VIEWS} value={view} onChange={(id) => choose(id)} size="sm" />
            <IconButton
              icon={direction === 'desc' ? 'chevronDown' : 'chevronUp'}
              label={direction === 'desc' ? 'Highest first — show lowest first' : 'Lowest first — show highest first'}
              size="sm"
              onClick={() => setDirection((d) => (d === 'asc' ? 'desc' : 'asc'))}
            />
          </div>

          <div role="table" aria-label={`Top players by ${SORT_NAMES[sort]}`} aria-rowcount={data ? data.entries.length + 1 : undefined} className={styles.table}>
            <div role="rowgroup">
              <div role="row" className={cx(styles.row, styles.head)}>
                <span role="columnheader" className={styles.posHead}>
                  #
                </span>
                <SortHeader column={{ sort: 'username', label: 'Player', essential: true }} sort={sort} direction={direction} onSort={choose} />
                {COLUMNS.map((column) => (
                  <SortHeader key={column.sort} column={column} sort={sort} direction={direction} onSort={choose} />
                ))}
              </div>
            </div>
            {table}
            {pinned && (
              <div role="rowgroup" className={styles.pinnedGroup} aria-label="Your place">
                <Row entry={pinned} heroes={heroList} sort={sort} ranked={ranked} pinned />
              </div>
            )}
          </div>

          <footer className={styles.foot}>
            {data && <span>{plural(data.totalPlayers, 'player')}</span>}
            <span>Win rate is shown from {plural(min, 'game')}.</span>
          </footer>
        </Panel>
      </div>
    </ScreenFrame>
  );
}
