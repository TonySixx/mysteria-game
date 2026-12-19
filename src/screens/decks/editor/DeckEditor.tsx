import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { back, useNavigationGuard } from '../../../app/router';
import { getServices } from '../../../data';
import { isDataError } from '../../../data/errors';
import { DECK_ISSUE_MESSAGES, DECK_SIZE, deckNameProblem, validateDeck, type DeckIssue } from '../../../data/rules';
import type { CardDef, Deck } from '../../../data/types';
import { Button } from '../../../ui/components/Button';
import { ConfirmDialog } from '../../../ui/components/ConfirmDialog';
import { EmptyState } from '../../../ui/components/EmptyState';
import { IconButton } from '../../../ui/components/IconButton';
import { Panel } from '../../../ui/components/Panel';
import { ScreenFrame } from '../../../ui/components/ScreenFrame';
import { toast, toastError } from '../../../ui/components/toastStore';
import { cx } from '../../../ui/cx';
import { AbilityGuide } from '../shared/AbilityGuide';
import { cardArtUrl } from '../shared/art';
import { CardGrid, type GridTileState } from '../shared/CardGrid';
import { flyCard, useDropZone } from '../shared/cardMotion';
import { averageCost, checkAdd, collectionCount, DEFAULT_FILTERS, deckEntries, filterCards, manaCurve, typeBreakdown, type CardFilters } from '../shared/cardModel';
import { createDraft, draftReducer, isDirty } from '../shared/deckDraft';
import { Drawer } from '../../../ui';
import { sfx, shake, useNudge } from '../shared/feedback';
import { FilterBar } from '../shared/FilterBar';
import { Glyph } from '../shared/glyphs';
import { InspectDialog } from '../shared/InspectDialog';
import { useCompact, useMediaQuery } from '../shared/useCompact';
import type { DeckData } from '../shared/useDeckData';
import { DeckPanel } from './DeckPanel';
import styles from './DeckEditor.module.css';

export interface DeckEditorProps {
  data: DeckData;
  /** The deck being edited; null = a new deck. */
  deck: Deck | null;
  /** The server gave the deck a (new) id on save: the screen adopts it in the URL. */
  onSaved: (deckId: string) => void;
}

const NEW_DECK_NAME = 'New Deck';

function Bubble({ text }: { text: string }) {
  return (
    <span className={styles.bubble} role="status">
      {text}
    </span>
  );
}

/**
 * The deck builder (PARITY 95, 96, 97, 98, 99): collection on the left (filters, search, sort,
 * windowed grid), the deck on the right (name, n/30, curve, type mix, sorted list, problems),
 * Save only when the deck follows every rule, the server's refusals shown per issue, no
 * autosave, and a guard against leaving with unsaved changes.
 */
