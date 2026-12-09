import 'server-only';
import type { User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import {
  type DemoPersonaInfo,
  type DemoPersonaKey,
  DEMO_PERSONA_COOKIE,
  getDemoPersona,
  parseDemoPersonaKey,
} from '@/lib/demo/config';
import { createAdminClient } from '@/lib/supabase/admin';

const provisionedUsers = new Set<string>();
const inflightProvision = new Map<string, Promise<void>>();

/**
 * Reads the server-controlled demo persona from the HTTP-only cookie.
 * Never reads or trusts arbitrary client-supplied user IDs.
 */
export async function resolveServerDemoPersona(): Promise<DemoPersonaInfo> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(DEMO_PERSONA_COOKIE)?.value;
  const key: DemoPersonaKey = parseDemoPersonaKey(raw);
  return getDemoPersona(key);
}

/**
 * Converts a fixed demo persona into a Supabase User shape for uniform server handling.
 */
export function toDemoAuthUser(persona: DemoPersonaInfo): User {
  const now = new Date().toISOString();
  return {
    id: persona.id,
    app_metadata: { provider: 'demo', providers: ['demo'] },
    user_metadata: {
      full_name: persona.fullName,
      demo_persona: persona.key,
    },
    aud: 'authenticated',
    confirmation_sent_at: now,
    email: persona.email,
    created_at: now,
    updated_at: now,
    role: 'authenticated',
  };
}

/**
 * Lazily ensures the fixed demo persona exists in auth.users and public.profiles
 * so foreign keys and triggers remain fully satisfied without disabling RLS.
 */
export async function ensureDemoUserProvisioned(
  persona: DemoPersonaInfo,
  adminClient = createAdminClient(),
): Promise<void> {
  if (provisionedUsers.has(persona.id)) {
    return;
  }

  const existingPromise = inflightProvision.get(persona.id);
  if (existingPromise) {
    await existingPromise;
    return;
  }

  const task = (async () => {
    try {
      const { data: existing, error: lookupError } = await adminClient.auth.admin.getUserById(persona.id);
      if (lookupError || !existing?.user) {
        const { error: createError } = await adminClient.auth.admin.createUser({
          id: persona.id,
          email: persona.email,
          email_confirm: true,
          user_metadata: {
            full_name: persona.fullName,
            demo_persona: persona.key,
          },
        });

        if (
          createError &&
          !createError.message.toLowerCase().includes('already') &&
          !createError.message.toLowerCase().includes('exists')
        ) {
          throw new Error(`Failed to provision demo auth user: ${createError.message}`);
        }
      }

      const { error: profileError } = await adminClient.from('profiles').upsert(
        {
          id: persona.id,
          email: persona.email,
          full_name: persona.fullName,
        },
        { onConflict: 'id' },
      );

      if (profileError) {
        throw new Error(`Failed to ensure demo profile: ${profileError.message}`);
      }

      provisionedUsers.add(persona.id);
    } finally {
      inflightProvision.delete(persona.id);
    }
  })();

  inflightProvision.set(persona.id, task);
  await task;
}

export function clearProvisionedDemoUsersForTest(): void {
  provisionedUsers.clear();
  inflightProvision.clear();
}
