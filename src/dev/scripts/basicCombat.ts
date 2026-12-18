import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from './scriptBuilder';

/**
 * Reference sequence for the playground: summon, trades, a Fireball to the face, a deathrattle
 * summon, a hero-power heal, a Divine Shield pop and deaths on both sides — every core beat type.
 */
function build(): MatchScript {
  const fireDragon = devUnit('Fire Dragon', 'fireDragon', 6, 7, { rarity: 'legendary', cost: 7, taunt: true });
  const warrior = devUnit('Aggressive Warrior', 'aggressiveWarrior', 6, 3, { rarity: 'common', cost: 4 });
  const assassin = devUnit('Shadow Assassin', 'shadowAssassin', 4, 2, { rarity: 'rare', cost: 3 });
  const phoenix = devUnit('Phoenix', 'phoenix', 4, 3, { rarity: 'legendary', cost: 4 });
  const hatchling = devUnit('Phoenix Hatchling', 'phoenixHatchling', 2, 2, { rarity: 'legendary', cost: 2 });
  const champion = devUnit('Light Champion', 'lightChampion', 5, 5, { rarity: 'uncommon', cost: 6, divineShield: true });
  const fireball = devCard('Fireball', 'fireball', { type: 'spell', rarity: 'uncommon', cost: 4, effect: 'Deal 6 damage to enemy hero' });
  const coin = devCard('The Coin', 'coinImage', { type: 'spell', rarity: null, cost: 0, effect: 'Gain 1 Mana Crystal' });
  const intellect = devCard('Arcane Intellect', 'arcaneIntellect', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Draw 2 cards' });

  let initial = createSnapshot({
    gameId: 'playground',
    turn: 8,
    activeSide: 'opponent',
    players: {
      self: createPlayer('self', {
        username: 'Ignis',
        hero: createHero({ heroId: 1, image: 'mage' }),
        maxMana: 7,
        deckSize: 18,
        hand: [fireball, coin],
      }),
      opponent: createPlayer('opponent', {
        username: 'Sister Maren',
        hero: createHero({
          heroId: 2,
          image: 'priest',
          ability: { name: 'Lesser Heal', description: 'Restore 2 health to your hero', cost: 2, usedThisTurn: false },
        }),
        maxMana: 7,
        deckSize: 17,
        hand: [
          { instanceId: 'opp-hand-1', hidden: true },
          { instanceId: 'opp-hand-2', hidden: true },
          { instanceId: champion.instanceId, hidden: true },
        ],
      }),
    },
  });
  initial = withBoard(initial, 'self', [fireDragon]);
  initial = withBoard(initial, 'opponent', [warrior, assassin]);

  const dragon = unitRef('self', fireDragon.instanceId);
  const brute = unitRef('opponent', warrior.instanceId);
  const shadow = unitRef('opponent', assassin.instanceId);
  const phx = unitRef('self', phoenix.instanceId);
  const hatch = unitRef('self', hatchling.instanceId);
  const champ = unitRef('opponent', champion.instanceId);

  return new ScriptBuilder(initial)
    .batch(600, (b) => b.turn('self', 9, 8).draw('self', phoenix))
    .batch(1400, (b) => b.playUnit('self', phoenix, 1))
    .batch(1600, (b) => b.attack(dragon, shadow))
    .batch(1600, (b) => b.castSpell('self', fireball, (s, source) => s.damage(heroRef('opponent'), 6, source)))
    .batch(1600, (b) => {
      b.attack(phx, brute);
      b.push('triggered', { source: phx, name: 'Phoenix', trigger: 'deathrattle' });
      b.push('unitSummoned', { side: 'self', unit: hatchling, position: 1, reason: 'summoned', source: phx });
    })
    .batch(1400, (b) => b.turn('opponent', 9, 8).draw('opponent', { instanceId: 'opp-draw-1', hidden: true }))
    .batch(1600, (b) => {
      b.push('cardPlayed', { side: 'opponent', card: champion, handIndex: 2, cost: 6, extraCost: 0 });
      b.push('manaChanged', { side: 'opponent', mana: 2, maxMana: 8, delta: -6, pendingOverload: 0, reason: 'cardPlayed', source: null });
      b.push('unitSummoned', { side: 'opponent', unit: champion, position: 0, reason: 'played', source: null });
    })
    .batch(1600, (b) => {
      b.push('heroAbilityUsed', { side: 'opponent', heroId: 2, abilityName: 'Lesser Heal', cost: 2 });
      b.push('manaChanged', { side: 'opponent', mana: 0, maxMana: 8, delta: -2, pendingOverload: 0, reason: 'heroAbility', source: heroRef('opponent') });
      b.heal(heroRef('opponent'), 2, heroRef('opponent'));
    })
    .batch(1600, (b) => b.attack(champ, dragon))
    .batch(1400, (b) => b.turn('self', 10, 9).draw('self', intellect))
    .batch(1600, (b) => b.attack(hatch, champ))
    .build('basic-combat', 'Basic combat', 'Summon, trades, Fireball, deathrattle, hero-power heal, Divine Shield pop, deaths.');
}

export const script: MatchScript = build();
