# `src/net`: the game server connection (WP-NET)

Everything that talks to the game server goes through this folder. Screens, the match
controller and the board use only the types below. Only `src/net/protocol/` knows wire field
names. The contract is `mysteria-server/docs/PROTOCOL.md` (protocol v2) and
`docs/BACKEND-DESIGN.md` (handshake, auth, rate limits).

```
src/net/
  session/            GameSession: connection, lobby, matchmaking, AI games, reconnect, presence
  GameConnection.ts   one running match: MatchMessage stream in, Intent out (domain types)
  protocol/           wire types, wire⇄domain adapter, SocketGameConnection, golden logs
  MockGameConnection.ts, mock/   scripted / server-like connection and session for screens and tests
  rejections.ts       why an intent was refused: domain code + finer reason + English text
```

## The session (`src/net/session`, import from `src/net/session`)

One instance per signed-in user. `src/app/gameSession.ts` owns it. It is created on sign-in and
`close()`d on sign-out:

```ts
import { createGameSession } from '../net/session';
const session = createGameSession(getServices().auth, {
  getUsername: () => services.profile.getMyProfile().then((p) => p.username), // 1.x server only
});
```

The session reads only `auth.getSession()`, `auth.onSessionChange()` and `auth.refreshSession()`.
It never signs in or out itself. It connects as soon as there is a session (`autoConnect`,
default `true`).

| Member | What it does |
|---|---|
| `status$: ValueStream<SessionStatus>` | `{ connection, activity, problem, attempts, userId }`. Use `.get()` and `.subscribe(fn)`. |
| `onlinePlayers$: ValueStream<OnlinePlayer[]>` | The lobby list `{ userId, username, rank, status: 'online' \| 'searching' \| 'inGame', isSelf }`. It is pushed by the server. `refreshOnlinePlayers()` asks for it again, at most once per 5 s. |
| `findGame()` / `cancelSearch()` | PvP matchmaking. `findGame()` resolves when the game starts, is cancelled or fails. |
| `startAIGame('easy' \| 'medium' \| 'hard')` | An AI game. It gives up after 15 s. |
| `onGameStart((connection, snapshot, info) => …)` | Called for **every** game that starts: one you asked for, a return after reconnect or reload (`info.reason: 'reconnect'`), `resume`, or `unexpected`. Subscribe once at creation, before any request. The listener runs before the request's promise resolves. |
| `resumeGame()` | The match screen was closed mid-game (navigation). This returns a new `GameStart` for the running game: a fresh connection whose first message is a snapshot. It returns `null` when there is no running game. Use it as the fallback when no started game was handed over. |
| `attemptReconnect()` | Asks the server for a running game, e.g. after a page reload. The session already does this after every (re)connect, and the answer also arrives through `onGameStart`. |
| `surrender()` | Concedes the running game, also without a screen. While offline, it is sent on return. |
| `onRewards((rewards, gameId) => …)` | Every `rewardEarned`, including one recorded late (`rewards.delayed`) after the screen closed. |
| `connect()` | Reconnects after a terminal problem (see below), or retries early. |
| `close()` | Idempotent. Releases the socket, every timer and all listeners. Pending requests resolve `{ ok: false, error: { code: 'closed' } }`. |

**Results, not throws.** `findGame` and `startAIGame` resolve `{ ok: true, start }` or
`{ ok: false, error: { code, message } }`. `message` is English, plain text and ready for a
toast. Codes:

| Codes | Meaning |
|---|---|
| `notSignedIn`, `notConnected`, `closed` | No signed-in user, no connection, or the session was closed. |
| `busy` | Another request is still running. |
| `alreadyInGame` | Use `resumeGame()` or `surrender()`. |
| `cancelled` | The search was cancelled. |
| `timeout` | The request took too long. |
| `serverError` | The server failed the request. |
| `legalAcceptanceRequired` | Open the terms prompt. |
| `profileMissing` | The account is not complete. |
| `rateLimited` | Too many requests. |
| `versionRejected` | Reload the page. |
| `sessionReplaced` | The game was opened in another tab. |

