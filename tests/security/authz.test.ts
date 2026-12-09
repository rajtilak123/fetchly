import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockCreateSignedUrl = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockFrom,
    storage: {
      from: () => ({
        createSignedUrl: mockCreateSignedUrl,
      }),
    },
  })),
}));

import { GET as getItemImage } from '@/app/api/items/[id]/image/route';
import { GET as getMatches } from '@/app/api/matches/route';

describe('Authorization & found-image access security', () => {
  const finderId = '11111111-1111-4111-8111-111111111111';
  const verifiedOwnerId = '22222222-2222-4222-8222-222222222222';
  const strangerId = '33333333-3333-4333-8333-333333333333';
  const foundItemId = '44444444-4444-4444-8444-444444444444';
  const matchId = '55555555-5555-4555-8555-555555555555';

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FETCHLY_DEMO_MODE = 'false';
    mockCreateSignedUrl.mockResolvedValue({
      data: { signedUrl: 'https://example.supabase.co/signed/60s' },
      error: null,
    });
  });

  it('returns 401 UNAUTHORIZED when calling protected API routes without session', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const imgRes = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(imgRes.status).toBe(401);

    const matchRes = await getMatches(new NextRequest('http://localhost:3000/api/matches'));
    expect(matchRes.status).toBe(401);
  });

  it('enforces found-image authorization across finder, active/completed recovery, cancelled recovery, and stranger', async () => {
    const setupFoundImageMocks = (recoveryStatus: string | null, recoveryOwner = verifiedOwnerId) => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'items') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: foundItemId,
                    user_id: finderId,
                    type: 'found',
                    image_path: `${finderId}/photo.jpg`,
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
                  data: [{ id: matchId }],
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
                eq: (_col: string, uid: string) => ({
                  in: (_statusCol: string, allowedStatuses: string[]) => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data:
                          recoveryStatus &&
                          uid === recoveryOwner &&
                          allowedStatuses.includes(recoveryStatus)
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
        throw new Error(`Unexpected table ${table}`);
      });
    };

    // 1. Finder always retains access
    setupFoundImageMocks(null);
    mockGetUser.mockResolvedValue({ data: { user: { id: finderId } }, error: null });
    const finderRes = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(finderRes.status).toBe(200);
    expect(mockCreateSignedUrl).toHaveBeenCalledWith(`${finderId}/photo.jpg`, 60);

    // 2. Verified owner receives 60s signed URL across all permitted recovery statuses
    for (const allowedStatus of [
      'initiated',
      'handover_scheduled',
      'handover_confirmed_by_owner',
      'handover_confirmed_by_finder',
      'completed',
    ]) {
      vi.clearAllMocks();
      mockCreateSignedUrl.mockResolvedValue({
        data: { signedUrl: 'https://example.supabase.co/signed/60s' },
        error: null,
      });
      setupFoundImageMocks(allowedStatus, verifiedOwnerId);
      mockGetUser.mockResolvedValue({ data: { user: { id: verifiedOwnerId } }, error: null });
      const res = await getItemImage(
        new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
        { params: Promise.resolve({ id: foundItemId }) },
      );
      expect(res.status).toBe(200);
    }

    // 3. Cancelled recovery strictly denies access without calling createSignedUrl
    vi.clearAllMocks();
    setupFoundImageMocks('cancelled', verifiedOwnerId);
    mockGetUser.mockResolvedValue({ data: { user: { id: verifiedOwnerId } }, error: null });
    const cancelledRes = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(cancelledRes.status).toBe(403);
    expect(mockCreateSignedUrl).not.toHaveBeenCalled();

    // 4. Unverified claimant receives 403 without calling createSignedUrl
    vi.clearAllMocks();
    setupFoundImageMocks('initiated', verifiedOwnerId);
    mockGetUser.mockResolvedValue({ data: { user: { id: strangerId } }, error: null });
    const strangerRes = await getItemImage(
      new NextRequest(`http://localhost:3000/api/items/${foundItemId}/image`),
      { params: Promise.resolve({ id: foundItemId }) },
    );
    expect(strangerRes.status).toBe(403);
    expect(mockCreateSignedUrl).not.toHaveBeenCalled();
  });
});
