import { useSettings } from '../settings/settingsStore';
import { AudioManager } from './AudioManager';
import { createHowlerBackend } from './howlerBackend';
import { getSound, listSounds } from './registry';

let manager: AudioManager | null = null;

/** The app-wide audio manager, following the persisted volume settings. */
export function audio(): AudioManager {
  if (manager) return manager;
  const settings = useSettings.getState();
  const created: AudioManager = new AudioManager(
    createHowlerBackend((handle) => created.ended(handle)),
    getSound,
    settings.volume,
  );
  created.setVolumes(settings.volume, settings.muted);
  useSettings.subscribe((s) => created.setVolumes(s.volume, s.muted));
  created.preload(listSounds());
  manager = created;
  return created;
}
