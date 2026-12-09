import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashAcceptedAnswers } from '@/lib/crypto/verification-hash';
import { clearRateLimitsForTest } from '@/lib/rate-limit';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockGenerateStructured = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

vi.mock('@/lib/gemini/client', () => ({
  AiUnavailableError: class extends Error {},
  generateStructuredJson: (...args: unknown[]) => mockGenerateStructured(...args),
}));

import { POST as startVerify } from '@/app/api/matches/[id]/verify/route';
import { GET as getVerification } from '@/app/api/verifications/[id]/route';
import { POST as submitAnswers } from '@/app/api/verifications/[id]/submit/route';

describe('Verification API separation, concurrency & secret isolation', () => {
  const ownerId = '2a1b3c4d-1111-4222-8333-444455556666';
  const finderId = '3b2c4d5e-1111-4222-8333-444455557777';
  const matchId = 'm1a2b3c4-0000-4000-8000-000000000001'.replace('m', 'a');
  const sessionId = 'e1112222-3333-4444-8555-666677778888';

  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitsForTest();
    process.env.FETCHLY_DEMO_MODE = 'false';
    mockGetUser.mockResolvedValue({ data: { user: { id: ownerId } }, error: null });
  });

  it('POST /api/matches/[id]/verify resumes existing pending session without calling Gemini', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'matches') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: matchId,
                  lost_item_id: '11111111-1111-4111-8111-111111111111',
                  found_item_id: '22222222-2222-4222-8222-222222222222',
                  status: 'verification_pending',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'items') {
        return {
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({
                data:
                  id === '11111111-1111-4111-8111-111111111111'
                    ? { id, user_id: ownerId, title: 'Earbuds', category: 'electronics' }
                    : { id, user_id: finderId, title: 'Earbuds', category: 'electronics' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'verification_sessions') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({
                  data: [
                    {
                      id: sessionId,
                      match_id: matchId,
                      status: 'pending',
                      attempts_used: 1,
                      max_attempts: 3,
                      questions: [{ id: 'q1', prompt: 'Sticker?', format_hint: '1 word' }],
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const req = new NextRequest(`http://localhost:3000/api/matches/${matchId}/verify`, {
      method: 'POST',
    });
    const res = await startVerify(req, { params: Promise.resolve({ id: matchId }) });
    expect(res.status).toBe(200);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it('POST /api/verifications/[id]/submit verifies answers deterministically with zero Gemini calls', async () => {
    const q1 = hashAcceptedAnswers(['corgi']);
    const q2 = hashAcceptedAnswers(['blue']);
    const q3 = hashAcceptedAnswers(['7x9']);

    mockFrom.mockImplementation((table: string) => {
      if (table === 'verification_sessions') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: sessionId, claimant_user_id: ownerId },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'verification_secrets') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  answer_hashes: [
                    { question_id: 'q1', ...q1 },
                    { question_id: 'q2', ...q2 },
                    { question_id: 'q3', ...q3 },
                  ],
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'notifications') {
        return { insert: async () => ({ error: null }) };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    mockRpc
      .mockResolvedValueOnce({
        data: [
          {
            id: sessionId,
            match_id: matchId,
            finder_user_id: finderId,
            attempts_used: 1,
            max_attempts: 3,
            attempt_lock_token: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [
          {
            status: 'passed',
            passed: true,
            passed_count: 2,
            attempts_used: 1,
            max_attempts: 3,
            recovery_id: '99999999-1111-4111-8111-111111111111',
            recovery_created: true,
            conflict: false,
          },
        ],
        error: null,
      });

    const req = new NextRequest(`http://localhost:3000/api/verifications/${sessionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        answers: [
          { question_id: 'q1', answer: 'CORGI!' },
          { question_id: 'q2', answer: 'blue' },
          { question_id: 'q3', answer: 'wrong' },
        ],
      }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await submitAnswers(req, { params: Promise.resolve({ id: sessionId }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { passed: boolean; passed_count: number; recovery_id: string };
    expect(body.passed).toBe(true);
    expect(body.passed_count).toBe(2);
    expect(body.recovery_id).toBe('99999999-1111-4111-8111-111111111111');
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it('returns 409 CONFLICT when concurrent or locked claim_verification_attempt returns 0 rows', async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: sessionId, claimant_user_id: ownerId },
            error: null,
          }),
        }),
      }),
    }));
    mockRpc.mockResolvedValueOnce({ data: [], error: null });

    const req = new NextRequest(`http://localhost:3000/api/verifications/${sessionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        answers: [
          { question_id: 'q1', answer: 'a' },
          { question_id: 'q2', answer: 'b' },
          { question_id: 'q3', answer: 'c' },
        ],
      }),
      headers: { 'content-type': 'application/json' },
    });

    const res = await submitAnswers(req, { params: Promise.resolve({ id: sessionId }) });
    expect(res.status).toBe(409);
  });

  it('GET /api/verifications/[id] never exposes answer_hashes, salt, or private_notes', async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: sessionId,
              match_id: matchId,
              claimant_user_id: ownerId,
              finder_user_id: finderId,
              status: 'pending',
              attempts_used: 0,
              max_attempts: 3,
              questions: [{ id: 'q1', prompt: 'Sticker?', format_hint: '1 word' }],
              passed_count: null,
              created_at: '2026-12-08T12:00:00Z',
            },
            error: null,
          }),
        }),
      }),
    }));

    const req = new NextRequest(`http://localhost:3000/api/verifications/${sessionId}`);
    const res = await getVerification(req, { params: Promise.resolve({ id: sessionId }) });
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain('answer_hashes');
    expect(raw).not.toContain('salt');
    expect(raw).not.toContain('private_notes');
  });
});
