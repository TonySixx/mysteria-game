import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, type MatchScript } from './scriptBuilder';

const hiddenOf = (card: { instanceId: string }): HandCard => ({ instanceId: card.instanceId, hidden: true });

/**
 * Opening: the game starts (hero intros), the first turns are dealt, a turn-1 Hand of Fate turns
 * into a Fate Token, units land, and a blinded unit misses its attack.
 */
function build(): MatchScript {
  // Blind (card flag): its attacks can miss.
  const wyrm = { ...devUnit('Blind Assassin', 'blindAssassin', 1, 3, { cost: 1 }), blind: true };
  const raptor = devUnit('Pride Hunter', 'prideHunter', 3, 2, { cost: 2 });
  const handOfFate = devCard('Hand of Fate', 'handOfFate', { type: 'spell', rarity: 'epic', cost: 1, effect: 'Shuffle your hand into your deck and draw that many.' });
  const fateToken = devCard('Fate Token', 'fateToken', { type: 'spell', rarity: null, cost: 0, effect: 'Expires at the end of the turn.' });
  const coin = devCard('The Coin', 'manaCoin', { type: 'spell', rarity: null, cost: 0, effect: 'Gain 1 Mana Crystal' });
  const opening = [devCard('Frostbolt', 'frostbolt', { type: 'spell', cost: 2 }), wyrm, handOfFate];

  const initial = createSnapshot({
    gameId: 'showcase-opening',
    turn: 0,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage' }), deckSize: 27, hand: opening }),
      opponent: createPlayer('opponent', {
        username: 'Elder Thorne',
        hero: createHero({ heroId: 3, image: 'seer' }),
        deckSize: 26,
        hand: [{ instanceId: 'op-1', hidden: true }, { instanceId: 'op-2', hidden: true }, hiddenOf(raptor), hiddenOf(coin)],
      }),
    },
  });
  const W = unitRef('self', wyrm.instanceId);
  const R = unitRef('opponent', raptor.instanceId);

  return new ScriptBuilder(initial)
    .batch(600, (b) => {
      b.push('gameStarted', { firstSide: 'self' });
      b.push('turnStarted', { side: 'self', turn: 1 });
      b.push('manaChanged', { side: 'self', mana: 1, maxMana: 1, delta: 1, pendingOverload: 0, reason: 'turnStart', source: null });
      b.draw('self', devCard('Arcane Intellect', 'arcaneIntellect', { type: 'spell', rarity: 'rare', cost: 3 }));
    })
    .batch(1800, (b) => {
      // Hand of Fate cannot be played on turn 1: the server turns it into a Fate Token (public).
      b.push('cardTransformed', { side: 'self', from: handOfFate, to: fateToken, handIndex: 2 });
    })
    .batch(1400, (b) => b.playUnit('self', wyrm, 0))
    .batch(1400, (b) => {
      b.turn('opponent', 2, 1).draw('opponent', { instanceId: 'op-3', hidden: true });
      b.push('cardRemovedFromHand', { side: 'self', card: fateToken, reason: 'expired' });
    })
    .batch(1400, (b) => b.spell('opponent', coin, {}, (s, src) => s.push('manaChanged', { side: 'opponent', mana: 2, maxMana: 1, delta: 1, pendingOverload: 0, reason: 'coin', source: src })))
    .batch(1400, (b) => b.playUnit('opponent', raptor, 0))
    .batch(1200, (b) => b.turn('self', 3, 2))
    .batch(1600, (b) => {
      b.push('attackDeclared', { attacker: W, target: R });
      b.push('attackMissed', { attacker: W, target: R, counterAttack: false, reason: 'blind' });
    })
    .batch(1400, (b) => b.attack(R, heroRef('self')))
    .build('showcase-opening', 'Showcase: opening', 'Game start with hero intros, first turns, turn-1 Hand of Fate → Fate Token, the Coin, a blinded attack that misses.');
}

export const script: MatchScript = build();
