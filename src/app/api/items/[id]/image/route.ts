import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { IMAGE_ALLOWED_RECOVERY_STATUSES } from '@/lib/agents/recovery';
import { createAdminClient } from '@/lib/supabase/admin';
import { UuidSchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SIGNED_URL_TTL_SECONDS = 60;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid item ID.');
  }

  const supabaseAdmin = createAdminClient();
  const { data: item, error: itemErr } = await supabaseAdmin
    .from('items')
    .select('id, user_id, type, image_path')
    .eq('id', id)
    .maybeSingle();

  if (itemErr) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to check item image authorization.');
  }

  if (!item || !item.image_path) {
    return apiError(404, 'NOT_FOUND', 'Item image not found.');
  }

  // Server-side authorization checked BEFORE generating the 60-second signed URL
  let authorized = false;

  if (item.user_id === user.id) {
    // Uploader / finder always retains access to their own photograph
    authorized = true;
  } else if (item.type === 'lost') {
    // Lost-item reference photos are visible to authenticated users via short-lived signed URLs
    authorized = true;
  } else if (item.type === 'found') {
    // Found-item photos are strictly restricted to verified owners with a valid non-cancelled recovery
    const { data: verifiedMatches } = await supabaseAdmin
      .from('matches')
      .select('id')
      .eq('found_item_id', item.id)
      .eq('status', 'verified');

    const matchIds = (verifiedMatches ?? []).map((m) => m.id);
    if (matchIds.length > 0) {
      const { data: validRecovery } = await supabaseAdmin
        .from('recoveries')
        .select('id, status')
        .in('match_id', matchIds)
        .eq('owner_user_id', user.id)
        .in('status', [...IMAGE_ALLOWED_RECOVERY_STATUSES])
        .limit(1)
        .maybeSingle();

      authorized = Boolean(validRecovery);
    }
  }

  if (!authorized) {
    return apiError(
      403,
      'FORBIDDEN',
      'Found-item photographs remain protected until ownership verification succeeds and a valid recovery is active.',
    );
  }

  const { data: signed, error: signErr } = await supabaseAdmin.storage
    .from('item-images')
    .createSignedUrl(item.image_path, SIGNED_URL_TTL_SECONDS);

  if (signErr || !signed?.signedUrl) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to generate signed image URL.');
  }

  return NextResponse.json(
    {
      signedUrl: signed.signedUrl,
      expiresInSeconds: SIGNED_URL_TTL_SECONDS,
    },
    { status: 200 },
  );
}
