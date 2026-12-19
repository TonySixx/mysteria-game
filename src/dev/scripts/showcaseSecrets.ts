import type { HandCard } from '../../domain/cards';
import { cardRef } from '../../domain/entities';
import { createHero, createPlayer, createSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from './scriptBuilder';

const hiddenOf = (card: { instanceId: string }): HandCard => ({ instanceId: card.instanceId, hidden: true });

/**
 * Secrets: the opponent sets two face down; an attack trips Ambush (reveal, freeze, attack
 * cancelled); a Fireball is countered; our own secret is set face up and fires on their next
 * unit (reveal, hit, death).
 */
function build(): MatchScript {
  const knight = devUnit('Charging Knight', 'chargingKnight', 3, 3, { cost: 3 });
  const archer = devUnit('Assassin Scout', 'assassinScout', 2, 2, { cost: 2 });
  const guard = devUnit('Stone Guardian', 'stoneGuardian', 2, 5, { cost: 3 });
  const brute = devUnit('Lava Golem', 'lavaGolem', 4, 4, { rarity: 'rare', cost: 4 });

  const iceTrap = devCard('Ambush', 'ambush', { type: 'secret', rarity: 'rare', cost: 2, effect: 'When an enemy attacks: freeze it and cancel the attack.' });
  const counterspell = devCard('Counterspell', 'counterspell', { type: 'secret', rarity: 'rare', cost: 3, effect: 'Counter the next spell.' });
  const snipe = devCard('Explosive Trap', 'explosiveTrap', { type: 'secret', rarity: 'common', cost: 2, effect: 'When an enemy unit is played: deal 4 damage to it.' });
  const fireball = devCard('Fireball', 'fireball', { type: 'spell', rarity: 'uncommon', cost: 4, effect: 'Deal 6 damage.' });

  let initial = createSnapshot({
    gameId: 'showcase-secrets',
    turn: 7,
    activeSide: 'self',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage' }), mana: 0, maxMana: 7, deckSize: 14, hand: [fireball, snipe] }),
      opponent: createPlayer('opponent', {
        username: 'Elder Thorne',
        hero: createHero({ heroId: 3, image: 'seer' }),
        maxMana: 7,
        deckSize: 14,
        hand: [hiddenOf(iceTrap), hiddenOf(counterspell), hiddenOf(brute)],
      }),
    },
  });
  initial = withBoard(initial, 'self', [knight, archer]);
  initial = withBoard(initial, 'opponent', [guard]);

  const K = unitRef('self', knight.instanceId);
  const G = unitRef('opponent', guard.instanceId);
  const B = unitRef('opponent', brute.instanceId);

  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('opponent', 7, 7))
    .batch(1400, (b) => b.setSecret('opponent', iceTrap))
    .batch(1400, (b) => b.setSecret('opponent', counterspell))
    .batch(1200, (b) => b.turn('self', 8, 8))
    .batch(1600, (b) => {
      b.push('attackDeclared', { attacker: K, target: G });
      b.revealSecret('opponent', iceTrap, 'unit_attack', K, (s, src) => s.keyword(K, 'frozen', true, src), [K]);
      b.push('attackCancelled', { attacker: K, reason: 'secret' });
    })
    .batch(1600, (b) => {
      const p = b.snapshot.players.self;
      b.push('cardPlayed', { side: 'self', card: fireball, handIndex: p.hand.findIndex((c) => c.instanceId === fireball.instanceId), cost: 4, extraCost: 0, target: G, targetMode: 'chosen' });
      b.push('manaChanged', { side: 'self', mana: p.mana - 4, maxMana: p.maxMana, delta: -4, pendingOverload: 0, reason: 'cardPlayed', source: cardRef('self', fireball.instanceId) });
      b.revealSecret('opponent', counterspell, 'spell_cast', cardRef('self', fireball.instanceId), (s, src) => {
        s.push('spellCountered', { side: 'self', cardId: fireball.instanceId, by: src });
      });
    })
    .batch(1400, (b) => b.setSecret('self', snipe))
    .batch(1200, (b) => b.turn('opponent', 8, 8).keyword(K, 'frozen', false, null))
    .batch(1800, (b) => {
      b.playUnit('opponent', brute, 1);
      b.revealSecret('self', snipe, 'unit_played', B, (s, src) => s.damage(B, 4, src), [B]);
    })
    .batch(1400, (b) => b.attack(G, heroRef('self')))
    .build('showcase-secrets', 'Showcase: secrets', 'Enemy secrets set face down, Ambush cancels an attack, Counterspell counters a Fireball, our Explosive Trap kills a fresh unit.');
}

export const script: MatchScript = build();
