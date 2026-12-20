import { log } from '../core/log';
import { useSettings, type Settings } from '../settings/settingsStore';
import { AudioManager, type AudioBackend } from './AudioManager';
import { getSound, isPackLoaded, loadPack, packOf, soundsOfPack } from './registry';
import type { PackName, SoundId } from './soundIds';
import type { BusVolumes, PlayOptions } from './types';

export type { SoundId, PackName } from './soundIds';
export type { PlayOptions, Bus } from './types';

/**
 * Which music, ambience bed and sound packs a screen wants. Screens call `setScene` (or the
 * `useAudioScene` hook); music and beds crossfade, packs load lazily.
 */
export type AudioScene = 'menu' | 'match' | 'store' | 'silent';

/**
 * No screen plays an ambience bed: the owner asked (2026-12-20) that only the music plays in the
 * background. The beds (`amb.menu`, `amb.match`) stay in their packs, unused and never loaded.
 */
const SCENES: Readonly<Record<AudioScene, { music: SoundId | null; ambience: SoundId | null; packs: readonly PackName[] }>> = {
  menu: { music: 'music.menu', ambience: null, packs: ['ui', 'menu', 'music'] },
  match: { music: 'music.match', ambience: null, packs: ['ui', 'match', 'music'] },
  store: { music: 'music.menu', ambience: null, packs: ['ui', 'menu', 'store', 'music'] },
  silent: { music: null, ambience: null, packs: ['ui'] },
};

/** Settings has no ambience slider yet (WP-UI); until it does the bed follows this level. */
const DEFAULT_AMBIENCE_VOLUME = 0.8;

export function busVolumes(volume: Settings['volume']): BusVolumes {
  const v = volume as Settings['volume'] & { ambience?: number };
  return { master: v.master, music: v.music, sfx: v.sfx, voice: v.voice, ui: v.ui, ambience: v.ambience ?? DEFAULT_AMBIENCE_VOLUME };
}

function canPlayAudio(): boolean {
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return false;
  const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return Boolean(w.AudioContext ?? w.webkitAudioContext) || typeof Audio !== 'undefined';
}

/**
 * The app-wide audio entry point. Importing it is cheap: howler and every sound pack load
 * lazily (howler ~10 KB gzip on boot, packs when a screen needs them). Calls made before the
 * backend is ready are handled sensibly: one-shots are dropped (they could not be heard before
 * the first gesture anyway), scene/music/pack requests are kept and applied once ready.
 */
export class AudioService {
  private managerInstance: AudioManager | null = null;
  private booting: Promise<AudioManager | null> | null = null;
  private scene: AudioScene | null = null;
  private readonly wantedPacks = new Set<PackName>(['ui']);
  private readonly preparedScenes = new Set<AudioScene>();
  private readonly readyListeners = new Set<(manager: AudioManager) => void>();
  private detach: Array<() => void> = [];

  /** Starts loading the backend and the UI pack (idempotent). */
  boot(): Promise<AudioManager | null> {
    if (this.booting) return this.booting;
    if (!canPlayAudio()) {
      this.booting = Promise.resolve(null);
      return this.booting;
    }
    this.booting = import('./howlerBackend')
      .then(({ createHowlerBackend }) => this.attach(createHowlerBackend()))
      .catch((error: unknown) => {
        log.warn('audio', 'audio backend failed to load; the game stays silent', error);
        return null;
      });
    return this.booting;
  }

