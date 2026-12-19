/**
 * Fakes for the net tests: a manual clock implementing `Timers`, a recording `GameLink`, and a
 * scriptable Socket.IO socket for the session. Test-only.
 */
import type { GameLink } from '../protocol/SocketGameConnection';
import type { WireClientMessageName } from '../protocol/wire';
import type { SessionSocket, SessionSocketOptions } from '../session/socket';
import type { Timers } from '../timers';

export class FakeClock implements Timers {
  private time = 1_000_000;
  private nextId = 1;
  private tasks = new Map<number, { at: number; fn: () => void }>();

  readonly setTimeout = (fn: () => void, ms: number): unknown => {
    const id = this.nextId++;
    this.tasks.set(id, { at: this.time + Math.max(0, ms), fn });
    return id;
  };

  readonly clearTimeout = (handle: unknown): void => {
    this.tasks.delete(handle as number);
  };

  readonly now = (): number => this.time;

  /** Runs every task due within `ms`, in time order (tasks may schedule more). */
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void }] | null = null;
      for (const entry of this.tasks) if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
      if (!next) break;
      this.tasks.delete(next[0]);
      this.time = next[1].at;
      next[1].fn();
    }
    this.time = end;
  }

  get pending(): number {
    return this.tasks.size;
  }
}

export class FakeLink implements GameLink {
  connected = true;
  readonly sent: Array<{ name: WireClientMessageName; payload: unknown }> = [];

  emit(name: WireClientMessageName, payload: unknown): boolean {
    if (!this.connected) return false;
    this.sent.push({ name, payload });
    return true;
  }

  names(): string[] {
    return this.sent.map((m) => m.name);
  }

  last(name: WireClientMessageName): unknown {
    for (let i = this.sent.length - 1; i >= 0; i--) if (this.sent[i].name === name) return this.sent[i].payload;
    return undefined;
  }
}

type Handler = (...args: never[]) => void;

/** A Socket.IO client socket the test drives: `serverEmit` delivers, `emitted` records. */
export class FakeSocket implements SessionSocket {
  connected = false;
  active = false;
  readonly emitted: Array<{ event: string; payload: unknown; ack?: (reply: unknown) => void }> = [];
  readonly handshakes: object[] = [];
  connectCalls = 0;
  disconnectCalls = 0;
  /** What the next `connect()` does: succeed, fail like a transport error, or refuse the handshake. */
  nextConnect: 'ok' | 'transportError' | { refuse: string; data?: object } | 'manual' = 'ok';
  private handlers = new Map<string, Set<Handler>>();

  constructor(private readonly options: SessionSocketOptions) {}

  connect(): void {
    this.connectCalls += 1;
    this.active = true;
    const outcome = this.nextConnect;
    if (outcome === 'manual') return;
    this.options.auth((data) => {
      this.handshakes.push(data);
      if (outcome === 'ok') this.acceptConnect();
      else if (outcome === 'transportError') this.fire('connect_error', new Error('xhr poll error'));
      else {
        this.active = false;
        const err = new Error(outcome.refuse) as Error & { data?: object };
        if (outcome.data) err.data = outcome.data;
        this.fire('connect_error', err);
      }
    });
  }

  /** Completes a pending connect. */
  acceptConnect(): void {
    this.connected = true;
    this.active = true;
    this.fire('connect');
  }

  disconnect(): void {
    this.disconnectCalls += 1;
    const was = this.connected;
    this.connected = false;
    this.active = false;
    if (was) this.fire('disconnect', 'io client disconnect');
  }

  /** The server or network dropped us (`transport close`: socket.io retries by itself). */
  drop(reason = 'transport close'): void {
    this.connected = false;
    this.active = reason !== 'io server disconnect';
    this.fire('disconnect', reason);
  }

  emit(event: string, ...args: unknown[]): void {
    const last = args[args.length - 1];
    const ack = typeof last === 'function' ? (last as (reply: unknown) => void) : undefined;
    this.emitted.push({ event, payload: ack && args.length === 1 ? undefined : args[0], ...(ack ? { ack } : {}) });
  }

  /** Answers the last `event` sent with an acknowledgement callback. */
  ack(event: string, reply: unknown): void {
    for (let i = this.emitted.length - 1; i >= 0; i--) {
      const sent = this.emitted[i];
      if (sent.event === event && sent.ack) {
        sent.ack(reply);
        return;
      }
    }
    throw new Error(`no acknowledgeable ${event} was sent`);
  }

  on(event: string, handler: Handler): void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
  }

  off(event: string, handler?: Handler): void {
    if (!handler) this.handlers.delete(event);
    else this.handlers.get(event)?.delete(handler);
  }

  /** A server → client message. */
  serverEmit(event: string, payload?: unknown): void {
    this.fire(event, payload);
  }

  sentNames(): string[] {
    return this.emitted.map((e) => e.event);
  }

  sentOf(event: string): unknown[] {
    return this.emitted.filter((e) => e.event === event).map((e) => e.payload);
  }

  private fire(event: string, ...args: unknown[]): void {
    for (const handler of [...(this.handlers.get(event) ?? [])]) (handler as (...a: unknown[]) => void)(...args);
  }
}
