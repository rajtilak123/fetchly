import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { UuidSchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid verification session ID.');
  }

  // Strictly selects public challenge fields only; verification_secrets is never queried
  const { data: session, error } = await supabase
    .from('verification_sessions')
    .select(
      'id, match_id, claimant_user_id, finder_user_id, status, attempts_used, max_attempts, questions, passed_count, created_at',
    )
    .eq('id', id)
    .maybeSingle();

  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load verification session.');
  }

  if (!session) {
    return apiError(404, 'NOT_FOUND', 'Verification session not found.');
  }

  if (session.claimant_user_id !== user.id && session.finder_user_id !== user.id) {
    return apiError(403, 'FORBIDDEN', 'You do not have access to this verification session.');
  }

  let recoveryId: string | null = null;
  if (session.status === 'passed') {
    const supabaseAdmin = createAdminClient();
    const { data: rec } = await supabaseAdmin
      .from('recoveries')
      .select('id')
      .eq('match_id', session.match_id)
      .maybeSingle();
    recoveryId = rec?.id ?? null;
  }

  return NextResponse.json(
    {
      verification_session: {
        id: session.id,
        match_id: session.match_id,
        status: session.status,
        attempts_used: session.attempts_used,
        max_attempts: session.max_attempts,
        questions: session.questions,
        passed_count: session.passed_count,
        is_claimant: session.claimant_user_id === user.id,
        recovery_id: recoveryId,
        created_at: session.created_at,
      },
    },
    { status: 200 },
  );
}
