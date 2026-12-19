import { useCallback, useState, type ReactNode } from 'react';
import { useAudioScene } from '../../audio/react';
import { back, navigate } from '../../app/router';
import type { RouteComponentProps } from '../../app/routeTypes';
import { isDataError } from '../../data/errors';
import { MAX_DECKS } from '../../data/rules';
import { Button } from '../../ui/components/Button';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { DeckEditor } from './editor/DeckEditor';
import { StatePanel } from './shared/StatePanel';
import { CardTileSkeleton } from './shared/card';
import { useDeckData } from './shared/useDeckData';
import styles from './DeckEditorScreen.module.css';

/**
 * `/decks/:deckId` and `/decks/new` — loads the catalogue, the collection and the decks, then
 * hands one deck (or none for a new one) to the editor. After a save the server's deck id is
 * adopted in the URL without restarting the editor.
 */
export default function DeckEditorScreen({ params }: RouteComponentProps) {
  useAudioScene('menu');
  const data = useDeckData();
  const deckId = params.deckId ?? 'new';
  // Ids this editor session stands for: the one it opened plus ids adopted on save. Another id
  // in the URL starts a new session (derived state, updated during render).
  const [session, setSession] = useState<{ key: string; ids: readonly string[] }>({ key: deckId, ids: [deckId] });
  let current = session;
  if (!session.ids.includes(deckId)) {
    current = { key: deckId, ids: [deckId] };
    setSession(current);
  }

  const onSaved = useCallback((id: string) => {
    setSession((s) => (s.ids.includes(id) ? s : { ...s, ids: [...s.ids, id] }));
    // force: edits made while saving keep the draft dirty, and this is not leaving the editor.
    navigate('decks.edit', { deckId: id }, { replace: true, force: true });
  }, []);

  const frame = (body: ReactNode) => (
    <ScreenFrame title="Deck Builder" onBack={() => back('decks.list')} backLabel="Back to Decks" layout="center">
      {body}
    </ScreenFrame>
  );

  if (data.error) {
    return frame(
      <StatePanel
        icon="alert"
        title="The deck builder could not load"
        message={isDataError(data.error) ? data.error.message : 'Something went wrong. Please try again.'}
        action={
          <Button variant="cta" size="sm" onClick={data.reload}>
            Try again
          </Button>
        }
      />,
    );
  }

  if (!data.ready) {
    return (
      <ScreenFrame title="Deck Builder" onBack={() => back('decks.list')} backLabel="Back to Decks" layout="fill" width="full">
        <div className={styles.skeleton} aria-busy="true" aria-label="Loading cards">
          <div className={styles.skGrid}>
            {Array.from({ length: 12 }, (_, i) => (
              <CardTileSkeleton key={i} size="grid" />
            ))}
          </div>
          <div className={styles.skPanel}>
            {Array.from({ length: 9 }, (_, i) => (
              <CardTileSkeleton key={i} size="row" />
            ))}
          </div>
        </div>
      </ScreenFrame>
    );
  }

  const isNew = current.key === 'new';
  const deck = isNew ? null : (data.decks.find((d) => current.ids.includes(d.id)) ?? null);

  if (!isNew && !deck) {
    return frame(
      <StatePanel
        icon="cards"
        title="Deck not found"
        message="This deck does not exist any more. It may have been deleted on another device."
        action={
          <Button variant="cta" size="sm" onClick={() => navigate('decks.list', undefined, { replace: true })}>
            Back to Decks
          </Button>
        }
      />,
    );
  }

  if (isNew && data.decks.length >= MAX_DECKS && current.ids.length === 1) {
    return frame(
      <StatePanel
        icon="cards"
        title="Deck limit reached"
        message={`You can have at most ${MAX_DECKS} decks. Delete one to make room for a new deck.`}
        action={
          <Button variant="cta" size="sm" onClick={() => navigate('decks.list', undefined, { replace: true })}>
            Back to Decks
          </Button>
        }
      />,
    );
  }

  return <DeckEditor key={current.key} data={data} deck={deck} onSaved={onSaved} />;
}
