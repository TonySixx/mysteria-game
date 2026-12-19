import type { Element, Rarity } from '../../domain/types';
import type { EffectId } from '../types';

/**
 * Which effect each card uses for each of its moments (WP-VFX-CONTENT). Pure data + functions:
 * runs in plain Node, imports types only. The director receives `CARD_EFFECT_LOOKUP` through its
 * injected `EffectLookup` (`match/react/createMatch.ts`); `CardEffects` is structurally the
 * director's `CardLook`.
 *
 * How the director uses an entry:
 * - `cast`          spell / secret / hero power / unit-ability effect aimed at board targets
 *                   (default `projectile.<element>`); for units it is the battlecry, trigger or
 *                   deathrattle that hits another entity.
 * - `summon`        extra layers when the unit lands (on top of the rarity tier).
 * - `attackImpact`  the unit's melee contact (default `impact.melee` / `impact.heavy`).
 * - `death`         replaces `unit.death`.
 *
 * Cards without a board-targeted ability fall back to the element's generic effects, which
 * exist for every element (`src/vfx/effects/elements.ts`), so nothing ever plays "no effect".
 * Elements follow PARITY §3.4.1 (Lightning Bolt → lightning).
 */
export interface CardEffects {
  element: Element;
  cast?: EffectId;
  summon?: EffectId;
  attackImpact?: EffectId;
  death?: EffectId;
  /** Targeting of the card's aimed effect in 2.0 (TARGETING-PROPOSAL §6.3); `random` casts carry the dice signature. */
  targeting?: 'chosen' | 'random';
}

type Kind = 'unit' | 'spell' | 'secret';

interface Row {
  element: Element;
  kind: Kind;
  rarity: Rarity | 'token';
  cast?: EffectId;
  summon?: EffectId;
  attackImpact?: EffectId;
  death?: EffectId;
  targeting?: 'chosen' | 'random';
}

const u = (element: Element, rarity: Row['rarity'], extra: Partial<Row> = {}): Row => ({ element, kind: 'unit', rarity, ...extra });
const s = (element: Element, rarity: Row['rarity'], extra: Partial<Row> = {}): Row => ({ element, kind: 'spell', rarity, ...extra });
const secret = (element: Element, extra: Partial<Row> = {}): Row => ({ element, kind: 'secret', rarity: 'rare', ...extra });

