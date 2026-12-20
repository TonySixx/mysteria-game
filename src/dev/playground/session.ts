import type { MatchController } from '../../match/MatchController';
import { createMatchController } from '../../match/react/createMatch';
import { MockGameConnection } from '../../net/MockGameConnection';
import type { MatchScript } from '../scripts/scriptBuilder';

export interface Session {
  connection: MockGameConnection;
  controller: MatchController;
}

/**
 * One playground session (mock connection + controller), created on the first acquire and
 * released a microtask after the last release. StrictMode's mount → unmount → mount therefore
 * keeps ONE live session instead of starting a disposed one or leaking a second (review L7).
 * The constructor has no side effects, so React may build and drop holders freely.
 */
export class SessionHolder {
  private session: Session | null = null;
  private refs = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    readonly script: MatchScript,
    readonly delayScale: number,
  ) {}

  readonly get = (): Session | null => this.session;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  acquire(): void {
    this.refs += 1;
    if (this.session) return;
    // Let the final attack, slow motion and hero defeat finish before resetting the board.
    const connection = new MockGameConnection(this.script, {
      loop: true, delayScale: this.delayScale,
      ...(this.script.id.startsWith('end-') && { loopPauseMs: 12000 }),
    });
    // Effect timings injected (WP-MATCH createMatchController).
    const controller = createMatchController({ connection });
    controller.retain();
    this.session = { connection, controller };
    connection.start();
    this.listeners.forEach((l) => l());
  }

  release(): void {
    this.refs -= 1;
    queueMicrotask(() => {
      if (this.refs > 0 || !this.session) return;
      // The holder is the controller's one host (retain/release, as useMatchController does): it disposes itself.
      this.session.controller.release();
      this.session = null;
      this.listeners.forEach((l) => l());
    });
  }
}
