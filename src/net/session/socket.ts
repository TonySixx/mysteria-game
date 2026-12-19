/**
 * The slice of a Socket.IO client socket the session uses, so tests can drive a fake one and
 * the real `socket.io-client` stays out of the entry chunk (it is imported on first connect).
 */
export interface SessionSocket {
  readonly connected: boolean;
  /** True while socket.io keeps (re)connecting by itself; false after a refused handshake. */
  readonly active: boolean;
  connect(): unknown;
  disconnect(): unknown;
  emit(event: string, ...args: unknown[]): unknown;
  on(event: string, handler: (...args: never[]) => void): unknown;
  off(event: string, handler?: (...args: never[]) => void): unknown;
}

export interface SessionSocketOptions {
  /**
   * Handshake data, asked for on EVERY (re)connect so it always carries a fresh access token
   * (SECURITY-AUDIT §4.8: `auth: cb => cb({ token, clientVersion })`).
   */
  auth: (callback: (data: object) => void) => void;
}

export type SocketFactory = (url: string, options: SessionSocketOptions) => SessionSocket | Promise<SessionSocket>;

/** Reconnection backoff of the real socket: 1 s doubling to 10 s, ±50 % jitter, forever. */
export const RECONNECTION = {
  reconnectionDelay: 1000,
  reconnectionDelayMax: 10_000,
  randomizationFactor: 0.5,
} as const;

/** `socket.io-client`, loaded lazily. */
export const socketIoFactory: SocketFactory = async (url, options) => {
  const { io } = await import('socket.io-client');
  return io(url, {
    auth: options.auth,
    autoConnect: false,
    // WebSocket first: the game server has no Socket.IO CORS setup, so cross-origin long
    // polling only works where the 2.0 server adds it (same transports as 1.x).
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    ...RECONNECTION,
    timeout: 20_000,
  }) as unknown as SessionSocket;
};