/** Every collectible card (PARITY §3.4) and every token (§3.3). */
const ROWS: Record<string, Row> = {
  // ── units ─────────────────────────────────────────────────────────────────────────
  'Desperate Scout': u('physical', 'common', { cast: 'curse.blood' }),
  'Arcane Familiar': u('arcane', 'epic'),
  'Arcane Wisp': u('arcane', 'uncommon', { death: 'card.arcaneWisp.death' }),
  'Cursed Imp': u('shadow', 'legendary', { cast: 'curse.blood', death: 'card.cursedImp.death' }),
  'Death Prophet': u('shadow', 'common'),
  'Divine Squire': u('holy', 'legendary'),
  'Frost Spirit': u('frost', 'uncommon', { cast: 'chill.frost', death: 'death.frost', targeting: 'random' }),
  'Mana Crystal': u('arcane', 'common'),
  'Nimble Sprite': u('nature', 'common'),
  'Sneaky Infiltrator': u('shadow', 'rare', { attackImpact: 'attack.shadow' }),
  'Tiny Protector': u('physical', 'common'),
  'Chaos Imp': u('shadow', 'epic'),
  'Cursed Warrior': u('shadow', 'common', { attackImpact: 'attack.shadow' }),
  'Dark Scholar': u('shadow', 'rare', { cast: 'curse.blood' }),
  'Healing Acolyte': u('holy', 'rare', { cast: 'heal.transfer' }),
  'Healing Wisp': u('holy', 'common', { cast: 'heal.transfer' }),
  'Mana Benefactor': u('arcane', 'epic', { summon: 'card.manaBenefactor.summon' }),
  'Mana Siphon': u('arcane', 'common'),
  'Mana Wyrm': u('arcane', 'rare'),
  'Mystic Chronicler': u('arcane', 'legendary'),
  'Pride Hunter': u('nature', 'uncommon'),
  'Rookie Guard': u('physical', 'common'),
  'Shield Bearer': u('physical', 'common'),
  'Spell Seeker': u('arcane', 'rare'),
  'Spirit Guardian': u('holy', 'legendary', { cast: 'shield.give', targeting: 'random' }),
  'Tactical Scout': u('physical', 'rare'),
  Zoxus: u('nature', 'legendary'),
  'Ancient Guardian': u('nature', 'rare'),
  'Arcane Guardian': u('arcane', 'common'),
  'Assassin Scout': u('shadow', 'uncommon', { attackImpact: 'attack.shadow' }),
  'Blind Assassin': u('shadow', 'epic', { attackImpact: 'attack.shadow' }),
  'Blood Cultist': u('shadow', 'legendary', { cast: 'curse.blood' }),
  'Defensive Scout': u('physical', 'common'),
  'Friendly Spirit': u('nature', 'uncommon'),
  'Frost Harvester': u('frost', 'epic'),
  'Frost Knight': u('frost', 'epic', { cast: 'chill.frost.zap', attackImpact: 'attack.frost' }),
  'Holy Elemental': u('holy', 'uncommon', { cast: 'heal.transfer' }),
  'Mana Golem': u('arcane', 'epic'),
  'Merciful Protector': u('holy', 'epic', { cast: 'heal.transfer' }),
  'Mirror Entity': u('arcane', 'epic', { cast: 'support.arcane', targeting: 'chosen' }),
  'Raging Berserker': u('physical', 'rare'),
  'Sacred Defender': u('holy', 'rare'),
  'Shadow Assassin': u('shadow', 'rare', { cast: 'projectile.shadow', targeting: 'chosen' }),
  'Shadow Priest': u('shadow', 'rare', { cast: 'drain.shadow', attackImpact: 'attack.shadow' }),
  'Silence Assassin': u('shadow', 'legendary', { cast: 'card.silenceAssassin.cast', attackImpact: 'card.silenceAssassin.attack' }),
  'Stone Guardian': u('nature', 'common'),
  'Twin Blade': u('physical', 'uncommon'),
  'Vigilant Guard': u('physical', 'uncommon'),
  'Water Elemental': u('frost', 'rare', { cast: 'chill.frost', targeting: 'chosen' }),
  'Aggressive Warrior': u('physical', 'common'),
  'Arcane Berserker': u('arcane', 'legendary'),
  'Arcane Protector': u('arcane', 'rare'),
  'Arcane Summoner': u('arcane', 'epic'),
  'Armored Elephant': u('nature', 'uncommon'),
  'Battle Mage': u('arcane', 'rare'),
  'Charging Knight': u('physical', 'rare'),
  'Divine Healer': u('holy', 'rare', { cast: 'heal.transfer' }),
  'Divine Protector': u('holy', 'uncommon'),
  'Fire Elemental': u('fire', 'rare', { cast: 'projectile.fire', attackImpact: 'attack.fire', targeting: 'chosen' }),
  'Flame Warrior': u('fire', 'uncommon', { attackImpact: 'attack.fire' }),
  'Guardian Totem': u('nature', 'rare', { cast: 'buff.wave.physical' }),
  'Ice Revenant': u('frost', 'rare', { cast: 'chill.frost', death: 'death.frost', targeting: 'random' }),
  'Lone Protector': u('physical', 'epic'),
  'Mana Vampire': u('shadow', 'epic', { attackImpact: 'attack.arcane' }),
  'Overloading Giant': u('arcane', 'epic'),
  Phoenix: u('fire', 'legendary', { death: 'card.phoenix.death' }),
  'Rune Defender': u('arcane', 'uncommon'),
  'Spell Breaker': u('arcane', 'uncommon'),
  'Spell Weaver': u('arcane', 'epic'),
  'Spirit Summoner': u('nature', 'epic'),
  'Swift Guardian': u('physical', 'epic'),
  'Unity Warrior': u('physical', 'epic'),
  'Wolf Warrior': u('nature', 'rare'),
  'Angel Guardian': u('holy', 'epic'),
  'Arcane Scholar': u('arcane', 'epic'),
  'Balanced Warrior': u('physical', 'common'),
  'Crystal Guardian': u('arcane', 'rare', { cast: 'heal.transfer' }),
  'Earth Golem': u('nature', 'uncommon'),
  'Echo Warrior': u('arcane', 'epic'),
  Elendralis: u('nature', 'legendary', { cast: 'heal.transfer.nature' }),
  'Elven Commander': u('nature', 'epic', { cast: 'buff.wave.nature' }),
  'Frost Overseer': u('frost', 'epic', { cast: 'chill.frost', targeting: 'random' }),
  'Healing Sentinel': u('holy', 'uncommon', { cast: 'heal.transfer' }),
  'Holy Defender': u('holy', 'rare'),
  'Life Drainer': u('shadow', 'rare', { cast: 'drain.shadow', attackImpact: 'attack.shadow' }),
  'Mana Collector': u('arcane', 'uncommon'),
  'Mind Mimic': u('arcane', 'epic'),
  'Soul Collector': u('shadow', 'epic'),
  'Soul Harvester': u('shadow', 'epic'),
  'Spirit Healer': u('holy', 'rare', { cast: 'heal.transfer' }),
  'Wise Oracle': u('arcane', 'legendary'),
  'Bee Guardian': u('nature', 'epic'),
  'Blood Knight': u('shadow', 'epic', { cast: 'curse.blood' }),
  'Chaos Lord': u('shadow', 'legendary'),
  'Eternal Wanderer': u('shadow', 'epic', { death: 'card.eternalWanderer.death' }),
  'Frost Warden': u('frost', 'rare', { cast: 'chill.frost', targeting: 'chosen' }),
  'Lava Golem': u('fire', 'epic', { cast: 'projectile.fire', targeting: 'chosen' }),
  'Light Champion': u('holy', 'uncommon'),
  'Mana Golem Elite': u('arcane', 'epic'),
  'Radiant Protector': u('holy', 'legendary'),
  'Runic Warden': u('arcane', 'epic'),
  'Taunt Collector': u('physical', 'epic', { cast: 'card.tauntCollector.cast' }),
  'Wisdom Seeker': u('arcane', 'epic'),
  'Celestial Healer': u('holy', 'epic', { cast: 'heal.transfer.big' }),
  'Fire Dragon': u('fire', 'legendary', { death: 'card.fireDragon.death' }),
  'Frost Giant': u('frost', 'epic', { cast: 'chill.frost.zap', attackImpact: 'attack.frost' }),
  'Mana Leech': u('arcane', 'legendary'),
  'Mountain Giant': u('nature', 'rare'),
  'Sleeping Giant': u('nature', 'epic'),
  'Twilight Guardian': u('holy', 'legendary', { cast: 'shield.give', targeting: 'random' }),
  'Ancient Protector': u('holy', 'legendary', { cast: 'shield.give' }),
  'Freezing Dragon': u('frost', 'legendary', { cast: 'card.freezingDragon.cast' }),
  'Time Weaver': u('arcane', 'legendary', { cast: 'card.timeWeaver.cast' }),
  'Legion Commander': u('physical', 'legendary'),
  'Sacred Dragon': u('holy', 'legendary', { cast: 'heal.transfer.big', death: 'card.sacredDragon.death' }),
  'Ancient Colossus': u('nature', 'legendary'),

  // ── spells ────────────────────────────────────────────────────────────────────────
  'Mana Fusion': s('arcane', 'epic'),
  'Divine Formation': s('holy', 'uncommon', { cast: 'spell.divineFormation' }),
  'Magic Arrows': s('arcane', 'common', { cast: 'spell.magicArrows', targeting: 'random' }),
  'Mind Copy': s('arcane', 'epic', { targeting: 'random' }),
  'Arcane Explosion': s('arcane', 'common', { cast: 'spell.arcaneExplosion' }),
  'Battle Cry': s('physical', 'epic', { cast: 'spell.battleCry' }),
  Frostbolt: s('frost', 'uncommon', { cast: 'spell.frostbolt', targeting: 'chosen' }),
  'Holy Strike': s('holy', 'uncommon', { cast: 'spell.holyStrike', targeting: 'chosen' }),
  'Lightning Bolt': s('lightning', 'common', { cast: 'spell.lightningBolt', targeting: 'chosen' }),
  'Mirror Image': s('arcane', 'rare'),
  'Sacrifice Pact': s('shadow', 'uncommon', { cast: 'spell.sacrificePact' }),
  'Shield Breaker': s('physical', 'uncommon', { cast: 'spell.shieldBreaker' }),
  'Soothing Return': s('nature', 'uncommon', { cast: 'spell.soothingReturn', targeting: 'chosen' }),
  'Source Healing': s('nature', 'rare', { cast: 'spell.sourceHealing', targeting: 'chosen' }),
  'Unity Strike': s('physical', 'rare', { cast: 'spell.unityStrike', targeting: 'chosen' }),
  'Arcane Intellect': s('arcane', 'rare'),
  'Death Touch': s('shadow', 'rare', { cast: 'spell.deathTouch', targeting: 'chosen' }),
  'Glacial Burst': s('frost', 'epic', { cast: 'spell.glacialBurst' }),
  'Healing Touch': s('holy', 'common', { cast: 'spell.healingTouch', targeting: 'chosen' }),
  'Mana Surge': s('arcane', 'epic'),
  'Mass Dispel': s('arcane', 'epic', { cast: 'spell.massDispel' }),
  'Mystic Reversal': s('arcane', 'uncommon', { cast: 'spell.mysticReversal' }),
  Fireball: s('fire', 'uncommon', { cast: 'spell.fireball', targeting: 'chosen' }),
  'Mass Fortification': s('physical', 'rare', { cast: 'spell.massFortification' }),
  'Mind Theft': s('shadow', 'legendary', { cast: 'spell.mindTheft', targeting: 'random' }),
  'Holy Nova': s('holy', 'rare', { cast: 'spell.holyNova' }),
  'Soul Exchange': s('shadow', 'legendary', { cast: 'spell.soulExchange' }),
  'Mind Control': s('shadow', 'epic', { cast: 'spell.mindControl', targeting: 'chosen' }),
  'Arcane Storm': s('arcane', 'epic', { cast: 'spell.arcaneStorm' }),
  'Inferno Wave': s('fire', 'epic', { cast: 'spell.infernoWave' }),
  'Polymorph Wave': s('arcane', 'epic', { cast: 'spell.polymorphWave' }),
  Hellfire: s('fire', 'epic', { cast: 'spell.hellfire', targeting: 'chosen' }),

  // ── secrets ───────────────────────────────────────────────────────────────────────
  Ambush: secret('shadow'),
  'Explosive Trap': secret('fire', { cast: 'spell.explosiveTrap' }),
  'Spell Reflector': { ...secret('arcane', { cast: 'spell.spellReflector' }), rarity: 'epic' },
  Counterspell: secret('arcane'),
  'Phantom Mirage': { ...secret('shadow', { cast: 'spell.phantomMirage' }), rarity: 'epic' },
  'Soul Guardian': { ...secret('holy', { cast: 'spell.soulGuardian' }), rarity: 'epic' },

  // ── tokens (PARITY §3.3) ──────────────────────────────────────────────────────────
  'The Coin': s('arcane', 'token'),
  'Hand of Fate': s('arcane', 'token'),
  'Fate Token': s('arcane', 'token'),
  Spirit: u('nature', 'token'),
  'Phoenix Hatchling': u('fire', 'token', { summon: 'card.phoenixHatchling.summon', attackImpact: 'attack.fire' }),
  Duck: u('nature', 'token'),
  Recruit: u('physical', 'token'),
  Ambusher: u('shadow', 'token', { attackImpact: 'attack.shadow' }),
};

