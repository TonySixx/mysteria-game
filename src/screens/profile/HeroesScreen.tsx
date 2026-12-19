import { useEffect, useEffectEvent, useState, type CSSProperties } from 'react';
import { back } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { getServices, type HeroDef } from '../../data';
import { useHeroes, useMyProfile } from '../../data/react/hooks';
import { Button, cx, Icon, IconButton, Panel, playUiSound, ScreenFrame, Skeleton, StatGem, toastError, UI_SOUNDS } from '../../ui';
import { heroAccent, heroPortraitUrl, heroPowerUrl } from './shared/heroArt';
import { heroLore } from './shared/heroLore';
import { HeroPortrait } from './shared/HeroPortrait';
import { PHONE_PORTRAIT, useMediaQuery } from './shared/useMediaQuery';
import { playVoice } from './shared/sound';
import styles from './HeroesScreen.module.css';

const MEDALLION_SELECTOR = '[data-hero-medallion]';

/** "✓ Chosen" holds the button's place this long, so a double-click never lands on Done (review M2). */
const CHOSEN_HOLD_MS = 600;

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function Spotlight({
  hero,
  isCurrent,
  saving,
  busy,
  justChosen,
  celebrate,
  onChoose,
}: {
  hero: HeroDef;
  isCurrent: boolean;
  /** This hero is being saved. */
  saving: boolean;
  /** Any choice is being saved: the button is visibly unavailable (review L2). */
  busy: boolean;
  /** This hero was chosen a moment ago. */
  justChosen: boolean;
  celebrate: number;
  onChoose: () => void;
}) {
  const lore = heroLore(hero.image);
  const powerUrl = heroPowerUrl(hero.image);
  const backdropUrl = heroPortraitUrl(hero.image);
  return (
    // The ornate gilded frame of the other menu screens and the C reference (review L11).
    <Panel variant="ornate" padding="sm" className={styles.spotlightFrame} aria-labelledby="hero-name">
      <div className={styles.spotlight}>
        {backdropUrl && <img key={`bg-${hero.id}`} className={styles.backdrop} src={backdropUrl} alt="" draggable={false} aria-hidden="true" />}
        <div className={styles.stage}>
          <span className={styles.rays} aria-hidden="true" />
          {celebrate > 0 && <span key={celebrate} className={styles.burst} aria-hidden="true" />}
          <HeroPortrait key={hero.id} image={hero.image} artSize={1024} size="var(--hero-size)" aura className={styles.bigPortrait} />
        </div>

        <div key={hero.id} className={styles.info}>
          <div className={styles.titleRow}>
            <h2 id="hero-name" className={styles.name}>
              {hero.name}
            </h2>
            {lore && <span className={styles.element}>{lore.element}</span>}
          </div>
          {lore && (
            <blockquote className={styles.quote}>
              <p>{lore.quote}</p>
            </blockquote>
          )}

          <Panel variant="plain" padding="md" className={styles.power} aria-label="Hero power">
            <span className={styles.powerIcon} aria-hidden="true">
              {powerUrl ? <img src={powerUrl} alt="" draggable={false} /> : <Icon name="sparkle" />}
            </span>
            <div className={styles.powerText}>
              <span className={styles.powerKicker}>Hero power</span>
              <span className={styles.powerName}>{hero.abilityName}</span>
              <span className={styles.powerDesc}>{hero.abilityDescription}</span>
            </div>
            <StatGem kind="mana" value={hero.abilityCost} size="var(--cost-size)" className={styles.cost} />
          </Panel>

          <div className={styles.actions}>
            {saving || justChosen ? (
              <Button variant="cta" tone="teal" size="lg" loading={saving} disabled icon={saving ? undefined : <Icon name="check" />}>
                {saving ? `Choose ${hero.name}` : 'Chosen'}
              </Button>
            ) : isCurrent ? (
              <>
                <span className={styles.current}>
                  <Icon name="check" /> Your hero
                </span>
                <Button variant="cta" tone="violet" size="md" onClick={() => back('profile.home')}>
                  Done
                </Button>
              </>
            ) : (
              <Button variant="cta" tone="teal" size="lg" disabled={busy} onClick={onChoose} sound={UI_SOUNDS.confirm}>
                Choose {hero.name}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

function HeroesSkeleton() {
  return (
    <div className={styles.layout} aria-busy="true" aria-label="Loading heroes">
      <Panel variant="ornate" padding="sm" as="div" className={styles.spotlightFrame}>
        <div className={styles.spotlight}>
          <div className={styles.stage}>
            <Skeleton shape="round" width="var(--hero-size)" height="var(--hero-size)" />
          </div>
          <div className={styles.info}>
            <Skeleton shape="text" width="40%" height="max(28px, calc(64 * var(--u)))" />
            <Skeleton shape="text" lines={2} width="90%" />
            <Skeleton height="max(80px, calc(170 * var(--u)))" />
          </div>
        </div>
      </Panel>
      <div className={styles.row}>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} shape="round" width="var(--medal-size)" height="var(--medal-size)" />
        ))}
      </div>
    </div>
  );
}

