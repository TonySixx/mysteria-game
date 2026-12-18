import { Howl } from 'howler';
import type { AudioBackend } from './AudioManager';

/**
 * Howler implementation of AudioBackend. One Howl per URL (shared by every play of that file);
 * handles are howler sound ids. Loaded lazily with the audio module so howler stays out of the
 * initial shell bundle.
 */
export function createHowlerBackend(onEnd: (handle: number) => void): AudioBackend {
  const howls = new Map<string, Howl>();
  const owner = new Map<number, Howl>();
  const howl = (url: string) => {
    let h = howls.get(url);
    if (!h) {
      h = new Howl({ src: url.split('|'), preload: true });
      h.on('end', (id) => {
        if (!h?.loop(id)) onEnd(id);
      });
      howls.set(url, h);
    }
    return h;
  };
  return {
    play(url, { volume, rate, loop }) {
      const h = howl(url);
      const id = h.play();
      h.volume(volume, id);
      h.rate(rate, id);
      h.loop(loop, id);
      owner.set(id, h);
      return id;
    },
    stop(handle) {
      owner.get(handle)?.stop(handle);
      owner.delete(handle);
    },
    setVolume(handle, volume) {
      owner.get(handle)?.volume(volume, handle);
    },
    preload(url) {
      howl(url);
    },
  };
}
