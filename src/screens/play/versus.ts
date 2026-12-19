import type { GameStart } from './sessionTypes';

/** How long the "VS" moment stays before the match opens (shorter with reduced motion). */
export const VERSUS_MS = 1700;
export const VERSUS_REDUCED_MS = 700;

const DIFFICULTY_LABEL: Readonly<Record<string, string>> = { easy: 'Easy', medium: 'Medium', normal: 'Medium', hard: 'Hard' };

/** Who meets whom, from the first game state (names and hero images only). */
export function versusOf(start: GameStart) {
  const { self, opponent } = start.snapshot.players;
  const isAI = start.info.isAIGame ?? start.snapshot.isAIGame ?? false;
  const difficulty = start.info.difficulty ?? start.snapshot.aiDifficulty ?? null;
  return {
    self: { name: self.username, hero: self.hero.image },
    opponent: { name: opponent.username, hero: opponent.hero.image },
    subtitle: isAI ? `AI opponent${difficulty ? ` · ${DIFFICULTY_LABEL[difficulty] ?? difficulty}` : ''}` : 'Online duel',
  };
}