/** Legendary units with a signature summon (`card.<camelName>.summon`, `effects/cards.ts`). */
const SIGNATURE_SUMMONS = new Set([
  'Cursed Imp',
  'Divine Squire',
  'Mystic Chronicler',
  'Spirit Guardian',
  'Zoxus',
  'Blood Cultist',
  'Silence Assassin',
  'Arcane Berserker',
  'Phoenix',
  'Elendralis',
  'Wise Oracle',
  'Chaos Lord',
  'Fire Dragon',
  'Mana Leech',
  'Twilight Guardian',
  'Ancient Protector',
  'Freezing Dragon',
  'Time Weaver',
  'Legion Commander',
  'Sacred Dragon',
  'Ancient Colossus',
  'Radiant Protector',
]);

/** `Fire Dragon` → `fireDragon`. */
export function camelName(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  return words.map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1))).join('');
}

/**
 * Fills the per-rarity defaults: legendaries get their signature summon, an element attack and an
 * element death; epics get the element flair on landing, an element attack and an element death;
 * other non-physical units attack with their element.
 */
function resolve(name: string, row: Row): CardEffects {
  const out: CardEffects = { element: row.element };
  if (row.cast) out.cast = row.cast;
  if (row.targeting) out.targeting = row.targeting;
  if (row.kind === 'unit') {
    const special = row.rarity === 'legendary' || row.rarity === 'epic';
    out.summon = row.summon ?? (row.rarity === 'legendary' && SIGNATURE_SUMMONS.has(name) ? `card.${camelName(name)}.summon` : row.rarity === 'epic' ? `flair.${row.element}` : undefined);
    out.attackImpact = row.attackImpact ?? (row.element !== 'physical' || special ? `attack.${row.element}` : undefined);
    out.death = row.death ?? (special ? `death.${row.element}` : undefined);
    if (out.summon === undefined) delete out.summon;
    if (out.attackImpact === undefined) delete out.attackImpact;
    if (out.death === undefined) delete out.death;
  }
  return out;
}

