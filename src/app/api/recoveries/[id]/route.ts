import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import {
  getAuthorizedCounterpart,
  IMAGE_ALLOWED_RECOVERY_STATUSES,
  RecoveryFlowError,
  updateRecoveryState,
} from '@/lib/agents/recovery';
import { createAdminClient } from '@/lib/supabase/admin';
import { UuidSchema } from '@/lib/validators/items';
import { RecoveryPatchSchema } from '@/lib/validators/recovery';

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
    return apiError(400, 'VALIDATION_ERROR', 'Invalid recovery ID.');
  }

  const supabaseAdmin = createAdminClient();
  const { data: recovery, error } = await supabaseAdmin
    .from('recoveries')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load recovery.');
  }

  if (!recovery) {
    return apiError(404, 'NOT_FOUND', 'Recovery not found.');
  }

  if (recovery.owner_user_id !== user.id && recovery.finder_user_id !== user.id) {
    return apiError(403, 'FORBIDDEN', 'You are not a participant in this recovery.');
  }

  const counterpart = await getAuthorizedCounterpart(recovery, user.id);

  const { data: matchRow } = await supabaseAdmin
    .from('matches')
    .select('id, lost_item_id, found_item_id, deterministic_score, status')
    .eq('id', recovery.match_id)
    .maybeSingle();

  let foundItemSummary: {
    id: string;
    title: string;
    category: string;
    location_text: string;
    has_image: boolean;
    can_view_image: boolean;
  } | null = null;

  if (matchRow) {
    const { data: foundItem } = await supabaseAdmin
      .from('items')
      .select('id, user_id, title, category, location_text, image_path')
      .eq('id', matchRow.found_item_id)
      .maybeSingle();

    if (foundItem) {
      const canView =
        Boolean(foundItem.image_path) &&
        (foundItem.user_id === user.id ||
          (matchRow.status === 'verified' &&
            (IMAGE_ALLOWED_RECOVERY_STATUSES as readonly string[]).includes(recovery.status)));

      foundItemSummary = {
        id: foundItem.id,
        title: foundItem.title,
        category: foundItem.category,
        location_text: foundItem.location_text,
        has_image: Boolean(foundItem.image_path),
        can_view_image: canView,
      };
    }
  }

  return NextResponse.json(
    {
      recovery: {
        id: recovery.id,
        match_id: recovery.match_id,
        status: recovery.status,
        handover_location: recovery.handover_location,
        handover_time: recovery.handover_time,
        coordination_notes: recovery.coordination_notes,
        owner_confirmed_at: recovery.owner_confirmed_at,
        finder_confirmed_at: recovery.finder_confirmed_at,
        completed_at: recovery.completed_at,
        user_role: recovery.owner_user_id === user.id ? 'owner' : 'finder',
        created_at: recovery.created_at,
      },
      counterpart,
      found_item: foundItemSummary,
    },
    { status: 200 },
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid recovery ID.');
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body.');
  }

  const parsed = RecoveryPatchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid recovery action payload.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const updated = await updateRecoveryState(id, user.id, parsed.data);
    return NextResponse.json({ recovery: updated }, { status: 200 });
  } catch (err) {
    if (err instanceof RecoveryFlowError) {
      return apiError(err.status, err.code, err.message);
    }
    return apiError(500, 'INTERNAL_ERROR', 'Failed to update recovery.');
  }
}
