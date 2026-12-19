import { useEffect, useState, type ReactNode } from 'react';
import { useQuality } from '../../quality/qualityStore';
import { TIER_SETTINGS, type QualityTier } from '../../quality/tiers';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { MenuBackdrop } from '../../scene/backdrops/menu/MenuBackdrop';
import { PaintedSanctum } from '../../scene/backdrops/menu/PaintedSanctum';
import type { BackdropGrade } from '../../scene/backdrops/shared/backdropMaterials';
import styles from './BackdropViewer.module.css';
import { PackOpenDemo } from './PackOpenDemo';

type SceneId = 'menu' | 'menu-3d' | 'pack' | 'pack-basic' | 'pack-3d';

const SCENES: { id: SceneId; label: string }[] = [
  { id: 'menu', label: 'Menu (painted 2.5D)' },
  { id: 'menu-3d', label: 'Menu (full 3D, parked)' },
  { id: 'pack', label: 'Pack (premium)' },
  { id: 'pack-basic', label: 'Pack (basic)' },
  { id: 'pack-3d', label: 'Pack (modelled stage, parked)' },
];

function parseGrade(value: string | null): Partial<BackdropGrade> | undefined {
  if (!value) return undefined;
  const n = value.split(',').map(Number);
  if (n.length < 6 || n.some((x) => !Number.isFinite(x))) return undefined;
  return { gamma: n[0], gain: n[1], detail: n[2], haze: [n[3], n[4], n[5]] };
}

function parsePair(value: string | null): readonly [number, number] | undefined {
  const n = value?.split(',').map(Number);
  return n && n.length === 2 && n.every(Number.isFinite) ? [n[0], n[1]] : undefined;
}

function readParams() {
  const p = new URLSearchParams(window.location.search);
  const scene = (p.get('scene') as SceneId | null) ?? 'menu';
  const tier = p.get('tier') as QualityTier | null;
  const still = p.get('still');
  return {
    scene: SCENES.some((s) => s.id === scene) ? scene : 'menu',
    tier: tier && tier in TIER_SETTINGS ? tier : null,
    still: still === null ? undefined : Number(still) || 0,
    ui: p.get('ui') !== '0',
    cards: p.get('cards') !== '0',
    // pack demo: t=<s> pins one frame of the opening (5.4 = the reveal of pack-opening.png)
    t: p.get('t') === null ? null : Number(p.get('t')) || 0,
    back: p.get('back') === '1',
    // painted menu: px=<-1..1>,<-1..1> pins the parallax (edge check)
    parallax: parsePair(p.get('px')),
    // grade=gamma,gain,detail,hazeStart,hazeSpan,hazeMax (tuning aid)
    grade: parseGrade(p.get('grade')),
  };
}

/**
 * Backdrop viewer (`?v2=1&dev=backdrops`, sandbox builds only; WP-ASSET-MENU-PACK).
 * Params: `scene=menu|menu-3d|pack|pack-basic|pack-3d`, `px=x,y` (painted menu parallax pin), `tier=low|medium|high`, `still=<seconds>` (frozen
 * frame for screenshots and the static fallback), `cards=0` (menu), `t=<seconds>` (pack demo:
 * pin one frame of the opening loop; 5.4 = the reveal of pack-opening.png), `back=1` (demo
 * pack also drops a card back), `ui=0`.
 */
export default function BackdropViewer() {
  const [params] = useState(readParams);
  const [scene, setScene] = useState<SceneId>(params.scene);
  const [tier, setTier] = useState<QualityTier | null>(params.tier);
  const [still, setStill] = useState<number | undefined>(params.still);
  const [ready, setReady] = useState(false);
  const current = useQuality((s) => s.tier);

  useEffect(() => {
    if (tier) useQuality.setState({ tier, settings: TIER_SETTINGS[tier] });
  }, [tier]);

  const content: ReactNode =
    scene === 'menu' ? (
      <PaintedSanctum still={still} parallax={params.parallax} onReady={() => setReady(true)} />
    ) : scene === 'menu-3d' ? (
      <MenuBackdrop still={still} showCards={params.cards} grade={params.grade} onReady={() => setReady(true)} />
    ) : (
      <PackOpenDemo key={scene} variant={scene === 'pack-basic' ? 'basic' : 'premium'} modelled={scene === 'pack-3d'} backDrop={params.back} time={params.t} still={still} grade={params.grade} onReady={() => setReady(true)} />
    );

  return (
    <div className={styles.root} data-ready={ready ? 'true' : 'false'}>
      <CanvasHost>{content}</CanvasHost>
      {params.ui && (
        <div className={styles.panel}>
          <h1 className={styles.title}>Backdrops</h1>
          <div className={styles.row}>
            {SCENES.map((s) => (
              <button key={s.id} type="button" className={s.id === scene ? styles.active : undefined} onClick={() => setScene(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          <div className={styles.row}>
            {(['low', 'medium', 'high'] as const).map((t) => (
              <button key={t} type="button" className={t === current ? styles.active : undefined} onClick={() => setTier(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className={styles.row}>
            <button type="button" onClick={() => setStill(still === undefined ? 0 : undefined)}>
              {still === undefined ? 'Freeze' : 'Animate'}
            </button>
            <span>{ready ? 'model ready' : 'loading…'}</span>
          </div>
        </div>
      )}
    </div>
  );
}
