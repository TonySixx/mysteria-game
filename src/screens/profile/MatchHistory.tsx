import { useState } from 'react';
import coinUrl from '../../ui/art/coin.webp';
import { useMatchHistory } from '../../data/react/hooks';
import type { HeroDef, MatchRecord } from '../../data';
import { Button, cx, EmptyState, Icon, Panel, Skeleton, type IconName } from '../../ui';
import { formatDelta, formatDuration, formatNumber, formatWhen, plural } from './shared/format';
import { HeroPortrait } from './shared/HeroPortrait';
import { endReasonText, notCountedText, resultView } from './shared/matchText';
import { go, hasRoute } from './shared/nav';
import { useNow } from './shared/useNow';
import styles from './MatchHistory.module.css';

/** 1.x showed 10 games per page (PARITY §4.2). */
export const HISTORY_PAGE_SIZE = 10;

const RESULT_ICONS: Readonly<Record<MatchRecord['result'], IconName>> = { win: 'trophy', loss: 'sword', draw: 'minus' };
const AI_LABELS: Readonly<Record<string, string>> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

function MatchRow({ match, heroes, now }: { match: MatchRecord; heroes: readonly HeroDef[]; now: number }) {
  const opponentHero = match.opponentHeroId == null ? null : (heroes.find((h) => h.id === match.opponentHeroId) ?? null);
  const ai = match.mode === 'ai';
  const ending = endReasonText(match.endReason, match.result);
  const duration = formatDuration(match.durationSeconds);
  const facts = [ending, match.turns ? plural(match.turns, 'turn') : null, duration].filter(Boolean).join(' · ');
  const blocked = match.countsForRewards === false || Boolean(match.rewardBlockedReason);
  const reason = blocked ? notCountedText(match.rewardBlockedReason ?? '', match.countsForStats) : null;
  const shown = resultView(match.result, match.rewardBlockedReason, match.countsForStats);
  // Rank points move only in counted PvP games: no "±0 pts" on AI or uncounted games (review L4).
  const showDelta = match.rankDelta != null && !ai && !shown.neutral;
  const named = match.opponentName;
  // AI opponents have no account: "Hard AI"; a deleted account has no name either.
  const opponent = named ?? (ai ? `${AI_LABELS[match.aiDifficulty ?? ''] ?? ''} AI`.trim() : 'Deleted player');
  const unlocked = match.unlockedCardBacks ?? [];

  return (
    <li className={cx(styles.row, styles[match.result], blocked && styles.blocked, shown.neutral && styles.neutral)}>
      <span className={styles.result}>
        <span className={styles.crest} aria-hidden="true">
          <Icon name={shown.neutral ? 'minus' : RESULT_ICONS[match.result]} />
        </span>
        <span className={styles.resultLabel}>{shown.label}</span>
      </span>

      <span className={styles.opponent}>
        <HeroPortrait image={opponentHero?.image ?? null} size="max(36px, calc(64 * var(--u)))" className={styles.oppHero} />
        <span className={styles.oppText}>
          <span className={styles.oppName}>
            <span className={styles.vs}>vs</span> <bdi className={cx(!named && !ai && styles.deleted)} title={opponent}>
              {opponent}
            </bdi>
            {ai && named && <span className={styles.aiTag}>AI</span>}
          </span>
          {(facts || opponentHero) && <span className={styles.facts}>{[opponentHero?.name, facts].filter(Boolean).join(' · ')}</span>}
        </span>
      </span>

      <span className={styles.when}>
        <time dateTime={match.createdAt}>{formatWhen(match.createdAt, now)}</time>
      </span>

      <span className={styles.rewards}>
        {showDelta && match.rankDelta != null && (
          <span className={cx(styles.delta, match.rankDelta > 0 ? styles.up : match.rankDelta < 0 ? styles.down : styles.flat)} title="Rank points">
            {formatDelta(match.rankDelta)}
            <span className={styles.unit}> pts</span>
          </span>
        )}
        {match.gold != null && match.gold > 0 && (
          <span className={styles.gold}>
            <img src={coinUrl} alt="" draggable={false} />+{formatNumber(match.gold)}
            <span className="v2-visually-hidden"> gold</span>
          </span>
        )}
      </span>

      {unlocked.length > 0 && (
        <span className={styles.unlock}>
          <Icon name="sparkle" /> Unlocked {unlocked.map((b) => b.name).join(', ')}
        </span>
      )}

      {reason && (
        <span className={styles.reason}>
          <span className={styles.reasonChip}>
            <Icon name="info" /> {reason.label}
          </span>
          <span>{reason.detail}</span>
        </span>
      )}
    </li>
  );
}

