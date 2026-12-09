import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { IMAGE_ALLOWED_RECOVERY_STATUSES } from '@/lib/agents/recovery';
import { createAdminClient } from '@/lib/supabase/admin';
import { UuidSchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid match ID.');
  }

  const supabaseAdmin = createAdminClient();
  const { data: match, error } = await supabaseAdmin
    .from('matches')
    .select(
      'id, lost_item_id, found_item_id, deterministic_score, ai_semantic_rating, score_breakdown, explanation, status, created_at, updated_at',
    )
    .eq('id', id)
    .maybeSingle();

  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load match.');
  }

  if (!match) {
    return apiError(404, 'NOT_FOUND', 'Match not found.');
  }

  const [{ data: lostItem }, { data: foundItem }] = await Promise.all([
    supabaseAdmin
      .from('items')
      .select(
        'id, user_id, type, status, title, description, category, brand, primary_color, secondary_color, distinguishing_features, location_text, event_date, image_path',
      )
      .eq('id', match.lost_item_id)
      .maybeSingle(),
    supabaseAdmin
      .from('items')
      .select(
        'id, user_id, type, status, title, description, category, brand, primary_color, secondary_color, distinguishing_features, location_text, event_date, image_path',
      )
      .eq('id', match.found_item_id)
      .maybeSingle(),
  ]);

  if (!lostItem || !foundItem) {
    return apiError(404, 'NOT_FOUND', 'Matched items not found.');
  }

  const isLostOwner = lostItem.user_id === user.id;
  const isFinder = foundItem.user_id === user.id;
  if (!isLostOwner && !isFinder) {
    return apiError(403, 'FORBIDDEN', 'You are not a participant in this match.');
  }

  const [{ data: session }, { data: recovery }] = await Promise.all([
    supabaseAdmin
      .from('verification_sessions')
      .select('id, status, attempts_used, max_attempts')
      .eq('match_id', match.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('recoveries')
      .select('id, owner_user_id, status')
      .eq('match_id', match.id)
      .maybeSingle(),
  ]);

  const canViewFoundImage =
    Boolean(foundItem.image_path) &&
    (isFinder ||
      (match.status === 'verified' &&
        Boolean(recovery) &&
        recovery?.owner_user_id === user.id &&
        (IMAGE_ALLOWED_RECOVERY_STATUSES as readonly string[]).includes(recovery?.status ?? '')));

  return NextResponse.json(
    {
      match: {
        id: match.id,
        lost_item_id: match.lost_item_id,
        found_item_id: match.found_item_id,
        deterministic_score: Number(match.deterministic_score),
        ai_semantic_rating: match.ai_semantic_rating,
        score_breakdown: match.score_breakdown,
        explanation: match.explanation,
        status: match.status,
        is_verified_match: match.status === 'verified',
        user_role: isLostOwner ? 'owner' : 'finder',
        active_verification_id: session?.id ?? null,
        verification_session: session ?? null,
        recovery_id: recovery?.id ?? null,
        recovery_status: recovery?.status ?? null,
        lost_item: {
          ...lostItem,
          image_path: undefined,
          has_image: Boolean(lostItem.image_path),
          can_view_image: Boolean(lostItem.image_path),
        },
        found_item: {
          ...foundItem,
          image_path: undefined,
          has_image: Boolean(foundItem.image_path),
          can_view_image: canViewFoundImage,
        },
        created_at: match.created_at,
        updated_at: match.updated_at,
      },
    },
    { status: 200 },
  );
}
