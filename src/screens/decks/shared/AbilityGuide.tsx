import { Button } from '../../../ui/components/Button';
import { Modal } from '../../../ui/components/Modal';
import { CARD_TYPE_TEXT, KEYWORD_BY_ID, TYPE_LABELS, type KeywordId } from './cardModel';
import styles from './AbilityGuide.module.css';

/** The 1.x "Card Abilities Guide" entries and headings (PARITY 98), in 1.x order. */
const GUIDE: readonly { id: KeywordId; heading: string }[] = [
  { id: 'taunt', heading: 'Taunt' },
  { id: 'divineShield', heading: 'Divine Shield' },
  { id: 'freeze', heading: 'Frozen' },
  { id: 'secret', heading: 'Secret' },
  { id: 'overload', heading: 'Overload' },
  { id: 'aoe', heading: 'Area of Effect (AoE)' },
];

export function AbilityGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Card Abilities Guide"
      size="lg"
      actions={
        <Button variant="cta" size="sm" onClick={onClose}>
          Got it
        </Button>
      }
    >
      <div className={styles.guide}>
        <dl className={styles.list}>
          {GUIDE.map(({ id, heading }) => (
            <div key={id} className={styles.entry}>
              <dt>{heading}</dt>
              <dd>{KEYWORD_BY_ID.get(id)?.text}</dd>
            </div>
          ))}
        </dl>
        <section className={styles.types} aria-labelledby="guide-types">
          <h3 id="guide-types" className={styles.typesTitle}>
            Card Types
          </h3>
          <dl className={styles.typeList}>
            {(['unit', 'spell', 'secret'] as const).map((t) => (
              <div key={t} className={styles.type}>
                <dt>{TYPE_LABELS[t]}</dt>
                <dd>{CARD_TYPE_TEXT[t]}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}
