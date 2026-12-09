import { z } from 'zod';

const PublicSupabaseEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().trim().url('Must be a valid URL'),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().trim().min(1, 'Required'),
});

export type PublicSupabaseEnv = z.infer<typeof PublicSupabaseEnvSchema>;

/**
 * Validates public Supabase environment variables without exposing secret values.
 */
export function validatePublicSupabaseEnv(
  source?: Record<string, string | undefined>,
): PublicSupabaseEnv {
  // Read NEXT_PUBLIC_* statically when using process.env so Next.js inlines them in client bundles.
  const raw = source
    ? {
        NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: source.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      }
    : {
        NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      };

  const parsed = PublicSupabaseEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    const summary = Object.entries(fieldErrors)
      .map(([key, messages]) => `${key}: ${(messages ?? ['Invalid']).join(', ')}`)
      .join('; ');
    throw new Error(`Invalid public Supabase configuration (${summary})`);
  }

  return parsed.data;
}

export function getPublicSupabaseEnv(): PublicSupabaseEnv {
  return validatePublicSupabaseEnv();
}
