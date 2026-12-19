import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from './scriptBuilder';

const hiddenOf = (card: { instanceId: string }): HandCard => ({ instanceId: card.instanceId, hidden: true });

/**
 * Board and hand manipulation: Mind Control, Polymorph, a bounce, Mind Theft, Soul Exchange
 * (health swap), overload and bonus mana, a generated card, a discard, Hand of Fate (redraw +
 * Fate Token that expires), a burned draw, a shuffle into the deck and a unit removed without dying.
 */
function build(): MatchScript {
  const dragon = devUnit('Fire Dragon', 'fireDragon', 6, 7, { rarity: 'legendary', cost: 7 });
  const champion = devUnit('Light Champion', 'lightChampion', 5, 5, { rarity: 'epic', cost: 6, divineShield: true });
  const assassin = devUnit('Shadow Assassin', 'shadowAssassin', 4, 2, { rarity: 'rare', cost: 3 });
  const mirage = devUnit('Phantom Mirage', 'phantomMirage', 3, 3, { rarity: 'rare', cost: 3 });
  const sheep = devUnit('Duck', 'duck', 1, 1, { rarity: null, cost: 1 });

  const mindControl = devCard('Mind Control', 'mindControl', { type: 'spell', rarity: 'epic', cost: 8, effect: 'Take control of an enemy unit.' });
  const polymorph = devCard('Polymorph Wave', 'polymorphWave', { type: 'spell', rarity: 'rare', cost: 1, effect: 'Transform a unit into a 1/1 Duck.' });
  const banish = devCard('Soothing Return', 'soothingReturn', { type: 'spell', rarity: 'common', cost: 1, effect: "Return a unit to its owner's hand." });
  const theft = devCard('Mind Theft', 'mindTheft', { type: 'spell', rarity: 'rare', cost: 0, effect: "Steal a random card from the enemy's hand." });
  const soulExchange = devCard('Soul Exchange', 'soulExchange', { type: 'spell', rarity: 'legendary', cost: 6, effect: "Swap your hero's health with the enemy's." });
  const handOfFate = devCard('Hand of Fate', 'handOfFate', { type: 'spell', rarity: 'epic', cost: 1, effect: 'Shuffle your hand into your deck and draw that many.' });
  const lightning = devCard('Arcane Storm', 'arcaneStorm', { type: 'spell', rarity: 'rare', cost: 3, effect: 'Deal 2 damage to all enemies. Overload (2).' });
  const coin = devCard('The Coin', 'manaCoin', { type: 'spell', rarity: null, cost: 0, effect: 'Gain 1 Mana Crystal' });
  const stolen = devCard('Frostbolt', 'frostbolt', { type: 'spell', rarity: 'common', cost: 2 });
  const fateToken = devCard('Fate Token', 'fateToken', { type: 'spell', rarity: null, cost: 0, effect: 'Expires at the end of the turn.' });
  const newA = devCard('Arcane Intellect', 'arcaneIntellect', { type: 'spell', rarity: 'rare', cost: 3 });
  const newB = devUnit('Mana Wyrm', 'manaWyrm', 1, 3, { cost: 2 });
  const burnt = devCard('Holy Nova', 'holyNova', { type: 'spell', rarity: 'rare', cost: 4 });

  let initial = createSnapshot({
    gameId: 'showcase-control',
    turn: 11,
    activeSide: 'opponent',
    players: {
      self: createPlayer('self', {
        username: 'Ignis',
        hero: createHero({ heroId: 1, image: 'mage', health: 9 }),
        maxMana: 10,
        deckSize: 10,
        hand: [mindControl, polymorph, banish, theft, soulExchange, handOfFate, lightning],
      }),
      opponent: createPlayer('opponent', {
        username: 'Sister Maren',
        hero: createHero({ heroId: 2, image: 'priest', health: 26 }),
        maxMana: 10,
        deckSize: 9,
        hand: [hiddenOf(stolen), { instanceId: 'opp-h2', hidden: true }],
      }),
    },
  });
  initial = withBoard(initial, 'self', [assassin]);
  initial = withBoard(initial, 'opponent', [dragon, champion, mirage]);

  const D = unitRef('opponent', dragon.instanceId);
  const Ch = unitRef('opponent', champion.instanceId);
  const M = unitRef('opponent', mirage.instanceId);
  const A = unitRef('self', assassin.instanceId);
  const S = unitRef('opponent', sheep.instanceId);

  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('self', 12, 10))
    .batch(1800, (b) =>
      b.spell('self', mindControl, { target: D }, (s, src) =>
        s.push('controlChanged', { unit: D, from: 'opponent', to: 'self', position: 1, temporary: false, reason: 'mindControl', source: src }),
      ),
    )
    .batch(1600, (b) => b.spell('self', polymorph, { target: Ch }, (s, src) => s.push('unitTransformed', { unit: Ch, into: sheep, position: 0, source: src })))
    .batch(1400, (b) =>
      b.spell('self', banish, { target: M }, (s, src) => s.push('unitReturnedToHand', { unit: M, side: 'opponent', card: hiddenOf(mirage), handIndex: 2, source: src })),
    )
    .batch(1600, (b) =>
      b.spell('self', theft, {}, (s, src) =>
        s.push('cardStolen', { from: 'opponent', to: 'self', card: stolen, handIndex: s.snapshot.players.self.hand.length, burned: false, source: src }),
      ),
    )
    .batch(2000, (b) =>
      b.spell('self', soulExchange, {}, (s, src) =>
        s.push('heroHealthSwapped', {
          heroes: [
            { side: 'self', health: 26, previousHealth: 9 },
            { side: 'opponent', health: 9, previousHealth: 26 },
          ],
          source: src,
        }),
      ),
    )
    .batch(1400, (b) => b.turn('opponent', 12, 10).draw('opponent', { instanceId: 'opp-d1', hidden: true }))
    .batch(1600, (b) => b.attack(S, unitRef('self', dragon.instanceId)))
    .batch(1400, (b) => b.turn('self', 13, 10))
    .batch(1600, (b) =>
      b.spell('self', lightning, { targets: [heroRef('opponent')] }, (s, src) => {
        s.damage(heroRef('opponent'), 2, src);
        s.push('overloadScheduled', { side: 'self', amount: 2, total: 2, source: src });
        s.push('bonusManaScheduled', { side: 'self', amount: 1, total: 1, source: src });
      }),
    )
    .batch(1400, (b) => {
      b.push('cardAddedToHand', { side: 'self', card: coin, handIndex: b.snapshot.players.self.hand.length, reason: 'generated', source: null });
      b.push('cardDiscarded', { side: 'self', card: stolen, source: null });
    })
    .batch(2000, (b) =>
      b.spell('self', handOfFate, {}, (s) => {
        const rest = s.snapshot.players.self.hand;
        const returned = rest.filter((c) => c.instanceId !== coin.instanceId);
        s.push('handRedrawn', { side: 'self', returned, kept: [coin.instanceId], drawn: [newA, newB], deckSize: s.snapshot.players.self.deckSize + returned.length - 2 });
        s.push('cardAddedToHand', { side: 'self', card: fateToken, handIndex: s.snapshot.players.self.hand.length, reason: 'fateToken', source: null });
      }),
    )
    .batch(1400, (b) => b.push('cardBurned', { side: 'self', card: burnt, deckSize: b.snapshot.players.self.deckSize - 1, source: null }))
    .batch(1400, (b) =>
      b.push('cardsShuffledIntoDeck', { side: 'self', cards: [{ instanceId: 'shuffled-1', hidden: true }], deckSize: b.snapshot.players.self.deckSize + 1, source: null }),
    )
    .batch(1400, (b) => {
      b.turn('opponent', 13, 10);
      b.push('cardRemovedFromHand', { side: 'self', card: fateToken, reason: 'expired' });
      b.push('unitRemoved', { unit: A, card: assassin, reason: 'noRoom' });
    })
    .build('showcase-control', 'Showcase: control and hands', 'Mind Control, Polymorph, bounce, Mind Theft, Soul Exchange, overload/bonus mana, Hand of Fate + Fate Token, burn, shuffle, discard, removal.');
}

export const script: MatchScript = build();
