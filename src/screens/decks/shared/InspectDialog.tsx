import { useEffect, type ReactNode } from 'react';
import type { CardDef } from '../../../data/types';
import { Modal } from '../../../ui/components/Modal';
import { RarityChip } from '../../../ui/components/RarityGem';
import { cardArtUrl, cardVideoUrl } from './art';
import { CardTile } from './card';
import { CARD_TYPE_TEXT, cardKeywords, KEYWORD_BY_ID, TYPE_LABELS } from './cardModel';
import { reducedMotion } from './feedback';
import styles from './InspectDialog.module.css';

export interface InspectDialogProps {
  card: CardDef | null;
  onClose: () => void;
  /** Copies owned (0 = not owned). */
  owned: number;
  /** Copies in the deck being edited (deck builder only). */
  inDeck?: number;
  /** Actions row (Add / Remove, Get packs …). */
  actions?: ReactNode;
  /** A sentence under the owned line (e.g. why the card cannot be added). */
  note?: ReactNode;
  /** Previous / next card in the current list (arrow keys too). */
  onPrev?: () => void;
  onNext?: () => void;
}

/**
 * Large card view (PARITY 97 video): the full card, its whole text, every ability explained in
 * plain words, copies owned / in deck, and the screen's actions.
 */
export function InspectDialog({ card, onClose, owned, inDeck, actions, note, onPrev, onNext }: InspectDialogProps) {
  useEffect(() => {
    if (!card || (!onPrev && !onNext)) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.key === 'ArrowLeft' && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [card, onPrev, onNext]);

  if (!card) return null;
  const keywords = cardKeywords(card).map((id) => KEYWORD_BY_ID.get(id)).filter((k) => k !== undefined);
  const video = reducedMotion() ? undefined : cardVideoUrl(card.image);
  const rarity = card.rarity ?? 'common';

  return (
    <Modal open onClose={onClose} title={card.name} size="lg" actions={actions}>
      <div className={styles.layout}>
        <div className={styles.cardCol}>
          <CardTile key={card.id} size="inspect" className={styles.card} card={card} artUrl={cardArtUrl(card.image, 'large')} videoUrl={video} playVideo={Boolean(video)} notOwned={owned === 0} hoverFx />
          {(onPrev || onNext) && (
            <div className={styles.nav}>
              <button type="button" className={styles.navBtn} onClick={onPrev} disabled={!onPrev} aria-label="Previous card">
                ‹
              </button>
              <button type="button" className={styles.navBtn} onClick={onNext} disabled={!onNext} aria-label="Next card">
                ›
              </button>
            </div>
          )}
        </div>
        <div className={styles.info}>
          <div className={styles.chips}>
            <RarityChip rarity={rarity} />
            <span className={styles.chip}>{TYPE_LABELS[card.type]}</span>
            <span className={styles.stat}>
              <b className={styles.mana}>{card.manaCost}</b> mana
            </span>
            {card.type === 'unit' && (
              <>
                <span className={styles.stat}>
                  <b className={styles.attack}>{card.attack ?? 0}</b> attack
                </span>
                <span className={styles.stat}>
                  <b className={styles.health}>{card.health ?? 0}</b> health
                </span>
              </>
            )}
          </div>
          <p className={styles.effect}>{card.effect || <em>No card text.</em>}</p>
          <p className={styles.typeText}>{CARD_TYPE_TEXT[card.type]}</p>
          {keywords.length > 0 && (
            <section aria-label="Abilities" className={styles.keywords}>
              <h3 className={styles.kwTitle}>Abilities</h3>
              <dl className={styles.kwList}>
                {keywords.map((k) => (
                  <div key={k.id} className={styles.kw}>
                    <dt>{k.label}</dt>
                    <dd>{k.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <p className={styles.owned}>
            {owned > 0 ? (
              <>
                You own <b>{owned}</b> {owned === 1 ? 'copy' : 'copies'}
                {inDeck !== undefined && (
                  <>
                    {' · '}
                    <b>{inDeck}</b> in this deck
                  </>
                )}
              </>
            ) : (
              <>Not owned yet — find it in card packs.</>
            )}
          </p>
          {note && <p className={styles.note}>{note}</p>}
        </div>
      </div>
    </Modal>
  );
}
