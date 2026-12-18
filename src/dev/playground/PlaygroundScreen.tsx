import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { MatchController } from '../../match/MatchController';
import { MatchContext } from '../../match/react/matchContext';
import { MockGameConnection } from '../../net/MockGameConnection';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { PlaceholderMatchScene } from '../../scene/placeholder/PlaceholderMatchScene';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { SCRIPTS, findScript } from '../scripts';
import styles from './PlaygroundScreen.module.css';

interface Session {
  connection: MockGameConnection;
  controller: MatchController;
}

function createSession(scriptId: string | null, delayScale: number): Session {
  const script = (scriptId && findScript(scriptId)) || SCRIPTS[0];
  const connection = new MockGameConnection(script, { loop: true, delayScale });
  const controller = new MatchController({ connection });
  return { connection, controller };
}

/**
 * Dev playground (`?v2=1&dev=playground[&script=<id>]`, sandbox builds only): replays a scripted
 * match through the REAL director, cues and scene without a server. Use it to build and review
 * board pieces and VFX in isolation (WP-BOARD, WP-VFX-*), and as the target of visual checks.
 */
export default function PlaygroundScreen() {
  const params = new URLSearchParams(window.location.search);
  const [scriptId, setScriptId] = useState(params.get('script') ?? SCRIPTS[0]?.id ?? '');
  const [delayScale, setDelayScale] = useState(1);
  const [session, setSession] = useState(() => createSession(scriptId, delayScale));
  const [paused, setPaused] = useState(false);
  const [timeScale, setTimeScale] = useState(1);
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const reducedMotion = prefersReducedMotion(reducedSetting);
  const status = useStore(session.controller.store, (s) => s.status);
  const desyncs = useStore(session.controller.store, (s) => s.desyncs);
  const turn = useStore(session.controller.store, (s) => s.presented.turn);
  const active = useStore(session.controller.store, (s) => s.presented.activeSide);

  useEffect(() => {
    session.connection.start();
    return () => session.controller.dispose();
  }, [session]);

  useEffect(() => {
    session.controller.setReducedMotion(reducedMotion);
  }, [session, reducedMotion]);

  useEffect(() => {
    session.controller.clock.setBaseScale(timeScale);
  }, [session, timeScale]);

  useEffect(() => {
    const onVisibility = () => session.controller.setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [session]);

  const restart = (id = scriptId, scale = delayScale) => {
    setPaused(false);
    setSession(createSession(id, scale));
  };

  return (
    <div className={styles.root}>
      <CanvasHost>
        <MatchContext.Provider value={session.controller}>
          <PlaceholderMatchScene reducedMotion={reducedMotion} />
        </MatchContext.Provider>
      </CanvasHost>
      <aside className={styles.panel} aria-label="Playground controls">
        <h1 className={styles.title}>Match playground</h1>
        <label className={styles.row}>
          Script{' '}
          <select
            value={scriptId}
            onChange={(e) => {
              setScriptId(e.target.value);
              restart(e.target.value);
            }}
          >
            {SCRIPTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.row}>
          <button
            type="button"
            onClick={() => {
              session.connection.setPaused(!paused);
              setPaused(!paused);
            }}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" onClick={() => session.connection.step()}>
            Next push
          </button>
          <button type="button" onClick={() => session.controller.director.skipAll('dev')}>
            Skip
          </button>
          <button type="button" onClick={() => restart()}>
            Restart
          </button>
        </div>
        <label className={styles.row}>
          Server pace{' '}
          <select
            value={delayScale}
            onChange={(e) => {
              const scale = Number(e.target.value);
              setDelayScale(scale);
              restart(scriptId, scale);
            }}
          >
            <option value={2}>slow</option>
            <option value={1}>normal</option>
            <option value={0.25}>burst (backlog)</option>
          </select>
        </label>
        <label className={styles.row}>
          Time scale{' '}
          <select value={timeScale} onChange={(e) => setTimeScale(Number(e.target.value))}>
            <option value={1}>1×</option>
            <option value={0.5}>0.5×</option>
            <option value={0.2}>0.2×</option>
            <option value={0.05}>0.05×</option>
          </select>
        </label>
        <label className={styles.row}>
          <input type="checkbox" onChange={(e) => session.controller.setHurry(e.target.checked)} /> Hurry
        </label>
        <dl className={styles.stats} data-testid="director-status">
          <dt>turn</dt>
          <dd>
            {turn} ({active})
          </dd>
          <dt>seq</dt>
          <dd>
            {status.presentedSeq} / {status.authoritativeSeq}
          </dd>
          <dt>queued</dt>
          <dd>{status.queued}</dd>
          <dt>beats</dt>
          <dd>{status.activeBeats}</dd>
          <dt>rate</dt>
          <dd>{status.rate.toFixed(2)}×</dd>
          <dt>input</dt>
          <dd>{status.inputLocked ? 'locked' : 'open'}</dd>
          <dt>desyncs</dt>
          <dd>{desyncs}</dd>
        </dl>
      </aside>
    </div>
  );
}
