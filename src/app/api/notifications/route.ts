import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { ListNotificationsQuerySchema } from '@/lib/validators/recovery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = ListNotificationsQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid query parameters.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const { unreadOnly, limit } = parsed.data;

  let listQuery = supabase
    .from('notifications')
    .select(
      'id, user_id, type, title, message, related_item_id, related_match_id, related_recovery_id, is_read, created_at',
    )
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (unreadOnly === 'true') {
    listQuery = listQuery.eq('is_read', false);
  }

  const [listResult, unreadCountResult] = await Promise.all([
    listQuery,
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_read', false),
  ]);

  if (listResult.error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load notifications.');
  }

  return NextResponse.json(
    {
      notifications: listResult.data ?? [],
      unread_count: unreadCountResult.count ?? 0,
    },
    { status: 200 },
  );
}
