/**
 * "Has this player seen the introduction on this device?" — the 1.x key
 * `tutorial_completed_<userId>` = 'true' (PARITY §1.1 row 17, ARCHITECTURE §10.6 storage table),
 * kept so players who finished the 1.x tutorial are not greeted again.
 */
export const tutorialStorageKey = (userId: string): string => `tutorial_completed_${userId}`;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // storage disabled (privacy mode): behave as "not seen", never crash
  }
}

export function isTutorialDone(userId: string): boolean {
  try {
    return storage()?.getItem(tutorialStorageKey(userId)) === 'true';
  } catch {
    return false;
  }
}

export function markTutorialDone(userId: string): void {
  try {
    storage()?.setItem(tutorialStorageKey(userId), 'true');
  } catch {
    // Quota or privacy mode: the welcome may show once more next time; nothing else breaks.
  }
}

/** Forget it again (dev gallery: show the first-visit welcome). */
export function forgetTutorialDone(userId: string): void {
  try {
    storage()?.removeItem(tutorialStorageKey(userId));
  } catch {
    // Nothing to forget when storage is unavailable.
  }
}
