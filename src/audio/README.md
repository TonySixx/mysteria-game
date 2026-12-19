# `src/audio` — sound for Mysteria 2.0

Owner: WP-AUDIO. Everything here is lazy: importing `audio` costs nothing until the first call;
howler (~10 KB gzip) and the packs load on demand.

## Using it

| Need | Call |
|---|---|
| A screen's music, ambience bed and packs | `useAudioScene('menu' \| 'store' \| 'silent')` (`audio/react`) |
| A match (all game sounds, music, heartbeat) | `useMatchAudio(controller)` (`audio/react`) — or `bindMatchAudio(controller)` → unbind fn |
| A UI sound | `audio().play('ui.click')` — ids are the typed `SoundId` union (`audio/soundIds`) |
| Warm a pack before it is needed | `audio().loadPack('match')` when matchmaking starts, `'store'` when the store opens |
| Pack opening | `const sfx = packOpeningAudio()` → `pickup()`, `charge(burstIn)`, `open()`, `flip({pan})`, `reveal(rarity, {pan, inSeconds})`, `stop()` |
| Dev soundboard / meters / timeline | `<AudioDevPanel controller={controller \| null} />` (`audio/dev/AudioDevPanel`) |
| Precise pan from the scene | `setPanResolver((ref) => pan \| null)` (`audio/match`) |

Who plays what (so nothing doubles):

- **MatchAudio** (bound to the controller) plays every director cue AND the player's own board
  input feedback from the match store: card pickup, target start/lock, cancel/drop-cancel,
  invalid action, chat from the opponent, opponent disconnect/reconnect, emotes, the low-health
  heartbeat. Board and HUD components do **not** play sounds for these.
- **UI components** (menus, HUD buttons, panels) play `ui.*` and `meta.*` ids themselves.
- **VFX descriptors** do not play sounds; their element and timing drive MatchAudio.

## Rules the mixer enforces

- Buses: master × music / sfx / voice / ui / ambience, from settings (ambience defaults to 0.8
  until settings has a slider). Mute keeps loops running silently.
- At most 3 starts of one id per 100 ms, per-id instance caps, 24 pooled SFX+UI voices with
  priority stealing; variation groups never repeat the last variant; ±3 % pitch / ±1 dB jitter.
- Ducking: stings, voice lines and big moments lower music/ambience (150 ms attack, 700 ms release).
- Before the first gesture one-shots are dropped; music/beds wait and start on unlock.
- Hidden tab: output suspended, one-shots dropped. A sound whose pack/file is still loading is
  skipped, never played late. A file that fails to load is skipped (other variants still play).

## Formats and packs

`node tools/audio/import-sfx.mjs` (to become `npm run audio:import`) regenerates
`packs/{ui,menu,match,store}.ts`, `soundIds.ts` and `assets/sounds/v2/` from the SFX library;
`--check` (`audio:check`) verifies they are current. Mapping, buses, priorities and timing
leads live in `tools/audio/sfx-map.mjs`. Each sound ships Ogg Vorbis (preferred: gapless, no encoder delay) and MP3 (Safari < 18.4).
Licences: `assets/sounds/v2/LICENSES.md`.
