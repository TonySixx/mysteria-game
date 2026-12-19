import type { HandCard } from '../../domain/cards';
import { createHero, createPlayer, createSnapshot, type GameSnapshot } from '../../domain/snapshot';
import { ScriptBuilder, devCard, devUnit, heroRef, unitRef, withBoard, type MatchScript } from './scriptBuilder';

const hiddenOf = (card: { instanceId: string }): HandCard => ({ instanceId: card.instanceId, hidden: true });

/** A late-game board both endings start from. */
function lateGame(id: string, selfHealth: number, oppHealth: number, deck = 6): { initial: GameSnapshot; dragon: ReturnType<typeof devUnit>; golem: ReturnType<typeof devUnit> } {
  const dragon = devUnit('Fire Dragon', 'fireDragon', 8, 7, { rarity: 'legendary', cost: 8 });
  const golem = devUnit('Earth Golem', 'earthGolem', 4, 9, { rarity: 'rare', cost: 5 });
  let initial = createSnapshot({
    gameId: id,
    turn: 18,
    activeSide: 'opponent',
    players: {
      self: createPlayer('self', { username: 'Ignis', hero: createHero({ heroId: 1, image: 'mage', health: selfHealth }), maxMana: 10, deckSize: deck }),
      opponent: createPlayer('opponent', { username: 'Warlord Kragg', hero: createHero({ heroId: 5, image: 'warrior', health: oppHealth }), maxMana: 10, deckSize: deck }),
    },
  });
  initial = withBoard(initial, 'self', [dragon]);
  initial = withBoard(initial, 'opponent', [golem]);
  return { initial, dragon, golem };
}

/** Lethal attack: hit-stop, slow motion, final-blow focus, defeat, result. */
function lethalAttack(): MatchScript {
  const { initial, dragon } = lateGame('end-lethal-attack', 12, 8);
  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('self', 19, 10))
    .batch(2000, (b) => {
      b.attack(unitRef('self', dragon.instanceId), heroRef('opponent'));
      b.gameOver('self', 'heroDefeated');
    })
    .build('end-lethal', 'Ending: lethal blow', 'A lethal hit to the hero: accents, defeat, victory.');
}

/** Lethal spell from the opponent: we lose. */
function lethalSpell(): MatchScript {
  const { initial } = lateGame('end-lethal-spell', 5, 20);
  const pyro = devCard('Inferno Wave', 'infernoWave', { type: 'spell', rarity: 'epic', cost: 10, effect: 'Deal 10 damage.' });
  const start: GameSnapshot = { ...initial, players: { ...initial.players, opponent: { ...initial.players.opponent, hand: [hiddenOf(pyro)] } } };
  return new ScriptBuilder(start)
    .batch(800, (b) => b.turn('opponent', 19, 10))
    .batch(2000, (b) => {
      b.spell('opponent', pyro, { target: heroRef('self') }, (s, src) => s.damage(heroRef('self'), 10, src));
      b.gameOver('opponent', 'heroDefeated');
    })
    .build('end-defeat', 'Ending: defeat by spell', 'The opponent aims an Inferno Wave at our hero: aim arrow, lethal, defeat.');
}

function surrender(): MatchScript {
  const { initial } = lateGame('end-surrender', 20, 20);
  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('self', 19, 10))
    .batch(1600, (b) => b.gameOver('self', 'surrender'))
    .build('end-surrender', 'Ending: opponent surrenders', 'The opponent concedes: their medallion dims, victory.');
}

function disconnect(): MatchScript {
  const { initial } = lateGame('end-disconnect', 20, 20);
  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('self', 19, 10))
    .batch(1600, (b) => b.gameOver('self', 'disconnect'))
    .build('end-disconnect', 'Ending: opponent left', 'The opponent disconnected and did not return: victory.');
}

/** Both heroes fall to the same Hellfire: a real draw. */
function draw(): MatchScript {
  const { initial, dragon, golem } = lateGame('end-draw', 3, 3);
  const hellfire = devCard('Hellfire', 'hellfire', { type: 'spell', rarity: 'rare', cost: 4, effect: 'Deal 3 damage to ALL characters.' });
  const start: GameSnapshot = { ...initial, players: { ...initial.players, self: { ...initial.players.self, hand: [hellfire] } } };
  const D = unitRef('self', dragon.instanceId);
  const G = unitRef('opponent', golem.instanceId);
  return new ScriptBuilder(start)
    .batch(800, (b) => b.turn('self', 19, 10))
    .batch(2200, (b) => {
      b.spell('self', hellfire, { targets: [D, G, heroRef('self'), heroRef('opponent')] }, (s, src) => {
        s.damage(D, 3, src);
        s.damage(G, 3, src);
        s.damage(heroRef('self'), 3, src);
        s.damage(heroRef('opponent'), 3, src);
      });
      b.gameOver('draw', 'draw');
    })
    .build('end-draw', 'Ending: draw', 'Hellfire kills both heroes at once: both medallions shatter, draw.');
}

/** Empty decks: fatigue grows each turn until it kills. */
function fatigue(): MatchScript {
  const { initial } = lateGame('end-fatigue', 4, 30, 0);
  return new ScriptBuilder(initial)
    .batch(800, (b) => b.turn('self', 19, 10).fatigue('self', 1))
    .batch(1400, (b) => b.turn('opponent', 20, 10).fatigue('opponent', 1))
    .batch(1400, (b) => b.turn('self', 21, 10).fatigue('self', 2))
    .batch(1400, (b) => b.turn('opponent', 22, 10).fatigue('opponent', 2))
    .batch(1600, (b) => {
      b.turn('self', 23, 10).fatigue('self', 3);
      b.gameOver('opponent', 'heroDefeated');
    })
    .build('end-fatigue', 'Ending: fatigue', 'Both decks are empty; fatigue grows each turn until our hero falls.');
}

export const scripts: readonly MatchScript[] = [lethalAttack(), lethalSpell(), surrender(), disconnect(), draw(), fatigue()];
