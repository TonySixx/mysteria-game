import { useMemo, useState, type ComponentType } from 'react';
import { BackdropHost } from '../../app/BackdropHost';
import { ShellLegalFooter, ShellLegalLinks } from '../../app/legalSlots';
import { useRoute } from '../../app/router';
import type { RouteComponentProps } from '../../app/routeTypes';
import { useApplySettings } from '../../app/useApplySettings';
import { setServices, type DataErrorCode } from '../../data';
import ChallengesScreen from '../../screens/challenges/ChallengesScreen';
import CardBacksScreen from '../../screens/cosmetics/CardBacksScreen';
import LeaderboardScreen from '../../screens/leaderboard/LeaderboardScreen';
import HeroesScreen from '../../screens/profile/HeroesScreen';
import ProfileScreen from '../../screens/profile/ProfileScreen';
import { ScreenFrameSlotsProvider, ToastHost } from '../../ui';
import { createFakeServices, type FakeOptions } from './fakeServices';
import { makeWorld, SCENARIOS, type ScenarioId } from './scenarios';
import styles from './MenusBGallery.module.css';

/**
 * WP-MENUS-B state gallery: `?v2=1&dev=menus-b&screen=<id>&scenario=<id>&state=<id>` renders a
 * screen over in-memory fake services (no backend). In-app navigation works (the gallery follows
 * the router for its own routes). `chrome=0` hides the switcher for screenshots.
 */
const SCREENS: Readonly<Record<string, { label: string; component: ComponentType<RouteComponentProps> }>> = {
  'profile.home': { label: 'Profile', component: ProfileScreen },
  'profile.heroes': { label: 'Heroes', component: HeroesScreen },
  'leaderboard.home': { label: 'Leaderboard', component: LeaderboardScreen },
  'challenges.home': { label: 'Challenges', component: ChallengesScreen },
  'cosmetics.cardBacks': { label: 'Card backs', component: CardBacksScreen },
};

type LoadState = 'ready' | 'slow' | 'loading' | 'error' | 'historyError' | 'empty';
const STATES: readonly LoadState[] = ['ready', 'slow', 'loading', 'error', 'historyError', 'empty'];

const READS = [
  'profile.getMyAccount',
  'profile.getMyProfile',
  'profile.getMatchHistory',
  'catalog.getHeroes',
  'catalog.getChallenges',
  'collection.getMyGold',
  'challenges.getBoard',
  'challenges.getMyChallenges',
  'leaderboard.getLeaderboard',
  'cosmetics.getMyCardBacks',
];

function optionsFor(state: LoadState): FakeOptions {
  switch (state) {
    case 'slow':
      return { latencyMs: 1400 };
    case 'loading':
      return { latency: Object.fromEntries(READS.map((m) => [m, Infinity])) };
    case 'error':
      return { fail: Object.fromEntries(READS.map((m) => [m, 'network' as DataErrorCode])) };
    case 'historyError':
      return { fail: { 'profile.getMatchHistory': 'server' } };
    default:
      return { latencyMs: 120 };
  }
}

function param<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = new URLSearchParams(window.location.search).get(name);
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function setParam(name: string, value: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(name, value);
  window.history.replaceState(window.history.state, '', url);
}

export default function MenusBGallery() {
  useApplySettings();
  const route = useRoute();
  const screenIds = Object.keys(SCREENS);
  const scenarioIds = Object.keys(SCENARIOS) as ScenarioId[];
  const [screen, setScreen] = useState(() => param('screen', screenIds, 'profile.home'));
  const [scenario, setScenario] = useState<ScenarioId>(() => param('scenario', scenarioIds, 'veteran'));
  const [state, setState] = useState<LoadState>(() => param('state', STATES, 'ready'));
  const [chrome] = useState(() => new URLSearchParams(window.location.search).get('chrome') !== '0');

  // A fresh fake world per (scenario, state); the screen remounts with it.
  const generation = useMemo(() => {
    const input = state === 'empty' ? { ...SCENARIOS.newPlayer.input } : SCENARIOS[scenario].input;
    setServices(createFakeServices(makeWorld(input), optionsFor(state)), { cached: true });
    return `${scenario}:${state}`;
  }, [scenario, state]);

  const slots = useMemo(() => ({ footer: <ShellLegalFooter />, legalLinks: <ShellLegalLinks /> }), []);
  const routed = route.route && SCREENS[route.route.id] ? route.route.id : null;
  const active = routed ?? screen;
  const Screen = SCREENS[active].component;

  return (
    <ScreenFrameSlotsProvider value={slots}>
      <BackdropHost kind="menu" />
      <div className={styles.screens}>
        <Screen key={`${active}:${generation}`} params={route.params} query={route.query} />
      </div>
      <ToastHost />
      {chrome && (
        <div className={styles.bar} role="toolbar" aria-label="Gallery">
          <label>
            screen{' '}
            <select
              value={active}
              onChange={(e) => {
                setParam('screen', e.target.value);
                setScreen(e.target.value);
              }}
            >
              {screenIds.map((id) => (
                <option key={id} value={id}>
                  {SCREENS[id].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            scenario{' '}
            <select
              value={scenario}
              onChange={(e) => {
                setParam('scenario', e.target.value);
                setScenario(e.target.value as ScenarioId);
              }}
            >
              {scenarioIds.map((id) => (
                <option key={id} value={id}>
                  {SCENARIOS[id].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            state{' '}
            <select
              value={state}
              onChange={(e) => {
                setParam('state', e.target.value);
                setState(e.target.value as LoadState);
              }}
            >
              {STATES.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </ScreenFrameSlotsProvider>
  );
}
