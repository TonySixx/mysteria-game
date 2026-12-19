import { DECK_SIZE, MAX_COPIES, MAX_LEGENDARY_COPIES } from '../../data';
import { HERO_MAX_HEALTH } from '../../domain/constants';
import { AI_WIN_GOLD, PVP_RANK_CHANGE, PVP_WIN_GOLD } from '../play/rewards';
import type { TutorialArtId } from './TutorialArt';

export interface TutorialStep {
  title: string;
  text: string;
  art: TutorialArtId;
}

/**
 * The seven steps of the 1.x guide (PARITY §4.11), same order and titles, with the text brought
 * up to date: every account starts with an active Starter Deck, the collection has its own
 * screen, and the rewards are the ones the server pays.
 */
export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    title: 'Welcome to Mysteria',
    art: 'welcome',
    text: 'Welcome to the magical world of Mysteria! Collect cards, build decks and duel other players in turn-based battles. This short guide shows you the basics.',
  },
  {
    title: 'Creating a Deck',
    art: 'deck',
    text: `Every battle needs a deck of ${DECK_SIZE} cards. You already have a Starter Deck, ready to play. In the Deck Builder you can make your own — up to ${MAX_COPIES} copies of a card and ${MAX_LEGENDARY_COPIES} of each legendary — and choose which deck is active.`,
  },
  {
    title: 'Starting a Game',
    art: 'start',
    text: 'Choose Play vs AI to practise against the computer on Easy, Medium or Hard, or Play Online to meet another player. We recommend a few games against the AI first.',
  },
  {
    title: 'Battle Process',
    art: 'battle',
    text: `Your hero starts with ${HERO_MAX_HEALTH} health. Each turn you get one more mana crystal (up to 10) and draw a card. Play units, cast spells and attack until the enemy hero's health drops to 0.`,
  },
  {
    title: 'Profile and Rewards',
    art: 'rewards',
    text: `Winning earns gold: ${AI_WIN_GOLD.easy}, ${AI_WIN_GOLD.medium} or ${AI_WIN_GOLD.hard} against the AI and ${PVP_WIN_GOLD} in an online duel; challenges pay extra. Spend it on card packs in the Card Store. Your Profile shows your statistics and match history.`,
  },
  {
    title: 'Leaderboard',
    art: 'leaderboard',
    text: `Online duels move your rank: +${PVP_RANK_CHANGE} for a win, −${PVP_RANK_CHANGE} for a loss. The Leaderboard lists the best players — play online and climb it!`,
  },
  {
    title: "You're Ready!",
    art: 'ready',
    text: 'Now you know the basics of Mysteria. Explore, build decks and battle other players. Good luck on your path to glory!',
  },
];
