import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { startVerification, VerificationFlowError } from '@/lib/agents/verification';
import { checkRateLimit } from '@/lib/rate-limit';
import { UuidSchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/**
 * Question generation / challenge initiation ONLY.
 * Does not evaluate answers; resumes an existing pending session without calling Gemini.
 */
export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`verify-start:${user.id}`, 5, 15 * 60 * 1000);
  if (!rate.allowed) {
    return apiError(
      429,
      'RATE_LIMITED',
      `Too many verification requests. Please retry in ${rate.retryAfterSeconds}s.`,
    );
  }

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid match ID.');
  }

  try {
    const result = await startVerification(id, user.id);
    return NextResponse.json(
      { verification_session: result.verification_session },
      { status: result.created ? 201 : 200 },
    );
  } catch (err) {
    if (err instanceof VerificationFlowError) {
      return apiError(err.status, err.code, err.message);
    }
    return apiError(500, 'INTERNAL_ERROR', 'Failed to start ownership verification.');
  }
}
