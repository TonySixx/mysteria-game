import { GameClock } from '../core/clock';
import type { Unsubscribe } from '../core/emitter';
import { log } from '../core/log';
import type { GameEvent } from '../domain/events';
import { nextIntentId, toRejectionCode, type EmoteId, type Intent, type RejectionCode } from '../domain/intents';
import { isMyTurn, validateIntent } from '../domain/rules/targets';
import type { GameSnapshot } from '../domain/snapshot';
import { createSnapshot } from '../domain/snapshot';
import type { GameConnection, MatchMessage } from '../net/GameConnection';
import type { EffectLookup } from './director/effectLookup';
import { CueBus, cue, type Cue, type CueMeta } from './cues';
import { Director, MAX_INTRO_EVENTS, type DirectorOptions } from './director/Director';
import type { BeatRule, OwnActionHint } from './director/planner';
import type { PlaybackPolicy } from './director/policy';
import { bounceOf, interact, PENDING_TIMEOUT_MS, QUEUED_TIMEOUT_MS, revalidate, type InspectTarget, type InteractionInput, type InteractionResult } from './interaction/machine';
import { describeEvent, entryOf, MAX_LOG, serverLogLines, type LogEntry, type LogSegment } from './log/combatLog';
import { DEFAULT_BEAT_RULES } from './presenters';
import { createMatchStore, MAX_CHAT, MAX_NOTICES, type MatchStore, type Notice } from './store/matchStore';

export interface MatchControllerOptions {
  connection: GameConnection;
  /** Board before the first server message (usually empty; replaced by the join snapshot). */
  initial?: GameSnapshot;
  rules?: readonly BeatRule[];
  policy?: Partial<PlaybackPolicy>;
  /**
   * Effect timings and per-card effect ids from the VFX layer. Injected so the match layer runs
   * in plain Node; `createMatchController` (src/match/react) builds them from the VFX registry.
   */
  effects?: Partial<EffectLookup>;
  now?: () => number;
  /**
   * Run a ~30 Hz fallback ticker whenever nobody calls `tick` (no canvas / WebGL lost, review B6).
   * Default true; tests pass false and tick by hand.
   */
  fallbackTicker?: boolean;
  /** Extra director hooks (dev overlay, tests). */
  onBeatStart?: DirectorOptions['onBeatStart'];
  /**
   * Page visibility (hidden tab → catch up by skipping when it comes back, review L7).
   * `createMatchController` passes the document's; subscribed once the match runs.
   */
  visibility?: VisibilitySource;
  /**
   * Whether the scene can show the match yet (presentation gate, see `setSceneReady`). Default
   * true; the match screen passes false and calls `setSceneReady(true)` from the scene's ready
   * signal, so the opening is not played under a loader.
   */
  sceneReady?: boolean;
}

type BoardMessage = Extract<MatchMessage, { type: 'snapshot' | 'batch' }>;

/** Tells whether the page is visible now and whenever that changes. */
export interface VisibilitySource {
  subscribe(listener: (visible: boolean) => void): Unsubscribe;
}

/** Shown when a sent action got no answer in time (M5); a resync is asked for once. */
export const NO_RESPONSE_NOTICE = 'No response from the server — resyncing';

/** The push shows that our intent was carried out (legacy servers without `accepted`, M6). */
function answers(e: GameEvent, intent: Intent): boolean {
  if (e.type === 'gameOver') return true;
  switch (intent.type) {
    case 'playCard':
      return e.type === 'cardPlayed' && e.side === 'self' && (e.card.instanceId === intent.cardId || e.card.instanceId === null);
    case 'attack':
      return e.type === 'attackDeclared' && e.attacker.side === 'self' && e.attacker.id === intent.attackerId;
    case 'heroPower':
      return e.type === 'heroAbilityUsed' && e.side === 'self';
    case 'endTurn':
      return e.type === 'turnEnded' && e.side === 'self';
    default:
      return false;
  }
}

/** The snapshot shows the intent already happened (a reset while it was pending, L1). */
function appliedIn(s: GameSnapshot, intent: Intent): boolean {
  switch (intent.type) {
    case 'playCard':
      return !s.players.self.hand.some((c) => c.instanceId === intent.cardId);
    case 'attack': {
      const unit = s.players.self.board.find((u) => u.instanceId === intent.attackerId);
      return !unit || unit.attacksMade > 0;
    }
    case 'heroPower':
      return s.players.self.hero.ability.usedThisTurn;
    case 'endTurn':
      return !isMyTurn(s);
    case 'surrender':
      return s.result !== null;
    default:
      return true;
  }
}

