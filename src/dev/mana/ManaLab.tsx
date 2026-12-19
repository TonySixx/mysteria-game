import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Mesh, Object3D } from 'three';
import { useStore } from 'zustand';
import type { MatchController } from '../../match/MatchController';
import { createMatchController } from '../../match/react/createMatch';
import { MockGameConnection } from '../../net/MockGameConnection';
import { useQuality } from '../../quality/qualityStore';
import { TIER_SETTINGS, type QualityTier } from '../../quality/tiers';
import { computeManaLayout, type ScreenRect } from '../../scene/board/mana/manaLayout';
import { MatchScene } from '../../scene/board/MatchScene';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { BatchBuilder, type MatchScript } from '../scripts/scriptBuilder';
import { CARDS, MANA_SCRIPTS } from './manaScripts';
import styles from './ManaLab.module.css';

/**
 * Mana bar lab (`?v2=1&dev=mana`, sandbox builds only): the real match scene and controller on a
 * mock connection, with the mana scenarios of `manaScripts.ts` and buttons that go through the
 * real interaction machine (hold a card → preview, an unaffordable card → refusal, a server
 * NOT_ENOUGH_MANA → refusal). URL parameters for screenshots:
 *   &state=<script id>        mana-cycle (default), mana-reference, mana-overload, mana-bonus, mana-full, mana-first
 *   &act=<action>&actAt=<ms>  after actAt ms (default 1500): hold | power | refuse | serverRefuse
 *                             (interaction), fill | spend | coin | overload | bonus | oppTurn |
 *                             oppSpend (server pushes); shot scripts call `window.__manaLab.act()`
 *   &hints=1                  server hints on (refusals arrive as `unplayable`)
 *   &tier=low|medium|high     force a quality tier
 *   &reduced=1                reduced motion
 *   &boxes=1                  draw the layout rects (bars and what they keep clear of)
 *   &ui=0                     hide the panel
 */
export default function ManaLab() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const [scriptId, setScriptId] = useState(() => params.get('state') ?? MANA_SCRIPTS[0].id);
  const [hints, setHints] = useState(params.get('hints') === '1');
  const script = MANA_SCRIPTS.find((s) => s.id === scriptId) ?? MANA_SCRIPTS[0];
  const holder = useMemo(() => new LabSession(script, hints), [script, hints]);
  const controller = useSyncExternalStore(holder.subscribe, holder.get);
  useEffect(() => {
    holder.acquire();
    return () => holder.release();
  }, [holder]);
  useForcedTier(params.get('tier'));
  if (!controller) return null;
  return (
    <LabView
      controller={controller}
      connection={holder.connection}
      scriptId={script.id}
      setScriptId={setScriptId}
      hints={hints}
      setHints={setHints}
      params={params}
    />
  );
}

interface LabViewProps {
  controller: MatchController;
  connection: MockGameConnection | null;
  scriptId: string;
  setScriptId: (id: string) => void;
  hints: boolean;
  setHints: (on: boolean) => void;
  params: URLSearchParams;
}

/** Interaction actions (through the real machine) and server pushes (through the mock connection). */
type Action = 'hold' | 'power' | 'refuse' | 'serverRefuse' | 'cancel' | ServerPush;
type ServerPush = 'fill' | 'spend' | 'coin' | 'overload' | 'bonus' | 'oppTurn' | 'oppSpend';

const PUSHES: Record<ServerPush, string> = {
  fill: 'My turn (fill)',
  spend: 'Spend 3',
  coin: 'The Coin',
  overload: 'Overload 2',
  bonus: 'Bonus +1',
  oppTurn: 'Their turn',
  oppSpend: 'They spend 3',
};

/** Pushes one server batch built on the connection's current snapshot. */
function push(connection: MockGameConnection, kind: ServerPush): void {
  let seq = connection.snapshot.seq;
  const b = new BatchBuilder(connection.snapshot, () => (seq += 1));
  const s = b.snapshot;
  const mana = (side: 'self' | 'opponent', value: number, maxMana: number, reason: string) =>
    b.push('manaChanged', { side, mana: value, maxMana, delta: value - b.snapshot.players[side].mana, pendingOverload: b.snapshot.players[side].pendingOverload, reason, source: null });
  const me = s.players.self;
  const them = s.players.opponent;
  if (kind === 'fill') b.turn('self', s.turn + 1, Math.min(10, me.maxMana + 1));
  if (kind === 'spend') mana('self', Math.max(0, me.mana - 3), me.maxMana, 'cardPlayed');
  if (kind === 'coin') mana('self', Math.min(10, me.mana + 1), me.maxMana, 'coin');
  if (kind === 'overload') b.push('overloadScheduled', { side: 'self', amount: 2, total: me.pendingOverload + 2, source: null });
  if (kind === 'bonus') b.push('bonusManaScheduled', { side: 'self', amount: 1, total: me.pendingBonusMana + 1, source: null });
  if (kind === 'oppTurn') b.turn('opponent', s.turn + 1, Math.min(10, them.maxMana + 1));
  if (kind === 'oppSpend') mana('opponent', Math.max(0, them.mana - 3), them.maxMana, 'cardPlayed');
  connection.pushBatch(b.events, b.snapshot);
}

