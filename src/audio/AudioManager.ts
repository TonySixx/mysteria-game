import type { Bus, SoundDef } from './types';

/** What the manager needs from an audio library (howler in the app, a fake in tests). */
export interface AudioBackend {
  /** Starts playback; returns a handle or null when the sound could not be played. */
  play(url: string, opts: { volume: number; rate: number; loop: boolean }): number | null;
  stop(handle: number): void;
  setVolume(handle: number, volume: number): void;
  /** Called once per URL that should be ready before it is needed. */
  preload(url: string): void;
}

export interface Volumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  ui: number;
}

interface Playing {
  handle: number;
  def: SoundDef;
  baseVolume: number;
}

/**
 * Manifest-driven playback with variation groups, cooldowns, per-bus volumes and ducking.
 * Pure logic over an injected backend; `createAudio()` wires it to howler and the settings
 * store. Sounds are requested by id (`sfx.play` cues, UI events), never by file.
 */
export class AudioManager {
  private lastVariant = new Map<string, number>();
  private lastPlayed = new Map<string, number>();
  private playing = new Set<Playing>();
  private ducks = new Map<Bus, number>();
  private volumes: Volumes;
  private muted = false;

  constructor(
    private readonly backend: AudioBackend,
    private readonly lookup: (id: string) => SoundDef | undefined,
    volumes: Volumes,
    private readonly now: () => number = () => performance.now(),
    private readonly random: () => number = Math.random,
  ) {
    this.volumes = volumes;
  }

  play(id: string, opts: { volume?: number } = {}): number | null {
    const def = this.lookup(id);
    if (!def || def.variants.length === 0 || this.muted) return null;
    const t = this.now();
    const last = this.lastPlayed.get(id);
    if (def.cooldownMs && last !== undefined && t - last < def.cooldownMs) return null;
    this.lastPlayed.set(id, t);

    const index = this.pickVariant(def);
    const jitter = def.pitchJitter ? (this.random() * 2 - 1) * def.pitchJitter : 0;
    const baseVolume = (def.volume ?? 1) * (opts.volume ?? 1);
    const handle = this.backend.play(def.variants[index], { volume: this.effective(def.bus, baseVolume), rate: 1 + jitter, loop: Boolean(def.loop) });
    if (handle === null) return null;
    const entry = { handle, def, baseVolume };
    this.playing.add(entry);
    if (def.duck) for (const bus of def.duck.buses) this.ducks.set(bus, Math.min(this.ducks.get(bus) ?? 1, def.duck.to));
    this.applyVolumes();
    return handle;
  }

  /** The backend reports a sound ended (or the caller stops it). */
  ended(handle: number): void {
    for (const p of this.playing) {
      if (p.handle !== handle) continue;
      this.playing.delete(p);
      if (p.def.duck) this.recomputeDucks();
      this.applyVolumes();
      return;
    }
  }

  stop(handle: number): void {
    this.backend.stop(handle);
    this.ended(handle);
  }

  setVolumes(volumes: Volumes, muted: boolean): void {
    this.volumes = volumes;
    this.muted = muted;
    this.applyVolumes();
  }

  preload(defs: SoundDef[]): void {
    for (const def of defs) if (def.preload) def.variants.forEach((url) => this.backend.preload(url));
  }

  private pickVariant(def: SoundDef): number {
    if (def.variants.length === 1) return 0;
    const previous = this.lastVariant.get(def.id);
    let index = Math.floor(this.random() * def.variants.length);
    if (index === previous) index = (index + 1) % def.variants.length;
    this.lastVariant.set(def.id, index);
    return index;
  }

  private effective(bus: Bus, base: number): number {
    if (this.muted) return 0;
    return base * this.volumes.master * this.volumes[bus] * (this.ducks.get(bus) ?? 1);
  }

  private recomputeDucks(): void {
    this.ducks.clear();
    for (const p of this.playing) {
      if (!p.def.duck) continue;
      for (const bus of p.def.duck.buses) this.ducks.set(bus, Math.min(this.ducks.get(bus) ?? 1, p.def.duck.to));
    }
  }

  private applyVolumes(): void {
    for (const p of this.playing) this.backend.setVolume(p.handle, this.effective(p.def.bus, p.baseVolume));
  }
}