/** No outside `tick` for this long → the fallback ticker drives the match. */
const FALLBACK_AFTER_MS = 250;
const FALLBACK_INTERVAL_MS = 33;
export const MIN_ANIMATION_SPEED = 0.5;
export const MAX_ANIMATION_SPEED = 2;
export const MAX_CHAT_LENGTH = 200;
/** Slow motion at most this often (real ms), and not while racing through a backlog. */
const SLOW_MO_COOLDOWN_MS = 1200;

function expectationOf(intent: Intent): OwnActionHint | null {
  switch (intent.type) {
    case 'playCard':
      return { kind: 'playCard', cardId: intent.cardId, position: intent.position ?? null };
    case 'attack':
      return { kind: 'attack', attackerId: intent.attackerId };
    case 'heroPower':
      return { kind: 'heroPower' };
    case 'endTurn':
      return { kind: 'endTurn' };
    default:
      return null;
  }
}

/**
 * Owns one match on the client: connection → director → store + cue bus, and player input →
 * interaction machine → intents → connection. React and three.js only read `store`, listen to
 * `cues` and call `tick` / `input`; nothing else in the client talks to the director.
 */
export class MatchController {
  readonly store: MatchStore;
  readonly cues = new CueBus();
  readonly clock = new GameClock();
  readonly director: Director;
  private readonly connection: GameConnection;
  private readonly now: () => number;
  private readonly opts: MatchControllerOptions;
  private unsubscribe: Unsubscribe | null;
  private running = false;
  private disposed = false;
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityOff: Unsubscribe | null = null;
  /** The server sends its own combat log (protocol v2): event-built lines are not used. */
  private serverLog = false;
  /** Server log lines waiting for the board to present their push (`untilSeq`). */
  private serverLines: Array<{ untilSeq: number; lines: Array<{ text: string; segments?: LogSegment[] }> }> = [];
  /** Presentation gate: while false the clock stands still and board pushes wait in `held`. */
  private sceneReady: boolean;
  private held: BoardMessage[] = [];
  private noticeId = 0;
  private chatId = 0;
  private logId = 0;
  private lastSlowMo = Number.NEGATIVE_INFINITY;
  private lastOutsideTick = Number.NEGATIVE_INFINITY;
  private lastFallbackTick: number | null = null;
  private fallbackTimer: ReturnType<typeof setInterval> | null = null;
  private pendingLog: LogEntry[] = [];
  private opponentMuted = false;
  /** Chat / emote intents sent and not refused yet (a refusal names them by intent id). */
  private socialPending = new Map<string, 'chat' | 'emote'>();

  constructor(opts: MatchControllerOptions) {
    this.opts = opts;
    this.connection = opts.connection;
    this.now = opts.now ?? (() => performance.now());
    this.sceneReady = opts.sceneReady ?? true;
    const initial = opts.initial ?? createSnapshot({ gameId: 'pending' });
    this.director = new Director({
      rules: opts.rules ?? DEFAULT_BEAT_RULES,
      initial,
      policy: opts.policy,
      now: this.now,
      effects: opts.effects,
      onPresented: (presented) => {
        this.store.setState({ presented });
        this.releaseServerLog(presented.seq);
      },
      onAuthoritative: (authoritative) => {
        if (!this.store) return;
        this.store.setState({ authoritative });
        this.revalidateHeld();
      },
      onStatus: (status) => this.store?.setState({ status }),
      onCue: (c, meta) => this.onCue(c, meta),
      onDesync: (info) => {
        log.warn('match', `desync (${info.reason})`, info.diffs);
        this.store.setState((s) => ({ desyncs: s.desyncs + 1 }));
      },
      onCommit: (event, presented) => {
        const line = this.serverLog ? null : describeEvent(event, { presented, card: (id) => this.director.cardFace(id) });
        if (line) {
          this.logId += 1;
          this.pendingLog.push(entryOf(this.logId, line));
        }
        if (event.type === 'damage' && event.lethal && event.target.kind === 'hero') this.store.setState({ finalBlow: this.director.finalBlow });
      },
      onGap: (lastSeq) => this.connection.requestResync(lastSeq),
      onBeatStart: opts.onBeatStart,
    });
    this.store = createMatchStore(initial, this.director.status);
    // Listening has no side effect beyond this object; timers and page listeners start only once
    // the match runs (first message or `retain`), so a controller React creates and throws away
    // (StrictMode's double initialiser) leaks nothing.
    this.unsubscribe = this.connection.subscribe((message) => this.onMessage(message));
  }

