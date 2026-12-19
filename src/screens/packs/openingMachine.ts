/**
 * The pack-opening state machine (pure). The server result is known before it starts: this
 * machine only tracks what the player has SEEN of it (sealed → torn → cards out → flipped → card
 * back → summary); it never decides anything about the contents. The 3D scene animates the
 * phases and reports when an animation ends (`settled`, `flipsDone`, `backDone`); skip jumps to
 * the summary from any phase with nothing lost.
 */

export type OpeningPhase =
  /** The sealed pack waits on the stage. */
  | 'sealed'
  /** The player is dragging across the seal (`tear` 0..1); letting go early snaps it back. */
  | 'tearing'
  /** Seal broken: burst, the cards fly out face-down and settle in their slots. */
  | 'opening'
  /** Cards lie face-down in the fan; each flips on click / tap / key. */
  | 'revealing'
  /** A card back dropped from the pack: its own reveal after the cards. */
  | 'backDrop'
  /** Everything shown: NEW / duplicate markers, "open another", "to collection". */
  | 'summary';

export interface OpeningState {
  phase: OpeningPhase;
  /** Drag progress across the seal, 0..1 (1 once opened). */
  tear: number;
  /** Per card (slot order): the player asked to see its face. */
  revealed: boolean[];
  /** The pack carries a card-back drop. */
  hasBack: boolean;
  /** The card-back drop has been presented (or skipped). */
  backRevealed: boolean;
  /** The player skipped to the summary (the scene jumps to the end pose). */
  skipped: boolean;
}

export type OpeningEvent =
  | { type: 'tear'; amount: number }
  | { type: 'open' }
  | { type: 'settled' }
  | { type: 'flip'; index: number }
  | { type: 'revealAll' }
  | { type: 'flipsDone' }
  | { type: 'backDone' }
  | { type: 'skip' };

export function initialOpeningState(cardCount: number, hasBack: boolean): OpeningState {
  return { phase: 'sealed', tear: 0, revealed: Array.from({ length: cardCount }, () => false), hasBack, backRevealed: false, skipped: false };
}

export const allRevealed = (s: Pick<OpeningState, 'revealed'>): boolean => s.revealed.every(Boolean);

/** Skip is offered until the summary. */
export const canSkip = (s: Pick<OpeningState, 'phase'>): boolean => s.phase !== 'summary';

/** Cards may be flipped (queued while they are still flying out). */
export const canFlip = (s: Pick<OpeningState, 'phase'>): boolean => s.phase === 'opening' || s.phase === 'revealing';

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

function toSummary(s: OpeningState, skipped: boolean): OpeningState {
  return { ...s, phase: 'summary', tear: 1, revealed: s.revealed.map(() => true), backRevealed: true, skipped: s.skipped || skipped };
}

export function openingReducer(s: OpeningState, e: OpeningEvent): OpeningState {
  switch (e.type) {
    case 'tear': {
      if (s.phase !== 'sealed' && s.phase !== 'tearing') return s;
      const tear = clamp01(e.amount);
      const phase: OpeningPhase = tear > 0 ? 'tearing' : 'sealed';
      return tear === s.tear && phase === s.phase ? s : { ...s, phase, tear };
    }
    case 'open':
      if (s.phase !== 'sealed' && s.phase !== 'tearing') return s;
      return { ...s, phase: 'opening', tear: 1 };
    case 'settled':
      return s.phase === 'opening' ? { ...s, phase: 'revealing' } : s;
    case 'flip': {
      if (!canFlip(s) || !Number.isInteger(e.index) || e.index < 0 || e.index >= s.revealed.length || s.revealed[e.index]) return s;
      const revealed = s.revealed.slice();
      revealed[e.index] = true;
      return { ...s, revealed };
    }
    case 'revealAll':
      if (!canFlip(s) || allRevealed(s)) return s;
      return { ...s, revealed: s.revealed.map(() => true) };
    case 'flipsDone':
      if (s.phase !== 'revealing' || !allRevealed(s)) return s;
      return s.hasBack && !s.backRevealed ? { ...s, phase: 'backDrop' } : toSummary(s, false);
    case 'backDone':
      return s.phase === 'backDrop' ? toSummary(s, false) : s;
    case 'skip':
      return s.phase === 'summary' ? s : toSummary(s, true);
  }
}

/**
 * State after a reload, a crash or coming back to the screen: an opening that had started is
 * shown as its summary (the cards are owned already, nothing is replayed or lost); a pack that
 * was never torn stays sealed.
 */
export function restoreOpeningState(saved: OpeningState): OpeningState {
  if (saved.phase === 'sealed' || saved.phase === 'tearing') return { ...saved, phase: 'sealed', tear: 0, skipped: false };
  if (saved.phase === 'summary') return saved;
  return toSummary(saved, true);
}
