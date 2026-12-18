import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/**
 * The 2.0 Supabase client, created on first use. The legacy app creates its own client in
 * `src/services/supabaseService.js`; the two never load together (src/index.jsx boots one
 * app or the other), so there is a single GoTrue instance per page.
 */
export function supabase(): SupabaseClient {
  if (!client) {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set');
    client = createClient(url, key);
  }
  return client;
}
