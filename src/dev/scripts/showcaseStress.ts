import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from './scriptBuilder';

const hiddenOf = (card: { instanceId: string }): HandCard => ({ instanceId: card.instanceId, hidden: true });

/**
 * Stress: a whole opponent turn (six actions) arrives in ONE push, as after a reconnect or an AI
 * burst: the director speeds up and stays readable. Then a full-board Hellfire with chain
 * reactions (deathrattles, an on-death buff, a damage-taken heal): one beat per cause.
 */
function build(): MatchScript {
  const mine = [
    devUnit('Charging Knight', 'chargingKnight', 3, 3, { cost: 3 }),
    devUnit('Mana Wyrm', 'manaWyrm', 1, 3, { cost: 2 }),
    devUnit('Earth Golem', 'earthGolem', 4, 8, { rarity: 'rare', cost: 5, taunt: true }),
    devUnit('Phoenix', 'phoenix', 4, 3, { rarity: 'legendary', cost: 4 }),
  ];
  const theirs = [
    devUnit('Cursed Imp', 'cursedImp', 1, 1, { cost: 1 }),
    devUnit('Lava Golem', 'lavaGolem', 4, 4, { rarity: 'rare', cost: 4 }),
    devUnit('Blood Cultist', 'bloodCultist', 2, 3, { cost: 2 }),
    devUnit('Spirit Healer', 'spiritHealer', 2, 4, { rarity: 'rare', cost: 3 }),
  ];
  const wolves = [devUnit('Wolf Warrior', 'wolfWarrior', 3, 2, { cost: 2 }), devUnit('Wolf Warrior', 'wolfWarrior', 3, 2, { cost: 2 }), devUnit('Pride Hunter', 'prideHunter', 3, 3, { cost: 3 })];
  const bolt = devCard('Lightning Bolt', 'lightningBolt', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Deal 3 damage.' });
  const hellfire = devCard('Hellfire', 'hellfire', { type: 'spell', rarity: 'rare', cost: 4, effect: 'Deal 3 damage to ALL characters.' });
  const hatchling = devUnit('Phoenix Hatchling', 'phoenixHatchling', 2, 2, { rarity: 'legendary', cost: 2 });
  const pup = devUnit('Friendly Spirit', 'friendlySpirit', 2, 2, { cost: 2 });

  let initial = createSnapshot({
    gameId: 'showcase-stress',
    turn: 13,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage', health: 28 }), mana: 0, maxMana: 10, deckSize: 9, hand: [hellfire] }),
      opponent: createPlayer('opponent', {
        username: 'Warlord Kragg',
        hero: createHero({ heroId: 5, image: 'warrior', health: 25, ability: { name: 'Armor Up', description: 'Restore 2 health', cost: 2, usedThisTurn: false } }),
        maxMana: 10,
        deckSize: 9,
        hand: [...wolves.map(hiddenOf), hiddenOf(bolt)],
      }),
    },
  });
  initial = withBoard(initial, 'self', mine);
  initial = withBoard(initial, 'opponent', theirs);

  const M = mine.map((u) => unitRef('self', u.instanceId));
  const T = theirs.map((u) => unitRef('opponent', u.instanceId));
  const Wf = wolves.map((u) => unitRef('opponent', u.instanceId));

  return new ScriptBuilder(initial)
    .batch(1000, (b) => {
      // The opponent's whole turn in one push.
      b.turn('opponent', 14, 10).draw('opponent', { instanceId: 'stress-d1', hidden: true });
      b.playUnit('opponent', wolves[0], 4);
      b.playUnit('opponent', wolves[1], 5);
      b.spell('opponent', bolt, { target: M[1] }, (s, src) => s.damage(M[1], 3, src));
      b.attack(T[1], M[0]);
      b.attack(T[2], M[2]);
      b.heroPower('opponent', null, (s, hero) => s.heal(heroRef('opponent'), 2, hero));
    })
    .batch(1600, (b) => b.turn('self', 15, 10).draw('self', devCard('Frostbolt', 'frostbolt', { type: 'spell', cost: 2 })))
    .batch(2400, (b) => {
      const alive = (side: 'self' | 'opponent') => b.snapshot.players[side].board.map((u) => unitRef(side, u.instanceId));
      const targets = [...alive('self'), ...alive('opponent'), heroRef('self'), heroRef('opponent')];
      b.spell(
        'self',
        hellfire,
        { targets },
        (s, src) => {
          for (const t of targets) s.damage(t, 3, src);
        },
        (s) => {
          const phoenixDied = !s.snapshot.players.self.board.some((u) => u.instanceId === mine[3].instanceId);
          if (phoenixDied) s.trigger(M[3], 'Phoenix', 'deathrattle', (t, phx) => t.summon('self', hatchling, 0, phx));
          if (!s.snapshot.players.opponent.board.some((u) => u.instanceId === theirs[1].instanceId)) {
            s.trigger(T[1], 'Lava Golem', 'deathrattle', (t, ogre) => t.summon('opponent', pup, 0, ogre));
          }
          if (s.snapshot.players.opponent.board.some((u) => u.instanceId === theirs[3].instanceId)) {
            s.trigger(T[3], 'Spirit Healer', 'onSpellCast', (t, healer) => t.heal(heroRef('opponent'), 2, healer));
          }
        },
      );
    })
    .batch(1600, (b) => {
      const golem = b.snapshot.players.self.board.find((u) => u.instanceId === mine[2].instanceId);
      const target = b.snapshot.players.opponent.board[0];
      if (golem && target) b.attack(M[2], unitRef('opponent', target.instanceId));
      void Wf;
    })
    .build('showcase-stress', 'Showcase: stress (burst + chain)', "A whole enemy turn in one push (speed-up), then a full-board Hellfire with deathrattles and reactions.");
}

export const script: MatchScript = build();
