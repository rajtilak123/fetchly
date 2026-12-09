import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { apiError } from '@/lib/api-error';
import { requireApiAuth } from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMAGE_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB

function detectImageType(buf: Buffer): { mimeType: string; ext: string } | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  return null;
}

export async function POST(request: NextRequest) {
  const { user, errorResponse } = await requireApiAuth();
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`uploads:${user.id}`, 10, 10 * 60 * 1000);
  if (!rate.allowed) {
    return apiError(
      429,
      'RATE_LIMITED',
      `Too many uploads. Please retry in ${rate.retryAfterSeconds}s.`,
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return apiError(400, 'VALIDATION_ERROR', 'Expected multipart/form-data payload.');
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return apiError(400, 'VALIDATION_ERROR', 'Image file field "file" is required.');
  }

  if (file.size === 0 || file.size > MAX_IMAGE_SIZE_BYTES) {
    return apiError(
      400,
      'VALIDATION_ERROR',
      'Image size must be between 1 byte and 4 MB.',
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectImageType(buffer);
  if (!detected) {
    return apiError(
      400,
      'VALIDATION_ERROR',
      'Unsupported file format. Only valid JPEG, PNG, and WebP images are allowed.',
    );
  }

  const imagePath = `${user.id}/${crypto.randomUUID()}.${detected.ext}`;
  const supabaseAdmin = createAdminClient();
  const { error: uploadErr } = await supabaseAdmin.storage
    .from('item-images')
    .upload(imagePath, buffer, {
      contentType: detected.mimeType,
      upsert: false,
    });

  if (uploadErr) {
    return apiError(500, 'INTERNAL_ERROR', 'Failed to store uploaded image.');
  }

  return NextResponse.json(
    {
      imagePath,
      mimeType: detected.mimeType,
      sizeBytes: file.size,
    },
    { status: 201 },
  );
}
