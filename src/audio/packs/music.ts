import type { SoundDef } from '../types';
const musicMain = new URL('../../assets/music/msc_main.mp3', import.meta.url).href;
const musicGame = new URL('../../assets/music/msc_game.mp3', import.meta.url).href;

/**
 * The 1.x music, kept unchanged at the owner's request (PARITY §6.4). Both tracks are about
 * 4 minutes (5.7 MB each), so they stream through an HTML5 media element instead of being
 * decoded into memory, and only the playing track is fetched.
 */
export const sounds: SoundDef[] = [
  { id: 'music.menu', pack: 'music', bus: 'music', volume: 1, priority: 100, loop: true, stream: true, maxInstances: 2, variants: [{ src: [musicMain], duration: 240, sync: 0 }] },
  { id: 'music.match', pack: 'music', bus: 'music', volume: 1, priority: 100, loop: true, stream: true, maxInstances: 2, variants: [{ src: [musicGame], duration: 236.44, sync: 0 }] },
];
