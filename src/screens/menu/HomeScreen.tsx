import { useState } from 'react';
import { useGameChecked, useRejoinSignal } from '../../app/gameSession';
import { useAudioScene } from '../../audio/react';
import { getServices, isClaimable } from '../../data';
import { getHeroPortraitUrl } from '../../lib/cardAssets';
import { useChallengeBoard, useHeroes, useMyAccount, useSession } from '../../data/react/hooks';
import { useSettings } from '../../settings/settingsStore';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { CountBadge } from '../../ui/components/CountBadge';
import { GoldCounter } from '../../ui/components/GoldCounter';
import { IconButton } from '../../ui/components/IconButton';
import { Logo } from '../../ui/components/Logo';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { Skeleton } from '../../ui/components/Skeleton';
import { toastError } from '../../ui/components/toastStore';
import { playUiSound, UI_SOUNDS } from '../../ui/sound';
import { useGameSession, useOnlinePlayers, useSessionStatus } from '../play/gameSession';
import { RunningGamePrompt } from '../play/RunningGamePrompt';
import { isTutorialDone, markTutorialDone } from '../tutorial/progress';
import { AccountMenu } from './AccountMenu';
import { COMMUNITY_URL, go, ROUTES } from './nav';
import { RouteLink } from './RouteLink';
import { useFullscreen } from './useFullscreen';
import { useWelcomeNote } from './welcome';
import { WelcomeDialog } from './WelcomeDialog';
import styles from './Home.module.css';

const numbers = new Intl.NumberFormat('en-US');

/** The 1.x default hero (`profiles.hero_id` defaults to 1) when the profile has none. */
const DEFAULT_HERO_ID = 1;

/**
 * `/` (`menu.home`): the main menu of references/C/menu.png over the sanctum backdrop — logo and
 * the six menu buttons on the left, gold and the avatar top right, settings and sound bottom
 * right. The 1.x extras sit around that composition without changing it: challenges (with the
 * claimable count) beside the gold, the account menu behind the avatar (profile, card backs,
 * log out), how-to-play / community / fullscreen beside settings, the online count bottom left.
 */