No listener error and no server message can throw into React.

**Blocking states.** These are shown by `status$`: when `connection === 'closed'`, `problem` says why.
`SESSION_PROBLEM_MESSAGES[problem]` gives the English text.

| `problem` | Shell shows | Way out |
|---|---|---|
| `versionRejected` | "New version, reload" | Reload. The server sent CLIENT_OUTDATED or PROTOCOL_UNSUPPORTED. |
| `sessionReplaced` | "Opened in another tab or device" | `connect()` takes the session back. It never reconnects by itself. |
| `authFailed` | "Sign in again" | The token was refused even after a refresh. Sign in again. |
| `accountRequired` | "Finish your account" | The account is incomplete. Complete it, then call `connect()`. |
| `serverUnavailable` | Banner: "server waking up, wait about a minute" | None needed. The session keeps retrying. |
| `offline` | Banner: "you are offline" | None needed. It recovers by itself. |
| `noSession` | Sign-in screen | Sign in. |

Token rotation is automatic. A new token from `AuthService` goes to the server
(`auth:refresh`). An expired token is refreshed before reconnecting.

## A match (`GameConnection`)

`start.connection` is a `GameConnection`. Hand it to `new MatchController({ connection })`
(WP-MATCH). Its stream, `MatchMessage`:

| Message | Meaning |
|---|---|
| `snapshot` | A full board. `reason` is `join`, `reconnect` or `resync`. `intro` events come only for a fresh join. A page reload (nothing held yet) always starts from a snapshot, never a batch. A reconnect that holds events gets the missing ones as a normal `batch`. |
| `batch` | The events since the previous message plus the authoritative state after them. Sequence gaps are repaired before you see them: missing events are fetched (`resync`), otherwise a `snapshot{reason:'resync'}` follows. |
| `rejected` | `{ intentId?, code, reason, message }`. `code` is the domain `RejectionCode` (PROTOCOL §2.2, e.g. `NOT_ENOUGH_MANA`, `TIMEOUT`). `reason` is the finer net cause (`offline`, `stale`, …). `message` is English text. |
| `notice` | Information for this player, shown once. |
| `chat` | `{ sender, text, own }`. |
| `emote` | `{ side, emote }`. |
| `opponentConnection` | `disconnected` (with `secondsLeft`), `reconnected` or `abandoned`. |
| `connection` | Our own link: `reconnecting`, `connected`, `reconnectFailed` or `lost`. |
| `rewards` | The game's rewards. |

`send(intent)` checks locally (game over, not your turn, offline, stale ids) and answers
`rejected` at once. Otherwise each intent is matched to the server's reply by request id. A
silent server times out after 5 s with `TIMEOUT` and then resyncs. `requestResync(lastSeq?)`
answers with a batch starting at `lastSeq + 1` (overlap allowed) or with `snapshot{reason:'resync'}`.
`close()` ends the screen's hold on the game. The session keeps the game for `resumeGame()`.

## Without a server

- `MockGameConnection(script, { intents: 'validate', serverHints: true })` answers like the
  server. It refuses with the same codes and texts and adds `playable` / `targeting` hints.
  Helpers: `pushBatch`, `pushSnapshot`, `pushRejected`, `pushChat`, `pushEmote`, `pushNotice`,
  `pushRewards`, `pushOpponent`, `setLink`.
- `mock/MockGameSession` implements `GameSession` (search, AI start, resume, surrender). Use it
  for lobby screens and the gallery.

## Golden logs

`protocol/__fixtures__/golden-*.json` are wire logs recorded from the real server code by
`protocol/__fixtures__/record-golden.cjs` (it runs in-process: no network, no database).
`protocol/golden.test.ts` replays them through the session, the connection and
`MatchController`, and requires zero desyncs. To re-record:

```
node src/net/protocol/__fixtures__/record-golden.cjs <path to a mysteria-server checkout> src/net/protocol/__fixtures__
```
