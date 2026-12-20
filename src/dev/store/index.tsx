/**
 * Dev tool `?v2=1&dev=store`: the real store and pack-opening screens over fake services (no
 * network, no database), for look-compare-fix rounds and screenshots.
 *
 * Query parameters (all optional):
 *   view=store|open          which screen starts (buying in the store navigates to the opening)
 *   gold=1000                the fake wallet
 *   scenario=legendary,rare  pack contents per purchase: commons | rare | epic | legendary | twoEpics | spell | longName
 *   drop=1                   the first purchase drops an epic card back
 *   backend=1.x              old `purchase_card_pack` instead of `buy_pack`
 *   fail=2                   the n-th purchase fails with a network error
 *   latency=600              ms per purchase (pending state)
 *   packs=0 | packsError=1   empty shelf / load failure
 *   n=3 variant=premium      view=open: packs bought before the screen opens
 *   phase=sealed|revealing|summary   view=open: where the first pack starts (reveal=all: every card turned)
 *   motion=reduce tier=low|medium|high speed=1|1.5|2
 *   t=5.4                    pins the scene clock (screenshots of one frame)
 *   gl=0                     as if WebGL failed: no canvas, the screen's 2D reveal
 *   ui=0                     hides this bar
 */
import { useEffect, useMemo, useState } from 'react';
import { BackdropHost } from '../../app/BackdropHost';
import { useSceneStore } from '../../app/sceneStore';
import { navigate, useLocation } from '../../app/router';
import { useApplySettings } from '../../app/useApplySettings';
import { getServices, type CardPack } from '../../data';
import PackOpeningScreen from '../../screens/packs/PackOpeningScreen';
import { useOpeningSession, type BoughtPack } from '../../screens/packs/openingSession';
import { installFakeStore, PACK_ROWS, SCENARIOS, type FakeStoreOptions } from '../../screens/store/__fixtures__/fakeStore';
import StoreScreen from '../../screens/store/StoreScreen';
import { useSettings, type Settings } from '../../settings/settingsStore';
import { ToastHost } from '../../ui/components/Toast';
import { setPinnedSceneTime } from '../../scene/packOpening/clock';
import styles from './StoreDevTool.module.css';

const params = new URLSearchParams(window.location.search);
const num = (key: string, fallback: number) => {
  const v = Number(params.get(key));
  return params.has(key) && Number.isFinite(v) ? v : fallback;
};
const list = (key: string) => (params.get(key) ?? '').split(',').filter(Boolean);

const options: FakeStoreOptions = {
  gold: num('gold', 1000),
  scenarios: list('scenario').filter((s) => s in SCENARIOS).length ? list('scenario').filter((s) => s in SCENARIOS) : ['legendary'],
  backDropOn: params.get('drop') === '1' ? [1] : [],
  backend: params.get('backend') === '1.x' ? '1.x' : '2.0',
  failOn: params.has('fail') ? [num('fail', 1)] : [],
  latency: num('latency', 350),
  packs: params.get('packs') === '0' ? [] : PACK_ROWS,
  packsError: params.get('packsError') === '1',
};

type Phase = 'sealed' | 'revealing' | 'summary';

async function preparePacks(): Promise<void> {
  const variant = params.get('variant') === 'basic' ? 0 : 1;
  const row = PACK_ROWS[variant];
  const pack: Pick<CardPack, 'id' | 'name' | 'image' | 'price'> = { id: row.id, name: row.name, image: row.image, price: row.price };
  const bought: BoughtPack[] = [];
  for (let i = 0; i < Math.max(1, num('n', 1)); i++) bought.push({ pack, purchase: await getServices().store.buyPack(pack.id) });
  const session = useOpeningSession.getState();
  session.start('user-1', bought);
  const phase = (params.get('phase') ?? 'sealed') as Phase;
  if (phase === 'revealing') {
    session.dispatch({ type: 'open' });
    session.dispatch({ type: 'settled' });
    if (params.get('reveal') === 'all') session.dispatch({ type: 'revealAll' });
  } else if (phase === 'summary') session.dispatch({ type: 'skip' });
}

export default function StoreDevTool() {
  useApplySettings();
  const [ready, setReady] = useState(false);
  const pathname = useLocation((s) => s.pathname);
  const showBar = params.get('ui') !== '0';

  useEffect(() => {
    const before: Partial<Settings> = { reducedMotion: useSettings.getState().reducedMotion, quality: useSettings.getState().quality, animationSpeed: useSettings.getState().animationSpeed };
    const patch: Partial<Settings> = {};
    if (params.get('motion') === 'reduce') patch.reducedMotion = 'on';
    if (params.get('motion') === 'full') patch.reducedMotion = 'off';
    const tier = params.get('tier');
    if (tier === 'low' || tier === 'medium' || tier === 'high') patch.quality = tier;
    const speed = num('speed', 0);
    if (speed === 1 || speed === 1.5 || speed === 2) patch.animationSpeed = speed;
    useSettings.getState().update(patch);
    setPinnedSceneTime(params.has('t') ? num('t', 0) : null);
    // frame sequences (tools/shot.mjs --script): window.__packTime(seconds) moves the pinned clock
    (window as unknown as { __packTime?: (s: number) => void }).__packTime = setPinnedSceneTime;

    if (params.get('gl') === '0') useSceneStore.setState({ status: 'unavailable', error: 'dev: gl=0' });
    installFakeStore(options);
    useOpeningSession.setState({ record: null });
    let cancelled = false;
    const view = params.get('view') === 'open' ? 'open' : 'store';
    void (async () => {
      if (view === 'open') await preparePacks();
      if (cancelled) return;
      navigate(view === 'open' ? '/packs/open' : '/store', undefined, { replace: true, query: params });
      setReady(true);
    })();
    return () => {
      cancelled = true;
      useSettings.getState().update(before);
    };
  }, []);

  const opening = pathname.startsWith('/packs');
  const noGl = params.get('gl') === '0';
  const screen = useMemo(() => (opening ? <PackOpeningScreen /> : <StoreScreen />), [opening]);

  return (
    <div className={styles.root}>
      {!noGl && <BackdropHost kind="menu" />}
      <div className={styles.screen}>{ready ? screen : null}</div>
      <ToastHost />
      {showBar && (
        <nav className={styles.bar} aria-label="Store dev tool">
          <strong>dev=store</strong>
          <a href={`?v2=1&dev=store`}>store</a>
          <a href={`?v2=1&dev=store&gold=120`}>poor</a>
          <a href={`?v2=1&dev=store&fail=1`}>fail</a>
          <a href={`?v2=1&dev=store&packsError=1`}>error</a>
          <a href={`?v2=1&dev=store&packs=0`}>empty</a>
          <span className={styles.sep} />
          {['commons', 'rare', 'epic', 'legendary', 'twoEpics'].map((s) => (
            <a key={s} href={`?v2=1&dev=store&view=open&scenario=${s}`}>
              {s}
            </a>
          ))}
          <a href={`?v2=1&dev=store&view=open&scenario=epic&drop=1`}>back drop</a>
          <a href={`?v2=1&dev=store&view=open&n=3&scenario=rare,epic,legendary`}>×3</a>
          <a href={`?v2=1&dev=store&view=open&phase=summary`}>summary</a>
          <a href={`?v2=1&dev=store&view=open&motion=reduce`}>reduced</a>
          <a href={`?v2=1&dev=store&view=open&tier=low`}>low</a>
          <a href={`?v2=1&dev=store&view=open&phase=revealing&reveal=all&t=6.1`}>ref frame</a>
        </nav>
      )}
    </div>
  );
}
