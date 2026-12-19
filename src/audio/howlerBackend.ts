import { Howl, Howler } from 'howler';
import { log } from '../core/log';
import type { AudioBackend, BackendEvent, BackendPlayParams, LoadState } from './AudioManager';
import type { Bus } from './types';

/** LAME encoder + decoder delay in samples; decoders that ignore the gapless header leave it in. */
const MP3_LEAD_SECONDS = 1105 / 44100;
const SPRITE = 'main';

interface Source {
  key: string;
  candidates: string[];
  stream: boolean;
  duration: number;
  howl: Howl | null;
  state: LoadState;
  /** Start of the audible part when the decoder kept MP3 padding (seconds). */
  lead: number;
  /** Plays use the `main` sprite (padding trimmed, gapless loop region). */
  sprite: boolean;
}

interface Playing {
  howl: Howl;
  source: Source;
  stream: boolean;
  bus?: Bus;
}

type HowlSound = { _node?: AudioNode };
/** Howler's pool of unlocked HTML5 media elements (private, stable since 2.1). */
type Html5Pool = { _html5AudioPool?: HTMLAudioElement[]; html5PoolSize?: number };
/** Below this many free elements the pool is topped up before a stream needs one. */
const HTML5_POOL_LOW = 4;
type HowlPrivate = { _soundById?: (id: number) => HowlSound | null };

/**
 * Howler implementation of {@link AudioBackend}.
 *
 * - One Howl per source; Ogg Vorbis is preferred and MP3 used where the browser cannot decode
 *   Vorbis in Ogg (Safari < 18.4). Howler picks the first playable URL; when it fails to load,
 *   the next candidate is tried before the source is reported as failed.
 * - SFX are decoded into Web Audio buffers (sample-accurate starts, gapless loops); music
 *   streams through HTML5 audio (`stream`).
 * - MP3 decoders that ignore the LAME gapless header add ~25 ms of leading silence and tail
 *   padding: detected by comparing the decoded length with the mastered one, then played
 *   through a sprite that skips the padding (keeps sync points and loop seams exact).
 * - Autoplay unlock: Howler's own unlock plus a capture-phase gesture listener that resumes the
 *   context (also after iOS "interrupted" states) and reports `unlocked`.
 */
