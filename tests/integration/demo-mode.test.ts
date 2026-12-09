import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_PERSONAS,
  DEMO_PERSONA_COOKIE,
  isDemoMode,
  parseDemoPersonaKey,
} from '@/lib/demo/config';
import { clearProvisionedDemoUsersForTest } from '@/lib/demo/server';

const mockCookieGet = vi.fn();
const mockGetUserById = vi.fn();
const mockCreateUser = vi.fn();
const mockFrom = vi.fn();
const mockCreateSignedUrl = vi.fn();
const mockSsrGetUser = vi.fn();

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
  })),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockSsrGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        getUserById: mockGetUserById,
        createUser: mockCreateUser,
      },
    },
    from: mockFrom,
    storage: {
      from: () => ({
        createSignedUrl: mockCreateSignedUrl,
      }),
    },
  })),
}));

import { GET as getDemoPersona, POST as switchDemoPersona } from '@/app/api/demo/persona/route';
import { DELETE as deleteItem } from '@/app/api/items/[id]/route';
import { GET as getItemImage } from '@/app/api/items/[id]/image/route';
import { requireApiAuth } from '@/lib/auth/session';
import { updateSession } from '@/lib/supabase/middleware';

describe('No-Auth Hackathon Demo Mode isolation & security', () => {
  const foundItemId = '44444444-4444-4444-8444-444444444444';
  const matchId = '55555555-5555-4555-8555-555555555555';

  beforeEach(() => {
    vi.clearAllMocks();
    clearProvisionedDemoUsersForTest();
    process.env.FETCHLY_DEMO_MODE = 'true';
    delete process.env.FETCHLY_AUTH_MODE;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key';

    mockCookieGet.mockReturnValue(undefined);
    mockGetUserById.mockResolvedValue({ data: { user: { id: DEMO_PERSONAS.owner.id } }, error: null });
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://example.supabase.co/signed/demo-60s' },
      error: null,
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          upsert: async () => ({ error: null }),
        };
      }
      throw new Error(`Unexpected default mockFrom call: ${table}`);
    });
  });

  it('parses only fixed personas and switches cleanly via POST /api/demo/persona', async () => {
    expect(isDemoMode()).toBe(true);
    expect(parseDemoPersonaKey('arbitrary-uuid-999')).toBe('owner');
    expect(parseDemoPersonaKey('finder')).toBe('finder');

    // Rejects arbitrary user_id fields
    const spoofReq = new NextRequest('http://localhost:3000/api/demo/persona', {
      method: 'POST',
      body: JSON.stringify({
        persona: 'finder',
        user_id: '99999999-9999-4999-8999-999999999999',
      }),
    });
    const spoofRes = await switchDemoPersona(spoofReq);
    expect(spoofRes.status).toBe(400);

    // Switches to controlled Finder persona and sets HTTP-only cookie
    const okReq = new NextRequest('http://localhost:3000/api/demo/persona', {
      method: 'POST',
      body: JSON.stringify({ persona: 'finder' }),
    });
    const okRes = await switchDemoPersona(okReq);
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      is_demo: boolean;
      active_persona: string;
      persona: { full_name: string };
    };
    expect(body.is_demo).toBe(true);
    expect(body.active_persona).toBe('finder');
    expect(body.persona.full_name).toBe(DEMO_PERSONAS.finder.fullName);

    const cookie = okRes.cookies.get(DEMO_PERSONA_COOKIE);
    expect(cookie?.value).toBe('finder');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(false);
    expect(cookie?.sameSite).toBe('lax');
    expect(cookie?.path).toBe('/');

    // Production HTTPS requests (via x-forwarded-proto or https URL) must receive Secure cookie
    const proxiedHttpsReq = new NextRequest('http://localhost:3000/api/demo/persona', {
      method: 'POST',
      headers: { 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ persona: 'finder' }),
    });
    const proxiedHttpsRes = await switchDemoPersona(proxiedHttpsReq);
    expect(proxiedHttpsRes.status).toBe(200);
    expect(proxiedHttpsRes.cookies.get(DEMO_PERSONA_COOKIE)?.secure).toBe(true);

    const directHttpsReq = new NextRequest('https://fetchly.vercel.app/api/demo/persona', {
      method: 'POST',
      body: JSON.stringify({ persona: 'owner' }),
    });
    const directHttpsRes = await switchDemoPersona(directHttpsReq);
    expect(directHttpsRes.status).toBe(200);
    expect(directHttpsRes.cookies.get(DEMO_PERSONA_COOKIE)?.secure).toBe(true);
    expect(directHttpsRes.cookies.get(DEMO_PERSONA_COOKIE)?.httpOnly).toBe(true);

    // Plain HTTP request even under NODE_ENV=production does not set Secure flag
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const localProdHttpReq = new NextRequest('http://localhost:3000/api/demo/persona', {
        method: 'POST',
        body: JSON.stringify({ persona: 'finder' }),
      });
      const localProdHttpRes = await switchDemoPersona(localProdHttpReq);
      expect(localProdHttpRes.status).toBe(200);
      expect(localProdHttpRes.cookies.get(DEMO_PERSONA_COOKIE)?.secure).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }

    // GET returns active server-assigned persona
    mockCookieGet.mockReturnValue({ value: 'finder' });
    const getRes = await getDemoPersona();
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { active_persona: string };
    expect(getBody.active_persona).toBe('finder');
  });

  it('isolates demo identity from non-demo production auth mode', async () => {
    const authDemo = await requireApiAuth();
    expect(authDemo.errorResponse).toBeNull();
    expect(authDemo.isDemo).toBe(true);
    expect(authDemo.user?.id).toBe(DEMO_PERSONAS.owner.id);

    process.env.FETCHLY_DEMO_MODE = 'false';
    mockSsrGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const authProd = await requireApiAuth();
    expect(authProd.user).toBeNull();
    expect(authProd.errorResponse?.status).toBe(401);
  });

  it('prevents cross-persona found-item image access prior to verification and after cancellation', async () => {
    const setupFoundImage = (recoveryStatus: string | null) => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'profiles') {
          return { upsert: async () => ({ error: null }) };
        }
        if (table === 'items') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: foundItemId,
                    user_id: DEMO_PERSONAS.finder.id,
                    type: 'found',
                    image_path: `${DEMO_PERSONAS.finder.id}/found-photo.jpg`,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'matches') {
          return {
            select: () => ({
              eq: () => ({
                eq: async () => ({
                  data: recoveryStatus ? [{ id: matchId }] : [],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'recoveries') {
          return {
            select: () => ({
              in: () => ({
                eq: (_c: string, uid: string) => ({
                  in: (_s: string, allowed: string[]) => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data:
                          recoveryStatus &&
                          uid === DEMO_PERSONAS.owner.id &&
                          allowed.includes(recoveryStatus)
                            ? { id: 'rec-1', status: recoveryStatus }
                            : null,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      });
    };

    // Owner before verification -> 403 FORBIDDEN
    mockCookieGet.mockReturnValue({ value: 'owner' });
    setupFoundImage(null);
    const beforeVerify = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(beforeVerify.status).toBe(403);

    // Finder (uploader) -> 200 signed URL
    mockCookieGet.mockReturnValue({ value: 'finder' });
    const asFinder = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(asFinder.status).toBe(200);

    // Owner with active verified recovery -> 200 signed URL
    mockCookieGet.mockReturnValue({ value: 'owner' });
    setupFoundImage('initiated');
    const afterVerify = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(afterVerify.status).toBe(200);

    // Owner after recovery cancelled -> 403 FORBIDDEN
    setupFoundImage('cancelled');
    const afterCancel = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(afterCancel.status).toBe(403);
  });

  it('blocks one demo persona from deleting another persona item', async () => {
    mockCookieGet.mockReturnValue({ value: 'owner' });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return { upsert: async () => ({ error: null }) };
      }
      if (table === 'items') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: foundItemId,
                  user_id: DEMO_PERSONAS.finder.id,
                  status: 'open',
                  image_path: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const delRes = await deleteItem(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(delRes.status).toBe(403);
  });

  it('allows protected workspace pages and redirects /login and /register to /dashboard in Demo Mode', async () => {
    const dashRes = await updateSession(new NextRequest('http://localhost:3000/dashboard'));
    expect(dashRes.status).toBe(200);
    expect(dashRes.headers.get('location')).toBeNull();

    const loginRes = await updateSession(new NextRequest('http://localhost:3000/login'));
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get('location')).toBe('http://localhost:3000/dashboard');

    const regRes = await updateSession(new NextRequest('http://localhost:3000/register'));
    expect(regRes.status).toBe(307);
    expect(regRes.headers.get('location')).toBe('http://localhost:3000/dashboard');
  });
});
