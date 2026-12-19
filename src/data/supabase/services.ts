/**
 * Supabase implementation of the data services. Each method uses its 2.0 RPC when the database
 * has it (capability check, `capabilities.ts`) and its TRANSITIONAL 1.x path until then — see
 * `TRANSITIONAL_PATHS` for the list and what each needs from the backend.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthService, FeatureService, Services } from '../services';
import { createAuthService } from './auth';
import { Capabilities } from './capabilities';
import { createCatalogService, createCollectionService } from './catalog';
import { createChallengeService } from './challenges';
import { supabase } from './client';
import { createContext, guard } from './context';
import { createCosmeticsService } from './cosmetics';
import { createDeckService } from './decks';
import { createFeatureService } from './features';
import { createLeaderboardService } from './leaderboard';
import { createProfileService } from './profile';
import { createStoreService } from './store';

export interface SupabaseServices extends Services {
  /** Which 2.0 objects were found (for the smoke test and dev panels). */
  capabilities: Capabilities;
  /** The real services implement every optional member of the contract. */
  auth: Required<AuthService>;
  features: FeatureService;
}

export function createSupabaseServices(db: SupabaseClient = supabase(), caps: Capabilities = new Capabilities()): SupabaseServices {
  const ctx = createContext(db, caps);
  return {
    auth: guard(createAuthService(ctx), 'session', ['onSessionChange'], { signIn: 'signIn', signUp: 'signUp', checkUsername: 'username', acceptLegal: 'legal', requestPasswordReset: 'signIn', updatePassword: 'signIn' }),
    profile: guard(createProfileService(ctx), 'profile', [], { setUsername: 'username', setHero: 'hero' }),
    catalog: guard(createCatalogService(ctx), 'read'),
    collection: guard(createCollectionService(ctx), 'read'),
    decks: guard(createDeckService(ctx), 'deck'),
    store: guard(createStoreService(ctx), 'pack'),
    challenges: guard(createChallengeService(ctx), 'challenge'),
    leaderboard: guard(createLeaderboardService(ctx), 'read'),
    cosmetics: guard(createCosmeticsService(ctx), 'cardBack'),
    features: guard(createFeatureService(ctx), 'read', ['legalRecord']),
    capabilities: caps,
  };
}
