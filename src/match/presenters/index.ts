import type { BeatRule } from '../director/planner';
import {
  attackCancelRule,
  attackResumeRule,
  attackRule,
  causeRule,
  continuationRule,
  deathsRule,
  fatigueRule,
  gameOverRule,
  gameStartRule,
  instantRule,
  missRule,
  orphanEffectsRule,
  playCardRule,
  secretSetRule,
  turnRule,
} from './rules';

/**
 * Presentation rules in priority order (first match wins). Owned by WP-MATCH: a card that needs
 * its own choreography gets a rule file in `rules/` placed BEFORE the generic ones (request it via
 * the orchestrator). Every event type has a deliberate rule (`presenters.test.ts` proves it).
 */
export const DEFAULT_BEAT_RULES: readonly BeatRule[] = [
  gameStartRule,
  turnRule,
  gameOverRule,
  playCardRule,
  secretSetRule,
  attackRule,
  attackResumeRule,
  attackCancelRule,
  causeRule,
  continuationRule,
  fatigueRule,
  deathsRule,
  orphanEffectsRule,
  missRule,
  instantRule,
];

export { TIMINGS, HEAVY_HIT } from './timings';
