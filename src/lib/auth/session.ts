import 'server-only';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { redirect } from 'next/navigation';
import { apiError } from '@/lib/api-error';
import { type DemoPersonaInfo, isDemoMode } from '@/lib/demo/config';
import {
  ensureDemoUserProvisioned,
  resolveServerDemoPersona,
  toDemoAuthUser,
} from '@/lib/demo/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export interface AuthenticatedContext {
  supabase: SupabaseClient;
  user: User | null;
  isDemo: boolean;
  persona: DemoPersonaInfo | null;
}

/**
 * Retrieves the active user context on the server.
 * In hackathon Demo Mode, resolves one of the fixed server-controlled demo personas
 * without requiring login; otherwise verifies Supabase Auth SSR cookies.
 */
export async function getAuthenticatedUser(): Promise<AuthenticatedContext> {
  if (isDemoMode()) {
    const persona = await resolveServerDemoPersona();
    const adminClient = createAdminClient();
    await ensureDemoUserProvisioned(persona, adminClient);
    return {
      supabase: adminClient,
      user: toDemoAuthUser(persona),
      isDemo: true,
      persona,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { supabase, user: null, isDemo: false, persona: null };
  }

  return { supabase, user, isDemo: false, persona: null };
}

/**
 * Resolves the active user context for App Router Server Pages.
 * In Demo Mode, immediately returns the active server-controlled persona without login redirects.
 */
export async function getPageUser(loginFallback = '/login'): Promise<{
  user: User;
  isDemo: boolean;
  persona: DemoPersonaInfo | null;
}> {
  const { user, isDemo, persona } = await getAuthenticatedUser();
  if (!user) {
    redirect(loginFallback);
  }
  return { user, isDemo, persona };
}

/**
 * Requires a valid active identity for API Route Handlers.
 * In Demo Mode returns the active controlled demo persona; in production auth mode returns 401 when unauthenticated.
 */
export async function requireApiAuth() {
  const { supabase, user, isDemo, persona } = await getAuthenticatedUser();
  if (!user) {
    return {
      supabase,
      user: null,
      isDemo,
      persona: null,
      errorResponse: apiError(401, 'UNAUTHORIZED', 'Authentication required.'),
    };
  }

  return { supabase, user, isDemo, persona, errorResponse: null };
}

/**
 * Signs out the current server session in non-demo mode.
 */
export async function signOutServer(): Promise<void> {
  if (isDemoMode()) {
    return;
  }
  const supabase = await createClient();
  await supabase.auth.signOut();
}