const CARD_EFFECTS: ReadonlyMap<string, CardEffects> = new Map(Object.entries(ROWS).map(([name, row]) => [name, resolve(name, row)]));

/** Hero powers by hero id (PARITY §3.5): 1 Fireblast, 2 Lesser Heal, 3 Fortune Draw, 4 Protect, 5 Battle Command, 6 Frost Nova. */
const HERO_POWER_EFFECTS: Readonly<Record<number, CardEffects>> = {
  1: { element: 'fire', cast: 'power.fireblast', targeting: 'chosen' },
  2: { element: 'holy', cast: 'power.lesserHeal', targeting: 'chosen' },
  3: { element: 'arcane' },
  4: { element: 'physical', cast: 'power.protect', targeting: 'chosen' },
  5: { element: 'physical', cast: 'power.battleCommand', targeting: 'chosen' },
  6: { element: 'frost', cast: 'power.frostNova', targeting: 'chosen' },
};

const DEFAULT_POWER: CardEffects = { element: 'arcane' };

/** Effects of a card by name; undefined = the element's generic effects (unknown card). */
export function cardEffects(name: string): CardEffects | undefined {
  return CARD_EFFECTS.get(name);
}

/** Effects of a hero power by hero id (always defined; unknown ids are arcane). */
export function heroPowerEffects(heroId: number): CardEffects {
  return HERO_POWER_EFFECTS[heroId] ?? DEFAULT_POWER;
}

/** The cast effect a card plays: its own, else its element's projectile. */
export function castEffectFor(name: string, fallbackElement: Element = 'arcane'): EffectId {
  const fx = cardEffects(name);
  return fx?.cast ?? `projectile.${fx?.element ?? fallbackElement}`;
}

/** Ready to spread into the director's `EffectLookup`: `{ timing: effectTiming, ...CARD_EFFECT_LOOKUP }`. */
export const CARD_EFFECT_LOOKUP = { card: cardEffects, heroPower: heroPowerEffects } as const;

/** Every catalogued card name (tests, playground). */
export function catalogNames(): string[] {
  return [...CARD_EFFECTS.keys()];
}

/** Catalogue rows with their kind and rarity (tests, coverage tables). */
export function catalogRows(): Array<{ name: string; kind: Kind; rarity: Row['rarity']; effects: CardEffects }> {
  return Object.entries(ROWS).map(([name, row]) => ({ name, kind: row.kind, rarity: row.rarity, effects: CARD_EFFECTS.get(name) as CardEffects }));
}