export default function HomeScreen() {
  useAudioScene('menu');
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const account = useMyAccount(userId !== null);
  const heroes = useHeroes();
  const board = useChallengeBoard(userId !== null);
  const gameSession = useGameSession();
  const status = useSessionStatus(gameSession);
  const online = useOnlinePlayers(gameSession);
  const muted = useSettings((s) => s.muted);
  const updateSettings = useSettings((s) => s.update);
  const fullscreen = useFullscreen();
  const note = useWelcomeNote((s) => s.note);
  const setNote = useWelcomeNote((s) => s.setNote);
  const [welcomeClosedFor, setWelcomeClosedFor] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const profile = account.data?.profile ?? null;
  const username = profile?.username ?? session?.username ?? 'Player';
  const heroId = profile?.heroId ?? DEFAULT_HERO_ID;
  const hero = heroes.data?.find((h) => h.id === heroId) ?? null;
  const claimable = board.data?.active.filter(isClaimable).length ?? 0;
  const inGame = status.activity.kind === 'inGame' && !status.activity.over;
  // The first-visit welcome never covers a game in progress (QA D1): it waits until the server has
  // said whether this account has one, and stays away while one runs or the shell is rejoining it.
  const gameChecked = useGameChecked();
  const rejoining = useRejoinSignal() !== null;
  const showWelcome =
    userId !== null && account.data !== undefined && welcomeClosedFor !== userId && !isTutorialDone(userId) && gameChecked && !inGame && !rejoining;

  const logout = () => {
    setLoggingOut(true);
    getServices()
      .auth.signOut()
      .catch((error: unknown) => {
        setLoggingOut(false);
        setConfirmLogout(false);
        toastError(error, 'Logging out failed. Please try again.');
      });
  };

  const closeWelcome = () => {
    if (userId) markTutorialDone(userId);
    setWelcomeClosedFor(userId);
    setNote(null);
  };

  const challengesLabel = claimable > 0 ? `Challenges: ${claimable} ${claimable === 1 ? 'reward' : 'rewards'} to claim` : 'Challenges';
  const onlineCount = online.length;

  return (
    <ScreenFrame bare layout="fill" width="full">
      <h1 className="v2-visually-hidden">Main menu</h1>
      <div className={styles.home}>
        <div className={styles.menu}>
          <Logo className={styles.logo} />
          <nav className={styles.buttons} aria-label="Main menu">
            <div className={styles.primary}>
              <Button variant="menu" size="lg" tone="teal" onClick={() => go(ROUTES.playAI)}>
                Play vs AI
              </Button>
              <Button variant="menu" size="lg" tone="teal" onClick={() => go(ROUTES.playOnline)}>
                Play Online
              </Button>
            </div>
            <div className={styles.secondary}>
              <Button variant="menu" size="md" tone="violet" onClick={() => go(ROUTES.decks)}>
                Deck Builder
              </Button>
              <Button variant="menu" size="md" tone="violet" onClick={() => go(ROUTES.store)}>
                Card Store
              </Button>
              <Button variant="menu" size="md" tone="violet" onClick={() => go(ROUTES.profile)}>
                Profile
              </Button>
              <Button variant="menu" size="md" tone="violet" onClick={() => go(ROUTES.leaderboard)}>
                Leaderboard
              </Button>
            </div>
          </nav>
        </div>

        <div className={styles.top}>
          <IconButton
            icon="scroll"
            label={challengesLabel}
            size="md"
            className={styles.challenges}
            badge={claimable > 0 ? <CountBadge count={claimable} tone="ruby" label={`${claimable} to claim`} /> : undefined}
            onClick={() => go(ROUTES.challenges)}
          />
          {account.data ? (
            <button
              type="button"
              className={styles.goldButton}
              aria-label={`Gold: ${numbers.format(account.data.gold)}. Open the Card Store`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && playUiSound(UI_SOUNDS.hover)}
              onClick={() => {
                playUiSound(UI_SOUNDS.click);
                go(ROUTES.store);
              }}
            >
              <GoldCounter amount={account.data.gold} />
            </button>
          ) : account.error ? (
            <div className={styles.loadError} role="alert">
              <span>Your account could not be loaded.</span>
              <Button variant="plain" size="sm" onClick={() => account.reload()}>
                Retry
              </Button>
            </div>
          ) : (
            <Skeleton className={styles.goldSkeleton} />
          )}
          {account.data || !account.error ? (
            <AccountMenu
              username={username}
              rank={profile?.rank ?? null}
              portraitUrl={hero ? getHeroPortraitUrl(hero.image) : undefined}
              items={[
                { id: 'profile', label: 'Profile', icon: 'user', onSelect: () => go(ROUTES.profile) },
                { id: 'cardBacks', label: 'Card backs', icon: 'cards', onSelect: () => go(ROUTES.cardBacks) },
                { id: 'logout', label: 'Log out', icon: 'logout', danger: true, onSelect: () => (inGame ? setConfirmLogout(true) : logout()) },
              ]}
            />
          ) : null}
        </div>

        <div className={styles.bottom}>
          <div className={styles.extras}>
            <IconButton icon="info" label="How to play" size="sm" onClick={() => go(ROUTES.tutorial)} />
            <IconButton
              icon="community"
              label="Community on Discord (opens in a new tab)"
              size="sm"
              onClick={() => window.open(COMMUNITY_URL, '_blank', 'noopener,noreferrer')}
            />
            {fullscreen.supported && (
              <IconButton
                icon={fullscreen.active ? 'fullscreenExit' : 'fullscreen'}
                label={fullscreen.active ? 'Leave fullscreen' : 'Fullscreen'}
                size="sm"
                pressed={fullscreen.active}
                onClick={fullscreen.toggle}
              />
            )}
          </div>
          <IconButton icon="gear" label="Settings" className={styles.big} onClick={() => go(ROUTES.settings)} />
          <IconButton
            icon={muted ? 'soundOff' : 'sound'}
            label="Mute sound"
            pressed={muted}
            className={styles.big}
            sound={muted ? UI_SOUNDS.toggleOn : UI_SOUNDS.toggleOff}
            onClick={() => updateSettings({ muted: !muted })}
          />
        </div>

        {gameSession && status.connection === 'connected' && onlineCount > 0 && (
          <RouteLink to={ROUTES.playOnline} className={styles.online}>
            <span className={styles.onlineDot} aria-hidden="true" />
            {onlineCount === 1 ? 'Only you are online' : `${numbers.format(onlineCount)} players online`}
          </RouteLink>
        )}

      </div>

      <RunningGamePrompt session={gameSession} suppressed={rejoining} />
      <WelcomeDialog open={showWelcome} username={username} note={note && note.userId === userId ? note : null} onDone={closeWelcome} />
      <ConfirmDialog
        open={confirmLogout}
        title="Log out during a game?"
        message="Your game keeps running without you and you will probably lose it."
        confirmLabel="Log out"
        danger
        busy={loggingOut}
        onConfirm={logout}
        onCancel={() => setConfirmLogout(false)}
      />
    </ScreenFrame>
  );
}