declare global {
  interface Window {
    /** Shot scripts drive the lab: `await page.evaluate(() => window.__manaLab?.act('fill'))`. */
    __manaLab?: { act: (action: Action) => void };
  }
}

function LabView({ controller, connection, scriptId, setScriptId, hints, setHints, params }: LabViewProps) {
  const [ui, setUi] = useState(params.get('ui') !== '0');
  const [boxes, setBoxes] = useState(params.get('boxes') === '1');
  const [reducedLab, setReducedLab] = useState(params.get('reduced') === '1');
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const reducedMotion = reducedLab || prefersReducedMotion(reducedSetting);
  const tier = useQuality((s) => s.tier);
  const [calls, setCalls] = useState<Record<string, number>>({});
  const self = useStore(controller.store, (s) => s.presented.players.self);
  const opponent = useStore(controller.store, (s) => s.presented.players.opponent);
  const feedback = useStore(controller.store, (s) => s.feedback);
  const interaction = useStore(controller.store, (s) => s.interaction.mode);

  useEffect(() => controller.setReducedMotion(reducedMotion), [controller, reducedMotion]);

  const act = useCallback(
    (action: Action) => {
      if (action in PUSHES) {
        if (connection) push(connection, action as ServerPush);
        return;
      }
      controller.input({ type: 'cancel' });
      if (action === 'hold') controller.input({ type: 'pressHandCard', cardId: CARDS.cheap.instanceId });
      if (action === 'power') controller.input({ type: 'pressHeroPower' });
      if (action === 'refuse') controller.input({ type: 'pressHandCard', cardId: CARDS.dear.instanceId });
      if (action === 'serverRefuse') {
        // The client lets the card go; the mock server answers NOT_ENOUGH_MANA (LabSession.respond).
        controller.input({ type: 'pressHandCard', cardId: CARDS.mid.instanceId });
        controller.input({ type: 'tap', overBoard: true, slot: 0, over: null });
      }
    },
    [controller, connection],
  );
  useEffect(() => {
    window.__manaLab = { act };
    const action = params.get('act') as Action | null;
    const handle = action ? window.setTimeout(() => act(action), Number(params.get('actAt') ?? 1500) || 1500) : undefined;
    return () => {
      window.clearTimeout(handle);
      delete window.__manaLab;
    };
  }, [act, params]);

  return (
    <div className={styles.root}>
      <CanvasHost>
        <MatchScene controller={controller} reducedMotion={reducedMotion} />
        <DrawCallProbe onCount={setCalls} />
      </CanvasHost>
      {boxes && <LayoutBoxes />}
      {ui ? (
        <aside className={styles.panel} aria-label="Mana lab controls">
          <h1 className={styles.title}>
            Mana lab{' '}
            <button type="button" onClick={() => setUi(false)} aria-label="Hide mana lab controls">
              ×
            </button>
          </h1>
          <label className={styles.row}>
            State{' '}
            <select value={scriptId} onChange={(e) => setScriptId(e.target.value)}>
              {MANA_SCRIPTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.row}>
            <button type="button" onClick={() => act('hold')}>
              Hold 2-cost
            </button>
            <button type="button" onClick={() => act('power')}>
              Arm power
            </button>
            <button type="button" onClick={() => act('cancel')}>
              Cancel
            </button>
          </div>
          <div className={styles.row}>
            <button type="button" onClick={() => act('refuse')}>
              Play 9-cost
            </button>
            <button type="button" onClick={() => act('serverRefuse')}>
              Server refuses
            </button>
            <button type="button" onClick={() => connection?.requestResync()}>
              Resync
            </button>
          </div>
          <div className={styles.row}>
            {(Object.keys(PUSHES) as ServerPush[]).map((kind) => (
              <button key={kind} type="button" onClick={() => act(kind)}>
                {PUSHES[kind]}
              </button>
            ))}
          </div>
          <label className={styles.row}>
            <input type="checkbox" checked={hints} onChange={(e) => setHints(e.target.checked)} /> Server hints
          </label>
          <label className={styles.row}>
            <input type="checkbox" checked={reducedLab} onChange={(e) => setReducedLab(e.target.checked)} /> Reduced motion
          </label>
          <label className={styles.row}>
            <input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} /> Layout boxes
          </label>
          <dl className={styles.stats}>
            <dt>self</dt>
            <dd>
              {self.mana}/{self.maxMana} · overload {self.pendingOverload} · bonus {self.pendingBonusMana}
            </dd>
            <dt>opponent</dt>
            <dd>
              {opponent.mana}/{opponent.maxMana} · overload {opponent.pendingOverload} · bonus {opponent.pendingBonusMana}
            </dd>
            <dt>input</dt>
            <dd>{interaction}</dd>
            <dt>feedback</dt>
            <dd>{feedback ? `${feedback.kind} ${'reason' in feedback ? feedback.reason : 'code' in feedback ? feedback.code : ''}` : '—'}</dd>
            <dt>tier</dt>
            <dd>{tier}</dd>
            <dt>draw calls</dt>
            <dd data-testid="mana-draw-calls">
              self {calls.self ?? 0} · opponent {calls.opponent ?? 0}
            </dd>
          </dl>
        </aside>
      ) : null}
    </div>
  );
}

