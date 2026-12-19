import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAudioScene } from '../../audio/react';
import { back, navigate } from '../../app/router';
import { getServices } from '../../data';
import { isDataError } from '../../data/errors';
import { MAX_DECKS } from '../../data/rules';
import type { Deck } from '../../data/types';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { toast, toastError } from '../../ui/components/toastStore';
import { cx } from '../../ui/cx';
import { DeckTile } from './DeckTile';
import { deckDisplayName, summarizeDeck, type DeckSummary } from './shared/cardModel';
import { sfx, useNudge } from './shared/feedback';
import { Glyph } from './shared/glyphs';
import { RenameDialog } from './shared/RenameDialog';
import { StatePanel } from './shared/StatePanel';
import { useDeckData } from './shared/useDeckData';
import styles from './DeckListScreen.module.css';

type Pending = { id: string; kind: 'activate' | 'delete' | 'rename' } | null;

/**
 * `/decks` — the player's decks (PARITY 94): active first and marked, a click makes a deck
 * active, edit / rename / delete (with confirmation), create up to the deck limit. The service
 * decides which deck is active after a delete (`activeDeckId`); this screen only shows it.
 */
export default function DeckListScreen() {
  useAudioScene('menu');
  const data = useDeckData();
  const [pending, setPending] = useState<Pending>(null);
  const [confirmDelete, setConfirmDelete] = useState<Deck | null>(null);
  const [renaming, setRenaming] = useState<Deck | null>(null);
  const [nudge, showNudge] = useNudge();
  const refocus = useRef<string | null>(null);
  const newTileRef = useRef<HTMLButtonElement>(null);
  // After the delete dialog closed (this effect runs after the dialog's own focus return).
  useEffect(() => {
    const target = refocus.current;
    if (confirmDelete || !target) return;
    refocus.current = null;
    const tile = target === 'new' ? null : [...document.querySelectorAll<HTMLElement>('article[data-deck-id]')].find((a) => a.dataset.deckId === target);
    (tile?.querySelector<HTMLElement>('button[aria-pressed]') ?? newTileRef.current)?.focus();
  }, [confirmDelete]);

  const summaries = useMemo(() => {
    const map = new Map<string, DeckSummary>();
    for (const d of data.decks) map.set(d.id, summarizeDeck(d, data.byId, data.owned));
    return map;
  }, [data.decks, data.byId, data.owned]);

  const atLimit = data.decks.length >= MAX_DECKS;
  const locked = pending !== null;

  const activate = useCallback(
    async (deck: Deck) => {
      if (deck.isActive || pending) return;
      const summary = summaries.get(deck.id);
      if (summary && !summary.playable) {
        showNudge(deck.id, `Finish this deck first: ${summary.issues[0]?.message ?? 'it cannot be played yet.'}`);
        return;
      }
      setPending({ id: deck.id, kind: 'activate' });
      try {
        await getServices().decks.setActiveDeck(deck.id);
        sfx('meta.deck.saved');
        toast({ message: `“${deckDisplayName(deck)}” is now your active deck.`, tone: 'success' });
      } catch (error) {
        toastError(error);
      } finally {
        setPending(null);
      }
    },
    [pending, summaries, showNudge],
  );

  const edit = useCallback((deck: Deck) => navigate('decks.edit', { deckId: deck.id }), []);
  const rename = useCallback(
    (deck: Deck) => {
      // save_deck stores name and cards together, so only a complete deck can be renamed.
      if (summaries.get(deck.id)?.playable === false) showNudge(deck.id, 'Finish this deck first, then rename it in the deck builder.');
      else setRenaming(deck);
    },
    [summaries, showNudge],
  );
  const askDelete = useCallback((deck: Deck) => setConfirmDelete(deck), []);

  const createDeck = () => {
    if (atLimit) {
      showNudge('new', `You can have at most ${MAX_DECKS} decks. Delete one to make room.`);
      return;
    }
    navigate('decks.edit', { deckId: 'new' });
  };

  const doDelete = async () => {
    const deck = confirmDelete;
    if (!deck) return;
    setPending({ id: deck.id, kind: 'delete' });
    try {
      const result = await getServices().decks.deleteDeck(deck.id);
      // Focus goes to the next deck (or the previous one, or New Deck), not to <body> (review M4).
      const at = data.decks.findIndex((d) => d.id === deck.id);
      refocus.current = data.decks[at + 1]?.id ?? data.decks[at - 1]?.id ?? 'new';
      setConfirmDelete(null);
      sfx('meta.deck.remove');
      if (deck.isActive && result.activeDeckId) {
        const next = data.decks.find((d) => d.id === result.activeDeckId);
        toast({ message: next ? `Deck deleted. “${deckDisplayName(next)}” is now your active deck.` : 'Deck deleted. A fresh Starter Deck is now your active deck.', tone: 'success' });
      } else toast({ message: `“${deckDisplayName(deck)}” was deleted.`, tone: 'success' });
    } catch (error) {
      toastError(error);
    } finally {
      setPending(null);
    }
  };

  const doRename = async (name: string) => {
    const deck = renaming;
    if (!deck) return;
    setPending({ id: deck.id, kind: 'rename' });
    try {
      await getServices().decks.saveDeck({ id: deck.id, name, cards: deck.cards });
      setRenaming(null);
      toast({ message: `Renamed to “${name.trim()}”.`, tone: 'success' });
    } catch (error) {
      // Rule refusals stay in the dialog; other failures are toasts.
      if (isDataError(error, 'validation')) throw error;
      toastError(error);
    } finally {
      setPending(null);
    }
  };

  const header = (
    <div className={styles.toolbar}>
      <p className={styles.lead}>
        Your <strong>active deck</strong> goes into every match. Click a deck to make it active.
      </p>
      {data.ready && !data.error && (
        <span className={cx(styles.counter, atLimit && styles.counterFull)} aria-label={`${data.decks.length} of ${MAX_DECKS} decks`}>
          <Glyph name="deck" /> {data.decks.length}/{MAX_DECKS}
        </span>
      )}
      <Button variant="cta" tone="teal" size="sm" onClick={createDeck} disabled={!data.ready} aria-describedby={atLimit ? 'deck-limit-note' : undefined}>
        New Deck
      </Button>
    </div>
  );

  let body;
  if (data.error) {
    body = (
      <StatePanel
        icon="alert"
        title="Your decks could not be loaded"
        message={isDataError(data.error) ? data.error.message : 'Something went wrong. Please try again.'}
        action={
          <Button variant="cta" size="sm" onClick={data.reload}>
            Try again
          </Button>
        }
      />
    );
  } else if (!data.ready) {
    body = (
      <ul className={styles.grid} aria-busy="true" aria-label="Loading decks">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className={styles.skeletonTile} />
        ))}
      </ul>
    );
  } else if (data.decks.length === 0) {
    body = (
      <StatePanel
        icon="cards"
        title="No decks created yet"
        message="Create your first deck! You need exactly 30 cards from your collection."
        action={
          <Button variant="cta" size="sm" onClick={createDeck}>
            Create a deck
          </Button>
        }
      />
    );
  } else {
    body = (
      <ul className={styles.grid} aria-label="Your decks">
        {data.decks.map((deck) => (
          <li key={deck.id} className={styles.cell}>
            <DeckTile
              deck={deck}
              summary={summaries.get(deck.id) ?? summarizeDeck(deck, data.byId, data.owned)}
              busy={pending?.id === deck.id}
              locked={locked}
              nudge={nudge?.key === deck.id ? nudge : null}
              onActivate={activate}
              onEdit={edit}
              onRename={rename}
              onDelete={askDelete}
            />
          </li>
        ))}
        <li className={styles.cell}>
          <button ref={newTileRef} type="button" className={cx(styles.newTile, atLimit && styles.newTileFull)} onClick={createDeck} aria-disabled={atLimit || undefined} aria-describedby={atLimit ? 'deck-limit-note' : undefined}>
            <span className={styles.plus} aria-hidden="true" />
            <span className={styles.newLabel}>New Deck</span>
            <span className={styles.newSub} id={atLimit ? 'deck-limit-note' : undefined}>
              {atLimit ? `Deck limit reached (${MAX_DECKS}). Delete a deck to make room.` : '30 cards from your collection'}
            </span>
            {nudge?.key === 'new' && (
              <span className={styles.newBubble} role="status">
                {nudge.reason}
              </span>
            )}
          </button>
        </li>
      </ul>
    );
  }

  return (
    <ScreenFrame
      title="Decks"
      onBack={() => back('menu.home')}
      layout="fill"
      width="wide"
      actions={
        <Button variant="cta" tone="violet" size="sm" onClick={() => navigate('collection.home')}>
          Collection
        </Button>
      }
    >
      {header}
      <div className={styles.scroll}>{body}</div>

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Confirm Deletion"
        danger
        busy={pending?.kind === 'delete'}
        confirmLabel="Delete"
        message={
          confirmDelete && (
            <>
              <p className={styles.dialogText}>Are you sure you want to delete the deck “{deckDisplayName(confirmDelete)}”? This action cannot be undone.</p>
              {confirmDelete.isActive && <p className={styles.dialogNote}>This is your active deck. Your newest playable deck becomes active instead (or a fresh Starter Deck is made for you).</p>}
            </>
          )
        }
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void doDelete()}
      />
      <RenameDialog deck={renaming} busy={pending?.kind === 'rename'} onCancel={() => setRenaming(null)} onSubmit={doRename} />
    </ScreenFrame>
  );
}
