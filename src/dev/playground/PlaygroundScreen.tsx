import { useEffect, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { useMatchAudio } from '../../audio/react';
import { MatchContext } from '../../match/react/matchContext';
import { MatchScene } from '../../scene/board/MatchScene';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { SCRIPTS as BASE_SCRIPTS } from '../scripts';
import { BOARD_SCENARIOS } from './scenarios';
import { initiallyOpenPanels, PANELS } from './panels';
import { SessionHolder, type Session } from './session';
import styles from './PlaygroundScreen.module.css';

const SCRIPTS = [...BASE_SCRIPTS, ...BOARD_SCENARIOS];
const findScript = (id: string | null | undefined) => SCRIPTS.find((s) => s.id === id) ?? SCRIPTS[0];

/**
 * Dev playground (`?v2=1&dev=playground[&script=<id>]`, sandbox builds only): replays a scripted
 * match through the REAL director, cues and scene without a server. Use it to build and review
 * board pieces and VFX in isolation (WP-BOARD, WP-VFX-*), and as the target of visual checks.
 */
export default function PlaygroundScreen() {
  const [holder, setHolder] = useState(() => new SessionHolder(findScript(new URLSearchParams(window.location.search).get('script')), 1));
  const session = useSyncExternalStore(holder.subscribe, holder.get);
  useEffect(() => {
    holder.acquire();
    return () => holder.release();
  }, [holder]);
  useMatchAudio(session?.controller ?? null);
  if (!session) return null;
  return <PlaygroundView key={holder.script.id + holder.delayScale} session={session} scriptId={holder.script.id} delayScale={holder.delayScale} restart={(id, scale) => setHolder(new SessionHolder(findScript(id), scale))} />;
}

interface PlaygroundViewProps {
  session: Session;
  scriptId: string;
  delayScale: number;
  restart: (scriptId: string, delayScale: number) => void;
}

function PlaygroundView({ session, scriptId: initialScript, delayScale: initialScale, restart: newSession }: PlaygroundViewProps) {
  const params = new URLSearchParams(window.location.search);
  const [scriptId, setScriptId] = useState(initialScript);
  const [delayScale, setDelayScale] = useState(initialScale);
  const [paused, setPaused] = useState(false);
  const [timeScale, setTimeScale] = useState(() => Number(params.get('timeScale') ?? 1) || 1);
  const [collapsed, setCollapsed] = useState(params.get('ui') === '0');
  const [openPanels, setOpenPanels] = useState(() => initiallyOpenPanels(window.location.search));
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const reducedMotion = prefersReducedMotion(reducedSetting);
  const status = useStore(session.controller.store, (s) => s.status);
  const desyncs = useStore(session.controller.store, (s) => s.desyncs);
  const turn = useStore(session.controller.store, (s) => s.presented.turn);
  const active = useStore(session.controller.store, (s) => s.presented.activeSide);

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
    newSession(id, scale);
  };

  return (
    <div className={styles.root}>
      <CanvasHost>
        <MatchScene controller={session.controller} reducedMotion={reducedMotion} />
        <MatchContext.Provider value={session.controller}>
          {PANELS.filter((p) => p.CanvasProbe && openPanels.has(p.id)).map((p) => {
            const Probe = p.CanvasProbe!;
            return <Probe key={p.id} controller={session.controller} />;
          })}
        </MatchContext.Provider>
      </CanvasHost>
      {collapsed ? (
        <button type="button" className={styles.expand} onClick={() => setCollapsed(false)} aria-label="Show playground controls">
          ☰
        </button>
      ) : (
      <aside className={styles.panel} aria-label="Playground controls">
        <h1 className={styles.title}>
          Match playground{' '}
          <button type="button" className={styles.collapse} onClick={() => setCollapsed(true)} aria-label="Hide playground controls">
            ×
          </button>
        </h1>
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
        {PANELS.length > 0 && (
          <div className={styles.panels}>
            {PANELS.map((p) => {
              const open = openPanels.has(p.id);
              const Component = p.Component;
              return (
                <section key={p.id}>
                  <label className={styles.row}>
                    <input
                      type="checkbox"
                      checked={open}
                      onChange={() =>
                        setOpenPanels((prev) => {
                          const next = new Set(prev);
                          if (open) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    />{' '}
                    {p.title}
                  </label>
                  {open && <Component controller={session.controller} />}
                </section>
              );
            })}
          </div>
        )}
      </aside>
      )}
    </div>
  );
}
