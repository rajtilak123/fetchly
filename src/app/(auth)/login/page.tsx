import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Compass } from 'lucide-react';
import { LoginForm } from '@/components/auth/login-form';
import { Panel } from '@/components/ui/primitives';
import { isDemoMode } from '@/lib/demo/config';
import { sanitizeRedirectPath } from '@/lib/supabase/middleware';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  if (isDemoMode()) {
    redirect('/dashboard');
  }

  const params = await searchParams;
  const nextPath = sanitizeRedirectPath(params.next, '/dashboard');
  const initialError =
    params.error === 'auth_callback_failed'
      ? 'Authentication callback could not be verified. Please sign in again.'
      : undefined;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <Link href="/" className="mb-6 flex items-center gap-2 text-sm font-semibold text-[#20201D]">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#20201D] text-[#FFFEFA]">
          <Compass className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        Fetchly
      </Link>
      <Panel className="p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold text-[#20201D]">Sign in to Fetchly</h1>
        <p className="mt-1 mb-6 text-sm text-[#20201D]/70">
          Access your lost and found reports, matches, and recovery handovers.
        </p>
        <LoginForm nextPath={nextPath} initialError={initialError} />
      </Panel>
    </main>
  );
}
