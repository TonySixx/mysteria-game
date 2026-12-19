import { useEffect, useState } from 'react';
import type { Side } from '../../domain/types';
import { useMatch } from '../../match/react/matchContext';
import { useAnchored, useHud } from '../hudContext';
import { EMOTE_LABELS, HERO_INTRO_LINES } from '../text';
import styles from './SpeechBubbles.module.css';

/** How long an emote stays (s). */
export const EMOTE_SECONDS = 2.6;
/** An intro line without a known voice length. */
const DEFAULT_VOICE_SECONDS = 3;

interface Said {
  key: number;
  text: string;
  seconds: number;
}

/**
 * Self: up and to the right of the own hero (clear of the own row and the plate on the left);
 * opponent: left of their hero, level with it (clear of their row below).
 */
const PLACE = {
  self: { key: 'hero:self', lift: 0.3, dx: 250, dy: -150 },
  opponent: { key: 'hero:opponent', lift: 0.3, dx: -250, dy: 10 },
} as const;

function Bubble({ side, said }: { side: Side; said: Said | null }) {
  const anchor = useAnchored<HTMLDivElement>(PLACE[side]);
  return (
    <div ref={anchor} className={styles.anchor}>
      {said && (
        <p key={said.key} className={styles.bubble} data-side={side} style={{ ['--say-ms' as string]: `${Math.round(said.seconds * 1000)}ms` }} data-testid={`bubble-${side}`}>
          {said.text}
        </p>
      )}
    </div>
  );
}

/**
 * What the heroes say, at the hero (PARITY 65, 77): the intro lines at the start of the game,
 * timed to their voice, and emotes. One bubble per hero; a new line replaces the old one.
 */
export function SpeechBubbles() {
  const controller = useMatch();
  const { info } = useHud();
  const [said, setSaid] = useState<Record<Side, Said | null>>({ self: null, opponent: null });

  useEffect(() => {
    const say = (side: Side, text: string, seconds: number) => setSaid((s) => ({ ...s, [side]: { key: Date.now(), text, seconds } }));
    const offVoice = controller.cues.on('voice.line', ({ side, heroImage }) => {
      const text = HERO_INTRO_LINES[heroImage];
      if (text) say(side, text, (info.voiceSeconds?.(heroImage) ?? DEFAULT_VOICE_SECONDS) + 0.5);
    });
    const offEmote = controller.cues.on('emote.show', ({ side, emote }) => say(side, EMOTE_LABELS[emote], EMOTE_SECONDS));
    return () => {
      offVoice();
      offEmote();
    };
  }, [controller, info]);

  // Each bubble leaves after its time.
  useEffect(() => {
    const timers = (['self', 'opponent'] as const).flatMap((side) => {
      const current = said[side];
      if (!current) return [];
      return [setTimeout(() => setSaid((s) => (s[side] === current ? { ...s, [side]: null } : s)), current.seconds * 1000)];
    });
    return () => timers.forEach(clearTimeout);
  }, [said]);

  return (
    <div className={styles.layer} aria-live="polite">
      <Bubble side="self" said={said.self} />
      <Bubble side="opponent" said={said.opponent} />
    </div>
  );
}
