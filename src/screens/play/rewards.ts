import type { AIDifficulty } from './sessionTypes';

/**
 * Rewards the game server pays (PARITY 87/88). Shown on the AI picker and in the tutorial;
 * the server remains the authority — keep these in step with it.
 */
export const AI_WIN_GOLD: Readonly<Record<AIDifficulty, number>> = { easy: 15, medium: 25, hard: 40 };
export const PVP_WIN_GOLD = 50;
export const PVP_RANK_CHANGE = 25;
