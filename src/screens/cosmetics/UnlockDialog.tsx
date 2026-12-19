import { useEffect, useState } from 'react';
import { getServices, type CardBackRef } from '../../data';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import { Button, Modal, RarityChip, toast, toastError } from '../../ui';
import { go } from '../profile/shared/nav';
import { playSound } from '../profile/shared/sound';
import styles from './UnlockDialog.module.css';

export interface UnlockDialogProps {
  /** Backs just unlocked (claim or purchase); the dialog shows them one after another. */
  backs: readonly CardBackRef[];
  /** "Unlocked!" (challenge) or "Yours!" (purchase). */
  title?: string;
  /** Offer equipping (false when the 2.0 backend cannot equip). */
  canEquip?: boolean;
  /** Hide the "Open collection" link (when already there). */
  inCollection?: boolean;
  onClose: () => void;
}

/** The unlock moment of a card back: big preview with its rarity glow, equip now or later. */
export function UnlockDialog({ backs, title = 'New card back!', canEquip = true, inCollection = false, onClose }: UnlockDialogProps) {
  const [index, setIndex] = useState(0);
  const [equipping, setEquipping] = useState(false);
  const back = backs[index] ?? null;

  useEffect(() => {
    if (!back) return;
    playSound(back.rarity === 'epic' || back.rarity === 'legendary' ? 'meta.cardBack.unlockEpic' : 'meta.cardBack.unlock');
  }, [back]);

  if (!back) return null;
  const last = index >= backs.length - 1;
  const next = () => (last ? onClose() : setIndex((i) => i + 1));

  const equip = async () => {
    setEquipping(true);
    try {
      await getServices().cosmetics.equipCardBack(back.id);
      toast({ tone: 'success', message: `${back.name} is now your card back.` });
      setEquipping(false);
      next();
    } catch (error) {
      setEquipping(false);
      toastError(error, `Could not equip ${back.name}. Please try again.`);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      size="md"
      dismissible={!equipping}
      actions={
        <>
          {!inCollection && (
            <Button variant="cta" tone="violet" size="sm" onClick={() => (go('cosmetics.cardBacks') ? onClose() : next())}>
              Open collection
            </Button>
          )}
          <Button variant="cta" tone="violet" size="sm" onClick={next} disabled={equipping}>
            {last ? 'Later' : 'Next'}
          </Button>
          {canEquip && (
            <Button variant="cta" tone="teal" size="sm" onClick={() => void equip()} loading={equipping}>
              Equip now
            </Button>
          )}
        </>
      }
    >
      <div className={styles.body} data-rarity={back.rarity}>
        <span className={styles.halo} aria-hidden="true" />
        <CardBackPreview slug={back.slug} large interactive width="max(150px, calc(300 * var(--u)))" className={styles.card} />
        <p className={styles.name}>{back.name}</p>
        <RarityChip rarity={back.rarity} />
        {backs.length > 1 && (
          <p className={styles.count}>
            {index + 1} of {backs.length}
          </p>
        )}
      </div>
    </Modal>
  );
}
