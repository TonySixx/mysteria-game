/**
 * `?v2=1&dev=decks&scenario=<id>` — state gallery of the deck and collection screens (WP-DECKS)
 * over in-memory fake services: the real app shell and router, no backend. Start on any path:
 *   /decks?v2=1&dev=decks&scenario=new        new player: starter collection + active Starter Deck
 *   /decks/d-frost?v2=1&dev=decks             veteran (default): big collection, decks in every state
 *   /collection?v2=1&dev=decks&scenario=limit at the 20-deck limit
 * Scenarios: new | veteran | limit | empty | error | slow | refuse (see screens/decks/testing).
 * Client-side navigation keeps the fakes; a reload re-creates them from the URL.
 */
import { lazy, Suspense } from 'react';
import { setServices } from '../../data';
import { createScenario, isScenario } from '../../screens/decks/testing/scenarios';

const params = new URLSearchParams(window.location.search);
const requested = params.get('scenario');
const scenario = isScenario(requested) ? requested : 'veteran';
const latency = params.get('latency');
const backend = createScenario(scenario, latency !== null && Number.isFinite(Number(latency)) ? { latency: Number(latency) } : {});
setServices(backend.services, { cached: true });
if (window.location.pathname === '/') window.history.replaceState(window.history.state, '', `/decks${window.location.search}`);

const AppShell = lazy(() => import('../../app/AppShell'));

export default function DecksDevTool() {
  return (
    <Suspense fallback={null}>
      <AppShell />
    </Suspense>
  );
}
