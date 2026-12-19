/**
 * Wire mapping of the lobby messages (PROTOCOL §1.1, §2, §3): handshake, matchmaking, AI
 * start, reconnect, presence. The session (`src/net/session`) owns the socket and the flows;
 * every payload field name it sends or reads is built or parsed here.
 */
import type { AIDifficulty, OnlinePlayer, PresenceStatus } from '../session/types';
import { PROTOCOL_VERSION, type WireClientMessages, type WireHandshakeAuth } from './wire';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** §1.1: token, version and protocol only — never a user id or name (decision: identity from the token). */
export function handshakeAuth(input: { token: string; clientVersion: string }): WireHandshakeAuth {
  return { token: input.token, clientVersion: input.clientVersion, protocolVersion: PROTOCOL_VERSION };
}

export function joinGamePayload(): WireClientMessages['joinGame'] {
  return {};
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
    const player = playerRow(row, selfUserId);
    if (player) players.push(player);
  }
  return players;
}

/**
 * `online_players_delta { changed, removed }` (v2, §3.2) applied to the current list: `changed`
 * upserted by id (a new player is appended), then `removed` deleted. Unreadable rows are skipped.
 */
export function applyOnlinePlayersDelta(current: readonly OnlinePlayer[], raw: unknown, selfUserId: string | null): OnlinePlayer[] {
  if (!isObj(raw)) return [...current];
  const next = [...current];
  for (const row of Array.isArray(raw.changed) ? raw.changed : []) {
    const player = playerRow(row, selfUserId);
    if (!player) continue;
    const index = next.findIndex((p) => p.userId === player.userId);
    if (index === -1) next.push(player);
    else next[index] = player;
  }
  const removed = new Set((Array.isArray(raw.removed) ? raw.removed : []).filter((id): id is string => typeof id === 'string'));
  return removed.size > 0 ? next.filter((p) => !removed.has(p.userId)) : next;
}

function playerRow(row: unknown, selfUserId: string | null): OnlinePlayer | null {
  if (!isObj(row) || typeof row.id !== 'string' || typeof row.username !== 'string') return null;
  const status = presence(row.status);
  if (!status) return null;
  return {
    userId: row.id,
    username: row.username,
    rank: typeof row.rank === 'number' && Number.isFinite(row.rank) ? row.rank : 0,
    status,
    isSelf: selfUserId !== null && row.id === selfUserId,
  };
}

export interface JoinResponse {
  joined: boolean;
  /** Queued, waiting for an opponent (protocol 2). */
  waiting: boolean;
  /** Usable gameId (PvP sends `{}` in b2c036a, B2). */
  gameId: string | null;
  isAIGame: boolean;
  /** Agreed refusal (`status: 'error'`): the server's code and text. */
  error: { code: string; message: string | null } | null;
}

/** `joinGameResponse`: joined (with the gameId when usable), or a refusal. */
export function readJoinResponse(raw: unknown): JoinResponse {
  if (!isObj(raw)) return { joined: false, waiting: false, gameId: null, isAIGame: false, error: null };
  return {
    joined: raw.status === 'joined',
    waiting: raw.status === 'waiting',
    gameId: typeof raw.gameId === 'string' && raw.gameId ? raw.gameId : null,
    isAIGame: raw.isAIGame === true,
    error:
      raw.status === 'error'
        ? { code: typeof raw.code === 'string' ? raw.code : 'server_error', message: typeof raw.message === 'string' && raw.message.trim() ? raw.message.trim() : null }
        : null,
  };
}

/** AI flag and difficulty named by the view (agreed contract), else null. */
export function aiInfoOf(state: unknown): { isAIGame: boolean | null; difficulty: AIDifficulty | null } {
  if (!isObj(state)) return { isAIGame: null, difficulty: null };
  const d = state.aiDifficulty;
  const difficulty = d === 'easy' || d === 'medium' || d === 'hard' ? d : null;
  const isAIGame = typeof state.isAIGame === 'boolean' ? state.isAIGame : difficulty ? true : null;
  return { isAIGame, difficulty };
}

/** A refused handshake (`connect_error`): the server's `err.data` code, if any (meta contract). */
export type HandshakeRefusal =
  | { kind: 'version'; minVersion: string | null }
  | { kind: 'token' }
  | { kind: 'account' }
  | { kind: 'unavailable' }
  /** `SERVER_BUSY` (flooded: only players with a running game get in) or `RATE_LIMITED`. */
  | { kind: 'busy' }
  | { kind: 'unknown'; message: string };

export function readConnectError(err: unknown): HandshakeRefusal {
  const e = isObj(err) || err instanceof Error ? (err as unknown as Obj) : {};
  const data = isObj(e.data) ? e.data : {};
  const code = typeof data.code === 'string' ? data.code : null;
  switch (code) {
    case 'CLIENT_OUTDATED':
    case 'PROTOCOL_UNSUPPORTED':
      return { kind: 'version', minVersion: typeof data.minVersion === 'string' ? data.minVersion : null };
    case 'AUTH_TOKEN_MISSING':
    case 'AUTH_TOKEN_INVALID':
    case 'AUTH_TOKEN_EXPIRED':
      return { kind: 'token' };
    case 'AUTH_ACCOUNT_REQUIRED':
      return { kind: 'account' };
    case 'AUTH_UNAVAILABLE':
      return { kind: 'unavailable' };
    case 'SERVER_BUSY':
    case 'RATE_LIMITED':
      return { kind: 'busy' };
  }
  const message = typeof e.message === 'string' ? e.message : '';
  // b2c036a: plain (Czech) texts; a version gate without codes says "version" / "reload".
  if (/version|outdated|reload/i.test(message)) return { kind: 'version', minVersion: null };
  return { kind: 'unknown', message };
}

/** The ack (or `auth:refreshed` event) of `auth:refresh`: accepted, or the refusal code. */
export function readAuthRefreshAck(raw: unknown): { ok: boolean; code: string | null } {
  if (!isObj(raw)) return { ok: false, code: null };
  return { ok: raw.ok === true, code: typeof raw.code === 'string' ? raw.code : null };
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

/** `eventSeq` of a raw `gameState` (-1 when missing). */
export function wireSeq(raw: unknown): number {
  return isObj(raw) && typeof raw.eventSeq === 'number' && Number.isFinite(raw.eventSeq) ? raw.eventSeq : -1;
}

/** `gameOver` flag of a raw `gameState` (to notice the end of a game no screen holds). */
export function isFinalState(raw: unknown): boolean {
  return isObj(raw) && raw.gameOver === true;
}
