/**
 * Shared helpers of the real-socket tests (`integration.test.ts`, `mockDiff.test.ts`) against
 * the local server started by `./it-server.cjs`: locally signed test tokens, sessions, polling.
 *   MYSTERIA_IT_URL     e.g. http://localhost:3213
 *   IT_JWT_SECRET       the made-up secret the server was started with (tokens are minted here)
 */
import { createHmac, randomUUID } from 'node:crypto';
import type { Session } from '../../../data/types';
import { createGameSession, type SessionAuth } from '../createGameSession';
import type { GameSession } from '../types';

export const IT_URL = process.env.MYSTERIA_IT_URL ?? '';
const SECRET = process.env.IT_JWT_SECRET ?? '';
const ISSUER = 'http://127.0.0.1:54321/auth/v1';
export const enabled = IT_URL !== '' && SECRET.length >= 32;

const b64 = (v: object | Buffer) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString('base64url');
export function mint(sub: string, expiresInSeconds = 3600): string {
  const now = Math.floor(Date.now() / 1000);
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', iss: ISSUER, iat: now, exp: now + expiresInSeconds })}`;
  return `${head}.${b64(createHmac('sha256', SECRET).update(head).digest())}`;
}

/**
 * A user id the integration server gives hero `index` (0..5 in the server's
 * `game/ai/heroes` order, with its tuned deck); any other id plays the Warrior.
 */
export function heroUser(index: number): string {
  return `0000000${index}${randomUUID().slice(8)}`;
}

export class TestAuth implements SessionAuth {
  refreshes = 0;
  constructor(
    readonly userId: string,
    private token = mint(userId),
  ) {}
  getSession = () => Promise.resolve({ userId: this.userId, accessToken: this.token, username: null } as Session);
  onSessionChange = () => () => undefined;
  refreshSession = () => {
    this.refreshes += 1;
    this.token = mint(this.userId);
    return this.getSession();
  };
}

export const until = async (what: string, check: () => boolean, ms = 10_000) => {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

const sessions: GameSession[] = [];
/** A real session against the integration server (closed by `closeAll`). */
export function open(auth: SessionAuth): GameSession {
  const s = createGameSession(auth, { serverUrl: IT_URL, environment: null });
  sessions.push(s);
  return s;
}
export function closeAll(): void {
  for (const s of sessions.splice(0)) s.close();
}
