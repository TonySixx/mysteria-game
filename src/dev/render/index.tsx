/**
 * Render lab (`?v2=1&dev=render`, WP-RENDER): the look of the runtime materials under the match
 * stage lights and camera, for review against `remake-design/references/C/*.png` with
 * `npm run shot`.
 *
 *   &view=game      the real piece GLBs (tokens, heroes, hero powers) in the reference layout (default)
 *   &view=scene     battlefield stand-in built from primitives
 *   &view=gallery   every material slot on a primitive, outlines on
 *   &tier=low|medium|high   force a quality tier
 */
import { useEffect, useState } from 'react';
import { useQuality } from '../../quality/qualityStore';
import { TIER_SETTINGS, type QualityTier } from '../../quality/tiers';
import { CameraRig } from '../../scene/camera/CameraRig';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { COLORS } from '../../ui/tokens';
import { BattlefieldTest, GameModels, MaterialGallery } from './LabScenes';

type View = 'game' | 'scene' | 'gallery';
const VIEWS: readonly View[] = ['game', 'scene', 'gallery'];

export default function RenderLab() {
  const params = new URLSearchParams(window.location.search);
  const [view, setView] = useState<View>(VIEWS.find((v) => v === params.get('view')) ?? 'game');
  const forced = params.get('tier');
  const tier = useQuality((s) => s.tier);

  useEffect(() => {
    if (forced && forced in TIER_SETTINGS) useQuality.setState({ tier: forced as QualityTier, settings: TIER_SETTINGS[forced as QualityTier] });
  }, [forced, tier]);

  return (
    <div style={{ position: 'fixed', inset: 0, background: COLORS.voidIndigo }}>
      <CanvasHost>
        <color attach="background" args={[COLORS.voidIndigo]} />
        <CameraRig />
        {view === 'gallery' ? <MaterialGallery /> : view === 'scene' ? <BattlefieldTest /> : <GameModels />}
      </CanvasHost>
      <div
        style={{
          position: 'absolute',
          top: 8,
          left: 8,
          display: 'flex',
          gap: 6,
          font: '12px/1.2 system-ui, sans-serif',
          color: '#F3F0FF',
        }}
      >
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            style={{ padding: '4px 8px', background: v === view ? COLORS.astralViolet : COLORS.deepViolet, color: 'inherit', border: '1px solid #5A6192', borderRadius: 6 }}
          >
            {v}
          </button>
        ))}
        <span style={{ alignSelf: 'center', opacity: 0.8 }}>tier {tier}</span>
      </div>
    </div>
  );
}
