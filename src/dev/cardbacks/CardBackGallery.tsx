import { useEffect, useState } from 'react';
import { useQuality } from '../../quality/qualityStore';
import { TIER_SETTINGS, type QualityTier } from '../../quality/tiers';
import { CanvasHost } from '../../scene/canvas/CanvasHost';
import { setCardBackTimeOverride } from '../../scene/cardBacks/cardBackMaterial';
import { lookupCardBackSlug } from '../../scene/cardBacks/catalog';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import { listCardBacks } from '../../scene/cardBacks/registry';
import type { CardBackSlug, CardBackTextureSize } from '../../scene/cardBacks/types';
import { GalleryScene, type GalleryOptions, type GalleryView } from './GalleryScene';
import { registerLabel } from './labels';
import styles from './CardBackGallery.module.css';

type View = GalleryView | 'dom';
const VIEWS: View[] = ['row', 'focus', 'context', 'dom'];

function readParams() {
  const p = new URLSearchParams(window.location.search);
  const view = (VIEWS as string[]).includes(p.get('view') ?? '') ? (p.get('view') as View) : 'row';
  const tier = (['low', 'medium', 'high'] as const).find((t) => t === p.get('tier')) ?? null;
  const time = p.get('t');
  return {
    view,
    slug: lookupCardBackSlug(p.get('slug')) ?? 'crown-of-the-sanctum',
    size: (p.get('size') === '1024' ? 1024 : 512) as CardBackTextureSize,
    still: p.get('still') === '1',
    tilt: p.get('tilt') !== '0',
    bloom: p.get('bloom') !== '0',
    tier,
    speed: Number(p.get('speed') ?? '1') || 0,
    time: time === null ? null : Number(time),
    panel: p.get('panel') !== '0',
  };
}

/**
 * Card-back gallery (`?v2=1&dev=cardbacks`, dev builds only). All nine backs on card meshes
 * (tilting), one back in focus, the backs in match context (opponent hand, deck piles, a hand
 * card turning over) and the DOM previews used by menus. URL parameters mirror the panel for
 * screenshots: view=row|focus|context|dom, slug, size=512|1024, still=1, tilt=0, bloom=0,
 * tier=low|medium|high, speed=<x>, t=<seconds> (freeze the card-back clock), panel=0.
 */
export default function CardBackGallery() {
  const [initial] = useState(readParams);
  const [view, setView] = useState<View>(initial.view);
  const [slug, setSlug] = useState<CardBackSlug>(initial.slug);
  const [size, setSize] = useState<CardBackTextureSize>(initial.size);
  const [still, setStill] = useState(initial.still);
  const [tilt, setTilt] = useState(initial.tilt);
  const [bloom, setBloom] = useState(initial.bloom);
  const [speed, setSpeed] = useState(initial.speed);
  const tier = useQuality((s) => s.tier);
  const [tierOverride, setTierOverride] = useState<QualityTier | null>(initial.tier);

  // The tier (and the bloom switch) go through the quality store, so CanvasHost's own pipeline
  // (PostFX: bloom + Arcane grade on medium/high, renderer tone curve on low) renders the gallery.
  const settings = useQuality((s) => s.settings);
  useEffect(() => {
    const target = tierOverride ?? tier;
    const bloomOn = TIER_SETTINGS[target].bloom && bloom;
    if (tier === target && settings.bloom === bloomOn) return;
    useQuality.setState({ tier: target, settings: { ...TIER_SETTINGS[target], bloom: bloomOn } });
  }, [tierOverride, tier, bloom, settings.bloom]);

  useEffect(() => {
    const fixed = initial.time;
    if (fixed !== null && Number.isFinite(fixed)) setCardBackTimeOverride(() => fixed);
    else if (speed !== 1) setCardBackTimeOverride((t) => t * speed);
    else setCardBackTimeOverride(null);
    return () => setCardBackTimeOverride(null);
  }, [speed, initial.time]);

  const opts: GalleryOptions = { view: view === 'dom' ? 'row' : view, slug, size, still, tilt, bloom };
  const backs = listCardBacks();

  return (
    <div className={styles.root}>
      {view !== 'dom' ? (
        <>
          <CanvasHost>
            <GalleryScene opts={opts} />
          </CanvasHost>
          {view === 'row' &&
            backs.map((def) => (
              <div key={def.slug} ref={(el) => registerLabel(def.slug, el)} className={`${styles.label} ${styles.floating}`} data-rarity={def.rarity}>
                <strong>{def.name}</strong>
                <span>{def.rarity}</span>
              </div>
            ))}
        </>
      ) : (
        <div className={styles.domGrid}>
          {backs.map((def) => (
            <figure key={def.slug} className={styles.domItem}>
              <CardBackPreview slug={def.slug} width={200} interactive />
              <figcaption className={styles.label} data-rarity={def.rarity}>
                <strong>{def.name}</strong>
                <span>{def.rarity}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {initial.panel && (
        <aside className={styles.panel} aria-label="Card-back gallery controls">
          <h1 className={styles.title}>Card backs</h1>
          <label className={styles.row}>
            View
            <select value={view} onChange={(e) => setView(e.target.value as View)}>
              <option value="row">all nine</option>
              <option value="focus">focus</option>
              <option value="context">match context</option>
              <option value="dom">DOM previews</option>
            </select>
          </label>
          <label className={styles.row}>
            Back
            <select value={slug} onChange={(e) => setSlug(e.target.value as CardBackSlug)}>
              {backs.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name} ({d.rarity})
                </option>
              ))}
            </select>
          </label>
          <label className={styles.row}>
            Tier
            <select value={tierOverride ?? tier} onChange={(e) => setTierOverride(e.target.value as QualityTier)}>
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
            </select>
          </label>
          <label className={styles.row}>
            Texture
            <select value={size} onChange={(e) => setSize(Number(e.target.value) as CardBackTextureSize)}>
              <option value={512}>512</option>
              <option value={1024}>1024</option>
            </select>
          </label>
          <label className={styles.row}>
            Speed
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              <option value={1}>1×</option>
              <option value={0.25}>0.25×</option>
              <option value={0.05}>0.05×</option>
            </select>
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={still} onChange={(e) => setStill(e.target.checked)} /> Still (reduced motion)
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={tilt} onChange={(e) => setTilt(e.target.checked)} /> Tilt
          </label>
          <label className={styles.check}>
            <input type="checkbox" checked={bloom} onChange={(e) => setBloom(e.target.checked)} /> Bloom (medium/high look)
          </label>
        </aside>
      )}
    </div>
  );
}
