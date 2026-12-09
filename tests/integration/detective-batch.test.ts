import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchableItem } from '@/lib/matching/scoring';

const mockFrom = vi.fn();
const mockDownload = vi.fn();
const mockGenerateStructured = vi.fn();

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockFrom,
    storage: {
      from: () => ({
        download: mockDownload,
      }),
    },
  })),
}));

vi.mock('@/lib/gemini/client', () => ({
  generateStructuredJson: (...args: unknown[]) => mockGenerateStructured(...args),
}));

import { runDetectiveEnrichment, runDeterministicMatching } from '@/lib/agents/detective';

describe('Detective batch matching & Gemini degradation edge cases', () => {
  const lostOwner = '11111111-1111-4111-8111-111111111111';
  const finderOwner = '22222222-2222-4222-8222-222222222222';
  const lostId = 'aaaa1111-1111-4111-8111-111111111111';

  const sourceItem: MatchableItem = {
    id: lostId,
    user_id: lostOwner,
    type: 'lost',
    status: 'open',
    title: 'Black Sony Wireless Earbuds Case',
    description: 'Matte black Sony wireless earbuds charging case with corner scratch.',
    category: 'electronics',
    brand: 'Sony',
    primary_color: 'black',
    secondary_color: 'silver',
    distinguishing_features: ['corner scratch', 'matte finish'],
    ai_attributes: null,
    location_text: 'Central Library 2nd Floor',
    event_date: '2026-12-08',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('batches new matches into one upsert, updates suggested matches concurrently, and skips verified/dismissed matches', async () => {
    const candidates: MatchableItem[] = [0, 1, 2, 3].map((idx) => ({
      ...sourceItem,
      id: `bbbb2222-2222-4222-8222-00000000000${idx}`,
      user_id: finderOwner,
      type: 'found',
    }));

    const matchUpsertCalls: unknown[][] = [];
    const matchUpdateIds: string[] = [];
    const notificationInserts: unknown[][] = [];

    mockFrom.mockImplementation((table: string) => {
      if (table === 'items') {
        const q = {
          select: () => q,
          eq: () => q,
          neq: () => q,
          order: () => q,
          gte: () => q,
          lte: () => q,
          limit: () => q,
          then: (resolve: (val: { data: MatchableItem[]; error: null }) => void) =>
            resolve({ data: candidates, error: null }),
          single: async () => {
            throw new Error('Should not re-fetch source item when MatchableItem is supplied');
          },
        };
        return q;
      }

      if (table === 'matches') {
        return {
          select: () => ({
            in: () => ({
              in: async () => ({
                data: [
                  // idx 0: already suggested -> should update
                  {
                    id: 'm-0',
                    lost_item_id: lostId,
                    found_item_id: candidates[0].id,
                    status: 'suggested',
                  },
                  // idx 1: already verified -> must be skipped
                  {
                    id: 'm-1',
                    lost_item_id: lostId,
                    found_item_id: candidates[1].id,
                    status: 'verified',
                  },
                  // idx 2 & 3: new -> must be batched into 1 upsert
                ],
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: (_col: string, id: string) => {
              matchUpdateIds.push(id);
              return {
                select: () => ({
                  single: async () => ({ data: { id }, error: null }),
                }),
              };
            },
          }),
          upsert: (rows: Array<{ lost_item_id: string; found_item_id: string }>) => {
            matchUpsertCalls.push(rows);
            return {
              select: async () => ({
                data: rows.map((r, i) => ({
                  id: `new-match-${i}`,
                  lost_item_id: r.lost_item_id,
                  found_item_id: r.found_item_id,
                })),
                error: null,
              }),
            };
          },
        };
      }

      if (table === 'notifications') {
        return {
          insert: async (rows: unknown[]) => {
            notificationInserts.push(rows);
            return { error: null };
          },
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await runDeterministicMatching(sourceItem);

    expect(matchUpsertCalls).toHaveLength(1);
    expect(matchUpsertCalls[0]).toHaveLength(2);
    expect(matchUpdateIds).toEqual(['m-0']);
    expect(result.matches_created).toBe(2);
    expect(result.qualifying_matches).toHaveLength(3);
    expect(notificationInserts).toHaveLength(1);
  });

  it('skips non-open items without querying candidates', async () => {
    const res = await runDeterministicMatching({ ...sourceItem, status: 'recovered' });
    expect(res).toEqual({ matches_created: 0, qualifying_matches: [] });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('gracefully tolerates image download failures and Stage 2 Gemini failures', async () => {
    mockDownload.mockResolvedValueOnce({ data: null, error: { message: 'storage timeout' } });
    mockGenerateStructured
      .mockResolvedValueOnce({
        category: 'electronics',
        brand: 'Sony',
        model: 'WF-1000XM5',
        primary_color: 'black',
        secondary_color: 'silver',
        material: 'plastic',
        distinguishing_features: ['corner scratch'],
        visible_text: 'SONY',
        condition: 'good',
        summary: 'Black Sony case',
        confidence: 0.9,
      })
      .mockRejectedValueOnce(new Error('Stage 2 rate limit'));

    const candidate: MatchableItem = {
      ...sourceItem,
      id: 'cccc3333-3333-4333-8333-333333333333',
      user_id: finderOwner,
      type: 'found',
    };

    let itemsSelectCalls = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'items') {
        const q = {
          select: () => {
            itemsSelectCalls += 1;
            return q;
          },
          update: () => ({ eq: async () => ({ error: null }) }),
          eq: () => q,
          neq: () => q,
          order: () => q,
          gte: () => q,
          lte: () => q,
          limit: () => q,
          single: async () => ({
            data: { ...sourceItem, image_path: `${lostOwner}/photo.png`, ai_status: 'pending' },
            error: null,
          }),
          then: (resolve: (val: { data: MatchableItem[]; error: null }) => void) =>
            resolve({ data: [candidate], error: null }),
        };
        return q;
      }

      if (table === 'matches') {
        return {
          select: () => ({
            in: () => ({
              in: async () => ({ data: [], error: null }),
            }),
          }),
          upsert: (rows: Array<{ lost_item_id: string; found_item_id: string }>) => ({
            select: async () => ({
              data: rows.map((r) => ({ id: 'm-new', ...r })),
              error: null,
            }),
          }),
        };
      }

      if (table === 'notifications') {
        return { insert: async () => ({ error: null }) };
      }

      return { update: () => ({ eq: async () => ({ error: null }) }) };
    });

    const out = await runDetectiveEnrichment(lostId, lostOwner);
    expect(out.item.ai_status).toBe('completed');
    expect(out.matches_created).toBe(1);
    expect(out.ai_error).toBeNull();
    // Only 2 items SELECT calls (source fetch in enrichment + candidate search; zero post-update refetch)
    expect(itemsSelectCalls).toBe(2);
  });
});
