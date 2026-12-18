/** Unsubscribe function returned by every `on`/`subscribe` in 2.0 code. */
export type Unsubscribe = () => void;

/**
 * Minimal typed pub/sub. `Events` maps an event name to its payload type.
 * Listeners run synchronously in subscription order; a throwing listener does not stop the others.
 */
export class Emitter<Events extends object> {
  private listeners = new Map<keyof Events, Set<(payload: never) => void>>();
  private anyListeners = new Set<(name: keyof Events, payload: Events[keyof Events]) => void>();

  on<K extends keyof Events>(name: K, listener: (payload: Events[K]) => void): Unsubscribe {
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    set.add(listener as (payload: never) => void);
    return () => {
      set.delete(listener as (payload: never) => void);
    };
  }

  /** Listens to every event (dev tools, recorders). */
  onAny(listener: (name: keyof Events, payload: Events[keyof Events]) => void): Unsubscribe {
    this.anyListeners.add(listener);
    return () => {
      this.anyListeners.delete(listener);
    };
  }

  emit<K extends keyof Events>(name: K, payload: Events[K]): void {
    const set = this.listeners.get(name);
    if (set) {
      for (const listener of [...set]) {
        try {
          (listener as (payload: Events[K]) => void)(payload);
        } catch (error) {
          console.error(`[emitter] listener for "${String(name)}" failed`, error);
        }
      }
    }
    for (const listener of [...this.anyListeners]) {
      try {
        listener(name, payload);
      } catch (error) {
        console.error('[emitter] any-listener failed', error);
      }
    }
  }

  listenerCount(name: keyof Events): number {
    return this.listeners.get(name)?.size ?? 0;
  }

  clear(): void {
    this.listeners.clear();
    this.anyListeners.clear();
  }
}
