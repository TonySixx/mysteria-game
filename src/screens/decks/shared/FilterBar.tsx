import { useId, useState, type ReactNode, type RefObject } from 'react';
import { RarityGem } from '../../../ui/components/RarityGem';
import { Select } from '../../../ui/components/Select';
import { TextField } from '../../../ui/components/TextField';
import { Toggle } from '../../../ui/components/Toggle';
import { Icon } from '../../../ui/components/Icon';
import { cx } from '../../../ui/cx';
import { playUiSound, UI_SOUNDS } from '../../../ui/sound';
import { RARITY_LABELS } from '../../../ui/tokens';
import { activeFilterCount, DEFAULT_FILTERS, KEYWORDS, MANA_BUCKETS, manaBucketLabel, RARITY_ORDER, SORT_LABELS, TYPE_LABELS, type CardFilters, type KeywordId, type SortKey } from './cardModel';
import { Drawer } from '../../../ui';
import { Glyph } from './glyphs';
import styles from './FilterBar.module.css';

export interface FilterBarProps {
  value: CardFilters;
  onChange: (next: CardFilters) => void;
  /** Defaults to compare against for "Clear filters" (the collection shows unowned cards by default). */
  defaults?: CardFilters;
  /** "Collection: owned/total" and the number shown. */
  owned: number;
  total: number;
  shown: number;
  /** Phone layout: secondary filters in a sheet. */
  compact?: boolean;
  searchRef?: RefObject<HTMLInputElement | null>;
  /** Extra controls at the end of the first row. */
  extra?: ReactNode;
}

const TYPES = ['all', 'unit', 'spell', 'secret'] as const;
const SORTS = Object.keys(SORT_LABELS) as SortKey[];

function Chip({ pressed, onClick, children, label, className }: { pressed: boolean; onClick: () => void; children: ReactNode; label?: string; className?: string }) {
  return (
    <button
      type="button"
      className={cx(styles.chip, pressed && styles.on, className)}
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={() => {
        playUiSound(UI_SOUNDS.tab);
        onClick();
      }}
    >
      {children}
    </button>
  );
}

/**
 * Collection filters (PARITY 96 + search, keyword, sort): mana 0–6 / 7+, type, rarity,
 * ability, owned only, text search over name and description, sort order, counts.
 */
export function FilterBar({ value, onChange, defaults = DEFAULT_FILTERS, owned, total, shown, compact = false, searchRef, extra }: FilterBarProps) {
  const set = <K extends keyof CardFilters>(key: K, v: CardFilters[K]) => onChange({ ...value, [key]: v });
  const active = activeFilterCount(value, defaults);
  const [sheet, setSheet] = useState(false);
  const countId = useId();

  const search = (
    <TextField
      ref={searchRef}
      className={styles.search}
      label="Search cards"
      hideLabel
      type="search"
      placeholder="Search name or text  ( / )"
      value={value.query}
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="search"
      aria-describedby={countId}
      onChange={(e) => set('query', e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && value.query) {
          e.stopPropagation();
          set('query', '');
        }
      }}
      trailing={
        value.query ? (
          <button type="button" className={styles.clear} aria-label="Clear search" onClick={() => set('query', '')}>
            <Icon name="close" />
          </button>
        ) : (
          <span className={styles.searchIcon} aria-hidden="true">
            <Icon name="search" />
          </span>
        )
      }
    />
  );

  const mana = (
    <div className={styles.mana} role="group" aria-label="Mana cost">
      {MANA_BUCKETS.map((b) => (
        <Chip key={b} className={styles.crystal} pressed={value.mana === b} label={`Mana cost ${manaBucketLabel(b)}`} onClick={() => set('mana', value.mana === b ? 'all' : b)}>
          {manaBucketLabel(b)}
        </Chip>
      ))}
    </div>
  );

  const types = (
    <div className={styles.group} role="group" aria-label="Card type">
      {TYPES.map((t) => (
        <Chip key={t} pressed={value.type === t} onClick={() => set('type', t)}>
          {t === 'all' ? 'All' : TYPE_LABELS[t]}
        </Chip>
      ))}
    </div>
  );

  const rarities = (
    <div className={styles.group} role="group" aria-label="Rarity">
      <Chip pressed={value.rarity === 'all'} onClick={() => set('rarity', 'all')}>
        All
      </Chip>
      {RARITY_ORDER.map((r) => (
        <Chip key={r} className={cx(styles.rarityChip, styles[r])} pressed={value.rarity === r} label={RARITY_LABELS[r]} onClick={() => set('rarity', value.rarity === r ? 'all' : r)}>
          <RarityGem rarity={r} size="1.6em" className={styles.gem} />
          <span className={styles.rarityText}>{RARITY_LABELS[r]}</span>
        </Chip>
      ))}
    </div>
  );

  const keyword = (
    <Select
      className={styles.select}
      label="Ability"
      hideLabel={!compact}
      value={value.keyword}
      options={[{ value: 'all', label: 'Any ability' }, ...KEYWORDS.map((k) => ({ value: k.id, label: k.label }))]}
      onChange={(v) => set('keyword', v as KeywordId | 'all')}
    />
  );
  const sort = (
    <Select className={styles.select} label="Sort by" hideLabel={!compact} value={value.sort} options={SORTS.map((s) => ({ value: s, label: `Sort: ${SORT_LABELS[s]}` }))} onChange={(v) => set('sort', v)} />
  );
  const ownedToggle = <Toggle className={styles.toggle} label="Owned only" checked={value.ownedOnly} onChange={(v) => set('ownedOnly', v)} />;

  const counts = (
    <p className={styles.counts} id={countId} aria-live="polite">
      <span>
        Collection: <strong>{owned}</strong>/{total}
      </span>
      <span className={styles.shown}>{shown === 1 ? '1 card shown' : `${shown} cards shown`}</span>
      {active > 0 && (
        <button type="button" className={styles.reset} onClick={() => onChange({ ...defaults, sort: value.sort })}>
          Clear filters
        </button>
      )}
    </p>
  );

  if (compact) {
    return (
      <div className={cx(styles.bar, styles.compact)}>
        <div className={styles.row}>
          {search}
          {mana}
          <button
            type="button"
            className={cx(styles.more, active > 0 && styles.moreOn)}
            onClick={() => setSheet(true)}
            aria-haspopup="dialog"
            aria-label={active > 0 ? `Filters, ${active} active` : 'Filters'}
          >
            <Glyph name="filter" />
            {active > 0 && <span className={styles.moreCount}>{active}</span>}
          </button>
          {extra}
        </div>
        <Drawer open={sheet} onClose={() => setSheet(false)} title="Filters" side="right">
          <div className={styles.sheet}>
            {types}
            {rarities}
            {keyword}
            {sort}
            {ownedToggle}
            {counts}
          </div>
        </Drawer>
      </div>
    );
  }

  return (
    <div className={styles.bar}>
      <div className={styles.row}>
        {search}
        {keyword}
        {sort}
        {ownedToggle}
        {extra}
      </div>
      <div className={cx(styles.row, styles.wrap)}>
        {mana}
        <span className={styles.sep} aria-hidden="true" />
        {types}
        <span className={styles.sep} aria-hidden="true" />
        {rarities}
        {counts}
      </div>
    </div>
  );
}
