import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { ProfileUpdateSchema } from '@/lib/validators/profile';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const { supabase, user, isDemo, persona, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { data: userItems } = await supabase
    .from('items')
    .select('id')
    .eq('user_id', user.id);

  const userItemIds = (userItems ?? []).map((item) => item.id);
  const inList = userItemIds.join(',');

  const [
    profileResult,
    openLostResult,
    openFoundResult,
    pendingMatchesResult,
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
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('type', 'lost')
      .eq('status', 'open'),
    supabase
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('type', 'found')
      .eq('status', 'open'),
    userItemIds.length === 0
      ? Promise.resolve({ count: 0, error: null })
      : supabase
          .from('matches')
          .select('id', { count: 'exact', head: true })
          .in('status', ['suggested', 'verification_pending'])
          .or(`lost_item_id.in.(${inList}),found_item_id.in.(${inList})`),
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
        open_lost: openLostResult.count ?? 0,
        open_found: openFoundResult.count ?? 0,
        pending_matches: pendingMatchesResult.count ?? 0,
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body.');
  }

  const parsed = ProfileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid profile update payload.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const updates: { full_name?: string; phone?: string | null } = {};
  if (parsed.data.full_name !== undefined) updates.full_name = parsed.data.full_name;
  if (parsed.data.phone !== undefined) updates.phone = parsed.data.phone;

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
