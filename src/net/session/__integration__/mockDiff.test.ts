// @vitest-environment node
/**
 * Mock fidelity differential (opt-in; review L5). Two real sessions play PvP games against the
 * real server (`./it-server.cjs`, heroes chosen per user id). At every step the player to move
 * builds candidate intents from its own snapshot (each hand card with and without each target,
 * each attack, the hero power with and without targets, End Turn), the mock's rule
 * (`mock/serverRules.validateIntent`, which `MockGameConnection` and its hints use) predicts
 * the answer, one candidate is sent through the real connection, and the real answer
 * (accepted, or the `reason` of its `rejected`) is compared. Runs only with
 *   MYSTERIA_IT_URL, IT_JWT_SECRET (as for integration.test.ts) and MYSTERIA_MOCK_DIFF=<games>.
 * MYSTERIA_MOCK_DIFF_OUT=<file> writes the confusion matrix and examples as JSON.
 */
import { writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { isHiddenCard } from '../../../domain/cards';
import type { TargetRef } from '../../../domain/entities';
import type { Intent } from '../../../domain/intents';
import type { GameSnapshot } from '../../../domain/snapshot';
import type { GameConnection, MatchMessage } from '../../GameConnection';
import { targetingOf, validateIntent } from '../../mock/serverRules';
import { closeAll, enabled, heroUser, open, TestAuth, until } from './itHelpers';

afterEach(closeAll);

const GAMES = Number(process.env.MYSTERIA_MOCK_DIFF ?? 0);
const OUT = process.env.MYSTERIA_MOCK_DIFF_OUT ?? '';

/** Small seeded generator (mulberry32) for the choice of candidates. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Tab {
  conn: GameConnection;
  board: () => GameSnapshot;
  messages: MatchMessage[];
}

function candidates(s: GameSnapshot): Intent[] {
  const self = s.players.self;
  const opp = s.players.opponent;
  const all: TargetRef[] = [
    { kind: 'hero', side: 'opponent' },
    { kind: 'hero', side: 'self' },
    ...opp.board.map((u): TargetRef => ({ kind: 'unit', side: 'opponent', id: u.instanceId })),
    ...self.board.map((u): TargetRef => ({ kind: 'unit', side: 'self', id: u.instanceId })),
  ];
  const out: Intent[] = [];
  self.hand.forEach((c, handIndex) => {
    if (isHiddenCard(c) || c.instanceId === null) return;
    out.push({ type: 'playCard', intentId: '', cardId: c.instanceId, handIndex });
    if (targetingOf(s, c.name, c.type !== 'unit')) for (const target of all) out.push({ type: 'playCard', intentId: '', cardId: c.instanceId, handIndex, target });
  });
  for (const u of self.board) {
    out.push({ type: 'attack', intentId: '', attackerId: u.instanceId, target: { kind: 'hero', side: 'opponent' } });
    for (const e of opp.board) out.push({ type: 'attack', intentId: '', attackerId: u.instanceId, target: { kind: 'unit', side: 'opponent', id: e.instanceId } });
  }
  out.push({ type: 'heroPower', intentId: '' });
  for (const target of all) out.push({ type: 'heroPower', intentId: '', target });
  return out;
}

/** The real answer to `intentId`: 'accepted', a rejection reason, or 'noAnswer'. */
async function answerOf(tab: Tab, intentId: string, from: number): Promise<string> {
  let answer: string | null = null;
  await until(
    'an answer',
    () => {
      for (const m of tab.messages.slice(from)) {
        if (m.type === 'rejected' && m.intentId === intentId) answer = m.reason ?? m.code ?? 'refused';
        else if (m.type === 'batch' && m.accepted?.includes(intentId)) answer = 'accepted';
      }
      return answer !== null;
    },
    8000,
  ).catch(() => undefined);
  return answer ?? 'noAnswer';
}

describe.runIf(enabled && GAMES > 0)('mock rules vs the real server (differential)', () => {
  it(`agrees on every intent over ${GAMES} games`, { timeout: 60 * 60_000 }, async () => {
    const matrix: Record<string, Record<string, number>> = {};
    const examples: Record<string, unknown[]> = {};
    let n = 0;
    for (let g = 0; g < GAMES; g++) {
      const rng = random(77 + g);
      const a = open(new TestAuth(heroUser(g % 6)));
      const b = open(new TestAuth(heroUser((g * 3 + 1) % 6)));
      await until('connected', () => a.status$.get().connection === 'connected' && b.status$.get().connection === 'connected');
      const pa = a.findGame();
      await until('searching', () => a.status$.get().activity.kind === 'searching');
      const pb = b.findGame();
      const [ra, rb] = await Promise.all([pa, pb]);
      if (!ra.ok || !rb.ok) throw new Error('no game');
      const tabs: Tab[] = [ra.start, rb.start].map((start) => {
        const messages: MatchMessage[] = [];
        let board = start.snapshot;
        start.connection.subscribe((m) => {
          messages.push(m);
          if (m.type === 'batch' || m.type === 'snapshot') board = m.snapshot;
        });
        return { conn: start.connection, board: () => board, messages };
      });
      for (let step = 0; step < 250; step++) {
        await until('a turn', () => tabs.some((t) => t.board().result !== null || t.board().activeSide === 'self'), 15_000);
        if (tabs.some((t) => t.board().result !== null)) break;
        const tab = tabs.find((t) => t.board().activeSide === 'self')!;
        const snap = tab.board();
        const judged = candidates(snap).map((c) => ({ c, mock: validateIntent({ ...c, intentId: 'judge' }, snap) ?? 'accepted' }));
        const refused = judged.filter((x) => x.mock !== 'accepted');
        const accepted = judged.filter((x) => x.mock === 'accepted');
        const roll = rng();
        const pick =
          roll < 0.5 && refused.length > 0
            ? refused[Math.floor(rng() * refused.length)]
            : roll < 0.93 && accepted.length > 0
              ? accepted[Math.floor(rng() * accepted.length)]
              : { c: { type: 'endTurn', intentId: '' } as Intent, mock: validateIntent({ type: 'endTurn', intentId: 'judge' }, snap) ?? 'accepted' };
        const intent = { ...pick.c, intentId: `md${++n}` } as Intent;
        const from = tab.messages.length;
        tab.conn.send(intent);
        const real = await answerOf(tab, intent.intentId, from);
        const key = `${intent.type}${'target' in intent && intent.target ? '+target' : ''}`;
        const cell = `${pick.mock} -> ${real}`;
        (matrix[key] ??= {})[cell] = (matrix[key][cell] ?? 0) + 1;
        if (pick.mock !== real && (examples[cell] ??= []).length < 3) {
          const card = intent.type === 'playCard' ? snap.players.self.hand.find((c) => c.instanceId === intent.cardId) : undefined;
          examples[cell].push({ intent: { ...intent, intentId: undefined }, card: card && !isHiddenCard(card) ? { name: card.name, type: card.type, cost: card.manaCost } : undefined, mana: snap.players.self.mana });
        }
      }
      a.close();
      b.close();
    }
    let agree = 0;
    let total = 0;
    for (const cells of Object.values(matrix)) {
      for (const [cell, count] of Object.entries(cells)) {
        total += count;
        const [mock, real] = cell.split(' -> ');
        if (mock === real) agree += count;
      }
    }
    const result = { games: GAMES, intents: total, agree, disagree: total - agree, matrix, examples };
    if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 2));
    expect({ disagree: result.disagree, examples }).toEqual({ disagree: 0, examples: {} });
  });
});
