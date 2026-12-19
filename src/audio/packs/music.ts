import type { SoundDef } from '../types';
const musicMain = new URL('../../assets/music/msc_main.mp3', import.meta.url).href;
const musicGame = new URL('../../assets/music/msc_game.mp3', import.meta.url).href;

/**
 * The 1.x music, kept unchanged at the owner's request (PARITY §6.4). Both tracks are about
 * 4 minutes (5.7 MB each), so they stream through an HTML5 media element instead of being
 * decoded into memory, and only the playing track is fetched.
 *
 * Integrated loudness measured with ffmpeg ebur128 (−14.9 / −15.5 LUFS). The tracks are mastered
 * ~3 dB hotter than the SFX library, so they play at 0.8: at the default settings music sits
 * ~4 dB under the voice lines and the impacts (see loudness.test.ts).
 */
export const sounds: SoundDef[] = [
  { id: 'music.menu', pack: 'music', bus: 'music', volume: 0.8, priority: 100, loop: true, stream: true, maxInstances: 2, variants: [{ src: [musicMain], duration: 240, sync: 0, lufs: -14.9 }] },
  { id: 'music.match', pack: 'music', bus: 'music', volume: 0.8, priority: 100, loop: true, stream: true, maxInstances: 2, variants: [{ src: [musicGame], duration: 236.44, sync: 0, lufs: -15.5 }] },
];
