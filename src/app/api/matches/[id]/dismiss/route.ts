import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { UuidSchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid match ID.');
  }

  const supabaseAdmin = createAdminClient();
  const { data: match } = await supabaseAdmin
    .from('matches')
    .select('id, lost_item_id, found_item_id, status')
    .eq('id', id)
    .maybeSingle();

  if (!match) {
    return apiError(404, 'NOT_FOUND', 'Match not found.');
  }

  const { data: ownedItems } = await supabaseAdmin
    .from('items')
    .select('id')
    .in('id', [match.lost_item_id, match.found_item_id])
    .eq('user_id', user.id);

  if (!ownedItems || ownedItems.length === 0) {
    return apiError(403, 'FORBIDDEN', 'Only match participants can dismiss this match.');
  }

  if (match.status === 'verified') {
    return apiError(409, 'CONFLICT', 'Cannot dismiss a verified match.');
  }

  if (match.status === 'rejected') {
    return apiError(409, 'CONFLICT', 'Match is already rejected.');
  }

  // Uses user's RLS-scoped client (enforcing column-level GRANT UPDATE (status))
  const { data: updated, error } = await supabase
    .from('matches')
    .update({ status: 'dismissed' })
    .eq('id', match.id)
    .select('id, status')
    .maybeSingle();

  if (error || !updated) {
    return apiError(409, 'CONFLICT', 'Match could not be dismissed.');
  }

  return NextResponse.json(updated, { status: 200 });
}
