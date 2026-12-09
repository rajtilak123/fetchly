import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import {
  submitVerificationAnswers,
  VerificationFlowError,
} from '@/lib/agents/verification';
import { parseJsonBody, validateUuidParam } from '@/lib/http/request';
import { checkRateLimit } from '@/lib/rate-limit';
import { SubmitVerificationSchema } from '@/lib/validators/verification';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Deterministic answer submission ONLY.
 * Executes zero Gemini calls; enforces concurrency-safe attempt leasing and 2/3 scrypt check.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`verify-submit:${user.id}`, 10, 15 * 60 * 1000);
  if (!rate.allowed) {
    return apiError(
      429,
      'RATE_LIMITED',
      `Too many verification attempts. Please retry in ${rate.retryAfterSeconds}s.`,
    );
  }

  const { id } = await context.params;
  const uuidError = validateUuidParam(id, 'verification session');
  if (uuidError) return uuidError;

  const { data: payload, errorResponse: bodyError } = await parseJsonBody(
    request,
    SubmitVerificationSchema,
    'Invalid verification answer payload.',
  );
  if (bodyError) return bodyError;

  try {
    const result = await submitVerificationAnswers(id, user.id, payload);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof VerificationFlowError) {
      return apiError(err.status, err.code, err.message);
    }
    return apiError(500, 'INTERNAL_ERROR', 'Failed to validate verification answers.');
  }
}
