import { describe, expect, it } from 'vitest';
import { validatePublicSupabaseEnv } from '@/lib/env-public';
import { validateSupabaseAdminEnv } from '@/lib/env';

describe('Phase 2 Supabase env validation', () => {
  it('validates public Supabase env without requiring Gemini or encryption keys', () => {
    const pub = validatePublicSupabaseEnv({
      NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-placeholder',
    });

    expect(pub.NEXT_PUBLIC_SUPABASE_URL).toBe('https://demo.supabase.co');
    expect(pub.NEXT_PUBLIC_SUPABASE_ANON_KEY).toBe('anon-key-placeholder');
  });

  it('validates admin Supabase env without leaking secret key in errors', () => {
    const admin = validateSupabaseAdminEnv({
      NEXT_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-placeholder',
    });
    expect(admin.SUPABASE_SERVICE_ROLE_KEY).toBe('service-role-placeholder');

    const secretInput = 'invalid-url-with-secret-token-xyz';
    let message = '';
    try {
      validateSupabaseAdminEnv({
        NEXT_PUBLIC_SUPABASE_URL: secretInput,
        SUPABASE_SERVICE_ROLE_KEY: '',
      });
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }

    expect(message).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(message).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(message).not.toContain(secretInput);
  });
});