export function createHowlerBackend(): AudioBackend {
  Howler.autoSuspend = false; // a suspended context delays the first sound after 30 s of quiet
  Howler.autoUnlock = true;
  Howler.volume(1); // creates the AudioContext now, so its state can be watched
  // Howler replaces its AudioContext the first time it arms its unlock handlers when the device
  // does not run at 44.1 kHz (most desktops run 48 kHz): it closes the context and makes a new
  // one. Left to the first Howl, that happens after the backend (and the dev meter) took hold of
  // the old context. Arm it now, while nothing is loaded, so the context is final from here on.
  (Howler as unknown as { _unlockAudio?: () => void })._unlockAudio?.();

  const sources = new Map<string, Source>();
  const playing = new Map<number, Playing>();
  const listeners = new Set<(event: BackendEvent) => void>();
  const pausedStreams = new Set<number>();
  let unlocked = isRunning();
  let suspended = false;
  /** Dev metering is on once someone asked for a meter reading (the dev panel). */
  let metering = false;
  let analyser: AnalyserNode | null = null;
  let analyserData: Float32Array<ArrayBuffer> | null = null;

  const emit = (event: BackendEvent) => {
    for (const listener of listeners) listener(event);
  };

  // --- Unlock ----------------------------------------------------------------------------------

  const gestureEvents = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
  const onGesture = () => {
    watchContext();
    const ctx = Howler.ctx as AudioContext | undefined;
    if (ctx && ctx.state !== 'running' && !suspended) {
      ctx.resume().then(checkUnlocked, () => undefined);
    }
    checkUnlocked();
  };
  const checkUnlocked = () => {
    const running = isRunning();
    if (running && !unlocked) {
      unlocked = true;
      startDeferredStreams();
      emit({ type: 'unlocked' });
    }
  };
  if (typeof window !== 'undefined') {
    for (const name of gestureEvents) window.addEventListener(name, onGesture, { capture: true, passive: true });
  }
  // Follow the context's state (also if Howler ever replaces the context).
  let watched: AudioContext | null = null;
  const watchContext = () => {
    const ctx = (Howler.ctx as AudioContext | undefined) ?? null;
    if (ctx === watched) return;
    watched?.removeEventListener?.('statechange', checkUnlocked);
    ctx?.addEventListener?.('statechange', checkUnlocked);
    watched = ctx;
  };
  watchContext();

  // --- Loading -----------------------------------------------------------------------------------

  /**
   * Streamed music plays through HTML5 media elements, which Howler takes from its pool of
   * unlocked elements; an empty pool makes it create a fresh one and warn "HTML5 Audio pool
   * exhausted" (QA D3). The pool is only filled by Howler's own gesture handler, so: streams are
   * not created before audio is unlocked (they could not play anyway), and when the context runs
   * without that handler having run (autoplay allowed, or our earlier `pointerdown`), the pool is
   * topped up the same way Howler fills it.
   */
  const deferredStreams = new Map<Source, string[]>();
  const ensureHtml5Pool = () => {
    const h = Howler as unknown as Html5Pool;
    const pool = h._html5AudioPool;
    if (!pool || typeof Audio === 'undefined' || pool.length >= HTML5_POOL_LOW) return;
    const size = Math.max(h.html5PoolSize ?? 10, HTML5_POOL_LOW);
    while (pool.length < size) {
      const node = new Audio() as HTMLAudioElement & { _unlocked?: boolean };
      node._unlocked = true;
      pool.push(node);
    }
  };
  const startDeferredStreams = () => {
    const waiting = [...deferredStreams];
    deferredStreams.clear();
    for (const [source, candidates] of waiting) startLoad(source, candidates);
  };

  const createHowl = (source: Source, candidates: string[], sprite?: [number, number]) => {
    if (source.stream) ensureHtml5Pool();
    return new Howl({
      src: candidates,
      html5: source.stream,
      preload: source.stream ? 'metadata' : true,
      ...(sprite ? { sprite: { [SPRITE]: sprite } } : {}),
    });
  };

  const startLoad = (source: Source, candidates: string[]) => {
    source.state = 'loading';
    if (source.stream && !unlocked) {
      deferredStreams.set(source, candidates);
      return;
    }
    const howl = createHowl(source, candidates);
    source.howl = howl;
    howl.once('load', () => {
      if (source.howl !== howl) return;
      fixMp3Padding(source, howl, candidates);
      source.state = 'ready';
      emit({ type: 'loaded', key: source.key });
    });
    howl.once('loaderror', (_id, error) => {
      if (source.howl !== howl) return;
      howl.unload();
      const rest = candidates.slice(1);
      if (rest.length > 0) {
        startLoad(source, rest);
        return;
      }
      source.howl = null;
      source.state = 'error';
      emit({ type: 'loadError', key: source.key, message: String(error) });
    });
    howl.on('end', (id) => {
      const voice = playing.get(id);
      if (!voice || howl.loop(id)) return;
      playing.delete(id);
      emit({ type: 'end', handle: id });
    });
    howl.on('playerror', (id) => {
      // HTML5 media refused to start (iOS outside a gesture): retry once the pool is unlocked.
      howl.once('unlock', () => {
        if (playing.has(id)) howl.play(id);
      });
    });
  };

  const fixMp3Padding = (source: Source, howl: Howl, candidates: string[]) => {
    if (source.stream) return;
    const extra = howl.duration() - source.duration;
    if (!(extra > 0.008 && extra < 0.15)) return;
    source.lead = extra >= MP3_LEAD_SECONDS - 0.002 ? MP3_LEAD_SECONDS : 0;
    // Same URLs → same codec choice → Howler reuses the decoded buffer from its cache.
    const trimmed = createHowl(source, candidates, [source.lead * 1000, source.duration * 1000]);
    trimmed.on('end', (id) => {
      if (!playing.has(id) || trimmed.loop(id)) return;
      playing.delete(id);
      emit({ type: 'end', handle: id });
    });
    source.howl = trimmed;
    source.sprite = true;
    howl.unload();
    log.debug('audio', `${source.key}: decoder kept ${(extra * 1000).toFixed(1)} ms of MP3 padding; trimmed`);
  };

  // --- Metering (dev panel) -------------------------------------------------------------------

  const busAnalysers = new Map<Bus, { node: AnalyserNode; data: Float32Array<ArrayBuffer> }>();
  const tap = (handle: number, voice: Playing) => {
    if (!metering || voice.stream || !voice.bus) return;
    const ctxNow = Howler.ctx as AudioContext | undefined;
    if (!ctxNow) return;
    let bus = busAnalysers.get(voice.bus);
    if (!bus || bus.node.context !== ctxNow) {
      const node = ctxNow.createAnalyser();
      node.fftSize = 512;
      bus = { node, data: new Float32Array(node.fftSize) };
      busAnalysers.set(voice.bus, bus);
    }
    try {
      const sound = (voice.howl as unknown as HowlPrivate)._soundById?.(handle);
      sound?._node?.connect(bus.node);
    } catch {
      // Metering is best effort (private Howler internals); playback is unaffected.
    }
  };
  const peak = (node: AnalyserNode, data: Float32Array<ArrayBuffer>) => {
    node.getFloatTimeDomainData(data);
    let max = 0;
    for (let i = 0; i < data.length; i += 1) max = Math.max(max, Math.abs(data[i]));
    return max;
  };

  return {
    get unlocked() {
      return unlocked;
    },

    load(key, src, opts) {
      let source = sources.get(key);
      if (source && (source.state === 'loading' || source.state === 'ready')) return;
      if (!source) {
        source = { key, candidates: [...src], stream: opts.stream, duration: opts.duration, howl: null, state: 'idle', lead: 0, sprite: false };
        sources.set(key, source);
      }
      startLoad(source, source.candidates);
    },

    loadState(key) {
      return sources.get(key)?.state ?? 'idle';
    },

    unload(key) {
      const source = sources.get(key);
      if (!source) return;
      deferredStreams.delete(source);
      for (const [handle, voice] of [...playing]) {
        if (voice.source !== source) continue;
        playing.delete(handle);
        emit({ type: 'end', handle });
      }
      source.howl?.unload();
      source.howl = null;
      source.state = 'idle';
    },

    play(key, params: BackendPlayParams) {
      const source = sources.get(key);
      const howl = source?.howl;
      if (!source || !howl || source.state !== 'ready') return null;
      if (source.stream) ensureHtml5Pool(); // a second voice (crossfade) takes another element
      const id = source.sprite ? howl.play(SPRITE) : howl.play();
      if (typeof id !== 'number') return null;
      const needsSetup = params.offset > 0 || (params.pan !== 0 && !source.stream);
      if (needsSetup) howl.pause(id);
      howl.volume(params.volume, id);
      howl.rate(params.rate, id);
      howl.loop(params.loop, id);
      if (params.pan !== 0 && !source.stream) howl.stereo(params.pan, id);
      if (params.offset > 0) howl.seek(source.lead + params.offset, id);
      if (needsSetup) howl.play(id);
      const voice: Playing = { howl, source, stream: source.stream, bus: params.bus };
      playing.set(id, voice);
      tap(id, voice);
      if (suspended && source.stream) {
        howl.pause(id);
        pausedStreams.add(id);
      }
      return id;
    },

    stop(handle, fadeMs) {
      const voice = playing.get(handle);
      if (!voice) return;
      const finish = () => {
        if (!playing.has(handle)) return;
        playing.delete(handle);
        pausedStreams.delete(handle);
        voice.howl.stop(handle);
        emit({ type: 'end', handle });
      };
      if (fadeMs <= 0 || suspended) {
        finish();
        return;
      }
      voice.howl.fade(voice.howl.volume(handle) as number, 0, fadeMs, handle);
      voice.howl.once('fade', finish, handle);
      // Belt and braces: Howler skips the 'fade' event when the sound ended meanwhile.
      setTimeout(finish, fadeMs + 100);
    },

    setVolume(handle, volume, rampMs) {
      const voice = playing.get(handle);
      if (!voice) return;
      if (rampMs > 0 && !suspended) voice.howl.fade(voice.howl.volume(handle) as number, volume, rampMs, handle);
      else voice.howl.volume(volume, handle);
    },

    setPan(handle, pan) {
      const voice = playing.get(handle);
      if (!voice || voice.stream) return;
      voice.howl.stereo(pan, handle);
    },

    suspend() {
      suspended = true;
      for (const [handle, voice] of playing) {
        if (voice.stream && voice.howl.playing(handle)) {
          voice.howl.pause(handle);
          pausedStreams.add(handle);
        }
      }
      (Howler.ctx as AudioContext | undefined)?.suspend().catch(() => undefined);
    },

    resume() {
      suspended = false;
      (Howler.ctx as AudioContext | undefined)?.resume().then(checkUnlocked, () => undefined);
      for (const handle of pausedStreams) playing.get(handle)?.howl.play(handle);
      pausedStreams.clear();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    meter() {
      const ctxNow = Howler.ctx as AudioContext | undefined;
      if (!ctxNow || !Howler.masterGain) return null;
      metering = true;
      if (!analyser || analyser.context !== ctxNow) {
        analyser = ctxNow.createAnalyser();
        analyser.fftSize = 1024;
        analyserData = new Float32Array(analyser.fftSize);
        Howler.masterGain.connect(analyser);
      }
      const buses: Partial<Record<Bus, number>> = {};
      for (const [bus, a] of busAnalysers) buses[bus] = peak(a.node, a.data);
      return { master: analyser && analyserData ? peak(analyser, analyserData) : 0, buses };
    },
  } satisfies AudioBackend & { meter(): unknown };
}

/** Whether the output may play (Web Audio context running, or the HTML5 pool unlocked). */
export function isRunning(): boolean {
  const ctx = Howler.ctx as AudioContext | undefined;
  if (ctx) return ctx.state === 'running';
  // HTML5-only browsers: Howler marks the pool unlocked after the first gesture.
  return Boolean((Howler as unknown as { _audioUnlocked?: boolean })._audioUnlocked);
}
