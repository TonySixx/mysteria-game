import { GameClock } from '../core/clock';
import type { Unsubscribe } from '../core/emitter';
import { log } from '../core/log';
import type { GameSnapshot } from '../domain/snapshot';
import { createSnapshot } from '../domain/snapshot';
import type { GameConnection, MatchMessage } from '../net/GameConnection';
import { effectTiming } from '../vfx/registry';
import type { GameEventOf } from '../domain/events';
import { CueBus, cue } from './cues';
import { Director, type DirectorOptions } from './director/Director';
import type { PlaybackPolicy } from './director/policy';
import type { BeatRule } from './director/planner';
import { interact, type InteractionInput } from './interaction/machine';
import { DEFAULT_BEAT_RULES } from './presenters';
import { createMatchStore, MAX_CHAT, MAX_NOTICES, type MatchStore, type Notice } from './store/matchStore';

export interface MatchControllerOptions {
  connection: GameConnection;
  /** Board before the first server message (usually empty; replaced by the join snapshot). */
  initial?: GameSnapshot;
  rules?: readonly BeatRule[];
  policy?: Partial<PlaybackPolicy>;
  now?: () => number;
  /** Extra director hooks (dev overlay, tests). */
  onBeatStart?: DirectorOptions['onBeatStart'];
}

/**
 * Owns one match on the client: connection → director → store + cue bus, and player input →
 * interaction machine → intents → connection. React and three.js only read `store`, listen
 * to `cues` and call `tick` / `input`; nothing else in the client talks to the director.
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

  constructor(opts: MatchControllerOptions) {
    this.connection = opts.connection;
    this.now = opts.now ?? (() => performance.now());
    const initial = opts.initial ?? createSnapshot({ gameId: 'pending' });
    this.director = new Director({
      rules: opts.rules ?? DEFAULT_BEAT_RULES,
      initial,
      policy: opts.policy,
      now: this.now,
      effectTiming,
      onPresented: (presented) => this.store.setState({ presented }),
      onStatus: (status) => this.store.setState({ status }),
      onCue: (cue, meta) => {
        if (cue.name === 'time.hitStop') this.clock.hitStop(cue.params.ms);
        if (cue.name === 'time.slowMotion') this.clock.slowMotion(cue.params.ms);
        if (cue.name === 'board.resync') this.clock.clearHolds();
        this.cues.emit(cue, meta);
      },
      onDesync: (info) => {
        log.warn('match', `desync (${info.reason})`, info.diffs);
        this.store.setState((s) => ({ desyncs: s.desyncs + 1 }));
      },
      onBeatStart: opts.onBeatStart,
    });
    this.store = createMatchStore(initial, this.director.status);
    this.unsubscribe = this.connection.subscribe((message) => this.onMessage(message));
  }

  /** Called once per rendered frame with real seconds. */
  tick(realDt: number): void {
    this.director.tick(this.clock.advance(realDt));
  }

  /** Pointer/keyboard input from the board or HUD. */
  input(input: InteractionInput): void {
    const state = this.store.getState();
    const result = interact(state.interaction, input, {
      snapshot: state.presented,
      locked: state.status.inputLocked,
      now: this.now(),
    });
    this.store.setState({
      interaction: result.state,
      ...(result.feedback ? { feedback: { ...result.feedback, at: this.now() } } : {}),
    });
    if (result.intent) this.connection.send(result.intent);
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
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.connection.close();
  }

  private notice(kind: Notice['kind'], text: string): void {
    this.noticeId += 1;
    const notice: Notice = { id: this.noticeId, kind, text, at: this.now() };
    this.store.setState((s) => ({ notices: [...s.notices, notice].slice(-MAX_NOTICES) }));
  }

  private onMessage(message: MatchMessage): void {
    switch (message.type) {
      case 'snapshot': {
        this.director.reset(message.snapshot, message.reason);
        this.input({ type: 'cancel' });
        // First snapshot of a game: its opening events are already applied; use them for the intro.
        const start = message.intro?.find((e): e is GameEventOf<'gameStarted'> => e.type === 'gameStarted');
        if (start) this.cues.emit(cue('game.start', { firstSide: start.firstSide }), { beatId: 0, rate: 1 });
        break;
      }
      case 'batch': {
        const pending = this.store.getState().interaction;
        this.director.ingest(message.events, message.snapshot);
        // Our move came back as events (server pushes once per action): leave the optimistic pose.
        if (pending.mode === 'pending' && message.events.length > 0) this.input({ type: 'resolved', intentId: pending.intent.intentId });
        break;
      }
      case 'rejected':
        this.input({ type: 'rejected', intentId: message.intentId });
        this.notice('rejected', message.message);
        break;
      case 'notice':
        this.notice('info', message.message);
        break;
      case 'chat':
        this.chatId += 1;
        this.store.setState((s) => ({
          chat: [...s.chat, { id: this.chatId, sender: message.sender, text: message.text, own: message.own, at: message.timestamp }].slice(-MAX_CHAT),
        }));
        break;
      case 'emote':
        this.store.setState({ emote: { side: message.side, emote: message.emote, at: this.now() } });
        break;
      case 'opponentConnection':
        this.store.setState({ opponentConnection: { status: message.status, secondsLeft: message.secondsLeft, at: this.now() } });
        break;
      case 'connection':
        this.store.setState({ connection: message.status });
        if (message.status === 'connected') this.connection.requestResync(this.director.authoritative.seq);
        break;
      case 'rewards':
        this.store.setState({ rewards: message.rewards });
        break;
    }
  }
}
