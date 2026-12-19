/**
 * Wire mapping of the lobby messages (PROTOCOL §1.1, §2, §3): handshake, matchmaking, AI
 * start, reconnect, presence. The session (`src/net/session`) owns the socket and the flows;
 * every payload field name it sends or reads is built or parsed here.
 */
import type { OnlinePlayer, PresenceStatus } from '../session/types';
import type { AIDifficulty } from '../session/types';
import type { WireClientMessages, WireHandshakeAuth } from './wire';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function handshakeAuth(input: { token: string; userId: string; username: string; clientVersion: string }): WireHandshakeAuth {
  return { token: input.token, userId: input.userId, username: input.username, clientVersion: input.clientVersion };
}

export function joinGamePayload(userId: string, username: string): WireClientMessages['joinGame'] {
  return { userId, username };
}

export function startAIGamePayload(difficulty: AIDifficulty): WireClientMessages['startAIGame'] {
  return { difficulty };
}

/** `lastSeq` null: we hold nothing of the game yet, the reply carries a plain snapshot. */
export function attemptReconnectPayload(lastSeq: number | null): WireClientMessages['attemptReconnect'] {
  return lastSeq === null ? {} : { lastEventSeq: lastSeq };
}

export function authRefreshPayload(token: string): WireClientMessages['auth:refresh'] {
  return { token };
}

function presence(v: unknown): PresenceStatus | null {
  if (v === 'online') return 'online';
  if (v === 'searching') return 'searching';
  if (v === 'in_game') return 'inGame';
  return null;
}

/** `online_players_update` (a list, or `{ players }` from old builds). Malformed rows are skipped. */
export function readOnlinePlayers(raw: unknown, selfUserId: string | null): OnlinePlayer[] {
  const rows = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.players) ? raw.players : [];
  const players: OnlinePlayer[] = [];
  for (const row of rows) {
    if (!isObj(row) || typeof row.id !== 'string' || typeof row.username !== 'string') continue;
    const status = presence(row.status);
    if (!status) continue;
    players.push({
      userId: row.id,
      username: row.username,
      rank: typeof row.rank === 'number' && Number.isFinite(row.rank) ? row.rank : 0,
      status,
      isSelf: selfUserId !== null && row.id === selfUserId,
    });
  }
  return players;
}

/** `joinGameResponse`: the gameId when it is usable (PvP sends `{}`, B2), and the AI flag. */
export function readJoinResponse(raw: unknown): { joined: boolean; gameId: string | null; isAIGame: boolean } {
  if (!isObj(raw)) return { joined: false, gameId: null, isAIGame: false };
  return {
    joined: raw.status === 'joined',
    gameId: typeof raw.gameId === 'string' && raw.gameId ? raw.gameId : null,
    isAIGame: raw.isAIGame === true,
  };
}

/** `gameStarted` (PvP): the gameId string, or null. */
export function readGameStarted(raw: unknown): string | null {
  return typeof raw === 'string' && raw ? raw : null;
}

/** The gameId of a `gameState` / `reconnectedToGame` payload without mapping the rest. */
export function gameIdOf(raw: unknown, reconnect: boolean): string | null {
  const state = reconnect ? (isObj(raw) ? raw.gameState : null) : raw;
  if (!isObj(state)) return null;
  const id = state.gameId;
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
}

/** The state inside a `reconnectedToGame` payload. */
export function reconnectState(raw: unknown): unknown {
  return isObj(raw) ? raw.gameState : null;
}

/** `gameOver` flag of a raw `gameState` (to notice the end of a game no screen holds). */
export function isFinalState(raw: unknown): boolean {
  return isObj(raw) && raw.gameOver === true;
}
