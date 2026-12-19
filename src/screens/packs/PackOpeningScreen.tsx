import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { audio, type SoundId } from '../../audio';
import { useAudioScene } from '../../audio/react';
import { back, navigate, routeTable } from '../../app/router';
import { canUseWebGL, useSceneStore, useShellScene } from '../../app/sceneStore';
import { getServices, userMessage } from '../../data';
import { useMyGold, useMyProfile, useSession } from '../../data/react/hooks';
import { resolveCardBackSlug } from '../../scene/cardBacks/catalog';
import type { PackOpeningSceneProps, SceneCard, SceneCue, SceneMilestone } from '../../scene/packOpening/types';
import { prefersReducedMotion, useSettings } from '../../settings/settingsStore';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { EmptyState } from '../../ui/components/EmptyState';
import { LoadingScreen } from '../../ui/components/StatusScreen';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { toast } from '../../ui/components/toastStore';
import { buyPacks, purchaseInFlight } from '../store/purchase';
import stagePlateUrl from '../../assets/models/pack/painted/scene.webp';
import { FlatReveal } from './FlatReveal';
import { canSkip } from './openingMachine';
import { rarityOf, screenOrder, slotOrder } from './openingCards';
import { currentPack, nextUnseen, packsWaiting, useOpeningSession, type OpeningPack, type OpeningSessionRecord } from './openingSession';
import { OpeningOverlay, type Banner } from './OpeningOverlay';
import styles from './PackOpeningScreen.module.css';

/** The 3D scene (lazy chunk; three.js never enters this screen's chunk). */
type SceneModule = { default: ComponentType<PackOpeningSceneProps> };
const sceneModules = import.meta.glob<SceneModule>('../../scene/packOpening/PackOpeningScene.tsx');
const loadScene = Object.values(sceneModules)[0];
const PackOpeningScene = loadScene ? lazy(loadScene) : null;

const format = new Intl.NumberFormat('en-US');
const routeExists = (id: string) => routeTable().has(id);

/** Pack opening (`/packs/open`): the bought packs of this session, one after another. */
export default function PackOpeningScreen() {
  useAudioScene('store');
  const { ready, session } = useSession();
  const userId = session?.userId ?? null;
  const record = useOpeningSession((s) => s.record);
  const hydrate = useOpeningSession((s) => s.hydrate);

  useEffect(() => {
    if (userId) hydrate(userId);
  }, [userId, hydrate]);

  const mine = record && record.userId === userId ? record : null;
  const pack = currentPack(mine);

  if (!ready) return <LoadingScreen overlay label="Opening…" />;
  if (!mine || !pack) {
    return (
      <ScreenFrame title="Pack Opening" onBack={() => back('store.home')} layout="center">
        <EmptyState
          icon="pack"
          title="No pack to open"
          message="Packs you buy in the store open here. Cards you already opened are in your collection."
          action={
            <div className={styles.emptyActions}>
              <Button variant="cta" size="sm" onClick={() => navigate('store.home')}>
                Go to the store
              </Button>
              {routeExists('collection.home') && (
                <Button variant="cta" tone="violet" size="sm" onClick={() => navigate('collection.home')}>
                  Collection
                </Button>
              )}
            </div>
          }
        />
      </ScreenFrame>
    );
  }
  return <Opening key={pack.key} record={mine} pack={pack} />;
}

