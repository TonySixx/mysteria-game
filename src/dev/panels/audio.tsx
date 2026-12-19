import { AudioDevPanel } from '../../audio/dev/AudioDevPanel';
import { definePanel } from './types';

/** WP-AUDIO's soundboard, mixer and match timeline; the session's cues are bound by the playground. */
export default definePanel({
  id: 'audio',
  title: 'Audio',
  order: 60,
  Component: ({ controller }) => <AudioDevPanel controller={controller} />,
});
