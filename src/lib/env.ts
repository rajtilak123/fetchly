import 'server-only';
import { z } from 'zod';
import {
  type PublicSupabaseEnv,
  validatePublicSupabaseEnv,
} from '@/lib/env-public';

const SupabaseAdminEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().trim().url('Must be a valid URL'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1, 'Required'),
});

const ServerEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().trim().url('Must be a valid URL'),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().trim().min(1, 'Required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1, 'Required'),
  GEMINI_API_KEY: z.string().trim().min(1, 'Required'),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
  DATA_ENCRYPTION_KEY: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{64}$/, 'Must be a 64-character hex string (32 bytes)'),
  NEXT_PUBLIC_APP_URL: z.string().trim().url('Must be a valid URL'),
});

export type SupabaseAdminEnv = z.infer<typeof SupabaseAdminEnvSchema>;
export type ServerEnv = z.infer<typeof ServerEnvSchema>;

function formatEnvErrors(error: z.ZodError): string {
  const fieldErrors = error.flatten().fieldErrors as Record<string, string[] | undefined>;
  return Object.entries(fieldErrors)
    .map(([key, messages]) => `${key}: ${(messages ?? ['Invalid']).join(', ')}`)
    .join('; ');
}

/**
 * Validates public Supabase environment variables on the server without exposing values.
 */
export function getSupabaseServerEnv(
  source: Record<string, string | undefined> = process.env,
): PublicSupabaseEnv {
  return validatePublicSupabaseEnv(source);
}

/**
 * Validates server-only Supabase admin credentials without exposing secret values.
 */
export function validateSupabaseAdminEnv(
  source: Record<string, string | undefined> = process.env,
): SupabaseAdminEnv {
  const parsed = SupabaseAdminEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY,
  });

  if (!parsed.success) {
    throw new Error(`Invalid Supabase admin configuration (${formatEnvErrors(parsed.error)})`);
  }

  return parsed.data;
}

/**
 * Validates full server environment configuration without exposing secret values.
 */
export function validateEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  const parsed = ServerEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: source.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY,
    GEMINI_API_KEY: source.GEMINI_API_KEY,
    GEMINI_MODEL: source.GEMINI_MODEL || undefined,
    DATA_ENCRYPTION_KEY: source.DATA_ENCRYPTION_KEY,
    NEXT_PUBLIC_APP_URL: source.NEXT_PUBLIC_APP_URL,
  });

  if (!parsed.success) {
    throw new Error(`Invalid environment configuration (${formatEnvErrors(parsed.error)})`);
  }

  return parsed.data;
}

let cachedEnv: ServerEnv | null = null;

/**
 * Lazily validates and caches full server environment configuration at runtime.
 */
export function getServerEnv(): ServerEnv {
  if (!cachedEnv) {
    cachedEnv = validateEnv(process.env);
  }
  return cachedEnv;
}

export function getSupabaseAdminEnv(): SupabaseAdminEnv {
  return validateSupabaseAdminEnv(process.env);
}