/** One mock session per (script, hints): plays the script in a loop, validates intents like a server. */
class LabSession {
  connection: MockGameConnection | null = null;
  private controller: MatchController | null = null;
  private refs = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly script: MatchScript,
    private readonly hints: boolean,
  ) {}

  readonly get = (): MatchController | null => this.controller;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  acquire(): void {
    this.refs += 1;
    if (this.controller) return;
    const connection = new MockGameConnection(this.script, {
      loop: true,
      serverHints: this.hints,
      intents: 'validate',
      respond: (intent) => (intent.type === 'playCard' && intent.cardId === CARDS.mid.instanceId ? { reject: 'notEnoughMana' } : undefined),
    });
    const controller = createMatchController({ connection });
    controller.retain();
    this.connection = connection;
    this.controller = controller;
    connection.start();
    this.listeners.forEach((l) => l());
  }

  release(): void {
    this.refs -= 1;
    queueMicrotask(() => {
      if (this.refs > 0 || !this.controller) return;
      this.controller.release();
      this.controller = null;
      this.connection = null;
      this.listeners.forEach((l) => l());
    });
  }
}

function useForcedTier(forced: string | null): void {
  const tier = useQuality((s) => s.tier);
  useEffect(() => {
    if (forced && forced in TIER_SETTINGS && forced !== tier) useQuality.setState({ tier: forced as QualityTier, settings: TIER_SETTINGS[forced as QualityTier] });
  }, [forced, tier]);
}

/** Draw calls of an object tree as the renderer issues them (visible meshes; material groups count each). */
function drawCalls(root: Object3D): number {
  let n = 0;
  const visit = (o: Object3D) => {
    if (!o.visible) return;
    const mesh = o as Mesh;
    if (mesh.isMesh) n += Array.isArray(mesh.material) ? Math.max(1, mesh.geometry.groups.length) : 1;
    o.children.forEach(visit);
  };
  visit(root);
  return n;
}

function DrawCallProbe({ onCount }: { onCount: (calls: Record<string, number>) => void }) {
  const scene = useThree((s) => s.scene);
  const last = useRef('');
  useFrame(() => {
    const calls: Record<string, number> = {};
    for (const side of ['self', 'opponent']) {
      const bar = scene.getObjectByName(`mana-bar:${side}`);
      calls[side] = bar ? drawCalls(bar) : 0;
    }
    const key = `${calls.self}:${calls.opponent}`;
    if (key !== last.current) {
      last.current = key;
      onCount(calls);
    }
  });
  return null;
}

function Box({ rect, tone }: { rect: ScreenRect; tone: 'bar' | 'keep' }) {
  return <div className={tone === 'bar' ? styles.boxBar : styles.boxKeep} style={{ left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }} />;
}

/** The layout's rects over the canvas: bars (teal) and the pieces / HUD plate they keep clear of (red). */
function LayoutBoxes() {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const layout = computeManaLayout(size);
  return (
    <div className={styles.boxes} aria-hidden>
      <Box rect={layout.self.rect} tone="bar" />
      <Box rect={layout.opponent.rect} tone="bar" />
      {[...layout.keepOut.self, ...layout.keepOut.opponent].map((r, i) => (
        <Box key={i} rect={r} tone="keep" />
      ))}
    </div>
  );
}