  /**
   * A React host holds the match (StrictMode-safe pair with `release`; see `useMatchController`).
   * Cancels a pending release, starts the fallback ticker and the visibility listener.
   */
  retain(): void {
    if (this.releaseTimer !== null) clearTimeout(this.releaseTimer);
    this.releaseTimer = null;
    this.ensureRunning();
  }

  /**
   * The host let go. Disposes on the next task unless `retain` comes first — StrictMode's
   * unmount/remount of effects keeps the match; a real unmount ends it.
   */
  release(): void {
    if (this.disposed || this.releaseTimer !== null) return;
    this.releaseTimer = setTimeout(() => {
      this.releaseTimer = null;
      this.dispose();
    }, 0);
  }

  /**
   * The scene can (true) or cannot (false) show the match. While not ready the game clock stands
   * still, nothing is presented or emitted, and board pushes wait in order. On ready they are
   * played from the start (the opening first); when more than an intro's worth of events piled
   * up (> MAX_INTRO_EVENTS), the latest state is adopted like a join and only its last action is
   * shown (review L8), so the player never starts minutes behind.
   */
  setSceneReady(ready: boolean): void {
    if (this.disposed || ready === this.sceneReady) return;
    this.sceneReady = ready;
    if (!ready) return;
    const held = this.held;
    this.held = [];
    this.releaseHeld(held);
    this.flushLog();
  }

  /** Called once per rendered frame with real seconds (the canvas FrameDriver). */
  tick(realDt: number): void {
    this.lastOutsideTick = this.now();
    this.lastFallbackTick = null;
    this.advance(realDt);
  }

  /**
   * The canvas frame loop is driving this match (called every rendered frame by the scene's
   * FrameDriver). While it is, the ~30 Hz fallback ticker stays idle (review B6).
   */
  markFrameDriven(): void {
    this.lastOutsideTick = this.now();
    this.lastFallbackTick = null;
  }

  /** Show / hide the large card or tooltip (hover, long-press, right click). Same as `input({type:'inspect'})`. */
  setInspect(target: InspectTarget | null): void {
    this.store.setState({ inspect: target });
  }

  /** Pointer/keyboard input from the board or HUD. */
  input(input: InteractionInput): void {
    if (input.type === 'hurry') {
      this.director.setHurry(input.on);
      return;
    }
    if (input.type === 'inspect') {
      this.setInspect(input.target);
      return;
    }
    const state = this.store.getState();
    const result = interact(state.interaction, input, {
      snapshot: state.authoritative,
      locked: state.status.inputLocked,
      now: this.now(),
    });
    this.apply(result);
  }

  /** Mute the opponent (HUD toggle): their chat lines and emotes produce no store update and no cue. */
  setOpponentMuted(muted: boolean): void {
    this.opponentMuted = muted;
    this.store.setState({ opponentMuted: muted });
  }

  /**
   * Animation speed (user setting), clamped to 0.5–2. Scales the game clock's base, so every
   * clock-driven animation, the director and `clock.realSecondsUntil` (audio scheduling) stay in
   * step; the director's catch-up rate and `meta.rate` are unaffected.
   */
  setAnimationSpeed(speed: number): void {
    const clamped = Number.isFinite(speed) ? Math.min(MAX_ANIMATION_SPEED, Math.max(MIN_ANIMATION_SPEED, speed)) : 1;
    this.clock.setBaseScale(clamped);
    this.store.setState({ animationSpeed: clamped });
  }

  /** Sends a chat line (trimmed, at most 200 chars). Returns the intent id, or null when empty. */
  sendChat(text: string): string | null {
    const clean = text.trim().slice(0, MAX_CHAT_LENGTH);
    if (!clean) return null;
    return this.sendSocial({ type: 'chat', intentId: nextIntentId(), text: clean });
  }

  /** Sends an emote. Returns the intent id. A refusal (EMOTE_UNKNOWN, RATE_LIMITED) lands in `socialFeedback`. */
  sendEmote(emote: EmoteId): string {
    return this.sendSocial({ type: 'emote', intentId: nextIntentId(), emote });
  }

