import type { Unsubscribe } from '../../core/emitter';
import { log } from '../../core/log';

/**
 * A current value plus change notifications. `get` and `subscribe` are stable bound functions,
 * so React can use them directly: `useSyncExternalStore(stream.subscribe, stream.get)`.
 * `subscribe` does not call the listener with the current value (read it with `get`).
 */
export interface ValueStream<T> {
  readonly get: () => T;
  readonly subscribe: (listener: (value: T) => void) => Unsubscribe;
}

/** The writable side, kept inside the session. */
export class WritableValueStream<T> implements ValueStream<T> {
  private value: T;
  private listeners = new Set<(value: T) => void>();

  constructor(
    initial: T,
    private readonly equals: (a: T, b: T) => boolean = Object.is,
  ) {
    this.value = initial;
  }

  readonly get = (): T => this.value;

  readonly subscribe = (listener: (value: T) => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: T): void {
    if (this.equals(this.value, next)) return;
    this.value = next;
    for (const listener of [...this.listeners]) {
      try {
        listener(next);
      } catch (err) {
        log.error('net', 'stream listener failed', err);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
