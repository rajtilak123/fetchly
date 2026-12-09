import { NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { data: recoveries, error } = await supabase
    .from('recoveries')
    .select(
      'id, match_id, verification_session_id, owner_user_id, finder_user_id, status, handover_location, handover_time, coordination_notes, owner_confirmed_at, finder_confirmed_at, completed_at, created_at, updated_at',
    )
    .or(`owner_user_id.eq.${user.id},finder_user_id.eq.${user.id}`)
    .order('created_at', { ascending: false });

  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load recoveries.');
  }

  const rows = recoveries ?? [];
  if (rows.length === 0) {
    return NextResponse.json({ recoveries: [] }, { status: 200 });
  }

  const supabaseAdmin = createAdminClient();
  const matchIds = rows.map((r) => r.match_id);
  const { data: matches } = await supabaseAdmin
    .from('matches')
    .select('id, lost_item_id, found_item_id')
    .in('id', matchIds);

  const itemIds = Array.from(
    new Set((matches ?? []).flatMap((m) => [m.lost_item_id, m.found_item_id])),
  );
  const { data: items } = await supabaseAdmin
    .from('items')
    .select('id, title, category, location_text')
    .in('id', itemIds);

  const matchMap = new Map((matches ?? []).map((m) => [m.id, m]));
  const itemMap = new Map((items ?? []).map((i) => [i.id, i]));

  const enriched = rows.map((r) => {
    const match = matchMap.get(r.match_id);
    const lostItem = match ? itemMap.get(match.lost_item_id) : null;
    const foundItem = match ? itemMap.get(match.found_item_id) : null;

    return {
      ...r,
      user_role: r.owner_user_id === user.id ? 'owner' : 'finder',
      item_title: foundItem?.title ?? lostItem?.title ?? 'Matched Item',
      item_category: foundItem?.category ?? lostItem?.category ?? 'other',
      found_item_id: match?.found_item_id ?? null,
    };
  });

  return NextResponse.json({ recoveries: enriched }, { status: 200 });
}
