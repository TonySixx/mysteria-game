import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot, type GameSnapshot, type SecretState } from '../../domain/snapshot';
import type { Side } from '../../domain/types';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from '../scripts/scriptBuilder';

/**
 * Board scenarios of the playground (WP-BOARD): static compositions for look-compare-fix rounds
 * against references/C/battlefield.png and a full 7 v 7 board for performance checks. They run
 * through the same director as the scripts in src/dev/scripts.
 */

function hidden(prefix: string, n: number): HandCard[] {
  return Array.from({ length: n }, (_, i) => ({ instanceId: `${prefix}-${i}`, hidden: true }) as HandCard);
}

function secrets(side: Side, n: number): SecretState[] {
  return Array.from({ length: n }, (_, i) => ({
    instanceId: `${side}-secret-${i}`,
    card: side === 'self' ? devCard('Counterspell', 'counterspell', { type: 'secret', rarity: 'rare', cost: 3, effect: 'Counter the next spell.' }) : null,
  }));
}

function referenceBoard(): MatchScript {
  const self = [
    devUnit('Fire Dragon', 'fireDragon', 8, 12, { rarity: 'legendary', cost: 8 }),
    devUnit('Light Champion', 'lightChampion', 5, 8, { rarity: 'epic', cost: 6, divineShield: true }),
    devUnit('Phoenix', 'phoenix', 7, 9, { rarity: 'legendary', cost: 7 }),
    devUnit('Freezing Dragon', 'freezingDragon', 6, 10, { rarity: 'epic', cost: 7 }),
  ];
  const opponent = [
    devUnit('Chaos Lord', 'chaosLord', 7, 8, { rarity: 'epic', cost: 6 }),
    devUnit('Earth Golem', 'earthGolem', 5, 9, { rarity: 'rare', cost: 5, taunt: true }),
    devUnit('Water Elemental', 'waterElemental', 6, 11, { rarity: 'rare', cost: 6 }),
    devUnit('Shadow Assassin', 'shadowAssassin', 4, 2, { rarity: 'rare', cost: 3 }),
    devUnit('Spirit Guardian', 'spiritGuardian', 3, 5, { rarity: 'common', cost: 3 }),
  ];
  const hand = [
    devCard('Frostbolt', 'frostbolt', { type: 'spell', rarity: 'common', cost: 2, effect: 'Deal 3 damage and freeze.' }),
    devCard('Holy Nova', 'holyNova', { type: 'spell', rarity: 'rare', cost: 4, effect: 'Deal 2 damage to all enemies. Restore 2 health to all friends.' }),
    devCard('Lightning Bolt', 'lightningBolt', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Deal 3 damage.' }),
    devUnit('Holy Defender', 'holyDefender', 4, 6, { rarity: 'common', cost: 6, taunt: true }),
  ];
  let initial: GameSnapshot = createSnapshot({
    gameId: 'board-reference',
    turn: 14,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage', health: 27 }), mana: 7, maxMana: 10, deckSize: 14, hand }),
      opponent: createPlayer('opponent', {
        username: 'Elder Thorne',
        hero: createHero({ heroId: 3, image: 'seer', health: 24 }),
        mana: 0,
        maxMana: 10,
        deckSize: 11,
        hand: hidden('ref-opp', 6),
        secrets: secrets('opponent', 3),
      }),
    },
  });
  initial = withBoard(initial, 'self', self);
  initial = withBoard(initial, 'opponent', opponent);
  // Frostbolt and Lightning Bolt aim at an enemy character (server hint), so the hand's aim path shows.
  const enemies = [...opponent.map((u) => unitRef('opponent', u.instanceId)), heroRef('opponent')];
  const aimed = { mode: 'chosen', required: true, validTargets: enemies, targetClass: 'enemyCharacter' } as const;
  initial = { ...initial, hints: { targeting: { [hand[0].instanceId as string]: aimed, [hand[2].instanceId as string]: aimed } } };
  const dragon = unitRef('self', self[0].instanceId);
  const golem = unitRef('opponent', opponent[1].instanceId);
  return new ScriptBuilder(initial)
    .batch(4000, (b) => b.damage(golem, 1, dragon))
    .build('board-reference', 'Board: reference composition', 'Static board like references/C/battlefield.png (4 v 5, 3 enemy secrets, 4 cards, 7/10 mana).');
}

