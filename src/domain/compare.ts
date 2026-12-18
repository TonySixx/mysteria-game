import { isHiddenCard } from './cards';
import type { GameSnapshot, PlayerState } from './snapshot';

/**
 * Differences in exactly the fields the server's replay guarantee covers (PROTOCOL.md §5.5):
 * hero health, mana/maxMana, hand order + instanceIds, deck sizes, boards (order, id, attack,
 * health, maxHealth, taunt, divine shield, frozen), secret ids, plus active side and result.
 * After the event queue drains the director adopts the authoritative snapshot anyway; a
 * non-empty diff here means the client model and the stream disagree (reported as a desync).
 * Fields without events (hand costs, ability used, attack readiness, overload) are adopted
 * silently and are NOT compared.
 */
export function diffSnapshots(a: GameSnapshot, b: GameSnapshot): string[] {
  const diffs: string[] = [];
  if (a.activeSide !== b.activeSide) diffs.push(`activeSide ${a.activeSide} != ${b.activeSide}`);
  if ((a.result?.winner ?? null) !== (b.result?.winner ?? null)) diffs.push('result');
  for (const side of ['self', 'opponent'] as const) diffPlayer(side, a.players[side], b.players[side], diffs);
  return diffs;
}

function diffPlayer(side: string, a: PlayerState, b: PlayerState, out: string[]): void {
  const p = (field: string) => `${side}.${field}`;
  if (a.hero.health !== b.hero.health) out.push(`${p('hero.health')} ${a.hero.health} != ${b.hero.health}`);
  if (a.mana !== b.mana || a.maxMana !== b.maxMana) out.push(`${p('mana')} ${a.mana}/${a.maxMana} != ${b.mana}/${b.maxMana}`);
  if (a.deckSize !== b.deckSize) out.push(`${p('deckSize')} ${a.deckSize} != ${b.deckSize}`);
  const secretIds = (x: PlayerState) => x.secrets.map((s) => s.instanceId ?? '?').join(',');
  if (secretIds(a) !== secretIds(b)) out.push(`${p('secrets')} [${secretIds(a)}] != [${secretIds(b)}]`);

  if (a.hand.length !== b.hand.length) {
    out.push(`${p('hand.length')} ${a.hand.length} != ${b.hand.length}`);
  } else {
    a.hand.forEach((card, i) => {
      const other = b.hand[i];
      if (card.instanceId !== other.instanceId) out.push(`${p(`hand[${i}].id`)}`);
      else if (!isHiddenCard(card) && !isHiddenCard(other) && card.name !== other.name) out.push(`${p(`hand[${i}]`)} ${card.name} != ${other.name}`);
    });
  }

  if (a.board.length !== b.board.length) {
    out.push(`${p('board.length')} ${a.board.length} != ${b.board.length}`);
    return;
  }
  a.board.forEach((unit, i) => {
    const other = b.board[i];
    const at = p(`board[${i}]`);
    if (unit.instanceId !== other.instanceId) out.push(`${at}.id ${unit.instanceId} != ${other.instanceId}`);
    else {
      if (unit.attack !== other.attack || unit.health !== other.health || unit.maxHealth !== other.maxHealth) {
        out.push(`${at} ${unit.attack}/${unit.health}/${unit.maxHealth} != ${other.attack}/${other.health}/${other.maxHealth}`);
      }
      if (unit.taunt !== other.taunt || unit.divineShield !== other.divineShield || unit.frozen !== other.frozen) {
        out.push(`${at}.keywords`);
      }
    }
  });
}
