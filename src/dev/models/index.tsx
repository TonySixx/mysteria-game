import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getModel, listModels } from '../../scene/assets/modelRegistry';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import {
  MATERIAL_MODES,
  RARITY_OPTIONS,
  SAMPLE_ART_KEY,
  SIDES,
  VIEWS,
  formatViewerOptions,
  groupBySet,
  parseViewerOptions,
  resolveRarity,
  type ModelInfo,
  type RarityOption,
  type ViewerOptions,
} from './inspect';
import styles from './ModelsViewer.module.css';

const ModelStage = lazy(() => import('./ModelStage').then((m) => ({ default: m.ModelStage })));

class StageErrorBoundary extends Component<{ onError(message: string): void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.onError(error instanceof Error ? error.message : String(error));
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const fmt = (n: number) => n.toLocaleString('en-US');
const m3 = (v: readonly number[]) => v.map((x) => x.toFixed(2)).join(' × ');

/**
 * Dev tool `?v2=1&dev=models` (WP-ASSET-PIPELINE): every model registered in
 * `src/scene/assets/sets/*.ts`, rendered through `useModel(id)` under the match lights with
 * slot materials, outline hulls and anchors. Art teams screenshot it with `npm run shot`
 * (docs/ASSETS.md §11). URL: `&model=<id>&view=orbit|front|game|top&spin=1&mode=toon|gltf
 * &outlines=0&anchors=0&wire=1&ui=0` (`ui=0` hides this panel).
 */
export default function ModelsViewer() {
  const ids = useMemo(() => listModels().map((m) => m.id), []);
  const [options, setOptions] = useState<ViewerOptions>(() => parseViewerOptions(window.location.search));
  const [info, setInfo] = useState<{ id: string; info: ModelInfo } | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const current = options.model !== null && getModel(options.model) ? options.model : (ids[0] ?? null);
  const def = current ? getModel(current) : undefined;

  useEffect(() => {
    window.history.replaceState(
      null,
      '',
      formatViewerOptions(window.location.search, {
        ...options,
        model: current,
      }),
    );
  }, [options, current]);

  const update = (patch: Partial<ViewerOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const onInfo = useCallback((next: ModelInfo) => current && setInfo({ id: current, info: next }), [current]);
  const onError = useCallback((message: string) => current && setError({ id: current, message }), [current]);
  const shown = info && info.id === current ? info.info : null;
  const failed = error && error.id === current ? error.message : null;
  const budget = def?.triangles;
  const [collapsed, setCollapsed] = useState(() => window.matchMedia('(max-width: 700px), (max-height: 500px)').matches);

  return (
    <div className={styles.root}>
      <CanvasHost>
        {current && (
          <StageErrorBoundary key={current} onError={onError}>
            <Suspense fallback={null}>
              <ModelStage id={current} options={options} onInfo={onInfo} />
            </Suspense>
          </StageErrorBoundary>
        )}
      </CanvasHost>
      <aside className={styles.panel} aria-label="Model viewer" hidden={!options.panel}>
        <div className={styles.head}>
          <h1 className={styles.title}>Models</h1>
          <button type="button" className={styles.toggle} aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? 'details' : 'less'}
          </button>
        </div>
        {ids.length === 0 ? (
          <p>No models registered (src/scene/assets/sets/*.ts).</p>
        ) : (
          <label className={styles.row}>
            <span className={styles.label}>Model</span>
            <select value={current ?? ''} onChange={(e) => update({ model: e.target.value })}>
              {groupBySet(ids).map(([set, members]) => (
                <optgroup key={set} label={set}>
                  {members.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        <div className={collapsed ? styles.hidden : undefined}>
          <div className={styles.row}>
            <span className={styles.label}>View</span>
            {VIEWS.map((v) => (
              <button key={v} type="button" aria-pressed={options.view === v} onClick={() => update({ view: v })}>
                {v}
              </button>
            ))}
          </div>
          <div className={styles.row}>
            <span className={styles.label}>Look</span>
            {MATERIAL_MODES.map((m) => (
              <button key={m} type="button" aria-pressed={options.mode === m} onClick={() => update({ mode: m })}>
                {m === 'toon' ? 'runtime' : 'as exported'}
              </button>
            ))}
          </div>
          <label className={styles.row}>
            <span className={styles.label}>Rarity</span>
            <select value={options.rarity} onChange={(e) => update({ rarity: e.target.value as RarityOption })} disabled={options.mode !== 'toon'}>
              {RARITY_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  {r === 'auto' ? `auto (${resolveRarity('auto', current ?? undefined, shown?.meta.asset) ?? 'none'})` : r}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.row}>
            <span className={styles.label}>Art</span>
            <input
              key={options.art ?? ''}
              type="text"
              defaultValue={options.art ?? ''}
              placeholder={SAMPLE_ART_KEY}
              spellCheck={false}
              disabled={options.mode !== 'toon'}
              onBlur={(e) => update({ art: e.target.value.trim() || null })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') update({ art: e.currentTarget.value.trim() || null });
              }}
            />
          </label>
          <div className={styles.row}>
            <span className={styles.label}>Side</span>
            {SIDES.map((sd) => (
              <button key={sd} type="button" aria-pressed={options.side === sd} disabled={options.mode !== 'toon'} onClick={() => update({ side: sd })}>
                {sd}
              </button>
            ))}
          </div>
          <div className={styles.row}>
            <label>
              <input type="checkbox" checked={options.outlines} onChange={(e) => update({ outlines: e.target.checked })} /> outlines
            </label>
            <label>
              <input type="checkbox" checked={options.anchors} onChange={(e) => update({ anchors: e.target.checked })} /> anchors
            </label>
            <label>
              <input type="checkbox" checked={options.wireframe} onChange={(e) => update({ wireframe: e.target.checked })} /> wire
            </label>
            <label>
              <input type="checkbox" checked={options.spin} onChange={(e) => update({ spin: e.target.checked })} /> spin
            </label>
          </div>
          {failed && (
            <p className={styles.error}>
              Failed to load {current}: {failed}
            </p>
          )}
          {shown && (
            <dl className={styles.stats}>
              <dt>GLB</dt>
              <dd>
                {shown.meta.asset ?? '(no pipeline metadata)'}
                {shown.meta.category ? ` · ${shown.meta.category}` : ''}
                {shown.minY < -0.01 ? ' · centre pivot (disc lowered)' : ''}
              </dd>
              <dt>Triangles</dt>
              <dd className={budget !== undefined && shown.triangles > budget ? styles.bad : undefined}>
                {fmt(shown.triangles)}
                {budget !== undefined ? ` / ${fmt(budget)}` : ' (no budget declared)'}
              </dd>
              <dt>Outline hulls</dt>
              <dd>
                {shown.outlineMeshes.length} ({fmt(shown.outlineTriangles)} tris)
              </dd>
              <dt>Size (m)</dt>
              <dd>
                {m3(shown.size)}
                {Math.abs(shown.minY) > 0.01 ? ` · min y ${shown.minY.toFixed(2)}` : ''}
              </dd>
              <dt>Vertex colours</dt>
              <dd>{shown.vertexColors.length ? shown.vertexColors.join(', ') : 'none'}</dd>
              <dt>Materials</dt>
              <dd>
                <ul className={styles.list}>
                  {shown.materials.map((m) => (
                    <li key={m.name} className={m.slot ? undefined : styles.bad}>
                      {m.name}
                      {m.slot ? '' : ' (not a slot)'} ×{m.meshes}
                    </li>
                  ))}
                </ul>
              </dd>
              <dt>Anchors</dt>
              <dd>
                <ul className={styles.list}>
                  {shown.anchors.length === 0 && <li>none</li>}
                  {shown.anchors.map((a) => (
                    <li key={a.name}>
                      {a.name.replace('anchor__', '')} <span className={styles.dim}>({m3(a.position)})</span>
                    </li>
                  ))}
                </ul>
              </dd>
            </dl>
          )}
        </div>
        <p className={styles.status} data-testid="models-status">
          {failed ? `error ${current}` : shown ? `ready ${current}` : current ? `loading ${current}` : 'empty'}
        </p>
      </aside>
    </div>
  );
}
