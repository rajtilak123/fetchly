import 'server-only';
import type { NextRequest } from 'next/server';
import type { z } from 'zod';
import { apiError } from '@/lib/api-error';
import { UuidSchema } from '@/lib/validators/items';

/**
 * Validates a UUID route parameter, returning an error NextResponse if invalid.
 */
export function validateUuidParam(id: string, entityLabel: string) {
  if (!UuidSchema.safeParse(id).success) {
    return apiError(400, 'VALIDATION_ERROR', `Invalid ${entityLabel} ID.`);
  }
  return null;
}

/**
 * Parses and Zod-validates a JSON request body cleanly with consistent error formatting.
 */
export async function parseJsonBody<T>(
  request: NextRequest,
  schema: z.ZodType<T>,
  invalidPayloadMessage: string,
): Promise<{ data: T; errorResponse: null } | { data: null; errorResponse: ReturnType<typeof apiError> }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      data: null,
      errorResponse: apiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body.'),
    };
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      data: null,
      errorResponse: apiError(400, 'VALIDATION_ERROR', invalidPayloadMessage, {
        fieldErrors: parsed.error.flatten().fieldErrors,
      }),
    };
  }

  return { data: parsed.data, errorResponse: null };
}