/**
 * Hero selection (PARITY 91/92): the six heroes as medallions under a large spotlight with the
 * quote, power name, cost and description. ←/→ browse, Enter chooses, Esc goes back; the choice
 * is saved through the profile service (optimistic, reverted with a message on failure).
 */
export default function HeroesScreen() {
  useAudioScene('menu');
  const profile = useMyProfile();
  const heroes = useHeroes();
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const [justChosen, setJustChosen] = useState<number | null>(null);
  const [celebrate, setCelebrate] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  // The long title covers the back button on portrait phones.
  const phone = useMediaQuery(PHONE_PORTRAIT);

  const list = heroes.data ?? [];
  const currentId = profile.data?.heroId ?? null;
  const shownId = previewId ?? currentId ?? list[0]?.id ?? null;
  const index = Math.max(0, list.findIndex((h) => h.id === shownId));
  const shown = list[index] ?? null;

  const preview = (id: number, focus = false) => {
    if (id === shownId) return;
    setPreviewId(id);
    playUiSound(UI_SOUNDS.tab);
    if (focus) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-hero-medallion="${id}"]`)?.focus());
  };

  const step = (delta: number, focus = false) => {
    if (list.length === 0) return;
    preview(list[(index + delta + list.length) % list.length].id, focus);
  };

  const choose = async (hero: HeroDef | null) => {
    if (!hero || saving !== null || hero.id === currentId) return;
    setSaving(hero.id);
    try {
      await getServices().profile.setHero(hero.id);
      setCelebrate((n) => n + 1);
      setJustChosen(hero.id);
      setAnnouncement(`${hero.name} is now your hero.`);
      const lore = heroLore(hero.image);
      if (lore) playVoice(lore.voice);
    } catch (error) {
      toastError(error, `Could not choose ${hero.name}. Please try again.`);
    } finally {
      setSaving(null);
    }
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
    if (document.documentElement.classList.contains('v2-modal-open')) return;
    const inRow = event.target instanceof HTMLElement && Boolean(event.target.closest(MEDALLION_SELECTOR));
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1, inRow);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      back('profile.home');
    } else if (event.key === 'Enter') {
      // Buttons and links keep their own Enter; on a medallion or the page it chooses.
      const onControl = event.target instanceof HTMLElement && Boolean(event.target.closest('button, a')) && !inRow;
      if (onControl) return;
      event.preventDefault();
      void choose(shown);
    }
  });

  useEffect(() => {
    if (justChosen === null) return;
    const timer = window.setTimeout(() => setJustChosen(null), CHOSEN_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [justChosen]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  let body;
  if (heroes.error && !heroes.data) {
    body = (
      <Panel variant="ornate" padding="lg" className={styles.failed} role="alert">
        <Icon name="alert" size="2.2em" tone="gold" />
        <h2>We couldn't load the heroes</h2>
        <p>{heroes.error.message}</p>
        <Button variant="cta" icon={<Icon name="refresh" />} onClick={() => void heroes.reload()}>
          Try again
        </Button>
      </Panel>
    );
  } else if (!shown) {
    body = <HeroesSkeleton />;
  } else {
    body = (
      <div className={styles.layout} style={{ '--accent': heroAccent(shown.image) } as CSSProperties}>
        <div className={styles.browse}>
          <IconButton icon="chevronLeft" label="Previous hero" size="lg" className={styles.arrow} onClick={() => step(-1)} sound={false} />
          <Spotlight
            hero={shown}
            isCurrent={shown.id === currentId}
            saving={saving === shown.id}
            busy={saving !== null}
            justChosen={justChosen === shown.id}
            celebrate={celebrate}
            onChoose={() => void choose(shown)}
          />
          <IconButton icon="chevronRight" label="Next hero" size="lg" className={styles.arrow} onClick={() => step(1)} sound={false} />
        </div>

        <div className={styles.row} role="radiogroup" aria-label="Heroes">
          {list.map((hero) => {
            const selected = hero.id === shown.id;
            const isCurrent = hero.id === currentId;
            return (
              <button
                key={hero.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={isCurrent ? `${hero.name}, your hero` : hero.name}
                tabIndex={selected ? 0 : -1}
                data-hero-medallion={hero.id}
                className={cx(styles.medallion, selected && styles.selected, isCurrent && styles.isCurrent)}
                style={{ '--accent': heroAccent(hero.image) } as CSSProperties}
                onClick={() => preview(hero.id)}
                onDoubleClick={() => void choose(hero)}
              >
                <HeroPortrait image={hero.image} size="var(--medal-size)" className={styles.medalPortrait}>
                  {isCurrent && (
                    <span className={styles.badge} aria-hidden="true">
                      <Icon name="check" />
                    </span>
                  )}
                </HeroPortrait>
                <span className={styles.medalName}>{hero.name}</span>
              </button>
            );
          })}
        </div>
        <p className={styles.keys} aria-hidden="true">
          <kbd>←</kbd> <kbd>→</kbd> browse · <kbd>Enter</kbd> choose · <kbd>Esc</kbd> back
        </p>
      </div>
    );
  }

  return (
    <ScreenFrame title={phone ? 'Heroes' : 'Choose your hero'} onBack={() => back('profile.home')} width="full" layout="fill">
      {body}
      <p className="v2-visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </ScreenFrame>
  );
}
