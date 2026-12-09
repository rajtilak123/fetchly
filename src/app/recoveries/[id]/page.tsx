import { Navbar } from '@/components/layout/navbar';
import { RecoveryDetailClient } from '@/components/recoveries/recovery-detail-client';
import { getPageUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function RecoveryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user, isDemo, persona } = await getPageUser('/login?next=/recoveries');
  const { id } = await params;

  return (
    <div className="min-h-screen bg-[#F5F1E8]">
      <Navbar userEmail={user.email} isDemo={isDemo} activePersona={persona?.key} />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <RecoveryDetailClient recoveryId={id} />
      </main>
    </div>
  );
}
