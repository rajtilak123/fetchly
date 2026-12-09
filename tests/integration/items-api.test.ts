import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRateLimitsForTest } from '@/lib/rate-limit';

const mockGetUser = vi.fn();
const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockGenerateStructured = vi.fn();
const mockRunMatching = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    rpc: mockRpc,
    from: mockFrom,
    storage: {
      from: () => ({
        download: async () => ({ data: null, error: null }),
      }),
    },
  })),
}));

vi.mock('@/lib/gemini/client', () => ({
  AiUnavailableError: class extends Error {},
  generateStructuredJson: (...args: unknown[]) => mockGenerateStructured(...args),
}));

vi.mock('@/lib/agents/detective', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agents/detective')>();
  return {
    ...actual,
    runDeterministicMatching: (...args: unknown[]) => {
      mockRunMatching(...args);
      return Promise.resolve({ matches_created: 1, qualifying_matches: [] });
    },
  };
});

import { POST as createItem } from '@/app/api/items/route';
import { POST as analyzeItem } from '@/app/api/items/[id]/analyze/route';

describe('/api/items decoupled creation & atomic integrity', () => {
  const userId = '2a1b3c4d-1111-4222-8333-444455556666';

  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitsForTest();
    process.env.FETCHLY_DEMO_MODE = 'false';
    process.env.DATA_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
  });

  it('rejects found item missing private_notes with 400 VALIDATION_ERROR', async () => {
    const req = new NextRequest('http://localhost:3000/api/items', {
      method: 'POST',
      body: JSON.stringify({
        type: 'found',
        title: 'Brown Wallet',
        description: 'Found a brown leather wallet at the station.',
        category: 'wallet_bag',
        location_text: 'Central Station',
        event_date: '2026-12-08',
      }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await createItem(req);
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('creates found item atomically with zero Gemini calls and returns ai_status=pending', async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          id: 'b7c210e4-6a1f-4d23-9e81-112233445566',
          user_id: userId,
          type: 'found',
          status: 'open',
          title: 'Brown Wallet',
          description: 'Found a brown leather wallet at the station.',
          category: 'wallet_bag',
          brand: null,
          primary_color: 'brown',
          secondary_color: null,
          distinguishing_features: [],
          ai_attributes: {},
          ai_status: 'pending',
          location_text: 'Central Station',
          event_date: '2026-12-08',
          image_path: null,
          has_private_notes: true,
          created_at: '2026-12-08T12:00:00Z',
        },
      ],
      error: null,
    });

    const req = new NextRequest('http://localhost:3000/api/items', {
      method: 'POST',
      body: JSON.stringify({
        type: 'found',
        title: 'Brown Wallet',
        description: 'Found a brown leather wallet at the station.',
        category: 'wallet_bag',
        primary_color: 'brown',
        location_text: 'Central Station',
        event_date: '2026-12-08',
        private_notes: 'Transit card and blue gym tag inside zip pocket.',
      }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await createItem(req);
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      item: { ai_status: string; has_private_notes: boolean };
      matches_created: number;
    };
    expect(body.item.ai_status).toBe('pending');
    expect(body.item.has_private_notes).toBe(true);
    expect(body.matches_created).toBe(1);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it('returns 500 when atomic create_item_with_private_details RPC fails', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'constraint violation' } });

    const req = new NextRequest('http://localhost:3000/api/items', {
      method: 'POST',
      body: JSON.stringify({
        type: 'found',
        title: 'Brown Wallet',
        description: 'Found a brown leather wallet at the station.',
        category: 'wallet_bag',
        location_text: 'Central Station',
        event_date: '2026-12-08',
        private_notes: 'Transit card and blue gym tag inside zip pocket.',
      }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await createItem(req);
    expect(res.status).toBe(500);
  });

  it('POST /api/items/[id]/analyze degrades cleanly to ai_status=failed on Gemini error', async () => {
    const itemId = 'b7c210e4-6a1f-4d23-9e81-112233445566';
    mockGenerateStructured.mockRejectedValueOnce(new Error('Gemini timeout'));

    mockFrom.mockImplementation(() => {
      const chain = {
        eq: () => chain,
        neq: () => chain,
        order: () => chain,
        limit: () => chain,
        gte: () => chain,
        lte: () => chain,
        maybeSingle: async () => ({ data: { id: itemId, user_id: userId }, error: null }),
        single: async () => ({
          data: {
            id: itemId,
            user_id: userId,
            type: 'lost',
            status: 'open',
            title: 'Sony Earbuds',
            description: 'Lost earbuds.',
            category: 'electronics',
            brand: null,
            primary_color: null,
            secondary_color: null,
            distinguishing_features: [],
            ai_attributes: {},
            ai_status: 'failed',
            location_text: 'Library',
            event_date: '2026-12-08',
          },
          error: null,
        }),
        then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
          resolve({ data: [], error: null }),
      };

      return {
        select: () => chain,
        update: () => ({
          eq: async () => ({ error: null }),
        }),
      };
    });

    const req = new NextRequest(`http://localhost:3000/api/items/${itemId}/analyze`, {
      method: 'POST',
    });
    const res = await analyzeItem(req, { params: Promise.resolve({ id: itemId }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { item: { ai_status: string }; ai_error: string | null };
    expect(body.item.ai_status).toBe('failed');
    expect(body.ai_error).toBeTruthy();
  });
});
