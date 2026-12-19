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
const session = createGameSession(getServices().auth);
```

The session reads only `auth.getSession()`, `auth.onSessionChange()` and `auth.refreshSession()`.
It never signs in or out itself. It connects as soon as there is a session (`autoConnect`,
default `true`). The handshake carries only `{ token, clientVersion, protocolVersion: 2 }`
(PROTOCOL §1.1): no user id or name ever leaves the client; the server takes both from the
token. `clientVersion` is `package.json`'s `version`; the release server refuses anything below
its `MIN_CLIENT_VERSION` (2.0.0, pinned by `session/version.test.ts`). The `getUsername` option
is ignored (deprecated).

| Member | What it does |
|---|---|
| `status$: ValueStream<SessionStatus>` | `{ connection, activity, problem, attempts, userId }`. Use `.get()` and `.subscribe(fn)`. |
| `onlinePlayers$: ValueStream<OnlinePlayer[]>` | The lobby list `{ userId, username, rank, status: 'online' \| 'searching' \| 'inGame', isSelf }`. The full list is asked for after every connect; the server then sends changes (`online_players_delta`). `refreshOnlinePlayers()` asks for the full list again, at most once per 5 s. |
| `findGame()` / `cancelSearch()` | PvP matchmaking. `findGame()` resolves when the game starts, is cancelled or fails. |
| `startAIGame('easy' \| 'medium' \| 'hard')` | An AI game. It gives up after 15 s. |
| `onGameStart((connection, snapshot, info) => …)` | Called for **every** game that starts: one you asked for, a return after reconnect or reload (`info.reason: 'reconnect'`), `resume`, or `unexpected`. Subscribe once at creation, before any request. The listener runs before the request's promise resolves. |
| `resumeGame()` | The match screen was closed mid-game (navigation). This returns a new `GameStart` for the running game: a fresh connection whose first message is a snapshot. It returns `null` when there is no running game. Use it as the fallback when no started game was handed over. |
| `attemptReconnect()` | Asks the server for a running game, e.g. after a page reload. The session already does this after every (re)connect, and the answer also arrives through `onGameStart`. The session owns reconnect and resync: one `attemptReconnect { lastEventSeq }` per reconnect, and its answer is the game's resync. |
| `surrender()` | Concedes the running game, also without a screen. While offline, it is sent on return. |
| `onRewards((rewards, gameId) => …)` | Every `rewardEarned`. `rewards.recorded === false`: the result is not saved yet; a late one (`rewards.delayed`) follows when it is. Every reward names its game (the 2.0 server always sends `gameId`): it reaches only that game's screen (never the next game's), and a recorded result is passed on once per game id (a reconnect that sends it again changes nothing). `blockedReason` (`leftEarly`, `opponentLeftEarly`, `sameOpponentCap`, `aiDailyCap`) with `countsForStats` / `countsForRewards` says why a game did not count. |
| `connect()` | Reconnects after a terminal problem (see below), or retries early. |
| `close()` | Idempotent. Releases the socket, every timer and all listeners. Pending requests resolve `{ ok: false, error: { code: 'closed' } }`. |

**Results, not throws.** `findGame` and `startAIGame` resolve `{ ok: true, start }` or
`{ ok: false, error: { code, message } }`. `message` is English, plain text and ready for a
toast. Codes:

| Codes | Meaning |
|---|---|
| `notSignedIn`, `notConnected`, `closed` | No signed-in user, no connection, or the session was closed. |
| `busy` | Another request is still running, or the account is searching on another socket. |
| `alreadyInGame` | Use `resumeGame()` or `surrender()`. Also while the account's game waits 30 s for a reconnect (another tab, a reload). |
| `cancelled` | The search was cancelled. |
| `timeout` | The request took too long. |
| `connectionLost` | Reserved; not produced at present (a lost connection is a `status$` problem). |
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
| `serverUnavailable` | Banner: "Server busy or waking up — retrying…" (short enough for a phone) | None needed; never a blocking screen. The session keeps retrying with backoff, and the banner stays until a connection succeeds. Shown at once when the server refuses the handshake with `SERVER_BUSY` (flooded: only players with a running game get in) or `RATE_LIMITED` (retried with jitter, never counted as a sign-in failure); after two failed attempts when the server is asleep or unreachable, or `AUTH_UNAVAILABLE`. The per-address connection limit looks the same (a plain transport error). |
| `offline` | Banner: "you are offline" | None needed. It recovers by itself. |
| `noSession` | Sign-in screen | Sign in. |

Token rotation is automatic. A new token from `AuthService` goes to the server
(`auth:refresh`). An expired token is refreshed before reconnecting.

## A match (`GameConnection`)

`start.connection` is a `GameConnection`. Hand it to `new MatchController({ connection })`
(WP-MATCH). Its stream, `MatchMessage`:

| Message | Meaning |
|---|---|
| `snapshot` | A full board, start over. `join`: a game seen from its start, with its opening events as `intro`. `reconnect`: a game joined or rejoined mid-way (page reload, resume, another tab, a game that turns up mid-way), never with an intro. `resync`: the state after events that could not be fetched. |
| `batch` | The events since the previous message plus the authoritative state after them. `accepted`: the `intentId`s this push answers with ok. It is present (maybe `[]`) once the server echoes request ids (protocol v2), so resolve a pending intent strictly by id; absent on a server without ids. `combatLog`: the server's log lines as data, `{ text, segments: [{ text, style }] }` with camelCased styles (`selfName`, `spellName`, `damage`…); never HTML. |
| `rejected` | `{ intentId?, code, reason, message }`. `code` is the domain `RejectionCode` (PROTOCOL §2.2, e.g. `NOT_ENOUGH_MANA`, `TIMEOUT`). `reason` is the finer net cause: `offline` = not sent; `unconfirmed` = sent, then the link dropped before the answer (the reconnect's events show whether it happened); `stale`, `rateLimited`, …. `message` is English text. Without `intentId` it answers no move in flight (e.g. the server's flood guard refusing chat): show it, bounce nothing. |
| `notice` | Information for this player, shown once (deduplicated by the server's id; never repeated by a reconnect, a reload or a resume). When the server has no game to return to, "The game ended while you were away." comes just before `connection: reconnectFailed`. |
| `chat` | `{ sender, text, own }`. |
| `emote` | `{ side, emote }`. After the end of the game emotes are refused (`gameOver`) and never sent; one still on its way when the game ends is settled silently (the server's later `GAME_OVER` refusal shows nothing). |
| `opponentConnection` | `disconnected` (with `secondsLeft`), `reconnected` or `abandoned`. |
| `connection` | Our own link: `reconnecting`, `connected`, `reconnectFailed` or `lost`. |
| `rewards` | The game's rewards. |

**Ordering guarantees** (what the director may rely on):

- `snapshot.seq` never goes back. An older or repeated server state is dropped (its request
  replies still count).
- A `batch` always continues the previous message. Its events run from the previous
  `snapshot.seq + 1` to its own `snapshot.seq` without holes; an empty batch keeps the seq.
- A gap never reaches you, also one that shows only in `snapshot.seq`. Newer states wait
  while the missing events are fetched; if they don't come within 2 s, a
  `snapshot{reason:'resync'}` follows.
- Every event is delivered once. The only exception is `requestResync(lastSeq)` with a
  `lastSeq` lower than delivered, which re-sends from `lastSeq + 1` on purpose.

`send(intent)` checks locally (game over, not your turn, offline, stale ids) and answers
`rejected` at once. Otherwise each intent goes out with a request id and is matched to the
server's reply by that id only, never by order (`accepted` / `rejected{intentId}`; emotes and
surrenders too). A silent server times out after 5 s with `TIMEOUT`, and the connection then
resyncs by itself; this also covers requests the server's flood guard drops without a reply
(`RATE_LIMITED`, PROTOCOL §2.2). `requestResync(lastSeq)` is for the
director's own gaps and pending timeouts only. It is idempotent: it is ignored while
reconnecting, while a resync is under way (up to 3 s), and within 1 s of an answer. Don't call
it on `connection: connected`, because the reconnect answer was the resync. `close()` ends the
screen's hold on the game. The session keeps the game for `resumeGame()`.

## Without a server

- `MockGameConnection(script, { intents: 'validate', serverHints: true })` refuses moves like
  the server: `mock/serverRules.validateIntent` follows the engine's checks in their order
  (`getPlayError`, `getAttackError`, `getHeroAbilityError`, the targeting table), with the same
  codes and our texts, and the hints (`playable` / `targeting`) come from the same rules. It has
  no engine: an accepted move is not played (no batch, no `accepted` id); the script carries
  on, or `respond` answers with events and a snapshot. No notices, rate limits, replies or reward
  timing either. `session/__integration__/mockDiff.test.ts` (opt-in, below) compares the rules
  with the real server.
- `MockGameSession.serverBusy()` plays the `SERVER_BUSY` fault (the banner state of a refused
  handshake) until `connect()`.
  Helpers: `pushBatch`, `pushSnapshot`, `pushRejected`, `pushChat`, `pushEmote`, `pushNotice`,
  `pushRewards`, `pushOpponent`, `setLink`.
- `mock/MockGameSession` implements `GameSession` (search, AI start, resume, surrender). Use it
  for lobby screens and the gallery.

## Golden logs

`protocol/__fixtures__/golden-<scenario>.json` (18 scenarios, list and provenance in
`golden.index.json`) are the server's own golden logs: generated by the server's
`scripts/golden-logs.js` (seeded, in-process, no database or network) at server 42d2db3
(`remake-2.0`; every `rewardEarned` with its `gameId`), byte-identical copies of `remake-design/handover/golden-logs-srv/`.
They cover all event types, AI easy/medium/hard, PvP with chat and emotes, surrender,
disconnect, reconnect with `lastEventSeq`, a real draw, secrets, rare events and a protocol 1
game. `protocol/golden.test.ts` replays every viewer through the session, the connection and
`MatchController`, and sends every recorded intent again through the real connection. It
requires zero desyncs, pure batches (hand costs included), the recorded wire payload of each
intent, each reply on its own intent by request id, each notification shown once and the
recorded result, every reward routed to the game it names and each chosen battlecry target
(Mirror Entity included) shown as `triggered` with its target. It also injects a lost push and
a page reload into three scenarios.

To regenerate (the same games for the same seed; only random ids differ):

```
node scripts/golden-logs.js <outDir> --seed 2026      # in the mysteria-server checkout
```

## Real-socket integration test

`session/__integration__/integration.test.ts` runs the real session over socket.io against the
real server code. It covers the handshake and token refresh, AI and PvP games with request
ids, rejections, emotes, chat, surrender, rewards and the session takeover. The server is
`meta/app.js` with in-memory providers, started by `session/__integration__/it-server.cjs`. It
uses no `.env`, no database and a made-up secret. The test is skipped unless the two variables
are set:

```
IT_JWT_SECRET=<any 32+ characters> node src/net/session/__integration__/it-server.cjs <mysteria-server checkout> 3213
MYSTERIA_IT_URL=http://localhost:3213 IT_JWT_SECRET=<the same> npx vitest run src/net/session/__integration__
```

`mockDiff.test.ts` (the mock differential) also needs `MYSTERIA_MOCK_DIFF=<games>`. Two real
sessions play PvP games with the six heroes and their tuned decks; at each step the player to
move builds every candidate (each card with and without each target, each attack, the hero power,
End Turn), the mock rules predict the answer, and one candidate is sent to the real server. Any
difference fails the test; `MYSTERIA_MOCK_DIFF_OUT=<file>` writes the matrix as JSON. Last run:
server 42d2db3, 30 games, 4,947 intents, 0 differences (accepted, `notEnoughMana`,
`targetRequired`, `noValidTarget`, `invalidTarget`, `boardFull`, `heroPowerUsed`,
`cannotAttack`, `frozen`, `mustAttackTaunt`).
