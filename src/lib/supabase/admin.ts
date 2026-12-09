import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdminEnv } from '@/lib/env';

/**
 * Creates a privileged service-role Supabase client for server-side Route Handlers and agents only.
 */
export function createAdminClient() {
  const { NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = getSupabaseAdminEnv();

  return createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
