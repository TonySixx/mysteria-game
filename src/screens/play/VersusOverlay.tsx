import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { audio } from '../../audio';
import { getHeroPortraitUrl } from '../../lib/cardAssets';
import { AvatarBadge } from '../../ui/components/AvatarBadge';
import { motionReduced } from './motion';
import type { GameStart } from './sessionTypes';
import { versusOf, VERSUS_MS, VERSUS_REDUCED_MS } from './versus';
import styles from './Play.module.css';

/**
 * The "opponent found" moment: both heroes and names, a VS slam and the match-found sound,
 * then `onDone` (the screen navigates to the match). A click, Enter, Space or Escape skips it.
 */
export function VersusOverlay({ start, onDone }: { start: GameStart; onDone: () => void }) {
  const done = useRef(onDone);
  const fired = useRef(false);
  const vs = versusOf(start);

  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const finish = () => {
      if (fired.current) return;
      fired.current = true;
      done.current();
    };
    audio().play('match.found');
    const id = window.setTimeout(finish, motionReduced() ? VERSUS_REDUCED_MS : VERSUS_MS);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') {
        event.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return createPortal(
    <div
      className={styles.versus}
      role="alertdialog"
      aria-modal="true"
      aria-label={`${vs.self.name} versus ${vs.opponent.name}`}
      onClick={() => {
        if (!fired.current) {
          fired.current = true;
          done.current();
        }
      }}
    >
      <div className={styles.versusSide} data-side="self">
        <AvatarBadge imageUrl={getHeroPortraitUrl(vs.self.hero, 512)} name={vs.self.name} level={null} size="lg" className={styles.versusAvatar} />
        <span className={styles.versusName}>{vs.self.name}</span>
      </div>
      <div className={styles.versusMid}>
        <span className={styles.versusVs} aria-hidden="true">
          VS
        </span>
        <span className={styles.versusSub}>{vs.subtitle}</span>
      </div>
      <div className={styles.versusSide} data-side="opponent">
        <AvatarBadge imageUrl={getHeroPortraitUrl(vs.opponent.hero, 512)} name={vs.opponent.name} level={null} size="lg" className={styles.versusAvatar} />
        <span className={styles.versusName}>{vs.opponent.name}</span>
      </div>
      <p className={styles.versusHint}>Starting the match…</p>
    </div>,
    document.body,
  );
}
