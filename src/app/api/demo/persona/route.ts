import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api-error';
import {
  DEMO_PERSONAS,
  DEMO_PERSONA_COOKIE,
  getDemoPersona,
  isDemoMode,
} from '@/lib/demo/config';
import { ensureDemoUserProvisioned, resolveServerDemoPersona } from '@/lib/demo/server';

const SwitchPersonaSchema = z
  .object({
    persona: z.enum(['owner', 'finder']),
  })
  .strict();

export async function GET() {
  if (!isDemoMode()) {
    return apiError(404, 'NOT_FOUND', 'Demo mode is disabled.');
  }

  const active = await resolveServerDemoPersona();
  return NextResponse.json({
    is_demo: true,
    active_persona: active.key,
    persona: {
      key: active.key,
      full_name: active.fullName,
      role_label: active.roleLabel,
      description: active.description,
    },
    available_personas: Object.values(DEMO_PERSONAS).map((entry) => ({
      key: entry.key,
      full_name: entry.fullName,
      role_label: entry.roleLabel,
      description: entry.description,
    })),
  });
}

export async function POST(request: Request) {
  if (!isDemoMode()) {
    return apiError(403, 'FORBIDDEN', 'Demo persona switching is disabled outside demo mode.');
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError(400, 'VALIDATION_ERROR', 'Invalid JSON request body.');
  }

  // Strict schema rejects any arbitrary user_id or extra fields supplied by clients.
  const parsed = SwitchPersonaSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      400,
      'VALIDATION_ERROR',
      'Select either the owner or finder demo persona.',
      parsed.error.flatten(),
    );
  }

  const nextPersona = getDemoPersona(parsed.data.persona);

  try {
    await ensureDemoUserProvisioned(nextPersona);
  } catch (error) {
    console.error('Demo persona provisioning error:', error);
    return apiError(500, 'INTERNAL_ERROR', 'Unable to initialize demo persona.');
  }

  const response = NextResponse.json({
    is_demo: true,
    active_persona: nextPersona.key,
    persona: {
      key: nextPersona.key,
      full_name: nextPersona.fullName,
      role_label: nextPersona.roleLabel,
      description: nextPersona.description,
    },
  });

  response.cookies.set(DEMO_PERSONA_COOKIE, nextPersona.key, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttpsRequest(request),
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return response;
}

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto) {
    return forwardedProto === 'https';
  }
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}
