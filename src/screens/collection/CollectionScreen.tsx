import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { useAudioScene } from '../../audio/react';
import { back, navigate } from '../../app/router';
import { isDataError } from '../../data/errors';
import type { CardDef } from '../../data/types';
import { Button } from '../../ui/components/Button';
import { EmptyState } from '../../ui/components/EmptyState';
import { IconButton } from '../../ui/components/IconButton';
import { Panel } from '../../ui/components/Panel';
import { ProgressBar } from '../../ui/components/ProgressBar';
import { RarityGem } from '../../ui/components/RarityGem';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { cx } from '../../ui/cx';
import { RARITY_LABELS } from '../../ui/tokens';
import { CardTileSkeleton } from '../decks/shared/card';
import { CardGrid, type GridTileState } from '../decks/shared/CardGrid';
import { collectionCount, collectionProgress, DEFAULT_FILTERS, filterCards, type CardFilters } from '../decks/shared/cardModel';
import { Drawer } from '../../ui';
import { StatePanel } from '../decks/shared/StatePanel';
import { FilterBar } from '../decks/shared/FilterBar';
import { InspectDialog } from '../decks/shared/InspectDialog';
import { useCompact, useMediaQuery } from '../decks/shared/useCompact';
import { useDeckData } from '../decks/shared/useDeckData';
import styles from './CollectionScreen.module.css';

/** The collection shows every card by default (owned and not owned). */
const COLLECTION_FILTERS: CardFilters = { ...DEFAULT_FILTERS, ownedOnly: false };

/**
 * `/collection` — every card in the game, owned or not, with the deck builder's filters,
 * progress per rarity (n of m), a large inspect view and the way to the store.
 */
