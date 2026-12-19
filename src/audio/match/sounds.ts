import type { Element } from '../../domain/types';
import type { SoundId } from '../soundIds';

/**
 * Lookup tables of the match cue → sound mapping (data only; `MatchAudio` applies them).
 */

/** Elements that have a full spell family (cast, travel loop, impact, area). */
export const SPELL_ELEMENTS = ['fire', 'frost', 'lightning', 'arcane', 'holy', 'shadow', 'nature'] as const;
export type SpellElement = (typeof SPELL_ELEMENTS)[number];

export function spellElement(element: unknown): SpellElement | null {
  return typeof element === 'string' && (SPELL_ELEMENTS as readonly string[]).includes(element) ? (element as SpellElement) : null;
}

export function isElement(element: unknown): element is Element {
  return element === 'physical' || spellElement(element) !== null;
}

export const spellCast = (el: SpellElement): SoundId => `spell.${el}.cast`;
export const spellTravel = (el: SpellElement): SoundId => `spell.${el}.travel`;
export const spellImpact = (el: SpellElement): SoundId => `spell.${el}.impact`;
export const spellArea = (el: SpellElement): SoundId => `spell.${el}.aoe`;

/** Hero power sound by hero id (PARITY §3.5: 1 Mage … 6 Frost Mage). */
export const HERO_POWER_SOUND: Readonly<Record<number, SoundId>> = {
  1: 'hero.power.fire',
  2: 'hero.power.holy',
  3: 'hero.power.arcane',
  4: 'hero.power.earth',
  5: 'hero.power.war',
  6: 'hero.power.frost',
};

/** Intro voice line by hero image key (`HeroState.image`). */
export const HERO_VOICE: Readonly<Record<string, SoundId>> = {
  mage: 'voice.intro.mage',
  priest: 'voice.intro.priest',
  seer: 'voice.intro.seer',
  defender: 'voice.intro.defender',
  warrior: 'voice.intro.warrior',
  frostmage: 'voice.intro.frostmage',
};

/**
 * Length of each intro line in seconds (after loudness normalisation; from the files). The HUD
 * can size the speech bubble with it; the director should start the second line no earlier than
 * `firstLineAt + VOICE_LINE_SECONDS[first] + 0.2` — two voices never overlap (MatchAudio queues
 * a line that arrives while another is still speaking).
 */
export const VOICE_LINE_SECONDS: Readonly<Record<string, number>> = {
  mage: 3.84,
  priest: 2.51,
  seer: 1.57,
  defender: 2.51,
  warrior: 2.04,
  frostmage: 1.28,
};

/**
 * Director effect ids that a semantic cue already sounds (summons, deaths, keywords, melee
 * contact…). `fx.effect` with these ids adds no spell sound of its own.
 */
const DIRECTOR_EFFECT_PREFIXES = ['impact.', 'unit.', 'trigger.', 'keyword.', 'stat.', 'heal.', 'mana.', 'secret.', 'hero.', 'deck.', 'card.'];

export function isDirectorEffect(effectId: string): boolean {
  return DIRECTOR_EFFECT_PREFIXES.some((prefix) => effectId.startsWith(prefix));
}

/** Volume of the n-th (0-based) sound of a burst: clear first hit, softer ripple, then silence. */
export const BURST_DECAY: readonly number[] = [1, 0.8, 0.65, 0.55];
/** A burst ends when nothing joined it for this long (game seconds). */
export const BURST_GAP = 0.3;

/** Hit at or above this much damage uses the heavy impact (matches the director's HEAVY_HIT). */
export const HEAVY_DAMAGE = 5;
/** Own hero at or below this health starts the heartbeat. */
export const LOW_HEALTH = 10;
/** At most this many death shatters per burst; extra deaths ride on them. */
export const MAX_DEATHS_PER_BURST = 3;
/** Minimum spacing of two death shatters (real seconds) so they do not phase. */
export const DEATH_STAGGER = 0.03;

/**
 * `sfx.play` ids that a semantic cue already sounds: the first-generation director's catalogue
 * and the lethal stinger (the lethal hit and the hero's death carry it). Playing them again
 * would double the sound.
 */
export const SFX_COVERED: ReadonlySet<string> = new Set([
  'card.play.unit', 'card.play.spell', 'card.play.secret', 'card.reveal', 'card.draw', 'card.burn', 'card.discard',
  'card.toHand', 'card.shuffle', 'card.steal', 'card.transform', 'card.countered', 'deck.fatigue',
  'unit.summon.common', 'unit.summon.rare', 'unit.summon.epic', 'unit.summon.legendary', 'unit.summon.token',
  'unit.attack.windup', 'unit.attack.impact', 'unit.attack.impact.heavy', 'unit.attack.miss', 'unit.death',
  'unit.shieldPop', 'unit.shield.gain', 'unit.freeze', 'unit.thaw', 'unit.taunt.gain', 'unit.taunt.lose',
  'unit.buff', 'unit.debuff', 'unit.trigger', 'unit.transform', 'unit.bounce', 'unit.control', 'unit.banish',
  'hero.damage', 'hero.ability', 'hero.swap', 'hero.defeat', 'heal', 'secret.set', 'secret.reveal',
  'mana.gain', 'mana.overload', 'turn.start.self', 'turn.start.opponent', 'turn.end',
  'game.victory', 'game.defeat', 'game.draw', 'emote', 'stinger.lethal',
]);
