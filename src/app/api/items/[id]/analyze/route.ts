import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { runDetectiveEnrichment } from '@/lib/agents/detective';
import { validateUuidParam } from '@/lib/http/request';
import { checkRateLimit } from '@/lib/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`items-analyze:${user.id}`, 10, 10 * 60 * 1000);
  if (!rate.allowed) {
    return apiError(
      429,
      'RATE_LIMITED',
      `Too many analysis requests. Please retry in ${rate.retryAfterSeconds}s.`,
    );
  }

  const { id } = await context.params;
  const uuidError = validateUuidParam(id, 'item');
  if (uuidError) return uuidError;

  const supabaseAdmin = createAdminClient();
  const { data: item } = await supabaseAdmin
    .from('items')
    .select('id, user_id')
    .eq('id', id)
    .maybeSingle();

  if (!item) {
    return apiError(404, 'NOT_FOUND', 'Item not found.');
  }

  if (item.user_id !== user.id) {
    return apiError(403, 'FORBIDDEN', 'Only the item owner can trigger AI analysis.');
  }

  const result = await runDetectiveEnrichment(item.id, user.id);
  return NextResponse.json(result, { status: 200 });
}
