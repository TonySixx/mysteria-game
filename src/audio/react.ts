import { useEffect } from 'react';
import { audio, type AudioScene } from './index';

/**
 * Screen-level audio: `useAudioScene('menu')` on menu screens, `'store'` in the store and pack
 * opening, `'match'` is set by `useMatchAudio`. Music and ambience crossfade on change.
 */
export function useAudioScene(scene: AudioScene): void {
  useEffect(() => {
    audio().setScene(scene);
  }, [scene]);
}
