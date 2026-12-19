import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import { ScriptBuilder, devCard, devUnit, type BatchBuilder, type MatchScript } from '../scripts/scriptBuilder';

/**
 * Mana lab scenarios (`?v2=1&dev=mana&state=<id>`): one animated cycle through every mana state
 * the game has, and static states for look checks against references/C/battlefield.png.
 */

export const CARDS = {
  cheap: devCard('Frostbolt', 'frostbolt', { type: 'spell', rarity: 'common', cost: 2, effect: 'Deal 3 damage and freeze.' }),
  mid: devCard('Holy Nova', 'holyNova', { type: 'spell', rarity: 'rare', cost: 4, effect: 'Deal 2 damage to all enemies. Restore 2 health to all friends.' }),
  dear: devUnit('Fire Dragon', 'fireDragon', 8, 12, { rarity: 'legendary', cost: 9 }),
  surge: devCard('Lightning Bolt', 'lightningBolt', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Deal 3 damage. Overload: 2.' }),
  coin: devCard('The Coin', 'manaCoin', { type: 'spell', rarity: null, cost: 0, effect: 'Gain 1 Mana Crystal' }),
  coin2: devCard('The Coin', 'manaCoin', { type: 'spell', rarity: null, cost: 0, effect: 'Gain 1 Mana Crystal' }),
  squire: devUnit('Holy Defender', 'holyDefender', 4, 6, { rarity: 'common', cost: 2, taunt: true }),
  giant: devUnit('Frost Giant', 'frostGiant', 6, 8, { rarity: 'epic', cost: 6 }),
} as const;

const hidden = (prefix: string, n: number): HandCard[] => Array.from({ length: n }, (_, i) => ({ instanceId: `${prefix}-${i}`, hidden: true }) as HandCard);

interface ManaSide {
  mana: number;
  maxMana: number;
  pendingOverload?: number;
  pendingBonusMana?: number;
}

function snapshot(id: string, turn: number, active: Side, self: ManaSide, opponent: ManaSide, hand: HandCard[]): GameSnapshot {
  return createSnapshot({
    gameId: id,
    turn,
    activeSide: active,
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage', health: 27 }), deckSize: 14, hand, ...self }),
      opponent: createPlayer('opponent', { username: 'Elder Thorne', hero: createHero({ heroId: 3, image: 'seer', health: 24 }), deckSize: 11, hand: hidden('opp', 5), ...opponent }),
    },
  });
}

const mana = (b: BatchBuilder, side: Side, value: number, maxMana: number, reason: string) =>
  b.push('manaChanged', { side, mana: value, maxMana, delta: value - b.snapshot.players[side].mana, pendingOverload: b.snapshot.players[side].pendingOverload, reason, source: null });

/** Every state in a loop: fill, spend, The Coin, overload, bonus mana, the opponent's turn. */
function cycle(): MatchScript {
  const hand = [CARDS.cheap, CARDS.mid, CARDS.surge, CARDS.coin, CARDS.coin2, CARDS.dear, CARDS.squire];
  const initial = snapshot('mana-cycle', 8, 'opponent', { mana: 0, maxMana: 4 }, { mana: 1, maxMana: 4 }, hand);
  return new ScriptBuilder(initial)
    .batch(1200, (b) => b.turn('self', 9, 5))
    .batch(1600, (b) => b.playUnit('self', CARDS.squire, 0))
    .batch(1500, (b) => b.spell('self', CARDS.coin, {}, (s) => mana(s, 'self', 4, 5, 'coin')))
    .batch(1500, (b) =>
      b.spell('self', CARDS.surge, {}, (s) => {
        s.push('overloadScheduled', { side: 'self', amount: 2, total: 2, source: null });
      }),
    )
    .batch(1500, (b) => b.push('bonusManaScheduled', { side: 'self', amount: 1, total: 1, source: null }))
    .batch(1800, (b) => b.turn('opponent', 10, 5))
    .batch(1500, (b) => mana(b, 'opponent', 1, 5, 'cardPlayed'))
    .batch(1800, (b) => {
      // Turn start with the bonus and the overload: +1 crystal, +1 bonus, −2 locked (server order).
      b.push('turnEnded', { side: 'opponent' });
      b.push('turnStarted', { side: 'self', turn: 11 });
      mana(b, 'self', 6, 6, 'turnStart');
      mana(b, 'self', 7, 6, 'bonusMana');
      mana(b, 'self', 5, 6, 'overload');
    })
    .batch(1500, (b) => b.spell('self', CARDS.coin2, {}, (s) => mana(s, 'self', 6, 6, 'coin')))
    .batch(1200, (b) => mana(b, 'self', 7, 6, 'effect'))
    .batch(1600, (b) => b.spell('self', CARDS.mid, {}, () => undefined))
    .batch(1400, (b) => mana(b, 'self', 0, 6, 'cardPlayed'))
    .build('mana-cycle', 'Mana: every state', 'Fill, spend, The Coin, overload, bonus mana, the opponent turn, temporary mana above the crystals.');
}

/** A state that stays (look checks): one far-off empty push keeps the mock connection happy. */
function still(id: string, title: string, initial: GameSnapshot): MatchScript {
  return new ScriptBuilder(initial).batch(3_600_000, () => undefined).build(id, title, 'Static state for look checks.');
}

const referenceHand = [CARDS.cheap, CARDS.mid, CARDS.surge, CARDS.dear];

export const MANA_SCRIPTS: readonly MatchScript[] = [
  cycle(),
  still('mana-reference', 'Mana: reference (7/10 vs 0/10)', snapshot('mana-reference', 14, 'self', { mana: 7, maxMana: 10 }, { mana: 0, maxMana: 10 }, referenceHand)),
  still('mana-overload', 'Mana: overload pending (3/6, 2 locked)', snapshot('mana-overload', 12, 'self', { mana: 3, maxMana: 6, pendingOverload: 2 }, { mana: 5, maxMana: 8, pendingBonusMana: 2 }, referenceHand)),
  still('mana-bonus', 'Mana: temporary mana (8/7)', snapshot('mana-bonus', 13, 'self', { mana: 8, maxMana: 7 }, { mana: 2, maxMana: 9, pendingOverload: 1 }, referenceHand)),
  still('mana-full', 'Mana: 10/10 vs 10/10', snapshot('mana-full', 20, 'self', { mana: 10, maxMana: 10 }, { mana: 10, maxMana: 10 }, referenceHand)),
  still('mana-first', 'Mana: first turn (1/1 vs 0/0)', snapshot('mana-first', 1, 'self', { mana: 1, maxMana: 1 }, { mana: 0, maxMana: 0 }, referenceHand)),
];
