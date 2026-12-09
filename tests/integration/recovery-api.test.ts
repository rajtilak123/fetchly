import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

import { GET as getRecovery, PATCH as patchRecovery } from '@/app/api/recoveries/[id]/route';

describe('Recovery workflow & counterpart privacy', () => {
  const ownerId = '2a1b3c4d-1111-4222-8333-444455556666';
  const finderId = '3b2c4d5e-1111-4222-8333-444455557777';
  const recoveryId = '99999999-1111-4111-8111-111111111111';
  const matchId = 'a1a2b3c4-0000-4000-8000-000000000001';

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FETCHLY_DEMO_MODE = 'false';
    mockGetUser.mockResolvedValue({ data: { user: { id: ownerId } }, error: null });
  });

  it('reveals counterpart email/phone during active recovery and withholds them when completed/cancelled', async () => {
    const setupRecovery = (status: string) => {
      mockFrom.mockImplementation((table: string) => {
        if (table === 'recoveries') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: recoveryId,
                    match_id: matchId,
                    owner_user_id: ownerId,
                    finder_user_id: finderId,
                    status,
                    handover_location: 'Library Desk',
                    handover_time: '2026-12-09T17:00:00Z',
                    coordination_notes: null,
                    owner_confirmed_at: null,
                    finder_confirmed_at: null,
                    completed_at: null,
                    created_at: '2026-12-08T12:00:00Z',
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'profiles') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    full_name: 'Aarav Patel',
                    email: 'aarav@example.com',
                    phone: '+91-9123456780',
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
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      });
    };

    setupRecovery('handover_scheduled');
    const activeRes = await getRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${recoveryId}`),
      { params: Promise.resolve({ id: recoveryId }) },
    );
    expect(activeRes.status).toBe(200);
    const activeBody = (await activeRes.json()) as {
      counterpart: { full_name: string; email: string | null; phone: string | null };
    };
    expect(activeBody.counterpart.email).toBe('aarav@example.com');
    expect(activeBody.counterpart.phone).toBe('+91-9123456780');

    setupRecovery('cancelled');
    const cancelledRes = await getRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${recoveryId}`),
      { params: Promise.resolve({ id: recoveryId }) },
    );
    expect(cancelledRes.status).toBe(200);
    const cancelledBody = (await cancelledRes.json()) as {
      counterpart: { full_name: string; email: string | null; phone: string | null };
    };
    expect(cancelledBody.counterpart.email).toBeNull();
    expect(cancelledBody.counterpart.phone).toBeNull();
  });

  it('transitions to completed and marks both items recovered on second confirmation', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: finderId } }, error: null });

    const itemStatusUpdates: string[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === 'recoveries') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: recoveryId,
                  match_id: matchId,
                  owner_user_id: ownerId,
                  finder_user_id: finderId,
                  status: 'handover_confirmed_by_owner',
                  owner_confirmed_at: '2026-12-09T16:55:00Z',
                  finder_confirmed_at: null,
                },
                error: null,
              }),
            }),
          }),
          update: (vals: { status: string }) => ({
            eq: () => ({
              select: () => ({
                single: async () => ({
                  data: { id: recoveryId, status: vals.status },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'matches') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: matchId,
                  lost_item_id: '11111111-1111-4111-8111-111111111111',
                  found_item_id: '22222222-2222-4222-8222-222222222222',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'items') {
        return {
          update: (vals: { status: string }) => ({
            in: async () => {
              itemStatusUpdates.push(vals.status);
              return { error: null };
            },
          }),
        };
      }
      if (table === 'notifications') {
        return { insert: async () => ({ error: null }) };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const req = new NextRequest(`http://localhost:3000/api/recoveries/${recoveryId}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'confirm_handover' }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await patchRecovery(req, { params: Promise.resolve({ id: recoveryId }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { recovery: { status: string } };
    expect(body.recovery.status).toBe('completed');
    expect(itemStatusUpdates).toEqual(['recovered']);
  });
});
