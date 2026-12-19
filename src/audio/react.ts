import { useEffect } from 'react';
import { audio, type AudioScene } from './index';
import { bindMatchAudio, type MatchAudioSource } from './match';

/**
 * Screen-level audio: `useAudioScene('menu')` on menu screens, `'store'` in the store and pack
 * opening, `'match'` is set by `useMatchAudio`. Music and ambience crossfade on change.
 */
export function useAudioScene(scene: AudioScene): void {
  useEffect(() => {
    audio().setScene(scene);
  }, [scene]);
}

/**
 * Match screen: binds the controller's cues to sound for its lifetime and switches to the
 * `match` audio scene. Null (no match yet) binds nothing.
 */
export function useMatchAudio(controller: MatchAudioSource | null | undefined): void {
  useEffect(() => bindMatchAudio(controller), [controller]);
}