export default function CollectionScreen() {
  useAudioScene('menu');
  const data = useDeckData({ decks: false });
  const { catalog, owned } = data;
  const [filters, setFilters] = useState<CardFilters>(COLLECTION_FILTERS);
  const deferred = useDeferredValue(filters);
  const [inspectId, setInspectId] = useState<number | null>(null);
  const [progressOpen, setProgressOpen] = useState(false);
  const compact = useCompact();
  const narrow = useMediaQuery('(max-width: 600px)');
  const searchRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => filterCards(catalog, deferred, owned), [catalog, deferred, owned]);
  const counts = useMemo(() => collectionCount(catalog, owned), [catalog, owned]);
  const progress = useMemo(() => collectionProgress(catalog, owned), [catalog, owned]);

  const tileState = useCallback(
    (card: CardDef): GridTileState => {
      const have = owned.get(card.id) ?? 0;
      return { owned: have || undefined, notOwned: have === 0 };
    },
    [owned],
  );

  const inspectCard = inspectId !== null ? (list.find((c) => c.id === inspectId) ?? catalog.find((c) => c.id === inspectId) ?? null) : null;
  const inspectIndex = inspectCard ? list.findIndex((c) => c.id === inspectCard.id) : -1;
  const inspectOwned = inspectCard ? (owned.get(inspectCard.id) ?? 0) : 0;

  const progressPanel = (
    <Panel as="section" variant={compact ? 'inset' : 'ornate'} padding={compact ? 'none' : 'sm'} className={cx(styles.progress, compact && styles.progressCompact)} aria-labelledby="collection-progress">
      <h2 id="collection-progress" className={styles.progressTitle}>
        Your collection
      </h2>
      <p className={styles.total}>
        <b>{counts.owned}</b>/{counts.total}
        <span>different cards</span>
      </p>
      <ProgressBar value={counts.owned} max={counts.total || 1} label="Cards collected" tone="gold" />
      <ul className={styles.rarities}>
        {progress.map((p) => (
          <li key={p.rarity} className={styles.rarity}>
            <RarityGem rarity={p.rarity} size="max(28px, calc(42 * var(--u)))" className={styles.gem} />
            <span className={styles.rarityName}>{RARITY_LABELS[p.rarity]}</span>
            <span className={styles.rarityCount}>
              <b>{p.owned}</b>/{p.total}
            </span>
            <span className={styles.rarityBar}>
              <ProgressBar size="sm" value={p.owned} max={p.total || 1} label={`${RARITY_LABELS[p.rarity]} cards collected`} tone={p.owned === p.total && p.total > 0 ? 'gold' : 'teal'} />
            </span>
          </li>
        ))}
      </ul>
      <div className={styles.cta}>
        <Button variant="cta" tone="teal" size="sm" fullWidth onClick={() => navigate('store.home')}>
          Get more cards
        </Button>
        <Button variant="cta" tone="violet" size="sm" fullWidth onClick={() => navigate('decks.list')}>
          Build a deck
        </Button>
      </div>
    </Panel>
  );

  let body;
  if (data.error) {
    body = (
      <div className={styles.center}>
        <StatePanel
          icon="alert"
          title="Your collection could not be loaded"
          message={isDataError(data.error) ? data.error.message : 'Something went wrong. Please try again.'}
          action={
            <Button variant="cta" size="sm" onClick={data.reload}>
              Try again
            </Button>
          }
        />
      </div>
    );
  } else if (!data.ready) {
    body = (
      <div className={styles.skeleton} aria-busy="true" aria-label="Loading cards">
        {Array.from({ length: 12 }, (_, i) => (
          <CardTileSkeleton key={i} size="grid" />
        ))}
      </div>
    );
  } else {
    body = (
      <div className={cx(styles.layout, compact && styles.compact)}>
        <Panel as="section" variant={compact ? 'inset' : 'ornate'} padding={compact ? 'none' : 'sm'} className={styles.cards} aria-label="All cards">
          <FilterBar
            value={filters}
            onChange={setFilters}
            defaults={COLLECTION_FILTERS}
            owned={counts.owned}
            total={counts.total}
            shown={list.length}
            compact={compact}
            searchRef={searchRef}
            extra={
              compact ? (
                <button type="button" className={styles.totalButton} onClick={() => setProgressOpen(true)} aria-haspopup="dialog" aria-label={`Collection progress, ${counts.owned} of ${counts.total}`}>
                  {counts.owned}/{counts.total}
                </button>
              ) : undefined
            }
          />
          <CardGrid
            cards={list}
            tileState={tileState}
            onActivate={(card) => setInspectId(card.id)}
            onInspect={(card) => setInspectId(card.id)}
            label="All cards: open a card to see it large"
            actionHint="Press Enter to see the card large."
            empty={
              <EmptyState
                icon="search"
                title={filters.query ? `No cards match “${filters.query}”` : 'No cards match these filters'}
                message="Try other filters or clear them."
                action={
                  <Button variant="cta" size="sm" onClick={() => setFilters({ ...COLLECTION_FILTERS, sort: filters.sort })}>
                    Clear filters
                  </Button>
                }
              />
            }
          />
        </Panel>
        {compact ? (
          <Drawer open={progressOpen} onClose={() => setProgressOpen(false)} title="Your collection">
            {progressPanel}
          </Drawer>
        ) : (
          progressPanel
        )}
      </div>
    );
  }

  return (
    <ScreenFrame
      title="Collection"
      onBack={() => back('menu.home')}
      layout="fill"
      width="full"
      footer={compact ? false : undefined}
      actions={
        narrow ? (
          <IconButton icon="cards" label="Decks" size="md" tone="violet" onClick={() => navigate('decks.list')} />
        ) : (
          <Button variant="cta" tone="violet" size="sm" onClick={() => navigate('decks.list')}>
            Decks
          </Button>
        )
      }
    >
      {body}
      <InspectDialog
        card={inspectCard}
        onClose={() => setInspectId(null)}
        owned={inspectOwned}
        onPrev={inspectIndex > 0 ? () => setInspectId(list[inspectIndex - 1].id) : undefined}
        onNext={inspectIndex >= 0 && inspectIndex < list.length - 1 ? () => setInspectId(list[inspectIndex + 1].id) : undefined}
        actions={
          inspectCard && (
            <>
              {inspectOwned === 0 && (
                <Button variant="cta" tone="teal" size="sm" onClick={() => navigate('store.home')}>
                  Find it in packs
                </Button>
              )}
              <Button variant="cta" tone="violet" size="sm" onClick={() => setInspectId(null)}>
                Close
              </Button>
            </>
          )
        }
      />
    </ScreenFrame>
  );
}