  /**
   * Attaches a backend (the app uses howler via `boot`; tests and tools may inject their own).
   * Applies the queued scene and packs.
   */
  attach(backend: AudioBackend, opts: { now?: () => number; random?: () => number } = {}): AudioManager {
    for (const fn of this.detach) fn();
    this.detach = [];
    this.managerInstance?.dispose();
    const settings = useSettings.getState();
    const manager = new AudioManager(backend, getSound, busVolumes(settings.volume), opts);
    manager.setVolumes(busVolumes(settings.volume), settings.muted);
    this.detach.push(useSettings.subscribe((s) => manager.setVolumes(busVolumes(s.volume), s.muted)));
    if (typeof document !== 'undefined') {
      const onVisibility = () => manager.setHidden(document.visibilityState === 'hidden');
      document.addEventListener('visibilitychange', onVisibility);
      this.detach.push(() => document.removeEventListener('visibilitychange', onVisibility));
      onVisibility();
    }
    this.managerInstance = manager;
    if (!this.booting) this.booting = Promise.resolve(manager);
    for (const pack of this.wantedPacks) void this.loadPack(pack);
    if (this.scene) this.applyScene(this.scene);
    for (const scene of this.preparedScenes) this.prefetchScene(scene);
    for (const listener of this.readyListeners) listener(manager);
    this.readyListeners.clear();
    if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __mysteriaAudio?: AudioService }).__mysteriaAudio = this;
    return manager;
  }

  /** The mixer once ready (dev panel, match binding); null before. */
  get manager(): AudioManager | null {
    return this.managerInstance;
  }

  /** Runs `fn` once the mixer exists (immediately when it already does). */
  whenReady(fn: (manager: AudioManager) => void): void {
    if (this.managerInstance) fn(this.managerInstance);
    else {
      this.readyListeners.add(fn);
      void this.boot();
    }
  }

  /** Plays a sound by id. Returns a handle for `stop`/`setPan`, or null when nothing plays. */
  play(id: SoundId, opts?: PlayOptions): number | null {
    const manager = this.managerInstance;
    if (!manager) {
      void this.boot();
      return null;
    }
    // A sound whose pack is still loading is skipped (never played late); the load starts now.
    if (!this.ensurePackFor(id)) return null;
    return manager.play(id, opts);
  }

  stop(handle: number | null | undefined, fadeMs = 0): void {
    if (handle !== null && handle !== undefined) this.managerInstance?.stop(handle, fadeMs);
  }

  startLoop(id: SoundId, opts?: PlayOptions): number | null {
    const manager = this.managerInstance;
    if (!manager) return null;
    if (!this.ensurePackFor(id)) return null;
    return manager.startLoop(id, opts);
  }

  stopLoop(handle: number | null | undefined, fadeMs = 250): void {
    if (handle !== null && handle !== undefined) this.managerInstance?.stopLoop(handle, fadeMs);
  }

  setPan(handle: number | null | undefined, pan: number): void {
    if (handle !== null && handle !== undefined) this.managerInstance?.setPan(handle, pan);
  }

  /** Switches music, ambience bed and packs for a screen (crossfades). */
  setScene(scene: AudioScene): void {
    this.scene = scene;
    for (const pack of SCENES[scene].packs) this.wantedPacks.add(pack);
    if (this.managerInstance) this.applyScene(scene);
    else void this.boot();
  }

  /**
   * Gets a screen ready without switching to it: loads its packs and starts fetching its music
   * and ambience bed. Call it ahead of need: `prepareScene('match')` when matchmaking starts,
   * `prepareScene('store')` when the store opens.
   */
  prepareScene(scene: AudioScene): void {
    this.preparedScenes.add(scene);
    for (const pack of SCENES[scene].packs) this.wantedPacks.add(pack);
    if (this.managerInstance) this.prefetchScene(scene);
    else void this.boot();
  }

  get currentScene(): AudioScene | null {
    return this.scene;
  }

  /**
   * Loads a pack and decodes its sounds. Call it ahead of need: the play screen when
   * matchmaking starts (`match`), the store when it opens (`store`).
   */
  loadPack(pack: PackName): Promise<void> {
    this.wantedPacks.add(pack);
    const manager = this.managerInstance;
    if (!manager) {
      void this.boot();
      return Promise.resolve();
    }
    return loadPack(pack).then((defs) => manager.preload(defs));
  }

  isPackReady(pack: PackName): boolean {
    const manager = this.managerInstance;
    if (!manager || !isPackLoaded(pack)) return false;
    const states = manager.loadStates(soundsOfPack(pack).filter((d) => !d.onDemand && !d.stream));
    return states.loading === 0 && states.idle === 0;
  }

  /** True when the sound is registered; otherwise starts loading its pack (unknown ids: true, the mixer reports them). */
  private ensurePackFor(id: string): boolean {
    if (getSound(id)) return true;
    const pack = packOf(id);
    if (!pack) return true;
    if (!isPackLoaded(pack)) void this.loadPack(pack);
    return false;
  }

  private prefetchScene(scene: AudioScene): void {
    const manager = this.managerInstance;
    if (!manager) return;
    const target = SCENES[scene];
    void Promise.all(target.packs.map((pack) => this.loadPack(pack))).then(() => {
      if (target.music) manager.prefetch(target.music);
      if (target.ambience) manager.prefetch(target.ambience);
    });
  }

  private applyScene(scene: AudioScene): void {
    const manager = this.managerInstance;
    if (!manager) return;
    const target = SCENES[scene];
    const packs = target.packs.map((pack) => this.loadPack(pack));
    // Music and beds start once their pack is registered (the definitions live in it).
    void Promise.all(packs).then(() => {
      if (this.scene !== scene) return;
      manager.playMusic(target.music);
      manager.playAmbience(target.ambience);
    });
  }
}

let service: AudioService | null = null;

/** The app-wide audio service (see {@link AudioService}). */
export function audio(): AudioService {
  if (!service) {
    service = new AudioService();
    void service.boot();
  }
  return service;
}
