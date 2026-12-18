/**
 * GameConnection over the real Socket.IO link. Part of the wire-aware module
 * (`src/net/protocol/`); the match layer only sees `GameConnection`.
 *
 * Takes a minimal socket interface instead of importing socket.io-client so it can be unit
 * tested and so the 2.0 session (WP-NET) decides how the socket is created and authenticated.
 */
import type { Unsubscribe } from '../../core/emitter';
import { log } from '../../core/log';
import type { Intent } from '../../domain/intents';
import type { GameSnapshot } from '../../domain/snapshot';
import type { GameConnection, MatchMessage } from '../GameConnection';
import { errorMessage, messagesFromGameState, rewardsFromWire } from './toDomain';
import { intentToWire } from './toWire';
import type { WireServerMessages } from './wire';

export interface WireSocket {
  emit(event: string, payload?: unknown): unknown;
  on(event: string, handler: (payload: never) => void): unknown;
  off(event: string, handler: (payload: never) => void): unknown;
  readonly connected?: boolean;
}

export interface SocketGameConnectionOptions {
  /** Latest snapshot the player sees (index mapping for intents). */
  getSnapshot: () => GameSnapshot;
  /** Last event seq the client holds (director's authoritative seq). */
  getLastSeq: () => number;
}

type Handler<K extends keyof WireServerMessages> = (payload: WireServerMessages[K]) => void;

export class SocketGameConnection implements GameConnection {
  private listeners = new Set<(message: MatchMessage) => void>();
  private handlers: Array<[string, (payload: never) => void]> = [];

  constructor(
    private readonly socket: WireSocket,
    private readonly opts: SocketGameConnectionOptions,
  ) {
    this.listen('gameState', (state) => this.emitAll(messagesFromGameState(state, this.opts.getLastSeq())));
    this.listen('reconnectedToGame', (data) => this.emitAll(messagesFromGameState(data.gameState, this.opts.getLastSeq(), true)));
    this.listen('error', (err) => this.emitAll([{ type: 'rejected', message: errorMessage(err) }]));
    this.listen('chatMessage', (msg) => {
      const own = msg.sender === this.opts.getSnapshot().players.self.username;
      this.emitAll([{ type: 'chat', sender: msg.sender, text: msg.message, own, timestamp: msg.timestamp }]);
    });
    this.listen('opponentDisconnected', (data) =>
      this.emitAll([{ type: 'opponentConnection', status: 'disconnected', secondsLeft: data.remainingTime }]),
    );
    this.listen('opponentReconnected', () => this.emitAll([{ type: 'opponentConnection', status: 'reconnected' }]));
    this.listen('gameOver', () => this.emitAll([{ type: 'opponentConnection', status: 'abandoned' }]));
    this.listen('reconnectFailed', () => this.emitAll([{ type: 'connection', status: 'reconnectFailed' }]));
    this.listen('rewardEarned', (raw) => this.emitAll([{ type: 'rewards', rewards: rewardsFromWire(raw) }]));
  }

  subscribe(listener: (message: MatchMessage) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  send(intent: Intent): void {
    const command = intentToWire(intent, this.opts.getSnapshot());
    if (!command) {
      this.emitAll([{ type: 'rejected', message: 'That card or unit is no longer there.', intentId: intent.intentId }]);
      return;
    }
    if (command.payload === undefined) this.socket.emit(command.name);
    else this.socket.emit(command.name, command.payload);
  }

  requestResync(lastSeq: number): void {
    this.socket.emit('resync', { lastEventSeq: lastSeq });
  }

  /** After the socket itself reconnected: ask to rejoin the game with what we have. */
  attemptReconnect(): void {
    this.socket.emit('attemptReconnect', { lastEventSeq: this.opts.getLastSeq() });
  }

  close(): void {
    for (const [event, handler] of this.handlers) this.socket.off(event, handler);
    this.handlers = [];
    this.listeners.clear();
  }

  private listen<K extends keyof WireServerMessages>(event: K, handler: Handler<K>): void {
    const wrapped = (payload: never) => {
      try {
        handler(payload as WireServerMessages[K]);
      } catch (err) {
        log.warn('net', `failed to read "${event}"`, err);
      }
    };
    this.socket.on(event, wrapped);
    this.handlers.push([event, wrapped]);
  }

  private emitAll(messages: MatchMessage[]): void {
    for (const message of messages) for (const listener of [...this.listeners]) listener(message);
  }
}
