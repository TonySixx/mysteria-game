/**
 * How the SFX library (remake-design/staging/sfx/manifest.json) maps onto game sound ids.
 * Read by tools/audio/import-sfx.mjs. Every `variant_group` of the library MUST have an
 * entry here, so a new library version cannot slip sounds in (or drop them) unnoticed.
 *
 * Fields
 *   id        dotted sound id used in code (`audio().play('ui.click')`)
 *   pack      lazy-loaded pack: ui (app start), menu (menus), match (match load), store (pack opening)
 *   bus       mixer bus: ui | sfx | voice | music | ambience
 *   priority  0–100; the voice pool steals the lowest priority first when it is full
 *   jitter    true = repeating event: ±3 % playback rate and ±1 dB volume per play
 *             (manifest playback note); false for chords/stings that must stay in tune
 *   max       concurrent instances of this id (oldest is stolen); default 4
 *   limit     starts allowed per window, default { count: 3, windowMs: 100 }
 *   cooldown  minimum ms between two starts (hover-type sounds)
 *   duck      while playing, other buses are lowered to this gain (music/ambience)
 *   lead      seconds from the file start to its hit point when the library gives none in
 *             `sync_point_s` (chain pre-rolls documented in the manifest `events` text)
 *   gain      extra factor on top of the manifest `suggested_volume`
 *   onDemand  not preloaded with its pack; loaded the first time it is played and unloaded
 *             when idle (40 s ambience beds: 14 MB decoded each)
 */

const D = {
  music: { music: 0.35, ambience: 0.5 },
  sting: { music: 0.2, ambience: 0.35 },
  big: { music: 0.5, ambience: 0.6 },
  soft: { music: 0.75 },
};

