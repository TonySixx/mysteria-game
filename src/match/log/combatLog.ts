import { isHiddenCard, type CardFace, type HandCard } from '../../domain/cards';
import type { EntityRef } from '../../domain/entities';
import type { GameEvent } from '../../domain/events';
import type { GameSnapshot } from '../../domain/snapshot';
import type { InstanceId, Side } from '../../domain/types';

/**
 * Structured combat log (PROTOCOL §10.8: built from events, never from the legacy HTML strings).
 * Entries are data, not markup: the HUD renders each part with its own style, so player names
 * are coloured by side relative to the viewer (fixes B9) and nothing is ever injected as HTML.
 */
export type LogPart =
  | { kind: 'text'; text: string }
  /** A player name (coloured by side). */
  | { kind: 'player'; side: Side; text: string }
  /** A card / unit name (hover → inspect `ref`). */
  | { kind: 'card'; text: string; ref: EntityRef | null; cardType: CardFace['type'] | null }
  | { kind: 'number'; text: string; style: 'damage' | 'heal' | 'mana' };

/**
 * Style of a log segment. The server's styles (protocol v2 combat log): 'selfName',
 * 'opponentName', 'spellName', 'damage', 'heal', 'buff', 'mana', … — unknown styles render plain.
 * Lines built from events (v1 servers) also use 'cardName' for units.
 */
export type CombatLogStyle = 'selfName' | 'opponentName' | 'spellName' | 'cardName' | 'damage' | 'heal' | 'buff' | 'mana' | (string & {});

export interface LogSegment {
  text: string;
  style: CombatLogStyle | null;
}

/** What the event-built (v1 fallback) lines add: whose action, an icon, and parts with references. */
export interface LogDetail {
  seq: number;
  /** Whose action (for the row's accent); null for neutral lines. */
  side: Side | null;
  icon: 'turn' | 'play' | 'attack' | 'damage' | 'heal' | 'death' | 'secret' | 'power' | 'card' | 'control' | 'gameOver';
  parts: LogPart[];
}

/**
 * One combat log line (HUD). From the server's log (`batch.combatLog`, protocol v2) when it sends
 * one, else built from the events. Plain data, never HTML.
 */
export interface LogEntry extends Partial<LogDetail> {
  id: number;
  /** The whole line as plain text. */
  text: string;
  /** The line in styled pieces (concatenated = `text`). */
  segments?: LogSegment[];
}

/** Segments of an event-built line. */
export function segmentsOf(parts: readonly LogPart[]): LogSegment[] {
  return parts.map((p): LogSegment => {
    switch (p.kind) {
      case 'text':
        return { text: p.text, style: null };
      case 'player':
        return { text: p.text, style: p.side === 'self' ? 'selfName' : 'opponentName' };
      case 'card':
        return { text: p.text, style: p.cardType === 'unit' ? 'cardName' : 'spellName' };
      case 'number':
        return { text: p.text, style: p.style };
    }
  });
}

/** A full entry for an event-built line. */
export function entryOf(id: number, detail: LogDetail): LogEntry {
  const segments = segmentsOf(detail.parts);
  return { id, text: segments.map((x) => x.text).join(''), segments, ...detail };
}

/** Reads the server's combat log lines of a push defensively (protocol v2; absent on v1). */
export function serverLogLines(raw: unknown): Array<{ text: string; segments?: LogSegment[] }> | null {
  if (!Array.isArray(raw)) return null;
  const out: Array<{ text: string; segments?: LogSegment[] }> = [];
  for (const line of raw) {
    if (typeof line !== 'object' || line === null) continue;
    const l = line as { text?: unknown; segments?: unknown };
    const segments = Array.isArray(l.segments)
      ? l.segments
          .filter((x): x is { text: string; style?: unknown } => typeof x === 'object' && x !== null && typeof (x as { text?: unknown }).text === 'string')
          .map((x) => ({ text: x.text, style: typeof x.style === 'string' ? x.style : null }))
      : undefined;
    const text = typeof l.text === 'string' ? l.text : segments ? segments.map((x) => x.text).join('') : '';
    if (text) out.push(segments ? { text, segments } : { text });
  }
  return out;
}

export const MAX_LOG = 200;

export interface LogContext {
  /** Board right AFTER the event was applied. */
  presented: GameSnapshot;
  card(id: InstanceId | null | undefined): CardFace | undefined;
}

const text = (t: string): LogPart => ({ kind: 'text', text: t });

function player(side: Side, s: GameSnapshot): LogPart {
  const name = s.players[side].username || (side === 'self' ? 'You' : 'Opponent');
  return { kind: 'player', side, text: name };
}

function nameOf(ref: EntityRef | null, ctx: LogContext): LogPart {
  if (!ref) return text('something');
  if (ref.kind === 'hero') return player(ref.side, ctx.presented);
  const face = ctx.card(ref.id);
  return { kind: 'card', text: face?.name ?? 'a card', ref, cardType: face?.type ?? null };
}

