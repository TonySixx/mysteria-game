import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from './scriptBuilder';

const hiddenOf = (card: { instanceId: string }): HandCard => ({ instanceId: card.instanceId, hidden: true });

/**
 * Spells: a chosen-target Fireball, random Magic Arrows, an Inferno Wave AoE with three deaths
 * and a deathrattle (one beat, A6), card draw, a buff with Taunt, a heal, and the opponent's
 * aimed Frostbolt with a freeze, then their hero power.
 */
function build(): MatchScript {
  const knight = devUnit('Charging Knight', 'chargingKnight', 3, 3, { rarity: 'common', cost: 3 });
  const golem = devUnit('Earth Golem', 'earthGolem', 2, 6, { rarity: 'rare', cost: 4 });
  const imp = devUnit('Cursed Imp', 'cursedImp', 1, 1, { rarity: 'common', cost: 1 });
  const ogre = devUnit('Lava Golem', 'lavaGolem', 4, 4, { rarity: 'rare', cost: 4 });
  const wisp = devUnit('Arcane Wisp', 'arcaneWisp', 1, 2, { rarity: 'common', cost: 1 });
  const cultist = devUnit('Blood Cultist', 'bloodCultist', 2, 3, { rarity: 'common', cost: 2 });
  const pup = devUnit('Friendly Spirit', 'friendlySpirit', 2, 2, { rarity: 'common', cost: 2 });

  const fireball = devCard('Fireball', 'fireball', { type: 'spell', rarity: 'uncommon', cost: 4, effect: 'Deal 6 damage.' });
  const missiles = devCard('Magic Arrows', 'magicArrows', { type: 'spell', rarity: 'common', cost: 1, effect: 'Deal 3 damage randomly split among enemies.' });
  const flamestrike = devCard('Inferno Wave', 'infernoWave', { type: 'spell', rarity: 'epic', cost: 5, effect: 'Deal 4 damage to all enemy units.' });
  const intellect = devCard('Arcane Intellect', 'arcaneIntellect', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Draw 2 cards.' });
  const blessing = devCard('Mass Fortification', 'massFortification', { type: 'spell', rarity: 'common', cost: 2, effect: 'Give a unit +2/+2 and Taunt.' });
  const holyLight = devCard('Healing Touch', 'healingTouch', { type: 'spell', rarity: 'common', cost: 2, effect: 'Restore 6 health.' });
  const frostbolt = devCard('Frostbolt', 'frostbolt', { type: 'spell', rarity: 'common', cost: 2, effect: 'Deal 3 damage and freeze.' });
  const drawnA = devCard('Lightning Bolt', 'lightningBolt', { type: 'spell', rarity: 'rare', cost: 3 });
  const drawnB = devUnit('Phoenix', 'phoenix', 4, 3, { rarity: 'legendary', cost: 4 });

  let initial = createSnapshot({
    gameId: 'showcase-spells',
    turn: 9,
    activeSide: 'opponent',
    players: {
      self: createPlayer('self', {
        username: 'Ignis',
        hero: createHero({ heroId: 1, image: 'mage', health: 18 }),
        maxMana: 9,
        deckSize: 12,
        hand: [fireball, missiles, flamestrike, intellect, blessing, holyLight],
      }),
      opponent: createPlayer('opponent', {
        username: 'Sister Maren',
        hero: createHero({ heroId: 2, image: 'priest', health: 24, ability: { name: 'Lesser Heal', description: 'Restore 2 health', cost: 2, usedThisTurn: false } }),
        maxMana: 9,
        deckSize: 12,
        hand: [hiddenOf(frostbolt), { instanceId: 'opp-h2', hidden: true }],
      }),
    },
  });
  initial = withBoard(initial, 'self', [knight, golem]);
  initial = withBoard(initial, 'opponent', [imp, ogre, wisp, cultist]);

  const K = unitRef('self', knight.instanceId);
  const I = unitRef('opponent', imp.instanceId);
  const O = unitRef('opponent', ogre.instanceId);
  const W = unitRef('opponent', wisp.instanceId);
  const C = unitRef('opponent', cultist.instanceId);
  const P = unitRef('opponent', pup.instanceId);

  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('self', 10, 10))
    .batch(1400, (b) => b.spell('self', fireball, { target: C }, (s, src) => s.damage(C, 6, src)))
    .batch(1600, (b) =>
      b.spell('self', missiles, { target: null, targets: [I, heroRef('opponent'), W] }, (s, src) => {
        s.damage(I, 1, src);
        s.damage(heroRef('opponent'), 1, src);
        s.damage(W, 1, src);
      }),
    )
    .batch(1600, (b) =>
      b.spell(
        'self',
        flamestrike,
        { targets: [O, W] },
        (s, src) => {
          s.damage(O, 4, src);
          s.damage(W, 4, src);
        },
        (s) =>
          s.trigger(O, 'Lava Golem', 'deathrattle', (t, ogreRef) => {
            t.damage(heroRef('self'), 2, ogreRef);
            t.summon('opponent', pup, 0, ogreRef);
          }),
      ),
    )
    .batch(1400, (b) => b.turn('opponent', 10, 10).draw('opponent', { instanceId: 'opp-d1', hidden: true }))
    .batch(1600, (b) =>
      b.spell('opponent', frostbolt, { target: K }, (s, src) => {
        s.damage(K, 3, src);
        s.keyword(K, 'frozen', true, src);
      }),
    )
    .batch(1400, (b) => b.heroPower('opponent', heroRef('opponent'), (s, hero) => s.heal(heroRef('opponent'), 2, hero)))
    .batch(1200, (b) => b.turn('self', 11, 10).keyword(K, 'frozen', false, null))
    .batch(1400, (b) =>
      b.spell('self', intellect, {}, (s, src) => {
        s.push('cardDrawn', { side: 'self', card: drawnA, handIndex: 2, deckSize: 11, source: src });
        s.push('cardDrawn', { side: 'self', card: drawnB, handIndex: 3, deckSize: 10, source: src });
      }),
    )
    .batch(1400, (b) => b.spell('self', holyLight, { target: heroRef('self') }, (s, src) => s.heal(heroRef('self'), 6, src)))
    .batch(1400, (b) =>
      b.spell('self', blessing, { target: unitRef('self', golem.instanceId) }, (s, src) => {
        s.buff(unitRef('self', golem.instanceId), 2, 2, src);
        s.keyword(unitRef('self', golem.instanceId), 'taunt', true, src);
      }),
    )
    .batch(1400, (b) => b.attack(unitRef('self', golem.instanceId), P))
    .build('showcase-spells', 'Showcase: spells', 'Aimed Fireball, random arrows, Inferno Wave AoE with deaths + deathrattle, draw, heal, buff + Taunt, enemy Frostbolt + freeze, hero power.');
}

export const script: MatchScript = build();
