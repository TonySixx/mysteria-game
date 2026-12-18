import type { SoundDef } from '../types';
import attack from '../../assets/sounds/attack.mp3?url';
import card from '../../assets/sounds/card.mp3?url';
import spell from '../../assets/sounds/spell.mp3?url';
import turn from '../../assets/sounds/turn.mp3?url';
import message from '../../assets/sounds/message.mp3?url';
import openPack from '../../assets/sounds/open_pack.mp3?url';
import musicMain from '../../assets/music/msc_main.mp3?url';
import musicGame from '../../assets/music/msc_game.mp3?url';

/** The 1.x sounds and music under 2.0 ids. WP-AUDIO adds the extended SFX set as new packs. */
export const sounds: SoundDef[] = [
  { id: 'unit.attack', bus: 'sfx', variants: [attack], pitchJitter: 0.06, cooldownMs: 60 },
  { id: 'card.play', bus: 'sfx', variants: [card], pitchJitter: 0.05, cooldownMs: 40 },
  { id: 'card.draw', bus: 'sfx', variants: [card], volume: 0.6, pitchJitter: 0.08, cooldownMs: 40 },
  { id: 'spell.cast', bus: 'sfx', variants: [spell], pitchJitter: 0.05 },
  { id: 'turn.start', bus: 'sfx', variants: [turn], preload: true },
  { id: 'ui.chat', bus: 'ui', variants: [message], volume: 0.7 },
  { id: 'pack.open', bus: 'sfx', variants: [openPack] },
  { id: 'music.menu', bus: 'music', variants: [musicMain], loop: true },
  { id: 'music.match', bus: 'music', variants: [musicGame], loop: true },
];
