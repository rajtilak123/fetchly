import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();
const mockExchangeCodeForSession = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
      exchangeCodeForSession: mockExchangeCodeForSession,
    },
    from: mockFrom,
  })),
}));

import { GET as getMe, PATCH as patchMe } from '@/app/api/me/route';
import { GET as getAuthCallback } from '@/app/auth/callback/route';

describe('/api/me and /auth/callback integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FETCHLY_DEMO_MODE = 'false';
  });

  it('GET /api/me returns 401 UNAUTHORIZED when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const response = await getMe();
    expect(response.status).toBe(401);

    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /api/me returns 200 OK with profile and counts when authenticated', async () => {
    const userId = '2a1b3c4d-1111-4222-8333-444455556666';
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });

    const makeCountBuilder = (count: number) => {
      const builder = {
        eq: vi.fn(() => builder),
        in: vi.fn(() => builder),
        or: vi.fn(() => builder),
        then: (resolve: (val: { count: number; error: null }) => void) =>
          resolve({ count, error: null }),
      };
      return builder;
    };

    let itemsCall = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: userId,
                  email: 'maya@example.com',
                  full_name: 'Maya Sharma',
                  phone: null,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'items') {
        itemsCall += 1;
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { id: 'item-1', type: 'lost', status: 'open' },
                { id: 'item-2', type: 'lost', status: 'open' },
                { id: 'item-3', type: 'found', status: 'open' },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'matches') {
        return { select: () => makeCountBuilder(3) };
      }
      if (table === 'recoveries') {
        return { select: () => makeCountBuilder(1) };
      }
      if (table === 'notifications') {
        return { select: () => makeCountBuilder(4) };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const response = await getMe();
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      profile: { id: string; full_name: string };
      counts: Record<string, number>;
    };
    expect(body.profile.id).toBe(userId);
    expect(body.profile.full_name).toBe('Maya Sharma');
    expect(itemsCall).toBe(1);
    expect(body.counts).toEqual({
      open_lost: 2,
      open_found: 1,
      pending_matches: 3,
      active_recoveries: 1,
      unread_notifications: 4,
    });
  });

  it('PATCH /api/me validates input and updates profile for authenticated user', async () => {
    const userId = '2a1b3c4d-1111-4222-8333-444455556666';
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });

    const invalidReq = new NextRequest('http://localhost:3000/api/me', {
      method: 'PATCH',
      body: JSON.stringify({ full_name: 'A' }),
      headers: { 'content-type': 'application/json' },
    });
    const invalidRes = await patchMe(invalidReq);
    expect(invalidRes.status).toBe(400);

    mockFrom.mockImplementation(() => ({
      update: () => ({
        eq: () => ({
          select: () => ({
            single: async () => ({
              data: {
                id: userId,
                email: 'maya@example.com',
                full_name: 'Maya S.',
                phone: '+91-9876543210',
              },
              error: null,
            }),
          }),
        }),
      }),
    }));

    const validReq = new NextRequest('http://localhost:3000/api/me', {
      method: 'PATCH',
      body: JSON.stringify({ full_name: 'Maya S.', phone: '+91-9876543210' }),
      headers: { 'content-type': 'application/json' },
    });
    const validRes = await patchMe(validReq);
    expect(validRes.status).toBe(200);
    const validBody = (await validRes.json()) as { profile: { full_name: string; phone: string } };
    expect(validBody.profile.full_name).toBe('Maya S.');
    expect(validBody.profile.phone).toBe('+91-9876543210');
  });

  it('GET /auth/callback exchanges code and prevents open redirects', async () => {
    mockExchangeCodeForSession.mockResolvedValue({ error: null });

    const req = new NextRequest(
      'http://localhost:3000/auth/callback?code=valid-code&next=https://evil.example',
    );
    const res = await getAuthCallback(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/dashboard');
  });
});
