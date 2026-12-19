import type { TargetClass, Targeting } from '../../domain/snapshot';
import { useMatchState } from '../../match/react/matchContext';
import { targetPromptText } from '../text';
import styles from './TableToasts.module.css';

/**
 * While the player aims, one line says what to pick (from the server's `targetClass`), and that an
 * optional target can be left out (`required: false`). It sits on the table's centre line and
 * takes no input.
 */
export function TargetPrompt() {
  const text = useMatchState((s) => {
    const i = s.interaction;
    const hints = s.authoritative.hints ?? s.presented.hints;
    let aim: Targeting | undefined;
    let what: 'card' | 'heroPower' | 'attack';
    if (i.mode === 'card' && i.phase === 'aim') {
      aim = hints?.targeting?.[i.cardId];
      what = 'card';
    } else if (i.mode === 'heroPower') {
      aim = hints?.heroPowerTargeting;
      what = 'heroPower';
    } else if (i.mode === 'attack' && i.targets.length > 0) {
      what = 'attack';
    } else {
      return null;
    }
    const cls: TargetClass | null = aim?.targetClass ?? null;
    return targetPromptText(what, cls, aim ? aim.required !== false : true);
  });
  if (!text) return null;
  return (
    <p className={styles.prompt} role="status" data-testid="target-prompt">
      {text}
    </p>
  );
}