/** @type {Record<string, { id: string, pack: string, bus: string, priority: number, jitter?: boolean, max?: number, limit?: { count: number, windowMs: number }, cooldown?: number, duck?: Record<string, number>, lead?: number, gain?: number, onDemand?: boolean }>} */
export const SFX_MAP = {
  // UI (ui pack, loaded at app start) -------------------------------------------------------
  ui_button_hover: { id: 'ui.hover', pack: 'ui', bus: 'ui', priority: 20, jitter: true, cooldown: 45, max: 2 },
  ui_button_click: { id: 'ui.click', pack: 'ui', bus: 'ui', priority: 70, jitter: true, max: 3 },
  ui_button_confirm: { id: 'ui.confirm', pack: 'ui', bus: 'ui', priority: 75, max: 2 },
  ui_panel_open: { id: 'ui.panel.open', pack: 'ui', bus: 'ui', priority: 55, max: 2 },
  ui_panel_close: { id: 'ui.panel.close', pack: 'ui', bus: 'ui', priority: 55, max: 2 },
  ui_tab_switch: { id: 'ui.tab', pack: 'ui', bus: 'ui', priority: 50, jitter: true, cooldown: 40, max: 2 },
  ui_invalid: { id: 'ui.invalid', pack: 'ui', bus: 'ui', priority: 65, cooldown: 120, max: 1 },
  ui_target_start: { id: 'ui.target.start', pack: 'ui', bus: 'ui', priority: 55, max: 1 },
  ui_target_lock: { id: 'ui.target.lock', pack: 'ui', bus: 'ui', priority: 50, cooldown: 60, max: 2 },
  ui_target_cancel: { id: 'ui.target.cancel', pack: 'ui', bus: 'ui', priority: 50, max: 1 },
  ui_chat_message: { id: 'ui.chat', pack: 'ui', bus: 'ui', priority: 45, cooldown: 250, max: 1 },
  ui_notify: { id: 'ui.notify', pack: 'ui', bus: 'ui', priority: 45, cooldown: 250, max: 1 },
  ui_toggle_on: { id: 'ui.toggle.on', pack: 'ui', bus: 'ui', priority: 55, max: 2 },
  ui_toggle_off: { id: 'ui.toggle.off', pack: 'ui', bus: 'ui', priority: 55, max: 2 },

  // Menu / meta (menu pack) ------------------------------------------------------------------
  meta_gold_gain: { id: 'meta.gold', pack: 'menu', bus: 'ui', priority: 70, jitter: true, max: 2 },
  meta_purchase: { id: 'meta.purchase', pack: 'menu', bus: 'ui', priority: 75, max: 1 },
  meta_challenge_complete: { id: 'meta.challenge', pack: 'menu', bus: 'ui', priority: 85, max: 1, duck: D.big },
  meta_deck_saved: { id: 'meta.deck.saved', pack: 'menu', bus: 'ui', priority: 70, max: 1 },
  meta_deck_add_card: { id: 'meta.deck.add', pack: 'menu', bus: 'ui', priority: 55, jitter: true, max: 3 },
  meta_deck_remove_card: { id: 'meta.deck.remove', pack: 'menu', bus: 'ui', priority: 55, jitter: true, max: 3 },
  meta_cardback_unlock: { id: 'meta.cardBack.unlock', pack: 'menu', bus: 'ui', priority: 85, max: 1, duck: D.big },
  meta_cardback_unlock_epic: { id: 'meta.cardBack.unlockEpic', pack: 'menu', bus: 'ui', priority: 90, max: 1, duck: D.big },
  match_found: { id: 'match.found', pack: 'menu', bus: 'sfx', priority: 90, max: 1, duck: D.big },
  amb_menu_loop: { id: 'amb.menu', pack: 'menu', bus: 'ambience', priority: 100, max: 1, onDemand: true, gain: 0.8 },

  // Cards (match pack) -----------------------------------------------------------------------
  card_draw: { id: 'card.draw', pack: 'match', bus: 'sfx', priority: 50, jitter: true },
  card_hover: { id: 'card.hover', pack: 'match', bus: 'sfx', priority: 15, jitter: true, cooldown: 45, max: 2 },
  card_pickup: { id: 'card.pickup', pack: 'match', bus: 'sfx', priority: 55, jitter: true, max: 2 },
  card_play_whoosh: { id: 'card.play.whoosh', pack: 'match', bus: 'sfx', priority: 55, jitter: true },
  card_play_land: { id: 'card.play.land', pack: 'match', bus: 'sfx', priority: 55, jitter: true },
  card_drop_cancel: { id: 'card.dropCancel', pack: 'match', bus: 'sfx', priority: 45, jitter: true, max: 2 },
  card_burn: { id: 'card.burn', pack: 'match', bus: 'sfx', priority: 65, jitter: true, max: 3 },
  card_discard: { id: 'card.discard', pack: 'match', bus: 'sfx', priority: 65, jitter: true, max: 3 },
  card_shuffle_deck: { id: 'card.shuffle', pack: 'match', bus: 'sfx', priority: 60, max: 1 },

  // Turn and mana -----------------------------------------------------------------------------
  turn_start_player: { id: 'turn.start.self', pack: 'match', bus: 'sfx', priority: 85, max: 1, duck: D.soft },
  turn_start_opponent: { id: 'turn.start.opponent', pack: 'match', bus: 'sfx', priority: 70, max: 1 },
  turn_end: { id: 'turn.end', pack: 'match', bus: 'sfx', priority: 65, max: 1 },
  turn_timer_warning: { id: 'turn.timer.warning', pack: 'match', bus: 'sfx', priority: 80, max: 1 },
  turn_timer_tick: { id: 'turn.timer.tick', pack: 'match', bus: 'sfx', priority: 60, max: 1 },
  mana_fill: { id: 'mana.fill', pack: 'match', bus: 'sfx', priority: 40, max: 10, limit: { count: 10, windowMs: 100 } },
  mana_spend: { id: 'mana.spend', pack: 'match', bus: 'sfx', priority: 40, jitter: true, max: 2 },
  mana_gain_bonus: { id: 'mana.bonus', pack: 'match', bus: 'sfx', priority: 55, max: 2 },
  mana_overload_lock: { id: 'mana.overload', pack: 'match', bus: 'sfx', priority: 55, max: 2 },

  // Units ---------------------------------------------------------------------------------------
  unit_summon_charge: { id: 'unit.summon.charge', pack: 'match', bus: 'sfx', priority: 55, jitter: true, lead: 0.45 },
  unit_summon_light: { id: 'unit.summon.light', pack: 'match', bus: 'sfx', priority: 75, jitter: true },
  unit_summon_heavy: { id: 'unit.summon.heavy', pack: 'match', bus: 'sfx', priority: 78, jitter: true },
  unit_summon_legendary: { id: 'unit.summon.legendary', pack: 'match', bus: 'sfx', priority: 95, max: 1, duck: D.big },
  unit_summon_sweetener_rare: { id: 'unit.summon.rare', pack: 'match', bus: 'sfx', priority: 65, max: 2 },
  unit_summon_sweetener_epic: { id: 'unit.summon.epic', pack: 'match', bus: 'sfx', priority: 70, max: 2 },
  unit_attack_windup: { id: 'unit.attack.windup', pack: 'match', bus: 'sfx', priority: 55, jitter: true, lead: 0.33 },
  unit_attack_dash: { id: 'unit.attack.dash', pack: 'match', bus: 'sfx', priority: 60, jitter: true, lead: 0.24 },
  unit_impact_light: { id: 'unit.impact.light', pack: 'match', bus: 'sfx', priority: 80, jitter: true },
  unit_impact_heavy: { id: 'unit.impact.heavy', pack: 'match', bus: 'sfx', priority: 85, jitter: true },
  unit_miss: { id: 'unit.miss', pack: 'match', bus: 'sfx', priority: 70, jitter: true },
  unit_death_shatter: { id: 'unit.death', pack: 'match', bus: 'sfx', priority: 82, jitter: true },
  unit_deathrattle: { id: 'unit.deathrattle', pack: 'match', bus: 'sfx', priority: 70, jitter: true },
  unit_trigger_pulse: { id: 'unit.trigger', pack: 'match', bus: 'sfx', priority: 55, jitter: true },
  unit_buff: { id: 'unit.buff', pack: 'match', bus: 'sfx', priority: 55, jitter: true },
  unit_debuff: { id: 'unit.debuff', pack: 'match', bus: 'sfx', priority: 55, jitter: true },
  unit_heal: { id: 'unit.heal', pack: 'match', bus: 'sfx', priority: 60, jitter: true },
  unit_taunt_gain: { id: 'unit.taunt.gain', pack: 'match', bus: 'sfx', priority: 65, jitter: true },
  unit_taunt_lose: { id: 'unit.taunt.lose', pack: 'match', bus: 'sfx', priority: 60, jitter: true },
  unit_divine_shield_gain: { id: 'unit.shield.gain', pack: 'match', bus: 'sfx', priority: 65, jitter: true },
  unit_divine_shield_break: { id: 'unit.shield.break', pack: 'match', bus: 'sfx', priority: 85, jitter: true },
  unit_stealth: { id: 'unit.stealth', pack: 'match', bus: 'sfx', priority: 60, jitter: true },
  unit_freeze: { id: 'unit.freeze', pack: 'match', bus: 'sfx', priority: 70, jitter: true },
  unit_thaw: { id: 'unit.thaw', pack: 'match', bus: 'sfx', priority: 50, jitter: true },
  unit_silence: { id: 'unit.silence', pack: 'match', bus: 'sfx', priority: 65, jitter: true },
  unit_transform: { id: 'unit.transform', pack: 'match', bus: 'sfx', priority: 70, jitter: true },
  unit_bounce_hand: { id: 'unit.bounce', pack: 'match', bus: 'sfx', priority: 65, jitter: true },
  unit_steal: { id: 'unit.steal', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  unit_copy: { id: 'unit.copy', pack: 'match', bus: 'sfx', priority: 65, jitter: true },

  // Spells by element ---------------------------------------------------------------------------
  ...elementSpells(['fire', 'frost', 'lightning', 'arcane', 'holy', 'shadow', 'nature']),
  spell_physical_cast: { id: 'spell.physical.cast', pack: 'match', bus: 'sfx', priority: 70, jitter: true, max: 3 },
  spell_fizzle: { id: 'spell.fizzle', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  secret_set: { id: 'secret.set', pack: 'match', bus: 'sfx', priority: 70, max: 2 },
  secret_trigger: { id: 'secret.trigger', pack: 'match', bus: 'sfx', priority: 90, max: 2 },

  // Heroes ----------------------------------------------------------------------------------------
  hero_power_generic: { id: 'hero.power.generic', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_power_fire: { id: 'hero.power.fire', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_power_holy: { id: 'hero.power.holy', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_power_arcane: { id: 'hero.power.arcane', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_power_earth: { id: 'hero.power.earth', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_power_war: { id: 'hero.power.war', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_power_frost: { id: 'hero.power.frost', pack: 'match', bus: 'sfx', priority: 75, max: 2 },
  hero_damaged_light: { id: 'hero.damage.light', pack: 'match', bus: 'sfx', priority: 85, jitter: true, max: 3 },
  hero_damaged_heavy: { id: 'hero.damage.heavy', pack: 'match', bus: 'sfx', priority: 88, jitter: true, max: 3 },
  hero_healed: { id: 'hero.heal', pack: 'match', bus: 'sfx', priority: 70, jitter: true, max: 2 },
  hero_low_health_heartbeat_loop: { id: 'hero.lowHealth.loop', pack: 'match', bus: 'sfx', priority: 90, max: 1 },
  hero_low_health_warning: { id: 'hero.lowHealth.warning', pack: 'match', bus: 'sfx', priority: 92, max: 1, duck: D.soft },
  hero_fatigue: { id: 'hero.fatigue', pack: 'match', bus: 'sfx', priority: 80, max: 2 },
  hero_death_shatter: { id: 'hero.death', pack: 'match', bus: 'sfx', priority: 98, max: 2, duck: D.big },

  // Match stings ------------------------------------------------------------------------------
  match_start: { id: 'match.start', pack: 'match', bus: 'sfx', priority: 96, max: 1, duck: D.big },
  match_victory: { id: 'match.victory', pack: 'match', bus: 'sfx', priority: 100, max: 1, duck: D.sting },
  match_defeat: { id: 'match.defeat', pack: 'match', bus: 'sfx', priority: 100, max: 1, duck: D.sting },
  match_draw: { id: 'match.draw', pack: 'match', bus: 'sfx', priority: 100, max: 1, duck: D.sting },
  match_surrender: { id: 'match.surrender', pack: 'match', bus: 'sfx', priority: 95, max: 1, duck: D.big },
  match_opponent_disconnected: { id: 'match.opponent.disconnected', pack: 'match', bus: 'sfx', priority: 80, max: 1 },
  match_opponent_reconnected: { id: 'match.opponent.reconnected', pack: 'match', bus: 'sfx', priority: 80, max: 1 },
  amb_battlefield_loop: { id: 'amb.match', pack: 'match', bus: 'ambience', priority: 100, max: 1, onDemand: true, gain: 0.9 },

  // Pack opening (store pack) -----------------------------------------------------------------
  pack_pickup: { id: 'pack.pickup', pack: 'store', bus: 'sfx', priority: 70, max: 1 },
  pack_charge: { id: 'pack.charge', pack: 'store', bus: 'sfx', priority: 75, max: 1, lead: 1.6 },
  pack_tear: { id: 'pack.tear', pack: 'store', bus: 'sfx', priority: 85, max: 1 },
  pack_burst: { id: 'pack.burst', pack: 'store', bus: 'sfx', priority: 90, max: 1, duck: D.big },
  pack_card_flip: { id: 'pack.flip', pack: 'store', bus: 'sfx', priority: 70, jitter: true, max: 5, limit: { count: 5, windowMs: 100 } },
  pack_reveal_common: { id: 'pack.reveal.common', pack: 'store', bus: 'sfx', priority: 70, max: 3 },
  pack_reveal_uncommon: { id: 'pack.reveal.uncommon', pack: 'store', bus: 'sfx', priority: 72, max: 3 },
  pack_reveal_rare: { id: 'pack.reveal.rare', pack: 'store', bus: 'sfx', priority: 80, max: 3 },
  pack_reveal_epic: { id: 'pack.reveal.epic', pack: 'store', bus: 'sfx', priority: 90, max: 2, duck: D.big },
  pack_reveal_legendary: { id: 'pack.reveal.legendary', pack: 'store', bus: 'sfx', priority: 98, max: 2, duck: D.music },
};

function elementSpells(elements) {
  const out = {};
  for (const el of elements) {
    out[`spell_${el}_cast`] = { id: `spell.${el}.cast`, pack: 'match', bus: 'sfx', priority: 70, jitter: true, max: 3 };
    out[`spell_${el}_travel_loop`] = { id: `spell.${el}.travel`, pack: 'match', bus: 'sfx', priority: 50, max: 4 };
    out[`spell_${el}_impact`] = { id: `spell.${el}.impact`, pack: 'match', bus: 'sfx', priority: 82, jitter: true, max: 4 };
    out[`spell_${el}_aoe`] = { id: `spell.${el}.aoe`, pack: 'match', bus: 'sfx', priority: 88, max: 2, duck: D.soft };
  }
  return out;
}

/**
 * Hero intro voice lines (1.x recordings, PARITY §2.16). The import normalises them to one
 * speech loudness (they range from -26.4 to -18.5 LUFS) and encodes ogg + mp3 copies; the
 * legacy originals stay untouched for 1.x.
 */
export const VOICE_TARGET_LUFS = -18;
export const VOICE_LINES = [
  { image: 'mage', file: 'mage_speech.mp3', line: 'Time to make things disappear... permanently!' },
  { image: 'priest', file: 'priest_speech.mp3', line: "Let's heal... your defeat!" },
  { image: 'seer', file: 'seer_speech.mp3', line: 'I already saw you lose!' },
  { image: 'defender', file: 'defender_speech.mp3', line: 'Stand behind me... or else!' },
  { image: 'warrior', file: 'warrior_speech.mp3', line: 'Strength needs no strategy!' },
  { image: 'frostmage', file: 'frostmage-speech.mp3', line: 'Ice to meet you!' },
];
