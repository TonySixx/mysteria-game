import { audio, type SoundId } from '../../../audio';
import { log } from '../../../core/log';

/** Plays a meta sound (gold, challenge, card back unlock); sound problems never break a screen. */
export function playSound(id: SoundId): void {
  try {
    audio().play(id);
  } catch (error) {
    log.warn('menus', `sound ${id} failed`, error);
  }
}

/** Hero voice lines live in the `match` pack: load it, then play. */
export function playVoice(id: SoundId): void {
  try {
    void audio()
      .loadPack('match')
      .then(() => audio().play(id))
      .catch(() => undefined);
  } catch (error) {
    log.warn('menus', `voice ${id} failed`, error);
  }
}