export function DeckEditor({ data, deck, onSaved }: DeckEditorProps) {
  const { catalog, byId, owned } = data;
  const [draft, dispatch] = useReducer(draftReducer, undefined, () => createDraft(deck?.name ?? NEW_DECK_NAME, deck?.cards ?? []));
  const [deckId, setDeckId] = useState<string | null>(deck?.id ?? null);
  const [filters, setFilters] = useState<CardFilters>(DEFAULT_FILTERS);
  const deferred = useDeferredValue(filters);
  const [inspectId, setInspectId] = useState<number | null>(null);
  const [guide, setGuide] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [nudge, showNudge] = useNudge(2200);
  const compact = useCompact();
  /** Phone portrait: Save sits next to the deck counter in a bottom bar (review M2). */
  const narrow = useMediaQuery('(max-width: 600px)') && compact;
  const searchRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const deckButtonRef = useRef<HTMLButtonElement>(null);
  const gridZoneRef = useRef<HTMLDivElement>(null);
  const pendingFly = useRef<{ cardId: number; from: DOMRect; art: string | undefined } | null>(null);
  const saveRef = useRef<HTMLDivElement>(null);

  // ---- derived -------------------------------------------------------------------------------
  const list = useMemo(() => filterCards(catalog, deferred, owned), [catalog, deferred, owned]);
  const counts = useMemo(() => collectionCount(catalog, owned), [catalog, owned]);
  const quantities = useMemo(() => new Map(draft.cards.map((c) => [c.cardId, c.quantity])), [draft.cards]);
  const entries = useMemo(() => deckEntries(draft.cards, byId), [draft.cards, byId]);
  const size = useMemo(() => draft.cards.reduce((n, c) => n + c.quantity, 0), [draft.cards]);
  const curve = useMemo(() => manaCurve(draft.cards, byId), [draft.cards, byId]);
  const types = useMemo(() => typeBreakdown(draft.cards, byId), [draft.cards, byId]);
  const average = useMemo(() => averageCost(draft.cards, byId), [draft.cards, byId]);
  const creating = deckId === null;
  const localIssues = useMemo(
    () => validateDeck(draft.name, draft.cards, { cards: byId, owned, deckCount: data.decks.length, creating }),
    [draft.name, draft.cards, byId, owned, data.decks.length, creating],
  );
  const dirty = isDirty(draft) || creating;
  const refused = draft.serverIssues.length > 0;
  // What the panel lists: the server's answer if it refused, else local problems except the
  // size rule (the counter already says it) and the name rule (shown at the field).
  const shownIssues: DeckIssue[] = useMemo(() => {
    const src = refused ? draft.serverIssues : localIssues.filter((i) => i.code !== 'deck_size' && i.code !== 'deck_name_invalid');
    const seen = new Set<string>();
    return src.filter((i) => {
      const k = i.code + (refused ? `:${i.cardId ?? ''}` : '');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [refused, draft.serverIssues, localIssues]);
  const invalidIds = useMemo(() => {
    const s = new Set<number>();
    for (const i of refused ? draft.serverIssues : localIssues) if (i.cardId !== undefined) s.add(i.cardId);
    return s;
  }, [refused, draft.serverIssues, localIssues]);
  const nameError = deckNameProblem(draft.name) ? DECK_ISSUE_MESSAGES.deck_name_invalid : null;
  const canSave = localIssues.length === 0 && !saving && (isDirty(draft) || creating);
  const saveBlocker = saving
    ? null
    : localIssues.length > 0
      ? size !== DECK_SIZE
        ? size < DECK_SIZE
          ? `Add ${DECK_SIZE - size} more ${DECK_SIZE - size === 1 ? 'card' : 'cards'} to save (exactly ${DECK_SIZE}).`
          : `Remove ${size - DECK_SIZE} ${size - DECK_SIZE === 1 ? 'card' : 'cards'} to save (exactly ${DECK_SIZE}).`
        : (localIssues[0]?.message ?? null)
      : !dirty
        ? 'No changes to save.'
        : null;

  // ---- actions -------------------------------------------------------------------------------
  const add = useCallback(
    (card: CardDef, el: HTMLElement | null, source: 'grid' | 'row' | 'drop' | 'inspect' = 'grid') => {
      const check = checkAdd(card, draft.cards, owned);
      if (!check.addable) {
        showNudge(source === 'row' ? `row-${card.id}` : `card-${card.id}`, check.reason ?? 'This card cannot be added.');
        shake(el);
        return false;
      }
      if (el && source === 'grid') pendingFly.current = { cardId: card.id, from: el.getBoundingClientRect(), art: cardArtUrl(card.image, 'thumb') };
      dispatch({ type: 'add', card, owned });
      sfx('meta.deck.add');
      return true;
    },
    [draft.cards, owned, showNudge],
  );

  const remove = useCallback((card: CardDef) => {
    dispatch({ type: 'remove', cardId: card.id });
    sfx('meta.deck.remove');
  }, []);

  const removeFromGrid = useCallback(
    (card: CardDef, el: HTMLElement) => {
      if (!quantities.get(card.id)) {
        shake(el);
        return;
      }
      remove(card);
    },
    [quantities, remove],
  );

  const dropAdd = useCallback(
    (cardId: number) => {
      const card = byId.get(cardId);
      if (card) add(card, panelRef.current?.querySelector('[data-deck-counter]') ?? null, 'drop');
    },
    [byId, add],
  );
  const dropRemove = useCallback(
    (cardId: number) => {
      const card = byId.get(cardId);
      if (card) remove(card);
    },
    [byId, remove],
  );
  useDropZone(gridZoneRef, 'deck', dropRemove);

  // Fly the added card to its row (or the deck button on phones), then flash the row.
  useLayoutEffect(() => {
    const fly = pendingFly.current;
    if (!fly) return;
    pendingFly.current = null;
    const row = panelRef.current?.querySelector<HTMLElement>(`[data-row-id="${fly.cardId}"]`);
    let target: HTMLElement | null;
    if (row && row.offsetParent !== null) {
      row.scrollIntoView({ block: 'nearest' });
      row.setAttribute('data-flash', '');
      window.setTimeout(() => row.removeAttribute('data-flash'), 700);
      target = row;
    } else target = deckButtonRef.current;
    if (target) flyCard(fly.from, target.getBoundingClientRect(), fly.art);
  }, [draft.cards]);

  /** Adopting the id changes the URL, and the router then focuses <main>: put focus back (review L2). */
  const keepFocusOnSave = () => {
    const restore = (e: FocusEvent) => {
      if ((e.target as HTMLElement | null)?.id !== 'v2-main') return;
      document.removeEventListener('focusin', restore);
      saveRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', restore);
    window.setTimeout(() => document.removeEventListener('focusin', restore), 1500);
  };

  const save = async () => {
    if (saving) return;
    if (!canSave) {
      showNudge('save', saveBlocker ?? 'The deck cannot be saved yet.');
      shake(saveRef.current);
      return;
    }
    setSaving(true);
    const name = draft.name.trim();
    // What goes to the server; edits made while the request runs stay in the draft (review H1).
    const sent = { name, cards: draft.cards };
    try {
      const result = await getServices().decks.saveDeck({ id: deckId, name, cards: sent.cards });
      dispatch({ type: 'saved', sent });
      sfx('meta.deck.saved');
      toast({ message: result.isActive && !deck?.isActive ? `“${name}” saved. It is your active deck.` : `“${name}” saved.`, tone: 'success' });
      if (result.deckId !== deckId) {
        setDeckId(result.deckId);
        const hadFocus = saveRef.current?.contains(document.activeElement) ?? false;
        onSaved(result.deckId);
        if (hadFocus) keepFocusOnSave();
      }
    } catch (error) {
      if (isDataError(error, 'validation')) {
        const issues = Array.isArray(error.details.issues) ? (error.details.issues as DeckIssue[]) : [];
        dispatch({ type: 'serverIssues', issues: issues.length ? issues : [{ code: 'deck_size', message: error.message }], sent });
        toast({ message: 'The deck was not saved. See what to fix in the deck panel.', tone: 'error' });
        if (compact) setDeckOpen(true);
      } else {
        // 1.x backend: the new copy was written but removing the old one failed. Continue with the
        // new id so another Save does not write a third copy (review L9).
        const written = isDataError(error) && typeof error.details.deckId === 'string' ? error.details.deckId : null;
        if (written && written !== deckId) {
          dispatch({ type: 'saved', sent });
          setDeckId(written);
          onSaved(written);
        }
        toastError(error);
      }
    } finally {
      setSaving(false);
    }
  };
  const latestSave = useRef(save);
  useEffect(() => {
    latestSave.current = save;
  });

  // Unsaved changes hold every way out: our Back button, the browser's back/forward buttons, other
  // navigation, and reload / tab close (the router's guard; the browser's own prompt for the last).
  const proceedRef = useRef<(() => void) | null>(null);
  useNavigationGuard(isDirty(draft), (proceed) => {
    proceedRef.current = proceed;
    setLeaving(true);
  });
  const leave = useCallback(() => back('decks.list'), []);

  // "/" focuses the search, Ctrl+S saves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void latestSave.current();
      } else if (e.key === '/' && !typing && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // ---- grid tiles ------------------------------------------------------------------------------
  const tileState = useCallback(
    (card: CardDef): GridTileState => {
      const have = owned.get(card.id) ?? 0;
      const inDeck = quantities.get(card.id) ?? 0;
      const max = card.rarity === 'legendary' ? 1 : 2;
      const atLimit = inDeck > 0 && inDeck >= Math.min(max, have);
      const bubble = nudge?.key === `card-${card.id}` ? nudge : null;
      return {
        owned: have || undefined,
        inDeck: inDeck || undefined,
        notOwned: have === 0,
        atLimit,
        invalid: invalidIds.has(card.id),
        overlay: bubble ? <Bubble key={bubble.seq} text={bubble.reason} /> : undefined,
        status: atLimit ? 'at the copy limit' : undefined,
      };
    },
    [owned, quantities, invalidIds, nudge],
  );

  const addBlock = useCallback((card: CardDef) => checkAdd(card, draft.cards, owned).reason, [draft.cards, owned]);

  // ---- inspect ---------------------------------------------------------------------------------
  const inspectCard = inspectId !== null ? (byId.get(inspectId) ?? null) : null;
  const inspectIndex = inspectCard ? list.findIndex((c) => c.id === inspectCard.id) : -1;
  const inspectCheck = inspectCard ? checkAdd(inspectCard, draft.cards, owned) : null;

  // ---- layout ----------------------------------------------------------------------------------
  const saveButton = (
    <div ref={saveRef} className={cx(styles.saveWrap, !canSave && !saving && styles.saveBlocked)}>
      <Button variant="cta" tone="teal" size={compact ? 'sm' : 'md'} fullWidth={!compact} loading={saving} aria-disabled={!canSave || undefined} aria-describedby={saveBlocker ? 'save-blocker' : undefined} onClick={() => void save()}>
        Save deck
      </Button>
      {nudge?.key === 'save' && <Bubble text={nudge.reason} />}
    </div>
  );

  const panel = (
    <DeckPanel
      ref={panelRef}
      className={cx(styles.panel, compact && styles.panelCompact)}
      compact={compact}
      name={draft.name}
      onRename={(name) => dispatch({ type: 'rename', name })}
      nameError={nameError}
      entries={entries}
      size={size}
      curve={curve}
      types={types}
      average={average}
      issues={shownIssues}
      refused={refused}
      invalidIds={invalidIds}
      addBlock={addBlock}
      nudge={nudge}
      onAdd={(card, el) => add(card, el, 'row')}
      onRemove={remove}
      onInspect={(card) => setInspectId(card.id)}
      onDropCard={dropAdd}
      footer={
        <>
          {saveButton}
          <p id="save-blocker" className={cx(styles.saveNote, (!saveBlocker || !dirty) && styles.saveNoteOk)}>
            {saving ? 'Saving…' : !dirty && localIssues.length === 0 ? 'All changes saved.' : (saveBlocker ?? 'Unsaved changes.')}
          </p>
          {isDirty(draft) && !creating && !saving && (
            <button type="button" className={styles.reset} onClick={() => dispatch({ type: 'reset', name: draft.baseline.name, cards: draft.baseline.cards })}>
              Undo all changes
            </button>
          )}
        </>
      }
    />
  );

  const deckButton = (
    <button ref={deckButtonRef} type="button" className={cx(styles.deckButton, size === DECK_SIZE && styles.deckButtonFull)} onClick={() => setDeckOpen(true)} aria-haspopup="dialog" aria-label={`Your deck: ${size} of ${DECK_SIZE} cards`}>
      <Glyph name="deck" /> {size}/{DECK_SIZE}
    </button>
  );

  const headerActions = (
    <>
      {narrow ? (
        <IconButton icon="info" label="Card Abilities guide" size="md" tone="violet" onClick={() => setGuide(true)} />
      ) : (
        <Button variant="cta" tone="violet" size="sm" onClick={() => setGuide(true)}>
          {compact ? 'Abilities' : 'Card Abilities'}
        </Button>
      )}
      {compact && !narrow && saveButton}
    </>
  );

  const noMatches = (
    <EmptyState
      icon="search"
      title={filters.query ? `No cards match “${filters.query}”` : 'No cards match these filters'}
      message={filters.ownedOnly ? 'Cards you do not own are hidden. Show them, or clear the filters.' : 'Try other filters or clear them.'}
      action={
        <div className={styles.emptyActions}>
          {filters.ownedOnly && (
            <Button variant="cta" tone="violet" size="sm" onClick={() => setFilters({ ...filters, ownedOnly: false })}>
              Show all cards
            </Button>
          )}
          <Button variant="cta" size="sm" onClick={() => setFilters({ ...DEFAULT_FILTERS, sort: filters.sort })}>
            Clear filters
          </Button>
        </div>
      }
    />
  );

  return (
    <ScreenFrame title="Deck Builder" onBack={leave} backLabel="Back to Decks" layout="fill" width="full" actions={headerActions} footer={compact ? false : undefined}>
      <div className={cx(styles.layout, compact && styles.compact)}>
        <Panel as="section" variant={compact ? 'inset' : 'ornate'} padding={compact ? 'none' : 'sm'} className={styles.collection} aria-label="Your collection">
          <FilterBar
            value={filters}
            onChange={setFilters}
            owned={counts.owned}
            total={counts.total}
            shown={list.length}
            compact={compact}
            searchRef={searchRef}
            extra={compact && !narrow ? deckButton : undefined}
          />
          <div ref={gridZoneRef} className={styles.gridZone}>
            <CardGrid
              cards={list}
              tileState={tileState}
              onActivate={(card, el) => add(card, el)}
              onSecondary={removeFromGrid}
              onInspect={(card) => setInspectId(card.id)}
              dragKind="collection"
              label="Collection: click a card to add it to the deck"
              actionHint="Press Enter to add the card to the deck, Delete to remove one copy."
              empty={noMatches}
            />
          </div>
          {narrow && (
            <div className={styles.bottomBar}>
              {deckButton}
              {saveButton}
            </div>
          )}
        </Panel>
        {compact ? (
          <Drawer open={deckOpen} onClose={() => setDeckOpen(false)} title={`Deck ${size}/${DECK_SIZE}`} className={styles.drawer}>
            {panel}
          </Drawer>
        ) : (
          panel
        )}
      </div>

      <InspectDialog
        card={inspectCard}
        onClose={() => setInspectId(null)}
        owned={inspectCard ? (owned.get(inspectCard.id) ?? 0) : 0}
        inDeck={inspectCard ? (quantities.get(inspectCard.id) ?? 0) : undefined}
        note={inspectCheck && !inspectCheck.addable ? inspectCheck.reason : null}
        onPrev={inspectIndex > 0 ? () => setInspectId(list[inspectIndex - 1].id) : undefined}
        onNext={inspectIndex >= 0 && inspectIndex < list.length - 1 ? () => setInspectId(list[inspectIndex + 1].id) : undefined}
        actions={
          inspectCard && (
            <>
              <Button variant="cta" tone="violet" size="sm" disabled={!quantities.get(inspectCard.id)} onClick={() => remove(inspectCard)}>
                Remove one
              </Button>
              <Button variant="cta" size="sm" disabled={!inspectCheck?.addable} onClick={() => add(inspectCard, null, 'inspect')}>
                Add to deck
              </Button>
            </>
          )
        }
      />
      <AbilityGuide open={guide} onClose={() => setGuide(false)} />
      <ConfirmDialog
        open={leaving}
        title="Leave without saving?"
        message={`Your changes to “${draft.name.trim() || NEW_DECK_NAME}” are not saved. Decks are only saved when you press Save.`}
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        danger
        onCancel={() => {
          proceedRef.current = null;
          setLeaving(false);
        }}
        onConfirm={() => {
          const proceed = proceedRef.current;
          proceedRef.current = null;
          setLeaving(false);
          if (proceed) proceed();
          else back('decks.list', { force: true });
        }}
      />
    </ScreenFrame>
  );
}
