/** Public entry of the game session (lobby, matchmaking, AI games, reconnect, presence). */
export { createGameSession, type GameSessionOptions, type SessionAuth, type SessionEnvironment } from './createGameSession';
export { CLIENT_VERSION } from './version';
export type { SessionSocket, SocketFactory } from './socket';
export type { ValueStream } from './valueStream';
export type * from './types';
export { SESSION_PROBLEM_MESSAGES } from './types';