function RowsSkeleton({ count }: { count: number }) {
  return (
    <ul className={styles.list} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={cx(styles.row, styles.skeletonRow)}>
          <Skeleton shape="round" width="max(40px, calc(64 * var(--u)))" height="max(40px, calc(64 * var(--u)))" />
          <Skeleton shape="text" lines={2} width="70%" />
          <Skeleton shape="text" width="60%" />
          <Skeleton shape="text" width="50%" />
        </li>
      ))}
    </ul>
  );
}

/**
 * Paged PvP history (PARITY 90): date, opponent, result (draw and surrender/disconnect too), how
 * long it lasted, rank change and gold, and a plain sentence when a game did not count.
 */
export function MatchHistory({ heroes }: { heroes: readonly HeroDef[] }) {
  const [page, setPage] = useState(0);
  const history = useMatchHistory(page, HISTORY_PAGE_SIZE);
  // The first page (cached, shared key on page 0) keeps the total known while another page loads,
  // so the pager and its focus stay put.
  const first = useMatchHistory(0, HISTORY_PAGE_SIZE);
  const now = useNow();
  const data = history.data;
  const total = data?.total ?? first.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
  const hasMore = data ? data.hasMore : page + 1 < pages;
  const playRoute = hasRoute('play.online') ? 'play.online' : hasRoute('play.ai') ? 'play.ai' : null;

  let body;
  // A full page of placeholder rows: the pager stays under the cursor while a page loads (review M5).
  if (history.loading) body = <RowsSkeleton count={HISTORY_PAGE_SIZE} />;
  else if (history.error && !data)
    body = (
      <div className={styles.problem} role="alert">
        <p>{history.error.message}</p>
        <Button variant="cta" size="sm" icon={<Icon name="refresh" />} onClick={() => void history.reload()}>
          Try again
        </Button>
      </div>
    );
  else if (!data || data.total === 0)
    body = (
      <EmptyState
        icon="sword"
        title="No matches yet"
        message="Your online games appear here with the result, rank change and gold."
        action={
          playRoute && (
            <Button variant="cta" size="sm" onClick={() => go(playRoute)}>
              Play your first match
            </Button>
          )
        }
      />
    );
  else
    body = (
      <ol className={styles.list} aria-label={`Matches, page ${page + 1} of ${pages}`}>
        {data.items.map((match) => (
          <MatchRow key={match.id} match={match} heroes={heroes} now={now} />
        ))}
      </ol>
    );

  return (
    <Panel variant="ornate" padding="md" className={styles.panel} aria-labelledby="history-title" aria-busy={history.fetching || undefined}>
      <header className={styles.head}>
        <h2 id="history-title" className={styles.title}>
          Match history
        </h2>
        {total > 0 && <span className={styles.total}>{plural(total, 'game')}</span>}
      </header>
      {body}
      {total > HISTORY_PAGE_SIZE && (
        <nav className={styles.pager} aria-label="Match history pages">
          <Button variant="cta" tone="violet" size="sm" icon={<Icon name="chevronLeft" />} disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            Newer
          </Button>
          <span className={styles.pageNo} aria-live="polite">
            Page {page + 1} of {pages}
          </span>
          <Button variant="cta" tone="violet" size="sm" disabled={!hasMore} onClick={() => setPage((p) => p + 1)}>
            Older <Icon name="chevronRight" />
          </Button>
        </nav>
      )}
    </Panel>
  );
}