function fullBoard(): MatchScript {
  const names: Array<[string, string]> = [
    ['Ancient Guardian', 'ancientGuardian'],
    ['Arcane Berserker', 'arcaneBerserker'],
    ['Blood Knight', 'bloodKnight'],
    ['Crystal Guardian', 'crystalGuardian'],
    ['Elven Commander', 'elvenCommander'],
    ['Frost Giant', 'frostGiant'],
    ['Lava Golem', 'lavaGolem'],
    ['Mana Wyrm', 'manaWyrm'],
    ['Mountain Giant', 'mountainGiant'],
    ['Runic Warden', 'runicWarden'],
    ['Soul Harvester', 'soulHarvester'],
    ['Time Weaver', 'timeWeaver'],
    ['Twilight Guardian', 'twilightGuardian'],
    ['Wolf Warrior', 'wolfWarrior'],
  ];
  const rarities = ['common', 'rare', 'epic', 'legendary'] as const;
  const units = names.map(([name, image], i) =>
    devUnit(name, image, 2 + (i % 6), 3 + ((i * 3) % 7), { rarity: rarities[i % 4], cost: 2 + (i % 7), taunt: i % 5 === 0, divineShield: i % 4 === 1 }),
  );
  // A full own hand (10) for the with-hand draw-call budget.
  const hand: HandCard[] = names.slice(0, 10).map(([name, image], i) =>
    i % 3 === 1
      ? devCard(`${name} Spell`, image, { type: 'spell', rarity: rarities[i % 4], cost: 1 + (i % 9), effect: 'Deal 3 damage to a minion.' })
      : devUnit(`${name} II`, image, 1 + (i % 7), 2 + (i % 6), { rarity: rarities[i % 4], cost: 1 + (i % 9) }),
  );
  let initial: GameSnapshot = createSnapshot({
    gameId: 'board-full',
    turn: 20,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 6, image: 'frostmage', health: 18 }), mana: 10, maxMana: 10, deckSize: 4, hand, secrets: secrets('self', 2) }),
      opponent: createPlayer('opponent', { username: 'Brakk', hero: createHero({ heroId: 5, image: 'warrior', health: 21 }), mana: 0, maxMana: 10, deckSize: 6, hand: hidden('full-opp', 9), secrets: secrets('opponent', 4) }),
    },
  });
  initial = withBoard(initial, 'self', units.slice(0, 7));
  initial = withBoard(initial, 'opponent', units.slice(7));
  const builder = new ScriptBuilder(initial);
  for (let i = 0; i < 7; i += 1) {
    const attacker = unitRef('self', units[i].instanceId);
    const target = i % 3 === 2 ? heroRef('opponent') : unitRef('opponent', units[7 + ((i * 2) % 7)].instanceId);
    builder.batch(1500, (b) => b.damage(target, 1, attacker));
  }
  return builder.build('board-full', 'Board: full 7 v 7 (perf)', 'Seven units per side, secrets, full hands: the medium-tier 60 fps check.');
}

/**
 * Played cards on the table (cue `card.play`): the opponent plays a unit, an aimed Fireball that
 * kills a unit, a hidden secret, then a legendary; my own spell follows without a drag.
 */
function playedCards(): MatchScript {
  const self = [devUnit('Light Champion', 'lightChampion', 5, 6, { rarity: 'epic', cost: 6 }), devUnit('Phoenix', 'phoenix', 4, 5, { rarity: 'rare', cost: 5 })];
  const opponent = [devUnit('Earth Golem', 'earthGolem', 5, 9, { rarity: 'rare', cost: 5 }), devUnit('Spirit Guardian', 'spiritGuardian', 3, 5, { cost: 3 })];
  const golem = devUnit('Water Elemental', 'waterElemental', 6, 11, { rarity: 'rare', cost: 6 });
  const fireball = devCard('Fireball', 'fireball', { type: 'spell', rarity: 'common', cost: 4, effect: 'Deal 6 damage.' });
  const trap = devCard('Counterspell', 'counterspell', { type: 'secret', rarity: 'rare', cost: 3 });
  const dragon = devUnit('Fire Dragon', 'fireDragon', 8, 12, { rarity: 'legendary', cost: 8 });
  const bolt = devCard('Lightning Bolt', 'lightningBolt', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Deal 3 damage.' });
  const back = (c: HandCard): HandCard => ({ instanceId: c.instanceId, hidden: true }) as HandCard;
  let initial: GameSnapshot = createSnapshot({
    gameId: 'board-plays',
    turn: 9,
    activeSide: 'opponent',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage', health: 27 }), mana: 0, maxMana: 9, deckSize: 14, hand: [bolt, devCard('Frostbolt', 'frostbolt', { cost: 2 })] }),
      opponent: createPlayer('opponent', {
        username: 'Elder Thorne',
        hero: createHero({ heroId: 3, image: 'seer', health: 24 }),
        mana: 10,
        maxMana: 10,
        deckSize: 11,
        hand: [back(golem), back(fireball), ...hidden('plays-opp', 2), back(trap), back(dragon)],
      }),
    },
  });
  initial = withBoard(initial, 'self', self);
  initial = withBoard(initial, 'opponent', opponent);
  const champion = unitRef('self', self[0].instanceId);
  const spirit = unitRef('opponent', opponent[1].instanceId);
  return new ScriptBuilder(initial)
    .batch(2500, (b) => b.playUnit('opponent', golem, 1))
    .batch(2600, (b) => b.spell('opponent', fireball, { target: champion }, (s, source) => s.damage(champion, 6, source)))
    .batch(3200, (b) => b.setSecret('opponent', trap))
    .batch(2600, (b) => b.playUnit('opponent', dragon, 3))
    .batch(3500, (b) => b.turn('self', 10, 10))
    .batch(1800, (b) => b.spell('self', bolt, { target: spirit }, (s, source) => s.damage(spirit, 3, source)))
    .build('board-plays', 'Board: played cards', 'Opponent unit, aimed Fireball (kills), hidden secret, legendary; then an own spell without a drag.');
}

export const BOARD_SCENARIOS: readonly MatchScript[] = [referenceBoard(), fullBoard(), playedCards()];
