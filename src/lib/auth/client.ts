import { createClient } from '@/lib/supabase/client';
import {
  SignInSchema,
  SignUpSchema,
  type SignInInput,
  type SignUpInput,
} from '@/lib/validators/auth';

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
}

export async function signInWithEmail(input: SignInInput): Promise<AuthActionResult> {
  const parsed = SignInSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid sign-in credentials.',
    };
  }

  const supabase = createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  return { ok: true };
}

export async function signUpWithEmail(input: SignUpInput): Promise<AuthActionResult> {
  const parsed = SignUpSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid registration details.',
    };
  }

  const supabase = createClient();
  const emailRedirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : undefined;

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.full_name },
      ...(emailRedirectTo ? { emailRedirectTo } : {}),
    },
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    needsEmailConfirmation: !data.session,
  };
}

export async function signOutClient(): Promise<AuthActionResult> {
  const supabase = createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}
