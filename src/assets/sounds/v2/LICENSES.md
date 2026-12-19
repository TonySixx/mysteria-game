# Sounds in `src/assets/sounds/v2/` — sources and licences

Imported by `tools/audio/import-sfx.mjs` from the Mysteria 2.0 SFX library "Mysteria 2.0 sound effects" 1.0.0 (2026-12-19).
The library licence record follows verbatim after the project-owned files below.

## Project-owned recordings kept from Mysteria 1.x

| File | Source | Licence |
|---|---|---|
| `voice/hero_mage_intro.{ogg,mp3}` | `src/assets/sounds/mage_speech.mp3` (1.x hero intro line "Time to make things disappear... permanently!"), loudness-normalised to -18 LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |
| `voice/hero_priest_intro.{ogg,mp3}` | `src/assets/sounds/priest_speech.mp3` (1.x hero intro line "Let's heal... your defeat!"), loudness-normalised to -18 LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |
| `voice/hero_seer_intro.{ogg,mp3}` | `src/assets/sounds/seer_speech.mp3` (1.x hero intro line "I already saw you lose!"), loudness-normalised to -18 LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |
| `voice/hero_defender_intro.{ogg,mp3}` | `src/assets/sounds/defender_speech.mp3` (1.x hero intro line "Stand behind me... or else!"), loudness-normalised to -18 LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |
| `voice/hero_warrior_intro.{ogg,mp3}` | `src/assets/sounds/warrior_speech.mp3` (1.x hero intro line "Strength needs no strategy!"), loudness-normalised to -18 LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |
| `voice/hero_frostmage_intro.{ogg,mp3}` | `src/assets/sounds/frostmage-speech.mp3` (1.x hero intro line "Ice to meet you!"), loudness-normalised to -18 LUFS (EBU R128, ffmpeg loudnorm, true peak -1.5 dBTP) | Owned by the game; same terms as the 1.x original |
| `src/assets/music/msc_main.mp3`, `msc_game.mp3` (used unchanged, not copied) | 1.x menu and match music | Owned by the game (kept at the owner's request) |

---

## Library: Mysteria 2.0 SFX — sources and licences

Every file in `audio/` is either **original synthesis** made for this project (numpy/scipy, scripts in `remake-design/sfx-work/scripts/`) or original synthesis **layered with CC0 (public-domain) recordings**. No CC-BY, no 'royalty-free with conditions' material and nothing taken from games was used. Credit is not required by CC0; crediting Kenney.nl and rubberduck (OpenGameArt) is a courtesy.

## Third-party packs used

| Pack | Author | Licence | Page | Download | Licence evidence | Files used |
|---|---|---|---|---|---|---|
| Casino Audio ("54 Casino sound effects (cards, dice, chips)") | Kenney Vleugels (Kenney.nl) | CC0 1.0 Universal (public domain dedication) | https://opengameart.org/content/54-casino-sound-effects-cards-dice-chips | https://opengameart.org/sites/default/files/kenney_casino-audio.zip | OGA licence field 'CC0'; License.txt in the zip: 'License (Creative Commons Zero, CC0) http://creativecommons.org/publicdomain/zero/1.0/' | card-place-1.ogg, card-place-2.ogg, card-place-4.ogg, card-shove-1.ogg, card-shove-2.ogg, card-shove-3.ogg, card-shove-4.ogg, card-shuffle.ogg, card-slide-1.ogg, card-slide-2.ogg, card-slide-3.ogg, card-slide-4.ogg, card-slide-5.ogg, card-slide-6.ogg, card-slide-7.ogg, card-slide-8.ogg, cards-pack-open-2.ogg, chips-collide-2.ogg, chips-stack-1.ogg, chips-stack-4.ogg |
| Interface Sounds | Kenney Vleugels (Kenney.nl) | CC0 1.0 Universal (public domain dedication) | https://opengameart.org/content/interface-sounds | https://opengameart.org/sites/default/files/kenney_interfaceSounds.zip | OGA licence field 'CC0'; License.txt in the zip | glass_001.ogg, glass_002.ogg, glass_004.ogg, glass_005.ogg |
| RPG Audio ("50 RPG sound effects") | Kenney Vleugels (Kenney.nl) | CC0 1.0 Universal (public domain dedication) | https://opengameart.org/content/50-rpg-sound-effects | https://opengameart.org/sites/default/files/RPGsounds_Kenney.zip | OGA licence field 'CC0'; license.txt in the zip: 'License (CC0) http://creativecommons.org/publicdomain/zero/1.0/' | bookPlace1.ogg, chop.ogg, cloth1.ogg, cloth2.ogg, creak1.ogg, creak2.ogg, creak3.ogg, handleCoins.ogg, handleCoins2.ogg, handleSmallLeather.ogg, metalLatch.ogg, metalPot1.ogg, metalPot2.ogg |
| Sci-Fi Sounds | Kenney Vleugels (Kenney.nl) | CC0 1.0 Universal (public domain dedication) | https://opengameart.org/content/sci-fi-sounds | https://opengameart.org/sites/default/files/sci-fi_sounds.zip | OGA licence field 'CC0'; License.txt in the zip | explosionCrunch_000.ogg, explosionCrunch_003.ogg, explosionCrunch_004.ogg, forceField_002.ogg, impactMetal_000.ogg, impactMetal_002.ogg, impactMetal_004.ogg |
| 75 CC0 breaking / falling / hit sfx | rubberduck (opengameart.org/users/rubberduck) | CC0 1.0 Universal (public domain dedication) | https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx | https://opengameart.org/sites/default/files/sfx_breaking_and_falling.zip | OGA licence field 'CC0' (the zip contains no licence file) | bfh1_glass_breaking_01.ogg, bfh1_glass_breaking_02.ogg, bfh1_glass_breaking_03.ogg, bfh1_glass_breaking_04.ogg, bfh1_glass_breaking_05.ogg, bfh1_glass_breaking_06.ogg, bfh1_metal_falling_02.ogg, bfh1_metal_hit_02.ogg, bfh1_metal_hit_05.ogg, bfh1_rock_breaking_02.ogg, bfh1_rock_breaking_03.ogg, bfh1_rock_falling_01.ogg, bfh1_rock_falling_04.ogg |
| 80 CC0 RPG SFX | rubberduck (opengameart.org/users/rubberduck) | CC0 1.0 Universal (public domain dedication) | https://opengameart.org/content/80-cc0-rpg-sfx | https://opengameart.org/sites/default/files/80-CC0-RPG-SFX_0.zip | OGA licence field 'CC0' (the zip contains no licence file) | blade_02.ogg, chain_01.ogg, chain_02.ogg |

Downloaded and checked but not used in the final mix: UI Audio ("51 UI sound effects (buttons, switches and clicks)"), 100 CC0 SFX.

Copies of every pack zip and its OpenGameArt page (licence field) are kept in `remake-design/sfx-work/sources/<pack>/`.

## Per-file record

| File (.ogg + .mp3) | Source type | CC0 layers (pack: file) | How it was made |
|---|---|---|---|
| ui_button_hover_01 | synthesised | — | Tiny crystal tick: 4-partial glass ping (D lydian, one pitch per variant) plus a 4 ms air puff, small room. |
| ui_button_hover_02 | synthesised | — | Tiny crystal tick: 4-partial glass ping (D lydian, one pitch per variant) plus a 4 ms air puff, small room. |
| ui_button_hover_03 | synthesised | — | Tiny crystal tick: 4-partial glass ping (D lydian, one pitch per variant) plus a 4 ms air puff, small room. |
| ui_button_click_01 | synthesised | — | Crystal key press: short wooden-stone 'thock' body + click transient + bright crystal ping, small room. |
| ui_button_click_02 | synthesised | — | Crystal key press: short wooden-stone 'thock' body + click transient + bright crystal ping, small room. |
| ui_button_click_03 | synthesised | — | Crystal key press: short wooden-stone 'thock' body + click transient + bright crystal ping, small room. |
| ui_button_confirm_01 | synthesised | — | Primary confirm: crystal key press followed by a rising two-note crystal chime (A5 -> D6) and a few star motes. |
| ui_panel_open_01 | synthesised | — | Airy upward swish (pink noise band 350 -> 2600 Hz with a faint whistle) landing on a soft crystal pluck and a low hum. |
| ui_panel_close_01 | synthesised | — | Downward swish (2200 -> 300 Hz) settling on a soft muted thud and a low crystal tick. |
| ui_tab_switch_01 | synthesised | — | Quick paper flick (band-passed noise, 25 ms) with a light crystal tick. |
| ui_tab_switch_02 | synthesised | — | Quick paper flick (band-passed noise, 25 ms) with a light crystal tick. |
| ui_invalid_01 | synthesised | — | Muted 'nope': two short soft-square tones falling a tritone (G#4 -> D4), detuned for a dull buzz, over a damped thud. Firm but not harsh. |
| ui_invalid_02 | synthesised | — | Muted 'nope': two short soft-square tones falling a tritone (G#4 -> D4), detuned for a dull buzz, over a damped thud. Firm but not harsh. |
| ui_target_start_01 | synthesised | — | Arcane 'fwip' up: sine glide 320 -> 1500 Hz with vibrato, upward air swish and three star motes; leaves a faint hum. |
| ui_target_lock_01 | synthesised | — | Lock-on 'chk-ting': tight click and mini thump with a crystal fifth (D6 + A6). |
| ui_target_cancel_01 | synthesised | — | Arcane 'fwip' down: sine glide 1200 -> 300 Hz with a soft falling air swish. |
| ui_chat_message_01 | synthesised | — | Soft two-note crystal blip (F#6 -> A6), rounded attack, gentle room. |
| ui_notify_01 | synthesised | — | Single soft crystal chime (B5) with two trailing star motes. |
| ui_toggle_on_01 | synthesised | — | Small latch click with a rising glass tick. |
| ui_toggle_off_01 | synthesised | — | Small latch click with a lower glass tick. |
| card_draw_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-1.ogg | Real card slide (Kenney Casino Audio) layered with an airy whoosh and a small arrival sparkle. |
| card_draw_02 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-3.ogg | Real card slide (Kenney Casino Audio) layered with an airy whoosh and a small arrival sparkle. |
| card_draw_03 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-5.ogg | Real card slide (Kenney Casino Audio) layered with an airy whoosh and a small arrival sparkle. |
| card_hover_01 | synthesised | — | Very short soft paper lift (band-passed noise swell) with a barely audible glass tick. |
| card_hover_02 | synthesised | — | Very short soft paper lift (band-passed noise swell) with a barely audible glass tick. |
| card_hover_03 | synthesised | — | Very short soft paper lift (band-passed noise swell) with a barely audible glass tick. |
| card_pickup_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-2.ogg | Head of a real card slide (Kenney) + short rising swish and a faint magical hum that 'charges' the card. |
| card_pickup_02 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-4.ogg | Head of a real card slide (Kenney) + short rising swish and a faint magical hum that 'charges' the card. |
| card_play_whoosh_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-shove-1.ogg | Card flight: pink-noise swish (500 -> 2600 -> 900 Hz) with whistle and flutter, a real card shove underneath and a sparkle trail. |
| card_play_whoosh_02 | synthesised + CC0 sample layers | kenney_casino_audio: card-shove-3.ogg | Card flight: pink-noise swish (500 -> 2600 -> 900 Hz) with whistle and flutter, a real card shove underneath and a sparkle trail. |
| card_play_whoosh_03 | synthesised + CC0 sample layers | kenney_casino_audio: card-shove-4.ogg | Card flight: pink-noise swish (500 -> 2600 -> 900 Hz) with whistle and flutter, a real card shove underneath and a sparkle trail. |
| card_play_land_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-place-1.ogg | Real card slap (Kenney card-place) on a short stone thud, with a small rune glint. |
| card_play_land_02 | synthesised + CC0 sample layers | kenney_casino_audio: card-place-4.ogg | Real card slap (Kenney card-place) on a short stone thud, with a small rune glint. |
| card_drop_cancel_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-6.ogg | Card slide pitched down a little with a soft falling swish. |
| card_burn_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-7.ogg | Card ignites: fire 'whumph' (low-passed brown noise burst), ember crackle, paper slide, ash sparkle falling. |
| card_discard_01 | synthesised | — | Shadow dissolve: reversed dark swell into a muffled 'fwoom', whispery noise and sinking glide. |
| card_shuffle_deck_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-shuffle.ogg | Real riffle shuffle (Kenney card-shuffle, first riffle) wrapped in a swirling arcane FM shimmer and sparkles. |
| turn_start_player_01 | synthesised | — | Ley-line surge: rising whistle-swish into a bright D-major crystal chord (D5 A5 D6 F#6 A6), soft low bell D3, soft thump and a star-mote tail. |
| turn_start_opponent_01 | synthesised | — | Darker, lower answer: short falling swish, A-minor-ish crystal dyad (A4 E5) muffled, soft low bell A2. |
| turn_end_01 | synthesised | — | Big crystal key 'chunk' (click + thump) then a falling crystal dyad (A5 -> D5) over a downward swish. |
| turn_timer_warning_01 | synthesised | — | Fuse ignites: crackle that thickens, a dissonant rising tremolo cluster (G#/A) and three quickening pulses. |
| turn_timer_tick_01 | synthesised | — | Crystal clock tick: woody click body + short glass ping (E7 tick, B6 tock). |
| turn_timer_tick_02 | synthesised | — | Crystal clock tick: woody click body + short glass ping (E7 tick, B6 tock). |
| mana_fill_01 | synthesised | — | Glassy 'shwing' up: 60 ms sine blip glide into a crystal ping (D6 / F#6 / A6). |
| mana_fill_02 | synthesised | — | Glassy 'shwing' up: 60 ms sine blip glide into a crystal ping (D6 / F#6 / A6). |
| mana_fill_03 | synthesised | — | Glassy 'shwing' up: 60 ms sine blip glide into a crystal ping (D6 / F#6 / A6). |
| mana_spend_01 | synthesised | — | Crystals drain: quick falling triplet of glass pings (A6 F#6 D6) over a reversed air 'fffp'. |
| mana_gain_bonus_01 | synthesised | — | Bright rising crystal arpeggio (D6 F#6 A6 D7) with an FM shimmer and a thin upward swish. |
| mana_overload_lock_01 | synthesised + CC0 sample layers | kenney_rpg_audio: metalLatch.ogg; rubberduck_80_rpg: chain_01.ogg | Real metal latch (Kenney RPG Audio) + dull muffled crystal thunk + low thud: a crystal being chained shut. |
| unit_summon_charge_01 | synthesised | — | Column of light: rising band of noise + tonal riser cluster with accelerating tremolo + sparkles, peaking at the end so the slam follows (ends at its peak by design: always follow it with unit_summon_*). |
| unit_summon_light_01 | synthesised | — | Token slam: punchy thump + small stone crack, gritty debris and dust puff, then the rune circle ignites with a crystal ping. |
| unit_summon_light_02 | synthesised | — | Token slam: punchy thump + small stone crack, gritty debris and dust puff, then the rune circle ignites with a crystal ping. |
| unit_summon_light_03 | synthesised | — | Token slam: punchy thump + small stone crack, gritty debris and dust puff, then the rune circle ignites with a crystal ping. |
| unit_summon_heavy_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_rock_breaking_03.ogg | Heavy slam: deep pitched boom + saturated thump, stone crack, rubble scatter (synth debris + real rock break), dust and a low crystal ring. |
| unit_summon_heavy_02 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_rock_breaking_02.ogg | Heavy slam: deep pitched boom + saturated thump, stone crack, rubble scatter (synth debris + real rock break), dust and a low crystal ring. |
| unit_summon_legendary_01 | synthesised | — | Legendary entrance: 0.9 s swell (choir 'ah' D-major chord, riser, gathering gold sparkles) into a huge slam (boom, thump, crack, rubble), a bright D-major crystal chord, a low bell and a long god-ray shimmer tail. |
| unit_summon_sweetener_rare_01 | synthesised | — | Sapphire burst: quick upward swish, bright crystal ping B6 and a cloud of high star motes. |
| unit_summon_sweetener_epic_01 | synthesised | — | Amethyst rune ring: reversed swell into a lydian crystal chord (D5 G#5 C#6) with a rotating FM shimmer and a low vibrato 'vwomm'. |
| unit_attack_windup_01 | synthesised | — | Tension: low rising strain tone (140 -> 260 Hz), stone creak grains and a reversed air pull. |
| unit_attack_dash_01 | synthesised | — | Heavy lunge whoosh: wide pink-noise band sweeping up then down with turbulence flutter, a low 'vroom' glide and air whistle. |
| unit_attack_dash_02 | synthesised | — | Heavy lunge whoosh: wide pink-noise band sweeping up then down with turbulence flutter, a low 'vroom' glide and air whistle. |
| unit_attack_dash_03 | synthesised | — | Heavy lunge whoosh: wide pink-noise band sweeping up then down with turbulence flutter, a low 'vroom' glide and air whistle. |
| unit_impact_light_01 | synthesised + CC0 sample layers | kenney_rpg_audio: chop.ogg | Punchy hit: saturated thump + crack + debris grit (synth) layered with a real wood 'chop' transient (Kenney RPG) and a bright star-burst glint. |
| unit_impact_light_02 | synthesised + CC0 sample layers | kenney_rpg_audio: chop.ogg | Punchy hit: saturated thump + crack + debris grit (synth) layered with a real wood 'chop' transient (Kenney RPG) and a bright star-burst glint. |
| unit_impact_light_03 | synthesised + CC0 sample layers | kenney_rpg_audio: chop.ogg | Punchy hit: saturated thump + crack + debris grit (synth) layered with a real wood 'chop' transient (Kenney RPG) and a bright star-burst glint. |
| unit_impact_heavy_01 | synthesised + CC0 sample layers | kenney_scifi_sounds: impactMetal_000.ogg; rubberduck_75_breaking: bfh1_rock_breaking_03.ogg | Heavy hit: deep thump + short boom, wide crack, stone crunch (real rock break) and metal body (Kenney sci-fi impactMetal) with rubble scatter. |
| unit_impact_heavy_02 | synthesised + CC0 sample layers | kenney_scifi_sounds: impactMetal_002.ogg; rubberduck_75_breaking: bfh1_rock_breaking_02.ogg | Heavy hit: deep thump + short boom, wide crack, stone crunch (real rock break) and metal body (Kenney sci-fi impactMetal) with rubble scatter. |
| unit_impact_heavy_03 | synthesised + CC0 sample layers | kenney_scifi_sounds: impactMetal_004.ogg; rubberduck_75_breaking: bfh1_rock_breaking_03.ogg | Heavy hit: deep thump + short boom, wide crack, stone crunch (real rock break) and metal body (Kenney sci-fi impactMetal) with rubble scatter. |
| unit_miss_01 | synthesised | — | Cartoon whiff: thin fast swish passing by plus a falling 'whoops' sine (900 -> 450 Hz). |
| unit_death_shatter_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_01.ogg | 0.28 s of crackling light leaking through cracks (accelerating ice-crack clicks + rising glow tone), then the burst: crack, thump, real glass break, synthetic glass shards and stone rubble, and a reversed air pull into the void with star motes. |
| unit_death_shatter_02 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_03.ogg | 0.28 s of crackling light leaking through cracks (accelerating ice-crack clicks + rising glow tone), then the burst: crack, thump, real glass break, synthetic glass shards and stone rubble, and a reversed air pull into the void with star motes. |
| unit_death_shatter_03 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_06.ogg | 0.28 s of crackling light leaking through cracks (accelerating ice-crack clicks + rising glow tone), then the burst: crack, thump, real glass break, synthetic glass shards and stone rubble, and a reversed air pull into the void with star motes. |
| unit_deathrattle_01 | synthesised | — | Ghostly trigger: reversed dark swell into a low bell toll (D3) with a whispering 'oo' formant breath and a rune hum. |
| unit_trigger_pulse_01 | synthesised | — | Rune pulse: quick 'vwip' glide (400 -> 900 Hz), crystal ping and a short expanding shock-ring swish (_01 bright teal, _02 lower). |
| unit_trigger_pulse_02 | synthesised | — | Rune pulse: quick 'vwip' glide (400 -> 900 Hz), crystal ping and a short expanding shock-ring swish (_01 bright teal, _02 lower). |
| unit_buff_01 | synthesised | — | Ascending ribbon: fast pentatonic crystal run (D5 E5 F#5 A5 B5 D6) over an upward whistle-swish, ending in a bouncy 'pop' (short thump + D7 ping). |
| unit_debuff_01 | synthesised | — | Sinking warble: wobbling sine glide D5 -> F4, low-passed, with a downward swish and a dull thud at the bottom. |
| unit_heal_01 | synthesised | — | Gentle green-gold rise: soft-attack crystal triad (D6 F#6 A6) with an upward spiral of star motes and a warm pad breath. |
| unit_taunt_gain_01 | synthesised + CC0 sample layers | kenney_rpg_audio: metalPot1.ogg | Stone wall grinds up (gated brown-noise grind) and locks with a shield clang (real metal pot hit, Kenney RPG) on a thump. |
| unit_taunt_lose_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_rock_falling_04.ogg | Wall crumbles: soft crack, low rumble and a falling scatter of small stones (synth debris + real rock fall). |
| unit_divine_shield_gain_01 | synthesised + CC0 sample layers | kenney_scifi_sounds: forceField_002.ogg | Holy bubble: short choir 'oh' swell (D5 A5), a glassy rising 'bloop', an energy-shield hum (Kenney sci-fi forceField, filtered) and a gold sparkle. |
| unit_divine_shield_break_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_02.ogg | Glass-crystal POP: razor transient + real glass break (rubberduck CC0) + bright synthetic shard spray, a holy ring (A6 D7 E7) and a short air puff. |
| unit_divine_shield_break_02 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_05.ogg | Glass-crystal POP: razor transient + real glass break (rubberduck CC0) + bright synthetic shard spray, a holy ring (A6 D7 E7) and a short air puff. |
| unit_divine_shield_break_03 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_04.ogg | Glass-crystal POP: razor transient + real glass break (rubberduck CC0) + bright synthetic shard spray, a holy ring (A6 D7 E7) and a short air puff. |
| unit_stealth_01 | synthesised | — | Fade into shadow: reversed high swish 'shhwip', falling soft sine and a whisper breath, low-passed tail. |
| unit_freeze_01 | synthesised + CC0 sample layers | kenney_interface_sounds: glass_001.ogg | Ice encasing: accelerating ice-crackle clicks, frost hiss, a cold rising crystal cluster (E6 B6 E7) and a final crystalline clink on a dull thud. |
| unit_freeze_02 | synthesised + CC0 sample layers | kenney_interface_sounds: glass_004.ogg | Ice encasing: accelerating ice-crackle clicks, frost hiss, a cold rising crystal cluster (E6 B6 E7) and a final crystalline clink on a dull thud. |
| unit_thaw_01 | synthesised | — | Thaw: ice cracks, a small low-pitched shard spill, two water drips (fast upward pitch blips) and a soft hiss. |
| unit_silence_01 | synthesised | — | Damper: a 'shhh' burst, a rune ping that is choked and bent down, and a muffled thump. |
| unit_transform_01 | synthesised | — | Cartoon polymorph: swirling FM warble whose vibrato speeds up, a 'poof' (noise puff + soft thump) and a springy 'bwoing' with sparkles. |
| unit_bounce_hand_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-8.ogg | Lift-off: rising swish (400 -> 3500 Hz) + rune 'pop' blip + real card slide as it lands in the hand. |
| unit_steal_01 | synthesised + CC0 sample layers | rubberduck_80_rpg: chain_02.ogg; kenney_rpg_audio: metalLatch.ogg | Dark chains: real chain rattle (rubberduck CC0) whipped by a swish, a swirling tritone FM warble (D3/G#3) and a clamp (thump + latch). |
| unit_copy_01 | synthesised | — | Mirror shimmer: crystal ping echoed three times, each echo slightly higher and brighter, with a chorus shimmer and a soft swish. |
| spell_fire_cast_01 | synthesised | — | Ignition 'fwoomph': low swish rising 150 -> 900 Hz, a roaring fire swell with ember crackle, and a magenta rune glint on top. |
| spell_fire_travel_loop_01 | synthesised | — | Seamless 1.5 s loop: roaring fire body with spinning amplitude flutter, ember crackle and a soft high hiss. |
| spell_fire_impact_01 | synthesised + CC0 sample layers | kenney_scifi_sounds: explosionCrunch_000.ogg | Fire explosion: pitched boom + crack, a real explosion crunch (Kenney sci-fi explosionCrunch), roaring flame burst and a crackling ember tail. |
| spell_fire_impact_02 | synthesised + CC0 sample layers | kenney_scifi_sounds: explosionCrunch_003.ogg | Fire explosion: pitched boom + crack, a real explosion crunch (Kenney sci-fi explosionCrunch), roaring flame burst and a crackling ember tail. |
| spell_fire_aoe_01 | synthesised + CC0 sample layers | kenney_scifi_sounds: explosionCrunch_004.ogg | Inferno wave: a 2 s roaring sweep across the board, three staggered fire bursts with booms, rumble and dense ember crackle. |
| spell_frost_cast_01 | synthesised | — | Crystalline inhale: reversed ice-shard spray rising into a cold crystal dyad (E6 B6), with frost hiss. |
| spell_frost_travel_loop_01 | synthesised | — | Seamless 1.5 s loop: icy whistling wind (resonant high noise band), swirling flutter and sparse tinkling ice pings. |
| spell_frost_impact_01 | synthesised + CC0 sample layers | kenney_interface_sounds: glass_002.ogg | Ice shard burst: sharp crack, dense glass-shard spray (synth + Kenney glass tap), crystalline 'ksshh' and a dull thud. |
| spell_frost_impact_02 | synthesised + CC0 sample layers | kenney_interface_sounds: glass_005.ogg | Ice shard burst: sharp crack, dense glass-shard spray (synth + Kenney glass tap), crystalline 'ksshh' and a dull thud. |
| spell_frost_aoe_01 | synthesised | — | Blizzard sweep: big icy wind swell, ice crystallising across the board, rising cold crystal cluster and three freezing crack bursts. |
| spell_lightning_cast_01 | synthesised | — | Charge-up: electric buzz whose density rises, a whining sine 300 -> 1500 Hz and spitting crackle. |
| spell_lightning_travel_loop_01 | synthesised | — | Seamless 1.2 s loop: arcing electric buzz with random gating, jittered pitch and HF spit. |
| spell_lightning_impact_01 | synthesised | — | Thunder strike: razor broadband crack, resonant zap sweeping 8 kHz -> 400 Hz, 150 ms electric burst and a rolling thunder rumble. |
| spell_lightning_impact_02 | synthesised | — | Thunder strike: razor broadband crack, resonant zap sweeping 8 kHz -> 400 Hz, 150 ms electric burst and a rolling thunder rumble. |
| spell_lightning_aoe_01 | synthesised | — | Storm: three staggered thunder strikes over continuous electric crackle and a long rumble. |
| spell_arcane_cast_01 | synthesised | — | Arcane swirl: rising FM shimmer, upward swish, a lydian crystal triad (D6 G#6 C#7) and rune sparkles. |
| spell_arcane_travel_loop_01 | synthesised | — | Seamless 1.4 s loop: humming detuned FM tone with 12 Hz tremolo, a whirring band of air and steady sparkle grains. |
| spell_arcane_impact_01 | synthesised | — | Arcane 'bwomm': tonal impact (sine sweep 700 -> 180 Hz + FM bell ring) with a thump, a sparkle burst and an expanding shock-ring swish. |
| spell_arcane_impact_02 | synthesised | — | Arcane 'bwomm': tonal impact (sine sweep 700 -> 180 Hz + FM bell ring) with a thump, a sparkle burst and an expanding shock-ring swish. |
| spell_arcane_aoe_01 | synthesised | — | Arcane explosion ring: reversed shimmer suck-in, a big tonal 'vwoom' with a lydian crystal cluster, low boom and a sparkle storm. |
| spell_holy_cast_01 | synthesised | — | Choir 'ah' swell (D5 F#5 A5) with a bright bell chime A5 and a rising shimmer. |
| spell_holy_travel_loop_01 | synthesised | — | Seamless 1.5 s loop: shimmering beam (D6/A6 sine cluster with slow beating and tremolo), airy hiss and steady gold motes. |
| spell_holy_impact_01 | synthesised | — | Smite: bright bell strike (A5 / B5) fused with a crystal cluster, white-flash crack, soft boom and a gold sparkle burst. |
| spell_holy_impact_02 | synthesised | — | Smite: bright bell strike (A5 / B5) fused with a crystal cluster, white-flash crack, soft boom and a gold sparkle burst. |
| spell_holy_aoe_01 | synthesised | — | Holy nova: choir D-major chord bursting open, low bell D3, an outward ring swish and a falling shower of gold sparkles. |
| spell_shadow_cast_01 | synthesised | — | Dark whisper swell: breathy formant noise 'hhaa', a reversed low bell and detuned low saws (D2 + G#2 tritone) rising. |
| spell_shadow_travel_loop_01 | synthesised | — | Seamless 1.5 s loop: smoky low growl (detuned saws, wobbling low-pass), whisper noise and a faint rumble. |
| spell_shadow_impact_01 | synthesised | — | Implosion: 0.32 s reversed swell sucking inward, then a heavy thud, a dark low FM ring and a whispering tail (impact at sync_point_s). |
| spell_shadow_impact_02 | synthesised | — | Implosion: 0.32 s reversed swell sucking inward, then a heavy thud, a dark low FM ring and a whispering tail (impact at sync_point_s). |
| spell_shadow_aoe_01 | synthesised | — | Shadow wave: long reversed swell, deep boom with a dark FM drone (D2/G#2), layered whispers and low rumble. |
| spell_nature_cast_01 | synthesised + CC0 sample layers | kenney_rpg_audio: creak1.ogg | Growth: real wooden creak (Kenney RPG Audio) stretching, leaf rustle grains, an earthy rumble and a bright pentatonic 'life' chime. |
| spell_nature_travel_loop_01 | synthesised | — | Seamless 1.5 s loop: swirling wind band with leaf-rustle grains and a low whooshing pulse. |
| spell_nature_impact_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_rock_breaking_02.ogg | Earth smash: deep thump, rock crunch (real rock break, rubberduck CC0), stone debris, a woody crack and a leaf-burst rustle. |
| spell_nature_impact_02 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_rock_breaking_03.ogg | Earth smash: deep thump, rock crunch (real rock break, rubberduck CC0), stone debris, a woody crack and a leaf-burst rustle. |
| spell_nature_aoe_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_rock_falling_01.ogg; rubberduck_75_breaking: bfh1_rock_breaking_02.ogg | Earthquake: long jittery rumble, a deep boom, several rock cracks and a continuous shower of falling debris. |
| spell_physical_cast_01 | synthesised + CC0 sample layers | rubberduck_80_rpg: blade_02.ogg | War rally: two war-drum hits (pitched thump + skin noise) and a metallic blade 'shing' (real blade sound, rubberduck CC0). |
| spell_fizzle_01 | synthesised | — | Sputtering fizzle: falling FM whine that loses energy, broken crackle, a soft 'pfft' puff and a detuned dull glass tick. |
| secret_set_01 | synthesised | — | Hush: soft muffled swish, a mysterious low lydian dyad (D4 + G#4) under a felt-muted crystal, and a small lock tick. |
| secret_trigger_01 | synthesised | — | 'Ta-da!' reveal: 0.3 s reversed shimmer rush into a bright crystal stab (D6 F#6 A6 C#7), boom, whoosh and sparkle burst. |
| hero_power_generic_01 | synthesised | — | Crystal activation 'chunk' then a rising shimmer burst with a D-major crystal triad and sparkles. |
| hero_power_fire_01 | synthesised | — | Activation chunk + flame 'fwoosh' (low swish into roar and crackle) with a small ember pop. |
| hero_power_holy_01 | synthesised | — | Activation chunk + soft female-choir 'ah' blip (D5 A5) and a falling-then-rising pair of crystal chimes. |
| hero_power_arcane_01 | synthesised | — | Activation chunk + mystic eye opening: reversed lydian chime (G#6) into a swirling FM shimmer and a card flick. |
| hero_power_earth_01 | synthesised + CC0 sample layers | kenney_rpg_audio: metalPot2.ogg | Activation chunk + stone grind and a shield clang (real metal pot hit, Kenney RPG) on a solid thump. |
| hero_power_war_01 | synthesised | — | Activation chunk + war drum hit and a short synth war-horn blast (D3 + A3). |
| hero_power_frost_01 | synthesised | — | Activation chunk + icy burst: ice-crackle spray, a cold crystal dyad (E6 B6) and a frost hiss. |
| hero_damaged_light_01 | synthesised | — | Medallion hit: punchy thump + crack with a short golden metal 'tang' (tuned partials) and grit. |
| hero_damaged_light_02 | synthesised | — | Medallion hit: punchy thump + crack with a short golden metal 'tang' (tuned partials) and grit. |
| hero_damaged_heavy_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_metal_hit_02.ogg | Heavy medallion hit: deep thump + boom, wide crack, ringing gold metal clang (real metal hit, rubberduck CC0) and rubble. |
| hero_damaged_heavy_02 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_metal_hit_05.ogg | Heavy medallion hit: deep thump + boom, wide crack, ringing gold metal clang (real metal hit, rubberduck CC0) and rubble. |
| hero_healed_01 | synthesised | — | Warm rising crystal arpeggio (D5 F#5 A5 D6) over a soft choir 'ah' and a spiral of green-gold motes. |
| hero_low_health_heartbeat_loop_01 | synthesised | — | Seamless 1.0 s loop at 60 bpm: one low 'lub-dub' heartbeat with a 2nd-harmonic layer so it stays audible on phone speakers. |
| hero_low_health_warning_01 | synthesised | — | Ominous warning: low boom, a swelling dissonant cluster (D4 D#4 A4) and a double heartbeat. |
| hero_fatigue_01 | synthesised | — | Empty deck: hollow void wind gust, a sinking ghost tone and a dull hit on the hero. |
| hero_death_shatter_01 | synthesised + CC0 sample layers | rubberduck_75_breaking: bfh1_glass_breaking_06.ogg; rubberduck_75_breaking: bfh1_metal_falling_02.ogg | Hero falls: 0.45 s of groaning cracks building up, then a huge shatter (boom, crack, glass + metal + stone burst) and a long suction into the void (burst at sync_point_s). |
| match_found_01 | synthesised | — | Rising shimmer swish into a bright 'ding-DING' (A5 -> D6 crystal + bell), soft boom and a stereo sparkle spray. |
| match_start_01 | synthesised | — | Accelerating war-drum roll (0.7 s) into a big hit: boom + drum, D-major crystal chord, choir 'ah' stab, brass stab and stereo sparkles (hit at sync_point_s). |
| match_victory_01 | synthesised | — | Victory fanfare (D major, I-IV-I): drum + brass/crystal stab on D, a rising bell run, a G-major lift, then a big sustained D-major chord with choir, low bell and a stereo sparkle shower. |
| match_defeat_01 | synthesised | — | Defeat (D minor): low gong (D2/D3 bell), a slow falling crystal line A5 F5 D5 A4, a dark minor pad that closes down, reversed wind and a soft final thud. |
| match_draw_01 | synthesised | — | Unresolved draw: soft bell A4, suspended crystal chord (D5 E5 A5) that neither rises nor falls, and a hovering sus2 pad. |
| match_surrender_01 | synthesised + CC0 sample layers | kenney_rpg_audio: cloth1.ogg; kenney_rpg_audio: cloth2.ogg | White flag: real cloth flutter (Kenney RPG Audio) as the flag waves, a soft resigned falling dyad (A5 -> E5) and a gentle low thud. |
| match_opponent_disconnected_01 | synthesised | — | Link lost: three falling crystal blips (D6 A5 D5) closing down through a low-pass, a burst of arcane static and a muted thud. |
| match_opponent_reconnected_01 | synthesised | — | Link restored: three rising crystal blips (D5 A5 D6) opening up, with a light sparkle. |
| pack_pickup_01 | synthesised + CC0 sample layers | kenney_rpg_audio: handleSmallLeather.ogg; kenney_rpg_audio: bookPlace1.ogg | Rune-bound tome lifted: real leather handling (Kenney RPG Audio) + soft book thud and a rising magical hum with a few motes. |
| pack_charge_01 | synthesised + CC0 sample layers | kenney_rpg_audio: creak2.ogg; kenney_rpg_audio: creak3.ogg | Seal straining: rising noise + tonal riser with accelerating tremolo, a crescendoing rune hum chord, binding creaks (Kenney RPG creak) and crackling energy. |
| pack_tear_01 | synthesised + CC0 sample layers | kenney_casino_audio: cards-pack-open-2.ogg | Real card-pack rip (Kenney Casino Audio cards-pack-open) doubled with a fast magical swish and a rune snap. |
| pack_burst_01 | synthesised | — | Burst of light: deep boom + crack, a bright D-major crystal chord, an outward white swish, swirling FM rune ribbons and a wide stereo sparkle storm. |
| pack_card_flip_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-2.ogg | Card flip: head of a real card fan/slide (Kenney Casino Audio) with a quick rotating swish and a light tick. |
| pack_card_flip_02 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-4.ogg | Card flip: head of a real card fan/slide (Kenney Casino Audio) with a quick rotating swish and a light tick. |
| pack_card_flip_03 | synthesised + CC0 sample layers | kenney_casino_audio: card-shove-2.ogg | Card flip: head of a real card fan/slide (Kenney Casino Audio) with a quick rotating swish and a light tick. |
| pack_reveal_common_01 | synthesised | — | Common: a single soft crystal (D6) with two silver motes. |
| pack_reveal_uncommon_01 | synthesised | — | Uncommon: crystal fifth (D6 + A6) and a small sparkle spray. |
| pack_reveal_rare_01 | synthesised | — | Rare: quick upward swish, rising crystal arpeggio (D6 F#6 A6 D7) and a sapphire sparkle burst. |
| pack_reveal_epic_01 | synthesised | — | Epic: reversed shimmer rush, soft boom, a lydian crystal chord (D5 G#5 C#6 E6) with choir 'oh', a rotating amethyst FM ring and stereo sparkles. |
| pack_reveal_legendary_01 | synthesised | — | Legendary: 0.45 s riser into a huge hit (boom, drum, crack), a three-octave D-major crystal chord, choir 'ah', brass stab, low bell D3, sustained god-ray shimmer and a long stereo gold sparkle shower (hit at sync_point_s). |
| meta_gold_gain_01 | synthesised + CC0 sample layers | kenney_rpg_audio: handleCoins.ogg; kenney_casino_audio: chips-stack-1.ogg | Coins: real coin handling (Kenney RPG Audio) + clacking chip stack (Kenney Casino) with a bright crystal chime and a sparkle. |
| meta_gold_gain_02 | synthesised + CC0 sample layers | kenney_rpg_audio: handleCoins2.ogg; kenney_casino_audio: chips-stack-4.ogg | Coins: real coin handling (Kenney RPG Audio) + clacking chip stack (Kenney Casino) with a bright crystal chime and a sparkle. |
| meta_purchase_01 | synthesised + CC0 sample layers | kenney_casino_audio: chips-collide-2.ogg; kenney_rpg_audio: handleCoins2.ogg | 'Cha-ching': real chips collide (Kenney Casino) + coin handling, a register-bell crystal pair (D7, A6) and a soft thump. |
| meta_challenge_complete_01 | synthesised | — | Achievement: brass + drum stab, a quick rising crystal run, a bright D-major chord bloom and a stereo sparkle shower. |
| meta_deck_saved_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-shove-4.ogg; kenney_casino_audio: card-place-2.ogg | Deck squared and sealed: real card shove + card place (Kenney Casino) and a confirming two-note chime (A5 -> D6). |
| meta_deck_add_card_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-1.ogg | Real card slide in (Kenney Casino) with a rising glass tick. |
| meta_deck_remove_card_01 | synthesised + CC0 sample layers | kenney_casino_audio: card-slide-6.ogg | Real card slide out (Kenney Casino, pitched down) with a falling glass tick. |
| meta_cardback_unlock_01 | synthesised + CC0 sample layers | kenney_rpg_audio: metalLatch.ogg | Unlock: real metal latch (Kenney RPG Audio) clicks open, a reveal shimmer swish and a D-major crystal chord with stereo sparkles. |
| meta_cardback_unlock_epic_01 | synthesised + CC0 sample layers | kenney_rpg_audio: metalLatch.ogg | Grand unlock: latch, a riser into a boom, a big D-major chord with choir, low bell and a long stereo gold shimmer. |
| amb_battlefield_loop_01 | synthesised | — | Seamless 40 s stereo loop: two layers of astral wind (slowly wandering band-passed noise, decorrelated L/R), a faint crystal hum (D3 A3 D4 A4 with slow beating), a far high singing-crystal shimmer and sparse stereo twinkles in D lydian. |
| amb_menu_loop_01 | synthesised | — | Seamless 40 s stereo loop: the giant crystal's warm hum (D major add9 pad, very slow swells), soft high wind and occasional pentatonic crystal chimes. |

Mastering chain (all one-shots): Rendered at 44.1 kHz float; DC removed; leading silence trimmed at -50 dB re peak (0.5 ms kept); tail trimmed where it falls below the per-sound threshold; 0.8 ms fade-in + short fade-out; gain set to the category loudness target (max K-weighted 200 ms loudness); 4x-oversampled look-ahead limiter at -1.4 dBTP; encoded to Ogg Vorbis and MP3 with ffmpeg.

Loops: Rendered longer than needed and the tail equal-power crossfaded into the head for a seamless loop; gain set to the integrated-loudness target; no trim, fades or limiter (they would break the seam).
