import { MockGameConnection } from '../net/MockGameConnection';
import { MockGameSession } from '../net/mock/MockGameSession';
import { findScript } from '../dev/scripts';
import type { GameSessionFactory } from './gameSession';

/**
 * Dev `?mock=1`: a `MockGameSession` whose games are the playground's scripted matches, with
 * server-like intent validation. Loaded lazily, never part of the production path.
 */
export const mockGameSessionFactory: GameSessionFactory = () =>
  new MockGameSession({
    createGame: () => {
      const script = findScript(new URLSearchParams(location.search).get('script'));
      if (!script) throw new Error('no mock match script');
      const connection = new MockGameConnection(script, { intents: 'validate', serverHints: true });
      return { connection, snapshot: script.initial };
    },
  });
