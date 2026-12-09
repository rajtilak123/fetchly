import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { encryptPrivateNotes } from '@/lib/crypto/encryption';
import { runDeterministicMatching } from '@/lib/agents/detective';
import { checkRateLimit } from '@/lib/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { CreateItemSchema, ListItemsQuerySchema } from '@/lib/validators/items';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { supabase, user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = ListItemsQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid query parameters.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const { scope, type, category, status, q, limit, offset } = parsed.data;

  let query = supabase
    .from('items')
    .select(
      'id, user_id, type, status, title, description, category, brand, primary_color, secondary_color, distinguishing_features, ai_attributes, ai_status, location_text, event_date, image_path, created_at, updated_at',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (scope === 'mine') {
    query = query.eq('user_id', user.id);
    if (status) query = query.eq('status', status);
  } else {
    query = query.eq('status', 'open');
  }

  if (type) query = query.eq('type', type);
  if (category) query = query.eq('category', category);
  if (q) {
    const safeQ = q.replace(/[%_,()]/g, ' ').trim();
    if (safeQ) {
      query = query.or(`title.ilike.%${safeQ}%,description.ilike.%${safeQ}%`);
    }
  }

  const { data, count, error } = await query;
  if (error) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to list items.');
  }

  const items = (data ?? []).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    type: row.type,
    status: row.status,
    title: row.title,
    description: row.description,
    category: row.category,
    brand: row.brand,
    primary_color: row.primary_color,
    secondary_color: row.secondary_color,
    distinguishing_features: row.distinguishing_features,
    ai_attributes: row.ai_attributes,
    ai_status: row.ai_status,
    location_text: row.location_text,
    event_date: row.event_date,
    has_image: Boolean(row.image_path),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));

  return NextResponse.json(
    {
      items,
      total: count ?? items.length,
    },
    { status: 200 },
  );
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`items-create:${user.id}`, 10, 10 * 60 * 1000);
  if (!rate.allowed) {
    return apiError(
      429,
      'RATE_LIMITED',
      `Too many item reports submitted. Please retry in ${rate.retryAfterSeconds}s.`,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body.');
  }

  const parsed = CreateItemSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid item report payload.', {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const input = parsed.data;
  const imagePath = input.image_path?.trim() || null;

  if (imagePath && !imagePath.startsWith(`${user.id}/`)) {
    return apiError(
      403,
      'FORBIDDEN',
      'Image path does not belong to the authenticated user.',
    );
  }

  const trimmedNotes = input.private_notes?.trim() ?? '';
  let encryptedNotes: string | null = null;
  if (trimmedNotes.length > 0) {
    try {
      encryptedNotes = encryptPrivateNotes(trimmedNotes);
    } catch (err) {
      console.error(
        '[POST /api/items] Private notes encryption failed:',
        err instanceof Error ? err.message : 'unknown error',
      );
      return apiError(500, 'INTERNAL_ERROR', 'Unable to protect private item notes right now.');
    }
  }

  const supabaseAdmin = createAdminClient();
  const { data: rpcRows, error: rpcErr } = await supabaseAdmin.rpc(
    'create_item_with_private_details',
    {
      p_user_id: user.id,
      p_type: input.type,
      p_title: input.title,
      p_description: input.description,
      p_category: input.category,
      p_brand: input.brand?.trim() || null,
      p_primary_color: input.primary_color?.trim().toLowerCase() || null,
      p_secondary_color: input.secondary_color?.trim().toLowerCase() || null,
      p_distinguishing_features: input.distinguishing_features ?? [],
      p_location_text: input.location_text,
      p_event_date: input.event_date,
      p_image_path: imagePath,
      p_private_notes_encrypted: encryptedNotes,
    },
  );

  const created = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (rpcErr || !created) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to create item report atomically.');
  }

  let matchesCreated = 0;
  try {
    const matchRes = await runDeterministicMatching(created.id);
    matchesCreated = matchRes.matches_created;
  } catch (err) {
    console.warn(
      '[POST /api/items] Deterministic matching warning:',
      err instanceof Error ? err.message : 'unknown error',
    );
  }

  return NextResponse.json(
    {
      item: {
        id: created.id,
        user_id: created.user_id,
        type: created.type,
        status: created.status,
        title: created.title,
        description: created.description,
        category: created.category,
        brand: created.brand,
        primary_color: created.primary_color,
        secondary_color: created.secondary_color,
        distinguishing_features: created.distinguishing_features,
        ai_attributes: created.ai_attributes ?? {},
        ai_status: created.ai_status,
        location_text: created.location_text,
        event_date: created.event_date,
        has_image: Boolean(created.image_path),
        has_private_notes: Boolean(created.has_private_notes),
        created_at: created.created_at,
      },
      matches_created: matchesCreated,
    },
    { status: 201 },
  );
}