function Opening({ record, pack }: { record: OpeningSessionRecord; pack: OpeningPack }) {
  const dispatch = useOpeningSession((s) => s.dispatch);
  const next = useOpeningSession((s) => s.next);
  const start = useOpeningSession((s) => s.start);
  const profile = useMyProfile();
  const gold = useMyGold();
  const reducedSetting = useSettings((s) => s.reducedMotion);
  const speed = useSettings((s) => s.animationSpeed);
  const reducedMotion = prefersReducedMotion(reducedSetting);
  const sceneStatus = useSceneStore((s) => s.status);

  const state = pack.state;
  const cards = useMemo<SceneCard[]>(
    () =>
      slotOrder(pack.cards).map((i) => {
        const c = pack.cards[i];
        return { id: c.id, name: c.name, type: c.type, rarity: rarityOf(c), manaCost: c.manaCost, attack: c.attack, health: c.health, art: c.image, isNew: c.isNew, owned: c.owned };
      }),
    [pack.cards],
  );
  const cardBackSlug = resolveCardBackSlug(profile.data?.cardBackId ?? null);
  const drop = useMemo(() => (pack.cardBack ? { slug: pack.cardBack.slug, name: pack.cardBack.name, rarity: pack.cardBack.rarity } : null), [pack.cardBack]);

  const use3d = PackOpeningScene !== null && canUseWebGL() && sceneStatus !== 'unavailable';
  const [stageReady, setStageReady] = useState(false);
  const onStageReady = useCallback(() => setStageReady(true), []);
  const [focus, setFocus] = useState<number | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [announce, setAnnounce] = useState('');
  const [confirmBuy, setConfirmBuy] = useState(false);
  const [buying, setBuying] = useState(false);
  const shownFaces = useRef(new Set<number>());

  const play = useCallback((id: SoundId) => audio().play(id), []);

  const onFaceShown = useCallback(
    (index: number) => {
      if (shownFaces.current.has(index)) return;
      shownFaces.current.add(index);
      const card = cards[index];
      if (!card) return;
      setAnnounce(`${card.name}: ${card.rarity}${card.isNew ? ', new card' : `, you own ${card.owned}`}.`);
      if (card.rarity === 'legendary' && !state.skipped) setBanner({ kind: 'legendary', title: 'Legendary!', name: card.name });
    },
    [cards, state.skipped],
  );

  const onMilestone = useCallback(
    (m: SceneMilestone) => {
      switch (m.type) {
        case 'settled':
          dispatch({ type: 'settled' });
          break;
        case 'faceShown':
          onFaceShown(m.index);
          break;
        case 'flipsDone':
          dispatch({ type: 'flipsDone' });
          break;
        case 'backShown':
          if (drop) {
            setBanner({ kind: 'cardBack', title: 'New card back!', name: drop.name });
            setAnnounce(`New card back unlocked: ${drop.name}, ${drop.rarity}.`);
          }
          break;
        case 'backDone':
          dispatch({ type: 'backDone' });
          break;
      }
    },
    [dispatch, onFaceShown, drop],
  );

  const onCue = useCallback((cue: SceneCue) => play(cue), [play]);
  const onTear = useCallback((amount: number) => dispatch({ type: 'tear', amount }), [dispatch]);
  const onOpen = useCallback(() => {
    if (state.phase !== 'sealed' && state.phase !== 'tearing') return;
    dispatch({ type: 'open' });
    setAnnounce('The pack bursts open.');
  }, [dispatch, state.phase]);
  const onFlip = useCallback((index: number) => dispatch({ type: 'flip', index }), [dispatch]);
  const revealAll = useCallback(() => dispatch({ type: 'revealAll' }), [dispatch]);
  const skip = useCallback(() => {
    setBanner(null);
    dispatch({ type: 'skip' });
  }, [dispatch]);

  // Flat (no WebGL) path: its own sounds at the same moments as the scene's cues.
  const flatOpen = useCallback(() => {
    play('pack.tear');
    play('pack.burst');
    onOpen();
  }, [play, onOpen]);
  const flatFlip = useCallback(
    (index: number) => {
      if (!state.revealed[index]) play('pack.flip');
      onFlip(index);
    },
    [play, onFlip, state.revealed],
  );
  const flatFaceShown = useCallback(
    (index: number) => {
      const card = cards[index];
      if (card) play(`pack.reveal.${card.rarity}` as SoundId);
      onFaceShown(index);
    },
    [cards, play, onFaceShown],
  );

  // Flat path, every face shown: the card-back drop gets its banner, then waits for "Continue".
  const flatFlipsDone = useCallback(() => {
    dispatch({ type: 'flipsDone' });
    if (!drop || state.backRevealed) return;
    play('meta.cardBack.unlockEpic');
    onMilestone({ type: 'backShown' });
  }, [dispatch, drop, state.backRevealed, play, onMilestone]);

  // Banner lifetime.
  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), (banner.kind === 'legendary' ? 3200 : 3600) / Math.max(1, speed));
    return () => window.clearTimeout(id);
  }, [banner, speed]);

  const sceneElement = useMemo(
    () =>
      use3d && PackOpeningScene ? (
        // keyed per pack: the next pack starts a fresh scene (clock, log, fired events)
        <Suspense key={pack.key} fallback={null}>
          <PackOpeningScene
            variant={pack.variant}
            cards={cards}
            cardBackSlug={cardBackSlug}
            drop={drop}
            phase={state.phase}
            tear={state.tear}
            revealed={state.revealed}
            skipped={state.skipped}
            focus={focus}
            reducedMotion={reducedMotion}
            speed={speed}
            onTear={onTear}
            onOpen={onOpen}
            onFlip={onFlip}
            onCue={onCue}
            onMilestone={onMilestone}
            onReady={onStageReady}
          />
        </Suspense>
      ) : null,
    [use3d, pack.key, pack.variant, cards, cardBackSlug, drop, state.phase, state.tear, state.revealed, state.skipped, focus, reducedMotion, speed, onTear, onOpen, onFlip, onCue, onMilestone, onStageReady],
  );
  useShellScene('packs.open', sceneElement);

  const hasNext = nextUnseen(record) >= 0;
  const waiting = packsWaiting(record);

  async function buyAnother() {
    if (pack.price === null || purchaseInFlight()) return;
    setBuying(true);
    const def = { id: pack.packId, name: pack.packName, image: `${pack.variant}_pack`, price: pack.price };
    const outcome = await buyPacks(def, 1, (id) => getServices().store.buyPack(id));
    setBuying(false);
    setConfirmBuy(false);
    if (!outcome) return;
    if (outcome.bought.length > 0) {
      play('meta.purchase');
      start(record.userId, outcome.bought);
      return;
    }
    toast({ tone: 'error', title: 'Purchase failed', message: userMessage(outcome.error), key: 'store-purchase' });
  }

  function primary() {
    switch (state.phase) {
      case 'sealed':
      case 'tearing':
        return use3d ? onOpen() : flatOpen();
      case 'opening':
      case 'revealing':
        return revealAll();
      case 'backDrop':
        return dispatch({ type: 'backDone' });
      case 'summary':
        if (hasNext) {
          next();
          return;
        }
        if (pack.price !== null) setConfirmBuy(true);
        return;
    }
  }

  // Keyboard: Enter/Space = main action, ←/→ choose a card, 1–5 flip by position, Esc = skip.
  const order = screenOrder(cards.length);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target && (target.closest('[role="dialog"]') || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const flippable = state.phase === 'opening' || state.phase === 'revealing';
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && flippable) {
        e.preventDefault();
        const pos = focus === null ? Math.floor(order.length / 2) : order.indexOf(focus);
        const nextPos = Math.min(order.length - 1, Math.max(0, pos + (e.key === 'ArrowLeft' ? -1 : 1)));
        setFocus(order[focus === null ? pos : nextPos]);
        return;
      }
      if (/^[1-9]$/.test(e.key) && flippable) {
        const slot = order[Number(e.key) - 1];
        if (slot !== undefined) {
          e.preventDefault();
          setFocus(slot);
          if (use3d) onFlip(slot);
          else flatFlip(slot);
        }
        return;
      }
      if (e.key === 'Escape' && canSkip(state)) {
        e.preventDefault();
        skip();
        return;
      }
      // Enter/Space on the page body (buttons handle their own).
      if ((e.key === 'Enter' || e.key === ' ') && (!target || target === document.body || target.id === 'v2-main')) {
        e.preventDefault();
        if (flippable && focus !== null && !state.revealed[focus]) {
          if (use3d) onFlip(focus);
          else flatFlip(focus);
        } else primary();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={styles.screen}>
      {/* no WebGL: the painted pack stage as a still behind the 2D reveal */}
      {!use3d && <img className={styles.plate} src={stagePlateUrl} alt="" draggable={false} />}
      {!use3d && (
        <FlatReveal
          variant={pack.variant}
          cards={cards}
          cardBackSlug={cardBackSlug}
          drop={drop}
          phase={state.phase}
          revealed={state.revealed}
          focus={focus}
          reducedMotion={reducedMotion}
          speed={speed}
          onOpen={flatOpen}
          onFlip={flatFlip}
          onSettled={() => dispatch({ type: 'settled' })}
          onFaceShown={flatFaceShown}
          onFlipsDone={flatFlipsDone}
        />
      )}
      <OpeningOverlay
        pack={pack}
        cards={cards}
        phase={state.phase}
        allRevealed={state.revealed.every(Boolean)}
        packsWaiting={waiting}
        hasNext={hasNext}
        banner={banner}
        announce={announce}
        drop={drop}
        price={pack.price}
        loadingScene={use3d && !stageReady}
        onBack={() => back('store.home')}
        onPrimary={primary}
        onSkip={skip}
        onCollection={routeExists('collection.home') ? () => navigate('collection.home') : undefined}
        onStore={() => navigate('store.home')}
        onCardBacks={routeExists('cosmetics.cardBacks') ? () => navigate('cosmetics.cardBacks') : undefined}
        busy={buying}
      />
      <ConfirmDialog
        costly
        open={confirmBuy}
        title={`Buy another ${pack.packName}?`}
        message={
          <>
            <p className={styles.confirmLine}>
              <strong>{format.format(pack.price ?? 0)} gold</strong>
            </p>
            {gold.data !== undefined && <p className={styles.confirmMuted}>You will have {format.format(Math.max(0, gold.data - (pack.price ?? 0)))} gold left.</p>}
          </>
        }
        confirmLabel={`Pay ${format.format(pack.price ?? 0)} gold`}
        busy={buying}
        onCancel={() => !buying && setConfirmBuy(false)}
        onConfirm={() => void buyAnother()}
      />
    </div>
  );
}
