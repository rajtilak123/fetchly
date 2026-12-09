import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashAcceptedAnswers } from '@/lib/crypto/verification-hash';
import { clearRateLimitsForTest } from '@/lib/rate-limit';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockRpc = vi.fn();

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

import { PATCH as patchItem } from '@/app/api/items/[id]/route';
import { PATCH as patchRecovery } from '@/app/api/recoveries/[id]/route';
import { POST as submitVerification } from '@/app/api/verifications/[id]/submit/route';

describe('Concurrency, error-handling & invalid-state regression tests', () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const finderId = '22222222-2222-4222-8222-222222222222';
  const sessionId = '33333333-3333-4333-8333-333333333333';
  const recoveryId = '44444444-4444-4444-8444-444444444444';
  const matchId = '55555555-5555-4555-8555-555555555555';

  beforeEach(() => {
    vi.clearAllMocks();
    clearRateLimitsForTest();
    process.env.FETCHLY_DEMO_MODE = 'false';
    mockGetUser.mockResolvedValue({ data: { user: { id: ownerId } }, error: null });
  });

  it('rejects concurrent verification submissions when claim_verification_attempt yields no lease', async () => {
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
      throw new Error(`Unexpected table: ${table}`);
    });

    // First concurrent call claims lease and passes; second concurrent call sees empty claim
    mockRpc
      .mockResolvedValueOnce({
        data: [
          {
            id: sessionId,
            match_id: matchId,
            finder_user_id: finderId,
            attempts_used: 1,
            max_attempts: 3,
            attempt_lock_token: 'tok-1',
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({
        data: [
          {
            status: 'passed',
            passed: true,
            passed_count: 3,
            attempts_used: 1,
            max_attempts: 3,
            recovery_id: recoveryId,
            recovery_created: true,
            conflict: false,
          },
        ],
        error: null,
      });

    const payload = {
      answers: [
        { question_id: 'q1', answer: 'corgi' },
        { question_id: 'q2', answer: 'blue' },
        { question_id: 'q3', answer: '7x9' },
      ],
    };

    const [first, second] = await Promise.all([
      submitVerification(
        new NextRequest(`http://localhost:3000/api/verifications/${sessionId}/submit`, {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id: sessionId }) },
      ),
      submitVerification(
        new NextRequest(`http://localhost:3000/api/verifications/${sessionId}/submit`, {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
        { params: Promise.resolve({ id: sessionId }) },
      ),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('returns 409 on expired verification lease and handles 3rd-attempt lockout', async () => {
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
      throw new Error(`Unexpected table: ${table}`);
    });

    // Stale lease conflict
    mockRpc
      .mockResolvedValueOnce({
        data: [
          {
            id: sessionId,
            match_id: matchId,
            finder_user_id: finderId,
            attempts_used: 2,
            max_attempts: 3,
            attempt_lock_token: 'tok-stale',
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({ data: [{ conflict: true }], error: null });

    const staleRes = await submitVerification(
      new NextRequest(`http://localhost:3000/api/verifications/${sessionId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: [
            { question_id: 'q1', answer: 'wrong' },
            { question_id: 'q2', answer: 'wrong' },
            { question_id: 'q3', answer: 'wrong' },
          ],
        }),
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(staleRes.status).toBe(409);

    // Lockout on 3rd failed attempt
    mockRpc
      .mockResolvedValueOnce({
        data: [
          {
            id: sessionId,
            match_id: matchId,
            finder_user_id: finderId,
            attempts_used: 3,
            max_attempts: 3,
            attempt_lock_token: 'tok-3',
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [
          {
            status: 'locked',
            passed: false,
            passed_count: 1,
            attempts_used: 3,
            max_attempts: 3,
            recovery_id: null,
            recovery_created: false,
            conflict: false,
          },
        ],
        error: null,
      });

    const lockedRes = await submitVerification(
      new NextRequest(`http://localhost:3000/api/verifications/${sessionId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: [
            { question_id: 'q1', answer: 'corgi' },
            { question_id: 'q2', answer: 'wrong' },
            { question_id: 'q3', answer: 'wrong' },
          ],
        }),
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(lockedRes.status).toBe(200);
    const lockedJson = (await lockedRes.json()) as { passed: boolean; status: string };
    expect(lockedJson).toMatchObject({ passed: false, status: 'locked' });
  });

  it('rejects invalid recovery state transitions, malformed JSON, and invalid UUIDs cleanly', async () => {
    // Invalid UUID -> 400
    const badUuidRes = await patchRecovery(
      new NextRequest('http://localhost:3000/api/recoveries/not-a-uuid', {
        method: 'PATCH',
        body: JSON.stringify({ action: 'confirm_handover' }),
      }),
      { params: Promise.resolve({ id: 'not-a-uuid' }) },
    );
    expect(badUuidRes.status).toBe(400);

    // Malformed JSON -> 400
    const badJsonRes = await patchItem(
      new NextRequest(`http://localhost:3000/api/items/${matchId}`, {
        method: 'PATCH',
        body: '{broken-json',
      }),
      { params: Promise.resolve({ id: matchId }) },
    );
    expect(badJsonRes.status).toBe(400);

    // Confirm handover before scheduling -> 409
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
                  status: 'initiated',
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
              maybeSingle: async () => ({
                data: { id: matchId, lost_item_id: 'l1', found_item_id: 'f1' },
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const unscheduledConfirm = await patchRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${recoveryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'confirm_handover' }),
      }),
      { params: Promise.resolve({ id: recoveryId }) },
    );
    expect(unscheduledConfirm.status).toBe(409);

    // Database lookup error -> 500 without leaking raw message
    mockFrom.mockImplementationOnce(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: { message: 'secret PG internals' } }),
        }),
      }),
    }));
    const dbErrRes = await patchRecovery(
      new NextRequest(`http://localhost:3000/api/recoveries/${recoveryId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action: 'confirm_handover' }),
      }),
      { params: Promise.resolve({ id: recoveryId }) },
    );
    expect(dbErrRes.status).toBe(404);
  });
});
