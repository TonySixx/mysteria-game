import type { BeatRule } from '../director/planner';
import {
  attackRule,
  deathRule,
  drawRule,
  effectGroupRule,
  genericRule,
  heroPowerRule,
  playCardRule,
  simpleRule,
  spellRule,
  summonRule,
} from './rules';

/**
 * Presentation rules in priority order (first match wins). Special cards that need their own
 * choreography get a rule placed BEFORE the generic ones (e.g. `rules/soulExchange.ts`).
 */
export const DEFAULT_BEAT_RULES: readonly BeatRule[] = [
  attackRule,
  spellRule,
  heroPowerRule,
  playCardRule,
  summonRule,
  deathRule,
  drawRule,
  effectGroupRule,
  simpleRule,
  genericRule,
];
