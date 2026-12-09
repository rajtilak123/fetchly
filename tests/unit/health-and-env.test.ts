import { describe, expect, it } from 'vitest';
import { GET as getHealth } from '@/app/api/health/route';
import { validateEnv } from '@/lib/env';

describe('Scaffolding smoke checks', () => {
  it('GET /api/health returns 200 OK without exposing secrets', async () => {
    const response = await getHealth();
    expect(response.status).toBe(200);

    const body = (await response.json()) as Record<string, unknown>;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('fetchly');
    expect(typeof body.timestamp).toBe('string');
    expect(Object.keys(body).sort()).toEqual(['service', 'status', 'timestamp']);
  });

  it('validateEnv accepts valid configuration and applies default GEMINI_MODEL', () => {
    const env = validateEnv({
      NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-placeholder',
      SUPABASE_SERVICE_ROLE_KEY: 'service-placeholder',
      GEMINI_API_KEY: 'gemini-placeholder',
      DATA_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    });

    expect(env.GEMINI_MODEL).toBe('gemini-2.5-flash');
  });

  it('validateEnv fails with field names only and never leaks secret values', () => {
    const secretAttempt = 'super-secret-invalid-token-12345';
    let errorMessage = '';

    try {
      validateEnv({
        NEXT_PUBLIC_SUPABASE_URL: 'not-a-url',
        DATA_ENCRYPTION_KEY: secretAttempt,
      });
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    expect(errorMessage).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(errorMessage).toContain('DATA_ENCRYPTION_KEY');
    expect(errorMessage).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(errorMessage).not.toContain(secretAttempt);
  });
});
