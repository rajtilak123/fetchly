import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { parseJsonBody, validateUuidParam } from '@/lib/http/request';
import { MarkNotificationReadSchema } from '@/lib/validators/recovery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const uuidError = validateUuidParam(id, 'notification');
  if (uuidError) return uuidError;

  const { errorResponse: bodyError } = await parseJsonBody(
    request,
    MarkNotificationReadSchema,
    'Payload must be { "is_read": true }.',
  );
  if (bodyError) return bodyError;

  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .eq('user_id', user.id)
    .select(
      'id, user_id, type, title, message, related_item_id, related_match_id, related_recovery_id, is_read, created_at',
    )
    .maybeSingle();

  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to update notification.');
  }

  if (!data) {
    return apiError(404, 'NOT_FOUND', 'Notification not found.');
  }

  return NextResponse.json({ notification: data }, { status: 200 });
}
