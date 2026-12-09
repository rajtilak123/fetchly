import { Navbar } from '@/components/layout/navbar';
import { VerificationClient } from '@/components/verifications/verification-client';
import { getPageUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function VerificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user, isDemo, persona } = await getPageUser('/login?next=/matches');
  const { id } = await params;

  return (
    <div className="min-h-screen bg-[#F5F1E8]">
      <Navbar userEmail={user.email} isDemo={isDemo} activePersona={persona?.key} />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <VerificationClient sessionId={id} />
      </main>
    </div>
  );
}
