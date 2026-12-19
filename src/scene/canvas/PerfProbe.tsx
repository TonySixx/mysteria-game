import { addAfterEffect, addEffect, useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import { useQuality } from '../../quality/qualityStore';
import { addPass, emptyPass, frameTimes, readRenderInfo, type PassStats, type PerfSnapshot } from './perfStats';

/**
 * `?perf=1` probe (dev builds only, lazy-loaded by CanvasHost): counts every renderer.render() of
 * a frame (the composer renders several), separates the main scene's pass, and publishes a
 * snapshot to `window.__mysteriaPerf` once per second.
 */
export function PerfProbe() {
  const get = useThree((s) => s.get);

  useEffect(() => {
    const { gl, scene } = get();
    const info = gl.info;
    const autoReset = info.autoReset;
    info.autoReset = false; // one frame may hold several render() calls (composer passes)
    let sceneFrame = emptyPass();
    let sceneBefore = emptyPass();
    let frameStart = 0;
    let windowStart = performance.now();
    let intervals: number[] = [];
    let cpuStart = 0;
    let cpu = 0;
    let rendered = 0;
    let sceneSum = emptyPass();
    let totalSum = emptyPass();

    const prevBefore = scene.onBeforeRender;
    const prevAfter = scene.onAfterRender;
    scene.onBeforeRender = (...args) => {
      sceneBefore = readRenderInfo(info.render);
      prevBefore.apply(scene, args);
    };
    scene.onAfterRender = (...args) => {
      addPass(sceneFrame, sceneBefore, readRenderInfo(info.render));
      prevAfter.apply(scene, args);
    };

    const offBefore = addEffect((t) => {
      info.reset();
      sceneFrame = emptyPass();
      if (frameStart > 0) intervals.push(t - frameStart);
      frameStart = t;
      cpuStart = performance.now();
    });
    const offAfter = addAfterEffect((t) => {
      cpu += performance.now() - cpuStart;
      rendered += 1;
      addPass(sceneSum, emptyPass(), sceneFrame);
      addPass(totalSum, emptyPass(), readRenderInfo(info.render));
      if (t - windowStart < 1000 || intervals.length === 0) return;
      const frames = rendered;
      const avg = (p: PassStats): PassStats => ({
        calls: Math.round(p.calls / frames),
        triangles: p.triangles === null ? null : Math.round(p.triangles / frames),
        points: Math.round(p.points / frames),
        lines: Math.round(p.lines / frames),
      });
      // Frame time = time between frame starts (what the player sees); cpu = our JS + submit.
      const { mean, p99 } = frameTimes(intervals);
      const quality = useQuality.getState();
      const snapshot: PerfSnapshot = {
        tier: quality.tier,
        composer: quality.settings.bloom,
        scene: avg(sceneSum),
        total: avg(totalSum),
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? 0,
        frameMs: mean,
        frameMsP99: p99,
        fps: 1000 / Math.max(mean, 1e-3),
        fps1Low: 1000 / Math.max(p99, 1e-3),
        cpuMs: cpu / frames,
        frames,
        width: gl.domElement.width,
        height: gl.domElement.height,
        dpr: gl.getPixelRatio(),
        at: t,
      };
      window.__mysteriaPerf = snapshot;
      window.dispatchEvent(new CustomEvent('mysteria:perf'));
      windowStart = t;
      intervals = [];
      cpu = 0;
      rendered = 0;
      sceneSum = emptyPass();
      totalSum = emptyPass();
    });

    return () => {
      offBefore();
      offAfter();
      scene.onBeforeRender = prevBefore;
      scene.onAfterRender = prevAfter;
      info.autoReset = autoReset;
      delete window.__mysteriaPerf;
    };
  }, [get]);
  return null;
}

const fmt = (n: number | null) => (n === null ? 'n/a' : n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** The `?perf=1` overlay (DOM, top-right of the canvas). */
export function PerfOverlay() {
  const [s, setS] = useState<PerfSnapshot | undefined>(() => window.__mysteriaPerf);
  useEffect(() => {
    const on = () => setS(window.__mysteriaPerf);
    window.addEventListener('mysteria:perf', on);
    return () => window.removeEventListener('mysteria:perf', on);
  }, []);
  const rows: Array<[string, string]> = s
    ? [
        ['tier', `${s.tier}${s.composer ? ' + post' : ''}`],
        ['frame', `${s.frameMs.toFixed(1)} ms (${s.fps.toFixed(0)} fps)`],
        ['1% low', `${s.frameMsP99.toFixed(1)} ms (${s.fps1Low.toFixed(0)} fps)`],
        ['cpu', `${s.cpuMs.toFixed(2)} ms`],
        ['draws', s.composer ? `${s.scene.calls} scene / ${s.total.calls} total` : String(s.total.calls)],
        ['tris', s.composer ? `${fmt(s.scene.triangles)} / ${fmt(s.total.triangles)}` : fmt(s.total.triangles)],
        ['geo / tex', `${s.geometries} / ${s.textures}`],
        ['programs', String(s.programs)],
        ['buffer', `${s.width}×${s.height} @${s.dpr.toFixed(2)}`],
      ]
    : [['perf', 'measuring…']];
  return (
    <div
      style={{
        position: 'absolute',
        top: 8,
        right: 8,
        zIndex: 10,
        padding: '6px 8px',
        background: 'rgb(10 8 30 / 0.82)',
        color: '#e8e6ff',
        font: '11px/1.35 ui-monospace, Consolas, monospace',
        borderRadius: 6,
        pointerEvents: 'none',
        whiteSpace: 'pre',
      }}
      data-testid="perf-overlay"
    >
      {rows.map(([k, v]) => (
        <div key={k}>
          <span style={{ opacity: 0.65 }}>{k.padEnd(10)}</span>
          {v}
        </div>
      ))}
    </div>
  );
}