function cardPart(card: HandCard, side: Side): LogPart {
  if (isHiddenCard(card)) return text(card.type === 'secret' ? 'a secret' : 'a card');
  const ref: EntityRef | null = card.instanceId ? { kind: 'card', side, id: card.instanceId } : null;
  return { kind: 'card', text: card.name, ref, cardType: card.type };
}

/** One log line for an event, or null when the event is not worth a line. */
export function describeEvent(e: GameEvent, ctx: LogContext): LogDetail | null {
  const s = ctx.presented;
  switch (e.type) {
    case 'turnStarted':
      return { seq: e.seq, side: e.side, icon: 'turn', parts: [text(`Turn ${e.turn}: `), player(e.side, s)] };
    case 'cardPlayed':
      return { seq: e.seq, side: e.side, icon: 'play', parts: [player(e.side, s), text(' played '), cardPart(e.card, e.side), ...(e.target ? [text(' on '), nameOf(e.target, ctx)] : [])] };
    case 'heroAbilityUsed':
      return { seq: e.seq, side: e.side, icon: 'power', parts: [player(e.side, s), text(' used '), { kind: 'card', text: e.abilityName ?? 'Hero Power', ref: null, cardType: null }] };
    case 'attackDeclared':
      return e.target ? { seq: e.seq, side: e.attacker.side, icon: 'attack', parts: [nameOf(e.attacker, ctx), text(' attacks '), nameOf(e.target, ctx)] } : null;
    case 'attackMissed':
      return { seq: e.seq, side: e.attacker.side, icon: 'attack', parts: [nameOf(e.attacker, ctx), text(' missed '), nameOf(e.target, ctx)] };
    case 'damage':
      return {
        seq: e.seq,
        side: null,
        icon: 'damage',
        parts: [nameOf(e.target, ctx), text(' takes '), { kind: 'number', text: String(e.amount), style: 'damage' }, text(e.cause === 'fatigue' ? ' fatigue damage' : ' damage'), ...(e.source && e.cause !== 'fatigue' ? [text(' from '), nameOf(e.source, ctx)] : [])],
      };
    case 'heal':
      return { seq: e.seq, side: null, icon: 'heal', parts: [nameOf(e.target, ctx), text(' is healed for '), { kind: 'number', text: String(e.amount), style: 'heal' }] };
    case 'unitDied':
      return { seq: e.seq, side: e.unit.side, icon: 'death', parts: [{ kind: 'card', text: e.card.name, ref: e.unit, cardType: 'unit' }, text(' died')] };
    case 'unitRemoved':
      return { seq: e.seq, side: e.unit.side, icon: 'death', parts: [{ kind: 'card', text: e.card.name, ref: e.unit, cardType: 'unit' }, text(' vanished')] };
    case 'secretTriggered':
      return { seq: e.seq, side: e.side, icon: 'secret', parts: [text('Secret revealed: '), { kind: 'card', text: e.secret.name, ref: null, cardType: 'secret' }] };
    case 'spellCountered':
      return { seq: e.seq, side: e.side, icon: 'secret', parts: [text('Spell countered')] };
    case 'cardBurned':
      return { seq: e.seq, side: e.side, icon: 'card', parts: [player(e.side, s), text("'s hand is full: "), cardPart(e.card, e.side), text(' burned')] };
    case 'fatigue':
      return { seq: e.seq, side: e.side, icon: 'card', parts: [player(e.side, s), text(' has no cards left')] };
    case 'cardStolen':
      return { seq: e.seq, side: e.to, icon: 'card', parts: [player(e.to, s), text(' stole '), cardPart(e.card, e.to), ...(e.burned ? [text(' (burned, hand full)')] : [])] };
    case 'controlChanged':
      return { seq: e.seq, side: e.to, icon: 'control', parts: [player(e.to, s), text(e.reason === 'mirageExpired' ? ' got back ' : ' took control of '), nameOf(e.unit, ctx)] };
    case 'unitTransformed':
      return { seq: e.seq, side: e.unit.side, icon: 'control', parts: [nameOf(e.unit, ctx), text(' turned into '), { kind: 'card', text: e.into.name, ref: null, cardType: 'unit' }] };
    case 'unitReturnedToHand':
      return { seq: e.seq, side: e.side, icon: 'control', parts: [cardPart(e.card, e.side), text(' returned to the hand')] };
    case 'heroHealthSwapped':
      return { seq: e.seq, side: null, icon: 'control', parts: [text('The heroes swapped health')] };
    case 'gameOver':
      return {
        seq: e.seq,
        side: e.winner === 'draw' ? null : e.winner,
        icon: 'gameOver',
        parts: e.winner === 'draw' ? [text('The game ended in a draw')] : [player(e.winner, s), text(e.reason === 'surrender' ? ' wins (surrender)' : e.reason === 'disconnect' ? ' wins (opponent left)' : ' wins')],
      };
    default:
      return null;
  }
}