  setVisible(visible: boolean): void {
    this.director.setVisible(visible);
  }

  setReducedMotion(reduced: boolean): void {
    this.director.setReducedMotion(reduced);
  }

  setHurry(hurry: boolean): void {
    this.director.setHurry(hurry);
  }

  dismissNotice(id: number): void {
    this.store.setState((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.fallbackTimer !== null) clearInterval(this.fallbackTimer);
    this.fallbackTimer = null;
    if (this.releaseTimer !== null) clearTimeout(this.releaseTimer);
    this.releaseTimer = null;
    this.visibilityOff?.();
    this.visibilityOff = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.connection.close();
  }

  // ---------------------------------------------------------------------------

  private ensureRunning(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    if (this.opts.fallbackTicker !== false && typeof setInterval === 'function') {
      this.fallbackTimer = setInterval(() => this.fallbackTick(), FALLBACK_INTERVAL_MS);
    }
    this.visibilityOff = this.opts.visibility?.subscribe((visible) => this.setVisible(visible)) ?? null;
  }

  /** A held gesture is re-checked whenever the server state changes (M4). */
  private revalidateHeld(): void {
    const { interaction, status } = this.store.getState();
    if (interaction.mode !== 'card' && interaction.mode !== 'attack' && interaction.mode !== 'heroPower') return;
    const result = revalidate(interaction, { snapshot: this.director.authoritative, locked: status.inputLocked, now: this.now() });
    if (result.state !== interaction) this.apply(result);
  }

  /** The server's log lines of a push, kept until the board shows that push. */
  private recordServerLog(message: Extract<MatchMessage, { type: 'batch' }>): void {
    const lines = serverLogLines((message as { combatLog?: unknown }).combatLog);
    if (!lines) return;
    this.serverLog = true;
    const untilSeq = message.events.length > 0 ? message.events[message.events.length - 1].seq : message.snapshot.seq;
    if (lines.length > 0) this.serverLines.push({ untilSeq, lines });
  }

  /** Board pushes that waited for the scene: replayed in order, or collapsed when too many. */
  private releaseHeld(held: readonly BoardMessage[]): void {
    let resetAt = -1;
    held.forEach((m, i) => {
      if (m.type === 'snapshot') resetAt = i;
    });
    const reset = resetAt >= 0 ? (held[resetAt] as Extract<BoardMessage, { type: 'snapshot' }>) : null;
    const batches = held.slice(resetAt + 1) as Array<Extract<BoardMessage, { type: 'batch' }>>;
    const base = reset ? reset.snapshot.seq : this.director.authoritative.seq;
    const bySeq = new Map<number, GameEvent>();
    for (const e of reset?.reason === 'join' ? (reset.intro ?? []) : []) bySeq.set(e.seq, e);
    for (const b of batches) for (const e of b.events) if (e.seq > base) bySeq.set(e.seq, e);
    if (bySeq.size <= MAX_INTRO_EVENTS) {
      for (const m of held) this.handle(m);
      return;
    }
    // Too much to replay: start from the newest state, like a join with a long intro (L8).
    let latest = reset?.snapshot ?? this.director.authoritative;
    for (const b of batches) if (b.snapshot.seq >= latest.seq) latest = b.snapshot;
    const events = [...bySeq.values()].filter((e) => e.seq <= latest.seq).sort((a, b) => a.seq - b.seq);
    this.handle({ type: 'snapshot', snapshot: latest, reason: reset?.reason ?? 'resync', ...(reset?.reason === 'join' ? { intro: events } : {}) });
    for (const b of batches) this.recordServerLog(b);
    this.releaseServerLog(this.director.presented.seq);
  }

  /** Server log lines whose push the board now shows. */
  private releaseServerLog(presentedSeq: number): void {
    while (this.serverLines.length > 0 && this.serverLines[0].untilSeq <= presentedSeq) {
      for (const line of (this.serverLines.shift() as (typeof this.serverLines)[number]).lines) {
        this.logId += 1;
        this.pendingLog.push({ id: this.logId, ...line });
      }
    }
  }

  private advance(realDt: number): void {
    if (!this.sceneReady) return;
    this.director.tick(this.clock.advance(realDt));
    this.flushLog();
    this.servePending();
  }

  private fallbackTick(): void {
    const now = this.now();
    if (now - this.lastOutsideTick < FALLBACK_AFTER_MS) return;
    const dt = this.lastFallbackTick === null ? FALLBACK_INTERVAL_MS / 1000 : (now - this.lastFallbackTick) / 1000;
    this.lastFallbackTick = now;
    this.advance(dt);
  }

  private flushLog(): void {
    if (this.pendingLog.length === 0) return;
    const lines = this.pendingLog;
    this.pendingLog = [];
    this.store.setState((s) => ({ log: [...s.log, ...lines].slice(-MAX_LOG) }));
  }

  private apply(result: InteractionResult): void {
    const now = this.now();
    this.store.setState({
      interaction: result.state,
      ...(result.feedback ? { feedback: { ...result.feedback, at: now } } : {}),
    });
    // The confirming beat no longer continues from the drop pose (the piece left it).
    if (result.feedback?.kind === 'bounce' || result.feedback?.kind === 'unconfirmed') this.director.expectOwnAction(null);
    if (result.intent) this.send(result.intent);
  }

  private send(intent: Intent): void {
    const hint = expectationOf(intent);
    if (hint) this.director.expectOwnAction(hint);
    this.connection.send(intent);
  }

  /** Sends a queued intent once the lock lifts (re-checked) and enforces answer timeouts (A2). */
  private servePending(): void {
    const { interaction, status, authoritative } = this.store.getState();
    if (interaction.mode !== 'pending') return;
    const now = this.now();
    if (interaction.queued) {
      if (!status.inputLocked) {
        const reason = validateIntent(authoritative, interaction.intent);
        if (reason) {
          this.input({ type: 'dropQueued', intentId: interaction.intent.intentId, reason });
          return;
        }
        this.store.setState({ interaction: { ...interaction, queued: false, since: now } });
        this.send(interaction.intent);
      } else if (now - interaction.since > QUEUED_TIMEOUT_MS) {
        this.input({ type: 'timeout', intentId: interaction.intent.intentId });
      }
      return;
    }
    if (now - interaction.since > PENDING_TIMEOUT_MS) {
      // No answer: bounce, tell the player, and ask for the state once (M5).
      this.input({ type: 'timeout', intentId: interaction.intent.intentId });
      this.notice('info', NO_RESPONSE_NOTICE, 'TIMEOUT');
      this.connection.requestResync(this.director.authoritative.seq);
    }
  }

  private onCue(c: Cue, meta: CueMeta): void {
    if (c.name === 'time.hitStop') {
      if (meta.rate > 2) return;
      this.clock.hitStop(c.params.ms);
    }
    if (c.name === 'time.slowMotion') {
      const now = this.now();
      if (meta.rate > 1.5 || now - this.lastSlowMo < SLOW_MO_COOLDOWN_MS) return;
      this.lastSlowMo = now;
      this.clock.slowMotion(c.params.ms, c.params.scale);
    }
    if (c.name === 'board.resync') this.clock.clearHolds();
    this.cues.emit(c, meta);
  }

  private sendSocial(intent: Extract<Intent, { type: 'chat' | 'emote' }>): string {
    this.socialPending.set(intent.intentId, intent.type);
    if (this.socialPending.size > 20) this.socialPending.delete(this.socialPending.keys().next().value as string);
    this.connection.send(intent);
    return intent.intentId;
  }

  private notice(kind: Notice['kind'], text: string, code?: RejectionCode, reason?: Notice['reason']): void {
    this.noticeId += 1;
    const notice: Notice = { id: this.noticeId, kind, text, at: this.now(), ...(code ? { code } : {}), ...(reason ? { reason } : {}) };
    this.store.setState((s) => ({ notices: [...s.notices, notice].slice(-MAX_NOTICES) }));
  }

  private onMessage(message: MatchMessage): void {
    if (this.disposed) return;
    this.ensureRunning();
    if (!this.sceneReady && (message.type === 'snapshot' || message.type === 'batch')) {
      this.held.push(message);
      return;
    }
    this.handle(message);
    this.flushLog();
  }

  private handle(message: MatchMessage): void {
    switch (message.type) {
      case 'snapshot': {
        // Start over. A pending action that the snapshot does not show as done flies back (L1).
        const was = this.store.getState().interaction;
        const bounce = was.mode === 'pending' && !appliedIn(message.snapshot, was.intent) ? bounceOf(was.intent, 'UNKNOWN', null) : null;
        if (was.mode === 'pending') this.director.expectOwnAction(null);
        // Log lines of pushes the board never showed are kept (in order) rather than lost.
        this.releaseServerLog(Number.POSITIVE_INFINITY);
        this.store.setState({
          interaction: { mode: 'idle' },
          inspect: null,
          ...(bounce ? { feedback: { ...bounce, at: this.now() } } : {}),
          ...(message.reason === 'join' ? { log: [], finalBlow: null, rewards: null } : {}),
        });
        if (message.reason === 'join') this.pendingLog = [];
        this.director.reset(message.snapshot, message.reason, message.reason === 'join' ? (message.intro ?? []) : []);
        this.store.setState({ authoritative: this.director.authoritative, finalBlow: this.director.finalBlow });
        break;
      }
      case 'batch': {
        const pending = this.store.getState().interaction;
        this.recordServerLog(message);
        this.director.ingest(message.events, message.snapshot);
        this.releaseServerLog(this.director.presented.seq);
        // Leave the optimistic pose when this push answers our intent: by id when the server
        // echoes (`accepted`, protocol v2), else when it shows the intent's own event (M6).
        if (pending.mode === 'pending' && !pending.queued) {
          const accepted = (message as { accepted?: unknown }).accepted;
          const done = Array.isArray(accepted) ? accepted.includes(pending.intent.intentId) || message.events.some((e) => e.type === 'gameOver') : message.events.some((e) => answers(e, pending.intent));
          if (done) this.input({ type: 'resolved', intentId: pending.intent.intentId });
        }
        break;
      }
      case 'rejected': {
        const code: RejectionCode = 'code' in message ? toRejectionCode((message as { code?: unknown }).code) : 'UNKNOWN';
        const social = message.intentId ? this.socialPending.get(message.intentId) : undefined;
        const reason = typeof message.reason === 'string' ? message.reason : undefined;
        // In flight when the link dropped: not refused, the reconnect tells (calm, no bounce).
        const unconfirmed = reason === 'unconfirmed';
        if (social && message.intentId) {
          this.socialPending.delete(message.intentId);
          this.store.setState({ socialFeedback: { intent: social, intentId: message.intentId, code, message: message.message || null, at: this.now() } });
        } else if (message.intentId) {
          this.input(unconfirmed ? { type: 'unconfirmed', intentId: message.intentId } : { type: 'rejected', intentId: message.intentId, code, message: message.message });
        }
        // Without an id the refusal answers no move in flight (the connection correlates them):
        // only the notice below, never a bounce of whatever is pending now (M6).
        if (message.message) this.notice(unconfirmed ? 'connection' : 'rejected', message.message, code, reason);
        break;
      }
      case 'notice': {
        const raw = (message as { code?: unknown }).code;
        this.notice('info', message.message, raw === undefined ? undefined : toRejectionCode(raw));
        break;
      }
      case 'chat':
        if (!message.own && this.opponentMuted) break;
        this.chatId += 1;
        this.store.setState((s) => ({
          chat: [...s.chat, { id: this.chatId, sender: message.sender, text: message.text, own: message.own, at: message.timestamp }].slice(-MAX_CHAT),
        }));
        break;
      case 'emote': {
        if (message.side === 'opponent' && this.opponentMuted) break;
        const heroImage = this.director.presented.players[message.side].hero.image;
        this.store.setState({ emote: { side: message.side, emote: message.emote, at: this.now() } });
        if (this.sceneReady) this.cues.emit(cue('emote.show', { side: message.side, emote: message.emote, heroImage }), { beatId: 0, rate: 1, reducedMotion: false, catchUp: false });
        break;
      }
      case 'opponentConnection':
        this.store.setState({ opponentConnection: { status: message.status, secondsLeft: message.secondsLeft, at: this.now() } });
        break;
      case 'connection':
        // Reconnect and its resync belong to the session (WP-NET); the controller asks only on its
        // own detected gap or timeout.
        this.store.setState({ connection: message.status });
        break;
      case 'rewards':
        this.store.setState({ rewards: message.rewards });
        this.cues.emit(cue('game.rewards', { rewards: message.rewards }), { beatId: 0, rate: 1, reducedMotion: false, catchUp: false });
        break;
    }
  }
}
