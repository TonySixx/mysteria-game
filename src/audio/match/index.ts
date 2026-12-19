import { audio } from '../index';
import { MatchAudio, type MatchAudioOptions, type MatchAudioSource } from './MatchAudio';

export { MatchAudio, type MatchAudioOptions, type MatchAudioSink, type MatchAudioSource } from './MatchAudio';
export { AudioTimeline, type TimelineLogEntry } from './timeline';
export { setPanResolver, type PanResolver, PAN_WIDTH, panForX } from './pan';
export { VOICE_LINE_SECONDS, HERO_VOICE, HERO_POWER_SOUND } from './sounds';

export interface BindMatchAudioOptions extends MatchAudioOptions {
  /**
   * Switch the app to the `match` audio scene (match music + ambience bed, match pack). Default
   * true; with false only the match pack is loaded (sounds without music).
   */
  scene?: boolean;
}

const bound = new Set<MatchAudio>();
const listeners = new Set<() => void>();

/** The most recently bound match (dev panel). */
export function activeMatchAudio(): MatchAudio | null {
  let last: MatchAudio | null = null;
  for (const m of bound) last = m;
  return last;
}

/** Notifies when a match binding starts or ends (dev panel). */
export function onMatchAudioChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Gives a match its sound: every director cue, the player's own input feedback, chat, the
 * opponent's connection and the low-health heartbeat. Call once per match controller (the
 * match screen via `useMatchAudio`, the dev playground per session); the returned function
 * unbinds (idempotent). Passing null is allowed and binds nothing.
 */
export function bindMatchAudio(controller: MatchAudioSource | null | undefined, opts: BindMatchAudioOptions = {}): () => void {
  if (!controller) return () => undefined;
  const service = audio();
  if (opts.scene === false) void service.loadPack('match');
  else service.setScene('match');
  // The post-game reward sounds (meta.gold, meta.challenge) live in the menu pack; it is normally
  // still loaded from the menus, this covers a match opened directly (playground, reconnect).
  void service.loadPack('menu');

  const matchAudio = new MatchAudio(controller, opts);
  bound.add(matchAudio);
  for (const listener of listeners) listener();

  // Cues arrive inside the render loop's controller.tick(); resolving them in a microtask right
  // after it lets this frame's sounds start in this frame. The frame loop covers sounds that are
  // due later (pre-rolled impacts, travel loops).
  let queued = false;
  const flush = () => {
    queued = false;
    matchAudio.update();
  };
  const offCues = controller.cues.onAny(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(flush);
  });
  let raf = 0;
  const hasRaf = typeof requestAnimationFrame === 'function';
  const frame = () => {
    matchAudio.update();
    raf = requestAnimationFrame(frame);
  };
  if (hasRaf) raf = requestAnimationFrame(frame);

  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (hasRaf) cancelAnimationFrame(raf);
    offCues();
    matchAudio.dispose();
    bound.delete(matchAudio);
    for (const listener of listeners) listener();
  };
}
