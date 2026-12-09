import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { parseJsonBody } from '@/lib/http/request';
import { ProfileUpdateSchema } from '@/lib/validators/profile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const { supabase, user, isDemo, persona, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  // Fetch profile, user items, active recoveries, and unread notifications in one parallel wave
  const [
    profileResult,
    userItemsResult,
    activeRecoveriesResult,
    unreadNotificationsResult,
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, full_name, phone')
      .eq('id', user.id)
      .maybeSingle(),
    supabase
      .from('items')
      .select('id, type, status')
      .eq('user_id', user.id),
    supabase
      .from('recoveries')
      .select('id', { count: 'exact', head: true })
      .or(`owner_user_id.eq.${user.id},finder_user_id.eq.${user.id}`)
      .in('status', [
        'initiated',
        'handover_scheduled',
        'handover_confirmed_by_owner',
        'handover_confirmed_by_finder',
      ]),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_read', false),
  ]);

  if (profileResult.error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load profile.');
  }

  if (!profileResult.data) {
    return apiError(404, 'NOT_FOUND', 'User profile not found.');
  }

  const userItems = (userItemsResult.data ?? []) as Array<{
    id: string;
    type: string;
    status: string;
  }>;

  let openLost = 0;
  let openFound = 0;
  const userItemIds: string[] = [];
  for (const item of userItems) {
    userItemIds.push(item.id);
    if (item.status === 'open') {
      if (item.type === 'lost') openLost += 1;
      else if (item.type === 'found') openFound += 1;
    }
  }

  let pendingMatchesCount = 0;
  if (userItemIds.length > 0) {
    const inList = userItemIds.join(',');
    const pendingMatchesResult = await supabase
      .from('matches')
      .select('id', { count: 'exact', head: true })
      .in('status', ['suggested', 'verification_pending'])
      .or(`lost_item_id.in.(${inList}),found_item_id.in.(${inList})`);
    pendingMatchesCount = pendingMatchesResult.count ?? 0;
  }

  return NextResponse.json(
    {
      profile: profileResult.data,
      is_demo: isDemo,
      persona: persona
        ? {
            key: persona.key,
            full_name: persona.fullName,
            role_label: persona.roleLabel,
          }
        : null,
      counts: {
        open_lost: openLost,
        open_found: openFound,
        pending_matches: pendingMatchesCount,
        active_recoveries: activeRecoveriesResult.count ?? 0,
        unread_notifications: unreadNotificationsResult.count ?? 0,
      },
    },
    { status: 200 },
  );
}

export async function PATCH(request: NextRequest) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { data: payload, errorResponse: bodyError } = await parseJsonBody(
    request,
    ProfileUpdateSchema,
    'Invalid profile update payload.',
  );
  if (bodyError) return bodyError;

  const updates: { full_name?: string; phone?: string | null } = {};
  if (payload.full_name !== undefined) updates.full_name = payload.full_name;
  if (payload.phone !== undefined) updates.phone = payload.phone;

  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', user.id)
    .select('id, email, full_name, phone')
    .single();

  if (error || !data) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to update profile.');
  }

  return NextResponse.json({ profile: data }, { status: 200 });
}
