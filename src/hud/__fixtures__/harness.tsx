import { act, render } from '@testing-library/react';
import { vi } from 'vitest';
import type { Unsubscribe } from '../../core/emitter';
import type { Intent } from '../../domain/intents';
import { createHero, createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import { MatchController } from '../../match/MatchController';
import type { MatchState } from '../../match/store/matchStore';
import type { GameConnection, MatchMessage } from '../../net/GameConnection';
import type { HudActions, HudInfo } from '../hudContext';
import { MatchHud } from '../MatchHud';
import type { AnchorProjector } from '../projection/projector';

/** A connection the test plays the server on. */
export class FakeConnection implements GameConnection {
  readonly sent: Intent[] = [];
  closed = false;
  private listeners = new Set<(m: MatchMessage) => void>();
  subscribe(listener: (m: MatchMessage) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(message: MatchMessage): void {
    for (const l of [...this.listeners]) l(message);
  }
  send(intent: Intent): void {
    this.sent.push(intent);
  }
  requestResync(): void {}
  close(): void {
    this.closed = true;
  }
}

export function snapshot(partial: Partial<GameSnapshot> = {}): GameSnapshot {
  return createSnapshot({
    gameId: 'test-game',
    turn: 5,
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ image: 'mage', health: 20 }) }),
      opponent: createPlayer('opponent', { username: 'Thorne', hero: createHero({ image: 'seer', health: 18 }) }),
    },
    ...partial,
  });
}

export const everywhere: AnchorProjector = {
  project(_key, out) {
    out.x = 400;
    out.y = 300;
    return true;
  },
};

export function fakeActions(overrides: Partial<HudActions> = {}): HudActions {
  return {
    leave: vi.fn(),
    ...overrides,
  };
}

export function fakeInfo(overrides: Partial<HudInfo> = {}): HudInfo {
  return { isAIGame: false, ...overrides };
}

/** Intents the HUD sent of one type. */
export function sentOf<T extends Intent['type']>(conn: FakeConnection, type: T): Extract<Intent, { type: T }>[] {
  return conn.sent.filter((i): i is Extract<Intent, { type: T }> => i.type === type);
}

export interface Harness {
  controller: MatchController;
  conn: FakeConnection;
  actions: HudActions;
  info: HudInfo;
  /** Plays a server message and lets the controller present it. */
  server(message: MatchMessage): void;
  /** Writes the store directly (states that need no server round trip). */
  set(patch: Partial<MatchState>): void;
  rerender(info?: Partial<HudInfo>): void;
}

export function renderHud(opts: { snapshot?: GameSnapshot; actions?: Partial<HudActions>; info?: Partial<HudInfo> } = {}): Harness {
  const conn = new FakeConnection();
  const controller = new MatchController({ connection: conn, initial: opts.snapshot ?? snapshot(), fallbackTicker: false });
  const actions = fakeActions(opts.actions);
  let info = fakeInfo(opts.info);
  const view = render(<MatchHud controller={controller} actions={actions} info={info} projector={everywhere} />);
  const harness: Harness = {
    controller,
    conn,
    actions,
    get info() {
      return info;
    },
    server(message) {
      act(() => {
        conn.emit(message);
        controller.tick(0.016);
      });
    },
    set(patch) {
      act(() => controller.store.setState(patch));
    },
    rerender(next = {}) {
      info = { ...info, ...next };
      view.rerender(<MatchHud controller={controller} actions={actions} info={info} projector={everywhere} />);
    },
  };
  return harness;
}
