import { GameClock } from '../core/clock';
import type { Unsubscribe } from '../core/emitter';
import { log } from '../core/log';
import { nextIntentId, toRejectionCode, type EmoteId, type Intent, type RejectionCode } from '../domain/intents';
import { validateIntent } from '../domain/rules/targets';
import type { GameSnapshot } from '../domain/snapshot';
import { createSnapshot } from '../domain/snapshot';
import type { GameConnection, MatchMessage } from '../net/GameConnection';
import type { EffectLookup } from './director/effectLookup';
import { CueBus, cue, type Cue, type CueMeta } from './cues';
import { Director, type DirectorOptions } from './director/Director';
import type { BeatRule, OwnActionHint } from './director/planner';
import type { PlaybackPolicy } from './director/policy';
import { interact, PENDING_TIMEOUT_MS, QUEUED_TIMEOUT_MS, type InspectTarget, type InteractionInput, type InteractionResult } from './interaction/machine';
import { describeEvent, MAX_LOG, type LogEntry } from './log/combatLog';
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
  private unsubscribe: Unsubscribe | null;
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
    this.connection = opts.connection;
    this.now = opts.now ?? (() => performance.now());
    const initial = opts.initial ?? createSnapshot({ gameId: 'pending' });
    this.director = new Director({
      rules: opts.rules ?? DEFAULT_BEAT_RULES,
      initial,
      policy: opts.policy,
      now: this.now,
      effects: opts.effects,
      onPresented: (presented) => this.store.setState({ presented }),
      onAuthoritative: (authoritative) => this.store?.setState({ authoritative }),
      onStatus: (status) => this.store?.setState({ status }),
      onCue: (c, meta) => this.onCue(c, meta),
      onDesync: (info) => {
        log.warn('match', `desync (${info.reason})`, info.diffs);
        this.store.setState((s) => ({ desyncs: s.desyncs + 1 }));
      },
      onCommit: (event, presented) => {
        const line = describeEvent(event, { presented, card: (id) => this.director.cardFace(id) });
        if (line) {
          this.logId += 1;
          this.pendingLog.push({ id: this.logId, ...line });
        }
        if (event.type === 'damage' && event.lethal && event.target.kind === 'hero') this.store.setState({ finalBlow: this.director.finalBlow });
      },
      onGap: (lastSeq) => this.connection.requestResync(lastSeq),
      onBeatStart: opts.onBeatStart,
    });
    this.store = createMatchStore(initial, this.director.status);
    this.unsubscribe = this.connection.subscribe((message) => this.onMessage(message));
    if (opts.fallbackTicker !== false && typeof setInterval === 'function') {
      this.fallbackTimer = setInterval(() => this.fallbackTick(), FALLBACK_INTERVAL_MS);
    }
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
    if (this.fallbackTimer !== null) clearInterval(this.fallbackTimer);
    this.fallbackTimer = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.connection.close();
  }

  // ---------------------------------------------------------------------------

  private advance(realDt: number): void {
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
    if (result.feedback?.kind === 'bounce') this.director.expectOwnAction(null);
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
    if (now - interaction.since > PENDING_TIMEOUT_MS) this.input({ type: 'timeout', intentId: interaction.intent.intentId });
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

  private notice(kind: Notice['kind'], text: string, code?: RejectionCode): void {
    this.noticeId += 1;
    const notice: Notice = { id: this.noticeId, kind, text, at: this.now(), ...(code ? { code } : {}) };
    this.store.setState((s) => ({ notices: [...s.notices, notice].slice(-MAX_NOTICES) }));
  }

  private onMessage(message: MatchMessage): void {
    switch (message.type) {
      case 'snapshot': {
        // Start over. A pending action is moot: the snapshot already shows whether it happened.
        this.store.setState({ interaction: { mode: 'idle' }, inspect: null, ...(message.reason === 'join' ? { log: [], finalBlow: null, rewards: null } : {}) });
        this.director.reset(message.snapshot, message.reason, message.reason === 'join' ? (message.intro ?? []) : []);
        this.store.setState({ authoritative: this.director.authoritative, finalBlow: this.director.finalBlow });
        break;
      }
      case 'batch': {
        const pending = this.store.getState().interaction;
        this.director.ingest(message.events, message.snapshot);
        // Our move came back as events (the server pushes once per action): leave the optimistic pose.
        if (pending.mode === 'pending' && !pending.queued && message.events.length > 0) this.input({ type: 'resolved', intentId: pending.intent.intentId });
        break;
      }
      case 'rejected': {
        const code: RejectionCode = 'code' in message ? toRejectionCode((message as { code?: unknown }).code) : 'UNKNOWN';
        const social = message.intentId ? this.socialPending.get(message.intentId) : undefined;
        if (social && message.intentId) {
          this.socialPending.delete(message.intentId);
          this.store.setState({ socialFeedback: { intent: social, intentId: message.intentId, code, message: message.message || null, at: this.now() } });
        } else {
          this.input({ type: 'rejected', intentId: message.intentId, code, message: message.message });
        }
        if (message.message) this.notice('rejected', message.message, code);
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
        this.cues.emit(cue('emote.show', { side: message.side, emote: message.emote, heroImage }), { beatId: 0, rate: 1, reducedMotion: false, catchUp: false });
        break;
      }
      case 'opponentConnection':
        this.store.setState({ opponentConnection: { status: message.status, secondsLeft: message.secondsLeft, at: this.now() } });
        break;
      case 'connection':
        this.store.setState({ connection: message.status });
        if (message.status === 'connected') this.connection.requestResync(this.director.authoritative.seq);
        break;
      case 'rewards':
        this.store.setState({ rewards: message.rewards });
        this.cues.emit(cue('game.rewards', { rewards: message.rewards }), { beatId: 0, rate: 1, reducedMotion: false, catchUp: false });
        break;
    }
  }
}
