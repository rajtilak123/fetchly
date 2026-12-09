import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { IMAGE_ALLOWED_RECOVERY_STATUSES } from '@/lib/agents/recovery';
import { createAdminClient } from '@/lib/supabase/admin';
import { ListMatchesQuerySchema } from '@/lib/validators/recovery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = ListMatchesQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid query parameters.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const supabaseAdmin = createAdminClient();
  const { data: myItems } = await supabaseAdmin
    .from('items')
    .select('id, type')
    .eq('user_id', user.id);

  const myItemIds = (myItems ?? []).map((i) => i.id);
  if (myItemIds.length === 0) {
    return NextResponse.json({ matches: [] }, { status: 200 });
  }

  const { itemId, status } = parsed.data;
  if (itemId && !myItemIds.includes(itemId)) {
    return apiError(403, 'FORBIDDEN', 'You can only list matches for your own items.');
  }

  let matchQuery = supabaseAdmin
    .from('matches')
    .select(
      'id, lost_item_id, found_item_id, deterministic_score, ai_semantic_rating, score_breakdown, explanation, status, created_at, updated_at',
    )
    .order('deterministic_score', { ascending: false });

  if (itemId) {
    matchQuery = matchQuery.or(`lost_item_id.eq.${itemId},found_item_id.eq.${itemId}`);
  } else {
    const idList = myItemIds.join(',');
    matchQuery = matchQuery.or(`lost_item_id.in.(${idList}),found_item_id.in.(${idList})`);
  }

  if (status) {
    matchQuery = matchQuery.eq('status', status);
  }

  const { data: matches, error } = await matchQuery;
  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load matches.');
  }

  const matchRows = matches ?? [];
  if (matchRows.length === 0) {
    return NextResponse.json({ matches: [] }, { status: 200 });
  }

  const allItemIds = Array.from(
    new Set(matchRows.flatMap((m) => [m.lost_item_id, m.found_item_id])),
  );
  const matchIds = matchRows.map((m) => m.id);

  const [{ data: itemsData }, { data: recoveriesData }, { data: sessionsData }] =
    await Promise.all([
      supabaseAdmin
        .from('items')
        .select(
          'id, user_id, type, status, title, category, brand, primary_color, location_text, event_date, image_path',
        )
        .in('id', allItemIds),
      supabaseAdmin
        .from('recoveries')
        .select('id, match_id, owner_user_id, status')
        .in('match_id', matchIds),
      supabaseAdmin
        .from('verification_sessions')
        .select('id, match_id, claimant_user_id, status')
        .in('match_id', matchIds)
        .order('created_at', { ascending: false }),
    ]);

  const itemMap = new Map((itemsData ?? []).map((i) => [i.id, i]));
  const recoveryByMatch = new Map((recoveriesData ?? []).map((r) => [r.match_id, r]));
  const sessionByMatch = new Map<string, { id: string; status: string }>();
  for (const s of sessionsData ?? []) {
    if (!sessionByMatch.has(s.match_id)) {
      sessionByMatch.set(s.match_id, { id: s.id, status: s.status });
    }
  }

  const enriched = matchRows.map((m) => {
    const lostItem = itemMap.get(m.lost_item_id);
    const foundItem = itemMap.get(m.found_item_id);
    const userIsLostOwner = lostItem?.user_id === user.id;
    const counterpart = userIsLostOwner ? foundItem : lostItem;
    const recovery = recoveryByMatch.get(m.id);
    const activeSession = sessionByMatch.get(m.id);

    let canViewImage = false;
    if (counterpart?.image_path) {
      if (counterpart.user_id === user.id || counterpart.type === 'lost') {
        canViewImage = true;
      } else if (
        counterpart.type === 'found' &&
        m.status === 'verified' &&
        recovery &&
        recovery.owner_user_id === user.id &&
        (IMAGE_ALLOWED_RECOVERY_STATUSES as readonly string[]).includes(recovery.status)
      ) {
        canViewImage = true;
      }
    }

    return {
      id: m.id,
      lost_item_id: m.lost_item_id,
      found_item_id: m.found_item_id,
      deterministic_score: Number(m.deterministic_score),
      ai_semantic_rating: m.ai_semantic_rating,
      score_breakdown: m.score_breakdown,
      explanation: m.explanation,
      status: m.status,
      is_verified_match: m.status === 'verified',
      user_role: userIsLostOwner ? ('owner' as const) : ('finder' as const),
      active_verification_id: activeSession?.id ?? null,
      verification_status: activeSession?.status ?? null,
      recovery_id: recovery?.id ?? null,
      counterpart_summary: counterpart
        ? {
            id: counterpart.id,
            type: counterpart.type,
            title: counterpart.title,
            category: counterpart.category,
            brand: counterpart.brand,
            primary_color: counterpart.primary_color,
            location_text: counterpart.location_text,
            event_date: counterpart.event_date,
            has_image: Boolean(counterpart.image_path),
            can_view_image: canViewImage,
          }
        : null,
      created_at: m.created_at,
    };
  });

  return NextResponse.json({ matches: enriched }, { status: 200 });
}
