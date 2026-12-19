import type { Unsubscribe } from '../../core/emitter';
import type { Intent } from '../../domain/intents';
import type { GameConnection, MatchMessage } from '../../net/GameConnection';

/** A connection the HUD gallery drives by hand: `emit` plays the server, `sent` records intents. */
export class GalleryConnection implements GameConnection {
  readonly sent: Intent[] = [];
  onIntent: ((intent: Intent) => void) | null = null;
  /** Runs once, when the first listener (the match controller) subscribes. */
  onFirstSubscribe: (() => void) | null = null;
  private listeners = new Set<(message: MatchMessage) => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];

  subscribe(listener: (message: MatchMessage) => void): Unsubscribe {
    this.listeners.add(listener);
    const first = this.onFirstSubscribe;
    this.onFirstSubscribe = null;
    if (first) queueMicrotask(first);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(message: MatchMessage): void {
    for (const listener of [...this.listeners]) listener(message);
  }

  /** Emits after `ms` (cleared on close). */
  later(ms: number, message: MatchMessage | (() => void)): void {
    this.timers.push(setTimeout(() => (typeof message === 'function' ? message() : this.emit(message)), ms));
  }

  send(intent: Intent): void {
    this.sent.push(intent);
    this.onIntent?.(intent);
  }

  requestResync(): void {}

  close(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
