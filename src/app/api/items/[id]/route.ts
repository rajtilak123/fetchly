import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { UpdateItemSchema, UuidSchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid item ID.');
  }

  const { data: item, error } = await supabase
    .from('items')
    .select(
      'id, user_id, type, status, title, description, category, brand, primary_color, secondary_color, distinguishing_features, ai_attributes, ai_status, location_text, event_date, image_path, created_at, updated_at',
    )
    .eq('id', id)
    .maybeSingle();

  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to load item.');
  }

  if (!item) {
    return apiError(404, 'NOT_FOUND', 'Item not found.');
  }

  const isOwner = item.user_id === user.id;
  let hasPrivateNotes: boolean | undefined;

  if (isOwner) {
    const { data: priv } = await supabase
      .from('item_private_details')
      .select('has_private_notes')
      .eq('item_id', item.id)
      .maybeSingle();
    hasPrivateNotes = Boolean(priv?.has_private_notes);
  }

  return NextResponse.json(
    {
      item: {
        id: item.id,
        user_id: item.user_id,
        type: item.type,
        status: item.status,
        title: item.title,
        description: item.description,
        category: item.category,
        brand: item.brand,
        primary_color: item.primary_color,
        secondary_color: item.secondary_color,
        distinguishing_features: item.distinguishing_features,
        ai_attributes: item.ai_attributes,
        ai_status: item.ai_status,
        location_text: item.location_text,
        event_date: item.event_date,
        has_image: Boolean(item.image_path),
        ...(isOwner ? { has_private_notes: hasPrivateNotes } : {}),
        created_at: item.created_at,
        updated_at: item.updated_at,
      },
    },
    { status: 200 },
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid item ID.');
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body.');
  }

  const parsed = UpdateItemSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid item update payload.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const { data: existing } = await supabase
    .from('items')
    .select('id, user_id, status')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return apiError(404, 'NOT_FOUND', 'Item not found.');
  }

  if (existing.user_id !== user.id) {
    return apiError(403, 'FORBIDDEN', 'Only the item owner can edit this report.');
  }

  if (['in_recovery', 'recovered'].includes(existing.status) && parsed.data.status) {
    return apiError(
      409,
      'CONFLICT',
      'Cannot change item status directly while in recovery or recovered.',
    );
  }

  const { data: updated, error } = await supabase
    .from('items')
    .update(parsed.data)
    .eq('id', id)
    .eq('user_id', user.id)
    .select(
      'id, user_id, type, status, title, description, category, brand, primary_color, secondary_color, distinguishing_features, ai_attributes, ai_status, location_text, event_date, image_path, created_at, updated_at',
    )
    .single();

  if (error || !updated) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to update item.');
  }

  return NextResponse.json(
    {
      item: {
        ...updated,
        image_path: undefined,
        has_image: Boolean(updated.image_path),
      },
    },
    { status: 200 },
  );
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid item ID.');
  }

  const { data: existing } = await supabase
    .from('items')
    .select('id, user_id, status, image_path')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return apiError(404, 'NOT_FOUND', 'Item not found.');
  }

  if (existing.user_id !== user.id) {
    return apiError(403, 'FORBIDDEN', 'Only the item owner can delete this report.');
  }

  if (['in_recovery', 'recovered'].includes(existing.status)) {
    return apiError(
      409,
      'CONFLICT',
      'Cannot delete an item that is currently in recovery or already recovered.',
    );
  }

  const { error: delErr } = await supabase
    .from('items')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (delErr) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to delete item.');
  }

  if (existing.image_path) {
    const supabaseAdmin = createAdminClient();
    await supabaseAdmin.storage.from('item-images').remove([existing.image_path]);
  }

  return NextResponse.json({ deleted: true, id }, { status: 200 });
}
