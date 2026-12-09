import { describe, expect, it } from 'vitest';
import {
  isAuthPagePath,
  isProtectedPagePath,
  sanitizeRedirectPath,
} from '@/lib/supabase/middleware';
import { SignInSchema, SignUpSchema } from '@/lib/validators/auth';
import { ProfileUpdateSchema } from '@/lib/validators/profile';

describe('Auth & middleware helpers', () => {
  it('identifies protected page paths and auth routes accurately', () => {
    expect(isProtectedPagePath('/dashboard')).toBe(true);
    expect(isProtectedPagePath('/report/found')).toBe(true);
    expect(isProtectedPagePath('/items/123')).toBe(true);
    expect(isProtectedPagePath('/matches/abc')).toBe(true);
    expect(isProtectedPagePath('/recoveries/xyz')).toBe(true);
    expect(isProtectedPagePath('/')).toBe(false);
    expect(isProtectedPagePath('/login')).toBe(false);

    expect(isAuthPagePath('/login')).toBe(true);
    expect(isAuthPagePath('/register')).toBe(true);
    expect(isAuthPagePath('/dashboard')).toBe(false);
  });

  it('prevents open redirects in sanitizeRedirectPath', () => {
    expect(sanitizeRedirectPath('/items/123?tab=matches')).toBe('/items/123?tab=matches');
    expect(sanitizeRedirectPath('https://evil.example/steal')).toBe('/dashboard');
    expect(sanitizeRedirectPath('//evil.example')).toBe('/dashboard');
    expect(sanitizeRedirectPath('/\\evil.example')).toBe('/dashboard');
    expect(sanitizeRedirectPath(null)).toBe('/dashboard');
  });

  it('validates sign-in, sign-up, and profile update schemas', () => {
    expect(SignInSchema.safeParse({ email: 'maya@example.com', password: 'password123' }).success).toBe(true);
    expect(SignInSchema.safeParse({ email: 'bad', password: 'short' }).success).toBe(false);

    expect(
      SignUpSchema.safeParse({
        full_name: 'Maya Sharma',
        email: 'maya@example.com',
        password: 'password123',
      }).success,
    ).toBe(true);

    expect(ProfileUpdateSchema.safeParse({}).success).toBe(false);
    const phoneCleared = ProfileUpdateSchema.safeParse({ phone: '' });
    expect(phoneCleared.success).toBe(true);
    if (phoneCleared.success) {
      expect(phoneCleared.data.phone).toBeNull();
    }
  });
});
