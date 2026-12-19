import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { back } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { useSession } from '../../data/react/hooks';
import { Button } from '../../ui/components/Button';
import { Panel } from '../../ui/components/Panel';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { cx } from '../../ui/cx';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { go, ROUTES } from '../menu/nav';
import { markTutorialDone } from './progress';
import { TUTORIAL_STEPS } from './steps';
import { TutorialArt } from './TutorialArt';
import styles from './Tutorial.module.css';

/**
 * `/tutorial` (`tutorial.home`): the 7-step guide of 1.x (PARITY 6, §4.11) as illustrated pages
 * with Previous / Next, step dots and arrow keys. Finishing or leaving it marks it as seen for
 * this player on this device (`tutorial_completed_<userId>`), as in 1.x.
 */
export default function TutorialScreen() {
  useAudioScene('menu');
  const { session } = useSession();
  const [index, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const step = TUTORIAL_STEPS[index];
  const last = index === TUTORIAL_STEPS.length - 1;
  const count = TUTORIAL_STEPS.length;

  useEffect(() => {
    // After Previous/Next the new step's heading takes focus so it is read out.
    if (moved.current) heading.current?.focus();
  }, [index]);

  const goTo = (next: number) => {
    if (next < 0 || next >= count || next === index) return;
    moved.current = true;
    playUiSound(UI_SOUNDS.tab);
    setIndex(next);
  };

  const done = () => {
    if (session) markTutorialDone(session.userId);
  };

  const leave = () => {
    done();
    back(ROUTES.home);
  };

  // Arrow keys page the guide wherever focus is (review L1: right after opening it focus is on
  // the page body), except in fields, open dialogs or with a modifier key.
  const pageBy = useEffectEvent((delta: number) => goTo(index + delta));
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="slider"], [role="tablist"]')) return;
      if (event.key === 'ArrowRight') pageBy(1);
      else if (event.key === 'ArrowLeft') pageBy(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <ScreenFrame title="How to play" onBack={leave} backLabel="Close the guide" layout="center" width="wide">
      <Panel variant="ornate" padding="lg" className={styles.panel} aria-roledescription="guide" aria-label="How to play">
        <div className={styles.page} key={index}>
          <div className={styles.artBox} aria-hidden="true">
            <TutorialArt id={step.art} />
          </div>
          <div className={styles.text}>
            <p className={styles.counter}>
              Step {index + 1} of {count}
            </p>
            <h2 ref={heading} tabIndex={-1} className={styles.title}>
              {step.title}
            </h2>
            <p className={styles.body}>{step.text}</p>
          </div>
        </div>
        <div className={styles.controls}>
          <Button variant="plain" size="sm" onClick={() => goTo(index - 1)} disabled={index === 0} className={styles.prev}>
            Previous
          </Button>
          <ol className={styles.dots} aria-label="Steps">
            {TUTORIAL_STEPS.map((s, i) => (
              <li key={s.title}>
                <button type="button" className={cx(styles.dot, i === index && styles.current)} aria-label={`Step ${i + 1}: ${s.title}`} aria-current={i === index ? 'step' : undefined} onClick={() => goTo(i)} />
              </li>
            ))}
          </ol>
          {last ? (
            <div className={styles.finish}>
              <Button
                variant="cta"
                tone="violet"
                size="sm"
                onClick={() => {
                  done();
                  go(ROUTES.home, undefined, { replace: true });
                }}
              >
                Finish
              </Button>
              <Button
                variant="cta"
                tone="teal"
                size="sm"
                onClick={() => {
                  done();
                  go(ROUTES.playAI, undefined, { replace: true });
                }}
              >
                Play vs AI
              </Button>
            </div>
          ) : (
            <Button variant="cta" tone="teal" size="sm" onClick={() => goTo(index + 1)} className={styles.next}>
              Next
            </Button>
          )}
        </div>
      </Panel>
    </ScreenFrame>
  );
}
