import { ReportItemForm } from '@/components/items/report-item-form';
import { Navbar } from '@/components/layout/navbar';
import { getPageUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function ReportLostPage() {
  const { user, isDemo, persona } = await getPageUser('/login?next=/report/lost');

  return (
    <div className="min-h-screen bg-[#F5F1E8]">
      <Navbar userEmail={user.email} isDemo={isDemo} activePersona={persona?.key} />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="mb-6 border-b border-[#D9D0C1] pb-5">
          <p className="text-xs font-semibold tracking-wide text-[#9c3211] uppercase">
            Owner Report
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#20201D]">
            Report a Lost Item
          </h1>
          <p className="mt-1.5 text-sm text-[#20201D]/75">
            Immediate deterministic matching runs on submit so you see candidate found items right away.
          </p>
        </div>
        <ReportItemForm type="lost" />
      </main>
    </div>
  );
}
